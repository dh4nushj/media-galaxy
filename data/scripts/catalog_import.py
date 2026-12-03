"""Private catalog import. Only independently supplied recording cards can become additions."""
import csv
from collections import Counter, defaultdict
from http.client import HTTPException
import io
import json
import os
import re
from time import monotonic
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, build_opener

import apple_public_lookup
from ai_curator import Catalog
from apple_import import digest, isrc
from music_archive import clean

MAX_ROWS = 10000
MAX_BYTES = 4 * 1024 * 1024
MAX_LOOKUP_BYTES = 32 * 1024 * 1024
MAX_LOOKUP_SECONDS = 90
APPLE_ID = r"[1-9][0-9]{0,19}"
STATUSES = ("new", "existing", "duplicate", "skipped", "conflict")
HEADERS = {
    "title": ("track name", "title", "name", "track"),
    "creator": ("artist name", "artist", "creator"),
    "album": ("album", "album name"),
    "isrc": ("isrc",),
    "appleId": ("apple - id", "appleid", "apple id"),
}


def field(value):
    if not isinstance(value, str) or len(value) > 1024 or any(ord(c) < 32 and not c.isspace() for c in value):
        raise ValueError("Recording fields must be plain text up to 1,024 characters.")
    return clean(value)


def recording(raw):
    title, creator, album, code, apple = (field(raw.get(k, "")) for k in HEADERS)
    if not title or not creator:
        raise ValueError("Title and artist are required.")
    if code and not isrc(code):
        raise ValueError("ISRC must contain a valid 12-character recording code.")
    if apple and not re.fullmatch(APPLE_ID, apple):
        raise ValueError("Apple song ID must be numeric.")
    code = isrc(code)
    meta = tuple(v.casefold() for v in (creator, title, album))
    key = ("isrc", code) if code else ("apple", apple) if apple else ("metadata", "")
    return dict(id="lib-" + digest([meta, key])[:32], title=title, creator=creator, album=album,
                isrc=code, appleIds=[apple] if apple else [], sourceRows=[])


def csv_entries(text):
    if not isinstance(text, str) or len(text.encode()) > MAX_BYTES:
        raise ValueError("Choose a UTF-8 CSV smaller than 4 MiB.")
    stream = io.StringIO(text.lstrip("\ufeff"), newline="")
    header = stream.readline()
    stream.seek(0)
    reader = csv.DictReader(stream, delimiter="\t" if "\t" in header else ",", strict=True)
    try:
        names = [clean(n).casefold() for n in (reader.fieldnames or [])]
        if len(set(names)) != len(names):
            raise ValueError("CSV column names must be unique.")
        reader.fieldnames = names
        keys = {k: next((v for v in aliases if v in names), None) for k, aliases in HEADERS.items()}
        if not keys["title"] or not keys["creator"]:
            raise ValueError("CSV needs title and artist columns, or Track name and Artist name.")
        for row_num, row in enumerate(reader, 1):
            if row_num > MAX_ROWS:
                raise ValueError("Import supports up to 10,000 entries at a time.")
            if None in row or None in row.values():
                raise ValueError(f"CSV entry {row_num} has a different number of fields than its header.")
            yield {k: row[key] for k, key in keys.items() if key}
    except csv.Error as error:
        raise ValueError("Invalid CSV quoting or field size.") from error


def apple_route(url):
    if not isinstance(url, str) or len(url) > 2048 or any(ch.isspace() or ord(ch) < 32 for ch in url):
        raise ValueError("Paste a complete HTTPS Apple Music share link.")
    parts = urlsplit(url)
    if parts.netloc.lower() == "open.spotify.com":
        raise ValueError("Spotify restricts use of API content for AI. Use independently supplied CSV or manual metadata.")
    if parts.scheme != "https" or parts.netloc.lower() != "music.apple.com":
        raise ValueError("Use a music.apple.com playlist, album or song share link.")
    match = re.fullmatch(r"/([a-zA-Z]{2})/(playlist|song|album)/(?:[^/]+/)?([^/]+)/?", parts.path)
    if not match:
        raise ValueError("Use an Apple Music catalog share link with its two-letter storefront.")
    region, kind, identifier = match.groups()
    if kind == "playlist":
        if not re.fullmatch(r"pl\.[a-zA-Z0-9_-]{1,100}", identifier):
            raise ValueError("Share a catalog playlist. Use a personal export for private library playlists.")
        return f"/v1/catalog/{region.lower()}/playlists/{identifier}/tracks"
    if kind == "album":
        songs = parse_qs(parts.query, keep_blank_values=True).get("i", [])
        if not songs and re.fullmatch(APPLE_ID, identifier):
            return f"/v1/catalog/{region.lower()}/albums/{identifier}"
        if len(songs) != 1 or not re.fullmatch(APPLE_ID, identifier):
            raise ValueError("Share a song from the album so the URL includes its song ID.")
        identifier = songs[0]
    if not re.fullmatch(APPLE_ID, identifier):
        raise ValueError("Invalid Apple Music song ID.")
    return f"/v1/catalog/{region.lower()}/songs/{identifier}"


def fetch_apple(path, deadline, remaining):
    token = os.environ.get("APPLE_MUSIC_DEVELOPER_TOKEN", "")
    if not token:
        raise ValueError("Playlist tracks require a MusicKit developer token. Choose a playlist export or configure MusicKit under Advanced import options.")
    if not re.fullmatch(r"[a-zA-Z0-9._-]{1,8192}", token):
        raise ValueError("Check the format of APPLE_MUSIC_DEVELOPER_TOKEN.")
    request = Request("https://api.music.apple.com" + path, headers={"Authorization": "Bearer " + token})
    try:
        limit = min(MAX_BYTES, remaining)
        body = bytearray()
        with build_opener(apple_public_lookup.NoRedirect).open(request, timeout=12) as response:
            while True:
                if monotonic() >= deadline:
                    raise ValueError("Apple lookup timed out. Try again or use a CSV export.")
                chunk = response.read1(min(65536, limit + 1 - len(body)))
                if not chunk:
                    break
                body.extend(chunk)
                if len(body) > limit:
                    raise ValueError("Apple lookup exceeded the size limit. Try a smaller playlist.")
        return json.loads(body), len(body)
    except HTTPError as error:
        details = {401: "Check or renew your developer token.", 403: "This token cannot access the requested resource.",
                   404: "This item is private, unavailable in this storefront, or no longer shared.",
                   429: "Apple rate-limited this request. Try again later."}
        raise ValueError(f"Apple Music returned {error.code}. " +
                         details.get(error.code, "Try again or import your CSV.")) from None
    except (URLError, TimeoutError, HTTPException, OSError, UnicodeError, json.JSONDecodeError):
        raise ValueError("Apple Music did not return a complete JSON response. Retry or import your CSV.") from None


def apple_entries(route, fetch):
    deadline = monotonic() + MAX_LOOKUP_SECONDS
    remaining = MAX_LOOKUP_BYTES
    path = route
    seen = set()
    total = 0
    expected = None
    while path:
        if path in seen or len(seen) >= 250:
            raise ValueError("Apple pagination did not complete. Try a smaller playlist.")
        seen.add(path)
        if monotonic() >= deadline or remaining <= 0:
            raise ValueError("Apple lookup exceeded its time or size limit. Try a smaller playlist.")
        page, size = fetch(path, deadline, remaining)
        remaining -= size
        if not isinstance(page, dict) or not isinstance(page.get("data"), list):
            raise ValueError("Apple returned an invalid resource collection.")
        if path == route and isinstance(page.get("meta"), dict):
            expected = page["meta"].get("total")
        total += len(page["data"])
        if total > MAX_ROWS:
            raise ValueError("Import supports up to 10,000 entries at a time.")
        for item in page["data"]:
            if not isinstance(item, dict) or item.get("type") != "songs":
                yield {}, "Unavailable entry or non-song resource."
                continue
            attrs = item.get("attributes")
            if not isinstance(attrs, dict) or not re.fullmatch(APPLE_ID, str(item.get("id", ""))):
                yield {}, "Song metadata unavailable in this storefront."
                continue
            row = dict(title=attrs.get("name", ""), creator=attrs.get("artistName", ""),
                       album=attrs.get("albumName", ""), isrc=attrs.get("isrc", ""), appleId=item["id"])
            playable = isinstance(attrs.get("playParams"), dict) and attrs["playParams"].get("id")
            yield row, "" if playable else "Apple did not confirm playback in this storefront. You can import your own export."
        path = page.get("next")
        if path is not None:
            if not isinstance(path, str) or not route.endswith("/tracks"):
                raise ValueError("Invalid Apple pagination link.")
            parts = urlsplit(path)
            query = parse_qs(parts.query, keep_blank_values=True)
            if (parts.scheme or parts.netloc or parts.path != route or parts.fragment or
                    "offset" not in query or set(query) - {"limit", "offset"} or
                    any(len(v) != 1 or not re.fullmatch(r"[0-9]{1,6}", v[0]) for v in query.values())):
                raise ValueError("Unexpected Apple pagination link.")
            path = route + "?" + urlencode(sorted((k, v[0]) for k, v in query.items()))

    if type(expected) is int and total != expected:
        raise ValueError(f"Incomplete playlist. Apple returned {total} of {expected} entries. Retry or import an export.")


class Index:
    """Resolve strong identifiers first and retain conflicting versions for human review."""
    def __init__(self, rows=()):
        self.rows = {}
        self.by_key = defaultdict(set)
        self.identifiers = defaultdict(set)
        for row in rows:
            self.add(row)

    @staticmethod
    def keys(row):
        meta = tuple(clean(row[k]).casefold() for k in ("creator", "title", "album"))
        strong = [("apple", i) for i in row["appleIds"]]
        if row["isrc"]:
            strong.append(("isrc", row["isrc"]))
        return strong, meta

    def add(self, row):
        rid = row["id"]
        self.rows[rid] = row
        self.remember(rid, row)

    def remember(self, rid, row):
        strong, meta = self.keys(row)
        self.identifiers[rid].update(strong)
        for key in [*strong, ("card", *meta), ("pair", *meta[:2])]:
            self.by_key[key].add(rid)

    def resolve(self, row):
        strong, meta = self.keys(row)
        ids = set().union(*(self.by_key[k] for k in strong))
        exact = self.by_key["card", *meta]
        candidates = ids | exact
        pair = self.by_key["pair", *meta[:2]]
        if not candidates and pair and (not meta[2] or any(not self.rows[i]["album"] for i in pair)):
            return None, "Album or identifiers are insufficient to resolve the recording."
        if len(candidates) > 1:
            return None, "Identifiers or catalog metadata point to several recordings."
        if not candidates:
            # Different release, same credit and name. A later import may have learned
            # a new identifier without changing the identity frozen in an old receipt.
            for rid in pair:
                known = self.identifiers[rid]
                different_isrc = row["isrc"] and any(k == "isrc" and v != row["isrc"] for k, v in known)
                if not different_isrc:
                    return None, "Same title and artist on a different release. Check distinct recording identifiers."
            return None, ""
        rid = next(iter(candidates))
        found = self.rows[rid]
        known = self.identifiers[rid]
        if ids and self.keys(found)[1][:2] != meta[:2]:
            return None, "A shared identifier has a different title or artist. Check the recording."
        if row["isrc"] and any(k == "isrc" and v != row["isrc"] for k, v in known):
            return None, "Conflicting ISRCs for the same catalog metadata."
        if not ids and row["appleIds"] and any(k == "apple" for k, _ in known):
            return None, "Matching metadata has different Apple IDs. Check the version."
        if not ids and not meta[2] and (strong or known):
            return None, "Album or identifiers are insufficient to resolve the recording."
        return found, ""


def preview(cat, payload, fetch=fetch_apple, public_fetch=apple_public_lookup.get):
    if not isinstance(payload, dict):
        raise ValueError("Expected a catalog import object.")
    kind = payload.get("kind")
    index = Index(cat.rows.values())
    source = None
    notice = ""
    if kind == "csv":
        entries = ((r, "") for r in csv_entries(payload.get("text")))
    elif kind == "manual":
        entries = [(payload, "")]
    elif kind == "url":
        route = apple_route(payload.get("url"))
        source = Index()
        if payload.get("text"):
            for raw in csv_entries(payload["text"]):
                try:
                    source.add(recording(raw))
                except ValueError:
                    continue  # This independent export may include unrelated incomplete rows.
        local = None
        if "/songs/" in route:
            key = ("apple", route.rsplit("/", 1)[1])
            matches = index.by_key[key] or source.by_key[key]
            if len(matches) == 1:
                rid = next(iter(matches))
                local = index.rows.get(rid) or source.rows[rid]
        if local:
            entries = [(dict(title=local["title"], creator=local["creator"], album=local["album"],
                             isrc=local["isrc"], appleId=route.rsplit("/", 1)[1]), "")]
        elif "/playlists/" in route or ("/songs/" in route and payload.get("musicKit")):
            entries = apple_entries(route, fetch)
        else:
            entries, cards, notice = apple_public_lookup.lookup(route, public_fetch)
            for raw, release_id in cards:
                independent = recording(raw)
                independent["metadataSource"] = {"provider": "MusicBrainz", "releaseId": release_id}
                found, conflict = source.resolve(independent)
                if not found and not conflict:
                    source.add(independent)
    else:
        raise ValueError("Choose URL, CSV, or manual import.")

    rows, additions, seen = [], [], set()
    missing_provider_ids = set()
    counts = Counter(dict.fromkeys(STATUSES, 0))
    for raw, issue in entries:
        view = {k: raw.get(k, "")[:1024] if isinstance(raw.get(k), str) else "" for k in ("title", "creator", "album")}
        status, reason = "skipped", issue
        if not issue:
            try:
                card = recording(raw)
            except ValueError as error:
                reason = str(error)
            else:
                found, conflict = index.resolve(card)
                if source is not None and not found and not conflict:
                    card, conflict = source.resolve(card)
                    if not card and not conflict:
                        apple_id = raw["appleId"]
                        if apple_id in missing_provider_ids:
                            status, reason = "duplicate", "Repeated playlist entry."
                        else:
                            reason = "Supply matching independently sourced metadata by CSV or add this song manually."
                        missing_provider_ids.add(apple_id)
                    elif card:
                        found, conflict = index.resolve(card)
                if conflict:
                    status, reason = "conflict", conflict
                elif found:
                    index.remember(found["id"], card)
                    status = "duplicate" if found["id"] in seen else "existing"
                    reason = "Already listed in this import." if status == "duplicate" else "Already in your catalog."
                    seen.add(found["id"])
                elif card:
                    view = {k: card[k] for k in view}
                    status, reason = "new", "Ready to add."
                    seen.add(card["id"])
                    index.add(card)
                    additions.append(card)
        rows.append(dict(view, status=status, reason=reason))
        counts[status] += 1
    return dict(rows=rows, counts=dict(counts), additions=additions, notice=notice)


def merge(cat, additions):
    """Caller holds the curator lock and checks the preview's original catalog digest."""
    return Catalog([*cat.rows.values(), *additions])

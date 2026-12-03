"""Resolve public share IDs without fetching webpages. Persist only independent recording cards."""
import json
import re
from http.client import HTTPException
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, HTTPRedirectHandler, build_opener

from music_archive import clean


MAX_RESPONSE_BYTES = 4 * 1024 * 1024


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def get(url):
    # Manager requests run under the curator process lock, including across browser tabs.
    store = url.startswith("https://itunes.apple.com/")
    if not store and not url.startswith("https://musicbrainz.org/ws/2/"):
        raise ValueError("Invalid public lookup host.")
    sleep(3.1 if store else 1.1)
    deadline = monotonic() + 15
    try:
        req = Request(url, headers={"User-Agent": "MediaGalaxy/0.1 (local noncommercial catalog manager)",
                                    "Accept": "application/json"})
        with build_opener(NoRedirect).open(req, timeout=8) as response:
            raw = bytearray()
            while chunk := response.read1(65536):
                raw.extend(chunk)
                if len(raw) > MAX_RESPONSE_BYTES or monotonic() >= deadline:
                    raise ValueError("Public lookup exceeded its time or size limit. Import the list from a file.")
        data = json.loads(raw)
        if not isinstance(data, dict):
            raise ValueError("Invalid public lookup response.")
        return data
    except HTTPError as exc:
        if exc.code == 404 and not store:
            return {}
        raise ValueError(f"Public lookup returned HTTP {exc.code}. Try later or import a file.") from None
    except (URLError, OSError, HTTPException, UnicodeError, json.JSONDecodeError):
        raise ValueError("Public lookup unavailable. Try again later or import a file.") from None


def independent_tracks(region, album, fetch):
    regions = dict.fromkeys([region, "us", "gb"])
    urls = ["https://music.apple.com/" + r + "/album/" + album for r in regions]
    params = [("resource", url) for url in urls] + [("inc", "release-rels"), ("fmt", "json")]
    result = fetch("https://musicbrainz.org/ws/2/url?" + urlencode(params))
    records = result.get("urls", [result])
    ids = {rel["release"]["id"] for entry in records if entry.get("resource") in urls
           for rel in entry.get("relations", []) if rel.get("target-type") == "release"
           and isinstance(rel.get("release"), dict) and isinstance(rel["release"].get("id"), str)}
    if len(ids) != 1:
        return {}
    mbid = ids.pop()
    if not re.fullmatch(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}", mbid):
        return {}
    release = fetch(f"https://musicbrainz.org/ws/2/release/{mbid}?inc=recordings+artist-credits&fmt=json")
    if release.get("id") != mbid or not release.get("title"):
        return {}
    tracks = {}
    for disc in release.get("media", []):
        for track in disc.get("tracks", []):
            credit = "".join(c["name"] + c.get("joinphrase", "") for c in track.get("artist-credit", []))
            key = disc.get("position"), track.get("position")
            row = dict(title=track.get("title"), creator=credit, album=release["title"])
            tracks[key] = (row, track.get("length"), mbid) if key not in tracks else None
    return tracks


def lookup(route, fetch=get):
    _, _, _, region, kind, identifier = route.split("/")
    album = kind == "albums"
    params = {"id": identifier, "country": region.upper()}
    if album:
        params.update(entity="song", limit=200)
    data = fetch("https://itunes.apple.com/lookup?" + urlencode(params))
    results = data.get("results")
    if not isinstance(results, list) or not all(isinstance(row, dict) for row in results):
        raise ValueError("The store returned an invalid recording list.")
    album_id = identifier
    if album:
        header = next((r for r in results if r.get("wrapperType") == "collection"
                       and str(r.get("collectionId")) == identifier), {})
        expected = header.get("trackCount")
        if not header:
            raise ValueError("Album unavailable in this storefront. Import a file instead.")
    else:
        expected = 1
    songs = [r for r in results if r.get("kind") == "song" and
             str(r.get("collectionId") if album else r.get("trackId")) == identifier]
    if not songs:
        raise ValueError("No matching store recordings in this storefront. Import a file instead.")
    if not album:
        album_id = str(songs[0].get("collectionId"))
    tracks, warning = {}, ""
    if re.fullmatch(r"[1-9]\d{0,19}", album_id):
        try:
            tracks = independent_tracks(region, album_id, fetch)
        except (ValueError, KeyError, TypeError, AttributeError):
            warning = "Independent recording metadata is unavailable. Use a library export for unmatched songs."
    entries, independent = [], []
    seen = set()
    for song in songs:
        sid = str(song.get("trackId"))
        if sid in seen:
            continue
        seen.add(sid)
        raw = dict(title=song.get("trackName", ""), creator=song.get("artistName", ""),
                   album=song.get("collectionName", ""), appleId=sid)
        match = tracks.get((song.get("discNumber"), song.get("trackNumber")))
        if match:
            card, length, release_id = match
            if (all(isinstance(card[k], str) and isinstance(raw[k], str)
                    and clean(card[k]).casefold() == clean(raw[k]).casefold() for k in ("title", "creator"))
                    and isinstance(length, int) and isinstance(song.get("trackTimeMillis"), int)
                    and abs(length - song["trackTimeMillis"]) <= 2000):
                raw = dict(card, appleId=sid)
                independent.append((raw, release_id))
        entries.append((raw, ""))
    if album and (type(expected) is not int or expected != len(entries)):
        total = str(expected) if type(expected) is int else "an unknown number of"
        warning = f"Incomplete album preview. Retrieved {len(entries)} songs for {total} listed tracks. " + warning
    return entries, independent, warning.strip()

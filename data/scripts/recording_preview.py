"""Resolve a single opted-in recording for Apple's own storefront player."""
import re
import unicodedata
from urllib.parse import urlencode

from apple_public_lookup import get


def normalized(value):
    if not isinstance(value, str):
        return ""
    return " ".join(unicodedata.normalize("NFC", value).casefold().split())


def resolve(row, country, fetch=get):
    if not isinstance(country, str) or not re.fullmatch(r"[a-z]{2}", country):
        raise ValueError("Choose a two-letter storefront.")
    ids = row["appleIds"]
    if not row["album"] or len(ids) > 1:
        return None
    if ids:
        if not re.fullmatch(r"[1-9][0-9]{0,19}", ids[0]):
            return None
        action, params = "lookup", {"id": ids[0]}
    else:
        action, params = "search", {"term": row["title"] + " " + row["creator"], "entity": "song",
                                    "limit": 25, "explicit": "No"}
    result = fetch("https://itunes.apple.com/" + action + "?" + urlencode(params | {"country": country}))
    rows = result.get("results")
    if not isinstance(rows, list):
        raise ValueError("The storefront returned an unreadable response.")
    matches = set()
    for item in rows:
        if not isinstance(item, dict) or item.get("kind") != "song":
            continue
        if item.get("trackExplicitness") not in ("notExplicit", "cleaned") or not item.get("previewUrl"):
            continue
        sid = str(item.get("trackId", ""))
        if not re.fullmatch(r"[1-9][0-9]{0,19}", sid) or (ids and sid != ids[0]):
            continue
        code = item.get("isrc")
        if row["isrc"] and ((code and code.upper() != row["isrc"]) or (not ids and not code)):
            continue
        if all(normalized(row[a]) == normalized(item.get(b)) for a, b in
               (("title", "trackName"), ("creator", "artistName"), ("album", "collectionName"))):
            matches.add(sid)
    return matches.pop() if len(matches) == 1 else None

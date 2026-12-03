"""Read a personal Apple export. All outputs are local, outside Vite's public directory."""
import csv
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path
import re

from music_archive import ROOT, clean, write_json

PRIVATE = ROOT / "data/private/apple"
INPUT = ROOT / "data/imports/apple_music_library.csv"
COLUMNS = ("Track name", "Artist name", "Album", "ISRC", "Apple - id",
           "Playlist names", "Occurrences", "Source files")


def isrc(value):
    value = clean(value).upper()
    if re.fullmatch(r"[A-Z]{2}-[A-Z0-9]{3}-[0-9]{2}-[0-9]{5}", value):
        value = value.replace("-", "")
    return value if re.fullmatch(r"[A-Z]{2}[A-Z0-9]{3}[0-9]{7}", value) else ""


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False).encode()).hexdigest()


def import_library(path):
    stats = Counter(dict.fromkeys(("rows","missingTitleOrArtist","invalidISRC","invalidApple","invalidOccurrences"),0))
    groups = defaultdict(list)
    identities = defaultdict(set)
    originals = []
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, strict=True)
        if not reader.fieldnames or len(set(reader.fieldnames)) != len(reader.fieldnames) or not set(COLUMNS).issubset(reader.fieldnames):
            raise ValueError("Missing or duplicate Apple export columns")
        for number, row in enumerate(reader, 1):
            stats["rows"] += 1
            if None in row or any(row[c] is None for c in COLUMNS):
                raise ValueError(f"Uneven CSV row {number}")
            originals.append(row)
            if not re.fullmatch(r"[0-9]+", clean(row["Occurrences"])):
                stats["invalidOccurrences"] += 1
            title, artist, album = (clean(row[c]) for c in COLUMNS[:3])
            if not title or not artist:
                stats["missingTitleOrArtist"] += 1
                continue
            code = isrc(row["ISRC"])
            apple = clean(row["Apple - id"])
            if apple and not re.fullmatch(r"[1-9][0-9]*", apple):
                apple = ""
                stats["invalidApple"] += 1
            if clean(row["ISRC"]) and not code:
                stats["invalidISRC"] += 1
            meta = tuple(v.casefold() for v in (artist, title, album))
            for k in (("isrc", code), ("apple", apple)):
                if k[1]:
                    identities[k].add(meta)
            groups[meta].append((code, apple, artist, title, album, number))
    tracks = []
    for meta, entries in sorted(groups.items()):
        codes_by_apple = defaultdict(set)
        codes = {e[0] for e in entries if e[0]}
        apples = {e[1] for e in entries if e[1]}
        for code, apple, *_ in entries:
            if code and apple:
                codes_by_apple[apple].add(code)
        stats["conflictingMetadataGroups"] += int(len(codes) > 1 or (not codes and len(apples) > 1))
        clusters = defaultdict(list)
        unresolved_counts = Counter()
        for e in sorted(entries):
            code, apple = e[:2]
            candidates = codes_by_apple[apple]
            if not code and len(candidates) == 1:
                code = next(iter(candidates))
            if not code and not apple and meta[2] and len(codes) <= 1 and len(apples) <= 1:
                code = next(iter(codes), "")
                apple = next(iter(apples), "")
            key = ("isrc", code) if code else ("apple", apple) if apple else ("metadata", "")
            if key == ("metadata", "") and (not meta[2] or len(codes) > 1 or len(apples) > 1):
                unresolved_counts[meta] += 1
                key = ("unresolved-occurrence", str(unresolved_counts[meta]))
            clusters[key].append(e)
        for key, rows in sorted(clusters.items()):
            _, _, artist, title, album, _ = min(rows)
            tracks.append({"id": "lib-"+digest([meta, key])[:32], "title": title,
                           "creator": artist, "album": album, "isrc": key[1] if key[0]=="isrc" else "",
                           "appleIds": sorted({r[1] for r in rows if r[1]}),
                           "sourceRows": sorted(r[-1] for r in rows)})
    stats["identifierConflicts"] = sum(len(metas)>1 for metas in identities.values())
    stats["distinct"] = len(tracks)
    stats["mergedRows"] = sum(len(t["sourceRows"])-1 for t in tracks)
    return sorted(tracks, key=lambda t:t["id"]), originals, dict(stats)


def main():
    tracks, originals, stats = import_library(INPUT)
    PRIVATE.mkdir(parents=True, exist_ok=True, mode=0o700)
    write_json(PRIVATE/"originals.json", originals)
    write_json(PRIVATE/"library.json", {"inputSha256": hashlib.sha256(INPUT.read_bytes()).hexdigest(),
                                        "recordings": tracks, "statistics":stats})
    print(json.dumps(stats, sort_keys=True))


if __name__ == "__main__":
    main()

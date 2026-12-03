"""Fetch and normalize the licensed MagnaTagATune comparison archive."""
import argparse
import csv
import hashlib
import json
import logging
import os
import tempfile
import time
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "data/raw/magnatagatune"
BASE = "https://mirg.city.ac.uk/datasets/magnatagatune/"
HASHES = {
    "comparisons_final.csv": "cf210e087ed5b3f3f8b164626e1d2857cf0ba9ae66bd9229bafe042889107a98",
    "clip_info_final.csv": "cb6108a10d3a91f0bfd7d2fbec2382559d15f20c8d28093f14e12162a47a3e78",
    "annotations_final.csv": "99b94e95825d4fa576386a5367b9c96e0ec636e9f9c240aceb492f4728f68c3c",
}
GENRES = {
    "Classical": "classical clasical classic baroque opera operatic orchestral medieval",
    "Electronic": "electronic electronica electro techno trance house disco industrial",
    "Rock": "rock metal punk",
    "Jazz": "jazz jazzy blues funk funky",
    "Folk": "folk country celtic irish",
    "World": "world indian eastern arabic reggae tribal",
    "Ambient": "ambient",
    "Pop": "pop",
}
PALETTE = ["#ffae65", "#ab8aff", "#ff85ac", "#71d9da", "#fbd188", "#77ddb0", "#88abff", "#ea91ec", "#9daec5"]
GROUPS = [{"name": name, "color": color} for name, color in zip([*GENRES, "Unclassified"], PALETTE)]
PROVENANCE = {
    "dataset": "MagnaTagATune", "version": "comparisons-1",
    "attribution": "Edith Law, Olivier Gillet and collaborators (2009)",
    "sourceUrl": "https://mirg.city.ac.uk/codeapps/the-magnatagatune-dataset",
    "license": "CC BY-NC-SA 3.0", "licenseUrl": "https://creativecommons.org/licenses/by-nc-sa/3.0/",
    "modifications": "Clip votes aggregated by recording, tags grouped, subset selected and embedded.",
    "relationship": "Undirected relative listener preferences encoded as reciprocal directed arcs",
    "sourceSha256": HASHES,
}


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", delete=False, encoding="utf8") as f:
        json.dump(value, f, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        f.write("\n")
    if path.is_relative_to(ROOT / "public"):
        os.chmod(f.name, 0o644)
    os.replace(f.name, path)


def fetch(cache=CACHE):
    cache.mkdir(parents=True, exist_ok=True)
    for name, digest in HASHES.items():
        path = cache/name
        if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == digest:
            logging.info("Verified cache %s", name)
            continue
        for attempt in range(3):
            time.sleep(2**attempt)
            try:
                logging.info("Fetching %s, attempt %d", name, attempt+1)
                request = Request(BASE+name, headers={"User-Agent": "MediaGalaxy/1.0 (offline archive importer)"})
                with urlopen(request, timeout=60) as response:
                    body = response.read(32*1024*1024+1)
                if hashlib.sha256(body).hexdigest() != digest:
                    raise ValueError(f"Unexpected contents of {name}; review source revision")
                with tempfile.NamedTemporaryFile(dir=cache, delete=False) as tmp:
                    tmp.write(body)
                os.replace(tmp.name, path)
                break
            except (URLError, TimeoutError) as exc:
                logging.warning("%s: %s", name, exc)
                if attempt == 2 or isinstance(exc, HTTPError) and exc.code not in (429, 500, 502, 503, 504):
                    raise
                if isinstance(exc, HTTPError) and exc.code == 429:
                    delay = exc.headers.get("Retry-After", "4")
                    if not delay.isdecimal() or int(delay) > 60:
                        raise
                    time.sleep(int(delay))


def clean(text):
    return " ".join(unicodedata.normalize("NFKC", text or "").split())


def identity(row):
    artist, title = clean(row["artist"]), clean(row["title"])
    if not artist or not title:
        return None
    # The source recording URL is shared across excerpt offsets. Keep edition
    # qualifiers and distinct recordings even when artist and title collide.
    recording = clean(unquote(row["original_url"])) or clean(row["album"])+"|"+clean(row["track_number"])
    key = json.dumps([artist.casefold(), title.casefold(), recording], ensure_ascii=False)
    return "mtt-"+hashlib.sha256(key.encode()).hexdigest()[:24]


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        yield from csv.DictReader(stream, delimiter="\t", strict=True)


def pair_counts(row, clips):
    ids = [clips.get(row[f"clip{i}_id"]) for i in (1, 2, 3)]
    if None in ids or len(set(ids)) != 3:
        return []
    votes = [int(row[f"clip{i}_numvotes"]) for i in (1, 2, 3)]
    if min(votes) < 0 or sum(votes) == 0:
        raise ValueError("Invalid comparison votes")
    return [(tuple(sorted((ids[(i+1)%3], ids[(i+2)%3]))), v, sum(votes)) for i, v in enumerate(votes)]


def normalize(cache=CACHE):
    records, clips = {}, {}
    stats = Counter()
    for row in rows(cache/"clip_info_final.csv"):
        stats["clipRows"] += 1
        track = identity(row)
        if track is None:
            stats["missingIdentity"] += 1
            continue
        clip = row["clip_id"]
        if clip in clips and clips[clip] != track:
            raise ValueError(f"Conflicting recording for clip {clip}")
        clips[clip] = track
        records.setdefault(track, {"id": track, "title": clean(row["title"]), "creator": clean(row["artist"])})
    stats["recordingIdentities"] = len(records)
    stats["collapsedClipRows"] = len(clips)-len(records)
    counts = defaultdict(lambda: [0, 0])
    for row in rows(cache/"comparisons_final.csv"):
        stats["comparisonRows"] += 1
        evidence = pair_counts(row, clips)
        if not evidence:
            stats["unresolvedOrSelfTriplets"] += 1
        for pair, favorable, total in evidence:
            counts[pair][0] += favorable
            counts[pair][1] += total
    edges = defaultdict(list)
    for (a, b), (votes, total) in sorted(counts.items()):
        if votes == 0:
            continue
        for src, dst in [(a, b), (b, a)]:
            edges[src].append({"to": dst, "weight": votes/total, "votes": votes, "comparisons": total})
    tags = defaultdict(Counter)
    for row in rows(cache/"annotations_final.csv"):
        track = clips.get(row["clip_id"])
        if track in edges:
            tags[track].update(clean(k).casefold() for k,v in row.items() if k not in ("clip_id","mp3_path") and v == "1")
    output = []
    for track, adjacent in sorted(edges.items()):
        labels = tags[track]
        scores = [sum(labels[t] for t in terms.split()) for terms in GENRES.values()]
        group = scores.index(max(scores)) if max(scores) else len(GENRES)
        output.append({**records[track], "group": group, "tags": sorted(labels),
                       "edges": sorted(adjacent, key=lambda e: (-e["weight"], e["to"]))})
    stats["supportedRecordings"] = len(output)
    stats["positivePairs"] = sum(map(len, edges.values()))//2
    return {"stats": dict(stats), "nodes": output}


def load_archive(cache=CACHE):
    """Resume after the last verified normalization of the pinned source revision."""
    fetch(cache)
    data_path = cache / "normalized.json"
    manifest_path = cache / "normalized-manifest.json"
    recipe = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    expected = {"sourceSha256": HASHES, "normalizerSha256": recipe}
    if data_path.is_file() and manifest_path.is_file():
        try:
            manifest = json.loads(manifest_path.read_bytes())
            data = data_path.read_bytes()
            if manifest == {**expected, "outputSha256": hashlib.sha256(data).hexdigest()}:
                logging.info("Resuming from normalized archive")
                return json.loads(data)
        except (ValueError, OSError):
            logging.warning("Unreadable normalized checkpoint; rebuilding")
    archive = normalize(cache)
    write_json(data_path, archive)
    digest = hashlib.sha256(data_path.read_bytes()).hexdigest()
    write_json(manifest_path, {**expected, "outputSha256": digest})
    return archive


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=CACHE)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    archive = load_archive(args.cache)
    print(archive["stats"])

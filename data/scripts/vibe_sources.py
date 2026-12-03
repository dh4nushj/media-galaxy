"""Prepare private, read-only inputs for a bounded recommendation trial."""
import argparse
import hashlib
import json
import math
import os

import numpy as np

from apple_enrich import AB, FEATURES, Cache, batches, match, search, vector
from apple_import import PRIVATE
from music_archive import write_json

REVIEW = PRIVATE / "vibe-review"
HIGH = "https://acousticbrainz.org/api/v1/high-level"
MOOD = ("relaxed", "aggressive", "sad", "happy", "party")
TEXTURE = ("acoustic", "electronic", "dark", "instrumental")
SESSION_API = "https://labs.api.listenbrainz.org/similar-recordings/json"
ALGORITHM = "session_based_days_7500_session_300_contribution_5_threshold_15_limit_50_skip_30_top_n_listeners_1000"
HEADS = {**{"mood_" + key: key for key in (*MOOD, *TEXTURE[:2])},
         "timbre": "dark", "voice_instrumental": "instrumental"}


def read(path):
    return json.loads(path.read_bytes())


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def predictions(doc):
    """Use a named class, never the winning class's unsigned probability."""
    result = {}
    heads = doc.get("highlevel") if isinstance(doc, dict) else None
    if not isinstance(heads, dict):
        return result
    for head, label in HEADS.items():
        entry = heads.get(head)
        if not isinstance(entry, dict):
            continue
        classes, version = entry.get("all"), entry.get("version")
        if not isinstance(classes, dict) or not isinstance(version, dict):
            continue
        value = classes.get(label)
        model = version.get("models_essentia_git_sha")
        if (isinstance(value, (float, int)) and not isinstance(value, bool)
                and math.isfinite(value) and 0 <= value <= 1 and isinstance(model, str) and model):
            result[label] = {"value": value, "model": model}
    return result


def review_seeds(nodes, requested, matches, features, extra=6):
    """Supplement requested cases by greedily covering new strata, before scoring."""
    if not isinstance(requested, list) or any(not isinstance(key, str) for key in requested):
        raise ValueError("The private seed manifest must be an array of recording IDs")
    by_id = {n["id"]: n for n in nodes}
    seeds = list(dict.fromkeys(requested))
    if any(i not in by_id for i in seeds):
        raise ValueError("Requested ID is absent from this catalog")
    loudness = [v[3] for v in features.values()]
    boundaries = np.quantile(loudness, [1/3, 2/3]) if loudness else []
    strata = {}
    for n in nodes:
        values = features.get(matches.get(n["id"], {}).get("mbid"))
        if n["year"] and values and n["tags"]:
            strata[n["id"]] = (n["group"], n["year"] // 10, int(np.searchsorted(boundaries, values[3])))
    for _ in range(extra):
        chosen = [strata[i] for i in seeds if i in strata]
        credits = {by_id[i]["creator"].casefold() for i in seeds}
        candidates = [i for i in strata if i not in seeds and by_id[i]["creator"].casefold() not in credits]
        if not candidates:
            break
        def priority(i):
            counts = [sum(row[k] == val for row in chosen) for k, val in enumerate(strata[i])]
            return (sum(c == 0 for c in counts), -sum(counts))
        seeds.append(max(sorted(candidates), key=priority))
    return seeds


def session_rows(rows, seed_mbid):
    # Preserve direction and native source units. Other references are irrelevant.
    pairs = {}
    for row in rows or []:
        if not isinstance(row, dict) or row.get("reference_mbid") != seed_mbid:
            continue
        target, raw = row.get("recording_mbid"), row.get("score")
        if isinstance(target, str) and target != seed_mbid and type(raw) in (float, int) and math.isfinite(raw) and raw > 0:
            pairs[target] = max(raw, pairs.get(target, 0))
    return pairs


def prepare(online, contact, limit, listeners=False):
    lib_path = PRIVATE / "library.json"
    graph_path = PRIVATE / "hybrid.json"
    info_path = PRIVATE / "enrichment.json"
    lib, graph, info = map(read, (lib_path, graph_path, info_path))
    tracks = {t["id"]: t for t in lib["recordings"]}
    if (info["inputSha256"] != lib["inputSha256"] or graph.get("source") != "apple-private"
            or graph.get("provenance", {}).get("mode") != "hybrid"
            or set(tracks) != {n["id"] for n in graph["nodes"]}):
        raise ValueError("Inconsistent private input snapshots")
    matches, features = info["matches"], info["features"]
    request_path = REVIEW / "requested.json"
    seeds = review_seeds(graph["nodes"], read(request_path) if request_path.exists() else [],
                         matches, features)
    cache = Cache(online, contact, limit, directory=REVIEW / "responses")
    # Limit fresh identity queries to review seeds. Never change the deployed baseline.
    missing = [tracks[i] for i in seeds if matches.get(i, {}).get("status") != "matched" and tracks[i]["isrc"]]
    for group in batches(missing, 12):
        rows = search(cache, " OR ".join("isrc:" + t["isrc"] for t in group))
        if rows is not None:
            for t in group:
                matches[t["id"]] = match(t, rows)
    mbids = sorted({m["mbid"] for m in matches.values() if m["status"] == "matched"})
    needed = [matches[i]["mbid"] for i in seeds if matches.get(i, {}).get("status") == "matched"
              and matches[i]["mbid"] not in features]
    for group in batches(sorted(set(needed)), 25):
        doc = cache.get(AB, {"recording_ids": ";".join(group), "features": ";".join(FEATURES)})
        for mbid in group:
            values = vector((doc or {}).get(mbid, {}).get("0", {}))
            if values:
                features[mbid] = values
    high = {}
    for group in batches(mbids, 20):
        doc = cache.get(HIGH, {"recording_ids": ";".join(group)})
        for mbid in group:
            result = predictions((doc or {}).get(mbid, {}).get("0", {}))
            if result:
                high[mbid] = result
    session = {}
    reader = cache if listeners else Cache(False, "", directory=cache.directory)
    for seed in seeds:
        mbid = matches.get(seed, {}).get("mbid")
        if mbid:
            # Default to cached-only unless the optional source is explicitly selected.
            rows = reader.get(SESSION_API, {"algorithm": ALGORITHM, "recording_mbids": mbid}, expect_rows=True)
            if rows is not None:
                session[mbid] = session_rows(rows, mbid)
    snapshot = {"session": session, "seeds": seeds, "matches": matches, "low": features, "high": high,
                "inputs": {p.name: sha(p) for p in (lib_path, graph_path, info_path)},
                "responses": {p.name: sha(p) for p in sorted((REVIEW / "responses").glob("*.json"))}}
    write_json(REVIEW / "snapshot.json", snapshot)
    print("Study seeds", len(seeds), "matched MBIDs", len(mbids), "high-level profiles", len(high),
          "new requests", cache.new, "deferred", cache.blocked)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--listeners", action="store_true", help="query session neighbors for review seeds only")
    parser.add_argument("--online", action="store_true")
    parser.add_argument("--limit", type=int, default=32, help="maximum new cached responses")
    args = parser.parse_args()
    contact = os.getenv("MUSICBRAINZ_CONTACT", "")
    if args.online and not contact:
        parser.error("Set MUSICBRAINZ_CONTACT to an approved contact")
    prepare(args.online, contact, args.limit, args.listeners)

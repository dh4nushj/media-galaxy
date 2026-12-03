"""Freeze a private, seed-disjoint listening trial using the four existing rankers."""
import argparse
from collections import Counter, defaultdict
from contextlib import closing
import hashlib
from itertools import combinations
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import sqlite3

from apple_enrich import Cache
from music_archive import write_json
from vibe_evaluate import CorroboratedRanker, MODES, load_ratings
from vibe_feedback import opinions, queue
from vibe_rank import Ranker, profiles
from vibe_sources import ALGORITHM, REVIEW, SESSION_API, read, review_seeds, session_rows, sha

DIRECTORY = REVIEW.parent / "vibe-review-2"
MANIFEST = DIRECTORY / "study.json"


def fingerprint(value):
    data = json.dumps(value, sort_keys=True, ensure_ascii=False, allow_nan=False).encode()
    return hashlib.sha256(data).hexdigest()


def allocate(rows, excluded, nodes, limit=48):
    """Sample ranked pairs, preserving original ranks and every same-direction attribution."""
    pool = defaultdict(dict)
    for row in rows:
        for mode in MODES:
            for rank, pick in enumerate(row[mode], 1):
                pair = (row["id"], pick["id"])
                if any(key not in nodes for key in pair) or pair[0] == pair[1]:
                    raise ValueError("Invalid recording pair")
                if frozenset(pair) not in excluded:
                    pool[pair][mode] = rank

    selected, used = [], set()
    artists, seeds, counts = Counter(), Counter(), Counter()
    while len(selected) < limit:
        available = [pair for pair in pool if frozenset(pair) not in used]
        if not available:
            break
        mode = min((m for m in MODES if any(m in pool[p] for p in available)), key=counts.__getitem__)
        def priority(pair):
            return (pool[pair][mode], seeds[pair[0]], artists[nodes[pair[1]]["creator"]], fingerprint(pair))
        pair = min((p for p in available if mode in pool[p]), key=priority)
        used.add(frozenset(pair))
        selected.append(pair)
        seeds[pair[0]] += 1
        artists[nodes[pair[1]]["creator"]] += 1
        counts.update(pool[pair].keys())
    return sorted(selected, key=lambda p: fingerprint(["blind-order-2", *p]))


def validate(doc):
    if fingerprint(doc["trial"]) != doc["studyId"]:
        raise ValueError("Frozen trial fingerprint mismatch")
    return doc["trial"]


def prepare(online=False):
    if MANIFEST.exists():
        return validate(read(MANIFEST))
    if (DIRECTORY/"feedback.sqlite3").exists():
        raise ValueError("Existing feedback requires its original frozen manifest")
    snapshot = read(REVIEW/"snapshot.json")
    first = read(REVIEW/"comparison.json")
    if sha(REVIEW/"snapshot.json") != first["snapshotSha256"]:
        raise ValueError("First study snapshot mismatch")
    first_id = hashlib.sha256((first["model"] + first["snapshotSha256"]).encode()).hexdigest()
    if first_id != first["studyId"] or snapshot["seeds"] != [r["id"] for r in first["rows"]]:
        raise ValueError("First review identity or seed order differs")
    excluded = {frozenset(p) for p in load_ratings(REVIEW/"feedback.sqlite3", first["studyId"], queue(first))}
    path = REVIEW.parent/"hybrid.json"
    if sha(path) != snapshot["inputs"]["hybrid.json"]:
        raise ValueError("Graph revision differs from frozen input")
    graph = read(path)
    nodes = {n["id"]: n for n in graph["nodes"]}
    cohort = profiles(snapshot)
    fresh = [n for n in nodes.values() if n["id"] in cohort and n["id"] not in snapshot["seeds"]]
    seeds = review_seeds(fresh, [], snapshot["matches"], snapshot["low"], extra=10)
    contact = os.getenv("MUSICBRAINZ_CONTACT")
    if online and not contact:
        raise ValueError("Online collection requires MUSICBRAINZ_CONTACT")
    cache = Cache(online, contact or "", len(seeds), directory=DIRECTORY/"responses")
    sessions = dict(snapshot["session"])
    for seed in seeds:
        mbid = cohort[seed].recording
        rows = cache.get(SESSION_API, {"algorithm": ALGORITHM, "recording_mbids": mbid}, expect_rows=True)
        if rows is not None:
            sessions[mbid] = session_rows(rows, mbid)
    observed = {(n["id"], e["to"]): e for n in nodes.values() for e in n["edges"] if e["kind"] == "observed"}
    ranker = Ranker(cohort, sessions, observed)
    strict = CorroboratedRanker(cohort, sessions, observed)

    def rankings(seed):
        return {"id": seed, "previous": seed in snapshot["seeds"],
                "baseline": [dict(e, id=e["to"]) for e in nodes[seed]["edges"][:3]],
                "close": ranker.rank(seed, "close"), "neighbor": ranker.rank(seed, "neighbor"),
                "corroborated": strict.rank(seed, "close")}

    rows = [rankings(i) for i in seeds]
    # Cached-only fallback: retain a distinct, explicitly flagged repeat-seed stratum.
    if sum(len(r["neighbor"]) for r in rows) < 4:
        for old in snapshot["seeds"]:
            r = rankings(old)
            if any(frozenset((old,p["id"])) not in excluded for p in r["neighbor"]):
                rows.append(r)
                if sum(len(r["neighbor"]) for r in rows) >= 8:
                    break
    pairs = allocate(rows, excluded, nodes)
    keys = {k for pair in pairs for k in pair}
    trial = {"protocol": "second-blind-v1", "firstStudy": first["studyId"],
             "snapshot": first["snapshotSha256"], "sessionAlgorithm": ALGORITHM,
             "sourceReceipts": {p.name: sha(p) for p in sorted((DIRECTORY/"responses").glob("*.json"))},
             "scorerHashes": {s: sha(Path(__file__).with_name(s)) for s in ("vibe_rank.py","vibe_evaluate.py")},
             "rows": rows, "pairs": [list(p) for p in pairs],
             "labels": {k: nodes[k]["title"]+" — "+nodes[k]["creator"] for k in sorted(keys)}}
    # Install once, without replacing an existing manifest in a concurrent preparation.
    DIRECTORY.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=DIRECTORY) as tmp:
        staged = Path(tmp)/"study.json"
        write_json(staged, {"studyId": fingerprint(trial), "trial": trial})
        try:
            os.link(staged, MANIFEST)
        except FileExistsError:
            return validate(read(MANIFEST))
    return trial


def stats(trial, answers):
    selected = set(map(tuple, trial["pairs"]))
    if answers.keys() - selected:
        raise ValueError("Rating outside the frozen queue")
    for group in ("all", "fresh", "previous"):
        rows = [r for r in trial["rows"] if group == "all" or r["previous"] == (group == "previous")]
        if not rows:
            continue
        print(f"\n{group}: {len(rows)} seeds")
        lists = {}
        for mode in MODES:
            ranked = {(r["id"], p["id"]): rank for r in rows for rank,p in enumerate(r[mode],1)}
            offered = ranked.keys() & selected
            lists[mode] = offered
            print(f"{mode}: available {len(ranked)} on {len({p[0] for p in ranked})} seeds; "
                  f"queued {len(offered)} on {len({p[0] for p in offered})} seeds")
            for k in (1,3):
                picks = [p for p in offered if ranked[p] <= k]
                votes = [answers[p] for p in picks if p in answers]
                if votes:
                    print(f"  top {k}: approved {sum(votes)}/{len(votes)} ({sum(votes)/len(votes):.1%}), "
                          f"rejected {1-sum(votes)/len(votes):.1%}; rated {len(votes)}/{len(picks)} queued")
        for a,b in combinations(MODES,2):
            print(f"  {a}/{b} shared: {len(lists[a] & lists[b])}")
            differences = []
            for row in rows:
                left = {p for p in lists[a] if p[0] == row["id"]}
                right = {p for p in lists[b] if p[0] == row["id"]}
                if left and right and (left | right) <= answers.keys():
                    differences.append(sum(answers[p] for p in left)/len(left)
                                       - sum(answers[p] for p in right)/len(right))
            if differences:
                delta = 100 * sum(differences)/len(differences)
                print(f"    within-seed approval difference {a} minus {b}: {delta:+.1f} points "
                      f"on {len(differences)} fully judged shared seeds")


def report():
    doc = read(MANIFEST)
    trial = validate(doc)
    path = DIRECTORY/"feedback.sqlite3"
    primary, discovery = {}, {}
    if path.exists():
        with closing(sqlite3.connect(path.as_uri()+"?mode=ro", uri=True)) as db:
            primary = opinions(db, doc["studyId"])
            discovery = opinions(db, doc["studyId"]+"/discovery")
    for label, answers in (("Atmosphere fit", primary), ("Interesting discovery (optional)", discovery)):
        print(f"{label}: {len(answers)}/{len(trial['pairs'])} judged")
        if any(type(v) != int or v not in (0,1) for v in answers.values()):
            raise ValueError("Invalid rating")
        stats(trial, answers)
    print("One listener and a small, stratified sample. Rates describe judged pairs only; "
          "shared candidates and repeated seeds are dependent.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare","report"))
    parser.add_argument("--online", action="store_true", help="query Labs for fresh seed MBIDs before freezing")
    args = parser.parse_args()
    if args.action == "prepare":
        trial = prepare(args.online)
        print("Frozen distinct pairs:", len(trial["pairs"]))
        stats(trial, {})
    else:
        report()

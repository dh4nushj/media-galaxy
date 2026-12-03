"""Compare frozen imports locally, prepare a masked queue, or resume its two questions."""
import argparse
from collections import Counter, defaultdict
from contextlib import closing
from hashlib import sha256
from pathlib import Path
import re
import sqlite3

import ai_curator as curator
from vibe_evaluate import load_ratings
from vibe_feedback import opinions, open_reviews, queue, record
from vibe_rank import Ranker, profiles
from vibe_second import validate as validate_second
from vibe_study import evidence

MODES = {"baseline": "Acoustic", "close": "Close vibe", "neighbor": "Listener-supported"}
QUESTIONS = ("Does the atmosphere fit?", "Would this be an interesting musical discovery?")


def read(path):
    return curator.decode(curator.private_path(path).read_bytes())


def history():
    base = curator.PRIVATE
    folder = base / "vibe-review"
    first = read(folder / "comparison.json")
    snapshot_file = folder / "snapshot.json"
    digest = curator.sha(snapshot_file.read_bytes())
    if first["snapshotSha256"] != digest or first["studyId"] != sha256((first["model"] + digest).encode()).hexdigest():
        raise ValueError("First study snapshot mismatch")
    snapshot = read(snapshot_file)
    for name in ("library.json", "hybrid.json"):
        if curator.sha((base / name).read_bytes()) != snapshot["inputs"][name]:
            raise ValueError("Catalog revision differs from the original evaluation")
    second = read(base / "vibe-review-2/study.json")
    trial = validate_second(second)
    if trial["firstStudy"] != first["studyId"] or trial["snapshot"] != digest:
        raise ValueError("Study revisions disagree")
    one = load_ratings(folder / "feedback.sqlite3", first["studyId"], queue(first))
    expected = list(map(tuple, trial["pairs"]))
    db = base / "vibe-review-2/feedback.sqlite3"
    two = load_ratings(db, second["studyId"], expected)
    with closing(sqlite3.connect(db.as_uri() + "?mode=ro", uri=True)) as conn:
        disco = opinions(conn, second["studyId"] + "/discovery")
    if disco.keys() - two.keys() or any(v not in (0, 1) for v in disco.values()):
        raise ValueError("Discovery answers outside the second study")
    if one.keys() & two.keys():
        raise ValueError("Overlapping listening studies")
    return first, trial, snapshot, one, two, disco


def historical_lists(seeds, first, trial, snapshot):
    nodes = {r["id"]: r for r in read(curator.PRIVATE / "hybrid.json")["nodes"]}
    observed = {(n["id"], e["to"]): e for n in nodes.values() for e in n["edges"] if e["kind"] == "observed"}
    ranker = Ranker(profiles(snapshot), snapshot["session"], observed)
    frozen = {r["id"]: r for r in first["rows"] + trial["rows"]}
    picks = []
    for seed in seeds:
        row = frozen.get(seed)
        if row is None:
            row = {"baseline": [dict(e, id=e["to"]) for e in nodes[seed]["edges"][:3]],
                   "close": ranker.rank(seed, "close"), "neighbor": ranker.rank(seed, "neighbor")}
        for mode, name in MODES.items():
            for rank, rec in enumerate(row[mode][:3], 1):
                why = evidence(rec)
                if mode == "baseline":
                    why = rec["source"]
                    if "distance" in rec:
                        why += f', scaled descriptor distance {rec["distance"]:.3f}'
                picks.append({"seedId": seed, "recordingId": rec["id"], "rank": rank, "method": name,
                              "explanation": why})
    return picks


def fraction(pairs, answers):
    votes = [answers[p] for p in pairs if p in answers]
    return f"{sum(votes)}/{len(votes)} ({sum(votes)/len(votes):.1%})" if votes else "unrated"


def history_table(first, trial, one, two, disco):
    lines = ["| Study | Method | Atmosphere approvals / judged | Discovery approvals / judged |",
             "|---|---|---:|---:|"]
    for study, rows, primary, secondary in [(1, first["rows"], one, {}), (2, trial["rows"], two, disco)]:
        methods = MODES if study == 1 else {**MODES, "corroborated": "Corroborated"}
        for mode, name in methods.items():
            pairs = {(r["id"], rec["id"]) for r in rows for rec in r[mode][:3]}
            lines.append(f"| {study} | {name} | {fraction(pairs, primary)} | {fraction(pairs, secondary)} |")
    return lines


def pair(pick):
    return pick["seedId"], pick["recordingId"]


def blind_pairs(ai, controls, excluded, limit=24):
    """Reserve four comparator slots, then balance seeds and AI objectives across the rest."""
    used = {frozenset(p) for p in excluded}
    selected, seeds, groups = [], Counter(), Counter()
    for pool, stop in [(controls, 4), (ai, limit), (controls, limit)]:
        while len(selected) < stop:
            available = [p for p in pool if frozenset(pair(p)) not in used]
            if not available:
                break
            def priority(p):
                return (seeds[p["seedId"]], groups[(p["method"], p.get("category"))],
                        p["rank"], curator.sha(curator.encode(pair(p)).encode()))
            pick = min(available, key=priority)
            selected.append(pair(pick))
            used.add(frozenset(pair(pick)))
            seeds[pick["seedId"]] += 1
            groups[(pick["method"], pick.get("category"))] += 1
    return sorted(selected, key=lambda p: curator.sha(curator.encode(["blind-1", *p]).encode()))


def comparison(runs, showcases):
    catalog = curator.load_catalog()
    ai, abstentions, seeds, receipts = [], [], set(), {}
    for run in sorted(set(runs)):
        folder, req = curator.read_request(run)
        cached = read(folder / "import.json")
        result = curator.validate(catalog, req, cached["raw"])
        if cached != dict(result, run=run, raw=cached["raw"]):
            raise ValueError("Cached import disagrees with its raw response")
        receipts[run] = curator.sha(cached["raw"].encode())
        method = "AI " + req["mode"]
        seeds.update(req["pools"])
        ai.extend(dict(p, method=method) for p in result["recommendations"])
        abstentions.extend(dict(a, method=method) for a in result["abstentions"])
    first, trial, snapshot, one, two, disco = history()
    fits = one | two
    old = historical_lists(sorted(seeds), first, trial, snapshot)
    showcase_pairs = {pair(p) for p in ai if p["method"] == "AI direct" and p["seedId"] in showcases
                      and p["category"] == "atmosphere" and p["rank"] == 1}
    pairs = blind_pairs(ai, old, set(fits) | showcase_pairs)
    label = {r: f"{row['title']} — {row['creator']} ({row['album']})" for r, row in catalog.rows.items()}
    attributions = {p: [] for p in pairs}
    for pick in ai + old:
        key = pair(pick)
        if key in attributions:
            attributions[key].append([pick["method"], pick.get("category"), pick["rank"]])
    manifest = {"sources": [attributions[p] for p in pairs], "protocol": "semantic-blind-1", "imports": receipts,
                "pairs": pairs, "labels": {rid: label[rid] for p in pairs for rid in p},
                "withheldExamples": sorted(showcase_pairs)}
    listener_seeds = {r["id"] for r in trial["rows"]
                      if any((r["id"], p["id"]) in two for p in r["neighbor"])}
    lines = ["# Private curator comparison", "", "Review the blind queue before reading the named lists.",
             "", f"{len(one)} first-study and {len(two)} second-study directed pairs, one listener. "
             "First study asked only about atmosphere. Results below use exact directed matches.",
             "", *history_table(first, trial, one, two, disco), "",
             f"The follow-up listener-supported list covered {len(listener_seeds)} rated seeds. Lists overlap, and each "
             "method has a different coverage denominator. Historical rates cannot establish AI quality.", "",
             "Curator outputs carry model-declared musical judgments, identification metadata and an explicit "
             "limitation. This workflow accepts text only.", "",
             "The original lists below use the latest frozen ranks available for each seed. For seeds "
             "outside those reviews the same rankers run on the first cached snapshot and saved adjacency. "
             "Missing session coverage limits the listener-supported method.", ""]
    for run in receipts:
        _, req = curator.read_request(run)
        counts = list(map(len, req["pools"].values()))
        lines.append(f"- {req['mode']} · {req['model']} · {len(counts)} seeds, "
                     f"{min(counts)}–{max(counts)} candidates per seed. Frozen run `{run}`.")
    if len(receipts) == 2:
        left, right = [curator.read_request(run)[1] for run in receipts]
        if left["mode"] != right["mode"]:
            shared = left["pools"].keys() & right["pools"].keys()
            arms = [{pair(p) for p in ai if p["seedId"] in shared and p["method"] == "AI " + req["mode"]}
                    for req in (left, right)]
            lines.append(f"- Shared seeds {len(shared)}. Picks per arm {len(arms[0])} and {len(arms[1])}, "
                         f"with {len(set.intersection(*arms))} common directed pairs.")
    for method in sorted({p["method"] for p in ai}):
        for category in curator.CATEGORIES:
            picks = {pair(p) for p in ai if p["method"] == method and p["category"] == category}
            lines.append(f"- {method}, {category}, {len(picks)} picks. Historical atmosphere "
                         f"{fraction(picks, fits)}, discovery {fraction(picks, disco)}.")
    lines += ["", f"The fresh queue has {len(pairs)} distinct pairs. It withholds {len(showcase_pairs)} "
              "direct first-choice examples reserved for the handoff and all historical pairs in either direction. "
              "It reserves up to four comparison slots, balances seeds and objectives, and masks all sources and ranks. "
              "This exploratory sample measures judgments on queued pairs. Candidate availability limits arm comparisons.", ""]
    for seed in sorted(seeds):
        lines += ["## " + label[seed], ""]
        for method in [*MODES.values(), *sorted({p["method"] for p in ai + abstentions})]:
            lines += ["### " + method, ""]
            rows = [p for p in old + ai if p["seedId"] == seed and p["method"] == method]
            for p in rows:
                key = pair(p)
                detail = ""
                if "category" in p:
                    detail = f" · {p['category']} (AI-inferred)"
                lines.append(f"- Rank {p['rank']}{detail} · {label[key[1]]}. {p['explanation']}")
                if detail:
                    lines.append(f"  Characteristics include {', '.join(p['characteristics'])}. "
                                 f"Limitation — {p['uncertainty']}")
                if key in fits:
                    lines.append(f"  Previously judged atmosphere {'yes' if fits[key] else 'no'}. "
                                 f"Discovery { {0:'no', 1:'yes'}.get(disco.get(key), 'unrated')}.")
            reasons = [a for a in abstentions if a["seedId"] == seed and a["method"] == method]
            lines.extend(f"- {a['category']} abstention — {a['reason']}" for a in reasons)
            if not rows and not reasons:
                lines.append("Seed outside this AI arm." if method.startswith("AI") else "No qualifying candidates.")
            lines.append("")
    report = ("\n".join(lines) + "\n").encode()
    manifest["comparisonSha256"] = curator.sha(report)
    study = curator.sha(curator.encode(manifest).encode())
    folder = curator.DIRECTORY / "reviews" / study
    curator.freeze(folder / "comparison.md", report)
    curator.freeze(folder / "study.json", curator.encode(manifest).encode())
    return study


def review(study, action):
    if not re.fullmatch("[0-9a-f]{64}", study):
        raise ValueError("Invalid study ID")
    folder = curator.private_path(curator.DIRECTORY / "reviews" / study)
    manifest = read(folder / "study.json")
    if curator.sha(curator.encode(manifest).encode()) != study:
        raise ValueError("Blind queue revision differs")
    pairs = list(map(tuple, manifest["pairs"]))
    path = curator.private_path(folder / "feedback.sqlite3")
    if action == "summary" and not path.exists():
        print(f"0/{len(pairs)} pairs reviewed")
        return
    with closing(open_reviews(folder) if action == "rate" else
                 sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        ids = [study + "/" + c for c in curator.CATEGORIES]
        responses = [opinions(db, key) for key in ids]
        if action == "summary":
            for label, answers in zip(curator.CATEGORIES, responses):
                print(label, f"{len(answers)}/{len(pairs)} judged,", fraction(pairs, answers), "approved")
            groups = defaultdict(set)
            for p, sources in zip(pairs, manifest["sources"], strict=True):
                for method, category, _ in sources:
                    groups[(method, category or "control")].add(p)
            for group, subset in sorted(groups.items()):
                print(*group, "picks:", len(subset), "atmosphere", fraction(subset, responses[0]),
                      "discovery", fraction(subset, responses[1]))
            return
        for p in pairs:
            if all(p in a for a in responses):
                continue
            print("\nSeed:", manifest["labels"][p[0]], "\nCandidate:", manifest["labels"][p[1]])
            for question, key, answers in zip(QUESTIONS, ids, responses):
                if p in answers:
                    continue
                while True:
                    try:
                        answer = input(question + " [y/n/s to skip/q to quit] ").strip().lower()
                    except EOFError:
                        return
                    if answer == "q":
                        return
                    if answer in ("y", "n"):
                        record(db, key, p, answer == "y")
                        break
                    if answer == "s":
                        break


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    prep = commands.add_parser("prepare")
    prep.add_argument("runs", nargs="+")
    prep.add_argument("--showcases", type=Path, help="private JSON seed IDs whose direct top atmosphere pick is disclosed")
    for action in ("rate", "summary"):
        commands.add_parser(action).add_argument("study")
    args = parser.parse_args()
    if args.action == "prepare":
        print(comparison(args.runs, read(args.showcases) if args.showcases else []))
    else:
        review(args.study, args.action)


if __name__ == "__main__":
    main()

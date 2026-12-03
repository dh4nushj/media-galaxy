"""Blind, local listening review of the baseline and close-vibe top three."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import sqlite3

from vibe_sources import REVIEW, read


def queue(report):
    pairs = defaultdict(set)
    for row in report["rows"]:
        for method in ("baseline", "close"):
            for candidate in row[method][:3]:
                pairs[(row["id"], candidate["id"])].add(method)

    def order(pair):
        return hashlib.sha256("|".join((report["studyId"], *pair)).encode()).digest()

    return {pair: pairs[pair] for pair in sorted(pairs, key=order)}


def open_reviews(directory):
    path = Path(directory)/"feedback.sqlite3"
    # The file contains personal opinions. Restrict permissions at creation.
    path.touch(mode=0o600, exist_ok=True)
    db = sqlite3.connect(path)
    db.execute("""CREATE TABLE IF NOT EXISTS judgements (
        study TEXT, seed TEXT, candidate TEXT, fits INTEGER NOT NULL CHECK(fits IN (0, 1)),
        PRIMARY KEY(study, seed, candidate))""")
    return db


def record(db, study, pair, fits):
    with db:
        db.execute("INSERT OR REPLACE INTO judgements VALUES (?, ?, ?, ?)", (study, *pair, fits))


def opinions(db, study):
    return {(s, t): v for s, t, v in db.execute(
        "SELECT seed, candidate, fits FROM judgements WHERE study = ?", (study,))}


def summary(pairs, judgments):
    totals = {m: Counter(offered=0, judged=0, fits=0) for m in ("baseline", "close")}
    for pair, methods in pairs.items():
        for method in methods:
            totals[method]["offered"] += 1
            if pair in judgments:
                totals[method]["judged"] += 1
                totals[method]["fits"] += judgments[pair]
    return totals


def paired_summary(pairs, judgments):
    """Compare within seeds where both systems offered candidates and all were rated."""
    by_seed = defaultdict(dict)
    for pair, methods in pairs.items():
        by_seed[pair[0]][pair] = methods
    differences = []
    for group in by_seed.values():
        ratings = summary(group, judgments)
        if all(r["offered"] > 0 and r["judged"] == r["offered"] for r in ratings.values()):
            differences.append(ratings["close"]["fits"]/ratings["close"]["judged"]
                               - ratings["baseline"]["fits"]/ratings["baseline"]["judged"])
    return {"completedPairedSeeds": len(differences),
            "meanWithinSeedFitRateDifference": sum(differences)/len(differences) if differences else None}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("rate", "summary"))
    parser.add_argument("--second", action="store_true", help="use the separate frozen follow-up review")
    args = parser.parse_args()
    directory = REVIEW
    if args.second:
        from vibe_second import DIRECTORY, MANIFEST, report as second_summary, validate
        if args.action == "summary":
            second_summary()
            return
        directory = DIRECTORY
        manifest = read(MANIFEST)
        trial = validate(manifest)
        report = {"studyId": manifest["studyId"], "labels": trial["labels"]}
        pairs = list(map(tuple, trial["pairs"]))
    else:
        report = read(REVIEW/"comparison.json")
        pairs = queue(report)
    db = open_reviews(directory)
    try:
        judgments = opinions(db, report["studyId"])
        if args.action == "summary":
            print(json.dumps({"top3": summary(pairs, judgments),
                              "paired": paired_summary(pairs, judgments)}, indent=2))
            return
        for pair in pairs:
            if pair in judgments:
                continue
            seed, candidate = (report["labels"][i] for i in pair)
            print(f"\nListen to the seed, {seed}, then the candidate, {candidate}.")
            while True:
                try:
                    answer = input("Does the atmosphere fit? [f] fits, [n] doesn't, [s] skip, [q] quit: ").strip().lower()
                except EOFError:
                    return
                if answer == "q":
                    return
                if answer in {"f", "n"}:
                    record(db, report["studyId"], pair, answer == "f")
                    if args.second:
                        while True:
                            try:
                                extra = input("Interesting musical discovery? [y] yes, [n] no, "
                                              "[Enter] skip, [q] quit: ").strip().lower()
                            except EOFError:
                                return
                            if extra == "q":
                                return
                            if extra in {"y", "n"}:
                                record(db, report["studyId"]+"/discovery", pair, extra == "y")
                                break
                            if not extra:
                                break
                    break
                if answer == "s":
                    break
    finally:
        db.close()


if __name__ == "__main__":
    main()

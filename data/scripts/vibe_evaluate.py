"""Audit the frozen blind trial and evaluate a separately identified offline challenger."""
from collections import defaultdict
from contextlib import closing
from hashlib import sha256
from itertools import combinations
from os import replace
from statistics import median
import sqlite3
from tempfile import NamedTemporaryFile

from apple_import import PRIVATE
from vibe_feedback import paired_summary, queue
from vibe_rank import Ranker, WEIGHTS, profiles
from vibe_sources import read, sha
from vibe_study import evidence, study

MODES = ("baseline", "close", "neighbor", "corroborated")


class CorroboratedRanker(Ranker):
    """Keep the original thresholds and ordering, require support outside AcousticBrainz."""
    @staticmethod
    def assess(mode, signals, detail, weights):
        score, reason = Ranker.assess(mode, signals, detail, weights)
        if mode == "close" and score is not None:
            if "listener" not in signals and signals.get("style", 0) < .20:
                return None, "missing cross-source corroboration"
        return score, reason


def load_ratings(path, study_id, expected):
    """Validate before collapsing rows into a mapping. Other studies stay isolated."""
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("Feedback database failed integrity check")
        ratings = {}
        for seed, target, fits in db.execute(
                "SELECT seed, candidate, fits FROM judgements WHERE study=?", (study_id,)):
            pair = (seed, target)
            if pair in ratings or type(fits) != int or fits not in (0, 1):
                raise ValueError(f"Duplicate or invalid rating for {pair}")
            ratings[pair] = fits
    missing, extra = set(expected) - ratings.keys(), ratings.keys() - set(expected)
    if missing or extra:
        raise ValueError(f"Queue mismatch. Missing {sorted(missing)}. Unexpected {sorted(extra)}.")
    return ratings


def ranked_pairs(rows, mode, k):
    return {(row["id"], pick["id"]) for row in rows for pick in row[mode][:k]}


def tally(pairs, ratings):
    rated = [ratings[pair] for pair in pairs if pair in ratings]
    return len(pairs), len(rated), sum(rated)


def rate(pairs, ratings):
    _, judged, fits = tally(pairs, ratings)
    return f"{fits}/{judged} ({fits/judged:.1%})" if judged else "unmeasured"


def indicators(pick):
    s, d = pick["signals"], pick["detail"]
    def level(key, cutoff):
        if key not in s:
            return "missing"
        return "above" if s[key] >= cutoff else "below"
    aggression = d.get("mood", {}).get("aggressive")
    return {
        "Style overlap (0.20)": level("style", .20),
        "Acoustic agreement (0.60)": level("acoustics", .60),
        "Mood agreement (0.68)": level("mood", .68),
        "Texture agreement (0.68)": level("texture", .68),
        "Aggression prediction gap (>0.65)": ("missing" if not aggression else
                                              str(abs(aggression[0]-aggression[1]) > .65)),
        "Session evidence": "returned" if "sessionScore" in d else "unknown",
    }


def analyze(private=PRIVATE):
    folder = private/"vibe-review"
    frozen = read(folder/"comparison.json")
    snapshot = read(folder/"snapshot.json")
    digest = sha(folder/"snapshot.json")
    study_id = sha256((frozen["model"] + digest).encode()).hexdigest()
    if frozen["snapshotSha256"] != digest or frozen["studyId"] != study_id:
        raise ValueError("Comparison does not identify this snapshot")
    for name in ("hybrid.json", "library.json", "enrichment.json"):
        if sha(private/name) != snapshot["inputs"][name]:
            raise ValueError("Source catalog revision differs from the frozen study")
    graph = read(private/"hybrid.json")
    replay = study(snapshot, graph, read(private/"enrichment.json"))
    if any(replay[key] != frozen[key] for key in ("model", "rows", "labels")):
        raise ValueError("Ranked trial or label attribution differs from replay")
    rows = replay["rows"]
    planned = queue(frozen)
    ratings = load_ratings(folder/"feedback.sqlite3", study_id, planned)
    nodes = {n["id"]: n for n in graph["nodes"]}
    observed = {(n["id"], e["to"]): e for n in nodes.values() for e in n["edges"] if e["kind"] == "observed"}
    ranker = CorroboratedRanker(profiles(snapshot), snapshot["session"], observed)
    varied = dict(WEIGHTS, mood=1.2*WEIGHTS["mood"], texture=.8*WEIGHTS["texture"])
    overlaps = []
    for row in rows:
        row["corroborated"] = ranker.rank(row["id"], "close")
        base = {p["id"] for p in row["corroborated"]}
        alt = {p["id"] for p in ranker.rank(row["id"], "close", varied)}
        # Compare measured recording level only where both values and a scale exist.
        anchor = ranker.cohort.get(row["id"])
        for mode in ("baseline", "close"):
            for pick in row[mode][:3]:
                target = ranker.cohort.get(pick["id"])
                if anchor and target and anchor.low and target.low and ranker.scale[3] > 0:
                    left, right = anchor.low[3], target.low[3]
                    if ranker.measured(left) and ranker.measured(right):
                        pick["levelGap"] = abs(left-right)/ranker.scale[3]
        if base or alt:
            overlaps.append(len(base & alt)/len(base | alt))
    text = render(rows, nodes, ratings, planned, overlaps, study_id)
    with NamedTemporaryFile(dir=folder, mode="w", encoding="utf8", delete=False) as out:
        out.write(text)
    replace(out.name, folder/"listening-results.md")


def render(rows, nodes, ratings, planned, overlaps, study_id):
    lines = ["# Private listening results", "", f"Study `{study_id}`. "
             f"{len(ratings)} distinct directed pairs, {sum(ratings.values())} fits, "
             f"{len(ratings)-sum(ratings.values())} does not fit. One listener, {len(rows)} seeds. "
             "The binary question measures atmospheric fit. Intensity of dislike was never asked.", "",
             "| Method | Seeds served | Abstained | Top 1 approval among rated | Top 3 approval among rated "
             "| Rated / offered (top 3) |", "|---|---:|---:|---:|---:|---:|"]
    for mode in MODES:
        pairs = ranked_pairs(rows, mode, 3)
        seeds = len({s for s, _ in pairs})
        offered, judged, _ = tally(pairs, ratings)
        lines.append(f"| {mode} | {seeds} | {len(rows)-seeds} | {rate(ranked_pairs(rows,mode,1), ratings)} "
                     f"| {rate(pairs,ratings)} | {judged}/{offered} |")
    old_counts = [tally(ranked_pairs(rows, mode, 3), ratings) for mode in ("baseline", "close")]
    if all(judged for _, judged, _ in old_counts):
        a, b = [fits/judged for _, judged, fits in old_counts]
        outcome = ("The close-vibe model led" if b > a else
                   "The acoustic baseline led" if a > b else "The original models tied")
        lines += ["", outcome + " on pooled approval in the two directly reviewed lists. "
                  "Their seed coverage differs. This comparison describes this listener and sample."]
    paired = paired_summary(planned, ratings)
    diff = paired["meanWithinSeedFitRateDifference"]
    lines += ["", f"Mean close minus baseline fit-rate difference across "
              f"{paired['completedPairedSeeds']} completely paired seeds: "
              + (f"{100*diff:+.1f} percentage points." if diff is not None else "unmeasured."), "",
              "### Shared recommendations", ""]
    for left, right in combinations(MODES, 2):
        common = ranked_pairs(rows,left,3) & ranked_pairs(rows,right,3)
        lines.append(f"- {left} / {right}: {len(common)} common pairs; approval {rate(common,ratings)}.")
    lines += ["", "### Evidence in the original blind review", "",
              "Each cell gives approvals / judged within that model. Shared pairs count once per model. "
              "Missing evidence is its own group. These are descriptive associations.", "",
              "| Signal | Condition | Baseline | Close |", "|---|---|---:|---:|"]
    groups = defaultdict(lambda: defaultdict(set))
    for row in rows:
        for mode in ("baseline", "close"):
            for pick in row[mode][:3]:
                if "signals" in pick:
                    for key in indicators(pick).items():
                        groups[key][mode].add((row["id"],pick["id"]))
    for (name, condition), modes in sorted(groups.items()):
        lines.append(f"| {name} | {condition} | {rate(modes['baseline'],ratings)} | {rate(modes['close'],ratings)} |")
    lines += ["", "### Listening findings", ""]
    for mode in ("baseline", "close"):
        gaps = defaultdict(list)
        for row in rows:
            for p in row[mode][:3]:
                if "levelGap" in p:
                    gaps[ratings[row["id"], p["id"]]].append(p["levelGap"])
        for verdict, values in sorted(gaps.items()):
            lines.append(f"- {mode}, {'fits' if verdict else 'does not fit'}: median absolute "
                         f"loudness gap {median(values):.2f} cohort IQRs across {len(values)} pairs.")
    old = ranked_pairs(rows, "close", 3)
    new = ranked_pairs(rows, "corroborated", 3)
    lost = old - new
    lines += ["", "Loudness is a level measurement and captures only part of perceived energy. "
              "Mood and texture agreement occurred in every accepted close candidate, including rejections. "
              "The original close system could use low-level descriptors from the same audio source as its "
              "only corroboration. The table above distinguishes known style overlap from missing tags.", "",
              f"The new list retained {rate(old & new, ratings)} approval among shared close candidates. "
              f"It also dropped {sum(ratings[p] for p in lost)} previously approved and "
              f"{sum(1-ratings[p] for p in lost)} previously rejected suggestions. "
              "Previously unseen suggestions need independent listening.", "", "### Decision", "",
              "Corroborated close matches must pass every original close gate plus a positive listener relationship "
              "or the original style-overlap threshold. This tests whether requiring a second source makes "
              "audio agreement more dependable. All eligible candidates were rescored; result slots can stay empty. "
              "Source corroboration is qualitative evidence, not calibrated confidence.", "",
              "This change was chosen after seeing the ratings. Its measured approval applies only to overlapping "
              "rated pairs. No independent holdout has been judged. The listening question also differs from "
              "broader discovery. Keep the deployed graph pending a fresh, seed-disjoint blind comparison. "
              "There are no popularity measurements or audited instrument labels to test popularity bias or "
              "attribute an individual rejection to a classifier error.", ""]
    if overlaps:
        lines.append(f"Mean top-three Jaccard under the original mood/texture weight perturbation "
                     f"is {sum(overlaps)/len(overlaps):.3f} over {len(overlaps)} nonempty unions.")
    for row in rows:
        seed = row["id"]
        def label(key):
            return nodes[key]["title"]+" — "+nodes[key]["creator"]
        lines += ["", "## "+label(seed), "", f"Tags: {', '.join(row['style']) or 'unknown'}. "
                  f"Decade: {row['decade'] or 'unknown'}.", ""]
        predictions = row["audioPredictions"]
        relevant = [f"{axis} {predictions[axis]['value']:.2f}" for axis in
                    ("aggressive", "acoustic", "electronic", "instrumental") if axis in predictions]
        lines += ["Source predictions for this seed (machine estimates): " +
                  (", ".join(relevant) or "unavailable") + ".", ""]
        for mode in MODES:
            picks = row[mode][:3]
            lines.append(f"**{mode}** · {rate(ranked_pairs([row],mode,3),ratings)}")
            lines.append("")
            for rank, p in enumerate(picks, 1):
                verdict = {1:"fits", 0:"does not fit", None:"unrated"}[ratings.get((seed,p["id"]))]
                context = (f"Legacy distance {p['distance']:.3f}. " if "distance" in p else "")
                lines.append(f"{rank}. {label(p['id'])} — {verdict}. {context}{evidence(p)}")
            if not picks:
                lines.append("Abstained.")
            lines.append("")
    return "\n".join(lines)+"\n"


if __name__ == "__main__":
    analyze()
    print("Wrote private listening-results.md")

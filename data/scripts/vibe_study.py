"""Compare the deployed graph with two offline rankings. All outputs are private."""
from collections import Counter
import hashlib
import math
import os
from tempfile import NamedTemporaryFile

import numpy as np

from apple_enrich import FEATURES
from apple_import import PRIVATE
from music_archive import write_json
from vibe_rank import Ranker, VERSION, WEIGHTS, profiles
from vibe_sources import ALGORITHM, REVIEW, read, sha


def coverage(snapshot, cohort, nodes):
    local_mbids = {p.recording for p in cohort.values()}
    sessions = snapshot["session"]
    return {
        "catalog": len(nodes), "uniqueIdentifiedWithCredits": len(cohort),
        "withHigh": sum(bool(p.high) for p in cohort.values()),
        "withLow": sum(bool(p.low) for p in cohort.values()),
        "withStyle": sum(bool(p.style) for p in cohort.values()),
        "withYear": sum(bool(p.year) for p in cohort.values()),
        "sessionResponses": len(sessions),
        "sessionEmptyResponses": sum(not rows for rows in sessions.values()),
        "sessionReturnedPairs": sum(map(len, sessions.values())),
        "sessionInCatalogPairs": sum(len(local_mbids.intersection(rows)) for rows in sessions.values()),
        "deployedEdgesByKind": dict(Counter(e["kind"] for n in nodes.values() for e in n["edges"])),
    }


def baseline_scales(info):
    matches = info.get("matches", {})
    counts = Counter(m.get("mbid") for m in matches.values())
    features = {key: info["features"][m["mbid"]] for key, m in matches.items()
                if m.get("mbid") in info["features"] and counts[m["mbid"]] == 1}
    if len(features) < 20:
        return {}, []
    iqr = np.subtract(*np.percentile(list(features.values()), [75, 25], axis=0))
    return features, iqr


def assess_baseline(edge, seed, ranker, legacy):
    row = {"id": edge["to"], "source": edge["source"], "weight": edge["weight"]}
    if "distance" in edge:
        row["distance"] = edge["distance"]
        features, scale = legacy
        if seed in features and edge["to"] in features and all(scale > 1e-8):
            delta = (np.array(features[seed]) - features[edge["to"]]) / scale
            if math.isclose(float(np.sqrt(np.mean(delta**2))), edge["distance"], abs_tol=1e-8):
                row["baselineIqrDifferences"] = dict(zip(FEATURES, delta.tolist()))
    if seed in ranker.cohort and edge["to"] in ranker.cohort:
        signals, detail = ranker.compare(ranker.cohort[seed], ranker.cohort[edge["to"]])
        _, reason = ranker.assess("close", signals, detail, WEIGHTS)
        row.update(signals=signals, detail=detail, assessment=reason)
    else:
        row["assessment"] = "unresolved identity"
    return row


def diversity(rows, mode, ranker):
    picks = [p for row in rows for p in row[mode]]
    available = Counter()
    positive = Counter()
    cross = comparable = 0
    for row in rows:
        left = ranker.cohort.get(row["id"])
        for pick in row[mode]:
            signals, detail = pick["signals"], pick["detail"]
            available.update(sorted(signals))
            for field, threshold in (("mood", .68), ("texture", .68), ("acoustics", .60),
                                     ("style", .20)):
                if field in signals and signals[field] >= threshold:
                    positive[field] += 1
            for field in ("observedVotes", "sessionScore"):
                if field in detail:
                    positive[field] += 1
            if left and left.style and ranker.cohort[pick["id"]].style:
                comparable += 1
                cross += left.style.isdisjoint(ranker.cohort[pick["id"]].style)
    ids = {p["id"] for p in picks}
    measured_support = ("mood", "texture", "acoustics", "style", "sessionScore", "observedVotes")
    return {"returned": len(picks), "seedsWithResults": sum(bool(row[mode]) for row in rows),
            "distinctTargets": len(ids), "distinctTargetArtistIds": len(set().union(
                *(ranker.cohort[i].artists for i in ids))),
            "availableSignalCounts": dict(available), "supportCounts": dict(positive),
            "supportFractions": {k: positive[k]/len(picks) if picks else None for k in measured_support},
            "pairsWithoutCommonStyle": cross, "pairsWithKnownStyles": comparable}


def study(snapshot, graph, baseline_info):
    nodes = {n["id"]: n for n in graph["nodes"]}
    observed = {(n["id"], e["to"]): e for n in nodes.values() for e in n["edges"]
                if e["kind"] == "observed"}
    cohort = profiles(snapshot)
    legacy = baseline_scales(baseline_info)
    ranker = Ranker(cohort, snapshot["session"], observed)
    # Perturb only the relative importance of two classifier families. Gates remain fixed.
    varied = dict(WEIGHTS, mood=1.2*WEIGHTS["mood"], texture=.8*WEIGHTS["texture"])
    rows, jaccard, same_first = [], [], []
    for seed in snapshot["seeds"]:
        node = nodes[seed]
        match = snapshot["matches"].get(seed, {})
        close = ranker.rank(seed, "close")
        alternative = ranker.rank(seed, "close", weights=varied)
        ids = {r["id"] for r in close}
        alt = {r["id"] for r in alternative}
        if ids or alt:
            jaccard.append(len(ids & alt)/len(ids | alt))
            same_first.append(bool(ids and alt and close[0]["id"] == alternative[0]["id"]))
        rows.append({"id": seed, "decade": (match["year"]//10*10 if match.get("year") else None),
                     "style": sorted(cohort[seed].style) if seed in cohort else [],
                     "audioPredictions": cohort[seed].high if seed in cohort else {},
                     "returnedSessionCandidates": len(snapshot["session"][match["mbid"]])
                     if match.get("mbid") in snapshot["session"] else None,
                     "loudness": cohort[seed].low[3] if seed in cohort and cohort[seed].low else None,
                     "identity": match.get("status", "unresolved"),
                     "baseline": [assess_baseline(e, seed, ranker, legacy) for e in node["edges"][:5]],
                     "close": close, "neighbor": ranker.rank(seed, "neighbor")})
    examples = {row["id"] for row in rows}
    for row in rows:
        for mode in ("baseline", "close", "neighbor"):
            examples.update(p["id"] for p in row[mode])
    labels = {i: nodes[i]["title"]+" — "+nodes[i]["creator"] for i in sorted(examples)}
    baseline = [row["baseline"][:3] for row in rows]
    baseline_targets = {pick["id"] for picks in baseline for pick in picks}
    return {"model": VERSION, "rows": rows, "labels": labels, "coverage": coverage(snapshot, cohort, nodes),
            "evidenceSources": {
                "mood/texture": {"source": "AcousticBrainz high-level, submission 0", "kind": "externally-inferred"},
                "acoustics": {"source": "AcousticBrainz low-level, submission 0", "kind": "audio-descriptors"},
                "style/era": {"source": "MusicBrainz recording tags and first release year", "kind": "context"},
                "sessionScore": {"source": "ListenBrainz Labs", "algorithm": ALGORITHM, "kind": "externally-inferred"},
                "observedVotes": {"source": "MagnaTagATune comparison counts", "kind": "observed"}},
            "baselineAt3": {"seedsWithResults": sum(map(bool, baseline)),
                            "returned": sum(map(len, baseline)),
                            "distinctTargets": len(baseline_targets),
                            "commonSeedsWithClose": sum(bool(old and row["close"])
                                                        for old, row in zip(baseline, rows))},
            "stability": {"compared": len(jaccard),
                          "meanJaccardAt3": sum(jaccard)/len(jaccard) if jaccard else None,
                          "sameFirst": sum(same_first)},
            "modes": {mode: diversity(rows, mode, ranker) for mode in ("close", "neighbor")}}


def evidence(pick):
    detail = pick.get("detail", {})
    parts = []
    for family in ("mood", "texture"):
        axes = detail.get(family, {})
        if axes:
            # Show the most contrasting measured dimension, including for rejected pairs.
            label, (x, y) = max(axes.items(), key=lambda item: abs(item[1][0]-item[1][1]))
            parts.append(f"{label} {x:.2f} → {y:.2f}")
    if "sharedStyle" in detail:
        parts.append("shared tags " + (", ".join(detail["sharedStyle"]) or "none"))
    if "sessionScore" in detail:
        parts.append(f"session score {detail['sessionScore']:g}")
    if "observedVotes" in detail:
        votes, total = detail["observedVotes"]
        parts.append(f"comparison votes {votes}/{total}")
    if "acoustics" in pick.get("signals", {}):
        parts.append(f"low-level agreement {pick['signals']['acoustics']:.2f}")
    return ", ".join(parts)


def markdown(report):
    labels = report["labels"]
    lines = ["# Private listening comparison", "",
             "For a blind listening pass, run vibe_feedback.py rate before reading the lists below.",
             "The baseline is the saved galaxy adjacency in its original order. "
             "Close matches require audio agreement and corroboration. Musical neighbors require a direct "
             "listener-derived candidate plus context. Neither ranking has been validated by listeners.",
             "Values beside classifier names are source model outputs for the seed and candidate. "
             "The two displayed axes have the largest measured disagreement in their respective families. "
             "Full axes, component scores and raw listener evidence are in comparison.json.", ""]
    lines += ["## Review coverage", "", "| List (top three) | Seeds returning results | Candidates | Distinct targets |",
              "| --- | ---: | ---: | ---: |"]
    for label, stats in (("Current graph", report["baselineAt3"]), *report["modes"].items()):
        lines.append(f"| {label} | {stats['seedsWithResults']}/{len(report['rows'])} "
                     f"| {stats['returned']} | {stats['distinctTargets']} |")
    lines += ["", f"{report['baselineAt3']['commonSeedsWithClose']} seeds have candidates from both "
              "the current graph and the close-vibe scorer. "
              "Newly identified recordings and changes in ranking both affect coverage.", "",
              "Of the close candidates, "
              f"{report['modes']['close']['supportCounts'].get('sessionScore', 0)} have a returned "
              "ListenBrainz session relationship. The remaining close candidates rely on other evidence.", ""]
    for row in report["rows"]:
        lines += ["## "+labels[row["id"]], "", f"Recording identity {row['identity']}. "
                  f"Decade {row['decade'] or 'unknown'}. Context tags {', '.join(row['style']) or 'unknown'}.", ""]
        axes = ", ".join(f"{label} {v['value']:.2f}" for label, v in row["audioPredictions"].items())
        lines += ["**Source classifier outputs** " + (axes or "unavailable") + ".",
                  "**Directed session candidates before catalog matching** " +
                  str(row["returnedSessionCandidates"] if row["returnedSessionCandidates"] is not None
                      else "no source response") + ".", ""]
        for mode, heading in (("baseline", "Current graph"), ("close", "Close vibe candidates"),
                              ("neighbor", "Musical neighbors")):
            lines += ["### "+heading, ""]
            if not row[mode]:
                lines.append("Insufficient evidence to return a candidate.")
            for i, pick in enumerate(row[mode], 1):
                if mode == "baseline":
                    raw = f"distance {pick['distance']:.3f}" if "distance" in pick else pick["source"]
                    summary = raw+", close-mode assessment "+pick["assessment"]
                else:
                    summary = f"ranking score {pick['score']:.3f}"
                lines.append(f"{i}. {labels[pick['id']]} ({summary}). {evidence(pick)}")
            lines.append("")
    return "\n".join(lines)+"\n"


def generate(private=PRIVATE):
    review = private/"vibe-review"
    snapshot = read(review/"snapshot.json")
    expected = ("hybrid.json", "library.json", "enrichment.json")
    if any(snapshot["inputs"].get(name) != sha(private/name) for name in expected):
        raise ValueError("Private inputs changed. Prepare the study snapshot again.")
    report = study(snapshot, read(private/"hybrid.json"), read(private/"enrichment.json"))
    report["snapshotSha256"] = sha(review/"snapshot.json")
    report["studyId"] = hashlib.sha256((report["model"] + report["snapshotSha256"]).encode()).hexdigest()
    write_json(review/"comparison.json", report)
    with NamedTemporaryFile(dir=review, mode="w", encoding="utf8", delete=False) as f:
        f.write(markdown(report))
    os.replace(f.name, review/"comparison.md")
    return report


if __name__ == "__main__":
    result = generate()
    print("Private comparison written under", REVIEW, "for", len(result["rows"]), "seeds.")

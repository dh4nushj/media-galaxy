"""Offline pair ranking. The scorer receives evidence, never a song or artist name."""
from collections import Counter
from dataclasses import dataclass
import math

import numpy as np

from apple_graph import FAMILIES
from vibe_sources import MOOD, TEXTURE

VERSION = "vibe-trial-1"
WEIGHTS = {"mood": .34, "texture": .34, "acoustics": .17, "style": .12, "era": .03,
           "listener": .06}
NEIGHBOR_WEIGHTS = {"listener": .55, "style": .25, "acoustics": .20}
# Only explicitly musical tags enter the contextual style measure.
STYLES = {tag for family in FAMILIES.values() for tag in family} | {
    "ambient", "blues", "classical", "singer-songwriter", "folk rock", "dream pop",
    "shoegaze", "post-punk", "grunge", "indietronica", "acoustic rock", "trip hop",
    "art rock", "dance-pop", "folk pop", "new wave", "jangle pop", "synthpop",
    "chamber pop", "psychedelic soul", "post-rock", "soul jazz", "reggae",
}


@dataclass(frozen=True)
class Profile:
    id: str
    recording: str
    artists: frozenset
    year: int | None
    style: frozenset
    high: dict
    low: tuple


def profiles(snapshot):
    counts = Counter(m.get("mbid") for m in snapshot["matches"].values() if m.get("status") == "matched")
    out = {}
    for key, match in snapshot["matches"].items():
        mbid = match.get("mbid")
        artists = frozenset(match.get("artistIds", []))
        if match.get("status") != "matched" or not mbid or counts[mbid] != 1 or not artists:
            continue
        out[key] = Profile(key, mbid, artists, match.get("year"),
                           frozenset(match.get("tags", [])) & STYLES,
                           snapshot["high"].get(mbid, {}), tuple(snapshot["low"].get(mbid, [])))
    return out


def family_similarity(left, right, labels):
    axes = {}
    for label in labels:
        a, b = left.get(label), right.get(label)
        if not a or not b or a["model"] != b["model"]:
            continue
        x, y = a["value"], b["value"]
        if max(abs(x - .5), abs(y - .5)) >= .18:
            axes[label] = [x, y]
    if len(axes) < 2:
        return None, axes
    rms = math.sqrt(sum((x - y)**2 for x, y in axes.values()) / len(axes))
    return 1 - rms, axes


def combine(signals, weights):
    total = sum(weights[k] for k in signals)
    return sum(weights[k] * v for k, v in signals.items()) / total if total else None


class Ranker:
    def __init__(self, cohort, session, observed):
        self.cohort = cohort
        self.session = session
        self.observed = observed
        self.scale = []
        for index in range(6):
            values = [p.low[index] for p in cohort.values()
                      if len(p.low) == 6 and self.measured(p.low[index])]
            iqr = np.subtract(*np.percentile(values, [75, 25])) if len(values) >= 20 else 0.
            self.scale.append(iqr)
        df = Counter(t for p in cohort.values() for t in p.style)
        self.idf = {tag: min(4., 1 + math.log((len(cohort) + 1) / (count + 1)))
                    for tag, count in df.items()}

    @staticmethod
    def measured(value):
        return type(value) in (float, int) and math.isfinite(value)

    def compare(self, a, b):
        signals, detail = {}, {}
        for key, labels in (("mood", MOOD), ("texture", TEXTURE)):
            agreement, axes = family_similarity(a.high, b.high, labels)
            if agreement is not None:
                signals[key] = agreement
                detail[key] = axes
        if len(a.low) == len(b.low) == 6:
            delta = [(x - y) / s for x, y, s in zip(a.low, b.low, self.scale)
                     if s > 1e-8 and self.measured(x) and self.measured(y)]
            if len(delta) >= 3:
                rms = math.sqrt(sum(d*d for d in delta) / len(delta))
                signals["acoustics"] = 1 / (1 + rms)
        if a.style and b.style:
            shared = a.style & b.style
            union_weight = math.fsum(self.idf[t] for t in a.style | b.style)
            signals["style"] = math.fsum(self.idf[t] for t in shared) / union_weight
            detail["sharedStyle"] = sorted(shared)
        if a.year and b.year:
            signals["era"] = math.exp(-abs(a.year - b.year) / 25)
        listeners = self.session.get(a.recording, {})
        if b.recording in listeners:
            detail["sessionScore"] = listeners[b.recording]
            detail["seedMaxSessionScore"] = max(listeners.values())
            # Normalize within this seed's returned candidates only.
            signals["listener"] = math.log1p(listeners[b.recording])/math.log1p(detail["seedMaxSessionScore"])
        pair = self.observed.get((a.id, b.id))
        if pair:
            votes, total = pair["votes"], pair["comparisons"]
            if type(votes) != int or type(total) != int or not 0 < votes <= total:
                raise ValueError("Invalid source comparison counts")
            detail["observedVotes"] = [votes, total]
            signals["listener"] = max(signals.get("listener", 0), votes/total)
        return signals, detail

    @staticmethod
    def assess(mode, signals, detail, weights):
        if mode == "neighbor":
            if "listener" not in signals:
                return None, "no direct listener-derived candidate evidence"
            if max(signals.get("style", 0), signals.get("acoustics", 0)) < .5:
                return None, "insufficient stylistic or acoustic corroboration"
            used = {k: v for k, v in signals.items() if k in NEIGHBOR_WEIGHTS}
            return combine(used, NEIGHBOR_WEIGHTS), "eligible"
        if mode != "close":
            raise ValueError("Unsupported recommendation mode")
        for family in ("mood", "texture"):
            if family not in signals:
                return None, f"insufficient comparable {family} predictions"
            if any(abs(x - y) > .65 for x, y in detail[family].values()):
                return None, f"opposing {family} predictions"
            if signals[family] < .68:
                return None, f"{family} mismatch"
        if "listener" not in signals and signals.get("acoustics", 0) < .60 and signals.get("style", 0) < .20:
            return None, "insufficient corroboration"
        score = combine(signals, weights)
        return (score, "eligible") if score >= .74 else (None, "below trial threshold")

    def rank(self, seed, mode, weights=None, k=3):
        if mode not in {"close", "neighbor"} or k < 1:
            raise ValueError("Unknown mode or invalid result limit")
        if seed not in self.cohort:
            return []
        anchor = self.cohort[seed]
        pool = []
        for candidate in self.cohort.values():
            if candidate.recording == anchor.recording or not candidate.artists.isdisjoint(anchor.artists):
                continue
            signals, detail = self.compare(anchor, candidate)
            score, _ = self.assess(mode, signals, detail, WEIGHTS if weights is None else weights)
            if score is not None:
                if mode == "neighbor":
                    signals = {k: v for k, v in signals.items() if k in NEIGHBOR_WEIGHTS}
                    detail = {k: v for k, v in detail.items() if k not in {"mood", "texture"}}
                pool.append({"id": candidate.id, "score": score, "signals": signals, "detail": detail,
                             "kind": "model-inferred", "mode": mode})
        results, used = [], set()
        for row in sorted(pool, key=lambda r: (-r["score"], r["id"])):
            credits = self.cohort[row["id"]].artists
            if used.isdisjoint(credits):
                results.append(row)
                used.update(credits)
                if len(results) == k:
                    break
        return results

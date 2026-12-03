"""Invented recordings only. Nothing in this suite needs a private file or network."""
from dataclasses import replace
import unittest

from vibe_rank import Profile, Ranker, WEIGHTS, combine, family_similarity, profiles
from vibe_sources import MOOD, TEXTURE, predictions, review_seeds, session_rows


def heads(value=.9):
    return {key: {"value": value, "model": "fixture-v1"} for key in (*MOOD, *TEXTURE)}


def profile(key, **changes):
    p = Profile(key, "rec-"+key, frozenset({"artist-"+key}), None,
                frozenset({"folk"}), heads(), ())
    return replace(p, **changes)


class VibeEvidenceTests(unittest.TestCase):
    def test_named_class_and_version_required(self):
        entry = {"all": {"sad": .04, "not_sad": .96}, "probability": .96,
                 "version": {"models_essentia_git_sha": "fixture-v1"}}
        doc = {"highlevel": {"mood_sad": entry, "mood_relaxed": entry,
                             "mood_party": {"all": {"party": .9}}}}
        self.assertEqual(predictions(doc), {"sad": {"model": "fixture-v1", "value": .04}})
        for invalid in (True, -3, 1.1, float("nan")):
            entry["all"]["sad"] = invalid
            self.assertEqual(predictions(doc), {})

    def test_missing_uncertain_and_mixed_versions(self):
        a, b = heads(.5), heads(.51)
        self.assertEqual(family_similarity(a, b, MOOD), (None, {}))
        b["sad"] = {"value": .98, "model": "other"}
        b["party"]["value"] = .96
        value, axes = family_similarity(a, b, MOOD)
        self.assertIsNone(value)
        self.assertEqual(axes, {"party": [.5, .96]})
        self.assertAlmostEqual(combine({"mood": .8}, WEIGHTS), .8)

    def test_sessions_are_directed_and_deduplicated(self):
        rows = [{"reference_mbid": a, "recording_mbid": b, "score": n} for a, b, n in
                [("s", "x", 19), ("s", "x", 4), ("x", "s", 30), ("s", "s", 50),
                 ("s", "z", 0), ("s", "y", True), ("s", "q", float("inf"))]]
        self.assertEqual(session_rows(rows, "s"), {"x": 19})

    def test_ambiguous_identities_and_unverified_tags(self):
        collection = {i: {"status": "matched", "artistIds": ["a"], "mbid": "m"}
                      for i in ("a", "b")}
        collection["c"] = {"status": "matched", "artistIds": ["b"], "mbid": "q",
                           "tags": ["favorite", "folk"]}
        ps = profiles({"matches": collection, "high": {}, "low": {}})
        self.assertEqual(set(ps), {"c"})
        self.assertEqual(ps["c"].style, {"folk"})

    def test_stratified_selection_precedes_ranking(self):
        nodes = [{"id": str(i), "creator": str(i), "year": year, "tags": ["folk"], "group": g}
                 for i, (year, g) in enumerate([(1970, 1), (1972, 1), (2010, 2)])]
        matches = {n["id"]: {"mbid": n["id"]} for n in nodes}
        features = {str(i): [0, 0, 0, i, 0, 0] for i in range(3)}
        self.assertEqual(review_seeds(nodes, ["0"], matches, features, 1), ["0", "2"])


class RankTests(unittest.TestCase):
    def test_close_candidates_ignore_graph_and_names_stable_ties_diverse_credits(self):
        cohort = [profile("s"), profile("b"), profile("a"), profile("c"),
                  profile("duplicate", recording="rec-s"),
                  profile("same-artist", artists=frozenset({"artist-s"})),
                  profile("b-other", artists=frozenset({"artist-b"}))]
        for ps in (cohort, list(reversed(cohort))):
            ranker = Ranker({p.id: p for p in ps}, {}, {})
            rows = ranker.rank("s", "close")
            self.assertEqual([r["id"] for r in rows], ["a", "b", "c"])
            self.assertTrue(all(r["kind"] == "model-inferred" for r in rows))
            self.assertFalse(any("listener" in r["signals"] for r in rows))
            self.assertEqual(ranker.rank("s", "neighbor"), [])
            with self.assertRaises(ValueError):
                ranker.rank("s", "bridge")

    def test_style_only_missing_corroboration_and_contradictions(self):
        seed = profile("s")
        for candidate in (profile("t", high={}), profile("t", high=heads(.1)),
                          profile("t", style=frozenset())):
            ranker = Ranker({"s": seed, "t": candidate}, {}, {})
            self.assertEqual(ranker.rank("s", "close"), [])
            self.assertEqual(ranker.rank("s", "neighbor"), [])
        self.assertEqual(ranker.rank("unmatched", "close"), [])

    def test_partial_low_data_and_constant_axes(self):
        ps = {str(i): profile(str(i), low=(i, i, i, None, 1, i)) for i in range(24)}
        ps["0"] = replace(ps["0"], low=(1, 1, 1, None, 1, None))
        ranker = Ranker(ps, {}, {})
        self.assertEqual(ranker.compare(ps["0"], ps["1"])[0]["acoustics"], 1.)
        p = replace(ps["0"], low=(1, 1, None, None, 1, None))
        self.assertNotIn("acoustics", ranker.compare(p, ps["1"])[0])

    def test_observed_and_session_evidence_keep_source_units_and_directions(self):
        ps = {k: profile(k, high={}) for k in ("s", "x", "y")}
        ranker = Ranker(ps, {"rec-s": {"rec-x": 10, "out-of-catalog": 20}},
                        {("s", "y"): {"votes": 2, "comparisons": 5}})
        rows = {r["id"]: r for r in ranker.rank("s", "neighbor")}
        self.assertEqual(rows["y"]["detail"]["observedVotes"], [2, 5])
        self.assertNotIn("sessionScore", rows["y"]["detail"])
        self.assertEqual(rows["x"]["detail"]["sessionScore"], 10)
        self.assertLess(rows["x"]["signals"]["listener"], 1)
        self.assertEqual(ranker.rank("x", "neighbor"), [])
        self.assertEqual(ranker.rank("s", "close"), [])


if __name__ == "__main__":
    unittest.main()

"""Private review integration tests use invented metadata and temporary directories."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import urlencode

from apple_import import digest
from music_archive import write_json
from test_vibe import heads
from vibe_feedback import open_reviews, opinions, paired_summary, queue, record, summary
from vibe_sources import ALGORITHM, HIGH, REVIEW, SESSION_API, prepare, read, sha
from vibe_study import generate


class ReviewTests(unittest.TestCase):
    def test_cache_only_preparation_joins_versioned_evidence_without_touching_graph(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            review = root/"vibe-review"
            write_json(root/"library.json", {"inputSha256": "fixture", "recordings": [{"id": "a"}]})
            write_json(root/"hybrid.json", {"source": "apple-private", "provenance": {"mode": "hybrid"},
                       "nodes": [{"id": "a", "creator": "Fixture", "year": None, "tags": []}]})
            write_json(root/"enrichment.json", {"inputSha256": "fixture", "features": {"m": [1]*6},
                       "matches": {"a": {"status": "matched", "mbid": "m", "artistIds": ["ar"]}}})
            write_json(review/"requested.json", ["a"])
            sessions = [{"reference_mbid": "m", "recording_mbid": "other", "score": 11}]
            doc = {"highlevel": {"mood_sad": {"all": {"sad": .87},
                   "version": {"models_essentia_git_sha": "fixture"}}}}
            for base, params, response in [(HIGH, {"recording_ids": "m"}, {"m": {"0": doc}}),
                    (SESSION_API, {"algorithm": ALGORITHM, "recording_mbids": "m"}, sessions)]:
                url = base + "?" + urlencode(params)
                write_json(review/"responses"/(digest(url)+".json"), {"url": url, "response": response})
            before = {p.name: sha(p) for p in root.glob("*.json")}
            with patch("vibe_sources.PRIVATE", root), patch("vibe_sources.REVIEW", review), \
                    patch("apple_enrich.urlopen", side_effect=AssertionError("unexpected network")), \
                    patch("builtins.print"):
                prepare(False, "", 0)
                saved = read(review/"snapshot.json")
                self.assertEqual(saved["low"]["m"], [1]*6)
                self.assertEqual(saved["high"]["m"]["sad"]["value"], .87)
                self.assertEqual(saved["session"], {"m": {"other": 11}})
                self.assertEqual(saved["inputs"], before)
                self.assertEqual(len(saved["responses"]), 2)
                prepare(False, "", 0)
                self.assertEqual(saved, read(review/"snapshot.json"))
            self.assertEqual(before, {p.name: sha(p) for p in root.glob("*.json")})

    def test_offline_study_replay_privacy_and_stale_baseline(self):
        self.assertTrue(REVIEW.as_posix().endswith("/data/private/apple/vibe-review"))
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            review = root/"vibe-review"
            nodes = [{"id": i, "title": "Test "+i, "creator": i, "edges": []} for i in ("a", "b")]
            nodes[0]["edges"] = [{"to": "b", "kind": "inferred", "source": "old fixture",
                                  "weight": .7, "distance": .36}]
            write_json(root/"hybrid.json", {"nodes": nodes})
            write_json(root/"library.json", {"privateMember": "SECRET PLAYLIST"})
            write_json(root/"enrichment.json", {})
            before = {p.name: sha(p) for p in root.glob("*.json")}
            write_json(review/"snapshot.json", {"inputs": before, "seeds": ["a"], "session": {},
                       "matches": {i: {"status": "matched", "artistIds": [i], "mbid": i,
                                       "tags": ["folk"]} for i in ("a", "b")},
                       "low": {}, "high": {"a": heads(), "b": heads()}})
            report = generate(root)
            original = sha(review/"comparison.json"), sha(review/"comparison.md")
            self.assertEqual(report["rows"][0]["close"][0]["id"], "b")
            self.assertEqual(report["coverage"]["deployedEdgesByKind"], {"inferred": 1})
            generate(root)
            self.assertEqual(original, (sha(review/"comparison.json"), sha(review/"comparison.md")))
            self.assertEqual(before, {p.name: sha(p) for p in root.glob("*.json")})
            self.assertNotIn("SECRET PLAYLIST", (review/"comparison.md").read_text())
            self.assertNotIn("SECRET PLAYLIST", str(read(review/"comparison.json")))
            write_json(root/"hybrid.json", {"nodes": []})
            with self.assertRaisesRegex(ValueError, "inputs changed"):
                generate(root)

    def test_blind_queue_deduplicates_and_private_feedback_resumes(self):
        report = {"studyId": "trial", "rows": [{"id": "s", "baseline": [{"id": "x"}],
                                                 "close": [{"id": "x"}, {"id": "y"}]}]}
        pairs = queue(report)
        self.assertEqual(pairs, {("s", "x"): {"baseline", "close"}, ("s", "y"): {"close"}})
        with tempfile.TemporaryDirectory() as tmp:
            db = open_reviews(tmp)
            record(db, "trial", ("s", "x"), True)
            db.close()
            db = open_reviews(tmp)
            try:
                self.assertEqual(opinions(db, "later"), {})
                result = summary(pairs, opinions(db, "trial"))
                self.assertEqual(result["baseline"], {"offered": 1, "judged": 1, "fits": 1})
                self.assertEqual(result["close"], {"offered": 2, "judged": 1, "fits": 1})
                self.assertIsNone(paired_summary(pairs, opinions(db, "trial"))["meanWithinSeedFitRateDifference"])
                record(db, "trial", ("s", "y"), False)
                self.assertEqual(paired_summary(pairs, opinions(db, "trial")),
                                 {"completedPairedSeeds": 1, "meanWithinSeedFitRateDifference": -.5})
                record(db, "trial", ("s", "x"), False)
                self.assertEqual(opinions(db, "trial"), {("s", "x"): 0, ("s", "y"): 0})
            finally:
                db.close()


if __name__ == "__main__":
    unittest.main()

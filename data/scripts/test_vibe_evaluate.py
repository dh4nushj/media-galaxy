"""Invented blind judgments and source data for the private evaluator."""
import sqlite3
import tempfile
import unittest
from pathlib import Path

from test_vibe import heads
from vibe_rank import WEIGHTS
from vibe_evaluate import CorroboratedRanker, analyze, load_ratings, ranked_pairs, tally
from vibe_feedback import open_reviews, record
from vibe_study import generate
from vibe_sources import sha, read
from music_archive import write_json


class ListeningTests(unittest.TestCase):
    def test_load_rejects_duplicates_invalid_and_queue_mismatch(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"test.db"
            db = sqlite3.connect(path)
            with db:
                db.execute("CREATE TABLE judgements (study, seed, candidate, fits)")
                db.execute("INSERT INTO judgements VALUES ('old', 'a', 'b', 0)")
                db.execute("INSERT INTO judgements VALUES ('study', 'a', 'b', 1)")
            expected = {("a", "b")}
            self.assertEqual(load_ratings(path, "study", expected), {("a", "b"): 1})
            with self.assertRaisesRegex(ValueError, "Missing.*Unexpected"):
                load_ratings(path, "study", {("a", "c")})
            for value in (0, 3, None, "yes"):
                with db:
                    db.execute("INSERT INTO judgements VALUES ('study', 'a', 'b', ?)", (value,))
                with self.assertRaisesRegex(ValueError, "Duplicate or invalid"):
                    load_ratings(path, "study", expected)
                with db:
                    db.execute("DELETE FROM judgements WHERE study='study' AND fits IS 1")
                if value != 0:
                    with self.assertRaisesRegex(ValueError, "invalid"):
                        load_ratings(path, "study", expected)
                with db:
                    db.execute("DELETE FROM judgements WHERE study='study'")
                    db.execute("INSERT INTO judgements VALUES ('study', 'a', 'b', 1)")
            db.close()

    def test_audio_alone_abstains_even_when_original_agreement_is_high(self):
        signals = {"mood": .95, "texture": .95, "acoustics": .95}
        detail = {key: {"x": [.9, .9], "y": [.9, .9]} for key in ("mood", "texture")}
        assess = CorroboratedRanker.assess
        self.assertIsNone(assess("close", signals, detail, WEIGHTS)[0])
        self.assertIsNotNone(assess("close", dict(signals, listener=.5), detail, WEIGHTS)[0])
        self.assertIsNone(assess("close", {"style": 1.}, {}, WEIGHTS)[0])

    def test_attribution_keeps_rank_direction_and_unjudged_denominators(self):
        row = {"id":"s", "baseline":[{"id":"a"}, {"id":"b"}], "close":[{"id":"b"}],
               "neighbor":[{"id":"x"}, {"id":"a"}]}
        y = {("s","a"):0, ("s","b"):1, ("x","s"):1}
        self.assertEqual(tally(ranked_pairs([row], "baseline", 3), y), (2,2,1))
        self.assertEqual(tally(ranked_pairs([row], "close", 1), y), (1,1,1))
        self.assertEqual(tally(ranked_pairs([row], "neighbor", 1), y), (1,0,0))
        self.assertEqual(tally(ranked_pairs([row], "neighbor", 3), y), (2,1,0))

    def test_frozen_replay_cross_source_gate_and_private_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            review = root/"vibe-review"
            nodes = [{"id": i, "title": "Invented "+i, "creator": i, "edges": []} for i in "abc"]
            write_json(root/"hybrid.json", {"nodes": nodes})
            write_json(root/"library.json", {"internal": "private playlist marker"})
            write_json(root/"enrichment.json", {})
            before = {p.name: sha(p) for p in root.glob("*.json")}
            write_json(review/"snapshot.json", {"inputs": before, "seeds":["a"], "session":{},
                       "matches":{i: {"status":"matched","artistIds":[i],"mbid":i,
                                      "tags":["folk"] if i != "c" else []} for i in "abc"},
                       "low":{}, "high":{i:heads() for i in "abc"}})
            report = generate(root)
            db = open_reviews(review)
            record(db, report["studyId"], ("a","b"), True)
            db.close()
            files = {p:sha(p) for p in root.rglob("*") if p.is_file()}
            analyze(root)
            output = review/"listening-results.md"
            self.assertIn("| corroborated | 1 | 0 | 1/1", output.read_text())
            self.assertNotIn("private playlist marker", output.read_text())
            original = sha(output)
            analyze(root)
            self.assertEqual(sha(output), original)
            self.assertEqual(files, {p:sha(p) for p in root.rglob("*") if p.is_file() and p!=output})
            changed = read(review/"comparison.json")
            changed["rows"][0]["close"] = []
            write_json(review/"comparison.json", changed)
            with self.assertRaisesRegex(ValueError, "attribution"):
                analyze(root)

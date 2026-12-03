"""Invented pairs for frozen follow-up allocation, blinding and analysis."""
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from music_archive import write_json
from vibe_evaluate import MODES
import vibe_feedback
import vibe_second as second


class FollowUpTests(unittest.TestCase):
    def test_exclude_reverse_keep_ranks_and_preserve_model_overlap(self):
        nodes = {k: {"creator": k} for k in "sabc"}
        rows = [{m: [] for m in MODES} | {"id": seed, "previous": False} for seed in ("s","a")]
        rows[0].update(baseline=[{"id":"c"},{"id":"a"}], close=[{"id":"a"}], neighbor=[{"id":"b"}])
        rows[1]["corroborated"] = [{"id":"s"}]
        excluded = {frozenset(("c","s"))}
        order = second.allocate(rows, excluded, nodes)
        self.assertEqual(order, second.allocate(list(reversed(rows)), excluded, nodes))
        self.assertEqual({frozenset(p) for p in order}, {frozenset("sa"), frozenset("sb")})
        self.assertEqual(len(order), 2)
        with self.assertRaisesRegex(ValueError,"Invalid recording"):
            second.allocate(rows, excluded, {"s":nodes["s"]})

    def test_blind_private_ratings_resume_and_report_original_rank(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            manifest = directory/"study.json"
            trial = {"pairs":[["seed","target"]], "labels":{"seed":"Anchor","target":"Candidate"},
                     "rows":[{"id":"seed","previous":False, "baseline":[{"id":"x"},{"id":"target"}],
                              "close":[{"id":"target"}],"neighbor":[],"corroborated":[]}]}
            doc = {"studyId":second.fingerprint(trial), "trial":trial}
            write_json(manifest, doc)
            with patch.object(second,"DIRECTORY",directory), patch.object(second,"MANIFEST",manifest):
                out = StringIO()
                with patch("sys.argv",["feedback","rate","--second"]), redirect_stdout(out), \
                        patch("builtins.input",side_effect=["f","n"]):
                    vibe_feedback.main()
                self.assertIn("Anchor",out.getvalue())
                self.assertFalse(any(m in out.getvalue() for m in MODES))
                with patch("sys.argv",["feedback","rate","--second"]), patch("builtins.input",side_effect=AssertionError):
                    vibe_feedback.main()
                out = StringIO()
                with redirect_stdout(out):
                    second.report()
                primary, extra = out.getvalue().split("Interesting discovery")
                baseline = primary.split("baseline:",1)[1].split("close:",1)[0]
                self.assertIn("top 3: approved 1/1",baseline)
                self.assertNotIn("top 1: approved",baseline)
                self.assertIn("top 3: approved 0/1",extra)
                self.assertEqual(second.prepare(),trial)
            trial["pairs"].clear()
            with self.assertRaisesRegex(ValueError,"fingerprint"):
                second.validate(doc)

"""Offline curator contracts and blinding with invented catalog rows."""
from contextlib import redirect_stdout
from copy import deepcopy
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import ai_curator as c
import ai_curator_review as review


def invented(i):
    return {"id": "lib-" + f"{i:08x}" + "9" * 24, "title": f"Fictional Tune {i}",
            "creator": f"Quartet {i}", "album": "Invented Sessions", "isrc": f"AAQQQ000{i:04}",
            "appleIds": [str(i)], "sourceRows": [i], "listenerNote": "secret opinion"}


class CuratorTests(unittest.TestCase):
    def setUp(self):
        self.rows = [invented(i) for i in range(1, 7)]
        self.catalog = c.Catalog(self.rows)
        self.seed, self.first, self.second, *_ = [r["id"] for r in self.rows]
        self.req = c.request(self.catalog, [self.seed], "direct", 6, "fixture-model")
        self.pick = [self.first[4:12], "A shared lyrical cadence.", ["phrasing"], "Fuller arrangement."]
        self.groups = {"atmosphere": [self.pick], "discovery": "Insufficient familiarity."}

    def validate(self, groups):
        raw = c.encode({self.seed[4:12]: groups})
        return c.validate(self.catalog, self.req, raw)

    def test_category_rank_provenance_and_abstention(self):
        result = self.validate(self.groups)
        rec, = result["recommendations"]
        self.assertEqual((rec["seedId"], rec["recordingId"], rec["rank"], rec["category"]),
                         (self.seed, self.first, 1, "atmosphere"))
        prov = rec["provenance"]
        self.assertEqual((prov["basis"], prov["model"], prov["promptVersion"]),
                         ("AI-inferred musical knowledge", "fixture-model", c.VERSION))
        self.assertEqual(prov["promptSha256"], c.sha(c.prompt(self.req).encode()))
        self.assertEqual(result["abstentions"][0]["category"], "discovery")
        other = deepcopy(self.pick)
        other[0] = self.second[4:12]
        for groups, ranks in [({"atmosphere": [self.pick, other], "discovery": "Uncertain."}, [1, 2]),
                              (dict(self.groups, discovery=[other]), [1, 1])]:
            self.assertEqual([p["rank"] for p in self.validate(groups)["recommendations"]], ranks)

    def test_reject_malformed_evidence_and_objectives(self):
        for bad in [[], self.pick[:-1], [self.pick[0], " ", ["pulse"], "Unsure."],
                    [self.pick[0], "88% match", ["pulse"], "Unsure."],
                    [self.pick[0], "I listened to it.", ["pulse"], "Unsure."],
                    [self.pick[0], "Close.", [], "Unsure."], [*self.pick[:3], 0.81]]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                self.validate(dict(self.groups, atmosphere=[bad]))
        for groups in [{}, dict(self.groups, discovery=[]), dict(self.groups, confidence=1),
                       dict(self.groups, discovery=[self.pick]), dict(self.groups, atmosphere=[self.pick]*2)]:
            with self.assertRaises(ValueError):
                self.validate(groups)
        with self.assertRaisesRegex(ValueError, "Duplicate JSON"):
            c.decode('{"a": [], "a": []}')

    def test_unknown_self_out_of_pool_and_title_never_resolve(self):
        for handle in ["not-known", self.seed[4:12], self.rows[1]["title"], self.first]:
            with self.assertRaises(ValueError):
                self.validate(dict(self.groups, atmosphere=[[handle, *self.pick[1:]]]))
        self.req["pools"][self.seed].remove(self.first)
        with self.assertRaises(ValueError):
            self.validate(self.groups)

    def test_identifier_conflicts_and_ambiguous_handles(self):
        for key in ("isrc", "appleIds"):
            rows = deepcopy(self.rows)
            rows[1][key] = rows[0][key]
            catalog = c.Catalog(rows)
            self.assertEqual(catalog.ambiguous, {self.seed, self.first})
            with self.assertRaises(ValueError):
                c.request(catalog, [self.seed], "direct", 3, "fixture")
        rows = deepcopy(self.rows)
        rows[1]["id"] = self.seed[:-1] + "0"
        with self.assertRaisesRegex(ValueError, "Ambiguous"):
            c.Catalog(rows)
        # Duplicate titles across artists resolve to distinct verified library IDs.
        rows = deepcopy(self.rows)
        rows[1]["title"] = rows[0]["title"]
        self.assertEqual(c.Catalog(rows).eligible, self.catalog.eligible)

    def test_private_prompt_and_deterministic_retrieval(self):
        matches = {r["id"]: {"status": "matched", "tags": ["invented-style"]} for r in self.rows[:3]}
        req = c.request(self.catalog, [self.seed], "shortlist", 3, "fixture", matches)
        self.assertIn(self.first, req["pools"][self.seed])
        self.assertIn(self.second, req["pools"][self.seed])
        self.assertEqual(len(req["pools"][self.seed]), 3)
        reversed_rows = c.Catalog(self.rows[::-1])
        self.assertEqual(req, c.request(reversed_rows, [self.seed], "shortlist", 3, "fixture", matches))
        for hidden in ("secret opinion", self.rows[0]["isrc"], "sourceRows", "invented-style"):
            self.assertNotIn(hidden, c.prompt(req))
        for model in (None, "", "   "):
            with self.assertRaises(ValueError):
                c.request(self.catalog, [self.seed], "direct", 3, model)
        with self.assertRaises(ValueError):
            c.request(self.catalog, [self.seed], "shortlist", 3, "fixture")

    def test_atomic_import_replay_revision_and_path_isolation(self):
        with TemporaryDirectory() as tmp:
            private = Path(tmp) / "private"
            with patch.object(c, "PRIVATE", private), patch.object(c, "DIRECTORY", private / "curator"):
                run = c.prepare(self.req)
                self.assertEqual(run, c.prepare(self.req))
                raw = c.encode({self.seed[4:12]: self.groups}) + "\n"
                with self.assertRaises(ValueError):
                    c.accept(self.catalog, run, "{}")
                receipt = c.DIRECTORY / run / "import.json"
                self.assertFalse(receipt.exists())
                c.accept(self.catalog, run, raw)
                self.assertEqual(c.decode(receipt.read_bytes())["raw"], raw)
                c.accept(self.catalog, run, raw)
                with self.assertRaisesRegex(ValueError, "Frozen"):
                    c.accept(self.catalog, run, raw + " ")
                with self.assertRaisesRegex(ValueError, "revision"):
                    c.accept(c.Catalog(self.rows[0:4]), run, raw)
                other = c.prepare(dict(self.req, model="different"))
                self.assertNotEqual(run, other)
                (receipt.parent / "prompt.txt").write_text("modified")
                with self.assertRaisesRegex(ValueError, "differs"):
                    c.accept(self.catalog, run, raw)
                link = private / "outside"
                link.symlink_to(tmp, target_is_directory=True)
                for path in [private.parent / "public/file", link / "public/file"]:
                    with self.assertRaises(ValueError):
                        c.freeze(path, b"private")
                self.assertFalse((private.parent / "public").exists())

    def test_review_excludes_history_and_reverse_and_resumes_each_question(self):
        def pick(a, b):
            return {"seedId": a, "recordingId": b, "method": "AI direct", "rank": 1, "category": "discovery"}
        picks = [pick("s", "a"), pick("b", "s"), pick("s", "b")]
        pairs = review.blind_pairs(picks, [], {("a", "s")})
        self.assertEqual(len(pairs), 1)
        self.assertEqual(set(pairs[0]), {"s", "b"})
        doc = {"pairs": pairs, "labels": {"s": "Anchor", "b": "Destination"},
               "sources": [[["AI direct", "discovery", 1]]]}
        study = c.sha(c.encode(doc).encode())
        with TemporaryDirectory() as tmp, patch.object(c, "PRIVATE", Path(tmp)), \
                patch.object(c, "DIRECTORY", Path(tmp) / "curator"):
            folder = c.DIRECTORY / "reviews" / study
            c.freeze(folder / "study.json", c.encode(doc).encode())
            out = StringIO()
            with redirect_stdout(out), patch("builtins.input", side_effect=["y", "q"]):
                review.review(study, "rate")
            self.assertNotIn("AI direct", out.getvalue())
            self.assertNotIn("Rank", out.getvalue())
            with redirect_stdout(out), patch("builtins.input", side_effect=["n"]) as ask:
                review.review(study, "rate")
            self.assertEqual(ask.call_count, 1)
            with redirect_stdout(out):
                review.review(study, "summary")
            self.assertIn("discovery 0/1", out.getvalue())


if __name__ == "__main__":
    unittest.main()

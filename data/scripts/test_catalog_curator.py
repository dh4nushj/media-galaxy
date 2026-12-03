"""Exercise crash recovery, identity changes and graph export on invented recordings."""
from contextlib import redirect_stdout
from copy import deepcopy
from io import StringIO
from pathlib import Path
import csv
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import ai_curator as ai
from apple_import import COLUMNS
import catalog_curator as c
from curated_graph import build
from test_ai_curator import invented


class CatalogCuration(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(TemporaryDirectory())) / "data"
        private = root / "private/apple"
        private.mkdir(parents=True)
        self.enterContext(patch.object(ai, "PRIVATE", private))
        self.enterContext(patch.object(ai, "DIRECTORY", private / "ai-curator"))
        self.rows = [invented(i) for i in range(1, 7)]
        self.cat = ai.Catalog(self.rows)
        self.ids = [r["id"] for r in self.rows]
        self.s, self.t = self.ids[:2]
        self.h, self.k = self.s[4:12], self.t[4:12]
        self.m = c.initial()
        self.batch = c.prepare(self.cat, self.m, "Invented model", seeds=[self.s])
        self.req = c.read(c.directory() / self.batch / "request.json")
        self.groups = {"atmosphere": [[self.k, "The picked strings carry the repeating refrain forward."]],
                       "discovery": [[self.k, "The turning guitar phrase becomes a melody for the horns."]]}
        self.raw = ai.encode({self.h: self.groups})
        c.checkpoint(self.cat, self.m)
        ai.freeze(private / "library.json", ai.encode(dict(recordings=self.rows)).encode())

    def test_frozen_generation_and_resume(self):
        self.assertEqual(self.batch, c.prepare(self.cat, c.state(), "Invented model"))
        self.assertEqual(len(self.req["cards"]), len(self.cat.rows))
        previous = c.state()
        c.accept(self.cat, self.m, self.batch, self.raw)
        # Simulate process exit before the updated manifest was written.
        c.recover(self.cat, previous)
        self.assertEqual(c.checkpoint(self.cat, previous)["completed"], 1)
        c.accept(self.cat, previous, self.batch, self.raw)
        with self.assertRaisesRegex(ValueError, "different response"):
            c.accept(self.cat, previous, self.batch, self.raw + " ")
        following = c.prepare(self.cat, previous, "Invented model")
        self.assertNotIn(self.s, previous["batches"][following]["seeds"])
        c.verify(previous)
        doc = c.read(c.directory() / self.batch / "accepted.json")
        doc["recommendations"][0]["provenance"]["model"] = "Misattributed"
        c.replace(c.directory() / self.batch / "accepted.json", doc)
        with self.assertRaisesRegex(ValueError, "replay"):
            c.verify(previous)

    def test_identity_pool_and_evidence_validation(self):
        for bad in ([[self.h, "This would be a self edge."]],
                    [["0123abcd", "This recording is outside the library."]],
                    self.groups["atmosphere"] * 2,
                    [[self.k, "Strong."]],
                    [[self.k, "Listeners voted for these two songs together."]],
                    [[self.k, "The listener data proves it is a 90% match."]],
                    [[self.k, "The repeating figure carries this melody forward.", 2]]):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                c.validate(self.cat, self.req, ai.encode({self.h: dict(self.groups, atmosphere=bad)}))
        with self.assertRaisesRegex(ValueError, "cover exactly"):
            c.validate(self.cat, self.req, "{}")
        with self.assertRaisesRegex(ValueError, "instructions"):
            c.validate(self.cat, dict(self.req, cards=[]), self.raw)
        with self.assertRaises(ValueError):
            c.validate(self.cat, dict(self.req, model=" "), self.raw)
        changed = deepcopy(self.rows)
        changed[1]["album"] = "Different version"
        with self.assertRaises(ValueError):
            c.validate(ai.Catalog(changed), self.req, self.raw)
        c.accept(self.cat, self.m, self.batch, self.raw)
        self.assertEqual(c.progress(ai.Catalog(changed), self.m)["completed"], 0)
        changed[1]["isrc"] = changed[0]["isrc"]
        self.assertEqual(c.progress(ai.Catalog(changed), self.m)["ambiguous"], 2)

    def test_rejected_batch_then_corrected_response(self):
        answer = c.directory() / "incoming.json"
        for raw, fails in [("{}", True), (self.raw, False)]:
            c.replace(answer, ai.decode(raw))
            with patch.object(sys, "argv", ["curator", "import", self.batch, str(answer)]), redirect_stdout(StringIO()):
                if fails:
                    with self.assertRaises(ValueError):
                        c.main()
                else:
                    c.main()
            self.assertEqual(c.state()["summary"]["completed"], int(not fails))
        self.assertEqual(c.state()["summary"]["failedImports"], 1)

    def test_add_and_refresh_preserve_catalog_and_prior_receipts(self):
        c.accept(self.cat, self.m, self.batch, self.raw)
        base = ai.PRIVATE / "library.json"
        before = base.read_bytes()
        imports = ai.PRIVATE.parent.parent / "imports"
        imports.mkdir()
        path = imports / "extra.csv"
        with path.open("w", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(COLUMNS)
            writer.writerow(["Invented Addition", "Imaginary Artist", "Test", "", "701", "", "1", ""])
        with self.assertRaises(ValueError):
            c.add(self.cat, base)
        updated = c.add(self.cat, path)
        self.assertEqual(updated.digest, c.add(updated, path).digest)
        self.assertEqual(before, base.read_bytes())
        self.assertEqual(c.load_catalog().digest, updated.digest)
        self.assertEqual(c.progress(updated, self.m)["completed"], 1)
        new, = updated.rows.keys() - self.cat.rows.keys()
        batch = c.prepare(updated, self.m, "Invented model", seeds=[new])
        req = c.read(c.directory() / batch / "request.json")
        self.assertIn(self.cat.card(self.t), req["cards"])
        abstain = dict.fromkeys(ai.CATEGORIES, "I am unfamiliar with this recording.")
        c.accept(updated, self.m, batch, ai.encode({new[4:12]: abstain}))
        refresh = c.prepare(updated, self.m, "Invented model", seeds=[self.s], revision="second look")
        c.accept(updated, self.m, refresh, ai.encode({self.h: abstain}))
        self.assertTrue((c.directory() / self.batch / "accepted.json").exists())
        self.assertEqual(c.checkpoint(updated, self.m)["fullyAbstained"], 2)
        c.verify(self.m)

    def test_category_overlap_layout_and_private_allowlist(self):
        c.accept(self.cat, self.m, self.batch, self.raw)
        atlas, stats = build(self.cat, self.m, {})
        self.assertEqual(atlas, build(self.cat, self.m, {})[0])
        self.assertEqual(stats["edges"], 1)
        self.assertEqual(stats["isolates"], 4)
        self.assertEqual(stats["weakComponents"], 5)
        self.assertEqual(len({tuple(n["position"]) for n in atlas["nodes"]}), 6)
        source, target = atlas["nodes"][:2]
        self.assertFalse(target["curated"])
        self.assertFalse(target["edges"])
        self.assertEqual({j["category"] for j in source["edges"][0]["judgments"]}, set(ai.CATEGORIES))
        for secret in ("appleIds", "isrc", "sourceRows", "listenerNote", "secret opinion", self.raw):
            self.assertNotIn(secret, ai.encode(atlas))

    def test_overlapping_pending_batches_and_outdated_requests(self):
        with self.assertRaisesRegex(ValueError, "overlapping"):
            c.prepare(self.cat, self.m, "Another model", seeds=[self.s, self.t])
        updated = ai.Catalog(self.rows + [invented(20)])
        c.recover(updated, self.m)
        with self.assertRaisesRegex(ValueError, "outdated"):
            c.accept(updated, self.m, self.batch, self.raw)
        self.assertNotEqual(c.prepare(updated, self.m, "Another model"), self.batch)

    def test_supplement_recovery_and_isolate_placement_provenance(self):
        c.accept(self.cat, self.m, self.batch, self.raw)
        original = build(self.cat, self.m, {})[0]["nodes"][0]["edges"][0]
        extra = c.prepare(self.cat, self.m, "Another curator", seeds=[self.s],
                          revision="supplement", supplemental=True)
        previous = deepcopy(self.m)
        groups = {**self.groups, "atmosphere": [[self.ids[2][4:12], "Another invented choice for this synthetic trial."]]}
        c.accept(self.cat, self.m, extra, ai.encode({self.h: groups}))
        c.recover(self.cat, previous)
        self.assertEqual(previous["active"][self.s], [self.batch, extra])
        graph, stats = build(self.cat, previous, {})
        self.assertIn(original, graph["nodes"][0]["edges"])
        self.assertEqual(sum(stats["isolatePlacement"].values()), stats["isolates"])
        self.assertEqual([n["id"] for n in graph["nodes"] if "placement" in n], self.ids[3:])
        c.checkpoint(self.cat, previous)
        c.verify(previous)

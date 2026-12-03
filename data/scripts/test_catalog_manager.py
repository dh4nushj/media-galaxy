"""Run complete management transactions on a fresh invented catalog."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import ai_curator as ai
import catalog_curator as c
from catalog_manager import dispatch


class Manager(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(TemporaryDirectory())) / "private" / "apple"
        self.enterContext(patch.object(ai, "PRIVATE", root))
        self.enterContext(patch.object(ai, "DIRECTORY", root / "ai-curator"))
        self.assertEqual(dispatch("status", {})["total"], 0)
        preview = dispatch("preview", dict(kind="csv", text="title,artist,album\n"
                           "Imaginary Night,Imaginary Artist,North\nFictional Sky,Made Up,West\n"
                           "Cloud Print,Made Up,East\nCloud Print,Made Up,East"))
        self.assertEqual(preview["counts"]["duplicate"], 1)
        self.assertEqual(dispatch("confirm", preview)["added"], 3)
        self.assertEqual(dispatch("confirm", preview)["added"], 0)
        self.ids = list(c.load_catalog().rows)
        self.a, self.b, self.d = self.ids

    def answers(self, batch):
        h = self.a[4:12]
        return dict(batch=batch, raw=json.dumps({h: dict(
            atmosphere=[[self.b[4:12], "The sparse arrangement carries the falling phrase forward."]],
            discovery="Unfamiliar with the remaining invented arrangements.")}))

    def edit(self, action, target, seed=None, **kwargs):
        seed = seed or self.a
        revision = dispatch("edits", dict(seed=seed))["revision"]
        return dispatch("edit", dict(seed=seed, target=target, action=action, revision=revision, **kwargs))

    def node(self, seed):
        return next(n for n in dispatch("graph", {})["nodes"] if n["id"] == seed)

    def test_request_resume_accept_edits_refresh_undo_rebuild(self):
        req = dispatch("prepare", dict(model="Invented curator", seeds=[self.a]))
        batch = req["batch"]
        self.assertEqual(req, dispatch("resume", dict(batch=batch)))
        self.assertIn(self.b[4:12], req["prompt"])
        answer = self.answers(batch)
        with self.assertRaises(ValueError):
            dispatch("validate", dict(batch=batch, raw="{}"))
        self.assertEqual(dispatch("validate", answer)["recommendations"], 1)
        self.assertEqual(dispatch("status", {})["completed"], 0)
        dispatch("accept", answer)
        dispatch("build", {})
        original = self.node(self.a)["edges"]
        rm = self.edit("remove", self.b)
        self.assertEqual(self.node(self.a)["edges"], [])
        self.edit("add", self.d, category="discovery", explanation="A personal connection.")
        self.assertEqual(self.node(self.a)["edges"][0]["judgments"][0]["author"], "user")
        with self.assertRaisesRegex(ValueError, "changed"):
            dispatch("undo", dict(seed=self.a, revision=rm["revision"]))
        refresh = dispatch("prepare", dict(model="Another model", seeds=[self.a]))
        dispatch("accept", self.answers(refresh["batch"]))
        self.assertEqual(dispatch("build", {})["edges"], 1)
        self.assertEqual(self.node(self.a)["edges"][0]["to"], self.d)
        self.edit("restore", self.b)
        self.assertEqual({e["to"] for e in self.node(self.a)["edges"]}, {self.b, self.d})
        for _ in range(3):
            dispatch("undo", dict(seed=self.a, revision=dispatch("edits", dict(seed=self.a))["revision"]))
        self.assertEqual(self.node(self.a)["edges"][0]["to"], original[0]["to"])
        self.assertFalse(dispatch("edits", dict(seed=self.a))["canUndo"])
        self.edit("add", self.b, seed=self.d, category="discovery")
        self.assertEqual(dispatch("build", {})["edges"], 2)
        self.assertFalse(self.node(self.d)["curated"])
        self.assertFalse(self.node(self.b)["edges"])
        c.verify(c.state())

    def test_interleaved_preview_and_outdated_batch(self):
        first = dispatch("preview", dict(kind="manual", title="Two", creator="Two", album="Two"))
        req = dispatch("prepare", dict(model="Invented model", size=2))
        second = dispatch("preview", dict(kind="manual", title="Three", creator="Three", album="Three"))
        with self.assertRaisesRegex(ValueError, "preview changed"):
            dispatch("confirm", first)
        self.assertEqual(dispatch("confirm", second)["added"], 1)
        with self.assertRaisesRegex(ValueError, "outdated"):
            dispatch("resume", req)
        with self.assertRaises(ValueError):
            dispatch("resume", dict(batch="../manifest"))
        for key in ("path", "file"):
            with self.assertRaises(ValueError):
                dispatch("preview", {key: "/tmp/test", "kind": "csv"})

    def test_restore_a_pair_dropped_by_a_later_ai_generation(self):
        req = dispatch("prepare", dict(model="Original fixture model", seeds=[self.a]))
        dispatch("accept", self.answers(req["batch"]))
        dispatch("build", {})
        self.edit("remove", self.b)
        refresh = dispatch("prepare", dict(model="Second fixture model", seeds=[self.a]))
        raw = json.dumps({self.a[4:12]: dict.fromkeys(ai.CATEGORIES, "No convincing new choice.")})
        dispatch("accept", dict(batch=refresh["batch"], raw=raw))
        dispatch("build", {})
        self.assertEqual(self.node(self.a)["edges"], [])
        self.edit("restore", self.b)
        edge, = self.node(self.a)["edges"]
        self.assertEqual(edge["to"], self.b)
        self.assertEqual(edge["judgments"][0]["author"], "user")
        dispatch("build", {})
        self.assertEqual(self.node(self.a)["edges"], [edge])
        revision = dispatch("edits", dict(seed=self.a))["revision"]
        dispatch("undo", dict(seed=self.a, revision=revision))
        self.assertEqual(self.node(self.a)["edges"], [])

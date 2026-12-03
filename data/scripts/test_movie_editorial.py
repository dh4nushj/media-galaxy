import tempfile
import unittest
from pathlib import Path

from movie_editorial import accept, apply, receipts
from movie_sources import read, save


class EditorialTests(unittest.TestCase):
    def test_restart_preserves_shared_evidence_and_detects_invalid_edits(self):
        with tempfile.TemporaryDirectory() as d:
            local = Path(d)
            dest = local/"galaxy.json"
            community = dict(to="film-Q2", weight=.24, kind="community", shared=60, cosine=.4, source="MovieTweetings")
            graph = dict(provenance={}, nodes=[
                dict(id="film-Q1", curated=False, edges=[community.copy()], abstentions={}),
                dict(id="film-Q2", curated=True, edges=[], abstentions={})])
            save(dest, {"graph":graph})
            categories = dict(atmosphere=[["film-Q2", "Both mysteries unfold during a single rehearsal."]],
                              discovery="I cannot identify a defensible second relationship.")
            batch = dict(model="Fixture", sources={"film-Q1":categories})
            key = accept(local,batch)
            self.assertEqual(accept(local,batch),key)
            self.assertEqual(len(receipts(local)),1)
            with self.assertRaises(ValueError):
                accept(local,batch | {"model":"Other"})
            apply(graph,receipts(local))
            edge = graph["nodes"][0]["edges"][0]
            self.assertEqual({k:v for k,v in edge.items() if k!="judgments"},community)
            self.assertEqual(edge["judgments"][0]["batch"],key)
            self.assertEqual(graph["provenance"]["completed"],2)
            for target in ["film-Q1","film-Q3"]:
                bad = dict(sources={"film-Q1":categories|{"atmosphere":[[target,"A handwritten comparison of two works."]]}},model="Fixture")
                with self.assertRaises(ValueError):
                    apply(read(dest)["graph"],[("draft",bad)])
            save(local/"editorial"/"accepted"/(key+".json"), {})
            with self.assertRaisesRegex(ValueError,"checksum"):
                receipts(local)

    def test_explanation_correction_preserves_pair_and_other_judgments(self):
        from movie_editorial import accept_correction, correct
        with tempfile.TemporaryDirectory() as d:
            local = Path(d)
            g = {"nodes": [dict(id=k, curated=False, edges=[], abstentions={}) for k in ["a", "b"]], "provenance": {}}
            save(local/"galaxy.json", {"graph": g})
            first = "An observation about the earlier adaptation."
            updated = "The animated city separates its inhabitants by the level on which they live."
            row = {"atmosphere": [["b", first]], "discovery": [["b", "The two travelers share an unusual itinerary."]]}
            original = accept(local, {"sources": {"a": row}, "model": "Fixture"})
            apply(g, receipts(local))
            save(local/"galaxy.json", {"graph": g})
            change = dict(source="a", target="b", category="atmosphere", originalBatch=original,
                          previousExplanation=first, explanation=updated)
            receipt = {"corrections": [change]}
            key = accept_correction(local, receipt)
            self.assertEqual(key, accept_correction(local, receipt))
            with self.assertRaises(ValueError):
                accept_correction(local, {"corrections": [change | {"explanation": first}]})
            correct(g, receipts(local, "corrections"))
            pair = g["nodes"][0]["edges"][0]
            self.assertEqual(pair["to"], "b")
            self.assertEqual([j["batch"] for j in pair["judgments"]], [key, original])
            self.assertEqual(pair["judgments"][0]["explanation"], updated)

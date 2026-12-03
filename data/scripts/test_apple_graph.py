"""Synthetic source-shaped inputs only."""
import unittest
from uuid import UUID

from apple_enrich import match, vector
from apple_graph import build, inferred, INF

TRACK = dict(id="example", creator="Invented Artist", album="Sample Record", title="Sample Title",isrc="USABC0012345")
ROW = {"id":str(UUID(int=1)),"title":"Sample Title","isrcs":["USABC0012345"],
       "artist-credit":[{"name":"Invented Artist","artist":{"id":str(UUID(int=3))}}],
       "releases":[{"title":"Sample Record"}],"first-release-date":"1984-05","tags":[{"name":"funk","count":1}]}


class EvidenceTests(unittest.TestCase):
    def test_matches_require_recording_evidence(self):
        self.assertEqual(match(TRACK,[ROW])["year"],1984)
        self.assertEqual(match(TRACK,[ROW,dict(ROW,id=str(UUID(int=2)))])["status"],"ambiguous")
        self.assertEqual(match(dict(TRACK,title="Sample Title (Live)"),[ROW])["status"],"unresolved")
        self.assertEqual(match(dict(TRACK,isrc="",album="Other"),[ROW])["status"],"unresolved")
        self.assertEqual(match(dict(TRACK,isrc=""),[ROW])["basis"],"artist + title + album")
        self.assertIsNone(vector({"rhythm":{}}))

    def test_isolates_are_searchable_and_do_not_generate_edges(self):
        tracks=[dict(TRACK,id=str(i),title=f"Example {i}",sourceRows=[i],occurrences=99) for i in range(12)]
        def run():
            return build(tracks,{}, {}, {}, "observed")
        (data,stats)=run()
        self.assertEqual(run()[0],data)
        self.assertEqual(stats["weakComponents"],12)
        self.assertEqual(stats["reachableOrderedPairFraction"],0)
        self.assertIsNone(stats["geometry"]["recall10"])
        self.assertNotIn("sourceRows",str(data))
        self.assertNotIn("occurrences",str(data))
        self.assertEqual(len({tuple(n["position"]) for n in data["nodes"]}),12)

    def test_acoustic_threshold_and_provenance(self):
        tracks=[dict(TRACK,id=str(i)) for i in range(30)]
        matches={t["id"]:{"mbid":t["id"],"artistIds":[str(int(t["id"])//2)]} for t in tracks}
        feats={str(i):[float(i)]*6 for i in range(30)}
        feats["29"]=[150.]*6
        edges=inferred(tracks,matches,feats)
        self.assertTrue(edges["0"])
        self.assertFalse(edges["29"])
        for src,adj in edges.items():
            self.assertLessEqual(len(adj),5)
            for e in adj:
                self.assertEqual(e["source"],INF)
                self.assertEqual(e["kind"],"inferred")
                self.assertNotIn("votes",e)
                self.assertNotEqual(matches[src]["artistIds"],matches[e["to"]]["artistIds"])
        # Small connected subgraph with asymmetric ranking and one isolated recording.
        subset=tracks[:4]
        candidate={"0":[dict(edges["0"][0],to="1")],"1":[dict(edges["0"][0],to="2")]}
        _,stats=build(subset,{}, {},candidate,"hybrid")
        self.assertEqual(stats["reachableOrderedPairFraction"],.25)
        self.assertEqual(stats["geometry"]["recall5"],1)
        self.assertEqual(stats["connectedNodeTrials"]["hierarchical"]["repeatMaxDelta"],0)

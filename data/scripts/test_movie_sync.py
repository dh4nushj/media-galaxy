import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import movie_sources as sources
import movie_sync as sync
from movie_community import recommendations


class MovieSyncTests(unittest.TestCase):
    def test_rating_and_identity(self):
        f = dict(title=["A"], imdb=["tt1234567"], us=["Q18665334"], credit=["Director"], language=["English"],
                 type=["film"], genre=["adventure film"], date=["2020-01-02"])
        self.assertEqual(sources.normalize("Q1", f, 12)["id"],"film-Q1")
        for change in [dict(imdb=["tt1234567","tt0123456"]),dict(us=["Q18665344"]),dict(type=["television series"]),
                       dict(us=[]),dict(genre=["pornographic film"])]:
            self.assertIsNone(sources.normalize("Q1",f|change,12))
        self.assertEqual(sources.normalize("Q1",f|dict(us=[],uk=["Q23301855"]),12)["region"],"UK")

    def test_centering_support_duplicates_and_shrinkage(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"r"
            with path.open("w") as stream:
                for user in range(22):
                    for m in range(5):
                        r = (9 if user%2 else 2) if m<2 else 5
                        stream.write(f"{user}::{m:07}::{r}::100\n")
                    stream.write(f"{user}::0000000::1::50\n")
                    if user < 10:
                        stream.write(f"{user}::0000005::9::100\n")
            ns = [dict(id=str(i),film=dict(format="Film"),edges=[]) for i in [0,1,5]]
            ext = {n["id"]:"tt"+n["id"].zfill(7) for n in ns}
            r = recommendations(path,ext,ns)
            self.assertEqual(r["0"][0]["to"],"1")
            self.assertEqual(r["0"][0]["shared"],22)
            self.assertAlmostEqual(r["0"][0]["weight"],22/62)
            self.assertNotIn("5",r)
            self.assertFalse(recommendations(path,ext|{"1":ext["0"]},ns))
            self.assertFalse(recommendations(path,ext|{"outside":ext["0"]},ns))

    def test_accepted_membership_recovers_after_interrupted_build(self):
        base=sources.read(sources.BASE)
        f=dict(id="film-Q999999999",title="Invented",year=2020, released="2020-01-01",credits=["D"],languages=["English"],
               genres=["drama film"],countries=[],imdb="tt9999999",rating="PG",region="US",sites=7)
        roster=dict(date="2020-01-02",films={f["id"]:f},external={})
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            with (patch.object(sync,"LOCAL",root),patch.object(sync,"STATE",root/"members"),
                  patch.object(sync,"GRAPH",root/"graph"),patch.object(sync,"dataset",return_value=roster),
                  patch.object(sources,"ratings_file",return_value=root/"ratings"),
                  patch.object(sync,"recommendations",return_value={})):
                body=dict(ids=[f["id"]],date=roster["date"])
                with patch.object(sync,"make_graph",side_effect=ValueError("interruption")), self.assertRaises(ValueError):
                    sync.dispatch("movie-add",body)
                self.assertTrue((root/"last-error.json").exists())
                graph=sync.dispatch("movie-graph",{})
                self.assertEqual(len(graph["nodes"]),len(base["nodes"])+1)
                self.assertEqual(sync.dispatch("movie-add",body)["added"],0)
                self.assertEqual(graph,sync.dispatch("movie-graph",{}))
                before=(root/"graph").read_bytes()
                sync.dispatch("movie-build",{})
                self.assertEqual(before,(root/"graph").read_bytes())
                other = "film-Q999999998"
                roster["films"] = {other: f|{"id":other}}
                self.assertEqual(sync.dispatch("movie-preview",{})["total"],0)
                with self.assertRaisesRegex(ValueError,"current batch"):
                    sync.dispatch("movie-add",body|{"ids":[other]})

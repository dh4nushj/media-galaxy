"""Invented source-shaped examples; these are never part of the music catalog."""
import unittest
from music_archive import identity, pair_counts


class ArchiveTests(unittest.TestCase):
    def test_duplicate_excerpt_and_unicode(self):
        row = dict(artist=" Béla ", title="Blue", original_url="recording-1", track_number="2", album="a")
        self.assertEqual(identity(row), identity(dict(row, artist="BÉLA", clip_id="6")))
        self.assertNotEqual(identity(row), identity(dict(row, original_url="live-2")))
        self.assertIsNone(identity(dict(row, title=" ")))

    def test_relative_votes(self):
        row = dict(clip1_id="1", clip2_id="2", clip3_id="3", clip1_numvotes="3",
                   clip2_numvotes="0", clip3_numvotes="1")
        clips = {"1":"a", "2":"b", "3":"c"}
        self.assertEqual(pair_counts(row, clips), [(("b","c"),3,4),(("a","c"),0,4),(("a","b"),1,4)])
        self.assertEqual(pair_counts(row, dict(clips, **{"1":"b"})), [])
        with self.assertRaises(ValueError):
            pair_counts(dict(row, clip1_numvotes="-1"), clips)

    def test_source_shaped_tables_build_only_observed_positive_pairs(self):
        from pathlib import Path
        import tempfile
        from music_archive import GROUPS, normalize

        with tempfile.TemporaryDirectory() as tmp:
            cache = Path(tmp)
            (cache / "clip_info_final.csv").write_text(
                "clip_id\tartist\ttitle\toriginal_url\n"
                "1\tExample\tOne\tr1\n4\tExample\tOne\tr1\n"
                "2\tExample\tTwo\tr2\n3\tExample\tThree\tr3\n"
                "5\tExample\tFour\tr4\n"
            )
            (cache / "comparisons_final.csv").write_text(
                "clip1_id\tclip2_id\tclip3_id\tclip1_numvotes\tclip2_numvotes\tclip3_numvotes\n"
                "1\t2\t3\t3\t0\t1\n4\t2\t3\t1\t0\t3\n"
            )
            (cache / "annotations_final.csv").write_text(
                "clip_id\tclassical\n1\t1\n2\t1\n3\t1\n5\t1\n"
            )
            archive = normalize(cache)
            nodes = {n["title"]: n for n in archive["nodes"]}
            self.assertEqual(set(nodes), {"One", "Two", "Three"})
            self.assertEqual(archive["stats"]["collapsedClipRows"], 1)
            self.assertEqual(archive["stats"]["positivePairs"], 2)
            self.assertEqual(GROUPS[nodes["One"]["group"]]["name"], "Classical")
            for title in ["One", "Three"]:
                edge, = nodes[title]["edges"]
                self.assertEqual(edge, dict(to=nodes["Two"]["id"], weight=.5, votes=4, comparisons=8))
                self.assertIn(dict(edge, to=nodes[title]["id"]), nodes["Two"]["edges"])

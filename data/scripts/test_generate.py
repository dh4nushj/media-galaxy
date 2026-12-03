"""Check the relationship between the offline embedding and ranked edges."""
import math
import unittest

from generate import build, feature
from measure_layout import statistics


class FixtureTests(unittest.TestCase):
    def test_neighborhoods_match_feature_distance(self):
        for medium in ("movies", "music"):
            nodes = build(medium)["nodes"]
            features = [feature(i) for i in range(len(nodes))]
            for i, node in enumerate(nodes):
                distances = {}
                for j, other in enumerate(nodes):
                    if other["id"] == node["id"]:
                        continue
                    distances[other["id"]] = math.dist(features[i], features[j])
                nearest = sorted(distances, key=distances.get)[:5]
                self.assertEqual(set(nearest), {e["to"] for e in node["edges"]})
                for edge in node["edges"]:
                    expected = math.exp(-0.65 * distances[edge["to"]])
                    self.assertAlmostEqual(expected, edge["weight"], delta=0.000052)

    def test_volume_and_neighbor_retention(self):
        stats = statistics(build("music")["nodes"])
        self.assertGreater(min(stats["pca"]), 0.25)
        self.assertGreater(stats["recall@10"], 0.9)

    def test_community_geometry_is_rigid(self):
        nodes = build("music")["nodes"]
        for i, a in enumerate(nodes):
            for j, b in enumerate(nodes[:i]):
                if a["group"] == b["group"]:
                    self.assertAlmostEqual(math.dist(a["position"], b["position"]),
                                           84 * math.dist(feature(i), feature(j)),
                                           delta=0.00018)

    def test_reproducible(self):
        self.assertEqual(build("music"), build("music"))


if __name__ == "__main__":
    unittest.main()

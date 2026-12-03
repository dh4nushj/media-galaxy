"""Small invented graphs for offline layout and metric regression tests."""
import unittest
import networkx as nx
import numpy as np
from music_layout import layout, metrics


class LayoutTests(unittest.TestCase):
    def test_fixed_seed_layout(self):
        graph = nx.cycle_graph(15)
        nx.set_edge_attributes(graph, .75, "weight")
        a = layout(graph, "hierarchical")
        self.assertTrue(np.array_equal(a,layout(graph,"hierarchical")))
        self.assertTrue(np.isfinite(a).all())
        self.assertAlmostEqual(np.max(np.linalg.norm(a,axis=1)),84,places=3)

    def test_directed_truth_and_denominator(self):
        graph = nx.DiGraph()
        graph.add_nodes_from(range(12))
        graph.add_weighted_edges_from([(0,1,1),(0,11,.5)])
        xyz = np.array([[i,0,0] for i in graph])
        result = metrics(graph,xyz)
        self.assertEqual(result["evaluatedNodes"],1)
        self.assertEqual(result["recallAt10"],.5)

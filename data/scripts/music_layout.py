"""Measure UMAP and community layouts from source edges; tags never enter geometry."""
import numpy as np
import networkx as nx
from scipy.spatial.distance import cdist
from scipy import sparse

SEED = 83


def diffusion_umap(graph):
    from umap import UMAP
    a = nx.to_scipy_sparse_array(graph, nodelist=range(len(graph)), format="csr", weight="weight")
    sums = np.asarray(a.sum(axis=1)).ravel()
    transition = sparse.diags(1 / np.maximum(sums, 1e-12)) @ a
    lazy = (sparse.eye(len(graph)) + transition) * .5
    # Rows are distributions reached after three steps in the weighted graph.
    features = (lazy @ lazy @ lazy).toarray()
    return UMAP(n_components=3, n_neighbors=min(10, len(graph)-1), min_dist=.18,
                random_state=SEED, n_jobs=1, init="random", compatibility_layout=True).fit_transform(features)


def hierarchical(graph):
    groups = sorted(nx.community.louvain_communities(graph, seed=SEED, weight="weight"), key=min)
    membership = {node:i for i,g in enumerate(groups) for node in g}
    coarse = nx.Graph()
    coarse.add_nodes_from(range(len(groups)))
    for a,b,data in graph.edges(data=True):
        i,j = membership[a], membership[b]
        if i != j:
            old = coarse.get_edge_data(i,j,default={}).get("weight",0)
            coarse.add_edge(i,j,weight=old+data["weight"])
    centers = nx.spring_layout(coarse, dim=3, seed=SEED, iterations=120, method="force")
    positions = np.zeros((len(graph),3))
    points = np.array([centers[i] for i in coarse])
    distances = cdist(points,points)
    np.fill_diagonal(distances,np.inf)
    for i,group in enumerate(groups):
        local = nx.spring_layout(graph.subgraph(sorted(group)), dim=3, seed=SEED,
                                 iterations=100, method="force")
        radius = min(.23, .39*distances[i].min())
        for n in group:
            positions[n] = centers[i]+radius*local[n]
    return positions


def layout(graph, method):
    xyz = diffusion_umap(graph) if method == "umap" else hierarchical(graph)
    xyz = np.asarray(xyz, dtype=float)
    xyz -= xyz.mean(axis=0)
    return np.round(xyz * (84 / np.max(np.linalg.norm(xyz,axis=1))), 4)


def metrics(graph, xyz):
    squared = cdist(xyz, xyz, metric="sqeuclidean")
    np.fill_diagonal(squared,np.inf)
    near = np.argsort(squared, axis=1, kind="stable")[:,:10]
    recalls = []
    for n in graph:
        truth = sorted(graph[n], key=lambda t:(-graph[n][t]["weight"],t))[:10]
        if truth:
            recalls.append(len(set(truth).intersection(near[n]))/len(truth))
    variance = np.linalg.eigvalsh(np.cov(xyz.T))[::-1]
    return {"recallAt10":float(np.mean(recalls)), "evaluatedNodes":len(recalls),
            "varianceShares":(variance/variance.sum()).tolist(),
            "rmsAxisRatio":float(np.sqrt(variance[-1]/variance[0]))}

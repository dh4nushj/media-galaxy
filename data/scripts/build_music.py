"""Build the noncommercial comparison atlas and a separate measured quality report."""
import argparse
from collections import Counter
import gzip
import json
import logging
import multiprocessing as mp
import os
from pathlib import Path
import resource
import tempfile
import time

import networkx as nx
import numpy as np
from music_archive import GROUPS, PROVENANCE, ROOT, load_archive, write_json
from music_layout import SEED, layout, metrics


def subset(nodes, limit):
    source = nx.Graph()
    by_id = {n["id"]:n for n in nodes}
    for n in nodes:
        source.add_edges_from((n["id"], e["to"]) for e in n["edges"])
    ids = set()
    for component in sorted(nx.connected_components(source), key=lambda c:(-len(c),min(c))):
        left = limit-len(ids)
        if left < 2:
            break
        if left >= len(component):
            ids.update(component)
        else:
            order = nx.bfs_tree(source, min(component), sort_neighbors=sorted)
            ids.update(list(order)[:left])
    selected = [{**by_id[i], "edges":[e for e in by_id[i]["edges"] if e["to"] in ids]} for i in sorted(ids)]
    indices = {n["id"]:i for i,n in enumerate(selected)}
    graph = nx.Graph()
    graph.add_nodes_from(range(len(selected)))
    for i,n in enumerate(selected):
        for e in n["edges"]:
            graph.add_edge(i, indices[e["to"]], weight=e["weight"])
    return selected, graph


def trial(graph, method, path):
    start = time.perf_counter()
    xyz = layout(graph, method)
    elapsed = time.perf_counter()-start
    second = layout(graph, method)
    write_json(path, {"positions":xyz.tolist(), **metrics(graph,xyz), "layoutSeconds":elapsed,
                      "repeatMaxDelta":float(np.abs(xyz-second).max()),
                      "processPeakRSSMiB":resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024})


def build(limit, output, report_path):
    start = time.perf_counter()
    archive = load_archive()
    nodes, graph = subset(archive["nodes"], limit)
    if len(nodes)<10:
        raise ValueError("Insufficient similarity coverage for comparison")
    trials = {}
    with tempfile.TemporaryDirectory() as tmp:
        for method in ("hierarchical","umap"):
            path = Path(tmp)/method
            logging.info("Measuring %s on %d recordings", method,len(nodes))
            proc = mp.get_context("spawn").Process(target=trial,args=(graph,method,path))
            proc.start()
            proc.join()
            if proc.exitcode:
                raise RuntimeError(f"{method} measurement failed")
            trials[method] = json.loads(path.read_text())
    # Prefer measurable volumetric spread, then maximize observed-neighbor retention.
    chosen = max(trials,key=lambda k:(min(trials[k]["varianceShares"])>=.15,trials[k]["recallAt10"]))
    xyz = trials[chosen]["positions"]
    for run in trials.values():
        del run["positions"]
    histogram = Counter()
    cross = 0
    by_id = {n["id"]:n for n in nodes}
    weights = []
    for n,position in zip(nodes,xyz):
        n.update(position=position,year=None,popularity=None,search=(n["title"]+" "+n["creator"]).casefold())
        histogram[len(n["edges"])]+=1
        for e in n["edges"]:
            weights.append(e["weight"])
            cross+=int(n["group"]!=by_id[e["to"]]["group"] and len(GROUPS)-1 not in (n["group"],by_id[e["to"]]["group"]))
    catalog = {"version":1,"medium":"music","source":"magnatagatune","provenance":{**PROVENANCE,"layout":chosen,"seed":SEED,"version":f"comparisons-1-{len(nodes)}"},
               "groups":GROUPS,"nodes":nodes}
    write_json(output,catalog)
    groups=Counter(GROUPS[n["group"]]["name"] for n in nodes)
    data=output.read_bytes()
    report={**archive["stats"],"cap":limit,"tracks":len(nodes),"arcs":len(weights),
            "degreeHistogram":dict(histogram),"componentSizes":sorted(map(len,nx.connected_components(graph)),reverse=True),
            "groups":groups,"crossKnownGenreArcs":cross,"missingYear":len(nodes),"missingListenerCounts":len(nodes),
            "missingTags":sum(not n["tags"] for n in nodes),"weightMinMedianMax":np.quantile(weights,[0,.5,1]).tolist(),
            "layouts":trials,"selectedLayout":chosen,"bytes":len(data),"gzipBytes":len(gzip.compress(data,mtime=0)),
            "cachedBuildSeconds":time.perf_counter()-start}
    write_json(report_path,report)
    print(json.dumps(report,indent=2))


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit",type=int,default=2500,choices=range(200,3001),metavar="200..3000")
    parser.add_argument("--output",type=Path,default=ROOT/"public/data/music-real.json")
    parser.add_argument("--report",type=Path,default=ROOT/"docs/music-release.json")
    args=parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    for name in ("NUMBA_NUM_THREADS","OPENBLAS_NUM_THREADS","OMP_NUM_THREADS","MKL_NUM_THREADS"):
        os.environ[name]="1"
    build(args.limit,args.output,args.report)

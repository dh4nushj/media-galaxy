"""Arrange accepted, directed recommendations in a separate private atlas."""
from collections import Counter, defaultdict
import math

import networkx as nx
import numpy as np

import ai_curator as ai
import catalog_curator as c
import recommendation_edits as edits
from apple_enrich import norm
from apple_graph import COLORS, balanced, catalog_positions, spatial
from music_layout import layout, SEED


def directions(n):
    """Evenly spaced unit vectors on a sphere."""
    i = np.arange(n)
    z = 1 - 2 * (i + .5) / n
    angle = math.pi * (3 - math.sqrt(5)) * i
    ring = np.sqrt(1 - z*z)
    return np.column_stack((ring*np.cos(angle), ring*np.sin(angle), z))


def next_center(centers, radii, radius, rays):
    # Find the shortest clear ray beyond the exclusion spheres of earlier components.
    projection = rays @ np.asarray(centers).T
    distance_squared = np.sum(np.square(centers), axis=1)
    clearance = np.square(np.asarray(radii) + radius + 1)
    discriminant = clearance - distance_squared + projection**2
    exits = np.where(discriminant >= 0, projection + np.sqrt(np.maximum(0, discriminant)), 0)
    lengths = np.maximum(0, exits.max(axis=1))
    best = lengths.argmin()
    return rays[best] * lengths[best]


def geometry(graph, keys):
    points = np.zeros((len(graph), 3))
    isolates = sorted(nx.isolates(graph), key=keys.__getitem__)
    supported = graph.subgraph([i for i in graph if graph.degree(i)])
    if not supported:
        points[isolates] = catalog_positions(len(isolates))
        return points, "Alphabetical shelves", {i: "alphabeticalIndex" for i in isolates}
    components = sorted(nx.connected_components(supported), key=lambda g: (-len(g), min(g)))
    centers, radii = [], []
    rays = directions(64)
    for component in components:
        ids = sorted(component)
        local = nx.convert_node_labels_to_integers(graph.subgraph(ids), ordering="sorted")
        method = "umap" if len(ids) >= 12 else "hierarchical"
        xyz = balanced(layout(local, method))
        radius = len(ids) ** (1/3)
        center = next_center(centers, radii, radius, rays) if centers else np.zeros(3)
        points[ids] = center + xyz * (radius / 84)
        centers.append(center)
        radii.append(radius)
    idx = sorted(supported)
    points[idx] -= points[idx].mean(axis=0)
    points[idx] *= 80 / np.linalg.norm(points[idx], axis=1).max()
    placement = place_isolates(points, idx, isolates, keys)
    return np.round(points, 4), "3D graph diffusion · separately packed components", placement


def place_isolates(points, connected, isolates, keys):
    """Use matching credits only for placement. Other stars occupy open 3D space."""
    by_artist, by_album = defaultdict(list), defaultdict(list)
    for i in connected:
        artist, album = keys[i][:2]
        by_artist[artist].append(i)
        if album:
            by_album[artist, album].append(i)
    placement = {}
    occupied = list(connected)
    offsets = directions(12) * 6
    rays = directions(len(isolates)) if isolates else []
    for k, i in enumerate(isolates):
        artist, album = keys[i][:2]
        matches = by_album.get((artist, album)) or by_artist.get(artist)
        if matches:
            peers = points[matches]
            # Use a real peer nearest the median; a centroid could fall between regions.
            anchor = peers[np.linalg.norm(peers - np.median(peers, axis=0), axis=1).argmin()]
            placement[i] = "albumCredit" if (artist, album) in by_album else "artistCredit"
        else:
            # Vary radius as well as direction so unplaced stars have actual depth.
            anchor = rays[k] * (26 + 48 * ((k * .61803398875) % 1))
            placement[i] = "openSpace"
        options = anchor + offsets
        distances = np.linalg.norm(options[:, None] - points[occupied], axis=2)
        points[i] = options[distances.min(axis=1).argmax()]
        occupied.append(i)
    return placement


def pack_edges(rows):
    """Interleave trial lists by original rank. One navigable edge can carry both judgments."""
    categories = defaultdict(list)
    for batch, row in rows:
        priority = bool(row["provenance"].get("supplemental"))
        categories[row["category"]].append((priority, row["rank"], batch, row))
    by_target = {}
    for category, items in categories.items():
        seen = set()
        for _, _, batch, row in sorted(items, key=lambda x: x[:3]):
            target = row["recordingId"]
            if target in seen:
                continue
            seen.add(target)
            edge = by_target.setdefault(target, dict(to=target, kind="curated", judgments=[]))
            edge["judgments"].append(dict(category=category, rank=len(seen),
                    explanation=row["explanation"], batch=batch, model=row["provenance"]["model"]))
    for edge in by_target.values():
        # Ordinal traversal weight. Its negative logarithm gives every hop a positive cost.
        edge["weight"] = 1 / (1 + min(j["rank"] for j in edge["judgments"]))
    return sorted(by_target.values(), key=lambda e: (-e["weight"], e["to"]))


def neighborhoods(graph, nodes):
    groups = []
    linked = graph.subgraph([i for i in graph if graph.degree(i)])
    if linked:
        partition = nx.community.louvain_communities(linked, seed=SEED, weight="weight")
        for group in sorted(partition, key=lambda members: (-len(members), min(members))):
            credits = Counter(nodes[i]["creator"] for i in group)
            exemplar = min(credits, key=lambda artist: (-credits[artist], artist))
            idx = len(groups)
            for i in group:
                nodes[i]["group"] = idx
            groups.append(dict(name=exemplar + " neighborhood", color=COLORS[idx % (len(COLORS)-1)]))
    isolates = list(nx.isolates(graph))
    if isolates or not groups:
        for i in isolates:
            nodes[i]["group"] = len(groups)
        groups.append(dict(name="No curated connections", color=COLORS[-1]))
    return groups


def judgments(seed, picks, abstentions, history, ids):
    edges = pack_edges(picks.get(seed, []))
    present = {j["category"] for edge in edges for j in edge["judgments"]}
    reasons = {r["category"]: r["reason"] for _, r in abstentions.get(seed, [])
               if r["category"] not in present}
    return edits.apply(edges, reasons, seed in picks, history.get(seed, []), ids)


def build(cat, manifest, matches, history=None):
    history = history or {}
    picks, abstentions = c.results(cat, manifest)
    graph = nx.DiGraph()
    ids = sorted(cat.rows)
    index = {rid: i for i, rid in enumerate(ids)}
    graph.add_nodes_from(range(len(ids)))
    nodes, keys = [], []
    for i, rid in enumerate(ids):
        track = cat.rows[rid]
        match = matches.get(rid, {})
        edges, reasons = judgments(rid, picks, abstentions, history, index)
        for edge in edges:
            graph.add_edge(i, index[edge["to"]], weight=edge["weight"])
        nodes.append(dict(id=rid, title=track["title"], creator=track["creator"], album=track["album"],
                          search=norm(track["title"]+" "+track["creator"]), year=match.get("year"),
                          tags=match.get("tags", []), popularity=None, edges=edges,
                          curated=rid in picks, abstentions=reasons))
        keys.append(tuple(norm(track[k]) for k in ("creator", "album", "title")) + (rid,))

    # The view/layout uses the strongest ordinal weight across the two directions.
    # Traversal continues to use only the directed edges above.
    view = nx.Graph()
    view.add_nodes_from(graph)
    for a, b, edge in graph.edges(data=True):
        reverse = graph.get_edge_data(b, a, {}).get("weight", 0)
        view.add_edge(a, b, weight=max(edge["weight"], reverse))
    points, method, placement = geometry(view, keys)
    for node, point in zip(nodes, points):
        node["position"] = point.tolist()
    for i, hint in placement.items():
        nodes[i]["placement"] = hint
    groups = neighborhoods(view, nodes)
    components = sorted(map(len, nx.weakly_connected_components(graph)), reverse=True)
    stats = dict(nodes=len(nodes), edges=graph.number_of_edges(), completed=len(picks),
                 weakComponents=len(components), strongComponents=nx.number_strongly_connected_components(graph),
                 largestWeak=next(iter(components), 0), isolates=nx.number_of_isolates(graph),
                 maxIncoming=max((d for _, d in graph.in_degree), default=0),
                 sameCredit=sum(nodes[a]["creator"].casefold()==nodes[b]["creator"].casefold() for a,b in graph.edges),
                 degreeHistogram=dict(Counter(d for _,d in graph.out_degree)), layout=method,
                 geometry=spatial(graph, points), isolatePlacement=dict(Counter(placement.values())))
    return dict(version=1, medium="music", source="apple-private", groups=groups, nodes=nodes,
                provenance=dict(mode="curated", dataset="Local Apple library", version="1",
                                license="Private preview", layout=method, completed=len(picks))), stats


def export(cat, manifest):
    path = ai.private_path(ai.PRIVATE / "enrichment.json")
    # IDs bind the credit, title, album and provider identity. Reuse year/tags only.
    matches = c.read(path)["matches"] if path.exists() else {}
    history = edits.load()
    atlas, stats = build(cat, manifest, matches, history)
    if history:
        atlas["provenance"]["userEditRevisions"] = {s: c.fingerprint(events) for s, events in history.items()}
    c.replace(ai.PRIVATE / "curated.json", atlas)
    c.replace(c.directory() / "graph-stats.json", stats)
    return stats

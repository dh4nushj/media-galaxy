"""Compile the authored film programs and judgments offline. No provider keys required."""
import argparse
import hashlib
import json
from pathlib import Path

import networkx as nx

from music_layout import layout

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data/cinema"
PUBLIC = ROOT / "public/data/movies-curated.json"
MANIFEST = DATA / "manifest.json"
MODEL = "OpenAI GPT-6 (Codex)"
COLORS = {
    "Animation": "#ff9c5b", "Coming of age": "#6fe8c7", "Crime": "#ed677e",
    "Drama": "#91b6ff", "Horror": "#c3599a", "Music drama": "#ffd467",
    "Mystery": "#ac8aff", "Neo-noir": "#748cff", "Period drama": "#deb278",
    "Psychological drama": "#de83d7", "Romance": "#ff92aa", "Science fiction": "#64d6ff",
    "Documentary": "#99d9bf", "Comedy": "#ffe19b", "Musical": "#fdb980",
    "War drama": "#88b1a1", "Social drama": "#7dd3a4", "Thriller": "#e77d64", "Western": "#efaa65",
}
SERIES = {"Twin Peaks": "Television series", "Twin Peaks: The Return": "Event series",
          "The Leftovers": "Television series"}


def read_lines(name):
    return (DATA / name).read_text(encoding="utf8").splitlines()


def encode(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def fingerprint(data):
    return hashlib.sha256(encode(data).encode()).hexdigest()


def programs():
    groups = []
    for line in read_lines("programs.txt"):
        if line.startswith("# "):
            name, genre, theme = map(str.strip, line[2:].split("|"))
            groups.append((name, genre, theme, []))
        elif line.strip():
            title, year, description = line.split("|")
            groups[-1][3].append((title, int(year), description))
    return groups


def build():
    facts = json.loads((DATA / "facts.json").read_text())
    groups = programs()
    genres = list(COLORS)
    nodes = {}
    for _, program_genre, _, movies in groups:
        for title, year, description in movies:
            f = facts[title]
            genre = f.get("editorialGenre", program_genre)
            if not f["directors"] or not f["languages"] or title in nodes:
                raise ValueError(f"Missing identity or credit: {title}")
            film = dict(format=SERIES.get(title, "Film"), credits=f["directors"],
                        languages=f["languages"], countries=f["countries"], description=description)
            original = next((s for s in f["originalTitles"] if s and s != title), None)
            if f.get("poster"):
                film["poster"] = True
            if original:
                film["originalTitle"] = original
            if f["runtime"] and title not in SERIES:
                film["runtime"] = f["runtime"]
            if f["rating"]:
                film["rating"] = " / ".join(f["rating"])
            nodes[title] = dict(id="film-"+f["qid"], title=title, year=year, film=film,
                                creator=", ".join(f["directors"]), group=genres.index(genre),
                                tags=[genre], popularity=None, curated=True, abstentions={},
                                search=title.casefold(), edges=[])
    if len({n["id"] for n in nodes.values()}) != len(nodes) or set(facts) != nodes.keys():
        raise ValueError("Catalog identity mismatch")
    receipts = []
    pairings = [s for s in read_lines("pairings.txt") if s and not s.startswith("#")]
    for program, pairing, scenes, discoveries, double_bill in zip(
            groups, pairings, read_lines("atmosphere.txt"), read_lines("discovery.txt"),
            read_lines("double-bills.txt"), strict=True):
        name, _, theme, movies = program
        program_name, quartets, destinations = pairing.split("|")
        titles = [t for t, _, _ in movies]
        scene = scenes.split("|")
        notes = discoveries.split("|")
        chosen = destinations.split(";")
        left, right = [[int(c)-1 for c in s] for s in quartets.split()]
        if (name != program_name or sorted(left+right) != list(range(8)) or
                not all(len(v) == 8 for v in (titles, scene, notes, chosen)) or len(left) != len(right)):
            raise ValueError(f"Malformed batch: {name}")
        bill_name, *bills = double_bill.split("|")
        bridges = {}
        for bill in bills:
            pair, rationale = bill.split(" ", 1)
            a, b = (int(c)-1 for c in pair)
            if a == b or a in bridges or b in bridges:
                raise ValueError(f"Repeated double bill in {name}")
            bridges[a] = (b, rationale)
            bridges[b] = (a, rationale)
        if bill_name != name or sorted(bridges) != list(range(8)):
            raise ValueError(f"Incomplete double bills in {name}")
        digest = fingerprint([MODEL, name, theme, titles, pairing, scene, notes, bills])
        def compare(i, j):
            return f"{scene[i]} In {titles[j]}, {scene[j][0].lower()}{scene[j][1:]}"
        for i, title in enumerate(titles):
            family = left if i in left else right
            pos = family.index(i)
            second, rationale = bridges[i]
            if titles[second] == chosen[i]:
                raise ValueError(f"Duplicate discovery for {title}")
            selections = [("atmosphere", rank, titles[j], compare(i, j))
                          for rank, j in enumerate(family[pos+1:] + family[:pos], 1)]
            selections.extend([("discovery", 1, chosen[i], notes[i]),
                               ("discovery", 2, titles[second], rationale)])
            targets = {}
            for category, rank, target, explanation in selections:
                if target == title or target not in nodes or not 15 <= len(explanation) <= 500:
                    raise ValueError((title, target, explanation))
                edge = targets.setdefault(target, dict(to=nodes[target]["id"], kind="curated", judgments=[]))
                edge["judgments"].append(dict(category=category, rank=rank, explanation=explanation,
                                              model=MODEL, batch=digest))
                edge["weight"] = max(edge.get("weight", 0), 1/(1+rank))
            nodes[title]["edges"] = sorted(targets.values(), key=lambda e: (-e["weight"], e["to"]))
        receipts.append(dict(program=name, batch=digest, sources=[nodes[t]["id"] for t in titles],
                             atmosphere=24, discovery=16))
    ordered = sorted(nodes.values(), key=lambda n: n["id"])
    index = {n["id"]: i for i, n in enumerate(ordered)}
    graph = nx.Graph()
    graph.add_nodes_from(range(len(ordered)))
    for i, n in enumerate(ordered):
        for edge in n["edges"]:
            j = index[edge["to"]]
            old = graph.get_edge_data(i, j, default={}).get("weight", 0)
            graph.add_edge(i, j, weight=old+edge["weight"])
    for n, pos in zip(ordered, layout(graph, "hierarchical").tolist(), strict=True):
        n["position"] = pos
    return dict(version=1, medium="movies", source="curated-cinema",
                provenance=dict(dataset="Media Galaxy Cinema", license="Wikidata CC0; original curation",
                                version="1", mode="curated", completed=len(ordered),
                                layout="Seeded 3D recommendation communities with radius-aware separation"),
                groups=[dict(name=g, color=COLORS[g]) for g in genres], nodes=ordered), receipts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    graph, receipts = build()
    for dest, data in [(PUBLIC, graph), (MANIFEST, receipts)]:
        content = encode(data) + "\n" if dest == PUBLIC else json.dumps(data, indent=2) + "\n"
        if args.check:
            if dest.read_text() != content:
                raise SystemExit(f"Stale output: {dest}")
        else:
            temp = dest.with_suffix(".tmp")
            temp.write_text(content)
            temp.replace(dest)
    print(f"{len(graph['nodes'])} works, {len(receipts)} accepted batches")


if __name__ == "__main__":
    main()

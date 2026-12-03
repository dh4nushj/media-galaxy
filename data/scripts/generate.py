"""Build the original, small renderer fixtures using no external data."""
import argparse
import json
import math
from pathlib import Path

PUBLIC = Path(__file__).resolve().parents[2] / "public" / "data"
COLORS = ["#ffa751", "#8ea9ff", "#b076ff", "#4de1c3", "#ff81bc"]
GROUPS = {"music": ["Electronic", "Ambient", "Experimental", "Jazz", "Indie"],
          "movies": ["Sci-fi", "Drama", "Mystery", "Adventure", "Animation"]}
ANCHORS = {
    "music": ["Solar Drift", "Afterglow", "Violet Hours", "Soft Machines", "Night Signal", "Orbital Bloom"],
    "movies": ["Distant Horizon", "Second Light", "Glass Harbor", "The Long Return", "Silent Orbit", "Paper Moons"],
}
CREATORS = {
    "music": ["Helios Archive", "Lumen Field", "Echo Meridian", "Parallel Forms", "Astra Vale", "The Far North"],
    "movies": ["Iris Sola", "Elian Marsh", "Mira Vale", "Arden Faris", "Luca Echo", "Ren Orlo"],
}
PREFIX = "Velvet Glass Copper Quiet Pale Hidden Amber Silver Distant Polar Lunar Hollow Faded Golden Cobalt Prism".split()
SUFFIX = "Tides Fields Hours Waves Signals Horizons Garden Mirror".split()


def sample(i, base):
    value, factor = 0.0, 1.0
    while i:
        i, digit = divmod(i, base)
        factor /= base
        value += digit * factor
    return value


def feature(i):
    """Canonical similarity space. Layout transforms never feed back into edges."""
    family = max(0, i - 1) % 5
    j = max(0, i - 1) // 5
    radius = 0 if i == 0 else (0.21 + family * 0.027 if j == 0 else 0.36 + 0.60 * sample(j, 2))
    angle = family * math.tau / 5 + 0.43 + radius * 0.75 + (sample(j, 3) - 0.5) * 1.04
    return (radius * math.cos(angle), radius * math.sin(angle),
            radius * (sample(j + family, 5) - 0.5) * 0.76)


def embed(point, family):
    """Tilt each radial community about its tangent, keeping its local distances."""
    azimuth = family * math.tau / 5 + 0.85
    ca, sa = math.cos(azimuth), math.sin(azimuth)
    x, y, z = point
    radial, tangent = x * ca + y * sa, y * ca - x * sa
    tilt = math.radians(48) * math.sin(2 * azimuth)
    ct, st = math.cos(tilt), math.sin(tilt)
    projected = radial * ct - z * st
    rotated = (projected * ca - tangent * sa, projected * sa + tangent * ca,
               radial * st + z * ct)
    return [round(84 * v, 4) for v in rotated]


def build(medium):
    nodes, features = [], []
    for i in range(126):
        family = max(0, i - 1) % 5
        features.append(feature(i))
        title = ANCHORS[medium][i] if i < 6 else PREFIX[(i-6) % 16] + " " + SUFFIX[(i-6) // 16]
        creator = CREATORS[medium][i % 6]
        genre = GROUPS[medium][family]
        nodes.append({"id": f"{medium}-{i+1:03}", "title": title, "creator": creator,
                      "popularity": round(1.0 if i == 0 else (0.62 - i * 0.055 if i < 6 else sample(i, 7)**10 * 0.8), 5),
                      "year": 2018 + (i * 3) % 7, "group": family,
                      "position": embed(features[-1], family),
                      "search": f"{title} {creator} {genre}".lower()})
    for i, node in enumerate(nodes):
        distances = sorted((math.dist(features[i], f), n) for n, f in enumerate(features) if n != i)
        node["edges"] = [{"to": nodes[n]["id"], "weight": round(math.exp(-distance * 0.65), 4)}
                         for distance, n in distances[:5]]
    return {"version": 1, "medium": medium, "source": "synthetic", "groups":
            [{"name": name, "color": color} for name, color in zip(GROUPS[medium], COLORS)], "nodes": nodes}


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--check", action="store_true")
    check = args.parse_args().check
    for medium in GROUPS:
        path = PUBLIC / f"{medium}.json"
        data = (json.dumps(build(medium), separators=(",", ":")) + "\n").encode()
        if check:
            if not path.exists() or path.read_bytes() != data:
                raise SystemExit(f"{path.name} differs from the generator")
        else:
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes(data)
        print(f"{medium}: 126 nodes, 630 directed edges")


if __name__ == "__main__":
    main()

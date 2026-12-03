"""Compare the tracked synthetic layouts with afc2d14, using only the standard library."""
import json
import math
import subprocess

from generate import PUBLIC, feature


def variance_fractions(points):
    """Eigenvalues of the centered symmetric 3x3 covariance, largest first."""
    mean = [sum(column) / len(points) for column in zip(*points)]
    centered = [[v - m for v, m in zip(p, mean)] for p in points]
    c = [[sum(p[i]*p[j] for p in centered)/len(points) for j in range(3)] for i in range(3)]
    trace = sum(c[i][i] for i in range(3))
    shift = trace/3
    scale = math.sqrt(sum((c[i][j] - (shift if i == j else 0))**2
                          for i in range(3) for j in range(3))/6)
    if scale < 1e-12:
        return [1/3]*3 if trace else [0.0]*3
    a, b, d = [(c[i][i]-shift)/scale for i in range(3)]
    x, y, z = c[0][1]/scale, c[0][2]/scale, c[1][2]/scale
    det = a*b*d + 2*x*y*z - a*z*z - b*y*y - d*x*x
    phi = math.acos(max(-1, min(1, det/2)))/3
    return sorted(((shift + 2*scale*math.cos(phi + j*math.tau/3))/trace
                   for j in range(3)), reverse=True)


def nearest(points, k=10):
    return [set(sorted((j for j in range(len(points)) if j != i),
                       key=lambda j: (math.dist(p, points[j]), j))[:k])
            for i, p in enumerate(points)]


def projected_axis_ratio(points, yaw, elevation, distance=150):
    """Minor/major RMS extent in the original desktop camera's image plane."""
    yaw, elevation = map(math.radians, (yaw, elevation))
    cy, sy = math.cos(yaw), math.sin(yaw)
    ce, se = math.cos(elevation), math.sin(elevation)
    projected = []
    for x, y, z in points:
        horizontal_depth = x*sy + z*cy
        depth = distance - (horizontal_depth*ce + y*se)
        projected.append(((x*cy - z*sy)/depth, (y*ce - horizontal_depth*se)/depth))
    mx, my = (sum(c)/len(points) for c in zip(*projected))
    xx = sum((x-mx)**2 for x, y in projected)
    yy = sum((y-my)**2 for x, y in projected)
    xy = sum((x-mx)*(y-my) for x, y in projected)
    gap = math.hypot(xx-yy, 2*xy)
    return math.sqrt((xx+yy-gap)/(xx+yy+gap))


def statistics(nodes):
    points = [n["position"] for n in nodes]
    truth = nearest([feature(i) for i in range(len(nodes))])
    recall = sum(len(a & b) for a, b in zip(truth, nearest(points))) / (10*len(nodes))
    return {"ranges": [[min(values), max(values)] for values in zip(*points)],
            "pca": variance_fractions(points), "recall@10": recall,
            "baseline home projected ratio": projected_axis_ratio(points, 0, 0),
            "baseline orbit projected ratio": projected_axis_ratio(points, -87.2, 11.6)}


if __name__ == "__main__":
    for medium in ("music", "movies"):
        path = f"public/data/{medium}.json"
        before = json.loads(subprocess.check_output(["git", "show", "afc2d14:"+path],
                                                    cwd=PUBLIC.parents[1]))
        after = json.loads((PUBLIC/f"{medium}.json").read_bytes())
        print(medium, "before", statistics(before["nodes"]))
        print(medium, "after ", statistics(after["nodes"]))
        for graph in (before, after):
            for node in graph["nodes"]:
                del node["position"]
        if before != after:
            raise SystemExit(f"{medium}: non-layout fields differ")
        print("All non-position fields match the baseline.")

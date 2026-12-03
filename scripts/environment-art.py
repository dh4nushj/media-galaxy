"""Bake the six original sky sprites. Run with the repository's layout venv."""
from pathlib import Path
import struct
import zlib

import numpy as np
from scipy.ndimage import map_coordinates

SIZE = 384
rng = np.random.default_rng(49107)
y, x = np.mgrid[-1:1:complex(SIZE), -1:1:complex(SIZE)]


def noise(x, y, frequency):
    grid = rng.normal(size=(64, 64))
    return map_coordinates(grid, [32 + y * frequency, 32 + x * frequency],
                           order=3, mode="wrap")


def gas(x, y):
    return sum(noise(x, y, f) / f**0.62 for f in (2, 4, 8, 16, 32))


def nebula(i):
    u = x + 0.12 * noise(x, y, 2)
    v = y + 0.14 * noise(x, y, 3)
    cloud = gas(u, v)
    # Wisps lie along warped sheets, with gaps between emission and dust.
    sheet = v + 0.17 * np.sin(4 * u + i) + 0.1 * cloud
    envelope = np.exp(-2.8 * u**2 - 6 * sheet**2)
    wisps = np.exp(-4 * np.abs(cloud + sheet))
    intensity = np.clip(0.36 + 0.38 * cloud + 0.34 * wisps, 0, 1.4) * envelope
    colors = [(38, 54, 84), (65, 42, 82), (88, 56, 35)]
    return intensity[..., None] * colors[i]


def spiral(i):
    r = np.hypot(x, y)
    theta = np.arctan2(y, x)
    grain = gas(x, y)
    phase = (2 + (i == 1)) * theta - (6.1 + i * 0.7) * np.log1p(r * 5) + 0.35 * grain
    arms = np.exp(-3.1 * (1 - np.cos(phase)))
    disk = np.exp(-3.6 * r) * (0.36 + arms * np.clip(1.55 + 1.15 * grain, 0.1, 4))
    dust = 1 - 0.64 * np.exp(-9 * (1 - np.cos(phase - 0.48))) * (1 - np.exp(-9 * r))
    bulge = 0.85 * np.exp(-11 * r) + 0.72 * np.exp(-35 * r)
    colors = [(108, 134, 172), (155, 125, 119), (123, 124, 166)]
    return disk[..., None] * dust[..., None] * colors[i] + bulge[..., None] * (190, 169, 138)


def chunk(name, data):
    return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))


edge = np.clip((1 - np.hypot(x, y)) / 0.28, 0, 1)
atlas = np.concatenate([np.concatenate([fn(i) * edge[..., None] for i in range(3)], axis=1)
                        for fn in (nebula, spiral)], axis=0)
pixels = np.uint8(np.clip(atlas, 0, 255))
h, w, _ = pixels.shape
png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
png += chunk(b"IDAT", zlib.compress(b"".join(b"\0" + row.tobytes() for row in pixels), 9))
(Path(__file__).resolve().parents[1] / "src/render/environment.png").write_bytes(png + chunk(b"IEND", b""))

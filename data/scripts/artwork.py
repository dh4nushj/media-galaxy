"""Render original astronomy textures, independently of the graph pipeline."""
import math
import random
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "public" / "art"
rng = random.Random(191)
grid = [[rng.random() for _ in range(128)] for _ in range(128)]


def noise(x, y):
    i, j = math.floor(x), math.floor(y)
    a, b = x-i, y-j
    a, b = a*a*(3-2*a), b*b*(3-2*b)
    u, v = grid[j % 128], grid[(j+1) % 128]
    return (1-b)*(u[i % 128]*(1-a)+u[(i+1) % 128]*a) + b*(v[i % 128]*(1-a)+v[(i+1) % 128]*a)


def dust(x, y):
    return sum(noise(x*k, y*k)*w for k, w in [(1,.52),(2,.25),(4,.13),(8,.07),(16,.03)])


def write(name, width, height, pixel):
    rows = bytearray()
    for y in range(height):
        rows.append(0)
        for x in range(width):
            rows.extend(max(0, min(255, round(c))) for c in pixel(x, y))
    def chunk(tag, values):
        return struct.pack(">I", len(values)) + tag + values + struct.pack(">I", zlib.crc32(tag + values))
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / name).write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">2I5B", width, height, 8, 2, 0, 0, 0)) +
                             chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


def space(x, y):
    u, v = (x-490)/490, (y-270)/270
    n = dust(u*3+4, v*4+9)
    band = math.exp(-((v+.38*u+.18*math.sin(3*u)+.6*(n-.5))/.40)**2 - .8*u*u)
    haze = max(0, (n-.22)*band)
    star = rng.random()
    light = 115*rng.random()**2+15 if star < .004 else 0
    warm = math.exp(-7*(u+.2)**2-6*(v-.05)**2)
    rift = 0.55 + 0.45 * dust(u*9+21, v*14+18)
    return (6+light+73*haze*rift+40*warm*haze, 9+light+58*haze*rift+8*warm*haze,
            16+light+108*haze*rift)


def planet(x, y):
    # A lit gas giant and thin inclined rings on a grainy photographic plate.
    dx, dy = x-288, y-113
    r = 84
    d = math.hypot(dx, dy)/r
    u, v = dx*.943-dy*.333, dx*.333+dy*.943
    rho = math.hypot(u/177, v/32)
    n = dust(x/66, y/66)
    star = rng.random()
    shine = 116*rng.random() if star < .008 else 0
    glow = math.exp(-2.6*max(d-1, 0))
    rgb = (12+shine+24*n+25*glow, 11+shine+10*n+9*glow, 14+shine+15*n)
    if d < 1:
        z = math.sqrt(1-d*d)
        sun = min(1, max(0, -.72*dx/r-.63*dy/r+.28*z))
        band = 1 + .055*math.sin(dy*.28+dx*.035+4*n) + .1*(n-.5)
        rgb = (31+218*sun**.60*band, 21+135*sun**.85*band, 21+65*sun**1.4*band)
        limb = math.exp(-abs(1-d)*65) * sun
        rgb = tuple(c + limb*55 for c in rgb)
    if .69 < rho < 1.18 and (d >= 1 or v > 0):
        rings = (.45 + .3*math.cos(rho*155) + .2*math.sin(rho*387)) * (1 if rho < 1.02 else .48)
        if .93 < rho < .96:
            rings *= .12
        opacity = min(.9, max(0, rings)*(1.3 if u < 80 else .8))
        rgb = tuple(c*(1-opacity)+t*opacity for c,t in zip(rgb,(238,173,109)))
    grain = rng.uniform(-3,3)
    return tuple(c+grain for c in rgb)


if __name__ == "__main__":
    write("starfield.png", 980, 540, space)
    write("ringworld.png", 540, 218, planet)

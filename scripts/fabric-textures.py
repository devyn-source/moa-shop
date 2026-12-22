#!/usr/bin/env python3
"""Seamless fabric relief for the 3D stage: normal.xy + height + fibre tone, packed RGBA.
Each tile covers a known number of inches (see lib/studio3d.ts FABRICS). Run: python3 scripts/fabric-textures.py"""
from pathlib import Path
import numpy as np
from PIL import Image
OUT = Path(__file__).resolve().parent.parent / "public/studio3d"; OUT.mkdir(parents=True, exist_ok=True)
N = 256; y, x = np.mgrid[0:N, 0:N] / N; rng = np.random.default_rng(4); TAU = 2 * np.pi
def noise(fx, fy, sharp=1.0):  # tileable band noise, fx/fy = cycles per tile
    f = np.fft.fftfreq(N) * N; FY, FX = np.meshgrid(f, f, indexing="ij")
    g = np.exp(-((np.hypot(FX / fx, FY / fy) - 1) ** 2) * 2.5 * sharp); a = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * g)); return a / a.std()
def knit(w, c):  # face of a jersey: interlocking V stitches, w wales x c courses
    X = x * w + .018 * noise(6, 6) ; Yy = y * c + .03 * noise(5, 5); px = X % 1; leg = np.abs(px - .5) * 2; s = (Yy + leg * .62) % 1
    return (np.sin(np.pi * np.clip(leg * 1.05, 0, 1)) ** .7) * (.45 + .55 * np.sin(np.pi * s) ** .8)
def weave(a, b, k=1, twill=False):
    X = x * a + .06 * noise(5, 14); Yy = y * b + .06 * noise(14, 5); i, j = np.floor(X).astype(int), np.floor(Yy).astype(int)
    warp = np.sin(np.pi * (X % 1)) ** .6; weft = np.sin(np.pi * (Yy % 1)) ** .6
    up = ((i + j) % 3 != 0) if twill else ((i + j) % 2 == 0)
    return np.where(up, warp * (.6 + .4 * np.sin(np.pi * (Yy % 1))), weft * (.45 if twill else .6) + .0 * warp)
def save(name, h, tone, strength):
    h = (h - h.min()) / np.ptp(h); gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.sqrt(gx ** 2 + gy ** 2 + 1); t = np.clip(.5 + tone * .12, 0, 1)
    Image.fromarray((np.dstack([-gx / n * .5 + .5, gy / n * .5 + .5, h, t]) * 255).round().astype(np.uint8), "RGBA").save(OUT / f"{name}.webp", lossless=True, exact=True)
    print(name, (OUT / f"{name}.webp").stat().st_size // 1024, "KB")
fuzz = noise(90, 90) * .5 + noise(40, 60) * .5
save("jersey", knit(12, 15) + .10 * fuzz, noise(20, 9) * .5 + fuzz * .5, 3.0)
save("fleece", knit(10, 13) + .22 * fuzz, noise(14, 8) * .5 + fuzz * .7, 3.0)
save("canvas", weave(14, 12) + .12 * noise(30, 90), noise(6, 60) * .6 + noise(60, 6) * .6, 3.0)
save("twill", weave(18, 18, twill=True) + .08 * fuzz, noise(8, 50) * .5 + fuzz * .4, 2.6)
save("nylon", .8 * (np.abs(noise(9, 12)) ** .7) + .35 * noise(26, 30) + .25 * weave(32, 32), noise(30, 30) * .3, 2.4)
save("wool", knit(6, 8) + .30 * fuzz, noise(12, 12) * .4 + fuzz * .9, 3.2)

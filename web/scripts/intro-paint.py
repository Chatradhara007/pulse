"""Bakes the launch intro's watercolour texture into web/public/ (run once; output is committed).

The intro animates this image with transform/opacity only, so the browser never
recomputes a filter per frame. Colours: lime #d8f34a and shadow lime #a8ba3a only.

    python web/scripts/intro-paint.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

N = 1024
OUT = Path(__file__).resolve().parent.parent / "public"
LIME = np.array([216, 243, 74], float)
SHADOW = np.array([168, 186, 58], float)
rng = np.random.default_rng(7)


def fbm(octaves, base, falloff=0.5):
    """Smooth fractal noise in [-1, 1]: upsampled random grids, summed."""
    total, amp, norm = np.zeros((N, N)), 1.0, 0.0
    for o in range(octaves):
        cells = base * 2**o
        grid = Image.fromarray(rng.random((cells, cells)).astype(np.float32), mode="F")
        total += amp * (np.asarray(grid.resize((N, N), Image.BICUBIC)) * 2 - 1)
        norm += amp
        amp *= falloff
    return total / norm


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


y, x = np.mgrid[0:N, 0:N]
r = np.hypot(x - N / 2, y - N / 2) / (N * 0.46)  # 1.0 = nominal wet edge

def wet(d_warp, rim_band):
    """Distance with an uneven, blooming edge, plus the darker pooled-pigment rim."""
    d = r * (1 + d_warp * fbm(5, 3)) + 0.02 * fbm(3, 24)
    edge = 1 - smooth(0.955, 1.0, d)  # crisp but soft-edged wet boundary
    rim = smooth(1 - rim_band, 0.985, d) * edge
    return d, edge, rim

# Wash: luminous lime core deepening to shadow lime, pigment pooled at the rim,
# faint granulation so it reads as paint, not a CSS gradient.
d, edge, rim = wet(0.075, 0.09)
grain = fbm(4, 48) * 0.06
mix = np.clip(smooth(0.30, 0.95, d) * 0.85 + rim * 0.6 + grain, 0, 1)
rgb = LIME * (1 - mix[..., None]) + SHADOW * mix[..., None]
wash = np.dstack([rgb, edge * 255]).astype(np.uint8)
Image.fromarray(wash, "RGBA").save(OUT / "intro-paint.webp", quality=82, method=6)

print("intro-paint.webp", (OUT / "intro-paint.webp").stat().st_size // 1024, "KB")

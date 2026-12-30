"""One clip per point, and which of them are worth watching first.

A clip says what is known: the score, who served and which team won the point. It never
says who hit the winner; that needs the ball and shot models.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

import numpy as np

from .settings import config
from .sync import Point


def _rank01(v: np.ndarray) -> np.ndarray:
    """0 (lowest) .. 1 (highest) by rank, so one freak rally doesn't flatten all the others.
    Ties share the lower rank: an ordinary rally must not score like a long one."""
    if len(v) < 2:
        return np.ones(len(v))
    return np.searchsorted(np.sort(v), v, side="left") / (len(v) - 1)


def highlights(points: list[Point], movement_m: list[float]) -> list[int | None]:
    """Rank (1 = best) for the top points, None for the rest. movement_m: metres run by all four."""
    cfg = config()["highlights"]
    w, pressure = cfg["weights"], cfg["pressure"]
    length = _rank01(np.array([p.end_s - p.start_s for p in points]))
    # an estimated start says nothing about how long the rally was
    length = np.where([p.start_estimated for p in points], 0, length)
    move = _rank01(np.nan_to_num(np.array(movement_m, dtype=float)))
    press = np.array([max(pressure["match_won"] if p.won_match else 0, pressure["set_won"] if p.won_set else 0,
                          pressure[p.leverage]) for p in points])
    s = w["length"] * length + w["movement"] * move + w["pressure"] * press
    order = np.argsort(-s, kind="stable")[: cfg["count"]]
    rank: list[int | None] = [None] * len(points)
    for i, j in enumerate(order):
        rank[int(j)] = i + 1
    return rank


def cut(video: str | Path, start_s: float, end_s: float, out: str | Path, duration_s: float) -> tuple[float, float]:
    """Cut one clip (re-encoded, so it starts on the exact frame). Returns its (start, end) on the video."""
    c = config()["clips"]
    a, b = max(0.0, start_s - c["pad_before_s"]), min(duration_s, end_s + c["pad_after_s"])
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    audio = ["-c:a", "aac", "-b:a", "96k"] if c["keep_audio"] else ["-an"]
    r = subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-ss", f"{a:.3f}", "-i", str(video), "-t", f"{b - a:.3f}",
         "-vf", f"scale=-2:{c['height_px']}", "-c:v", "libx264", "-preset", "veryfast", "-crf", str(c["crf"]),
         "-pix_fmt", "yuv420p", *audio, "-map_metadata", "-1", "-movflags", "+faststart", str(out)],
        capture_output=True, text=True)
    if r.returncode or not out.exists() or out.stat().st_size == 0:
        raise RuntimeError(f"ffmpeg could not cut {a:.1f}-{b:.1f}s: {r.stderr.strip()[-300:]}")
    return round(a, 2), round(b, 2)

"""Pictures from an analysis: heatmaps, and a check video with a court minimap.

    python -m pulse_vision.report video.mp4 --analysis work/analysis --calibration court1.json --out work/check.mp4
"""
from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path

import cv2
import numpy as np

from .court import COURT_L, COURT_W, NET_Y, Calibration

COLOURS = {"A-left": (74, 243, 216), "A-right": (130, 200, 60), "B-left": (87, 107, 255), "B-right": (255, 180, 108)}  # BGR


def heatmaps_png(analysis: dict, path: Path) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    keys = ["A-left", "A-right", "B-left", "B-right"]
    fig, axes = plt.subplots(1, 4, figsize=(14, 4.6), facecolor="#0d0f11")
    for ax, k in zip(axes, keys):
        p = analysis["players"][k]
        g = np.asarray(p["heatmap"])
        ax.set_facecolor("#15181c")
        # row 0 = at the net: draw the net at the top, the back wall at the bottom
        ax.imshow(g, cmap="magma", origin="upper", extent=[0, COURT_W, NET_Y, 0], vmin=0, vmax=max(g.max(), 1e-6))
        ax.axhline(6.95, color="#ffffff55", lw=1)          # service line
        ax.axvline(5, ymin=1 - 6.95 / NET_Y, ymax=1, color="#ffffff55", lw=1)
        ax.axhline(0, color="#d8f34a", lw=3)               # net
        ax.set_xticks([]); ax.set_yticks([])
        title = p["name"] or k
        ax.set_title(f"{title}\n{p['distance_m']} m · net {p['zones']['net']:.0%}", color="#f2f4f5", fontsize=10)
    fig.suptitle("Where each player spent their time (net at the top)", color="#a9b1b9", fontsize=11)
    fig.tight_layout()
    fig.savefig(path, dpi=130, facecolor=fig.get_facecolor())
    plt.close(fig)


def minimap(points: list[tuple[str, float, float]], size: int = 220) -> np.ndarray:
    """Court seen from above (near end at the bottom) with the players on it."""
    w, h = size, size * 2
    m = np.full((h + 20, w + 20, 3), (28, 32, 37), np.uint8)
    def P(x, y): return int(10 + x / COURT_W * w), int(10 + (1 - y / COURT_L) * h)
    cv2.rectangle(m, P(0, COURT_L), P(COURT_W, 0), (200, 200, 200), 1)
    cv2.line(m, P(0, NET_Y), P(COURT_W, NET_Y), (74, 243, 216), 2)
    for yy in (3.05, 16.95):
        cv2.line(m, P(0, yy), P(COURT_W, yy), (120, 120, 120), 1)
    cv2.line(m, P(5, 3.05), P(5, 16.95), (120, 120, 120), 1)
    for key, x, y in points:
        cv2.circle(m, P(x, y), 7, COLOURS.get(key, (255, 255, 255)), -1)
        cv2.putText(m, key, (P(x, y)[0] + 9, P(x, y)[1] + 4), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (240, 240, 240), 1)
    return m


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("video")
    ap.add_argument("--analysis", required=True, help="folder with analysis.json and positions.csv")
    ap.add_argument("--calibration", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--seconds", type=float, default=120, help="how much of the video to render")
    a = ap.parse_args(argv)

    folder = Path(a.analysis)
    analysis = json.loads((folder / "analysis.json").read_text())
    by_t: dict[float, list] = defaultdict(list)
    with open(folder / "positions.csv") as f:
        for r in csv.DictReader(f):
            by_t[float(r["t"])].append((r["player"], float(r["x_m"]), float(r["y_m"])))
    times = np.array(sorted(by_t))
    ends = analysis["ends"]

    cap = cv2.VideoCapture(a.video)
    fps = cap.get(cv2.CAP_PROP_FPS) or 25
    w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    cal = Calibration.load(a.calibration)
    if (w, h) != tuple(cal.image_size):
        cal = cal.scaled(w, h)
    start = analysis["video"]["from_s"]
    cap.set(cv2.CAP_PROP_POS_MSEC, start * 1000)
    vw = cv2.VideoWriter(a.out, cv2.VideoWriter_fourcc(*"mp4v"), fps, (w, h))
    for i in range(int(a.seconds * fps)):
        ok, frame = cap.read()
        if not ok:
            break
        t = start + i / fps
        frame = cal.draw(frame, color=(180, 0, 180))
        if len(times):
            near = times[np.argmin(np.abs(times - t))]
            pts = by_t[near] if abs(near - t) < 0.5 else []
            # positions are stored as if every player were at the near end: put them back where they are now
            near_team = next((e["near_team"] for e in ends if e["from_s"] <= t <= e["to_s"]), "A")
            real = [(k, x, y) if k.startswith(near_team) else (k, COURT_W - x, COURT_L - y) for k, x, y in pts]
            mm = minimap(real)
            mh, mw = mm.shape[:2]
            frame[h - mh - 10:h - 10, w - mw - 10:w - 10] = mm
        vw.write(frame)
    vw.release()
    cap.release()
    print(f"Wrote {a.out}")


if __name__ == "__main__":
    main()

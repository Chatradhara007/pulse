"""End-to-end check on a simulated match (no video or GPU needed).

Four players move on a court seen through the Deccan camera calibration:
rallies (running) and breaks (walking), a change of ends at 150 s, spectators
standing just outside the side glass, missed detections and pixel noise.
The analysis must find the players, ignore the spectators, notice the change
of ends from the shirt colours, and measure distance and rallies closely.

    python -m pytest vision/tests -q      (or: python vision/tests/test_pipeline.py)
"""
from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from pulse_vision import analyze, stats  # noqa: E402
from pulse_vision.court import Calibration  # noqa: E402
from pulse_vision.players import Box, Tracker, on_court  # noqa: E402

CAL = ROOT / "examples" / "deccan_court_demo.json"
FPS = 10.0
SWITCH = 150.0
TEAM_LAB = {"A": (230.0, 120.0, 130.0), "B": (40.0, 128.0, 128.0)}   # white shirts vs black shirts


def simulate(seconds: float = 300.0, seed: int = 7, play=None):
    """play: [(start, end)] of the rallies; default is 12 s of play and 14 s of rest."""
    rng = np.random.default_rng(seed)
    cal = Calibration.load(CAL)
    w, h = cal.image_size
    t = np.arange(0, seconds, 1 / FPS)
    # rallies: 12 s of play, 14 s break
    in_rally = (t % 26) < 12 if play is None else np.any([(t >= a) & (t < b) for a, b in play], axis=0)
    homes = {"A-left": (2.8, 7.5), "A-right": (7.2, 7.5), "B-left": (2.8, 7.0), "B-right": (7.2, 7.0)}  # near-end coords
    truth = {}
    for k, (hx, hy) in homes.items():
        x, y = np.full(len(t), hx), np.full(len(t), hy)
        vx = vy = 0.0
        for i in range(1, len(t)):
            amp = 3.2 if in_rally[i] else 0.35
            vx = 0.85 * vx + rng.normal(0, amp) * (1 / FPS) * 3
            vy = 0.85 * vy + rng.normal(0, amp) * (1 / FPS) * 3
            x[i] = np.clip(x[i - 1] + vx / FPS * 3 + 0.02 * (hx - x[i - 1]), 0.4, 4.9 if "left" in k else 9.6)
            if "right" in k:
                x[i] = max(x[i], 5.1)
            y[i] = np.clip(y[i - 1] + vy / FPS * 3 + 0.02 * (hy - y[i - 1]), 0.5, 9.4)
        truth[k] = (x, y)

    def horizon_scale(foot_y_px):   # rough person height in pixels at that spot
        return max(30.0, (foot_y_px - 277) * 2.2)

    lines = [json.dumps({"meta": {"video": "simulated", "video_fps": 30, "step": 3}})]
    for i, ti in enumerate(t):
        near_team = "A" if ti < SWITCH else "B"
        boxes = []
        for k, (x, y) in truth.items():
            team, side = k.split("-")
            cx, cy = x[i], y[i]
            if team != near_team:                       # this team is at the far end: mirror
                cx, cy = 10 - cx, 20 - cy
            if rng.random() < 0.08:                     # missed detection
                continue
            fx, fy = cal.to_pixels([(cx, cy)])[0] + rng.normal(0, 2.5, 2)
            hp = horizon_scale(fy)
            bw = hp * 0.38
            y2 = min(fy, h - 1)
            boxes.append([fx - bw / 2, y2 - hp, fx + bw / 2, y2, float(rng.uniform(0.5, 0.95)), *TEAM_LAB[team]])
        for sx, sy in ((-0.7, 9.0), (10.7, 10.5), (-0.6, 12.0)):    # spectators by the side glass
            fx, fy = cal.to_pixels([(sx, sy)])[0]
            hp = horizon_scale(fy)
            boxes.append([fx - hp * 0.19, fy - hp, fx + hp * 0.19, fy, 0.9, 120.0, 140.0, 150.0])
        lines.append(json.dumps({"frame": i * 3, "t": round(float(ti), 2), "w": w, "h": h,
                                 "boxes": [[round(v, 1) for v in b] for b in boxes]}))
    true_rallies = []
    edges = np.flatnonzero(np.diff(in_rally.astype(int)))
    starts = [0] + [e + 1 for e in edges if in_rally[e + 1]]
    for s in starts:
        e = s
        while e + 1 < len(t) and in_rally[e + 1]:
            e += 1
        true_rallies.append((t[s], t[e]))
    return t, truth, "\n".join(lines) + "\n", true_rallies


def test_database_calibration_can_be_rescaled():
    cal = Calibration.load(CAL)
    w, h = cal.image_size
    back = Calibration.from_contract(cal.to_contract("c", "test0000", "t"), w, h).scaled(w * 2, h * 2)
    px = np.array([[600.0, 400.0], [900.0, 600.0]])
    assert np.allclose(back.to_court(px * 2), cal.to_court(px), atol=1e-6)


def test_end_to_end():
    t, truth, det, true_rallies = simulate()
    with tempfile.TemporaryDirectory() as d:
        p = Path(d)
        (p / "det.jsonl").write_text(det)
        (p / "players.json").write_text(json.dumps({
            "A": {"name": "Mudhol Hounds", "left": "Atif Hyder", "right": "Raunaq Muradia"},
            "B": {"name": "Rally Tigers", "left": "Rishabh Kishore", "right": "Rahat Achanta"}}))
        analyze.main([str(p / "det.jsonl"), "--calibration", str(CAL), "--out", str(p / "out"),
                      "--match-id", "test-match", "--players", str(p / "players.json")])
        a = json.loads((p / "out" / "analysis.json").read_text())
        assert (p / "out" / "positions.csv").exists()

    # the change of ends is found from shirt colours, near the right time
    assert len(a["ends"]) == 2, a["ends"]
    assert a["ends"][0]["near_team"] == "A" and a["ends"][1]["near_team"] == "B"
    assert abs(a["ends"][1]["from_s"] - SWITCH) <= 20, a["ends"]
    assert a["quality"]["ends_confidence"] > 0.5

    # each player is found on the right side, with the right name, and distance within 20%
    for key, (x, y) in truth.items():
        got = a["players"][key]
        assert got["name"] is not None
        sx, sy = stats.clean(t, x.copy(), y.copy())
        true_d = stats.distance(t, sx, sy)
        assert abs(got["distance_m"] - true_d) / true_d < 0.2, (key, got["distance_m"], true_d)

    # rallies: count close to the truth
    assert abs(a["rally_summary"]["count"] - len(true_rallies)) <= 2, (a["rally_summary"], len(true_rallies))
    assert a["quality"]["all_four_seen_share"] > 0.6


def test_spectators_ignored():
    cal = Calibration.load(CAL)
    boxes = [Box(398, 178, 535, 578, .8), Box(1115, 165, 1330, 600, .8), Box(620, 205, 682, 357, .8), Box(750, 220, 800, 348, .8),
             Box(20, 205, 80, 420, .9), Box(85, 235, 140, 412, .9), Box(1180, 205, 1240, 395, .9), Box(1250, 200, 1300, 380, .9),
             Box(820, 150, 860, 240, .9)]
    slots = Tracker().update(0.0, on_court(boxes, cal, 747))
    feet = {s: p.px for s, p in slots.items() if p}
    assert len(feet) == 4
    assert {round(v[0]) for v in feet.values()} == {466, 1222, 651, 775}


if __name__ == "__main__":
    test_spectators_ignored()
    test_end_to_end()
    print("all tests passed")

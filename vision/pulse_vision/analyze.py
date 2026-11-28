"""Turn saved detections into match analysis for PULSE.

    python -m pulse_vision.analyze work/detections.jsonl --calibration court1.json --out work/analysis \
        --match-id <PULSE match id> --players players.json [--near-team A] [--switches 610 1490 ...]

players.json (optional, names shown in the report):
    {"A": {"name": "Mudhol Hounds", "left": "Atif Hyder", "right": "Raunaq Muradia"},
     "B": {"name": "Rally Tigers",  "left": "Rishabh Kishore", "right": "Rahat Achanta"}}
"left"/"right" = the side of the court the player plays, from their own view facing the net.

Writes into --out:
    analysis.json   everything below, keyed to the PULSE match (what the website reads)
    positions.csv   time, player, x, y in metres (5 per second)
    heatmaps.png    one panel per player
"""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

import numpy as np

from . import stats as S
from .court import COURT_W, Calibration
from .players import SLOTS, Box, Tracker, on_court
from .teams import auto_segments, manual_segments, team_at

VERSION = "pulse-vision 0.1"


def load_detections(path: str):
    meta, frames = {}, []
    with open(path) as f:
        for line in f:
            d = json.loads(line)
            if "meta" in d:
                meta = d["meta"]
            else:
                frames.append(d)
    return meta, frames


def track(frames: list[dict], cal: Calibration):
    """Run the court filter + slot tracker. Returns times and per-slot arrays."""
    if frames and (frames[0]["w"], frames[0]["h"]) != tuple(cal.image_size):
        cal = cal.scaled(frames[0]["w"], frames[0]["h"])
    n = len(frames)
    t = np.array([f["t"] for f in frames], dtype=float)
    X = {s: np.full(n, np.nan) for s in SLOTS}
    Y = {s: np.full(n, np.nan) for s in SLOTS}
    LAB = {s: np.full((n, 3), np.nan) for s in SLOTS}
    clipped = {s: np.zeros(n, bool) for s in SLOTS}
    seen_people = np.zeros(n, int)
    tr = Tracker()
    for i, f in enumerate(frames):
        boxes = [Box(*b[:5]) for b in f["boxes"]]
        labs = {id(bx): b[5:8] for bx, b in zip(boxes, f["boxes"]) if len(b) >= 8}
        people = on_court(boxes, cal, f["h"])
        # carry the shirt colour along with each on-court person (match by foot pixel)
        lab_of = {}
        for p in people:
            for bx in boxes:
                if abs((bx.x1 + bx.x2) / 2 - p.px[0]) < 0.5 and abs(bx.y2 - p.px[1]) < 0.5:
                    lab_of[id(p)] = labs.get(id(bx))
                    break
        seen_people[i] = len(people)
        for slot, p in tr.update(f["t"], people).items():
            if p is None:
                continue
            X[slot][i], Y[slot][i], clipped[slot][i] = p.x, p.y, p.clipped
            if lab_of.get(id(p)) is not None:
                LAB[slot][i] = lab_of[id(p)]
    return t, X, Y, LAB, clipped, seen_people


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("detections")
    ap.add_argument("--calibration", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--match-id", default=None, help="PULSE match id this video belongs to")
    ap.add_argument("--players", default=None, help="players.json with team and player names")
    ap.add_argument("--near-team", default="A", choices=["A", "B"], help="team at the near end (nearest the camera) at the start")
    ap.add_argument("--switches", type=float, nargs="*", default=None,
                    help="seconds at which the teams changed ends; leave out to detect it from shirt colours")
    a = ap.parse_args(argv)

    meta, frames = load_detections(a.detections)
    if not frames:
        raise SystemExit("No frames in the detections file")
    cal = Calibration.load(a.calibration)
    names = json.loads(Path(a.players).read_text()) if a.players else {}
    t, X, Y, LAB, clipped, seen = track(frames, cal)

    # clean positions
    for s in SLOTS:
        X[s], Y[s] = S.clean(t, X[s], Y[s])

    # which team is where, over time
    near_lab = np.nanmean(np.stack([LAB["near_1"], LAB["near_2"]]), axis=0)
    far_lab = np.nanmean(np.stack([LAB["far_1"], LAB["far_2"]]), axis=0)
    if a.switches is not None:
        segs, ends_conf, ends_how = manual_segments(float(t[-1]), a.near_team, a.switches), 1.0, "manual"
    else:
        segs, ends_conf = auto_segments(t, near_lab, far_lab, a.near_team)
        ends_how = "shirt colour"

    # who is who: (team, side). Each slot, in each end-segment, is the player whose side it mostly played.
    players = {f"{tm}-{sd}": {"x": np.full(len(t), np.nan), "y": np.full(len(t), np.nan)}
               for tm in ("A", "B") for sd in ("left", "right")}
    for t0, t1, near_team in segs:
        m = (t >= t0) & (t <= t1)
        for end in ("near", "far"):
            team = near_team if end == "near" else {"A": "B", "B": "A"}[near_team]
            s1, s2 = f"{end}_1", f"{end}_2"
            side1 = S.own_side(X[s1][m], end)
            side2 = S.own_side(X[s2][m], end)
            left1, left2 = np.mean(side1 == "left"), np.mean(side2 == "left")
            sides = {s1: "left", s2: "right"} if left1 >= left2 else {s1: "right", s2: "left"}
            for slot, sd in sides.items():
                key = f"{team}-{sd}"
                xs, ys = X[slot][m], Y[slot][m]
                if end == "far":
                    # store everyone as if at the near end, so one player's numbers line up across ends
                    xs, ys = COURT_W - xs, 20.0 - ys
                players[key]["x"][m], players[key]["y"][m] = xs, ys

    # numbers per player (positions are now all "near end" coordinates)
    dt = float(np.median(np.diff(t))) if len(t) > 1 else 0.1
    out_players = {}
    for key, p in players.items():
        team, side = key.split("-")
        x, y = p["x"], p["y"]
        sp = S.speeds(t, x, y)
        seen_s = float((~np.isnan(x)).sum() * dt)
        moving = sp[sp > 0.5]
        out_players[key] = {
            "team": team, "side": side,
            "name": (names.get(team) or {}).get(side),
            "seen_minutes": round(seen_s / 60, 1),
            "distance_m": round(S.distance(t, x, y)),
            "avg_moving_speed_ms": round(float(np.nanmean(moving)), 2) if len(moving) else None,
            "top_speed_ms": round(float(np.nanpercentile(sp[~np.isnan(sp)], 98)), 2) if np.isfinite(sp).any() else None,
            "zones": {k: round(v, 3) for k, v in S.zones(y).items()},
            "heatmap": np.round(S.heatmap(x, y), 4).tolist(),
        }
    teams_out = {}
    for team in ("A", "B"):
        l, r = players[f"{team}-left"], players[f"{team}-right"]
        teams_out[team] = {"name": (names.get(team) or {}).get("name"),
                           **S.partner_spacing(l["x"], l["y"], r["x"], r["y"])}

    # rallies from movement
    all_speed = np.vstack([S.speeds(t, X[s], Y[s]) for s in SLOTS])
    activity = np.nanmedian(all_speed, axis=0)          # median: one jittery player can't fake a rally
    rally_list = S.rallies(t, activity)

    coverage = float(np.mean(seen >= 4))
    analysis = {
        "version": VERSION,
        "match_id": a.match_id,
        "video": {"file": meta.get("video"), "fps": meta.get("video_fps"), "analysed_fps": round(1 / dt, 2),
                  "from_s": float(t[0]), "to_s": float(t[-1])},
        "calibration": {"error_px": round(cal.error_px or 0, 2), "points": len(cal.points)},
        "quality": {"frames": len(t), "all_four_seen_share": round(coverage, 3),
                    "ends_from": ends_how, "ends_confidence": round(ends_conf, 2)},
        "ends": [{"from_s": round(a_, 1), "to_s": round(b_, 1), "near_team": tm} for a_, b_, tm in segs],
        "teams": teams_out,
        "players": out_players,
        "rallies": [{"start_s": s0, "end_s": s1, "length_s": round(s1 - s0, 1)} for s0, s1 in rally_list],
        "rally_summary": {"count": len(rally_list),
                          "avg_length_s": round(float(np.mean([b - a_ for a_, b in rally_list])), 1) if rally_list else None},
        "heatmap_grid": {"cell_m": S.HEAT_BIN, "rows": "metres from the player's own net (0 = at the net)",
                         "cols": "player's left → right"},
    }

    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "analysis.json").write_text(json.dumps(analysis, indent=1))
    # positions at 5 per second (enough for a replay minimap on the website)
    stride = max(1, int(round(0.2 / dt)))
    with open(out / "positions.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["t", "player", "name", "x_m", "y_m"])
        for i in range(0, len(t), stride):
            for key, p in players.items():
                if not np.isnan(p["x"][i]):
                    w.writerow([round(t[i], 2), key, out_players[key]["name"] or "", round(float(p["x"][i]), 2), round(float(p["y"][i]), 2)])
    try:
        from .report import heatmaps_png
        heatmaps_png(analysis, out / "heatmaps.png")
    except Exception as e:  # charts are a nice-to-have; the JSON is the product
        print(f"(skipped heatmaps.png: {e})")

    print(f"Analysed {len(t)} frames ({t[-1] - t[0]:.0f}s). All four players seen in {coverage:.0%} of frames.")
    print(f"Ends: {ends_how}, confidence {ends_conf:.2f}. Rallies found: {len(rally_list)}.")
    for key, p in out_players.items():
        print(f"  {p['name'] or key:<22} {p['distance_m']:>5} m   net {p['zones']['net']:.0%}   back {p['zones']['back']:.0%}")
    print(f"Wrote {out / 'analysis.json'}")


if __name__ == "__main__":
    main()

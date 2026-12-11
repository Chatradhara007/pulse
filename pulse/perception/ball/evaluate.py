"""Test a trained ball model on a match it never saw (the women's final).

    python perception/ball/evaluate.py --video ...\\2022_BCN_FinalF_1.mp4 ^
        --labels ...\\labels\\2022_BCN_FinalF_1_ball.json --checkpoint ...\\ball\\run1\\best.pt ^
        --out ...\\pulse-data\\eval\\ball_F

Scores, in full 1920x1080 pixels (build plan §16.1, ball gate: F1 >= 0.85 within 5 px):
  hit within 5 / 10 px   labelled frames where the model put the ball close enough
  missed                 labelled frames where the model saw no ball
  wrong place            labelled frames where it fired somewhere else (counts as a miss and a false alarm)
  F1 within 5 px         the gate number
  fires on unlabelled    share of unlabelled frames where it still sees a ball (between points
                         this should be low; some may be real balls the labellers skipped)
Writes summary.json, predictions.csv (ball_track.v1 columns) and overlay.mp4
(green = label, yellow = model).
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import sys
import time
from collections import deque
from pathlib import Path

import cv2
import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parent))
from model import BallNet, peak          # noqa: E402
from prepare import load_ball            # noqa: E402


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--video", required=True)
    ap.add_argument("--labels", required=True)
    ap.add_argument("--checkpoint", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--stride", type=int, default=3, help="test every Nth frame")
    ap.add_argument("--max-frames", type=int, default=0, help="stop after this many tested frames (0 = whole video)")
    ap.add_argument("--thr", type=float, default=0.5, help="heatmap score needed to say 'ball here'")
    ap.add_argument("--overlay-frames", type=int, default=600)
    a = ap.parse_args(argv)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    ck = torch.load(a.checkpoint, map_location=device)
    W, H = ck["size"]
    model = BallNet(width=ck.get("width", 32)).to(device).eval()
    model.load_state_dict(ck["model"])
    balls = load_ball(Path(a.labels))

    cap = cv2.VideoCapture(a.video)
    if not cap.isOpened():
        sys.exit(f"Can't open {a.video}")
    vw, vh = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    sx, sy = vw / W, vh / H
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    writer = cv2.VideoWriter(str(out / "overlay.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), fps / a.stride, (vw, vh)) if a.overlay_frames else None

    buf: deque = deque(maxlen=3)
    n = {"labelled": 0, "hit5": 0, "hit10": 0, "missed": 0, "wrong": 0, "unlabelled": 0, "fires_unlabelled": 0}
    errs: list[float] = []
    rows = []
    idx = tested = 0
    t0 = time.time()
    print(f"Device {device} · video {vw}x{vh} · {len(balls)} labelled ball frames", flush=True)
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        buf.append(cv2.resize(frame, (W, H), interpolation=cv2.INTER_AREA))
        if len(buf) == 3 and idx % a.stride == 0:
            x = torch.from_numpy(np.stack(buf).astype(np.float32) / 255.0).permute(0, 3, 1, 2).reshape(1, 9, H, W).to(device)
            with torch.no_grad(), torch.autocast(device_type=device.type, enabled=device.type == "cuda"):
                heat = torch.sigmoid(model(x).float())[0, 0].cpu()
            px, py, s = peak(heat)
            seen = s >= a.thr
            u, v = px * sx, py * sy
            gt = balls.get(idx)
            if gt:
                n["labelled"] += 1
                if not seen:
                    n["missed"] += 1
                else:
                    e = math.hypot(u - gt[0], v - gt[1]); errs.append(e)
                    n["hit5"] += e <= 5; n["hit10"] += e <= 10
                    n["wrong"] += e > 10
            else:
                n["unlabelled"] += 1; n["fires_unlabelled"] += int(seen)
            rows.append({"frame": idx, "visible": seen, "conf": round(s, 3), "u": round(u, 1) if seen else "",
                         "v": round(v, 1) if seen else "", "label_u": round(gt[0], 1) if gt else "", "label_v": round(gt[1], 1) if gt else ""})
            if writer and tested < a.overlay_frames:
                if gt: cv2.circle(frame, (int(gt[0]), int(gt[1])), 12, (0, 200, 0), 2)
                if seen: cv2.circle(frame, (int(u), int(v)), 6, (0, 230, 255), -1)
                cv2.putText(frame, f"frame {idx}  score {s:.2f}", (30, 1040), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (255, 255, 255), 2)
                writer.write(frame)
            tested += 1
            if tested % 1000 == 0:
                print(f"{tested} frames tested · {tested / (time.time() - t0):.0f} frames/s", flush=True)
            if a.max_frames and tested >= a.max_frames:
                break
        idx += 1
    cap.release()
    if writer:
        writer.release()

    L = n["labelled"]
    tp = n["hit5"]
    fp = n["wrong"] + n["fires_unlabelled"]
    prec = tp / (tp + fp) if tp + fp else 0.0
    rec = tp / L if L else 0.0
    errs.sort()
    s = {
        "frames_tested": tested, "labelled_frames": L,
        "hit_within_5px_pct": round(100 * tp / L, 2) if L else None,
        "hit_within_10px_pct": round(100 * n["hit10"] / L, 2) if L else None,
        "missed_pct": round(100 * n["missed"] / L, 2) if L else None,
        "wrong_place_pct": round(100 * n["wrong"] / L, 2) if L else None,
        "fires_on_unlabelled_pct": round(100 * n["fires_unlabelled"] / n["unlabelled"], 2) if n["unlabelled"] else None,
        "error_px_median": round(errs[len(errs) // 2], 1) if errs else None,
        "f1_within_5px": round(2 * prec * rec / (prec + rec), 3) if prec + rec else 0.0,
        "gate_f1_085": (2 * prec * rec / (prec + rec) >= 0.85) if prec + rec else False,
        "threshold": a.thr, "stride": a.stride, "checkpoint": a.checkpoint, "seconds": round(time.time() - t0, 1),
    }
    (out / "summary.json").write_text(json.dumps(s, indent=2))
    with (out / "predictions.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]) if rows else ["frame"]); w.writeheader(); w.writerows(rows)
    print("\n" + json.dumps(s, indent=2))
    print(f"\nBall gate, F1 >= 0.85 within 5 px: {'PASS' if s['gate_f1_085'] else 'NOT YET'} ({s['f1_within_5px']}). Results in {out}")


if __name__ == "__main__":
    main()

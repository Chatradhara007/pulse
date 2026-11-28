"""Run the person detector over a video and save every person box.

    python -m pulse_vision.detect match.mp4 --model yolo11m_crowdhuman.pt --out work/detections.jsonl

Saved once, re-used by the analysis step, so changing a threshold or the
calibration never means re-running the slow part. Each line:
    {"frame": 120, "t": 4.0, "w": 1920, "h": 1080,
     "boxes": [[x1, y1, x2, y2, conf, L, a, b], ...]}
L, a, b = average shirt colour (CIE Lab) of the upper body, used to tell the
two teams apart when they change ends.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np

PERSON_NAMES = {"person", "pedestrian", "fullbody", "full_body", "full body", "people"}


def shirt_colour(frame: np.ndarray, x1: float, y1: float, x2: float, y2: float) -> tuple[float, float, float]:
    """Mean Lab colour of the torso (20–50% down the box, middle 60% across)."""
    h, w = y2 - y1, x2 - x1
    xa, xb = int(x1 + 0.2 * w), int(x2 - 0.2 * w)
    ya, yb = int(y1 + 0.2 * h), int(y1 + 0.5 * h)
    H, W = frame.shape[:2]
    xa, xb, ya, yb = max(0, xa), min(W, xb), max(0, ya), min(H, yb)
    if xb - xa < 2 or yb - ya < 2:
        return (0.0, 0.0, 0.0)
    lab = cv2.cvtColor(frame[ya:yb, xa:xb], cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32)
    return tuple(float(v) for v in lab.mean(axis=0))


def person_classes(model, override: list[int] | None) -> list[int]:
    if override:
        return override
    names = model.names if isinstance(model.names, dict) else dict(enumerate(model.names))
    ids = [i for i, n in names.items() if str(n).lower() in PERSON_NAMES]
    if not ids:
        sys.exit(f"No person class found in the model. Classes: {names}. Pass --classes with the right id.")
    return ids


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video")
    ap.add_argument("--model", required=True, help="YOLO weights, e.g. your yolo11m COCO+CrowdHuman .pt")
    ap.add_argument("--out", required=True)
    ap.add_argument("--fps", type=float, default=10.0, help="frames analysed per second of video (10 is plenty for movement)")
    ap.add_argument("--imgsz", type=int, default=1280, help="detector input size; 1280 keeps the far players detectable")
    ap.add_argument("--conf", type=float, default=0.25)
    ap.add_argument("--classes", type=int, nargs="*", help="class id(s) for a person, if the model names them differently")
    ap.add_argument("--start", type=float, default=0.0, help="start at this second")
    ap.add_argument("--end", type=float, default=None, help="stop at this second")
    ap.add_argument("--device", default=None, help="'0' for the first GPU, 'cpu', 'mps' on a Mac")
    a = ap.parse_args(argv)

    try:
        from ultralytics import YOLO
    except ImportError:
        sys.exit("Install the detector first:  pip install ultralytics")

    model = YOLO(a.model)
    classes = person_classes(model, a.classes)
    cap = cv2.VideoCapture(a.video)
    if not cap.isOpened():
        sys.exit(f"Can't open {a.video}")
    vfps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    step = max(1, round(vfps / a.fps))
    first = int(a.start * vfps)
    last = int(a.end * vfps) if a.end else total or 10**12
    cap.set(cv2.CAP_PROP_POS_FRAMES, first)

    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    meta = {"video": str(a.video), "video_fps": vfps, "step": step, "model": str(a.model), "classes": classes, "imgsz": a.imgsz}
    n = 0
    with open(a.out, "w") as f:
        f.write(json.dumps({"meta": meta}) + "\n")
        idx = first
        while idx <= last:
            ok = cap.grab()
            if not ok:
                break
            if (idx - first) % step == 0:
                ok, frame = cap.retrieve()
                if not ok:
                    break
                r = model.predict(frame, classes=classes, conf=a.conf, imgsz=a.imgsz, verbose=False, device=a.device)[0]
                boxes = []
                for (x1, y1, x2, y2), c in zip(r.boxes.xyxy.cpu().numpy().tolist(), r.boxes.conf.cpu().numpy().tolist()):
                    boxes.append([round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1), round(c, 3),
                                  *[round(v, 1) for v in shirt_colour(frame, x1, y1, x2, y2)]])
                h, w = frame.shape[:2]
                f.write(json.dumps({"frame": idx, "t": round(idx / vfps, 3), "w": w, "h": h, "boxes": boxes}) + "\n")
                n += 1
                if n % 200 == 0:
                    pct = f" ({100 * (idx - first) / max(1, (min(last, total) - first)):.0f}%)" if total else ""
                    print(f"{n} frames analysed, video time {idx / vfps:.0f}s{pct}", flush=True)
            idx += 1
    cap.release()
    print(f"Done: {n} frames → {a.out}")


if __name__ == "__main__":
    main()

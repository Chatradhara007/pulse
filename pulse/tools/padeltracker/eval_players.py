"""Test the player detector against PadelTracker100's hand-labelled player boxes.

    python tools/padeltracker/eval_players.py ^
        --video  C:\\...\\padel-data-labels\\2022_BCN_FinalF_1.mp4 ^
        --labels C:\\...\\padel-data-labels\\labels\\2022_BCN_FinalF_1_pose.json ^
        --model  vision\\yolo11mtrained.pt --device 0 --out C:\\...\\pulse-data\\eval\\players_F

What it measures (build plan §16.1, week-2 tracking gate):
  recall        share of labelled players the detector found (gate: >= 98%)
  near / far    recall split by court half (the far players are small)
  all four      share of frames where all four players were found
  foot error    pixel distance between the detector's and the label's foot point
                (bottom-centre of the box), which is what court positions use
  extra on court  detections near the court that match no player (ghosts)
Spectators far from the court are counted separately: the pipeline's court filter
removes them, so they are not counted against the detector.

Writes summary.json, frames.csv and overlay.mp4 (green = label, yellow = found,
red = missed, orange = extra on court) to --out.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import time
from collections import defaultdict
from pathlib import Path

Box = tuple[float, float, float, float]          # x1, y1, x2, y2


def load_labels(path: Path) -> dict[int, list[Box]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    frame_of = {}
    for img in data.get("images", []):
        m = re.search(r"(\d+)", img.get("file_name", ""))
        frame_of[img["id"]] = int(m.group(1)) if m else img["id"] - 1
    out: dict[int, list[Box]] = defaultdict(list)
    for a in data.get("annotations", []):
        f = frame_of.get(a.get("image_id"))
        bx = a.get("bbox")
        if f is None or not bx:
            continue
        x, y, w, h = bx
        out[f].append((x, y, x + w, y + h))
    return dict(out)


def iou(a: Box, b: Box) -> float:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


def foot(b: Box) -> tuple[float, float]:
    return ((b[0] + b[2]) / 2, b[3])


def match(gt: list[Box], det: list[Box], thr: float) -> list[tuple[int, int, float]]:
    """Greedy one-to-one matching by IoU, best pairs first."""
    pairs = sorted(((iou(g, d), i, j) for i, g in enumerate(gt) for j, d in enumerate(det)), reverse=True)
    used_g, used_d, out = set(), set(), []
    for v, i, j in pairs:
        if v < thr:
            break
        if i in used_g or j in used_d:
            continue
        used_g.add(i); used_d.add(j); out.append((i, j, v))
    return out


def near_court(d: Box, gt: list[Box], margin: float = 0.25) -> bool:
    """Is a detection near the labelled players (on court) rather than in the stands?"""
    if not gt:
        return False
    x1 = min(g[0] for g in gt); x2 = max(g[2] for g in gt)
    y1 = min(g[1] for g in gt); y2 = max(g[3] for g in gt)
    mx, my = (x2 - x1) * margin, (y2 - y1) * margin
    fx, fy = foot(d)
    return x1 - mx <= fx <= x2 + mx and y1 - my <= fy <= y2 + my


class Tally:
    def __init__(self, far_split: float):
        self.far_split = far_split
        self.n = defaultdict(int)
        self.foot_err: list[float] = []
        self.ious: list[float] = []
        self.rows: list[dict] = []

    def add(self, frame: int, gt: list[Box], det: list[Box], thr: float, height: int) -> tuple[list, set, list]:
        m = match(gt, det, thr)
        hit_g = {i for i, _, _ in m}
        hit_d = {j for _, j, _ in m}
        for i, g in enumerate(gt):
            side = "far" if foot(g)[1] < self.far_split * height else "near"
            self.n[f"gt_{side}"] += 1
            if i in hit_g:
                self.n[f"hit_{side}"] += 1
        for i, j, v in m:
            (gx, gy), (dx, dy) = foot(gt[i]), foot(det[j])
            self.foot_err.append(((gx - dx) ** 2 + (gy - dy) ** 2) ** 0.5)
            self.ious.append(v)
        extra = [d for j, d in enumerate(det) if j not in hit_d]
        on_court = [d for d in extra if near_court(d, gt)]
        self.n["frames"] += 1
        self.n["all_found"] += int(len(hit_g) == len(gt))
        self.n["extra_on_court"] += len(on_court)
        self.n["extra_elsewhere"] += len(extra) - len(on_court)
        self.rows.append({"frame": frame, "labelled": len(gt), "found": len(hit_g), "detections": len(det),
                          "extra_on_court": len(on_court)})
        return m, hit_g, on_court

    def summary(self) -> dict:
        n = self.n
        gt = n["gt_near"] + n["gt_far"]
        hit = n["hit_near"] + n["hit_far"]
        fe = sorted(self.foot_err)
        pct = lambda a, b: round(100 * a / b, 2) if b else None
        return {
            "frames_evaluated": n["frames"], "players_labelled": gt,
            "recall_pct": pct(hit, gt), "recall_near_pct": pct(n["hit_near"], n["gt_near"]),
            "recall_far_pct": pct(n["hit_far"], n["gt_far"]),
            "all_four_found_pct": pct(n["all_found"], n["frames"]),
            "extra_on_court_per_frame": round(n["extra_on_court"] / n["frames"], 3) if n["frames"] else None,
            "spectators_per_frame": round(n["extra_elsewhere"] / n["frames"], 2) if n["frames"] else None,
            "foot_error_px_median": round(fe[len(fe) // 2], 1) if fe else None,
            "foot_error_px_p90": round(fe[int(len(fe) * 0.9)], 1) if fe else None,
            "mean_iou": round(sum(self.ious) / len(self.ious), 3) if self.ious else None,
            "gate_recall_98": (hit / gt >= 0.98) if gt else None,
        }


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--video", required=True)
    ap.add_argument("--labels", required=True, help="*_pose.json from PadelTracker100")
    ap.add_argument("--model", required=True, help="YOLO weights, e.g. vision\\yolo11mtrained.pt")
    ap.add_argument("--out", required=True)
    ap.add_argument("--stride", type=int, default=10, help="test every Nth frame (10 = 3 per second)")
    ap.add_argument("--max-frames", type=int, default=3000, help="stop after this many tested frames (0 = whole video)")
    ap.add_argument("--start-frame", type=int, default=0)
    ap.add_argument("--offset", type=int, default=0, help="add to label frame numbers if video and labels are out of step")
    ap.add_argument("--imgsz", type=int, default=1280, help="1280 keeps far players detectable")
    ap.add_argument("--conf", type=float, default=0.25)
    ap.add_argument("--iou", type=float, default=0.5, help="overlap needed to count a player as found")
    ap.add_argument("--far-split", type=float, default=0.5, help="feet above this share of the image height = far court")
    ap.add_argument("--device", default="0", help="'0' for the first GPU, 'cpu' otherwise")
    ap.add_argument("--overlay-frames", type=int, default=300, help="frames written to overlay.mp4 (0 = none)")
    ap.add_argument("--classes", type=int, nargs="*", help="only these class ids (see --show-classes)")
    ap.add_argument("--agnostic", action="store_true", help="merge overlapping boxes across classes (one box per person)")
    ap.add_argument("--show-classes", action="store_true", help="print the model's classes and which ones count as a person, then stop")
    a = ap.parse_args(argv)

    try:
        import cv2
        from ultralytics import YOLO
    except ImportError:
        sys.exit("Install first:  pip install ultralytics opencv-python   (see the README for the GPU build of PyTorch)")
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "vision"))
    from pulse_vision.detect import person_classes            # same person classes as the pipeline

    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    print("Loading labels…", flush=True)
    labels = load_labels(Path(a.labels))
    model = YOLO(a.model)
    classes = person_classes(model, a.classes)
    names = model.names if isinstance(model.names, dict) else dict(enumerate(model.names))
    print(f"Model classes: {names}\nCounted as a person: {[f'{c}={names.get(c)}' for c in classes]}")
    if a.show_classes:
        return
    cap = cv2.VideoCapture(a.video)
    if not cap.isOpened():
        sys.exit(f"Can't open {a.video}")
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    last_label = max(labels) if labels else 0
    print(f"Video: {total} frames at {fps:.2f} fps · labelled frames: {len(labels)} (last {last_label})")
    if total and abs(total - (last_label + 1)) > 0.02 * total:
        print("  Note: video and label frame counts differ by more than 2%. If recall looks very low, "
              "the labels may be out of step: try --offset.")

    tally = Tally(a.far_split)
    writer = None
    if a.overlay_frames:
        w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        writer = cv2.VideoWriter(str(out / "overlay.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), max(1.0, fps / a.stride), (w, h))
    cap.set(cv2.CAP_PROP_POS_FRAMES, a.start_frame)
    idx, tested, t0, warned = a.start_frame, 0, time.time(), False
    while True:
        if not cap.grab():
            break
        gt = labels.get(idx - a.offset)
        if gt and (idx - a.start_frame) % a.stride == 0:
            ok, frame = cap.retrieve()
            if not ok:
                break
            r = model.predict(frame, classes=classes, conf=a.conf, imgsz=a.imgsz, verbose=False, device=a.device,
                              agnostic_nms=a.agnostic)[0]
            det = [tuple(b) for b in r.boxes.xyxy.cpu().numpy().tolist()]
            m, hit_g, extra = tally.add(idx, gt, det, a.iou, frame.shape[0])
            if writer and tested < a.overlay_frames:
                for i, g in enumerate(gt):
                    cv2.rectangle(frame, (int(g[0]), int(g[1])), (int(g[2]), int(g[3])), (0, 200, 0) if i in hit_g else (0, 0, 255), 2 if i in hit_g else 4)
                for _, j, _ in m:
                    d = det[j]; cv2.rectangle(frame, (int(d[0]), int(d[1])), (int(d[2]), int(d[3])), (0, 230, 255), 1)
                for d in extra:
                    cv2.rectangle(frame, (int(d[0]), int(d[1])), (int(d[2]), int(d[3])), (0, 140, 255), 3)
                cv2.putText(frame, f"frame {idx}  found {len(hit_g)}/{len(gt)}", (30, 1040), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (255, 255, 255), 2)
                writer.write(frame)
            tested += 1
            if tested == 30 and not warned:
                s = tally.summary()
                if (s["recall_pct"] or 0) < 30:
                    print(f"  Warning: recall {s['recall_pct']}% after 30 frames. Video and labels may be out of step; try --offset.")
                warned = True
            if tested % 200 == 0:
                rate = tested / (time.time() - t0)
                print(f"{tested} frames tested · recall so far {tally.summary()['recall_pct']}% · {rate:.1f} frames/s", flush=True)
            if a.max_frames and tested >= a.max_frames:
                break
        idx += 1
    cap.release()
    if writer:
        writer.release()

    s = tally.summary()
    s.update({"video": a.video, "model": a.model, "classes": classes, "agnostic": a.agnostic, "iou_threshold": a.iou,
              "imgsz": a.imgsz, "conf": a.conf, "stride": a.stride,
              "seconds": round(time.time() - t0, 1)})
    (out / "summary.json").write_text(json.dumps(s, indent=2))
    with (out / "frames.csv").open("w", newline="") as f:
        wr = csv.DictWriter(f, fieldnames=["frame", "labelled", "found", "detections", "extra_on_court"])
        wr.writeheader(); wr.writerows(tally.rows)
    print("\n" + json.dumps(s, indent=2))
    verdict = "PASS" if s["gate_recall_98"] else "NOT YET"
    print(f"\nWeek-2 gate, player recall >= 98%: {verdict} ({s['recall_pct']}%). Results in {out}")


if __name__ == "__main__":
    main()

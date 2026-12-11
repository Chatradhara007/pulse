"""Convert PadelTracker100 labels into PULSE contract files, one folder per match.

    python tools/padeltracker/convert.py C:\\path\\to\\padel-data-labels\\labels out\\padeltracker

Writes, for each match (e.g. 2022_BCN_FinalF_1):
  ball_track.csv         ball_track.v1 rows (pixel u, v; court X/Y left empty until
                         the court is calibrated for this camera)
  event_log.csv          event_log.v1 rows: serves (T1), hits (T2), wall contacts (T5)
  shot_segments.csv      runs of frames the shots CSV labels with one shot type
  player_detections.csv  every annotated person per frame: box, 17 keypoints, extras
plus split.json (train / test by whole match, never by frame: vulnerability V15).

Dataset: PadelTracker100, Bada-Nerín et al., Data in Brief (2026), CC BY 4.0.
Credit the authors wherever results trained on it are shown.
"""
from __future__ import annotations

import csv
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

FPS = 30.0                      # the dataset is 1920x1080 at 30 fps
EVENT_TYPE = {                  # dataset category -> event_log.v1 type
    "serve-event": "T1_serve", "shot-event": "T2_hit", "forehand-event": "T2_hit",
    "backhand-event": "T2_hit", "smash-event": "T2_hit", "drop-shot-event": "T2_hit",
    "other-shot-event": "T2_hit", "Wall": "T5_wall",
}
SHOT_FAMILY = {                 # shots CSV label -> shot_record.v1 shot_family
    "serve": "serve", "forehand": "groundstroke", "backhand": "groundstroke",
    "smash": "overhead", "drop shot": "volley", "dropshot": "volley", "other": "unknown",
}


def frame_of(img: dict) -> int:
    m = re.search(r"(\d+)", img.get("file_name", ""))
    return int(m.group(1)) if m else int(img["id"]) - 1


def point_of(a: dict) -> tuple[float, float] | None:
    """Centre of a ball annotation, whatever shape it was drawn as."""
    if a.get("bbox") and len(a["bbox"]) == 4 and a["bbox"][2] + a["bbox"][3] > 0:
        x, y, w, h = a["bbox"]
        return x + w / 2, y + h / 2
    kp = a.get("keypoints")
    if kp and len(kp) >= 2:
        return float(kp[0]), float(kp[1])
    seg = a.get("segmentation")
    if isinstance(seg, list) and seg and isinstance(seg[0], list) and len(seg[0]) >= 2:
        xs, ys = seg[0][0::2], seg[0][1::2]
        return sum(xs) / len(xs), sum(ys) / len(ys)
    return None


def load_coco(path: Path):
    data = json.loads(path.read_text(encoding="utf-8"))
    cats = {c["id"]: c["name"] for c in data.get("categories", [])}
    frames = {img["id"]: frame_of(img) for img in data.get("images", [])}
    return data, cats, frames


def write_csv(path: Path, rows: list[dict], fields: list[str]) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        for r in rows:
            w.writerow({k: (json.dumps(v) if isinstance(v, (dict, list)) else ("" if v is None else v)) for k, v in r.items()})


def convert_ball(path: Path, out: Path) -> dict:
    data, cats, frames = load_coco(path)
    ball_at: dict[int, tuple[float, float]] = {}
    occluded: set[int] = set()
    wall_frames: set[int] = set()
    events: list[dict] = []
    by_type: dict[str, set[int]] = defaultdict(set)
    for a in data.get("annotations", []):
        name = cats.get(a.get("category_id"), "")
        f = frames.get(a.get("image_id"))
        if f is None:
            continue
        if name == "Ball":
            p = point_of(a)
            if p:
                ball_at[f] = p
                if (a.get("attributes") or {}).get("occluded"):
                    occluded.add(f)
        elif name in EVENT_TYPE:
            by_type[name].add(f)
            if name == "Wall":
                wall_frames.add(f)
    n_frames = max(frames.values(), default=-1) + 1

    # one event per run of consecutive frames with the same label
    for name, fs in by_type.items():
        start = prev = None
        for f in sorted(fs) + [None]:
            if start is not None and (f is None or f != prev + 1):
                p = ball_at.get(start)
                events.append({"frame": start, "type": EVENT_TYPE[name], "label": name, "frames": prev - start + 1,
                               "ball_u": p[0] if p else None, "ball_v": p[1] if p else None})
                start = None
            if f is not None and start is None:
                start = f
            prev = f
    events.sort(key=lambda e: e["frame"])
    event_rows = [{
        "event_id": i, "rally_id": None, "type": e["type"], "frame": e["frame"],
        "timestamp_ms": round(e["frame"] / FPS * 1000), "actor_slot": None, "team": None,
        "ball_X": None, "ball_Y": None, "ball_Z_proxy": None, "ball_speed_kmh": None,
        "payload": {"source": "padeltracker100", "label": e["label"], "frames": e["frames"],
                    "ball_u": e["ball_u"], "ball_v": e["ball_v"]},
        "confidence": 1.0,
    } for i, e in enumerate(events)]

    ball_rows = []
    for f in range(n_frames):
        p = ball_at.get(f)
        ball_rows.append({
            # labelled ball = conf 1.0; labelled but partly hidden (occluded) = 0.5
            "frame": f, "visible": p is not None, "conf": (0.5 if f in occluded else 1.0) if p else 0.0,
            "u": round(p[0], 2) if p else None, "v": round(p[1], 2) if p else None,
            "X": None, "Y": None, "Z_proxy": None, "vX": None, "vY": None, "vZ": None,
            "speed_kmh": None, "speed_band": None,
            "phase": "wall_contact" if f in wall_frames else ("free_flight" if p else "dead"),
            "ekf_predicted": False,
        })
    write_csv(out / "ball_track.csv", ball_rows, list(ball_rows[0]) if ball_rows else ["frame"])
    write_csv(out / "event_log.csv", event_rows, list(event_rows[0]) if event_rows else ["event_id"])
    return {"frames": n_frames, "ball_frames": len(ball_at), "occluded_frames": len(occluded),
            "events": {k: len(v) for k, v in by_type.items()},
            "event_rows": len(event_rows), "ball_rows": ball_rows, "event_rows_list": event_rows}


def convert_pose(path: Path, out: Path) -> dict:
    data, cats, frames = load_coco(path)
    rows = []
    extra_keys: set[str] = set()
    std = {"id", "image_id", "category_id", "bbox", "keypoints", "num_keypoints", "area", "iscrowd", "segmentation", "score"}
    for a in data.get("annotations", []):
        f = frames.get(a.get("image_id"))
        if f is None:
            continue
        extra = {k: v for k, v in a.items() if k not in std}
        extra_keys.update(extra)
        bx = a.get("bbox") or [None] * 4
        rows.append({"frame": f, "ann_id": a.get("id"), "category": cats.get(a.get("category_id")),
                     "bbox_u0": bx[0], "bbox_v0": bx[1],
                     "bbox_u1": (bx[0] + bx[2]) if bx[0] is not None else None,
                     "bbox_v1": (bx[1] + bx[3]) if bx[1] is not None else None,
                     "score": a.get("score"), "keypoints": a.get("keypoints"), "extra": extra or None})
    rows.sort(key=lambda r: (r["frame"], r["bbox_u0"] or 0))
    write_csv(out / "player_detections.csv", rows,
              ["frame", "ann_id", "category", "bbox_u0", "bbox_v0", "bbox_u1", "bbox_v1", "score", "keypoints", "extra"])
    per_frame = defaultdict(int)
    for r in rows:
        per_frame[r["frame"]] += 1
    return {"detections": len(rows), "frames_with_people": len(per_frame),
            "frames_with_4": sum(1 for v in per_frame.values() if v == 4), "extra_fields": sorted(extra_keys)}


def convert_shots(path: Path, out: Path) -> dict:
    with path.open(encoding="utf-8") as f:
        rows = list(csv.DictReader(f, delimiter=";"))
    segs, cur = [], None
    for r in rows:
        m = re.search(r"(\d+)", r.get("file_name", ""))
        fr = int(m.group(1)) if m else None
        lab = (r.get("category") or "").strip() if r.get("has_shot") == "1" else None
        if cur and (lab != cur["label"] or fr != cur["frame_end"] + 1):
            segs.append(cur); cur = None
        if lab and cur is None:
            cur = {"frame_start": fr, "frame_end": fr, "label": lab,
                   "shot_family": SHOT_FAMILY.get(lab.lower(), "unknown")}
        elif lab:
            cur["frame_end"] = fr
    if cur:
        segs.append(cur)
    write_csv(out / "shot_segments.csv", segs, ["frame_start", "frame_end", "label", "shot_family"])
    counts = defaultdict(int)
    for g in segs:
        counts[g["label"]] += 1
    frames = [int(m.group(1)) for r in rows if (m := re.search(r"(\d+)", r.get("file_name", "")))]
    # Only frames inside this span carry shot labels; outside it "no shot" is unknown, not a negative.
    span = [min(frames), max(frames)] if frames else None
    return {"segments": len(segs), "by_label": dict(counts), "labelled_frames": span, "segments_list": segs}


def events_from_segments(segs: list[dict], ball_at: dict | None = None) -> list[dict]:
    """The ball JSON carries no event annotations, so racket contacts come from the
    shots CSV: one event per labelled shot segment, at its first frame. The exact
    contact frame inside the segment is not labelled (payload keeps the window)."""
    rows = []
    for i, g in enumerate(segs):
        rows.append({
            "event_id": i, "rally_id": None, "type": "T1_serve" if g["label"].lower() == "serve" else "T2_hit",
            "frame": g["frame_start"], "timestamp_ms": round(g["frame_start"] / FPS * 1000),
            "actor_slot": None, "team": None, "ball_X": None, "ball_Y": None, "ball_Z_proxy": None, "ball_speed_kmh": None,
            "payload": {"source": "padeltracker100/shots.csv", "label": g["label"], "shot_family": g["shot_family"],
                        "window": [g["frame_start"], g["frame_end"]]},
            "confidence": 1.0,
        })
    return rows


def validate(ball_rows: list[dict], event_rows: list[dict]) -> str:
    """Check rows against the PULSE contracts when the repo's /contracts is importable."""
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
        from contracts.tracks import BallTrackRow, EventLogRow
    except Exception as e:                                     # pragma: no cover
        return f"skipped ({e.__class__.__name__}: run from the repo with pydantic installed)"
    for r in ball_rows:
        BallTrackRow.model_validate(r)
    for r in event_rows:
        EventLogRow.model_validate(r)
    return f"ok ({len(ball_rows)} ball rows, {len(event_rows)} events)"


def main(argv: list[str]) -> None:
    src = Path(argv[1] if len(argv) > 1 else ".")
    dst = Path(argv[2] if len(argv) > 2 else "out/padeltracker")
    matches = sorted({p.name.rsplit("_", 1)[0] for p in src.glob("*_ball.json")})
    if not matches:
        sys.exit(f"No *_ball.json files in {src}")
    report = {}
    for m in matches:
        out = dst / m
        out.mkdir(parents=True, exist_ok=True)
        print(f"\n== {m}")
        r = {}
        if (src / f"{m}_ball.json").exists():
            b = convert_ball(src / f"{m}_ball.json", out)
            r["contracts"] = validate(b.pop("ball_rows"), b.pop("event_rows_list"))
            r["ball"] = b
        if (src / f"{m}_pose.json").exists():
            r["pose"] = convert_pose(src / f"{m}_pose.json", out)
        if (src / f"{m}_shots.csv").exists():
            sh = convert_shots(src / f"{m}_shots.csv", out)
            segs = sh.pop("segments_list")
            r["shots"] = sh
            if not r.get("ball", {}).get("event_rows"):
                ev = events_from_segments(segs)
                write_csv(out / "event_log.csv", ev, list(ev[0]) if ev else ["event_id"])
                r["events_from_shots"] = validate([], ev)
        for k, v in r.items():
            print(f"  {k}: {v}")
        report[m] = r
    # Split by whole match, never by frame (V15). The men's final trains, the women's tests.
    train = [m for m in matches if "FinalM" in m] or matches[:-1]
    test = [m for m in matches if m not in train]
    (dst / "split.json").write_text(json.dumps({"train": train, "test": test, "rule": "split by whole match (V15)"}, indent=2))
    (dst / "report.json").write_text(json.dumps(report, indent=2, default=str))
    print(f"\nWrote {dst}  ·  train: {train}  ·  test: {test}")


if __name__ == "__main__":
    main(sys.argv)

"""Cut the training video into the frames the ball model needs, resized.

    python perception/ball/prepare.py --video ...\\2022_BCN_FinalM_1.mp4 ^
        --labels ...\\labels\\2022_BCN_FinalM_1_ball.json --out ...\\pulse-data\\ball\\train_M

For every frame with a labelled ball it keeps that frame and the two before it
(the model sees motion across three frames). Frames are resized to 512x288 and
saved as JPEGs, about 1 GB for the men's final. index.json lists every sample:
[frame, x, y] with x, y in the resized image.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import cv2

W, H = 512, 288


def load_ball(path: Path) -> dict[int, tuple[float, float]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    frame_of = {}
    for img in data.get("images", []):
        m = re.search(r"(\d+)", img.get("file_name", ""))
        frame_of[img["id"]] = int(m.group(1)) if m else img["id"] - 1
    names = {c["id"]: c["name"] for c in data.get("categories", [])}
    out = {}
    for a in data.get("annotations", []):
        if names.get(a.get("category_id")) != "Ball" or not a.get("bbox"):
            continue
        f = frame_of.get(a.get("image_id"))
        x, y, w, h = a["bbox"]
        if f is not None:
            out[f] = (x + w / 2, y + h / 2)
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--video", required=True)
    ap.add_argument("--labels", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--every", type=int, default=1, help="keep every Nth labelled frame (1 = all)")
    a = ap.parse_args(argv)

    balls = load_ball(Path(a.labels))
    if not balls:
        sys.exit("No ball labels found.")
    keep = sorted(balls)[:: a.every]
    keep = [t for t in keep if t >= 2]
    need = set()
    for t in keep:
        need.update((t - 2, t - 1, t))
    out = Path(a.out); (out / "frames").mkdir(parents=True, exist_ok=True)

    cap = cv2.VideoCapture(a.video)
    if not cap.isOpened():
        sys.exit(f"Can't open {a.video}")
    vw, vh = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    last = max(need)
    idx, saved = 0, 0
    print(f"{len(keep)} labelled samples, {len(need)} frames to save from a {vw}x{vh} video…", flush=True)
    while idx <= last:
        if not cap.grab():
            break
        if idx in need:
            ok, frame = cap.retrieve()
            if ok:
                cv2.imwrite(str(out / "frames" / f"{idx:06d}.jpg"), cv2.resize(frame, (W, H), interpolation=cv2.INTER_AREA),
                            [cv2.IMWRITE_JPEG_QUALITY, 92])
                saved += 1
                if saved % 2000 == 0:
                    print(f"  {saved}/{len(need)} frames saved", flush=True)
        idx += 1
    cap.release()
    sx, sy = W / vw, H / vh
    have = {int(p.stem) for p in (out / "frames").glob("*.jpg")}
    samples = [[t, round(balls[t][0] * sx, 2), round(balls[t][1] * sy, 2)] for t in keep
               if {t - 2, t - 1, t} <= have]
    (out / "index.json").write_text(json.dumps({"size": [W, H], "orig": [vw, vh], "video": a.video, "samples": samples}))
    print(f"Done: {len(samples)} samples, {saved} frames → {out}")


if __name__ == "__main__":
    main()

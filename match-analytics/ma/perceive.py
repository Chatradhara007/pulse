"""One pass over a video: who is where, their body joints, and the ball. Input of shots.py.

    python -m ma.perceive match.mp4 --ball ball.pt --out work/perceive.npz [--calibration court.json]

Works at about 30 frames per second of video. People are found every 3rd frame and followed in
between; joints (ViTPose, Apache-2.0) and the ball (ball_model.py) are read on every frame.
"""
from __future__ import annotations

import argparse
import time
from pathlib import Path

import cv2
import numpy as np

from .court import COURT_L, COURT_W, Calibration
from .detector import Detector
from .looks import SIZE, look
from .view import Camera

POSE = "usyd-community/vitpose-base-simple"
MARGIN_M = 1.0            # feet this far outside the lines still count (they are measured from a box)
MIN_HEIGHT = 0.12         # without a calibration: players are taller than this share of the frame


class Pose:
    """boxes on one frame -> (N, 17, 3): x, y, score per joint (COCO order)."""

    def __init__(self, device: str):
        import torch
        from transformers import VitPoseForPoseEstimation
        self.torch, self.device = torch, device
        self.model = VitPoseForPoseEstimation.from_pretrained(POSE).to(device).eval()
        self.mean = torch.tensor([.485, .456, .406], device=device)[None, :, None, None]
        self.std = torch.tensor([.229, .224, .225], device=device)[None, :, None, None]

    def __call__(self, img, boxes: np.ndarray) -> np.ndarray:
        """img: (1, 3, H, W) RGB 0..1 on the device."""
        torch = self.torch
        if not len(boxes):
            return np.zeros((0, 17, 3), np.float32)
        from torchvision.ops import roi_align
        c, wh = (boxes[:, :2] + boxes[:, 2:]) / 2, boxes[:, 2:] - boxes[:, :2]
        h = np.maximum(wh[:, 1], wh[:, 0] * 4 / 3) * 1.25
        roi = np.c_[c[:, 0] - h * .375, c[:, 1] - h / 2, c[:, 0] + h * .375, c[:, 1] + h / 2].astype(np.float32)
        r = torch.from_numpy(np.c_[np.zeros(len(roi), np.float32), roi]).to(self.device)
        x = (roi_align(img, r, (256, 192), sampling_ratio=2, aligned=True) - self.mean) / self.std
        with torch.inference_mode(), torch.autocast(self.device.split(":")[0], enabled=self.device != "cpu"):
            heat = self.model(x).heatmaps.float()
        n, k, H, W = heat.shape
        s, i = heat.view(n, k, -1).max(-1)
        px, py = (i % W).float(), torch.div(i, W, rounding_mode="floor").float()
        # quarter-pixel shift toward the higher neighbour
        g = torch.nn.functional.pad(heat, (1, 1, 1, 1)).view(n, k, -1)
        j = (py + 1).long() * (W + 2) + (px + 1).long()
        at = lambda o: g.gather(-1, (j + o)[..., None])[..., 0]
        px += .25 * torch.sign(at(1) - at(-1)); py += .25 * torch.sign(at(W + 2) - at(-W - 2))
        out = torch.stack([(px + .5) / W, (py + .5) / H, s], -1).cpu().numpy()
        out[..., 0] = roi[:, None, 0] + out[..., 0] * (roi[:, None, 2] - roi[:, None, 0])
        out[..., 1] = roi[:, None, 1] + out[..., 1] * (roi[:, None, 3] - roi[:, None, 1])
        return out.astype(np.float32)


class Ball:
    """Three frames -> the ball in the last one: x, y, score."""

    def __init__(self, checkpoint: str, device: str):
        import torch
        from .ball_model import BallNet
        ck = torch.load(checkpoint, map_location=device)
        self.torch, self.device, (self.W, self.H) = torch, device, ck["size"]
        self.net = BallNet(width=ck.get("width", 32)).to(device).eval()
        self.net.load_state_dict(ck["model"])
        self.buf = []

    def fresh(self) -> "Ball":
        """The same network with its own memory of frames, for a second view."""
        import copy
        b = copy.copy(self); b.buf = []
        return b

    def __call__(self, frame: np.ndarray) -> tuple[float, float, float]:
        torch = self.torch
        h, w = frame.shape[:2]
        s = min(self.W / w, self.H / h)
        nw, nh = round(w * s), round(h * s)
        px, py = (self.W - nw) // 2, (self.H - nh) // 2
        img = np.zeros((self.H, self.W, 3), np.uint8)
        img[py:py + nh, px:px + nw] = cv2.resize(frame, (nw, nh), interpolation=cv2.INTER_AREA)
        self.buf = (self.buf + [img])[-3:]
        if len(self.buf) < 3:
            return 0., 0., 0.
        x = torch.from_numpy(np.stack(self.buf)).to(self.device).float().div(255).permute(0, 3, 1, 2).reshape(1, 9, self.H, self.W)
        with torch.inference_mode(), torch.autocast(self.device.split(":")[0], enabled=self.device != "cpu"):
            heat = torch.sigmoid(self.net(x).float())[0, 0]
        sc, i = heat.view(-1).max(0)
        cy, cx = divmod(int(i), self.W)
        y0, x0 = max(0, cy - 2), max(0, cx - 2)
        win = heat[y0:cy + 3, x0:cx + 3].cpu().numpy()
        t = win.sum() or 1
        by, bx = (win.sum(1) @ np.arange(y0, y0 + win.shape[0])) / t, (win.sum(0) @ np.arange(x0, x0 + win.shape[1])) / t
        return (bx - px) / s, (by - py) / s, float(sc)


class TwoLooks:
    """The whole picture, plus a closer look at the far half, where a wide camera shows the ball about a pixel wide."""

    def __init__(self, ball: Ball, far: tuple[int, int, int, int] | None, ignore=()):
        self.wide, self.close, self.far, self.ignore = ball, ball.fresh(), far, ignore

    def __call__(self, im: np.ndarray) -> tuple[float, float, float]:
        seen = [self.wide(im)]
        if self.far:
            x0, y0, x1, y1 = self.far
            x, y, s = self.close(im[y0:y1, x0:x1]); seen.append((x + x0, y + y0, s))
        seen = [b for b in seen if not any(x1 <= b[0] <= x2 and y1 <= b[1] <= y2 for x1, y1, x2, y2 in self.ignore)]      # logos, scoreboard
        return max(seen, key=lambda b: b[2], default=(0., 0., 0.))


class Follow:
    """Keeps an id per person from frame to frame and fills the frames without a detection."""

    def __init__(self, keep: int = 20):
        self.live, self.next, self.keep = {}, 0, keep      # id -> (frame, box, velocity)

    def update(self, f: int, boxes: np.ndarray) -> list[int]:
        cost = []
        for i, b in enumerate(boxes):
            for k, (g, p, v) in self.live.items():
                q, h = p + v * (f - g), b[3] - b[1]
                d = np.hypot((b[0] + b[2] - q[0] - q[2]) / 2, b[3] - q[3]) / h
                r = h / (p[3] - p[1])
                if d < .35 + .04 * (f - g) and .6 < r < 1.7:
                    cost.append((d, i, k))
        ids, used = [-1] * len(boxes), set()
        for d, i, k in sorted(cost):
            if ids[i] < 0 and k not in used:
                ids[i] = k; used.add(k)
        for i, b in enumerate(boxes):
            if ids[i] < 0:
                ids[i] = self.next; self.next += 1; v = np.zeros(4)
            else:
                g, p, v0 = self.live[ids[i]]; v = .5 * v0 + .5 * (b - p) / max(1, f - g)
            self.live[ids[i]] = (f, b, v)
        self.live = {k: t for k, t in self.live.items() if f - t[0] <= self.keep}
        return ids

    def guess(self, f: int, stale: int) -> tuple[list[int], np.ndarray]:
        k = [k for k, t in self.live.items() if f - t[0] <= stale]
        return k, np.array([self.live[i][1] + self.live[i][2] * (f - self.live[i][0]) for i in k]).reshape(-1, 4)


def run(video: str, ball: str, model: str, cal: Calibration | None, device: str = "0", start: float = 0, end: float | None = None,
        every: int = 3) -> dict:
    import torch
    dev = f"cuda:{device}" if torch.cuda.is_available() else "cpu"
    find, pose, see = Detector(model, device if dev != "cpu" else "cpu"), Pose(dev), Ball(ball, dev)
    cap = cv2.VideoCapture(str(video))
    fps, w, h = cap.get(cv2.CAP_PROP_FPS), int(cap.get(3)), int(cap.get(4))
    step, first = max(1, round(fps / 30)), int(start * fps)
    last = int(end * fps) if end else 10**12
    if cal:
        cal = cal.scaled(w, h)
        see = TwoLooks(see, Camera(cal).far_half(), cal.ignore)
    cap.set(cv2.CAP_PROP_POS_FRAMES, first)
    follow, balls, times, rows = Follow(), [], [], []
    f, n, t0 = first, 0, time.time()
    while f <= last and cap.grab():
        if (f - first) % step == 0:
            ok, im = cap.retrieve()
            if not ok:
                break
            balls.append(see(im)); times.append(f / fps)
            if n % every == 0:
                b = find(im)[:, :4]
                if len(b):
                    if cal:
                        xy = cal.to_court(np.c_[(b[:, 0] + b[:, 2]) / 2, b[:, 3]])
                        b = b[(np.abs(xy[:, 0] - COURT_W / 2) < COURT_W / 2 + MARGIN_M) & (np.abs(xy[:, 1] - COURT_L / 2) < COURT_L / 2 + MARGIN_M)]
                    else:
                        b = b[b[:, 3] - b[:, 1] > MIN_HEIGHT * h]
                b = b[np.argsort(b[:, 1] - b[:, 3])]
                keep = []
                for i in range(len(b)):                    # one box per person
                    lt, rb = np.maximum(b[i, :2], b[keep][:, :2]), np.minimum(b[i, 2:], b[keep][:, 2:])
                    inter = np.prod(np.clip(rb - lt, 0, None), 1)
                    if not len(keep) or (inter / np.prod(b[i, 2:] - b[i, :2])).max() < .6:
                        keep.append(i)
                b = b[keep]
                ids = follow.update(n, b)
            else:
                ids, b = follow.guess(n, every)
            g = torch.from_numpy(im).to(dev)[:, :, [2, 1, 0]].permute(2, 0, 1)[None].float().div(255)
            for k, box, p in zip(ids, b, pose(g, b)):
                c = look(im, p, box) if n % 10 == 0 else np.full(SIZE, np.nan)
                rows.append((n, k, *box, *p.reshape(-1), *c))
            n += 1
            if n % 1000 == 0:
                print(f"{n} frames, {n / (time.time() - t0):.0f} per second", flush=True)
        f += 1
    r = np.array(rows, np.float32).reshape(-1, 6 + 51 + SIZE)
    return {"t": np.array(times), "ball": np.array(balls, np.float32), "frame": r[:, 0].astype(int), "id": r[:, 1].astype(int),
            "box": r[:, 2:6], "kp": r[:, 6:57].reshape(-1, 17, 3), "look": r[:, 57:], "size": np.array([w, h]), "fps": np.array(fps / step)}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video"); ap.add_argument("--ball", required=True); ap.add_argument("--out", required=True)
    ap.add_argument("--model", default="yolo11m.pt"); ap.add_argument("--calibration"); ap.add_argument("--device", default="0")
    ap.add_argument("--start", type=float, default=0); ap.add_argument("--end", type=float)
    a = ap.parse_args(argv)
    d = run(a.video, a.ball, a.model, Calibration.load(a.calibration) if a.calibration else None, a.device, a.start, a.end)
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(a.out, **d)
    seen = d["ball"][:, 2] >= .5
    print(f"Done: {len(d['t'])} frames, ball seen in {100 * seen.mean():.0f}%, {len(d['frame']) / max(1, len(d['t'])):.1f} people per frame -> {a.out}")


if __name__ == "__main__":
    main()

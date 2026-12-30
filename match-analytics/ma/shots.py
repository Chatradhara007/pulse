"""Who hit the ball, when, and with which shot. Reads perceive.py's output.

A small network looks at one player at a time: the body's joints, and the ball relative to the body,
over about 2 seconds. For every frame it says how likely a hit is and which shot it is. It never sees
the picture, so a new court or shirt colour does not matter to it. Trained by tools/train_shots.py.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np

CLASSES = ["serve", "forehand", "backhand", "overhead", "other"]
LR = [0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15]      # joints after mirroring
N_FEATURES = 17 * 3 + 4 + 4 + 4
FPS = 30.0


def clean_ball(ball: np.ndarray, size, thr: float = 0.3, max_gap: int = 5) -> np.ndarray:
    """(T, 3) x, y, ok. Drops lone jumps, then bridges short gaps with a straight line."""
    b, ok = ball[:, :2].copy(), ball[:, 2] >= thr
    far = 0.09 * max(size)
    for i in np.flatnonzero(ok):
        near = [j for j in range(max(0, i - 3), min(len(b), i + 4)) if j != i and ok[j] and np.hypot(*(b[j] - b[i])) < far * abs(j - i)]
        if not near:
            ok[i] = False
    t = np.flatnonzero(ok)
    for i, j in zip(t[:-1], t[1:]):
        if 1 < j - i <= max_gap:
            w = np.arange(1, j - i)[:, None] / (j - i)
            b[i + 1:j] = b[i] * (1 - w) + b[j] * w
            ok[i + 1:j] = True
    return np.c_[np.where(ok[:, None], b, 0), ok]


def tracks(d: dict, min_len: int = 15) -> list[dict]:
    """One entry per followed person: frame numbers, joints, boxes, and the ball in the same frames."""
    ball, out = clean_ball(d["ball"], d["size"]), []
    for k in np.unique(d["id"]):
        m = d["id"] == k
        f = d["frame"][m]
        if len(f) < min_len:
            continue
        n = f[-1] - f[0] + 1
        kp, box, ok = np.zeros((n, 17, 3), np.float32), np.zeros((n, 4), np.float32), np.zeros(n, bool)
        kp[f - f[0]], box[f - f[0]], ok[f - f[0]] = d["kp"][m], d["box"][m], True
        for i in np.flatnonzero(~ok):                          # a missed detection: hold the last pose
            kp[i], box[i] = kp[i - 1], box[i - 1]
            kp[i, :, 2] *= .5
        out.append({"id": int(k), "f0": int(f[0]), "kp": kp, "box": box, "ball": ball[f[0]:f[0] + n]})
    return out


def features(kp: np.ndarray, box: np.ndarray, ball: np.ndarray) -> np.ndarray:
    """(T, N_FEATURES). Everything is relative to the player's hips and height."""
    T = len(kp)
    h = box[:, 3] - box[:, 1]
    k = min(31, T | 1)
    h = np.median(np.lib.stride_tricks.sliding_window_view(np.pad(h, k // 2, mode="edge"), k), -1)[:T, None]   # steady size
    hip = (kp[:, 11, :2] + kp[:, 12, :2]) / 2
    j = (kp[:, :, :2] - hip[:, None]) / h[:, None]
    ok = ball[:, 2:3]
    b = np.clip((ball[:, :2] - hip) / h, -4, 4) * ok
    v = np.zeros((T, 2)); both = (ok[1:] * ok[:-1])
    v[1:] = np.clip((ball[1:, :2] - ball[:-1, :2]) / h[1:], -1, 1) * both
    wrist = np.stack([np.hypot(*(ball[:, :2] - kp[:, i, :2]).T) / h[:, 0] for i in (9, 10)], -1)
    wrist = np.exp(-2 * np.clip(wrist, 0, 4)) * ok
    move = np.zeros((T, 2)); move[2:] = np.clip((hip[2:] - hip[:-2]) / h[2:], -1, 1)
    near = np.exp(-np.hypot(*b.T))[:, None] * ok
    dist = (np.hypot(*b.T) < 1)[:, None] * ok
    return np.concatenate([j.reshape(T, -1), kp[:, :, 2], b, ok, near, v * 4, wrist, move * 4, dist, np.ones((T, 1))], 1).astype(np.float32)


def build(width: int = 96, drop: float = 0.3):
    import torch
    from torch import nn

    class Block(nn.Module):
        def __init__(self, c, dil):
            super().__init__()
            self.net = nn.Sequential(nn.Conv1d(c, c, 3, padding=dil, dilation=dil), nn.GroupNorm(8, c), nn.GELU(), nn.Dropout(drop),
                                     nn.Conv1d(c, c, 1), nn.GroupNorm(8, c))

        def forward(self, x):
            return torch.nn.functional.gelu(x + self.net(x))

    return nn.Sequential(nn.Conv1d(N_FEATURES, width, 5, padding=2), nn.GELU(), nn.Dropout(drop),
                         *[Block(width, d) for d in (1, 2, 4, 8, 4, 2, 1)], nn.Conv1d(width, 1 + len(CLASSES), 1))


class ShotModel:
    def __init__(self, path: str | Path, device: str = "cpu"):
        import torch
        ck = torch.load(path, map_location=device, weights_only=True)
        self.torch, self.device, self.threshold = torch, device, float(ck["threshold"])
        self.nets = []
        for sd in ck["models"]:
            n = build(ck["width"]).to(device).eval(); n.load_state_dict(sd); self.nets.append(n)

    def scores(self, tr: dict) -> tuple[np.ndarray, np.ndarray]:
        x = self.torch.from_numpy(features(tr["kp"], tr["box"], tr["ball"]).T[None]).to(self.device)
        with self.torch.inference_mode():
            y = [n(x)[0] for n in self.nets]
        hit = self.torch.stack([self.torch.sigmoid(o[0]) for o in y]).mean(0).cpu().numpy()
        cls = self.torch.stack([self.torch.softmax(o[1:], 0) for o in y]).mean(0).cpu().numpy()
        return hit, cls


def pick(scored: list[tuple[dict, np.ndarray, np.ndarray]], thr: float, gap: int = 12) -> list[dict]:
    """Highest score first; no two hits within `gap` frames, whoever hits them (one ball, one hit)."""
    c = []
    for i, (tr, hit, _) in enumerate(scored):
        p = np.pad(hit, 1)
        c += [(hit[t], i, t) for t in np.flatnonzero((hit >= thr) & (hit >= p[:-2]) & (hit >= p[2:]))]
    out: list[dict] = []
    for s, i, t in sorted(c, reverse=True):
        tr, _, cls = scored[i]
        f = tr["f0"] + t
        if all(abs(f - o["frame"]) >= gap for o in out):
            p = cls[:, max(0, t - 2):t + 3].mean(1)[:4]
            p = p / p.sum()                                    # "other" in the labels is a mixed bag; always name a real shot
            out.append({"frame": int(f), "id": tr["id"], "score": round(float(s), 3), "shot": CLASSES[int(p.argmax())], "sure": round(float(p.max()), 3), "serve": round(float(p[0]), 3),
                        "foot": [float((tr["box"][t, 0] + tr["box"][t, 2]) / 2), float(tr["box"][t, 3])]})
    return sorted(out, key=lambda o: o["frame"])


def find(d: dict, model: ShotModel, thr: float | None = None) -> list[dict]:
    return pick([(tr, *model.scores(tr)) for tr in tracks(d)], thr if thr is not None else model.threshold)

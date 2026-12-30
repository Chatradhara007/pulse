"""What a player wears, as numbers: average colour of hair, shirt, shorts, legs and shoes.

Used only to keep players apart inside one recording. Not a face or body identity: it is worthless
once people change clothes, and it is never stored outside the match's work folder.
"""
from __future__ import annotations

import argparse
import cv2
import numpy as np

PARTS = {                                   # joints to average between, patch size as a share of body height
    "hair": ((0, 1, 2, 3, 4), .035), "shirt": ((5, 6, 11, 12), .07), "sleeve_l": ((5, 7), .03), "sleeve_r": ((6, 8), .03),
    "shorts": ((11, 12, 13, 14), .045), "leg": ((13, 14, 15, 16), .025), "shoe_l": ((15,), .03), "shoe_r": ((16,), .03)}
SIZE = len(PARTS) * 3


def look(im: np.ndarray, kp: np.ndarray, box: np.ndarray) -> np.ndarray:
    """(8 parts * Lab). NaN where the joints are not seen."""
    h, out = box[3] - box[1], np.full((len(PARTS), 3), np.nan, np.float32)
    for i, (js, s) in enumerate(PARTS.values()):
        k = kp[list(js)]
        if k[:, 2].min() < .35:
            continue
        x, y = k[:, 0].mean(), k[:, 1].mean() - (.05 * h if i == 0 else 0)
        r = max(1, s * h)
        p = im[max(0, int(y - r)):int(y + r) + 1, max(0, int(x - r)):int(x + r) + 1]
        if p.size:
            out[i] = np.median(cv2.cvtColor(p, cv2.COLOR_BGR2LAB).reshape(-1, 3), 0)
    return out.reshape(-1)


def add(video: str, npz: str, every: int = 10) -> None:
    """For recordings that were watched before colours were read at the same time."""
    d = dict(np.load(npz))
    cap = cv2.VideoCapture(video); fps = cap.get(5)
    want = {round(t * fps): n for n, t in enumerate(d["t"]) if n % every == 0}
    L = np.full((len(d["frame"]), SIZE), np.nan, np.float32)
    at = {}
    for i, n in enumerate(d["frame"]):
        at.setdefault(int(n), []).append(i)
    first, last = min(want), max(want)
    cap.set(1, first)
    for f in range(first, last + 1):
        if not cap.grab():
            break
        if f in want and want[f] in at:
            _, im = cap.retrieve()
            for i in at[want[f]]:
                L[i] = look(im, d["kp"][i], d["box"][i])
    d["look"] = L
    np.savez_compressed(npz, **d)
    print("colours added:", npz, f"{np.isfinite(L[:, 3]).sum()} samples")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("video"); ap.add_argument("npz"); a = ap.parse_args()
    add(a.video, a.npz)

"""The same four people from the first ball to the last.

perceive.py follows people for as long as it can see them. Here those pieces are joined into four
players. A piece is joined by where the player was last seen, how fast they could have moved, and what
they wear. Changes of ends are found because both pairs cross over between rallies.
Every join has a margin (how much better than the next best). Small margins are listed as `doubts`,
so a person can check a few photos instead of trusting the machine blindly.
"""
from __future__ import annotations

import numpy as np

from .court import COURT_L, COURT_W, NET_Y, Calibration
from .view import Camera

RUN = 7.0                 # m/s, faster than a player covers ground on a padel court
LOOK_W = np.repeat([.6, 1.5, .8, .8, 1.2, .6, .8, .8], 3) * np.tile([.5, 1, 1], 8)      # brightness changes with the lights


def positions(d: dict, cal: Calibration) -> np.ndarray:
    """Court metres for every person-frame: between the ankles when seen, else the bottom of the box.
    Feet below the picture: from the hips, shoulders or head (see below_picture)."""
    k, b = d["kp"], d["box"]
    ok = k[:, 15:17, 2].min(1) > .5
    foot = np.c_[(b[:, 0] + b[:, 2]) / 2, b[:, 3]]
    ank = k[:, 15:17, :2].mean(1)
    ank[:, 1] = np.maximum(ank[:, 1] + .03 * (b[:, 3] - b[:, 1]), 0)
    c = cal.scaled(*map(int, d["size"]))
    return below_picture(d, Camera(c), c.to_court(np.where(ok[:, None], ank, foot)), ok)


def cut_off(d: dict) -> np.ndarray:
    """Person-frames whose feet are below the picture."""
    return d["box"][:, 3] >= d["size"][1] * .994


def below_picture(d: dict, cam: Camera, xy: np.ndarray, ok: np.ndarray) -> np.ndarray:
    """Near a wide camera the feet leave the picture first. Hips, shoulders and head are at much the same height all match:
    that height is learned from the frames where the feet are seen, and then gives the place on the floor."""
    cut, k = cut_off(d), d["kp"]
    if not cam.ok or not cut.any():
        return xy
    out, todo = xy.copy(), cut.copy()
    for joints, usual in (((11, 12), .85), ((5, 6), 1.3), (None, 1.65)):     # hips, then shoulders, then top of the head
        if joints:
            mid, seen = k[:, joints, :2].mean(1), k[:, joints, 2].min(1) > .5
        else:
            mid, seen = np.c_[d["box"][:, [0, 2]].mean(1), d["box"][:, 1]], np.ones(len(k), bool)
        seen &= mid[:, 1] < d["size"][1] * .98
        height, learn = usual, np.flatnonzero(ok & seen & ~cut & (xy[:, 1] < NET_Y))
        if len(learn) >= 100:
            zs = np.arange(usual - .35, usual + .4, .05)
            err = [np.nanmedian(np.abs(cam.floor(mid[learn], z)[:, 1] - xy[learn, 1])) for z in zs]
            height = float(zs[int(np.argmin(err))])
        i = np.flatnonzero(todo & seen)
        p = cam.floor(mid[i], height); good = np.isfinite(p).all(1)
        i, p = i[good], p[good]
        out[i, 0] = np.clip(p[:, 0], 0, COURT_W)
        out[i, 1] = np.clip(np.minimum(p[:, 1], xy[i, 1]), 0, None)           # never nearer the net than the edge of the picture
        todo[i] = False
    return out


def bystander(xy: np.ndarray, sec: float) -> bool:
    """Someone at the side wall who hardly moves for a long time: referee, coach or spectator behind the mesh."""
    x = np.median(xy[:, 0])
    spread = np.subtract(*np.percentile(xy, [90, 10], axis=0))
    return bool(sec >= 5 and (x < .4 or x > COURT_W - .4) and np.hypot(*spread) < .8)


def differ(a: np.ndarray, b: np.ndarray) -> float:
    """How different two outfits are; about 0-1 for the same person, NaN if nothing can be compared."""
    m = np.isfinite(a) & np.isfinite(b)
    return float(np.sqrt((((a - b)[m] / 12 * LOOK_W[m]) ** 2).sum() / LOOK_W[m].sum())) if m.sum() >= 6 else np.nan


def pieces(d: dict, xy: np.ndarray, min_len: int = 10) -> list[dict]:
    out = []
    look = d.get("look", np.full((len(d["frame"]), 24), np.nan))
    for k in np.unique(d["id"]):
        i = np.flatnonzero(d["id"] == k)
        # one piece never crosses the net: a jump there means the follower changed person
        end = xy[i, 1] > NET_Y
        far = np.convolve(end, np.ones(9) / 9, "same") > .5
        for part in np.split(i, np.flatnonzero(np.diff(far.astype(int))) + 1):
            if len(part) < min_len:
                continue
            on = np.mean((np.abs(xy[part, 0] - COURT_W / 2) < COURT_W / 2 + .4) & (np.abs(xy[part, 1] - COURT_L / 2) < COURT_L / 2 + .6))
            if on < .5 or bystander(xy[part], len(part) / float(d["fps"])):
                continue
            with np.errstate(all="ignore"):
                import warnings
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore"); lk = np.nanmedian(look[part], 0)
            f = d["frame"][part]
            out.append({"rows": part, "f0": int(f[0]), "f1": int(f[-1]), "a": np.median(xy[part[:5]], 0), "b": np.median(xy[part[-5:]], 0),
                        "far": bool(np.mean(xy[part, 1] > NET_Y) > .5), "look": lk})
    return sorted(out, key=lambda p: p["f0"])


def join(d: dict, cal: Calibration) -> dict:
    """-> {"player": 0-3 or -1 per person-frame, "xy", "doubts", "swaps": frames where the pairs changed ends}

    Decided over the whole match, not piece by piece:
    1. which pair is at which end, second by second (outfits of everyone at that end; pairs rarely change ends);
    2. inside each pair, who is who: two people seen together are different, a short gap is the same person,
       outfits, and the side of the court they play on. The best overall answer wins.
    """
    xy, fps, T = positions(d, cal), float(d["fps"]), len(d["t"])
    P = _two_per_end(pieces(d, xy), T)
    if len([p for p in P if not p["far"]]) < 2 or len([p for p in P if p["far"]]) < 2:
        raise ValueError("Two players at each end were never seen in this recording.")
    for p in P:
        x = xy[p["rows"], 0]
        p["side"] = float(np.clip((np.median(COURT_W - x if p["far"] else x) - COURT_W / 2) / 2.5, -1, 1))
        p["sec"] = (p["f1"] - p["f0"]) / fps
    near_a = _ends(P, T, fps)
    who, doubts = {}, []
    for pair in (0, 1):
        Q = [p for p in P if (near_a[(p["f0"] + p["f1"]) // 2] != p["far"]) == (pair == 0)]
        s, margin = _partners(Q, fps)
        for p, k, m in zip(Q, s, margin):
            who[id(p)] = 2 * pair + int(k > 0)
            if m < 1.0 and p["sec"] > 1:
                doubts.append({"player": 2 * pair + int(k > 0), "from": p["f0"], "to": p["f1"], "margin": round(float(m), 2)})
    player = np.full(len(d["frame"]), -1)
    for p in P:
        player[p["rows"]] = who[id(p)]
    return {"player": player, "xy": xy, "doubts": doubts, "swaps": (np.flatnonzero(np.diff(near_a.astype(int))) + 1).tolist(), "near_pair_a": near_a}


def _two_per_end(P: list[dict], T: int) -> list[dict]:
    """Ball kids, umpires and reflections: at each end only the two longest-followed people count at a time."""
    used, keep = np.zeros((2, T), int), []
    for p in sorted(P, key=lambda p: p["f0"] - p["f1"]):
        u = used[int(p["far"]), p["f0"]:p["f1"] + 1]
        if (u >= 2).mean() < .3:
            u += 1; keep.append(p)
    return sorted(keep, key=lambda p: p["f0"])


def _ends(P: list[dict], T: int, fps: float, change_cost: float = 12.0) -> np.ndarray:
    """True where the pair that started near the camera is near it."""
    n = int(np.ceil(T / fps)) + 1
    near_a = np.ones(n, bool)
    span = [(int(p["f0"] / fps), int(p["f1"] / fps) + 1) for p in P]
    first = min(60, n)
    in_first = [a < first for a, _ in span]
    for it in range(8):
        mean = []
        for pair in (True, False):
            v, w = [], []
            for p, (a, b), f in zip(P, span, in_first):
                if (it or f) and (near_a[(a + b - 1) // 2] != p["far"]) == pair:
                    v.append(p["look"]); w.append(p["sec"])
            v, w = np.array(v), np.array(w)[:, None] * np.isfinite(v)
            mean.append(np.nansum(np.nan_to_num(v) * w, 0) / np.maximum(w.sum(0), 1e-9))
        gain = np.zeros(n)                                            # evidence each second that pair A is near
        for p, (a, b) in zip(P, span):
            e = differ(p["look"], mean[1]) - differ(p["look"], mean[0])
            if np.isfinite(e):
                gain[a:b] += np.clip(e, -1, 1) * (-1 if p["far"] else 1)
        c, back = np.zeros(2), np.zeros((n, 2), int)                  # best path with few changes
        for t in range(n):
            for_state = []
            for k in (0, 1):
                stay, swap = c[k], c[1 - k] - change_cost
                back[t, k] = k if stay >= swap else 1 - k
                for_state.append(max(stay, swap) + (gain[t] if k == 0 else -gain[t]) / 2)
            c = np.array(for_state)
        k = int(c.argmax()); new = np.ones(n, bool)
        for t in range(n - 1, -1, -1):
            new[t] = k == 0; k = back[t, k]
        if not new[0]:
            new = ~new
        if it and (new == near_a).all():
            break
        near_a = new
    return near_a[np.minimum((np.arange(T) / fps).astype(int), n - 1)]


def _partners(Q: list[dict], fps: float) -> tuple[np.ndarray, np.ndarray]:
    """+1 / -1 per piece (+1 plays more on the right), and how much worse the other answer would be."""
    n = len(Q)
    if not n:
        return np.zeros(0), np.zeros(0)
    L = np.array([p["look"] for p in Q]); Z = np.zeros_like(L)
    for far in (False, True):                                          # front and back views, light: compared within one end
        m = np.array([p["far"] == far for p in Q])
        if m.sum() > 2:
            w = np.array([p["sec"] for p in Q])[m, None] * np.isfinite(L[m])
            mu = (np.nan_to_num(L[m]) * w).sum(0) / np.maximum(w.sum(0), 1e-9)
            sd = np.sqrt((np.nan_to_num(L[m] - mu) ** 2 * w).sum(0) / np.maximum(w.sum(0), 1e-9)) + 4
            Z[m] = np.nan_to_num(np.clip((L[m] - mu) / sd, -2.5, 2.5))
    # which colours really separate the partners: those that differ whenever both are seen together
    W, D = np.zeros((n, n)), []
    for i in range(n):
        for j in range(i):
            o = (min(Q[i]["f1"], Q[j]["f1"]) - max(Q[i]["f0"], Q[j]["f0"])) / fps
            if o > .4:
                W[i, j] -= 6 * min(o, 5)
                if o > 1.5 and Q[i]["far"] == Q[j]["far"]:
                    v = Z[i] - Z[j]; D.append((min(o, 10), v))
            elif Q[i]["far"] == Q[j]["far"]:
                a, b = (Q[i], Q[j]) if Q[i]["f0"] < Q[j]["f0"] else (Q[j], Q[i])
                gap = max(b["f0"] - a["f1"], 1) / fps
                if gap < 3:
                    W[i, j] += 4 * (np.exp(-np.hypot(*(a["b"] - b["a"])) / (.8 + 2 * gap)) - .35) * np.exp(-gap / 1.5)
    if D:
        C = sum(w * np.outer(v, v) for w, v in D) / sum(w for w, _ in D)
        val, vec = np.linalg.eigh(C)
        val = np.maximum(val, 1e-9)                                 # few comparisons: rounding can go below zero
        z = Z @ vec[:, -3:] * np.sqrt(val[-3:] / val[-1]) / np.sqrt(val[-1]) * 2       # the 3 strongest differences
    else:
        z = np.zeros((n, 1))
    sec = np.array([min(p["sec"], 20) for p in Q]); side = np.array([p["side"] for p in Q])
    amt = np.sqrt(np.minimum.outer(sec, sec)) / 4
    same_end = np.equal.outer([p["far"] for p in Q], [p["far"] for p in Q])
    W += np.tril(np.clip(z @ z.T, -2, 2) * amt * np.where(same_end, .5, .3) + .7 * np.outer(side, side) * amt, -1)
    W = W + W.T
    rng, best = np.random.default_rng(0), (-np.inf, None)
    for start in range(40):
        s = np.sign(side + 1e-6) if start == 0 else rng.choice([-1., 1.], n)
        while True:                                                    # turn over one piece, or two that overlap, while it helps
            g = -2 * s * (W @ s)
            G = g[:, None] + g[None, :] + 4 * W * np.outer(s, s)
            np.fill_diagonal(G, g)
            i, j = np.unravel_index(G.argmax(), G.shape)
            if not G[i, j] > 1e-9:
                break
            s[i] *= -1
            if i != j:
                s[j] *= -1
        v = s @ W @ s / 2
        if v > best[0]:
            best = (v, s.copy())
    s = best[1]
    if (s * side * sec).sum() < 0:
        s = -s
    g = 2 * s * (W @ s)                                                # cost of turning this piece over, alone or with a partner piece
    G = g[:, None] + g[None, :] - 4 * W * np.outer(s, s); np.fill_diagonal(G, g)
    return s, G.min(1)

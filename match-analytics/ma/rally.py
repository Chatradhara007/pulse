"""Shots of each point, from the scorer's points and the rules of padel. Used when points.csv says who serves.

One shot at a time, the model misses many of the far pair's shots. But the score says when each point ended and which
pair served, and padel fixes the rest: one player serves a whole game, on even points from the right, with the receiver
diagonally opposite at the back; after the serve the pairs hit in turn. So: find the serve from where people stand, then
choose the best sequence of shots, using the shot model's scores even where they are below its normal threshold.
"""
from __future__ import annotations

import numpy as np

from .analyse import paths
from .court import COURT_L, COURT_W, NET_Y
from .shots import CLASSES, FPS, tracks

FLOOR, BASE, SAME_SIDE = .02, 1.6, 2.6      # weakest score looked at; log-odds given to every shot; cost of one pair hitting twice in a row


def logit(p):
    p = np.clip(p, 1e-4, 1 - 1e-4)
    return np.log(p / (1 - p))


def candidates(d: dict, joined: dict, scored: list) -> list[dict]:
    """Every small peak of the hit score of one of the four players, in time order."""
    at = {(int(i), int(f)): (int(p), bool(xy[1] > NET_Y)) for i, f, p, xy in zip(d["id"], d["frame"], joined["player"], joined["xy"])}
    out = []
    for tr, hit, cls in scored:
        p = np.pad(hit, 1)
        for t in np.flatnonzero((hit >= FLOOR) & (hit >= p[:-2]) & (hit >= p[2:])):
            who, far = at.get((tr["id"], tr["f0"] + int(t)), (-1, False))
            if who >= 0:
                q = cls[:, max(0, t - 2):t + 3].mean(1)[:4]
                out.append({"frame": int(tr["f0"] + t), "far": far, "player": who, "id": int(tr["id"]), "score": float(hit[t]), "cls": q / q.sum()})
    return sorted(out, key=lambda c: c["frame"])


def best_path(C: list[dict], lo: int = 9, hi: int = 100) -> list[dict]:
    """The most likely sequence. A gap of lo..hi frames between shots is normal, a longer one costs, over 8 s is not allowed."""
    if not C:
        return []
    v = np.array([logit(c["score"]) + BASE for c in C]); f = np.array([c["frame"] for c in C]); s = np.array([c["far"] for c in C])
    serve = np.array([c["cls"][0] for c in C])
    B, back = v + 1.5 * serve, np.full(len(C), -1)
    for i in range(1, len(C)):
        g = f[i] - f[:i]; same = s[:i] == s[i]
        t = B[:i] + v[i] - np.where(same, SAME_SIDE + np.maximum(0, 30 - g) * .15, np.maximum(0, 14 - g) * .15) - np.maximum(0, g - hi) * .04 - 1.5 * serve[i]
        t = np.where((g >= lo) & (g <= 240), t, -1e9); k = int(t.argmax())
        if t[k] > B[i]:
            B[i], back[i] = t[k], k
    i, out = int(B.argmax()), []
    if B[i] <= 0:
        return []
    while i >= 0:
        out.append(C[i]); i = back[i]
    return out[::-1]


def stance(P: np.ndarray, k: int, even: bool) -> np.ndarray:
    """0..1 per frame: does player k stand as if about to serve from this side, with a receiver diagonally opposite?"""
    own = P.copy(); far = np.nan_to_num(P[:, :, 1]) > NET_Y; own[far] = [COURT_W, COURT_L] - own[far]
    depth, x = NET_Y - own[:, :, 1], own[:, :, 0] if even else COURT_W - own[:, :, 0]
    inside = lambda v, lo, hi, w: 1 / (1 + np.exp(-(v - lo) / w)) / (1 + np.exp((v - hi) / w))
    speed = np.r_[0, np.hypot(*np.diff(P[k], axis=0).T)] * FPS
    me = inside(x[k], 5., 9.9, .25) * inside(depth[k], 6.3, 8.8, .25) * inside(speed, -9, 1.6, .3)
    rec = [np.nan_to_num(inside(x[q], 4.8, 10.2, .3) * inside(depth[q], 6.2, 10.5, .4)) for q in range(4) if q // 2 != k // 2]
    return np.nan_to_num(me) * np.max(rec, 0)


def serves(P: np.ndarray, windows: list[tuple[int, int]], pair: tuple[int, int]) -> tuple[int, list[int | None]]:
    """One game: which of the two serves, and the frame where the last serve stance of each point ends (None: not seen)."""
    best = (-1, 0, [])
    for k in pair:
        ends = []
        for n, (a, b) in enumerate(windows):
            m = np.convolve(stance(P[:, a:b], k, n % 2 == 0), np.ones(9) / 9, "same") > .45
            e = np.flatnonzero(np.diff(np.r_[0, m.astype(int), 0]))
            st = [(x, y) for x, y in zip(e[::2], e[1::2]) if y - x >= 18 and y < b - a - FPS]
            st = [q for q in st if q[1] - q[0] >= 45] or st                 # a real wait before a short pause
            ends.append(a + int(st[-1][1]) if st else None)
        n = sum(e is not None for e in ends)
        if n > best[0]:
            best = (n, k, ends)
    return best[1], best[2]


def sequence(C: list[dict], k: int, stood: int, end: float, far: bool) -> list[dict]:
    """Shots of one point: a hit of the server near the end of the stance (or a second serve soon after), then the best path."""
    S = [c for c in C if c["player"] == k and c["far"] == far and stood - 45 <= c["frame"] <= min(stood + 210, end)]
    S.append({"frame": int(stood), "far": far, "player": k, "id": -1, "score": FLOOR, "cls": np.full(4, .25)})      # the model saw no hit, but there was a serve
    best = None
    for s in S:
        f, H, v = s["frame"], [s], 0.
        p = best_path([{**s, "score": .9999}] + [c for c in C if f + 15 <= c["frame"] <= end])
        if len(p) > 1 and p[0]["frame"] == f:
            H = [s] + p[1:]
            v = sum(logit(h["score"]) + BASE for h in H[1:]) - .08 * max(0, H[1]["frame"] - f - 60)                   # the return comes within 2 s
            v -= sum(SAME_SIDE * (a["far"] == b["far"]) + .04 * max(0, b["frame"] - a["frame"] - 100) for a, b in zip(H, H[1:]))
        v += .35 * logit(s["score"]) + 2 * s["cls"][0] - .03 * max(0, f - stood - 20) - .03 * max(0, stood - f - 10)
        if best is None or v > best[0]:
            best = (v, H)
    return best[1]


def find(d: dict, joined: dict, model, points: list[tuple[float, str]], servers: list[str]) -> list[dict]:
    """Same output as shots.find. points: (second the point ended, winner); servers: "A" or "B", the pair that served it."""
    P, T = paths(d, joined), len(d["t"])
    C = candidates(d, joined, [(tr, *model.scores(tr)) for tr in tracks(d)])
    end = [e * FPS for e, _ in points]
    # shortcut: a new game is seen when the serving pair changes, so points of a tie-break are not split right; add a game column if tie-breaks matter
    start = [i for i in range(len(points)) if not i or servers[i] != servers[i - 1]]
    out = []
    for g0, g1 in zip(start, start[1:] + [len(points)]):
        A = servers[g0] == "A"
        win = [(int(max(end[i - 1] + FPS if i else 0, end[i] - 75 * FPS, 0)), int(min(end[i], T))) for i in range(g0, g1)]
        near_a = np.mean(np.concatenate([joined["near_pair_a"][a:b] for a, b in win])) > .5
        k, stood = serves(P, win, (0, 1) if A else (2, 3))
        for (a, b), s in zip(win, stood):
            H = best_path([c for c in C if a <= c["frame"] <= b]) if s is None else sequence(C, k, s, b, near_a != A)
            for i, h in enumerate(H):
                q = h["cls"].copy(); q[0] = 0 if i else 1 + q[0]                   # only the first shot of a point is a serve
                out.append({"frame": h["frame"], "id": h["id"], "player": h["player"], "score": round(h["score"], 3), "shot": CLASSES[int(q.argmax())],
                            "sure": round(float(h["cls"].max()), 3), "serve": float(i == 0)})
    seen = {}                                                                   # a serve the model did not see: the player's nearest picture
    for h in out:
        if h["id"] < 0:
            seen = seen or {(int(p), int(f)): int(i) for p, f, i in zip(joined["player"], d["frame"], d["id"])}
            near = [(abs(q), h["frame"] + q) for q in range(-5, 6) if (h["player"], h["frame"] + q) in seen]
            if near:
                h["frame"] = min(near)[1]; h["id"] = seen[h["player"], h["frame"]]
    return [h for h in out if h["id"] >= 0]

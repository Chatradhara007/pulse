"""Movement statistics from the players' court positions.

Positions come in as one row per analysed frame and one column per slot,
in metres, NaN where the player wasn't seen. Everything here is plain numpy.
"""
from __future__ import annotations

import numpy as np

from .court import COURT_L, COURT_W, NET_Y
from .settings import config

_C = config()
_M = _C["movement"]
MAX_GAP_S = _M["max_gap_s"]                              # fill gaps up to this long by straight-line interpolation
MAX_STEP_SPEED = _C["tracking"]["max_step_speed_ms"]     # m/s: faster steps are tracking noise, not running
NET_ZONE = _C["zones"]["net_max_m"]                      # metres from the net: "at the net"
BACK_ZONE = _C["zones"]["transition_max_m"]              # beyond this: "at the back"
SIDE_BY_SIDE = _M["side_by_side_max_stagger_m"]
HEAT_BIN = 0.5           # metres per heatmap cell (a drawing choice, not a threshold)


def fill_gaps(t: np.ndarray, v: np.ndarray, max_gap: float = MAX_GAP_S) -> np.ndarray:
    """Linear interpolation across short gaps only; long gaps stay NaN."""
    v = v.copy()
    ok = ~np.isnan(v)
    if ok.sum() < 2:
        return v
    idx = np.flatnonzero(ok)
    for a, b in zip(idx[:-1], idx[1:]):
        if b - a > 1 and t[b] - t[a] <= max_gap:
            v[a + 1:b] = np.interp(t[a + 1:b], [t[a], t[b]], [v[a], v[b]])
    return v


def smooth(v: np.ndarray, k: int = 5) -> np.ndarray:
    """Rolling median (k samples) that ignores NaN and keeps NaN where there's no data."""
    out = np.full_like(v, np.nan)
    h = k // 2
    for i in range(len(v)):
        if np.isnan(v[i]):
            continue
        w = v[max(0, i - h): i + h + 1]
        out[i] = np.nanmedian(w)
    return out


def average(t: np.ndarray, v: np.ndarray, window_s: float = 0.6) -> np.ndarray:
    """Moving average over ~window_s seconds, ignoring NaN. Far-end players are only a few
    pixels tall, so a pixel of detector jitter is ~10 cm; averaging removes that wobble,
    which would otherwise count as running."""
    if len(t) < 2:
        return v
    k = max(1, int(round(window_s / np.median(np.diff(t)))))
    ok = ~np.isnan(v)
    num = np.convolve(np.where(ok, v, 0.0), np.ones(k), mode="same")
    den = np.convolve(ok.astype(float), np.ones(k), mode="same")
    out = np.where(den > 0, num / np.maximum(den, 1e-9), np.nan)
    out[~ok] = np.nan
    return out


def clean(t: np.ndarray, x: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Fill short gaps, remove spikes (median), then smooth the wobble (moving average)."""
    return average(t, smooth(fill_gaps(t, x))), average(t, smooth(fill_gaps(t, y)))


def speeds(t: np.ndarray, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Speed (m/s) at each sample; NaN where unknown or implausible."""
    s = np.full(len(t), np.nan)
    if len(t) < 2:
        return s
    d = np.hypot(np.diff(x), np.diff(y)) / np.maximum(np.diff(t), 1e-6)
    d[d > MAX_STEP_SPEED] = np.nan
    s[1:] = d
    return s


def distance(t: np.ndarray, x: np.ndarray, y: np.ndarray) -> float:
    s = speeds(t, x, y)
    dt = np.r_[0, np.diff(t)]
    return float(np.nansum(s * dt))


def zones(y: np.ndarray) -> dict[str, float]:
    """Share of seen time at the net, mid-court and back (from that player's own net)."""
    d = np.abs(y[~np.isnan(y)] - NET_Y)
    if not len(d):
        return {"net": 0.0, "mid": 0.0, "back": 0.0}
    return {
        "net": float(np.mean(d < NET_ZONE)),
        "mid": float(np.mean((d >= NET_ZONE) & (d < BACK_ZONE))),
        "back": float(np.mean(d >= BACK_ZONE)),
    }


def own_side(x: np.ndarray, end: str) -> np.ndarray:
    """'left'/'right' from the player's own view, facing the net.
    Near players face away from the camera (their left = camera left);
    far players face the camera (their left = camera right)."""
    left = x < COURT_W / 2 if end == "near" else x > COURT_W / 2
    return np.where(np.isnan(x), "", np.where(left, "left", "right"))


def heatmap(x: np.ndarray, y: np.ndarray, flip_to_near: bool = False) -> np.ndarray:
    """Time share per 0.5 m cell over one half of the court, seen from behind that player.
    Rows: distance from the net (0 = at the net); columns: their left → right."""
    ok = ~(np.isnan(x) | np.isnan(y))
    xs, ys = x[ok], y[ok]
    if flip_to_near:                       # far half: mirror so it reads from the player's side
        xs, ys = COURT_W - xs, COURT_L - ys
    d = NET_Y - ys                         # metres from the net, own half
    cols, rows = int(COURT_W / HEAT_BIN), int(NET_Y / HEAT_BIN)
    g, _, _ = np.histogram2d(np.clip(d, 0, NET_Y - 1e-6), np.clip(xs, 0, COURT_W - 1e-6),
                             bins=[rows, cols], range=[[0, NET_Y], [0, COURT_W]])
    return g / max(1, ok.sum())


def rallies(t: np.ndarray, activity: np.ndarray, start: float = _M["rally_start_ms"],
            stop: float = _M["rally_stop_ms"], min_len: float = _M["rally_min_s"],
            merge_gap: float = _M["rally_merge_gap_s"]) -> list[tuple[float, float]]:
    """Points in play, from how fast the players move (hysteresis on average speed).
    Between points players walk; during a rally they run. An estimate until the
    ball tracker exists; the score timeline from PULSE can confirm the count."""
    a = activity.copy()
    a[np.isnan(a)] = 0
    # 1-second moving average
    if len(t) > 1:
        fps = 1 / np.median(np.diff(t))
        k = max(1, int(round(fps)))
        a = np.convolve(a, np.ones(k) / k, mode="same")
    segs: list[list[float]] = []
    on = False
    for ti, ai in zip(t, a):
        if not on and ai >= start:
            on, s0 = True, ti
        elif on and ai < stop:
            on = False
            segs.append([s0, ti])
    if on:
        segs.append([s0, t[-1]])
    merged: list[list[float]] = []
    for s in segs:
        if merged and s[0] - merged[-1][1] <= merge_gap:
            merged[-1][1] = s[1]
        else:
            merged.append(s)
    return [(round(a_, 2), round(b_, 2)) for a_, b_ in merged if b_ - a_ >= min_len]


def partner_spacing(xa: np.ndarray, ya: np.ndarray, xb: np.ndarray, yb: np.ndarray) -> dict[str, float | None]:
    """How a pair stands: average gap, and how staggered (one up, one back) they are."""
    ok = ~(np.isnan(xa) | np.isnan(ya) | np.isnan(xb) | np.isnan(yb))
    if ok.sum() < 5:
        return {"gap_m": None, "stagger_m": None, "side_by_side_share": None}
    gap = np.hypot(xa[ok] - xb[ok], ya[ok] - yb[ok])
    stagger = np.abs(ya[ok] - yb[ok])
    return {"gap_m": round(float(gap.mean()), 2), "stagger_m": round(float(stagger.mean()), 2),
            "side_by_side_share": round(float(np.mean(stagger < SIDE_BY_SIDE)), 3)}

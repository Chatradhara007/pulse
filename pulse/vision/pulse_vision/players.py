"""From person boxes to the four players' court positions.

The detector finds every person in view: the four players, but also spectators
behind the glass and people walking past. We keep only people standing on the
court (feet inside the court in metres, not under a broadcast overlay), split
them into the two ends of the court, and keep two "slots" per end, matched
frame to frame by nearest position. Slots are ends, not teams: teams swap ends
during a match, and `teams.py` maps ends to teams using the score timeline.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from scipy.optimize import linear_sum_assignment

from .court import COURT_L, COURT_W, NET_Y, Calibration

SLOTS = ("near_1", "near_2", "far_1", "far_2")
MAX_SPEED = 9.0        # m/s: faster than any padel player; jumps beyond this are a different person
STALE_AFTER = 2.0      # s without a sighting before a slot can be taken by someone new


@dataclass
class Box:
    x1: float
    y1: float
    x2: float
    y2: float
    conf: float


@dataclass
class OnCourt:
    x: float            # court metres
    y: float
    conf: float
    clipped: bool       # box touches the bottom of the frame: feet out of view, position less exact
    px: tuple[float, float]
    outside: float = 0.0  # metres outside the court walls (spectators by the glass score > 0)


def on_court(boxes: list[Box], cal: Calibration, frame_h: int, min_conf: float = 0.35,
             min_height_px: float = 25, margin: float = 0.5) -> list[OnCourt]:
    """Keep the people whose feet are on the court."""
    Hinv = np.linalg.inv(np.asarray(cal.H, dtype=np.float64))
    out: list[OnCourt] = []
    for b in boxes:
        if b.conf < min_conf or (b.y2 - b.y1) < min_height_px:
            continue
        fx, fy = (b.x1 + b.x2) / 2, b.y2
        if cal.ignored(fx, fy):
            continue
        v = Hinv @ np.array([fx, fy, 1.0])
        if v[2] <= 1e-9:                      # above the horizon: not on the floor
            continue
        x, y = v[0] / v[2], v[1] / v[2]
        clipped = b.y2 >= frame_h - 4
        if not (-margin <= x <= COURT_W + margin and -1.5 <= y <= COURT_L + margin):
            continue
        outside = max(0.0, -x, x - COURT_W, -y - 1.0, y - COURT_L)
        out.append(OnCourt(float(x), float(y), b.conf, clipped, (fx, fy), float(outside)))
    # the same person detected twice (overlapping boxes): keep the stronger one.
    # Order: people clearly inside the walls first, then by detector confidence.
    out.sort(key=lambda p: (round(p.outside, 1), -p.conf))
    kept: list[OnCourt] = []
    for p in out:
        if all(np.hypot(p.x - q.x, p.y - q.y) > 0.45 for q in kept):
            kept.append(p)
    return kept


@dataclass
class _Slot:
    x: float = np.nan
    y: float = np.nan
    t: float = -1e9


@dataclass
class Tracker:
    """Keeps two players per end of the court, frame to frame."""
    slots: dict[str, _Slot] = field(default_factory=lambda: {s: _Slot() for s in SLOTS})

    def update(self, t: float, people: list[OnCourt]) -> dict[str, OnCourt | None]:
        result: dict[str, OnCourt | None] = {s: None for s in SLOTS}
        for end in ("near", "far"):
            names = [f"{end}_1", f"{end}_2"]
            cands = [p for p in people if (p.y < NET_Y) == (end == "near")][:3]   # most player-like few
            inside = [p for p in cands if p.outside == 0]
            if len(inside) >= 2:          # two people clearly on court: ignore anyone by the glass
                cands = inside
            if not cands:
                continue
            live = [n for n in names if t - self.slots[n].t <= STALE_AFTER]
            # 1) continue the players we already follow (nearest match, with a speed limit)
            used: set[int] = set()
            if live:
                cost = np.full((len(live), len(cands)), 1e6)
                for i, n in enumerate(live):
                    s = self.slots[n]
                    reach = MAX_SPEED * max(t - s.t, 1e-3) + 0.8
                    for j, p in enumerate(cands):
                        d = float(np.hypot(p.x - s.x, p.y - s.y))
                        if d <= reach:
                            cost[i, j] = d
                rows, cols = linear_sum_assignment(cost)
                for i, j in zip(rows, cols):
                    if cost[i, j] < 1e6:
                        self._set(live[i], t, cands[j], result)
                        used.add(j)
            # 2) anyone left over takes a free slot (new player, or one we lost for a while)
            free = [n for n in names if result[n] is None and n not in live] + \
                   [n for n in names if result[n] is None and n in live and t - self.slots[n].t > STALE_AFTER / 2]
            for j, p in enumerate(cands):
                if j in used or not free:
                    continue
                n = free.pop(0)
                self._set(n, t, p, result)
        return result

    def _set(self, name: str, t: float, p: OnCourt, result: dict) -> None:
        self.slots[name] = _Slot(p.x, p.y, t)
        result[name] = p

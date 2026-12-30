"""The score log lands on the right second of the video.

A small scorer replays a match with the same rules as the console and apply_score, so the
events have the shape the database stores.
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT.parent))

from contracts.tracks import RallySyncRow  # noqa: E402
from pulse_vision import sync  # noqa: E402

BO3 = {"sets": 3, "games": 6, "win_by": 2, "tiebreak": True, "tb_at": 6, "tb_points": 7, "decider": "set",
       "super_points": 10, "timed": False}
STB = {**BO3, "decider": "super"}
T0 = datetime(2026, 12, 25, 10, 0, tzinfo=timezone.utc)
L = ["0", "15", "30", "40"]


class Scorer:
    """The console's pointOp plus apply_score, enough for padel."""

    def __init__(self, rules, serving="a"):
        self.r, self.sets, self.pts, self.serving, self.v, self.events = rules, [[0, 0]], "0-0", serving, 0, []

    def _log(self, kind, payload, t, delay, skew, device):
        tapped = T0 + timedelta(seconds=t)
        self.events.append({
            "id": len(self.events) + 1, "kind": kind, "device_id": device, "undone": False,
            "payload": {"type": kind, **payload, "tapped_at": (tapped + timedelta(seconds=skew)).isoformat()},
            "before": {"sets": [list(s) for s in self.sets], "live_state": {"points": self.pts, "serving": self.serving}, "version": self.v},
            "after_version": self.v + 1, "at": (tapped + timedelta(seconds=0.2 + delay)).isoformat()})
        self.v += 1

    def point(self, side, t, delay=0.0, skew=0.0, device="d1"):
        i = 0 if side == "a" else 1
        idx = len(self.sets) - 1
        g = self.sets[idx]
        if sync.set_complete(self.r, idx, *g):
            idx, g = idx + 1, [0, 0]
        x = self.pts.split("-")
        mine, their = x[i], x[1 - i]
        if self.r["decider"] == "super" and idx == self.r["sets"] - 1:
            new = None
        elif g == [self.r["tb_at"]] * 2:
            m, o = int(mine) + 1, int(their)
            new = None if m >= self.r["tb_points"] and m - o >= 2 else (str(m), str(o))
        elif mine == "AD":
            new = None
        elif their == "AD":
            new = ("40", "40")
        elif mine == "40":
            new = ("AD", "40") if their == "40" else None
        else:
            new = (L[L.index(mine) + 1], their)
        if new is None:
            self._log("game", {"side": side}, t, delay, skew, device)
            if idx == len(self.sets):
                self.sets.append([0, 0])
            self.sets[idx][i] += 1
            self.pts, self.serving = "0-0", {"a": "b", "b": "a"}[self.serving]
        else:
            p = "-".join(new if i == 0 else new[::-1])
            self._log("points", {"points": p}, t, delay, skew, device)
            self.pts = p

    def undo(self, t):
        prev = next(e for e in reversed(self.events) if not e["undone"] and e["kind"] != "undo")
        self._log("undo", {}, t, 0, 0, "d1")
        prev["undone"] = True
        b = prev["before"]
        self.sets, self.pts, self.serving = [list(s) for s in b["sets"]], b["live_state"]["points"], b["live_state"]["serving"]

    def over(self):
        w = [0, 0]
        for i, (a, b) in enumerate(self.sets):
            if sync.set_complete(self.r, i, a, b):
                w[a < b] += 1
        return max(w) > self.r["sets"] // 2


def play(rules, seed=1, video_offset=300.0, drift=0.0, missed=0.1, offline=(), undo_at=(), skew=0.0):
    """A whole match. Returns scorer, truth [(start, end, winner)] on the video, detected rallies, video length."""
    rng = np.random.default_rng(seed)
    s, truth, seen, t = Scorer(rules), [], [], 8.0
    n = 0
    while not s.over():
        length = float(rng.gamma(4, 2.5)) + 3
        start, end = t, t + length
        side = "a" if rng.random() < 0.52 else "b"
        tap = end + float(rng.uniform(0.6, 2.0))
        tap_clock = tap * (1 + drift)
        delay = 90.0 if n in offline else 0.0
        if n in undo_at:
            s.point("b" if side == "a" else "a", tap_clock, delay, skew)
            s.undo(tap_clock + 1)
            s.point(side, tap_clock + 2, delay, skew)
        else:
            s.point(side, tap_clock, delay, skew)
        truth.append((start + video_offset, end + video_offset, side.upper()))
        if rng.random() > missed:                       # the movement detector is not perfect
            seen.append((start + video_offset + rng.normal(0, .5), end + video_offset + rng.normal(0, .5)))
        t = end + float(rng.uniform(12, 28)) + (60 if rng.random() < 0.05 else 0)
        n += 1
    # warm-up rallies before the match and a few false ones
    for w in np.arange(20, video_offset - 30, 35):
        seen.append((w, w + 9 + rng.uniform(-3, 3)))
    return s, truth, sorted((float(a), float(b)) for a, b in seen), t + video_offset + 120


def within(points, truth, tol=3.0):
    return np.mean([abs(p.end_s - e) <= tol for p, (_, e, _) in zip(points, truth)])


@pytest.mark.parametrize("seed", range(6))
def test_match_lands_on_the_video(seed):
    s, truth, seen, dur = play(BO3, seed=seed, offline={5, 6, 7, 40}, undo_at={3, 20}, skew=-47.0, drift=2e-4)
    pts, info = sync.points_from_events(s.events, s.sets, BO3)
    assert [p.winner for p in pts] == [w for *_, w in truth]        # every point once, undone taps gone
    assert info["corrections"] == info["games_without_points"] == 0
    q = sync.align(pts, seen, dur)
    assert within(pts, truth) >= 0.95, q                            # the plan's gate
    assert all(p.start_s < p.end_s for p in pts)
    assert all(a.end_s <= b.start_s + 1e-6 for a, b in zip(pts, pts[1:]))     # clips never swap points


def test_offline_taps_would_be_wrong_without_tapped_at():
    s, truth, seen, dur = play(BO3, seed=2, offline=set(range(30, 45)))
    good, _ = sync.points_from_events(s.events, s.sets, BO3)
    for e in s.events:
        e["payload"].pop("tapped_at")
    bad, _ = sync.points_from_events(s.events, s.sets, BO3)
    late = [b.tap_s - g.tap_s for g, b in zip(good, bad)]
    assert max(late) > 80 and abs(late[1]) < 1


def test_sets_games_and_deciding_points():
    s, *_ = play(BO3, seed=4)
    pts, _ = sync.points_from_events(s.events, s.sets, BO3)
    assert sum(p.won_match for p in pts) == 1 and pts[-1].won_match
    assert sum(p.won_set for p in pts) == len(s.sets)
    for n, final in enumerate(s.sets, 1):
        mine = [p for p in pts if p.set == n]
        assert mine[0].games == (0, 0) and mine[0].point_score == "0-0"   # first game of a new set is in the new set
        assert sum(p.won_game for p in mine) == sum(final)


def test_super_tiebreak_is_one_tap_per_point():
    for seed in range(40):
        s, truth, *_ = play(STB, seed=seed)
        if len(s.sets) == 3:
            break
    pts, _ = sync.points_from_events(s.events, s.sets, STB)
    dec = [p for p in pts if p.set == 3]
    assert len(dec) == sum(s.sets[2]) and all(p.point_score.endswith("TB") and p.server is None for p in dec)
    assert [p.winner for p in pts] == [w for *_, w in truth] and pts[-1].won_match


def test_tiebreak_serve_rotation():
    s = Scorer(BO3)
    s.sets = [[6, 6]]
    for i, side in enumerate("abababa"):
        s.point(side, 20.0 * i)
    pts, _ = sync.points_from_events(s.events, s.sets, BO3)
    assert [p.server for p in pts] == ["A", "B", "B", "A", "A", "B", "B"]
    assert {p.leverage for p in pts} == {"tiebreak"}


def test_break_points():
    assert sync._leverage("30-40", "a") == "30_40" and sync._leverage("40-30", "b") == "30_40"
    assert sync._leverage("40-AD", "a") == "break_point" and sync._leverage("AD-40", "a") == "none"
    assert sync._leverage("0-40", "a") == "break_point" and sync._leverage("40-40", "a") == "none"
    assert sync._leverage("0-40", None) == "none"


def test_games_only_scoring_is_refused():
    s = Scorer(BO3)
    for i in range(12):
        s._log("game", {"side": "a"}, 100.0 * i, 0, 0, "d1")
    pts, info = sync.points_from_events(s.events, s.sets, BO3)
    assert not pts and info["games_without_points"] == 12
    with pytest.raises(sync.SyncError):
        sync.align(pts, [(i * 30, i * 30 + 10) for i in range(20)], 1000)


def test_wrong_video_is_refused():
    s, *_ = play(BO3, seed=3)
    _, _, other, _ = play(BO3, seed=77)
    pts, _ = sync.points_from_events(s.events, s.sets, BO3)
    with pytest.raises(sync.SyncError):
        sync.align(pts, other, 20000)


def test_contract_rows():
    s, _, seen, dur = play(BO3, seed=5)
    pts, _ = sync.points_from_events(s.events, s.sets, BO3)
    sync.align(pts, seen, dur)
    rows = sync.rally_rows(pts, 60.0)
    assert len(rows) == len(pts)
    for r in rows:
        RallySyncRow(**json.loads(json.dumps(r)))

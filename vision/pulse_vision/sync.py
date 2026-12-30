"""Put the score on the video: which second of the recording each point was played.

The scorer taps after every point, so PULSE knows the score and the time of every tap,
but not where those taps sit on the recording. The camera and the phones have different
clocks, and people tap a second or two late. So:

  1. score_events -> points: undone taps, corrections and server changes are dropped.
  2. Each phone's clock is put on the server's clock. A tap sent straight away shows the
     difference; a tap that waited for signal only shows a bigger one, so take the smallest.
  3. The tap times are slid along the video until they line up with the ends of the
     rallies found from the players' movement.
  4. Movement shows well when a rally starts, but players keep moving after it ends, so
     its ends come late, never early. The most prompt ones (a low quantile) fix the exact
     position. Each game uses the points around it, so slow clock drift can't build up.
  5. A point then ends at its tap (or earlier, if movement stopped earlier) and starts
     where movement says it did.

If the match can't be placed clearly, SyncError is raised. A wrong clip under a player's
name is worse than no clip.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import asdict, dataclass
from datetime import datetime

import numpy as np

from .settings import config

LADDER = ["0", "15", "30", "40"]
OTHER = {"a": "b", "b": "a"}


class SyncError(ValueError):
    """Shown to the host as is, so keep the words plain."""


@dataclass
class Point:
    rally_id: int
    set: int                     # 1-based
    game: int                    # 1-based, within the set
    games: tuple[int, int]       # games in this set before the point (A, B)
    point_score: str             # before the point, "30-15", team A first; "5-4 TB" in a tie-break
    server: str | None           # "A" / "B"; None when the scorer never set it
    winner: str                  # "A" / "B"
    leverage: str
    won_game: bool
    won_set: bool
    won_match: bool
    tap_s: float                 # seconds since the first tap
    start_s: float = 0.0         # on the video, after align()
    end_s: float = 0.0
    start_estimated: bool = False
    end_matched: bool = False


def _ts(s: str) -> float:
    return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def tap_times(events: list[dict]) -> dict[int, float]:
    """event id -> when the scorer touched the screen, on the server's clock."""
    lag: dict[str, list[float]] = defaultdict(list)
    for e in events:
        tapped = (e.get("payload") or {}).get("tapped_at")
        if tapped:
            lag[str(e.get("device_id"))].append(_ts(e["at"]) - _ts(tapped))
    skew = {d: min(v) for d, v in lag.items()}
    out = {}
    for e in events:
        tapped = (e.get("payload") or {}).get("tapped_at")
        out[e["id"]] = _ts(tapped) + skew[str(e.get("device_id"))] if tapped else _ts(e["at"])
    return out


def set_complete(rules: dict, idx: int, a: int, b: int) -> bool:
    """Same rule as public.padel_set_complete and web/src/lib/scoring.ts."""
    hi, lo = max(a, b), min(a, b)
    if rules.get("timed"):
        return False
    if rules["sets"] > 1 and idx == rules["sets"] - 1 and rules["decider"] == "super":
        return hi >= rules["super_points"] and hi - lo >= 2
    return (hi >= rules["games"] and hi - lo >= rules["win_by"]) or \
        (rules["tiebreak"] and hi == rules["tb_at"] + 1 and lo == rules["tb_at"])


def _step(before: str, after: str) -> str | None:
    """Who won the point that moved the game score from `before` to `after`? None = a correction."""
    try:
        (a0, b0), (a1, b1) = before.split("-"), after.split("-")
    except ValueError:
        return None
    if (a0, b0, a1, b1) == ("AD", "40", "40", "40"):
        return "b"
    if (a0, b0, a1, b1) == ("40", "AD", "40", "40"):
        return "a"

    def up(x, y, other):
        if x == "40":
            return y == "AD" and other == "40"
        if x in LADDER and y in LADDER:
            return LADDER.index(y) == LADDER.index(x) + 1
        return x.isdigit() and y.isdigit() and int(y) == int(x) + 1
    if b0 == b1 and up(a0, a1, b0):
        return "a"
    if a0 == a1 and up(b0, b1, a0):
        return "b"
    return None


def _tb_step(before: str, after: str) -> str | None:
    try:
        a0, b0, a1, b1 = (int(v) for v in (*before.split("-"), *after.split("-")))
    except ValueError:
        return None
    return {(1, 0): "a", (0, 1): "b"}.get((a1 - a0, b1 - b0))


def _leverage(pts: str, server: str | None) -> str:
    if server is None:
        return "none"
    a, b = pts.split("-")
    srv, rcv = (a, b) if server == "a" else (b, a)
    if srv == "30" and rcv == "40":
        return "30_40"
    if rcv == "AD" or (rcv == "40" and srv in ("0", "15")):
        return "break_point"
    return "none"


def points_from_events(events: list[dict], final_sets: list[list[int]], rules: dict) -> tuple[list[Point], dict]:
    """events: score_events rows in id order. rules: public.scoring_rules() of the match."""
    events = sorted(events, key=lambda e: e["id"])
    times = tap_times(events)
    super_idx = rules["sets"] - 1 if rules.get("sets", 1) > 1 and rules.get("decider") == "super" else None
    out: list[Point] = []
    info = {"taps": 0, "corrections": 0, "games_without_points": 0}
    live = [e for e in events if not e.get("undone") and e["kind"] in ("points", "game")]

    for e in live:
        info["taps"] += 1
        before = e["before"]
        ls = before.get("live_state") or {}
        pts = ls.get("points") or "0-0"
        sets = [list(s) for s in (before.get("sets") or [])] or [[0, 0]]
        # PULSE only adds the next set to the list once a game in it is won
        idx = len(sets) - 1
        games = (sets[idx][0], sets[idx][1])
        if set_complete(rules, idx, *games):
            idx, games = idx + 1, (0, 0)
        server = ls.get("serving")
        tb = not rules.get("timed") and rules.get("tiebreak") and games == (rules.get("tb_at"), rules.get("tb_at"))

        if e["kind"] == "points":
            new = e["payload"].get("points") or ""
            winner = _tb_step(pts, new) if tb else _step(pts, new)
            if winner is None:
                info["corrections"] += 1
                continue
            won_game = False
        else:
            winner = e["payload"].get("side")
            if winner not in OTHER:
                continue
            won_game = True
            mine, theirs = pts.split("-") if winner == "a" else pts.split("-")[::-1]
            if idx == super_idx:
                won_game = False                             # one tap = one point of the super tie-break
            elif tb:
                if not mine.isdigit() or int(mine) + 1 < rules.get("tb_points", 7):
                    info["games_without_points"] += 1
                    continue
            elif not (mine == "AD" or (mine == "40" and theirs != "AD")):
                info["games_without_points"] += 1            # only the game was tapped, not its last point
                continue

        in_super = idx == super_idx
        if in_super:
            score, n = f"{games[0]}-{games[1]} TB", None
        elif tb:
            score, n = f"{pts} TB", sum(int(v) for v in pts.split("-") if v.isdigit())
        else:
            score, n = pts, None
        if in_super:
            server = None                                    # the console doesn't follow serve inside it
        elif n is not None and server:                       # tie-break: 1 serve, then 2 each
            server = server if ((n + 1) // 2) % 2 == 0 else OTHER[server]
        out.append(Point(
            rally_id=len(out), set=idx + 1, game=1 if in_super else sum(games) + 1, games=games, point_score=score,
            server=server.upper() if server else None, winner=winner.upper(),
            leverage="tiebreak" if (tb or in_super) else _leverage(pts, server),
            won_game=won_game,
            won_set=e["kind"] == "game" and set_complete(rules, idx, games[0] + (winner == "a"), games[1] + (winner == "b")),
            won_match=False, tap_s=times[e["id"]]))

    if out:
        last = out[-1]
        sets_won = [sum(s[i] > s[1 - i] for s in final_sets) for i in (0, 1)]
        ahead = "A" if sets_won[0] > sets_won[1] else "B" if sets_won[1] > sets_won[0] else None
        last.won_match = last.won_set and ahead == last.winner
        t0 = out[0].tap_s
        for p in out:
            p.tap_s -= t0
    return out, info


def _nearest(sorted_x: np.ndarray, q: np.ndarray) -> np.ndarray:
    """Index of the value in sorted_x closest to each q."""
    i = np.clip(np.searchsorted(sorted_x, q), 1, len(sorted_x) - 1) if len(sorted_x) > 1 else np.zeros(len(q), int)
    if len(sorted_x) > 1:
        i = np.where(np.abs(q - sorted_x[i - 1]) <= np.abs(sorted_x[i] - q), i - 1, i)
    return i


def align(points: list[Point], rallies: list[tuple[float, float]], duration_s: float,
          first_point_end_s: float | None = None) -> dict:
    """Fill start_s / end_s of every point. Returns quality numbers.
    first_point_end_s: the host's own answer, when the match can't be placed automatically."""
    cfg = config()["score_sync"]
    tol = cfg["tap_tolerance_s"]
    if len(points) < 10:
        raise SyncError("Too few points were tapped to match the score to the video. Every point needs a tap, not only games.")
    if len(rallies) < 5:
        raise SyncError("Too few rallies were found in the video. Check the camera calibration and that this is the right video.")
    taps = np.array([p.tap_s for p in points])
    ends = np.array(sorted(r[1] for r in rallies))

    def score(offsets: np.ndarray) -> np.ndarray:
        q = (offsets[:, None] + taps[None, :]).ravel()
        d = np.abs(ends[_nearest(ends, q)] - q)
        return np.maximum(0, 1 - d / tol).reshape(len(offsets), -1).mean(axis=1)

    if first_point_end_s is None:
        hi = duration_s - taps[-1] + tol
        if hi < 0:
            raise SyncError("The video is shorter than the match. Check that the whole match was recorded.")
        grid = np.arange(-tol, hi + 1e-9, cfg["sync_search_step_s"])
    else:
        grid = np.arange(first_point_end_s - tol, first_point_end_s + tol + 1e-9, cfg["sync_search_step_s"])
    sc = score(grid)
    best = int(sc.argmax())
    offset = float(grid[best])
    far = np.abs(grid - offset) > 2 * tol
    rival = float(sc[far].max() / sc[best]) if far.any() and sc[best] > 0 else 0.0

    q = taps + offset
    res = ends[_nearest(ends, q)] - q
    ok = np.abs(res) <= tol
    share = float(ok.mean())
    if share < cfg["min_sync_matched_share"] or (first_point_end_s is None and rival > cfg["max_sync_rival_share"]):
        raise SyncError("The score could not be matched to the video with confidence. "
                        "Enter the time in the video when the first point ended, then run it again.")

    # exact position, game by game, from the points around each game
    hits = np.flatnonzero(ok)
    games: dict[tuple[int, int], list[int]] = defaultdict(list)
    for i, p in enumerate(points):
        games[(p.set, p.game)].append(i)
    for idx in games.values():
        near = hits[np.argsort(np.abs(hits - np.mean(idx)), kind="stable")[: cfg["reanchor_points"]]]
        q[idx] += np.quantile(res[near], cfg["prompt_end_quantile"])

    starts = sorted(rallies)
    prev_end = 0.0
    for i, p in enumerate(points):
        end = float(min(max(q[i], prev_end + 0.5), duration_s))
        # A long point can look like two rallies with a lull: take the first one after the last point.
        mine = [r for r in starts if r[0] >= prev_end and r[0] < end and end - r[0] <= cfg["max_point_s"]]
        if mine:
            p.start_s = round(mine[0][0], 2)
            stopped = max(r[1] for r in mine)
            if end - tol <= stopped < end:
                end = stopped
        else:
            p.start_s, p.start_estimated = round(max(prev_end, end - cfg["fallback_point_s"]), 2), True
        p.end_s, p.end_matched = round(end, 2), bool(ok[i])
        prev_end = end
    return {"offset_s": round(offset, 2), "matched_share": round(share, 3), "rival_share": round(rival, 3),
            "estimated_starts": sum(p.start_estimated for p in points)}


def rally_rows(points: list[Point], fps: float) -> list[dict]:
    """rally_sync.v1 rows. The contract needs a server, so points without one are left out."""
    return [{
        "rally_id": p.rally_id, "set": p.set, "game": p.game, "point_score": p.point_score, "server_team": p.server,
        "t_start_ms": round(p.start_s * 1000), "t_end_ms": round(p.end_s * 1000),
        "frame_start": round(p.start_s * fps), "frame_end": round(p.end_s * fps),
        "winner_team": p.winner, "is_high_leverage": p.leverage != "none", "leverage_tier": p.leverage,
        "sync_error_ms": None, "source": "score_log",
    } for p in points if p.server]


def to_json(points: list[Point]) -> list[dict]:
    return [asdict(p) for p in points]

"""Which team is at the near end, over the whole match.

Teams change ends during a match, so "near_1" is a different person after a
change of ends. Two ways to know when that happens:

  * manual: tell it which team starts at the near end and the times (seconds)
    of each change of ends (from the PULSE score timeline or by watching);
  * automatic: league teams wear different shirts, so the shirt colour at the
    near end flips when the teams change ends.

Inside a team, padel players keep their side (one plays the left, one the
right), so a player is identified as (team, side).
"""
from __future__ import annotations

import numpy as np

Segment = tuple[float, float, str]   # (from s, to s, team at the near end: "A" or "B")


def manual_segments(t_end: float, near_team_at_start: str, switches: list[float]) -> list[Segment]:
    other = {"A": "B", "B": "A"}
    segs, cur, t0 = [], near_team_at_start, 0.0
    for s in sorted(switches):
        segs.append((t0, s, cur))
        cur, t0 = other[cur], s
    segs.append((t0, t_end, cur))
    return segs


def auto_segments(t: np.ndarray, near_lab: np.ndarray, far_lab: np.ndarray, near_team_at_start: str = "A",
                  window: float = 10.0, min_segment: float = 60.0) -> tuple[list[Segment], float]:
    """near_lab / far_lab: (N, 3) average shirt colour of the players at each end (NaN if none seen).
    Returns segments and a 0–1 confidence (how clearly the two teams' colours differ)."""
    other = {"A": "B", "B": "A"}
    if len(t) == 0:
        return [], 0.0
    # reference colours from the first minute in which both ends are seen
    first = (t <= t[0] + 90) & ~np.isnan(near_lab[:, 0]) & ~np.isnan(far_lab[:, 0])
    if first.sum() < 10:
        return [(float(t[0]), float(t[-1]), near_team_at_start)], 0.0
    ref_near, ref_far = np.median(near_lab[first], axis=0), np.median(far_lab[first], axis=0)
    sep = float(np.linalg.norm(ref_near - ref_far))
    conf = float(np.clip((sep - 8) / 25, 0, 1))         # ΔE under ~8: shirts too similar to tell apart
    if conf == 0:
        return [(float(t[0]), float(t[-1]), near_team_at_start)], 0.0

    edges = np.arange(t[0], t[-1] + window, window)
    labels = []
    for a, b in zip(edges[:-1], edges[1:]):
        m = (t >= a) & (t < b)
        n = near_lab[m][~np.isnan(near_lab[m][:, 0])]
        f = far_lab[m][~np.isnan(far_lab[m][:, 0])]
        score = 0.0
        if len(n):
            c = np.median(n, axis=0)
            score += np.linalg.norm(c - ref_far) - np.linalg.norm(c - ref_near)
        if len(f):
            c = np.median(f, axis=0)
            score += np.linalg.norm(c - ref_near) - np.linalg.norm(c - ref_far)
        labels.append(None if not (len(n) or len(f)) else (score >= 0))     # True = same ends as the start
    # fill unknown windows with the previous decision, then drop flips shorter than min_segment
    cur = True
    filled = []
    for lab in labels:
        cur = cur if lab is None else lab
        filled.append(cur)
    runs: list[list] = []
    for i, lab in enumerate(filled):
        if runs and runs[-1][2] == lab:
            runs[-1][1] = i + 1
        else:
            runs.append([i, i + 1, lab])
    k = int(np.ceil(min_segment / window))
    changed = True
    while changed and len(runs) > 1:
        changed = False
        for i, r in enumerate(runs):
            if r[1] - r[0] < k:
                j = i - 1 if i > 0 else i + 1
                runs[j][0], runs[j][1] = min(runs[j][0], r[0]), max(runs[j][1], r[1])
                runs.pop(i)
                changed = True
                break
        merged = []
        for r in runs:
            if merged and merged[-1][2] == r[2]:
                merged[-1][1] = r[1]
            else:
                merged.append(r)
        runs = merged
    segs = [(float(edges[a]), float(min(edges[b], t[-1])), near_team_at_start if same else other[near_team_at_start])
            for a, b, same in runs]
    return segs, conf


def team_at(t: float, segs: list[Segment]) -> str:
    for a, b, team in segs:
        if a <= t <= b:
            return team
    return segs[-1][2] if segs else "A"

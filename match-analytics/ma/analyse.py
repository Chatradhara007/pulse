"""From players + ball + shots to what each player is told. All limits are in rules.yaml."""
from __future__ import annotations

from pathlib import Path

import numpy as np
import yaml

from .court import COURT_L, COURT_W, NET_Y
from .shots import clean_ball

RULES = yaml.safe_load((Path(__file__).resolve().parents[1] / "rules.yaml").read_text(encoding="utf8"))


def paths(d: dict, joined: dict) -> np.ndarray:
    """(4, T, 2) court metres, short gaps bridged, detector wobble smoothed. NaN = not seen."""
    T, fps = len(d["t"]), float(d["fps"])
    out = np.full((4, T, 2), np.nan)
    for k in range(4):
        r = joined["player"] == k
        out[k, d["frame"][r]] = joined["xy"][r]
        for a in range(2):
            v = out[k, :, a]
            ok = np.flatnonzero(np.isfinite(v))
            if len(ok) < 10:
                continue
            w = np.interp(np.arange(T), ok, v[ok])
            n = int(fps * .5) | 1
            med = np.median(np.lib.stride_tricks.sliding_window_view(np.pad(w, n // 2, mode="edge"), n), -1)
            g = np.exp(-.5 * (np.arange(-n, n + 1) / (n / 3)) ** 2); w = np.convolve(np.pad(med, n, mode="edge"), g / g.sum(), "valid")
            gap = np.zeros(T, bool)
            for i, j in zip(ok[:-1], ok[1:]):
                if j - i > fps:
                    gap[i + 1:j] = True
            w[gap] = np.nan; w[:ok[0]] = np.nan; w[ok[-1] + 1:] = np.nan
            out[k, :, a] = w
    return out


def cuts(d: dict) -> np.ndarray:
    """Frames where the picture jumps (edited footage): almost everyone being followed is lost at once."""
    T = len(d["t"]); first, last = {}, {}
    for f, i in zip(d["frame"], d["id"]):
        first.setdefault(i, f); last[i] = f
    new, gone = np.zeros(T + 1), np.zeros(T + 1)
    for i in first:
        if last[i] - first[i] >= 15:
            new[first[i]] += 1; gone[last[i]] += 1
    w = np.ones(13)
    c = (np.convolve(new, w, "same") >= 3) & (np.convolve(gone, w, "same") >= 3)
    e = np.flatnonzero(np.diff(np.r_[0, c.astype(int)]) == 1)
    return e


def rallies(hits: list[dict], fps: float, cut=()) -> list[list[dict]]:
    R, out = RULES["rally"], []
    for h in hits:
        prev = out[-1][-1]["frame"] if out else -10 ** 9
        gap = (h["frame"] - prev) / fps
        fresh = h["shot"] == "serve" or (h.get("serve", 0) > R["maybe_serve"] and gap > R["serve_gap_s"]) or \
            any(prev < c + 6 and c - 6 < h["frame"] and gap > .7 for c in cut)
        if out and gap <= R["max_gap_s"] and not fresh:
            out[-1].append(h)
        else:
            out.append([h])
    return [r for r in out if len(r) >= R["min_hits"]]


def by_points(hits: list[dict], points: list[tuple[float, str]], fps: float) -> list[tuple[list[dict], str]]:
    """Rallies from the score: every hit since the last point ended belongs to this one."""
    out, prev = [], -1.
    for end, win in points:
        h = [x for x in hits if prev < x["frame"] / fps <= end]
        serve = [i for i, x in enumerate(h) if x["shot"] == "serve"]
        # a first serve that failed, or a ball knocked back between points, is not part of the rally
        if serve and all(h[i + 1]["frame"] - h[i]["frame"] < 4 * fps for i in range(serve[-1], len(h) - 1)):
            h = h[serve[-1]:]
        if h:
            out.append((h, win))
        prev = end
    return out


def went_over(h: dict, nxt: int, ball: np.ndarray, net_px, near: bool, fps: float) -> bool | None:
    """Did the ball reach the other side after this last hit? None when the ball was not seen well enough."""
    b = ball[h["frame"] + 2:min(nxt, h["frame"] + int(1.8 * fps))]
    b = b[b[:, 2] > 0]
    if len(b) < 5:
        return None
    floor = net_px(b[:, 0])                               # height in the picture of the foot of the net below the ball
    # going away from the camera the ball must rise above the net line in the picture; coming, drop below it
    return bool((b[:, 1] < floor - 8).mean() > .3) if near else bool((b[:, 1] > floor + 8).sum() >= 3)


def run(d: dict, joined: dict, hits: list[dict], cal, names: list[str] | None = None, points: list[tuple[float, str]] | None = None) -> dict:
    fps, T = float(d["fps"]), len(d["t"])
    names = names or [f"Player {i + 1}" for i in range(4)]
    ball, P = clean_ball(d["ball"], d["size"]), paths(d, joined)
    c = cal.scaled(*map(int, d["size"]))
    (x0, y0), (x1, y1) = c.to_pixels([[0, NET_Y], [COURT_W, NET_Y]])
    net_px = lambda x: y0 + (x - x0) * (y1 - y0) / (x1 - x0)
    at = {(int(i), int(f)): int(p) for i, f, p in zip(d["id"], d["frame"], joined["player"])}
    hits = [{**h, "player": at.get((h["id"], h["frame"]), -1)} for h in hits]
    hits = [h for h in hits if h["player"] >= 0]
    own = P.copy()                                         # as if everyone played at the near end
    far = np.nan_to_num(P[:, :, 1], nan=0) > NET_Y
    own[far] = [COURT_W, COURT_L] - own[far]
    depth = NET_Y - own[:, :, 1]                           # metres from the net
    Z = RULES["zones"]
    if points:
        R, won = map(list, zip(*by_points(hits, points, fps)))
    else:
        R = rallies(hits, fps, cuts(d)); won = [None] * len(R)
    live = np.zeros(T, bool)
    rl = []
    for i, r in enumerate(R):
        nxt = R[i + 1][0]["frame"] if i + 1 < len(R) else T
        a, b = max(0, int(r[0]["frame"] - RULES["rally"]["lead_s"] * fps)), min(T, nxt, int(r[-1]["frame"] + RULES["rally"]["tail_s"] * fps))
        live[a:b] = True
        for j, h in enumerate(r):
            p = P[h["player"], h["frame"]]
            h["xy"], h["depth"], h["near"] = p.round(2).tolist(), float(depth[h["player"], h["frame"]]), bool(p[1] < NET_Y)
            h["volley"] = h["shot"] in ("forehand", "backhand") and h["depth"] < Z["net_m"] and j > 0
            h["end"] = None
        last = r[-1]
        over = went_over(last, nxt, ball, net_px, last["near"], fps)
        if won[i]:                                          # the score says who won: winner or error is then a fact
            mine = (last["player"] < 2) == (won[i] == "A")
            last["end"] = "winner" if mine else "not over the net" if over is False else "out or into the glass"
        else:
            last["end"] = "unclear" if over is None else "not returned" if over else "not over the net"
        rl.append({"from": a, "to": b, "hits": r, "won": won[i]})
    step = np.hypot(*np.moveaxis(np.diff(P, axis=1), -1, 0)); step = np.where(step * fps < 9, step, 0); step = np.nan_to_num(step)
    lv = live[1:]
    players = []
    for k in range(4):
        mate, foes = k ^ 1, [j for j in range(4) if j // 2 != k // 2]
        mine = [h for r in rl for h in r["hits"] if h["player"] == k]
        seen = np.isfinite(depth[k]); m = seen & live
        both = m & np.isfinite(depth[mate])
        split = both & (np.abs(depth[k] - depth[mate]) > RULES["pair"]["split_m"])
        gap = np.abs(own[k, :, 0] - own[mate, :, 0])
        mins = max(live.sum() / fps / 60, 1e-9)
        sp = step[k] * fps
        met = [depth[k, h["frame"]] for r in rl for h in r["hits"] if h["player"] in foes and np.isfinite(depth[k, h["frame"]])]
        mid = [Z["net_m"] <= x <= Z["back_m"] for x in met]
        ends = [h["end"] for h in mine if h["end"]]
        n = max(len(mine), 1)
        kinds = {}
        for h in mine:
            q = ("volley " if h["volley"] else "") + h["shot"]; kinds[q] = kinds.get(q, 0) + 1
        heat, _, _ = np.histogram2d(own[k, m, 1], own[k, m, 0], bins=[20, 20], range=[[0, 10], [0, 10]])
        e = {"name": names[k], "pair": "A" if k < 2 else "B", "seen_share": round(float(seen.mean()), 3),
             "movement": {"distance_m": round(float(step[k].sum())), "rally_distance_m": round(float(step[k][lv].sum())),
                          "m_per_min": round(float(step[k][lv].sum() / mins), 1), "top_speed_kmh": round(float(np.percentile(sp[lv], 99.5) * 3.6), 1) if lv.any() else 0,
                          "net": round(float((depth[k, m] < Z["net_m"]).mean()), 3), "middle": round(float(((depth[k, m] >= Z["net_m"]) & (depth[k, m] <= Z["back_m"])).mean()), 3),
                          "back": round(float((depth[k, m] > Z["back_m"]).mean()), 3), "heatmap": (heat / max(heat.sum(), 1)).round(4)[::-1].tolist()},
             "shots": {"total": len(mine), "by_type": dict(sorted(kinds.items(), key=lambda x: -x[1])), "not_over": ends.count("not over the net"),
                       "not_returned": ends.count("not returned"), "unclear": ends.count("unclear"), "winners": ends.count("winner"), "out": ends.count("out or into the glass")},
             "pair_play": {"gap_m": round(float(np.nanmean(np.where(both, np.hypot(*(P[k] - P[mate]).T), np.nan))), 1) if both.any() else None,
                           "one_up_one_back": round(float(split.sum() / max(both.sum(), 1)), 3), "both_at_net": round(float((both & (depth[k] < Z["net_m"]) & (depth[mate] < Z["net_m"])).sum() / max(both.sum(), 1)), 3)}}
        bad = ends.count("not over the net") + ends.count("out or into the glass")
        pair = sum(h["player"] // 2 == k // 2 for r in rl for h in r["hits"])
        e["shots"] |= {"errors": bad, "kept_in_play": round(1 - bad / n, 3) if mine else None, "share_of_pair": round(len(mine) / pair, 3) if pair else None,
                       "map": {"winners": zones(k, mine, own, ("winner",)), "errors": zones(k, mine, own, ("not over the net", "out or into the glass"))}}
        val = {"shots": 1 - (bad + .5 * ends.count("unclear") - ends.count("winner")) / n if mine else None, "errors": bad / n if mine else None,
               "position": float(np.mean(mid)) if mid else None, "movement": e["movement"]["m_per_min"], "teamwork": e["pair_play"]["one_up_one_back"]}
        G = RULES["rating"]
        part = {q: float(np.clip(50 + 15 * (v - G[q]["at"]) / G[q]["step"], 0, 100)) for q, v in val.items() if v is not None}
        w = sum(G["weights"][q] for q in part)
        raw = sum(G["weights"][q] * v for q, v in part.items()) / w if w else 50
        trust = len(mine) / (len(mine) + G["min_shots"] / 2)                 # few shots: stay close to 50
        e["rating"] = {"score": round(50 + (raw - 50) * trust), "parts": {q: round(v) for q, v in part.items()}, "provisional": len(mine) < G["min_shots"]}
        e["mistakes"] = mistakes(k, rl, depth, split, gap, both, live, fps)
        e["best"] = best(k, rl, step, fps)
        players.append(e)
    return {"rules": RULES["version"], "score_known": bool(points), "minutes": round(T / fps / 60, 1), "rallies": len(rl), "hits": sum(len(r["hits"]) for r in rl), "players": players, "rally_list": rl,
            "longest_rally": longest(rl), "doubts": joined["doubts"], "swaps": joined["swaps"], "ball_seen": round(float(ball[live, 2].mean()), 3) if live.any() else 0}


def zones(k: int, mine: list[dict], own: np.ndarray, ends: tuple) -> list[list[int]]:
    """Where these shots were hit from: rows net, middle, back; columns left, right as the player sees the court."""
    g, Z = [[0, 0], [0, 0], [0, 0]], RULES["zones"]
    for h in mine:
        x = own[k, h["frame"], 0]
        if h["end"] in ends and np.isfinite(x):
            g[int(h["depth"] >= Z["net_m"]) + int(h["depth"] > Z["back_m"])][int(x > COURT_W / 2)] += 1
    return g


def longest(rl: list[dict]) -> dict | None:
    r = max(rl, key=lambda r: len(r["hits"]), default=None)
    return r and {"hits": len(r["hits"]), "won": r["won"], "from": r["from"]}


def runs(m: np.ndarray, n: int) -> list[tuple[int, int]]:
    e = np.flatnonzero(np.diff(np.r_[0, m.astype(int), 0]))
    return [(int(a), int(b)) for a, b in zip(e[::2], e[1::2]) if b - a >= n]


def mistakes(k, rl, depth, split, gap, both, live, fps) -> list[dict]:
    """Repeated patterns, each with the moments it was seen (frames), worst first."""
    Z, Q, M = RULES["zones"], RULES["pair"], RULES["mistakes"]
    hold = int(Q["hold_s"] * fps)
    mine = [h for r in rl for h in r["hits"] if h["player"] == k]
    seen = {"net_error": [h["frame"] for h in mine if h["end"] == "not over the net"],
            "out_error": [h["frame"] for h in mine if h["end"] == "out or into the glass"],
            "middle_court": [h["frame"] for r in rl for h in r["hits"] if h["player"] // 2 != k // 2 and Z["net_m"] + .5 <= depth[k, h["frame"]] <= Z["back_m"] - .5],
            "split_pair": [(a + b) // 2 for a, b in runs(split & live & (depth[k] > depth[k ^ 1]), hold)],
            "open_middle": [(a + b) // 2 for a, b in runs(both & live & ~split & (gap > Q["middle_gap_m"]), hold)]}
    of = {"net_error": len(mine), "out_error": len(mine), "middle_court": sum(h["player"] // 2 != k // 2 for r in rl for h in r["hits"]), "split_pair": len(rl), "open_middle": len(rl)}
    out = [{"kind": q, "times": len(v), "of": of[q], "frames": v} for q, v in seen.items() if len(v) >= M["min_times"]]
    return sorted(out, key=lambda x: -M[x["kind"]]["weight"] * x["times"] / max(x["of"], 1))


def best(k, rl, step, fps) -> list[dict]:
    out = []
    for r in rl:
        mine = [h for h in r["hits"] if h["player"] == k]
        if not mine or r["to"] - r["from"] < 2 * fps:
            continue
        last = r["hits"][-1]
        s = min(len(r["hits"]), 25) / 25 * 3 + len(mine) / 4 + step[k][r["from"]:r["to"]].sum() / 40 + sum(h["shot"] == "overhead" for h in mine) * .4
        fin = last["player"] == k and last["end"] == "winner"
        s += 4 if fin else 2.5 if r["won"] == "AB"[k // 2] else 0
        s -= 3 if last["player"] == k and last["end"] in ("not over the net", "out or into the glass") else 0
        out.append({"from": r["from"], "to": r["to"], "score": round(float(s), 2), "hits": len(r["hits"]), "mine": len(mine), "finish": fin, "won": r["won"] == "AB"[k // 2]})
    return sorted(out, key=lambda x: -x["score"])[:8]

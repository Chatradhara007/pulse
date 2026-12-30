"""Train and test the shot model on PadelTracker100 (CC BY 4.0, Bada-Nerin et al., Data in Brief 2026).

    python tools/train_shots.py --data <pulse-data> --out <pulse-data>/shots/shots.pt

Trains on one whole match and tests on the other, which it never sees (threshold chosen on the last
part of the training match). --final then trains on both matches for real use.
The labels say when and which shot, not who: the player whose wrist the ball touches is taken.
"""
from __future__ import annotations

import argparse
import collections
import csv
import json
import sys
from pathlib import Path

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ma.shots import CLASSES, LR, build, features, pick, tracks  # noqa: E402

NAME = {"Serve": 0, "Forehand": 1, "Backhand": 2, "Smash": 3, "Other": 4, "Dropshot": -1}      # -1: a hit, shot not learned
LABELLED = {"M": 20035, "F": 20100}
DEV = "cuda" if torch.cuda.is_available() else "cpu"


def load(data: Path, m: str) -> dict:
    d = dict(np.load(data / "shots" / f"{m}.npz"))
    trs = [t for t in tracks(d) if t["f0"] < LABELLED[m]]
    ball = {}
    for r in csv.DictReader(open(data / f"padeltracker/2022_BCN_Final{m}_1/ball_track.csv")):
        if r["visible"] == "True" and int(r["frame"]) <= LABELLED[m] + 10:
            ball[int(r["frame"])] = np.array([float(r["u"]), float(r["v"])])
    hits, lost = [], 0
    for s in csv.DictReader(open(data / f"padeltracker/2022_BCN_Final{m}_1/shot_segments.csv")):
        best, near = None, []
        for f in range(int(s["frame_start"]) - 3, int(s["frame_end"]) + 4):
            for i, t in enumerate(trs):
                j = f - t["f0"]
                if f in ball and 0 <= j < len(t["kp"]):
                    x = min(np.hypot(*(t["kp"][j, k, :2] - ball[f])) for k in (9, 10)) / (t["box"][j, 3] - t["box"][j, 1])
                    near.append((x, i, f))
                    if best is None or x < best[0]:
                        best = (x, i, f)
        if best is None or best[0] > .8:
            lost += 1; continue
        if s["label"] == "Serve":                        # closest is while holding the ball; the hit is when it leaves
            best = max((q for q in near if q[1] == best[1] and q[0] < .45), key=lambda q: q[2], default=best)
        hits.append((best[2], best[1], NAME[s["label"]]))
    print(f"{m}: {len(trs)} tracks, {len(hits)} hits tied to a player, {lost} not")
    return {"tracks": trs, "hits": hits, "n": LABELLED[m]}


def crop(t: dict, hits: list, L: int, rng) -> tuple:
    """A random training window, varied so other cameras, players and ball gaps look familiar."""
    T = len(t["kp"])
    c = hits[rng.integers(len(hits))][0] + rng.integers(-L // 3, L // 3) if hits and rng.random() < .7 else rng.integers(T)
    rate = rng.uniform(.8, 1.25)
    src = np.clip(np.round(c + (np.arange(L) - L / 2) * rate).astype(int), 0, T - 1)
    kp, box, ball = t["kp"][src].copy(), t["box"][src].copy(), t["ball"][src].copy()
    if rng.random() < .5:                                    # mirrored: also teaches left-handers
        kp, W = kp[:, LR], 1920
        kp[..., 0] = W - kp[..., 0]; box[:, [0, 2]] = W - box[:, [2, 0]]; ball[:, 0] = W - ball[:, 0]
    h, o = (box[:, 3] - box[:, 1])[:, None], box[len(box) // 2, :2]
    a, sh = rng.normal(0, .06), np.array([rng.uniform(.85, 1.15), 1.])
    R = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    kp[..., :2] = (kp[..., :2] - o) @ R * sh + o + rng.normal(0, .012, kp[..., :2].shape) * h[:, None]
    ball[:, :2] = (ball[:, :2] - o) @ R * sh + o + rng.normal(0, .015, (L, 2)) * h
    if rng.random() < .5:                                    # the ball is often lost on other courts
        ball[rng.random(L) < rng.uniform(0, .6)] = 0
        i = rng.integers(L); ball[i:i + rng.integers(0, 25)] = 0
    if rng.random() < .1:
        ball[:] = 0
    y, cl = np.zeros(L, np.float32), np.full(L, -1)
    for f, k in hits:
        z = np.exp(-((src - f) ** 2) / (2 * 2.0 ** 2)); y = np.maximum(y, z)
        cl[np.abs(src - f) <= 4] = k
    return features(kp, box, ball).T, y, cl


def train(sets: list[dict], steps: int, seed: int, upto: float = 1.0, width: int = 96):
    rng = np.random.default_rng(seed); torch.manual_seed(seed)
    items = []
    for s in sets:
        for i, t in enumerate(s["tracks"]):
            end = int(s["n"] * upto) - t["f0"]
            if end > 30:
                items.append(({k: t[k][:end] for k in ("kp", "box", "ball")}, [(f - t["f0"], c) for f, j, c in s["hits"] if j == i and f - t["f0"] < end]))
    w = np.array([len(t["kp"]) / 300 + 4 * len(h) for t, h in items]); w /= w.sum()
    n = np.bincount([c for _, h in items for _, c in h if c >= 0], minlength=len(CLASSES))
    cw = torch.tensor((n.sum() / np.maximum(n, 1)) ** .5, dtype=torch.float32, device=DEV); cw /= cw.mean()
    net = build(width).to(DEV).train()
    opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=.02)
    sch = torch.optim.lr_scheduler.OneCycleLR(opt, 2e-3, total_steps=steps)
    for _ in range(steps):
        b = [crop(*items[i], 96, rng) for i in rng.choice(len(items), 48, p=w)]
        x, y, c = (torch.from_numpy(np.stack(v)).to(DEV) for v in zip(*b))
        o = net(x)
        p = torch.sigmoid(o[:, 0]).clamp(1e-5, 1 - 1e-5)
        pos = y > .97
        hit = -(torch.where(pos, (1 - p) ** 2 * p.log(), (1 - y) ** 4 * p ** 2 * (1 - p).log())).sum() / pos.sum().clamp(min=1)
        cls = torch.nn.functional.cross_entropy(o[:, 1:], c, weight=cw, ignore_index=-1, label_smoothing=.05)
        opt.zero_grad(); (hit + cls).backward(); torch.nn.utils.clip_grad_norm_(net.parameters(), 1.); opt.step(); sch.step()
    return net.eval()


def job(a):
    torch.set_num_threads(2)
    return {k: v.cpu() for k, v in train(*a).state_dict().items()}


def revive(sd):
    n = build(96).to(DEV).eval(); n.load_state_dict(sd); return n


def score(nets, s: dict) -> list:
    out = []
    for t in s["tracks"]:
        x = torch.from_numpy(features(t["kp"], t["box"], t["ball"]).T[None]).to(DEV)
        with torch.inference_mode():
            y = [n(x)[0] for n in nets]
        out.append((t, torch.stack([torch.sigmoid(o[0]) for o in y]).mean(0).cpu().numpy(), torch.stack([torch.softmax(o[1:], 0) for o in y]).mean(0).cpu().numpy()))
    return out


def measure(s: dict, scored: list, thr: float, lo: int = 0, tol: int = 10) -> dict:
    ids = [t["id"] for t in s["tracks"]]
    truth = [h for h in s["hits"] if h[0] >= lo]
    got = [p for p in pick(scored, thr) if lo <= p["frame"] <= s["n"]]
    used, right, conf, who = set(), 0, collections.Counter(), 0
    for f, i, c in truth:
        near = [(abs(p["frame"] - f), k) for k, p in enumerate(got) if k not in used and abs(p["frame"] - f) <= tol]
        if not near:
            conf[CLASSES[c] if c >= 0 else "drop", "MISSED"] += 1; continue
        k = min(near)[1]; used.add(k)
        if got[k]["id"] == ids[i]:
            who += 1
        if c >= 0:
            conf[CLASSES[c], got[k]["shot"]] += 1; right += got[k]["shot"] == CLASSES[c]
    m = len(used); P, R = m / max(1, len(got)), m / max(1, len(truth))
    return {"hits": len(truth), "found_pct": round(100 * R, 1), "correct_alarms_pct": round(100 * P, 1), "f1": round(2 * P * R / max(1e-9, P + R), 3),
            "right_player_pct": round(100 * who / max(1, m), 1), "right_shot_pct": round(100 * right / max(1, sum(v for k, v in conf.items() if k[1] != "MISSED" and k[0] != "drop")), 1),
            "confusion": {f"{a} -> {b}": v for (a, b), v in sorted(conf.items())}}


def threshold(s: dict, nets, lo: int) -> float:
    sc = score(nets, s)
    return max(np.arange(.15, .8, .05), key=lambda t: measure(s, sc, t, lo)["f1"])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", required=True); ap.add_argument("--out", required=True)
    ap.add_argument("--steps", type=int, default=1500); ap.add_argument("--models", type=int, default=3)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--final", action="store_true", help="after the test, train on both matches and save that")
    a = ap.parse_args()
    M, F = load(Path(a.data), "M"), load(Path(a.data), "F")
    folds = [(M, F, "train men, test women"), (F, M, "train women, test men")]
    jobs = [([tr], a.steps, k, u) for tr, _, _ in folds for k, u in [(0, .8)] + [(k, 1.) for k in range(a.models)]]
    if a.final:
        jobs += [([M, F], a.steps * 2, k, 1.) for k in range(a.models)]
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(a.workers) as pool:
        nets_all = [revive(x) for x in pool.map(job, jobs)]
    res, step = {}, a.models + 1
    for i, (tr, te, name) in enumerate(folds):
        val, nets = nets_all[i * step], nets_all[i * step + 1:(i + 1) * step]
        thr = float(threshold(tr, [val], int(tr["n"] * .8)))
        res[name] = {"threshold": round(thr, 2), **measure(te, score(nets, te), thr)}
        print(name, json.dumps(res[name], indent=1), flush=True)
        torch.save({"models": [{k: v.cpu() for k, v in n.state_dict().items()} for n in nets], "width": 96, "threshold": thr}, Path(a.out).with_name(f"shots_{'MF'[i]}only.pt"))
    if a.final:
        nets = nets_all[2 * step:]
    thr = float(np.mean([r["threshold"] for r in res.values()]))
    torch.save({"models": [{k: v.cpu() for k, v in n.state_dict().items()} for n in nets], "width": 96, "threshold": thr}, a.out)
    Path(a.out).with_suffix(".json").write_text(json.dumps(res, indent=1))
    print("saved", a.out)


if __name__ == "__main__":
    main()

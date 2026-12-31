"""One recording in, four player reports out.

    python -m ma.run match.mp4 --calibration calibrations/court.json --ball ball.pt --shots shots.pt --out work/match1
        [--names "Asha,Ravi,Meera,Kabir"]   order: left-side then right-side player of the pair that starts near the camera, then of the other pair

Writes report.html, analysis.json and, per player, best.mp4 and mistakes.mp4. A second run reuses the slow part.
"""
from __future__ import annotations

import argparse
import csv
import html
import json
from pathlib import Path

import cv2
import numpy as np

from . import analyse, players, proof, rally, shots, videos
from .court import Calibration

NAME = {"serve": "Serve", "forehand": "Forehand", "backhand": "Backhand", "overhead": "Overhead", "volley forehand": "Forehand volley", "volley backhand": "Backhand volley", "other": "Other"}
CSS = """a{color:inherit;text-decoration-color:#d4ff3f;text-underline-offset:3px}body{margin:0;background:#101317;color:#eef1f4;font:16px/1.5 'Segoe UI',system-ui,sans-serif}main{max-width:1080px;margin:auto;padding:32px 20px}
h1{font-size:28px;margin:0 0 4px}h2{font-size:22px;margin:0}h3{font-size:15px;margin:20px 0 8px;color:#aab3bd}.dim{color:#aab3bd}section{border-top:1px solid #2b323a;padding:28px 0}
.head{display:flex;gap:18px;align-items:center}.head img{height:110px;border-radius:8px}.score{margin-left:auto;text-align:right}.score b{font-size:44px;line-height:1;color:#d4ff3f}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:24px}table{width:100%;border-collapse:collapse}td{padding:5px 0;border-bottom:1px solid #222930}td+td{text-align:right;font-variant-numeric:tabular-nums}
.four th{text-align:right;font-weight:600;padding:5px 0 5px 12px}.four td{padding-left:12px}.four td:first-child{padding-left:0}.four .top{color:#d4ff3f;font-weight:700}.maps{display:flex;gap:12px}figure{margin:0}
video{width:100%;max-height:520px;background:#000;border-radius:8px}.vids{display:grid;grid-template-columns:1fr 2fr;gap:16px}@media(max-width:700px){.vids{grid-template-columns:1fr}}.bar{height:6px;background:#2b323a;border-radius:3px}.bar i{display:block;height:6px;background:#d4ff3f;border-radius:3px}"""


def heat(g) -> str:
    g = np.array(g); top = np.percentile(g[g > 0], 97) if (g > 0).any() else 1
    c = "".join(f'<rect x="{x}" y="{y}" width="1.03" height="1.03" fill="#d4ff3f" fill-opacity="{min(1, .06 + .94 * v / top):.2f}"/>' for y, r in enumerate(g) for x, v in enumerate(r) if v)
    return f'<svg viewBox="-.4 -.6 20.8 21" width="200" role="img" aria-label="Where the player stood, net at the top"><rect width="20" height="20" fill="#1a2026"/>{c}<g stroke="#8b96a1" stroke-width=".12" fill="none"><rect width="20" height="20"/><path d="M0 13.9H20M10 0V13.9"/></g><path d="M-.4 0H20.4" stroke="#fff" stroke-width=".4"/></svg>'


def shot_map(g, title: str, colour: str) -> str:
    top = max(max(r) for r in g) or 1
    c = "".join(f'<rect x="{x * 10}" y="{y}" width="10" height="{h}" fill="{colour}" fill-opacity="{.75 * v / top:.2f}"/><text x="{x * 10 + 5}" y="{y + h / 2 + .9}" font-size="2.6" text-anchor="middle" fill="#fff">{v or ""}</text>'
                for (y, h), r in zip(((0, 8), (8, 6), (14, 6)), g) for x, v in enumerate(r))
    return f'<figure><svg viewBox="-.4 -.6 20.8 21" width="110" role="img" aria-label="{title}, net at the top"><rect width="20" height="20" fill="#1a2026"/>{c}<g stroke="#8b96a1" stroke-width=".12" fill="none"><rect width="20" height="20"/><path d="M0 13.9H20M10 0V13.9"/></g><path d="M-.4 0H20.4" stroke="#fff" stroke-width=".4"/></svg><figcaption class="dim">{title}: {sum(map(sum, g))}</figcaption></figure>'


def side_by_side(a: dict) -> str:
    """The four players next to each other; the best in each row is marked."""
    pc = lambda v: "-" if v is None else f"{v:.0%}"
    P = a["players"]
    rows = [("Rating", lambda p: p["rating"]["score"], str, 1)]
    if a["score_known"]:
        rows += [("Winners", lambda p: p["shots"]["winners"], str, 1), ("Errors", lambda p: p["shots"]["errors"], str, -1), ("Shots kept in play", lambda p: p["shots"]["kept_in_play"], pc, 1)]
    rows += [("Shots", lambda p: p["shots"]["total"], str, 0), ("Share of the pair's shots", lambda p: p["shots"]["share_of_pair"], pc, 0),
             ("At the net", lambda p: p["movement"]["net"], pc, 0), ("Distance", lambda p: p["movement"]["distance_m"], lambda v: f"{v} m", 0)]
    out = "<tr><th></th>" + "".join(f"<th>{html.escape(p['name'])}<br><span class='dim'>Pair {p['pair']}</span></th>" for p in P) + "</tr>"
    for name, get, show, good in rows:
        v = [get(p) for p in P]; known = [x for x in v if x is not None]
        top = max(known, key=lambda x: x * good) if good and known else None
        out += f"<tr><td>{name}</td>" + "".join(f"<td{' class=top' if x is not None and top is not None and show(x) == show(top) else ''}>{show(x)}</td>" for x in v) + "</tr>"
    L = a["longest_rally"]
    note = f"<p>Longest rally: <b>{L['hits']} shots</b>{', won by pair ' + L['won'] if L['won'] else ''}.</p>" if L else ""
    return f'<section><h2>Side by side</h2><div style="overflow-x:auto"><table class="four">{out}</table></div>{note}</section>'


def page(a: dict, out: Path, vids: dict) -> None:
    pc = lambda v: "-" if v is None else f"{v:.0%}"
    see = lambda text, i, k: f'<a href="proof.html#p={i}&amp;k={k}">{html.escape(str(text))}</a>'
    open_ = lambda name, n, i, k: f"<tr><td>{html.escape(name)}</td><td>{see(n, i, k)}</td></tr>"
    row = lambda *x: "<tr><td>" + "</td><td>".join(html.escape(str(v)) for v in x) + "</td></tr>"
    ends = lambda sh, i: open_('Winners', sh['winners'], i, 'winner') + open_('Lost: net or short', sh['not_over'], i, 'error') + open_('Lost: out or glass', sh['out'], i, 'error') if a["score_known"] else \
        open_('Last shot, not over the net', sh['not_over'], i, 'last') + open_('Last shot, not returned', sh['not_returned'], i, 'last') + open_('Last shot, unclear', sh['unclear'], i, 'last')
    s = side_by_side(a)
    for i, p in enumerate(a["players"]):
        m, sh, t, r = p["movement"], p["shots"], p["pair_play"], p["rating"]
        mis = "".join(f"<li><b>{videos.SAY[x['kind']][0]}</b>: {videos.SAY[x['kind']][1].format(times=x['times'], of=x['of'], gap=analyse.RULES['pair']['middle_gap_m'])}</li>" for x in p["mistakes"][:3]) or "<li>No repeated mistake found.</li>"
        v = "".join(f'<div><h3>{n}</h3><video controls preload="metadata" src="{f}"></video></div>' for n, f in vids[i])
        s += f"""<section><div class="head"><img src="p{i + 1}.jpg" alt=""><div><h2>{html.escape(p['name'])}</h2><span class="dim">Pair {p['pair']}, seen {pc(p['seen_share'])} of the recording</span></div>
<div class="score"><b>{r['score']}</b><br><span class="dim">match rating{', provisional' if r['provisional'] else ''}</span></div></div>
<div class="cols"><div><h3>Position in rallies</h3>{heat(m['heatmap'])}</div>
<div><h3>Shots</h3><table>{''.join(open_(NAME[k], n, i, 'volley' if k.startswith('volley') else k) for k, n in sh['by_type'].items())}{open_('Total', sh['total'], i, 'all')}{row("Share of the pair's shots", pc(sh['share_of_pair']))}{ends(sh, i)}{row('Kept in play', pc(sh['kept_in_play'])) if a['score_known'] else ''}</table></div>
{f"<div><h3>Where points were won and lost</h3><div class='maps'>{shot_map(sh['map']['winners'], 'Winners', '#d4ff3f')}{shot_map(sh['map']['errors'], 'Errors', '#ff7a59')}</div></div>" if a['score_known'] else ''}
<div><h3>Movement</h3><table>{row('Distance', f"{m['distance_m']} m")}{row('Per minute in rallies', f"{m['m_per_min']} m")}{row('Top speed', f"{m['top_speed_kmh']} km/h")}{row('At the net', pc(m['net']))}{row('Middle', pc(m['middle']))}{row('Back', pc(m['back']))}</table></div>
<div><h3>With partner</h3><table>{row('Average gap', f"{t['gap_m']} m")}{row('Both at the net', pc(t['both_at_net']))}{row('One up, one back', pc(t['one_up_one_back']))}</table>
<h3>Rating parts</h3><table>{''.join(row(k.capitalize(), n) for k, n in r['parts'].items())}</table></div></div>
<h3>What to work on</h3><ul>{mis}</ul><div class="vids">{v}</div></section>"""
    (out / "report.html").write_text(f"""<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Match report</title><style>{CSS}</style><main>
<h1>Match report</h1><p class="dim">{a['minutes']} minutes, {a['rallies']} rallies, {a['hits']} shots. Ball seen in {pc(a['ball_seen'])} of rally time. All numbers are measured from video and are estimates. Click any shot number to see the moments it counts, or <a href="proof.html">check a random sample</a>. Ratings and advice use draft rules that a padel coach has not reviewed yet.</p>{s}</main></html>""", encoding="utf8")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video"); ap.add_argument("--calibration", required=True); ap.add_argument("--ball", required=True); ap.add_argument("--shots", required=True)
    ap.add_argument("--out", required=True); ap.add_argument("--model", default="yolo11m.pt"); ap.add_argument("--device", default="0"); ap.add_argument("--names"); ap.add_argument("--points", help="csv: end_s,winner[,server] (A or B; A = pair near the camera at the start), from the scorer. With server, shots are found point by point")
    ap.add_argument("--seen", help="perceive.py output made earlier"); ap.add_argument("--start", type=float, default=0); ap.add_argument("--end", type=float); ap.add_argument("--no-videos", action="store_true")
    a = ap.parse_args(argv)
    out, cal = Path(a.out), Calibration.load(a.calibration); out.mkdir(parents=True, exist_ok=True)
    seen = Path(a.seen or out / "seen.npz")
    if not seen.exists():
        from .perceive import run as watch
        np.savez_compressed(seen, **watch(a.video, a.ball, a.model, cal, a.device, a.start, a.end))
    d = dict(np.load(seen))
    j = players.join(d, cal)
    rows = list(csv.DictReader(open(a.points))) if a.points else []
    pts, servers = [(float(x["end_s"]), x["winner"]) for x in rows] or None, [x.get("server") for x in rows]
    if any(servers) and not all(s in ("A", "B") for s in servers):
        raise SystemExit("points.csv: the server column must be A or B on every row")
    model = shots.ShotModel(a.shots)
    hits = rally.find(d, j, model, pts, servers) if any(servers) else shots.find(d, model)
    r = analyse.run(d, j, hits, cal, a.names.split(",") if a.names else None, pts)
    P = analyse.paths(d, j)

    def media(k: int) -> list:
        p, mk = r["players"][k], videos.Maker(a.video, d, P, cal)
        i = np.flatnonzero(j["player"] == k); h = d["box"][i, 3] - d["box"][i, 1]
        i = i[np.argsort(-h)[len(i) // 20]]; x0, y0, x1, y1 = d["box"][i].astype(int)                   # a large, clear view
        for _, im in mk.frames(int(d["frame"][i]), int(d["frame"][i]) + 1):
            cv2.imwrite(str(out / f"p{k + 1}.jpg"), im[max(0, y0 - 8):y1 + 8, max(0, x0 - 8):x1 + 8, ::-1])
        made = []
        for name, f, make in (("Best plays", "best", mk.best), ("Fix your game", "mistakes", mk.mistakes)):
            clip = out / f"p{k + 1}_{f}.mp4"
            if clip.exists() if a.no_videos else make(k, p, clip):       # --no-videos keeps the ones made earlier
                made.append((name, f"p{k + 1}_{f}.mp4"))
        return made

    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(4) as pool:
        vids = dict(enumerate(pool.map(media, range(4))))
    (out / "analysis.json").write_text(json.dumps(r, indent=1, default=lambda o: o.item() if hasattr(o, "item") else str(o)))
    page(r, out, vids)
    proof.write(r, d, a.video, out)
    print(f"{r['rallies']} rallies, {r['hits']} shots, {len(r['doubts'])} identity doubts -> {out / 'report.html'}")


if __name__ == "__main__":
    main()

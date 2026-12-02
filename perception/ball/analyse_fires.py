"""Where does the ball model fire on frames that have no ball label?

    python perception/ball/analyse_fires.py ...\\pulse-data\\eval\\ball_F\\predictions.csv

Unlabelled frames are grouped into stretches between labelled frames:
  short gap  (<= 1 s)  a few frames skipped inside a rally: a fire here is most
                       likely the real ball the labellers left out
  long gap   (> 3 s)   between points: players walking, bouncing or holding a
                       ball. The pipeline only tracks the ball during rallies
                       (score-log windows), so fires here never reach the stats
  medium               in between; could be either
Also lists the 10 longest stretches with fires, to look at in the video.
"""
from __future__ import annotations

import csv
import sys


def main(path: str, fps: float = 30.0, thr: float = 0.5) -> None:
    rows = sorted(csv.DictReader(open(path, newline="")), key=lambda r: int(r["frame"]))
    labelled = [r["label_u"] != "" for r in rows]
    fired = [float(r["conf"] or 0) >= thr and r["u"] != "" for r in rows]
    frames = [int(r["frame"]) for r in rows]

    # runs of consecutive unlabelled tested frames
    runs, i = [], 0
    while i < len(rows):
        if labelled[i]:
            i += 1; continue
        j = i
        while j + 1 < len(rows) and not labelled[j + 1]:
            j += 1
        start = frames[i - 1] if i > 0 else frames[i]           # last labelled frame before the gap
        end = frames[j + 1] if j + 1 < len(rows) else frames[j]
        runs.append({"from": frames[i], "to": frames[j], "seconds": (end - start) / fps,
                     "tested": j - i + 1, "fires": sum(fired[i:j + 1])})
        i = j + 1

    bucket = {"short (<=1 s)": [0, 0, 0], "medium (1-3 s)": [0, 0, 0], "long (>3 s)": [0, 0, 0]}
    for r in runs:
        k = "short (<=1 s)" if r["seconds"] <= 1 else "medium (1-3 s)" if r["seconds"] <= 3 else "long (>3 s)"
        bucket[k][0] += 1; bucket[k][1] += r["tested"]; bucket[k][2] += r["fires"]
    total_fires = sum(b[2] for b in bucket.values()) or 1
    print(f"{'stretch':<16}{'stretches':>10}{'frames':>9}{'fires':>8}{'fire rate':>11}{'share of all fires':>20}")
    for k, (n, t, f) in bucket.items():
        print(f"{k:<16}{n:>10}{t:>9}{f:>8}{(100 * f / t if t else 0):>10.1f}%{100 * f / total_fires:>19.1f}%")
    print("\nLongest stretches with fires (check these in the video):")
    for r in sorted((r for r in runs if r["fires"]), key=lambda r: -r["seconds"])[:10]:
        mm, ss = divmod(int(r["from"] / fps), 60)
        print(f"  {mm:02d}:{ss:02d}  frames {r['from']}-{r['to']}  {r['seconds']:.1f} s  fires on {r['fires']} of {r['tested']} tested")


if __name__ == "__main__":
    main(sys.argv[1])

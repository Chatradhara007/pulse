"""Measured accuracy of one match, from the marks a person made in proof.html.

    python -m ma.check work/match1 checks.json

Mark the random sample for a fair number: checking only winners, or only shots that look wrong, says nothing about the rest.
Found shots are counted only in rallies marked "I watched this whole rally".
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np


def between(ok: int, n: int) -> tuple[float, float]:
    """Wilson 95% range: how far off the real rate can be with this few checks."""
    p, z = ok / n, 1.96
    m, w = (p + z * z / 2 / n) / (1 + z * z / n), z * math.sqrt(p * (1 - p) / n + z * z / 4 / n / n) / (1 + z * z / n)
    return max(0., m - w), min(1., m + w)


def measure(a: dict, c: dict) -> dict:
    hits = [{**h, "key": f"{h['frame']}-{h['player']}", "rally": i} for i, r in enumerate(a["rally_list"]) for h in r["hits"]]
    sample = [hits[i] for i in np.random.default_rng(0).permutation(len(hits))[:60]]            # the same 60 as in proof.html
    marks = {k: v for k, v in c["marks"].items() if v}
    m = [marks[h["key"]] for h in sample if h["key"] in marks]
    real = [x for x in m if x != "none"]
    ends = [marks[h["key"]] for h in hits if h["end"] and h["key"] in marks]
    full = set(c["full"])
    fake = sum(h["rally"] in full and marks.get(h["key"]) == "none" for h in hits)
    got = sum(h["rally"] in full for h in hits) - fake
    lost = sum(x["rally"] in full for x in c["missed"])
    return {"real shots": (len(real), len(m)), "right player": (sum(x != "player" for x in real), len(real)), "right shot type": (sum(x != "shot" for x in real), len(real)),
            "right winner or error": (sum(x not in ("end", "none", "player") for x in ends), len(ends)), "shots found": (got, got + lost)}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("match"); ap.add_argument("checks")
    x = ap.parse_args(argv)
    for k, (ok, n) in measure(json.loads((Path(x.match) / "analysis.json").read_text()), json.loads(Path(x.checks).read_text())).items():
        print(f"{k:22}" + (f"{ok}/{n} = {ok / n:.0%}  (real rate likely {between(ok, n)[0]:.0%}-{between(ok, n)[1]:.0%})" if n else "not checked yet"))


if __name__ == "__main__":
    main()

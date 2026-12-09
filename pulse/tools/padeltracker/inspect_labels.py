"""Show what is inside the PadelTracker100 label files, without printing megabytes.

    python tools/padeltracker/inspect_labels.py C:\\path\\to\\padel-data-labels\\labels

Prints, for each COCO JSON file: the categories, how many frames and annotations
there are, every field an annotation can carry, and one example annotation per
category. For the shots CSV: the shot labels and how many frames each covers.
"""
from __future__ import annotations

import csv
import json
import sys
from collections import Counter
from pathlib import Path


def short(v, n=300):
    s = json.dumps(v)
    return s if len(s) <= n else s[:n] + " …"


def inspect_coco(path: Path) -> None:
    print(f"\n===== {path.name}  ({path.stat().st_size / 1e6:.0f} MB)")
    data = json.loads(path.read_text(encoding="utf-8"))
    print("top-level keys:", list(data))
    cats = {c["id"]: c["name"] for c in data.get("categories", [])}
    print("categories:", cats)
    imgs = data.get("images", [])
    anns = data.get("annotations", [])
    print(f"frames: {len(imgs)}   annotations: {len(anns)}")
    keys = Counter(k for a in anns for k in a)
    print("annotation fields (how many have each):", dict(keys))
    per_cat = Counter(a.get("category_id") for a in anns)
    print("annotations per category:", {cats.get(k, k): v for k, v in per_cat.items()})
    seen = set()
    for a in anns:
        c = a.get("category_id")
        if c not in seen:
            seen.add(c)
            print(f"  example [{cats.get(c, c)}]:", short(a))
    frames_with = Counter(a.get("image_id") for a in anns if cats.get(a.get("category_id")) in ("person", "human"))
    if frames_with:
        print("people per frame (count of frames):", dict(sorted(Counter(frames_with.values()).items())))
    attrs = Counter(k for a in anns for k in (a.get("attributes") or {}))
    if attrs:
        print("attribute keys:", dict(attrs))


def inspect_shots(path: Path) -> None:
    print(f"\n===== {path.name}")
    with path.open(encoding="utf-8") as f:
        rows = list(csv.DictReader(f, delimiter=";"))
    print("columns:", list(rows[0]) if rows else [])
    print("frames:", len(rows))
    print("frames per label:", dict(Counter((r.get("has_shot"), r.get("category")) for r in rows)))
    runs, prev = 0, None
    for r in rows:
        lab = r.get("category") if r.get("has_shot") == "1" else None
        if lab and lab != prev:
            runs += 1
        prev = lab
    print("shot segments (runs of the same label):", runs)


def main(argv: list[str]) -> None:
    folder = Path(argv[1] if len(argv) > 1 else ".")
    for p in sorted(folder.glob("*.json")):
        inspect_coco(p)
    for p in sorted(folder.glob("*.csv")):
        inspect_shots(p)


if __name__ == "__main__":
    main(sys.argv)

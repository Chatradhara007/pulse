"""
End-to-end parity: ratings the rating-job Edge Function published in the
LOCAL database vs the Python engine fitted on the same rating_matches_v rows.

    .venv/Scripts/python tools/parity/check_db.py
"""

from __future__ import annotations

import json
import subprocess
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from pulse.model import Match, PulseConfig, PulseModel  # noqa: E402


def psql(sql: str) -> str:
    return subprocess.run(
        ["docker", "exec", "supabase_db_pulse", "psql", "-U", "postgres", "-At", "-c", sql],
        check=True, capture_output=True, text=True).stdout.strip()


run = json.loads(psql("select row_to_json(r) from public.rating_runs r "
                      "where status = 'done' and published order by id desc limit 1"))
rows = json.loads(psql("select coalesce(json_agg(v order by played_on, id), '[]') from public.rating_matches_v v"))
epoch = date.fromisoformat(rows[0]["played_on"])
matches = [Match(r["tournament_id"], (date.fromisoformat(r["played_on"]) - epoch).days, r["category"],
                 (r["a1"], r["a2"]), (r["b1"], r["b2"]), r["games_a"], r["games_b"], r["stage"])
           for r in rows]
py = PulseModel(PulseConfig(gamma=float(run["gamma"]), tau=float(run["tau"]))).fit(matches)
db = {r["player_id"]: r for r in json.loads(psql(
    f"select json_agg(p) from public.player_ratings p where run_id = {run['id']}"))}

worst_r = max(abs(float(db[p]["rating"]) - py.rating(p)) for p in py.layout.players)
worst_sd = max(abs(float(db[p]["sd"]) - py.rating_sd(p)) for p in py.layout.players)
ok = len(db) == len(py.layout.players) and worst_r <= 0.0015 and worst_sd <= 0.006
print(f"{'PASS' if ok else 'FAIL'}  run {run['id']}: {len(db)} players in DB vs {len(py.layout.players)} in Python, "
      f"{len(matches)} matches")
print(f"      rating max diff {worst_r:.5f}   sd max diff {worst_sd:.5f}   "
      "(DB stores 3 decimals, so tolerances include 0.0005 rounding)")
sys.exit(0 if ok else 1)

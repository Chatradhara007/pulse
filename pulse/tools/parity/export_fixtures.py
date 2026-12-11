"""
Write parity fixtures: simulated match sets plus the Python engine's answers.

The TypeScript engine (supabase/functions/_shared/pulse) is checked against
these files. Python is the reference; if the two disagree, the TS port is
wrong until proven otherwise.

    .venv/Scripts/python tools/parity/export_fixtures.py [small medium large]
"""

from __future__ import annotations

import json
import sys
import time
from dataclasses import asdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from pulse.model import PulseConfig, PulseModel          # noqa: E402
from pulse.simulate import SimConfig, simulate_circuit     # noqa: E402

OUT = Path(__file__).resolve().parent / "fixtures"

GAMMA, TAU = 0.10, 0.50

SIZES = {
    "small": SimConfig(n_players=96, n_tournaments=12, seed=3),
    "medium": SimConfig(n_players=180, n_tournaments=22, seed=7),
    # ~Hyderabad at scale: 1,000 players over ~2 years
    "large": SimConfig(n_players=1002, n_tournaments=22, seed=11),
}


def export(name: str, sim: SimConfig) -> None:
    matches, _true, _entry, _loyal = simulate_circuit(sim)
    cfg = PulseConfig(gamma=GAMMA, tau=TAU)

    t0 = time.perf_counter()
    r = PulseModel(cfg).fit(matches)
    secs = time.perf_counter() - t0

    players = {}
    for p in r.layout.players:
        players[p] = {
            "rating": r.rating(p),
            "sd": r.rating_sd(p),
            "n_matches": r.n_matches.get(p, 0),
            "n_partners": r.n_partners.get(p, 0),
            "entry_category": r.entry_category.get(p),
            "history": [[d, v] for d, v, _sd in r.history(p)],
        }

    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{name}.json"
    path.write_text(json.dumps({
        "config": asdict(cfg),
        "python_fit_seconds": round(secs, 2),
        "n_nodes": r.layout.n_nodes,
        "matches": [{
            "tournament_id": m.tournament_id, "day": m.day,
            "category": m.category, "team_a": list(m.team_a),
            "team_b": list(m.team_b), "games_a": m.games_a,
            "games_b": m.games_b, "stage": m.stage,
        } for m in matches],
        "expected": {
            "category_means": r.category_means,
            "players": players,
        },
    }), encoding="utf-8")
    print(f"{name}: {len(matches)} matches, {len(players)} players, "
          f"{r.layout.n_nodes} nodes, python fit {secs:.1f}s -> {path.name}")


if __name__ == "__main__":
    for name in (sys.argv[1:] or ["small", "medium"]):
        export(name, SIZES[name])

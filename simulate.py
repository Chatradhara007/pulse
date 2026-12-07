"""
Synthetic tournament generator.

Mirrors the real circuit format you described:
  - three entry categories (Beginner / Intermediate / Advanced)
  - group stage followed by a knockout
  - pairs are FIXED for the duration of a tournament
  - some players never change partner across events (the confounding case)
  - players get PROMOTED between categories as they improve, and periodic Open
    draws mix categories -- these are the only things that connect the three
    otherwise-separate match graphs

Used to validate that the engine recovers true skill before you point it at
real data. Replace with a real loader once you have the partner company's feed.
"""

from __future__ import annotations

import random
from dataclasses import dataclass

import numpy as np

from .model import CATEGORIES, Match, from_pulse, pair_strength


@dataclass
class SimConfig:
    n_players: int = 180
    n_tournaments: int = 22
    days_between: int = 33            # ~2 years of circuit
    attendance: float = 0.40
    gamma_true: float = 0.15
    improvement_sd: float = 0.35      # logits of true drift per year
    loyal_fraction: float = 0.35      # players who never switch partner
    open_every: int = 5               # every Nth event is a cross-category Open
    promote_top: int = 2              # pairs promoted per category per event
    seed: int = 7


def _simulate_game(diff: float, rng: random.Random) -> bool:
    return rng.random() < 1.0 / (1.0 + np.exp(-diff))


def _simulate_match(diff: float, rng: random.Random, best_of: int = 3):
    """Play out a real padel scoreline game by game. Returns (games_a, games_b)."""
    sets_a = sets_b = 0
    ga = gb = 0
    while max(sets_a, sets_b) < (best_of + 1) // 2:
        sa = sb = 0
        while True:
            if _simulate_game(diff, rng):
                sa += 1
            else:
                sb += 1
            if sa >= 6 and sa - sb >= 2:
                break
            if sb >= 6 and sb - sa >= 2:
                break
            if sa == 7 or sb == 7:
                break
        ga += sa
        gb += sb
        sets_a += sa > sb
        sets_b += sb > sa
    return ga, gb


def simulate_circuit(cfg: SimConfig | None = None):
    """Returns (matches, true_skill, entry_category, loyal_players)."""
    cfg = cfg or SimConfig()
    rng = random.Random(cfg.seed)
    nprng = np.random.default_rng(cfg.seed)

    # --- population: true latent skill, correlated with entry category -----
    players, true_skill, start_cat = [], {}, {}
    per_cat = cfg.n_players // 3
    centres = {"Beginner": from_pulse(3.0),
               "Intermediate": from_pulse(5.2),
               "Advanced": from_pulse(7.4)}
    for c in CATEGORIES:
        for k in range(per_cat):
            pid = f"{c[:3].upper()}{k:03d}"
            players.append(pid)
            true_skill[pid] = float(centres[c] + nprng.normal(0, 0.62))
            start_cat[pid] = c
    current_cat = dict(start_cat)

    # loyal players keep one partner forever and enter together
    loyal = set(rng.sample(players, int(len(players) * cfg.loyal_fraction)))
    fixed_partner: dict[str, str] = {}
    for c in CATEGORIES:
        pool = [p for p in players if start_cat[p] == c and p in loyal]
        rng.shuffle(pool)
        for a, b in zip(pool[0::2], pool[1::2]):
            fixed_partner[a] = b
            fixed_partner[b] = a

    matches: list[Match] = []
    day = 0

    def play(A, B, tid, cat, stage):
        d = (pair_strength(true_skill[A[0]], true_skill[A[1]], cfg.gamma_true)
             - pair_strength(true_skill[B[0]], true_skill[B[1]], cfg.gamma_true))
        ga, gb = _simulate_match(d, rng)
        matches.append(Match(tid, day, cat, A, B, ga, gb, stage=stage))
        return ga, gb

    def run_draw(pairs, tid, cat):
        """Group stage (round robin, groups of 4) then knockout."""
        if len(pairs) < 8:
            return []
        rng.shuffle(pairs)
        groups = [pairs[i:i + 4] for i in range(0, len(pairs) - 3, 4)]
        qualifiers = []
        for grp in groups:
            diffs = {pr: 0 for pr in grp}
            for i in range(len(grp)):
                for j in range(i + 1, len(grp)):
                    ga, gb = play(grp[i], grp[j], tid, cat, "group")
                    diffs[grp[i]] += ga - gb
                    diffs[grp[j]] += gb - ga
            qualifiers += [pr for pr, _ in
                           sorted(diffs.items(), key=lambda kv: -kv[1])[:2]]
        alive = qualifiers[:]
        rng.shuffle(alive)
        finish = []
        while len(alive) >= 2:
            nxt = []
            for i in range(0, len(alive) - 1, 2):
                ga, gb = play(alive[i], alive[i + 1], tid, cat, "knockout")
                win, lose = ((alive[i], alive[i + 1]) if ga > gb
                             else (alive[i + 1], alive[i]))
                nxt.append(win)
                finish.append(lose)
            if len(alive) % 2:
                nxt.append(alive[-1])
            alive = nxt
        finish += alive
        return list(reversed(finish))    # best first

    def make_pairs(entrants):
        used, pairs = set(), []
        for p in entrants:
            if p in used:
                continue
            mate = fixed_partner.get(p)
            if mate is not None and mate in entrants and mate not in used:
                pairs.append((p, mate))
                used |= {p, mate}
        free = [p for p in entrants if p not in used]
        rng.shuffle(free)
        return pairs + list(zip(free[0::2], free[1::2]))

    for t in range(cfg.n_tournaments):
        day += cfg.days_between
        for p in players:                      # players genuinely improve
            true_skill[p] += float(nprng.normal(
                0, cfg.improvement_sd * np.sqrt(cfg.days_between / 365.0)))

        def attends(p):
            mate = fixed_partner.get(p)
            r = random.Random(f"{cfg.seed}-{t}-{min(p, mate) if mate else p}")
            return r.random() < cfg.attendance

        is_open = (t > 0) and (t % cfg.open_every == 0)
        if is_open:
            # cross-category Open: mixes the three graphs directly
            entrants = [p for p in players if attends(p)]
            standing = run_draw(make_pairs(entrants), f"T{t:02d}-OPEN", "Open")
        else:
            for c in CATEGORIES:
                entrants = [p for p in players
                            if current_cat[p] == c and attends(p)]
                standing = run_draw(make_pairs(entrants), f"T{t:02d}-{c[:3]}", c)
                # promotion: the connective tissue between category graphs
                nxt = {"Beginner": "Intermediate", "Intermediate": "Advanced"}.get(c)
                if nxt:
                    for pr in standing[:cfg.promote_top]:
                        for p in pr:
                            current_cat[p] = nxt

    entry_cat = {}
    for m in matches:
        if m.category not in CATEGORIES:
            continue
        for p in (*m.team_a, *m.team_b):
            entry_cat.setdefault(p, m.category)

    return matches, dict(true_skill), entry_cat, loyal

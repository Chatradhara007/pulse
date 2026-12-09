"""
Tournament-conductor tools.

The rating is the engine; these are the things a tournament director actually
consumes. None of them is a leaderboard.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .model import PulseRatings

Pair = tuple[str, str]

# Advisory bands. These label the rating -- they never feed back into it.
BANDS = [
    (1.00, 3.00, "Beginner"),
    (3.00, 5.50, "Intermediate"),
    (5.50, 8.00, "Advanced"),
    (8.00, 10.01, "Elite"),
]


def band(pulse: float) -> str:
    for lo, hi, name in BANDS:
        if lo <= pulse < hi:
            return name
    return "Elite"


@dataclass
class MatchForecast:
    team_a: Pair
    team_b: Pair
    pair_pulse_a: float
    pair_pulse_b: float
    p_games_a: float
    expected_scoreline: str
    competitiveness: float     # 0 = walkover, 1 = coin flip
    provisional: bool          # any player not yet seedable

    @property
    def flag(self) -> str:
        if self.provisional:
            return "PROVISIONAL"
        if self.competitiveness < 0.35:
            return "LOPSIDED"
        if self.competitiveness < 0.60:
            return "UNEVEN"
        return "COMPETITIVE"


def _expected_scoreline(p: float) -> str:
    """Readable two-set projection of the expected game share."""
    fav_first = p >= 0.5
    q = p if fav_first else 1 - p                 # favourite's game share
    # games the underdog takes across two 6-game sets
    under = int(round(12 * (1 - q) / max(q, 1e-6)))
    under = max(0, min(under, 8))
    s1 = min(under - under // 2, 4)
    s2 = min(under // 2, 4)
    line = f"6-{s1}, 6-{s2}"
    return line if fav_first else f"{s1}-6, {s2}-6"


def connectivity_report(matches) -> dict:
    """Are all players in one comparable pool?

    Ratings are only meaningful WITHIN a connected component of the match
    graph. Two components that never meet produce two internally consistent
    scales that cannot be compared -- and a state-wide system fails at exactly
    the moment a conductor needs to seed across clubs or categories.

    In a category-based circuit the connective tissue is (a) players promoted
    between categories and (b) Open / mixed draws. Track this as a health
    metric, not a one-off check.
    """
    parent: dict[str, str] = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb

    for m in matches:
        ps = [*m.team_a, *m.team_b]
        for q in ps[1:]:
            union(ps[0], q)

    comps: dict[str, list[str]] = {}
    for p in parent:
        comps.setdefault(find(p), []).append(p)
    sizes = sorted((len(v) for v in comps.values()), reverse=True)

    # how many matches bridge two different draw categories via shared players
    seen_cat: dict[str, set[str]] = {}
    for m in matches:
        for p in (*m.team_a, *m.team_b):
            seen_cat.setdefault(p, set()).add(m.category)
    bridging = sum(1 for p, cs in seen_cat.items() if len(cs) > 1)

    return dict(
        players=len(parent),
        components=len(comps),
        largest_component=sizes[0] if sizes else 0,
        component_sizes=sizes[:6],
        fully_connected=len(comps) == 1,
        cross_category_players=bridging,
        cross_category_share=round(bridging / max(len(parent), 1), 3),
    )


def forecast(ratings: PulseRatings, team_a: Pair, team_b: Pair) -> MatchForecast:
    p = ratings.expected_game_share(team_a, team_b)
    provisional = any(not ratings.is_seedable(x)
                      for x in (*team_a, *team_b))
    return MatchForecast(
        team_a=team_a,
        team_b=team_b,
        pair_pulse_a=round(ratings.pair_rating(*team_a), 2),
        pair_pulse_b=round(ratings.pair_rating(*team_b), 2),
        p_games_a=round(p, 3),
        expected_scoreline=_expected_scoreline(p),
        competitiveness=round(1.0 - abs(2 * p - 1), 3),
        provisional=provisional,
    )


def seed_pairs(ratings: PulseRatings, pairs: list[Pair]) -> list[tuple[int, Pair, float, bool]]:
    """Rank pairs for a draw. Returns (seed, pair, pair_pulse, confident)."""
    scored = []
    for pr in pairs:
        confident = all(ratings.is_seedable(x) for x in pr)
        scored.append((ratings.pair_rating(*pr), pr, confident))
    scored.sort(key=lambda r: -r[0])
    return [(i + 1, pr, round(t, 2), c) for i, (t, pr, c) in enumerate(scored)]


def build_groups(ratings: PulseRatings, pairs: list[Pair],
                 group_size: int = 4, mode: str = "snake") -> list[list[Pair]]:
    """Arrange pairs into round-robin groups.

    Two modes, and the choice is a genuine trade-off a conductor should make
    consciously:

    "snake"  -- spread seeds evenly so each group has one strong pair. Fairest
                qualification path. Produces some lopsided group matches.
    "banded" -- group pairs of similar strength together. Every match is close,
                which is a better experience AND yields far more information per
                match for the rating engine (a 6-0,6-0 tells you almost nothing).
                Qualification is then "best within your band", so pair it with a
                plate/consolation draw.
    """
    seeded = [pr for _, pr, _, _ in seed_pairs(ratings, pairs)]
    n_groups = max(1, len(seeded) // group_size)
    if mode == "banded":
        return [seeded[i::1][j:j + group_size]
                for j in range(0, n_groups * group_size, group_size)
                for i in [0]]
    groups: list[list[Pair]] = [[] for _ in range(n_groups)]
    for i, pr in enumerate(seeded):
        rnd, pos = divmod(i, n_groups)
        groups[pos if rnd % 2 == 0 else n_groups - 1 - pos].append(pr)
    return groups


def draw_health(ratings: PulseRatings, groups: list[list[Pair]]) -> dict:
    """Summary a conductor can act on before publishing a draw."""
    fs = []
    for grp in groups:
        for i in range(len(grp)):
            for j in range(i + 1, len(grp)):
                fs.append(forecast(ratings, grp[i], grp[j]))
    if not fs:
        return {}
    comps = [f.competitiveness for f in fs]
    return dict(
        matches=len(fs),
        mean_competitiveness=round(float(np.mean(comps)), 3),
        lopsided=sum(f.flag == "LOPSIDED" for f in fs),
        provisional=sum(f.provisional for f in fs),
        worst=sorted(fs, key=lambda f: f.competitiveness)[:3],
    )


def sandbagging_flags(ratings: PulseRatings, threshold: float = 1.5) -> list[dict]:
    """Players rating far above the mean of the category they entered.

    Category gatekeeping plus prizes is exactly the setup that rewards entering
    down a level. This is the check that catches it.
    """
    order = list(ratings.category_means)
    out = []
    for p in ratings.layout.players:
        cat = ratings.entry_category.get(p)
        if cat is None or cat == order[-1]:
            continue          # nobody can sandbag by entering the TOP category
        above = order[order.index(cat) + 1]
        # the test is not "better than your peers" -- strong players legitimately
        # exist in every draw. It is "you belong in the category above".
        excess = ratings.rating(p) - ratings.category_means[above]
        if excess >= threshold - 1.5 and ratings.is_seedable(p):
            out.append(dict(player=p, pulse=round(ratings.rating(p), 2),
                            entered=cat, belongs_at_or_above=above,
                            above_mean=round(ratings.category_means[above], 2),
                            excess=round(excess, 2)))
    return sorted(out, key=lambda r: -r["excess"])


def identifiability_report(ratings: PulseRatings, matches) -> list[dict]:
    """Players whose individual rating is weakly identified.

    In tournament padel a pair is fixed for the whole event, so a player who
    never switches partner is mathematically confounded with that partner:
    the data pins the PAIR, not the two people in it. This surfaces as a large
    marginal SD together with strong NEGATIVE posterior correlation.
    """
    partners: dict[str, dict[str, int]] = {}
    for m in matches:
        for team in (m.team_a, m.team_b):
            for a, b in ((team[0], team[1]), (team[1], team[0])):
                partners.setdefault(a, {})
                partners[a][b] = partners[a].get(b, 0) + 1

    rows = []
    for p in ratings.layout.players:
        mates = partners.get(p, {})
        if not mates:
            continue
        main = max(mates, key=mates.get)
        share = mates[main] / sum(mates.values())
        rows.append(dict(
            player=p,
            pulse=round(ratings.rating(p), 2),
            sd=round(ratings.rating_sd(p), 2),
            n_partners=len(mates),
            main_partner=main,
            main_partner_share=round(share, 2),
            partner_corr=round(ratings.partner_correlation(p, main), 3),
            confounded=len(mates) == 1,
        ))
    return sorted(rows, key=lambda r: -r["sd"])

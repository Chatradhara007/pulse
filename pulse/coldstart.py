"""
Cold-start planning and assessment.

A rating system is worthless on day one and valuable on day fifty. This module
answers the two questions that sit in between — the ones an organiser actually
asks before agreeing to anything:

    "If I run sessions, how long until I have a rated player base?"
        -> plan_rollout(...)

    "I have run three sessions. Where do I actually stand?"
        -> assess_rollout(matches)

Both are answered by running the real engine, not by a formula or a lookup
table, so the numbers cannot drift away from what the system will actually do.

WHY AMERICANO IS THE COLD-START FORMAT
--------------------------------------
In a fixed-pair tournament every player has exactly one partner, so the data
describes the PAIR and cannot separate the two people in it. An Americano
rotates partners every round, which is the only thing that makes an individual
rating identifiable quickly. One Americano session is worth more to a cold
start than a whole fixed-pair tournament.

WHAT DECIDES HOW FAST THIS GOES
-------------------------------
Two independent things, and they pull against each other:

  Coverage   — how many DISTINCT people have been rated at all. Grows when new
               faces turn up.
  Confidence — how narrow each rating is. Grows when the SAME people play more,
               against more opponents, with more partners.

A scene where the same keen sixteen attend everything converges fast and covers
few. A scene with a fresh sixteen each week covers many and converges slowly —
and, worse, produces sessions that never link to each other. Planning a rollout
is choosing a point between those two.
"""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from typing import Sequence

import numpy as np

from .model import (CATEGORIES, Match, PulseConfig, PulseModel, PulseRatings,
                    LOGITS_PER_PULSE_POINT, from_pulse, pair_strength)
from .conductor import connectivity_report

__all__ = [
    "RolloutPlan", "RolloutStatus", "plan_rollout", "assess_rollout",
    "simulate_americano",
]

DEFAULT_GAMMA = 0.10
DEFAULT_TAU = 0.50


# ══════════════════════════════════════════════════════════════════════════
# Simulating a session
# ══════════════════════════════════════════════════════════════════════════

def simulate_americano(players: Sequence[str], skill: dict[str, float],
                       rounds: int, day: int, session_id: str,
                       rng: random.Random, games: int = 8,
                       gamma: float = DEFAULT_GAMMA,
                       category: str = "Open") -> list[Match]:
    """Play out one Americano session against known true skills.

    Partner rotation is greedy: of a few hundred random splits per round, take
    the one with fewest repeated partnerships. That mirrors what the scoring
    app does on the night, so the simulated data has the same structure as the
    real data.
    """
    players = list(players)
    if len(players) < 4:
        return []
    seen: dict[str, dict[str, int]] = {a: {b: 0 for b in players} for a in players}
    out: list[Match] = []

    for _ in range(rounds):
        shuffled = players[:]
        best, best_cost = None, float("inf")
        for _attempt in range(200):
            rng.shuffle(shuffled)
            cost, cand = 0, []
            for k in range(0, len(shuffled) - 3, 4):
                a, b, c, d = shuffled[k:k + 4]
                cost += seen[a][b] + seen[c][d]
                cand.append(((a, b), (c, d)))
            if cost < best_cost:
                best_cost, best = cost, cand
            if cost == 0:
                break
        for A, B in best:
            for pair in (A, B):
                seen[pair[0]][pair[1]] += 1
                seen[pair[1]][pair[0]] += 1
            diff = (pair_strength(skill[A[0]], skill[A[1]], gamma)
                    - pair_strength(skill[B[0]], skill[B[1]], gamma))
            p = 1.0 / (1.0 + np.exp(-diff))
            won = sum(rng.random() < p for _ in range(games))
            out.append(Match(session_id, day, category, A, B,
                             won, games - won, stage="americano"))
    return out


def _draw_roster(people: list[str], eagerness: list[float], size: int,
                 rng: random.Random) -> list[str]:
    """Pick a session roster, weighted so keen players turn up more often."""
    weights = eagerness[:]
    picked: list[str] = []
    for _ in range(min(size, len(people))):
        total = sum(weights)
        if total <= 0:
            break
        target, acc = rng.random() * total, 0.0
        for i, w in enumerate(weights):
            acc += w
            if acc >= target:
                picked.append(people[i])
                weights[i] = 0.0       # nobody plays twice in one session
                break
    return picked


# ══════════════════════════════════════════════════════════════════════════
# Forward planning
# ══════════════════════════════════════════════════════════════════════════

@dataclass
class RolloutStep:
    sessions: int
    matches: int
    rated: int              # distinct players with any rating
    seedable: int           # rated confidently enough to seed a draw
    components: int         # 1 means every rating is on one comparable scale
    mean_error: float       # PULSE points, vs the true skills in simulation
    weeks: float


@dataclass
class RolloutPlan:
    """What a series of Americano sessions is projected to produce."""
    pool_size: int
    session_size: int
    rounds: int
    sessions_per_week: float
    steps: list[RolloutStep] = field(default_factory=list)

    # -- queries -----------------------------------------------------------
    def sessions_for(self, seedable: int) -> int | None:
        """Sessions needed before `seedable` players can be used for seeding."""
        for s in self.steps:
            if s.seedable >= seedable:
                return s.sessions
        return None

    def weeks_for(self, seedable: int) -> float | None:
        n = self.sessions_for(seedable)
        return None if n is None else n / self.sessions_per_week

    @property
    def final(self) -> RolloutStep:
        return self.steps[-1]

    # -- output ------------------------------------------------------------
    def table(self) -> str:
        head = (f"{'sessions':>9}{'weeks':>7}{'matches':>9}"
                f"{'rated':>7}{'seedable':>10}{'± error':>9}")
        rows = [f"{s.sessions:>9}{s.weeks:>7.0f}{s.matches:>9}"
                f"{s.rated:>7}{s.seedable:>10}{s.mean_error:>9.2f}"
                for s in self.steps]
        return "\n".join([head, "-" * len(head), *rows])

    def summary(self) -> str:
        """Plain-language projection, written to be read aloud to an organiser."""
        per_session = self.final.matches // max(self.final.sessions, 1)
        lines = [
            f"COLD START PLAN",
            f"{self.pool_size} players in the community · {self.session_size} per session "
            f"· {self.rounds} rounds · {self.sessions_per_week:g} session(s) a week",
            "",
            self.table(),
            "",
            f"Each session produces about {per_session} matches.",
        ]
        # keep only the largest milestone reached at each session count, so the
        # list reads as progress rather than repeating itself
        reached: dict[int, int] = {}
        for target in (8, 16, 24, 32, 48, 64):
            if target > self.pool_size:
                break
            n = self.sessions_for(target)
            if n is not None:
                reached[n] = target
        milestones = [
            f"  {tgt:>3} players ready to seed after {n:>2} sessions "
            f"({n / self.sessions_per_week:.0f} weeks)"
            for n, tgt in sorted(reached.items())]
        if milestones:
            lines += ["", "Enough confidently-rated players to seed a draw:", *milestones]
        else:
            lines += ["", "No seeding milestone reached in the sessions modelled — "
                      "run more sessions, or keep the same players coming back."]

        f = self.final
        lines += [
            "",
            f"After {f.sessions} sessions: {f.rated} of {self.pool_size} players rated, "
            f"{f.seedable} of them confidently.",
            "Coverage grows by bringing new faces; confidence grows by the same people "
            "playing again. The two pull against each other, so plan for both.",
        ]
        if f.components > 1:
            lines.append(
                f"WARNING: the modelled sessions split into {f.components} unconnected "
                "groups. Ratings in different groups are not comparable. Have some "
                "players attend more than one session.")
        return "\n".join(lines)


def plan_rollout(pool_size: int = 100,
                 session_size: int = 16,
                 rounds: int = 7,
                 max_sessions: int = 12,
                 sessions_per_week: float = 1.0,
                 loyalty: float = 0.5,
                 skill_spread: float = 1.25,
                 checkpoints: Sequence[int] | None = None,
                 repeats: int = 5,
                 seed: int = 11,
                 config: PulseConfig | None = None) -> RolloutPlan:
    """Project what a series of Americano sessions will produce.

    pool_size        distinct players in the community who might attend
    session_size     players per session (courts x 4)
    rounds           rounds per session; 7 is about three hours at 8 games
    max_sessions     how far ahead to model
    sessions_per_week converts sessions into a timeline
    loyalty          0.0 = a different crowd every time (max coverage, slow
                     confidence, risk of unconnected groups)
                     1.0 = the same faces every time (fast confidence, little
                     coverage). 0.5 is a normal growing scene.
    skill_spread     SD of true ability across the community, in PULSE points
    repeats          simulation runs to average over; raise for steadier numbers

    Returns a RolloutPlan. Nothing here is specific to any city — give it an
    organiser's real numbers and it answers for their scene.
    """
    cfg = config or PulseConfig(gamma=DEFAULT_GAMMA, tau=DEFAULT_TAU)
    loyalty = min(max(loyalty, 0.0), 1.0)
    if checkpoints is None:
        checkpoints = sorted({1, 2, 4, 6, 8, 12, 16, 20, max_sessions}
                             & set(range(1, max_sessions + 1)))

    agg: dict[int, list[RolloutStep]] = {c: [] for c in checkpoints}

    for rep in range(max(repeats, 1)):
        rng = random.Random(seed + rep * 977)
        nprng = np.random.default_rng(seed + rep * 977)
        people = [f"P{i:04d}" for i in range(pool_size)]
        skill = {p: float(nprng.normal(0.0, skill_spread * LOGITS_PER_PULSE_POINT))
                 for p in people}
        # loyalty shapes how unevenly attendance is distributed
        exponent = 1.0 + 4.0 * loyalty
        eagerness = [rng.random() ** exponent + 0.02 for _ in people]

        matches: list[Match] = []
        for s in range(1, max_sessions + 1):
            roster = _draw_roster(people, eagerness, session_size, rng)
            matches += simulate_americano(roster, skill, rounds, (s - 1) * 7,
                                          f"AMR-{s:02d}", rng, gamma=cfg.gamma)
            if s not in checkpoints:
                continue
            fit = PulseModel(cfg).fit(matches)
            rated = fit.layout.players
            est = np.array([fit.skill(p) for p in rated])
            tru = np.array([skill[p] for p in rated])
            err = float(np.mean(np.abs((est - est.mean()) - (tru - tru.mean())))
                        / LOGITS_PER_PULSE_POINT)
            agg[s].append(RolloutStep(
                sessions=s, matches=len(matches), rated=len(rated),
                seedable=sum(1 for p in rated if fit.is_seedable(p)),
                components=connectivity_report(matches)["components"],
                mean_error=err, weeks=s / sessions_per_week))

    steps = []
    for c in checkpoints:
        runs = agg[c]
        if not runs:
            continue
        steps.append(RolloutStep(
            sessions=c,
            matches=int(np.mean([r.matches for r in runs])),
            rated=int(round(np.mean([r.rated for r in runs]))),
            seedable=int(round(np.mean([r.seedable for r in runs]))),
            components=int(round(np.mean([r.components for r in runs]))),
            mean_error=float(np.mean([r.mean_error for r in runs])),
            weeks=c / sessions_per_week))

    return RolloutPlan(pool_size=pool_size, session_size=session_size,
                       rounds=rounds, sessions_per_week=sessions_per_week,
                       steps=steps)


# ══════════════════════════════════════════════════════════════════════════
# Assessing a rollout already under way
# ══════════════════════════════════════════════════════════════════════════

@dataclass
class RolloutStatus:
    """Where a real rollout actually stands, from the matches played so far."""
    sessions: int
    matches: int
    rated: int
    seedable: int
    components: int
    largest_component: int
    mean_sd: float
    played_once: int
    single_partner: int
    mean_partners: float
    ratings: PulseRatings

    @property
    def comparable(self) -> bool:
        """Are all ratings on one scale? A split graph cannot be ranked together."""
        return self.components == 1

    def actions(self) -> list[str]:
        """What to do next, in priority order. Each line is a real instruction."""
        out: list[str] = []
        if not self.comparable:
            out.append(
                f"The match graph is in {self.components} unconnected groups "
                f"({self.largest_component} of {self.rated} players in the biggest). "
                "Ratings in different groups are NOT comparable — do not publish one "
                "combined list. Fix it by running a session mixing players from "
                "different groups.")
        if self.single_partner:
            out.append(
                f"{self.single_partner} player(s) have only ever had one partner, so "
                "the data describes the pair, not the person. An Americano separates "
                "them.")
        if self.rated and self.seedable / self.rated < 0.4:
            out.append(
                f"Only {self.seedable} of {self.rated} are confident enough to seed. "
                "Run more sessions with the SAME players — confidence comes from "
                "repeat play, not new faces.")
        if self.played_once and self.played_once / max(self.rated, 1) > 0.6:
            out.append(
                f"{self.played_once} of {self.rated} players have attended only once. "
                "Getting them back is worth more than recruiting new ones right now.")
        if not out:
            out.append(
                f"Healthy: one comparable scale, {self.seedable} players ready to seed. "
                "Bring new faces in to widen coverage.")
        return out

    def summary(self) -> str:
        lines = [
            "ROLLOUT STATUS",
            f"{self.sessions} session(s) · {self.matches} matches · "
            f"{self.rated} players rated",
            "",
            f"  Ready to seed a draw   {self.seedable} of {self.rated}",
            f"  Average uncertainty    ±{self.mean_sd:.2f} PULSE points",
            f"  Partners per player    {self.mean_partners:.1f}",
            f"  One comparable scale   {'yes' if self.comparable else 'NO'}",
            "",
            "What to do next:",
        ]
        lines += [f"  {i}. {a}" for i, a in enumerate(self.actions(), 1)]
        return "\n".join(lines)


def assess_rollout(matches: Sequence[Match],
                   config: PulseConfig | None = None) -> RolloutStatus:
    """Diagnose a rollout in progress from real match data.

    Format-agnostic: works on Americano, pool play, knockout or league results,
    or any mix of them. Feed it everything recorded so far.
    """
    cfg = config or PulseConfig(gamma=DEFAULT_GAMMA, tau=DEFAULT_TAU)
    if len(matches) < 4:
        raise ValueError("need at least 4 matches to assess a rollout")

    fit = PulseModel(cfg).fit(list(matches))
    players = fit.layout.players
    conn = connectivity_report(list(matches))

    appearances: dict[str, set[str]] = {}
    for m in matches:
        for p in (*m.team_a, *m.team_b):
            appearances.setdefault(p, set()).add(m.tournament_id)

    partners = [fit.n_partners.get(p, 0) for p in players]
    return RolloutStatus(
        sessions=len({m.tournament_id for m in matches}),
        matches=len(matches),
        rated=len(players),
        seedable=sum(1 for p in players if fit.is_seedable(p)),
        components=conn["components"],
        largest_component=conn["largest_component"],
        mean_sd=float(np.mean([fit.rating_sd(p) for p in players])),
        played_once=sum(1 for p in players if len(appearances.get(p, ())) <= 1),
        single_partner=sum(1 for n in partners if n <= 1),
        mean_partners=float(np.mean(partners)) if partners else 0.0,
        ratings=fit,
    )

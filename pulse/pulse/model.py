"""
PULSE core rating model.

A doubles-native, tournament-only rating engine.

Design decisions (see PULSE_DESIGN.md for rationale):
  1. Pair strength = mean skill MINUS an imbalance penalty (the weaker partner
     is targeted in padel, so a pair is closer to its floor than its mean).
  2. Likelihood is at GAME level (binomial), not match level. Padel has a weak
     serve advantage, so games-won is a clean skill signal.
  3. Skill is time-varying, fitted over the WHOLE history at once
     (Whole-History-Rating style), not incrementally. Tournament-only players
     log ~4-8 matches/year; an online updater would never converge.
  4. Uncertainty comes from a Laplace approximation of the posterior. Partner
     confounding (players who never switch partners) shows up automatically as
     inflated marginal variance + strong negative partner correlation.
  5. Tournament TIER never enters the rating. Opponent strength already carries
     that information. Tier multipliers are ranking logic, not rating logic.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import Iterable, Sequence

import numpy as np
from scipy.optimize import minimize

# --------------------------------------------------------------------------
# Display scale
# --------------------------------------------------------------------------
# Internal skills live in logit units. The display scale (PULSE 1.0 - 10.0) is a
# pure affine relabelling, chosen so the number means something concrete:
#
#     a 1.00 PULSE gap between two PAIRS => the stronger pair is expected to win
#     65% of games.
#
# sigmoid(x) = 0.65  =>  x = 0.6190
LOGITS_PER_PULSE_POINT = 0.6190
PULSE_ANCHOR = 5.0  # grand mean of the player population maps here
PULSE_MIN, PULSE_MAX = 1.0, 10.0


def to_pulse(theta: np.ndarray | float) -> np.ndarray | float:
    """Internal logit skill -> displayed PULSE."""
    return np.clip(PULSE_ANCHOR + np.asarray(theta) / LOGITS_PER_PULSE_POINT,
                   PULSE_MIN, PULSE_MAX)


def from_pulse(pulse: np.ndarray | float) -> np.ndarray | float:
    """Displayed PULSE -> internal logit skill."""
    return (np.asarray(pulse) - PULSE_ANCHOR) * LOGITS_PER_PULSE_POINT


# --------------------------------------------------------------------------
# Data
# --------------------------------------------------------------------------

CATEGORIES = ("Beginner", "Intermediate", "Advanced")


def level_means(spread_points: float) -> np.ndarray:
    """Default level means in logits: Beginner, Intermediate, Advanced."""
    return np.array([from_pulse(PULSE_ANCHOR + (k - 1) * spread_points)
                     for k in range(len(CATEGORIES))])


@dataclass(frozen=True)
class Match:
    """One recognized-tournament match with a game-by-game scoreline."""
    tournament_id: str
    day: int                  # days since epoch of your dataset
    category: str             # entry category of the draw
    team_a: tuple[str, str]   # player ids
    team_b: tuple[str, str]
    games_a: int
    games_b: int
    stage: str = "group"      # "group" | "knockout" | "plate"

    @property
    def total_games(self) -> int:
        return self.games_a + self.games_b


@dataclass
class PulseConfig:
    # --- fitted hyperparameters -------------------------------------------
    gamma: float = 0.15
    """Imbalance penalty. Pair strength = mean - gamma * |skill gap|.

    gamma = 0.00 -> pair strength is the plain average (tennis-doubles style)
    gamma = 0.50 -> pair strength is the weaker player alone

    Equivalent to weighting the weaker partner (0.5 + gamma) and the stronger
    (0.5 - gamma). At gamma = 0.15 the weaker player carries 65% of the pair.
    Fit this from real data -- do not trust the default.
    """

    tau: float = 0.55
    """Skill drift, in logits per sqrt(year). Controls how fast a rating is
    allowed to move between tournaments. Higher = more responsive, noisier."""

    prior_sd: float = 0.90
    """Prior SD of a player's first rating around their entry-category mean."""

    # --- fixed / structural ------------------------------------------------
    level_spread: float = 1.8
    """PULSE points between neighbouring levels (Beginner -> Intermediate ->
    Advanced) in the default prior. Levels are ordered by definition, and when
    two levels share almost no players the match results cannot say how far
    apart they are, so the model starts from this spacing. Without it the
    levels collapse onto one another and a Beginner who wins everything can
    out-rate an Advanced finalist (see docs/RATING_METHOD.md)."""

    category_prior_sd: float = 1.0
    """SD (logits) of each level's mean around its default position. Small
    enough to keep the levels in order and apart when there is no link
    between them, large enough that players who play across levels move the
    levels to where the results put them. Also pins the global gauge."""

    smooth_eps: float = 0.05
    """Smoothing for |gap| so the objective is twice differentiable."""

    min_drift_years: float = 1.0 / 365.0
    """Floor on elapsed time between two nodes (same-day tournaments)."""


# --------------------------------------------------------------------------
# Pair aggregation
# --------------------------------------------------------------------------

def pair_strength(theta_1, theta_2, gamma: float, eps: float = 0.05):
    """Team strength for a pair.

        T = (t1 + t2)/2  -  gamma * |t1 - t2|

    This is algebraically identical to
        T = w * min(t1, t2) + (1 - w) * max(t1, t2),  w = 0.5 + gamma
    but is far easier to explain to a tournament director: 'the average, docked
    for how lopsided the pair is'.
    """
    u = theta_1 - theta_2
    return 0.5 * (theta_1 + theta_2) - gamma * np.sqrt(u * u + eps * eps)


def pair_strength_grad(theta_1, theta_2, gamma: float, eps: float = 0.05):
    """d(T)/d(t1), d(T)/d(t2).

    Note this IS the credit-assignment rule -- there is no separate heuristic.
    The weaker partner gets 0.5 + gamma of the update, the stronger 0.5 - gamma,
    because the model says the weaker partner carried more of the causal load.
    """
    u = theta_1 - theta_2
    d = u / np.sqrt(u * u + eps * eps)
    return 0.5 - gamma * d, 0.5 + gamma * d


# --------------------------------------------------------------------------
# Parameter indexing
# --------------------------------------------------------------------------

@dataclass
class _Layout:
    """Maps (player, time-node) and category means onto a flat parameter vector."""
    players: list[str]
    node_days: dict[str, list[int]]          # player -> sorted unique days played
    node_offset: dict[str, int]              # player -> first index in vector
    n_nodes: int
    cat_offset: int
    categories: list[str]

    def index(self, player: str, day: int) -> int:
        days = self.node_days[player]
        # exact match guaranteed by construction
        return self.node_offset[player] + days.index(day)

    def latest_index(self, player: str) -> int:
        return self.node_offset[player] + len(self.node_days[player]) - 1

    @property
    def size(self) -> int:
        return self.n_nodes + len(self.categories)


def _build_layout(matches: Sequence[Match]) -> _Layout:
    node_days: dict[str, set[int]] = {}
    for m in matches:
        for p in (*m.team_a, *m.team_b):
            node_days.setdefault(p, set()).add(m.day)
    players = sorted(node_days)
    sorted_days = {p: sorted(node_days[p]) for p in players}

    offset, cursor = {}, 0
    for p in players:
        offset[p] = cursor
        cursor += len(sorted_days[p])

    return _Layout(players=players, node_days=sorted_days, node_offset=offset,
                   n_nodes=cursor, cat_offset=cursor, categories=list(CATEGORIES))


# --------------------------------------------------------------------------
# Fitted result
# --------------------------------------------------------------------------

@dataclass
class PulseRatings:
    config: PulseConfig
    layout: _Layout
    theta: np.ndarray                     # MAP estimate of every node
    cov: np.ndarray                       # Laplace posterior covariance
    category_means: dict[str, float]
    entry_category: dict[str, str]
    n_matches: dict[str, int] = field(default_factory=dict)
    n_partners: dict[str, int] = field(default_factory=dict)
    _gauge: tuple[np.ndarray, float] | None = None

    # -- gauge handling ----------------------------------------------------
    # The overall level of the population is NOT identifiable: adding a
    # constant to every skill leaves every match probability unchanged. It is
    # pinned only by weak priors, so the raw marginal variance is dominated by
    # a meaningless global offset. Everything a conductor cares about is
    # RELATIVE, so all reported uncertainty is the variance of
    # (player - population mean), which projects that offset out.
    def _init_gauge(self) -> tuple[np.ndarray, float]:
        if self._gauge is None:
            latest = np.array([self.layout.latest_index(p)
                               for p in self.layout.players])
            u = np.zeros(self.cov.shape[0])
            u[latest] = 1.0 / len(latest)
            Cu = self.cov @ u
            self._gauge = (Cu, float(u @ Cu))
        return self._gauge

    def _cov_rel(self, i: int, j: int) -> float:
        Cu, uCu = self._init_gauge()
        return float(self.cov[i, j] - Cu[i] - Cu[j] + uCu)

    # -- current ratings ---------------------------------------------------
    def skill(self, player: str) -> float:
        return float(self.theta[self.layout.latest_index(player)])

    def sd(self, player: str) -> float:
        i = self.layout.latest_index(player)
        return float(np.sqrt(max(self._cov_rel(i, i), 0.0)))

    def rating(self, player: str) -> float:
        return float(to_pulse(self.skill(player)))

    def rating_sd(self, player: str) -> float:
        """Uncertainty expressed in PULSE display points."""
        return self.sd(player) / LOGITS_PER_PULSE_POINT

    def history(self, player: str) -> list[tuple[int, float, float]]:
        """[(day, PULSE, PULSE_sd), ...] -- the rating trajectory."""
        out = []
        base = self.layout.node_offset[player]
        for k, day in enumerate(self.layout.node_days[player]):
            i = base + k
            out.append((day,
                        float(to_pulse(self.theta[i])),
                        float(np.sqrt(max(self._cov_rel(i, i), 0.0))) / LOGITS_PER_PULSE_POINT))
        return out

    def partner_correlation(self, p1: str, p2: str) -> float:
        """Posterior correlation between two players' current ratings.

        Strongly NEGATIVE correlation is the fingerprint of partner confounding:
        the data constrains the pair, but cannot say which of the two is
        carrying it. Only a shared partner-free path through the match graph
        can break this.
        """
        i, j = self.layout.latest_index(p1), self.layout.latest_index(p2)
        denom = np.sqrt(max(self._cov_rel(i, i), 0.0) * max(self._cov_rel(j, j), 0.0))
        return float(self._cov_rel(i, j) / denom) if denom > 0 else 0.0

    # -- prediction --------------------------------------------------------
    def pair_rating(self, p1: str, p2: str) -> float:
        """The pair's own PULSE. NOT the average of two individual PULSEs."""
        t = pair_strength(self.skill(p1), self.skill(p2),
                          self.config.gamma, self.config.smooth_eps)
        return float(to_pulse(t))

    def expected_game_share(self, team_a: tuple[str, str],
                            team_b: tuple[str, str]) -> float:
        """Expected fraction of games team A wins."""
        ta = pair_strength(self.skill(team_a[0]), self.skill(team_a[1]),
                           self.config.gamma, self.config.smooth_eps)
        tb = pair_strength(self.skill(team_b[0]), self.skill(team_b[1]),
                           self.config.gamma, self.config.smooth_eps)
        return float(1.0 / (1.0 + np.exp(-(ta - tb))))

    def is_seedable(self, player: str, max_sd_points: float = 0.75) -> bool:
        """Whether a conductor should trust this rating for seeding."""
        return self.rating_sd(player) <= max_sd_points

    def leaderboard(self) -> list[dict]:
        rows = []
        for p in self.layout.players:
            rows.append(dict(
                player=p,
                pulse=round(self.rating(p), 2),
                sd=round(self.rating_sd(p), 2),
                matches=self.n_matches.get(p, 0),
                partners=self.n_partners.get(p, 0),
                entry_category=self.entry_category.get(p, "?"),
                seedable=self.is_seedable(p),
            ))
        rows.sort(key=lambda r: -r["pulse"])
        return rows


# --------------------------------------------------------------------------
# Fitting
# --------------------------------------------------------------------------

class PulseModel:
    def __init__(self, config: PulseConfig | None = None):
        self.config = config or PulseConfig()

    # -- objective ---------------------------------------------------------
    def _prepare(self, matches: Sequence[Match]):
        layout = _build_layout(matches)
        cfg = self.config

        # index arrays for vectorised match term
        idx = np.empty((len(matches), 4), dtype=np.int64)
        ga = np.empty(len(matches))
        n = np.empty(len(matches))
        for k, m in enumerate(matches):
            idx[k] = (layout.index(m.team_a[0], m.day),
                      layout.index(m.team_a[1], m.day),
                      layout.index(m.team_b[0], m.day),
                      layout.index(m.team_b[1], m.day))
            ga[k] = m.games_a
            n[k] = m.total_games

        # Entry category = the HIGHEST level a player has played in. Entering
        # a higher draw is the strongest evidence of where someone belongs; the
        # first draw they happened to appear in is not (a strong player may
        # start in a lower draw, a weak one never plays up). Open / mixed draws
        # carry no category signal, so they are skipped; players seen only in
        # such draws fall back to the middle category.
        highest: dict[str, int] = {}
        for m in matches:
            if m.category not in CATEGORIES:
                continue
            lv = CATEGORIES.index(m.category)
            for p in (*m.team_a, *m.team_b):
                if lv > highest.get(p, -1):
                    highest[p] = lv
        default = len(CATEGORIES) // 2
        entry_category = {p: CATEGORIES[highest.get(p, default)]
                          for p in layout.players}

        # drift edges: consecutive nodes of the same player
        edges_i, edges_j, edges_prec = [], [], []
        for p in layout.players:
            days = layout.node_days[p]
            base = layout.node_offset[p]
            for k in range(len(days) - 1):
                dt_years = max((days[k + 1] - days[k]) / 365.0, cfg.min_drift_years)
                edges_i.append(base + k)
                edges_j.append(base + k + 1)
                edges_prec.append(1.0 / (cfg.tau ** 2 * dt_years))

        # initial-node prior links each player's first node to its category mean
        init_node, init_cat = [], []
        for p in layout.players:
            init_node.append(layout.node_offset[p])
            init_cat.append(layout.cat_offset + layout.categories.index(entry_category[p]))

        return dict(
            layout=layout, idx=idx, games_a=ga, n_games=n,
            entry_category=entry_category,
            edges=(np.array(edges_i, dtype=np.int64),
                   np.array(edges_j, dtype=np.int64),
                   np.array(edges_prec)),
            init=(np.array(init_node, dtype=np.int64),
                  np.array(init_cat, dtype=np.int64)),
        )

    def _objective(self, x: np.ndarray, prep: dict, want_grad: bool = True):
        cfg = self.config
        idx, ga, n = prep["idx"], prep["games_a"], prep["n_games"]

        t1, t2 = x[idx[:, 0]], x[idx[:, 1]]
        t3, t4 = x[idx[:, 2]], x[idx[:, 3]]
        TA = pair_strength(t1, t2, cfg.gamma, cfg.smooth_eps)
        TB = pair_strength(t3, t4, cfg.gamma, cfg.smooth_eps)
        d = TA - TB

        # binomial game-level log-likelihood, numerically stable
        p = 1.0 / (1.0 + np.exp(-np.clip(d, -30, 30)))
        nll = -np.sum(ga * np.log(p + 1e-12) + (n - ga) * np.log(1 - p + 1e-12))

        # random-walk drift prior
        ei, ej, eprec = prep["edges"]
        if ei.size:
            diff = x[ej] - x[ei]
            nll += 0.5 * np.sum(eprec * diff ** 2)

        # entry-category prior on each player's first node
        i0, ic = prep["init"]
        dev = x[i0] - x[ic]
        nll += 0.5 * np.sum(dev ** 2) / cfg.prior_sd ** 2

        # prior on the level means: ordered, spaced by level_spread (also fixes the gauge)
        cat = x[prep["layout"].cat_offset:] - level_means(cfg.level_spread)
        nll += 0.5 * np.sum(cat ** 2) / cfg.category_prior_sd ** 2

        if not want_grad:
            return nll

        g = np.zeros_like(x)

        # d(nll)/d(d) = n*p - games_a
        dd = n * p - ga
        g1, g2 = pair_strength_grad(t1, t2, cfg.gamma, cfg.smooth_eps)
        g3, g4 = pair_strength_grad(t3, t4, cfg.gamma, cfg.smooth_eps)
        np.add.at(g, idx[:, 0], dd * g1)
        np.add.at(g, idx[:, 1], dd * g2)
        np.add.at(g, idx[:, 2], -dd * g3)
        np.add.at(g, idx[:, 3], -dd * g4)

        if ei.size:
            gd = eprec * (x[ej] - x[ei])
            np.add.at(g, ej, gd)
            np.add.at(g, ei, -gd)

        np.add.at(g, i0, dev / cfg.prior_sd ** 2)
        np.add.at(g, ic, -dev / cfg.prior_sd ** 2)
        g[prep["layout"].cat_offset:] += cat / cfg.category_prior_sd ** 2

        return nll, g

    def _hessian(self, x: np.ndarray, prep: dict) -> np.ndarray:
        """Gauss-Newton Hessian of the negative log posterior.

        Dropping the second-derivative-of-|gap| term keeps this PSD, which is
        what we want for a Laplace covariance.
        """
        cfg = self.config
        layout = prep["layout"]
        m = layout.size
        H = np.zeros((m, m))
        idx, n = prep["idx"], prep["n_games"]

        t1, t2 = x[idx[:, 0]], x[idx[:, 1]]
        t3, t4 = x[idx[:, 2]], x[idx[:, 3]]
        TA = pair_strength(t1, t2, cfg.gamma, cfg.smooth_eps)
        TB = pair_strength(t3, t4, cfg.gamma, cfg.smooth_eps)
        p = 1.0 / (1.0 + np.exp(-np.clip(TA - TB, -30, 30)))
        w = n * p * (1 - p)

        g1, g2 = pair_strength_grad(t1, t2, cfg.gamma, cfg.smooth_eps)
        g3, g4 = pair_strength_grad(t3, t4, cfg.gamma, cfg.smooth_eps)
        J = np.stack([g1, g2, -g3, -g4], axis=1)   # d(d)/d(theta) for 4 slots

        for k in range(idx.shape[0]):
            ii = idx[k]
            H[np.ix_(ii, ii)] += w[k] * np.outer(J[k], J[k])

        ei, ej, eprec = prep["edges"]
        for a, b, pr in zip(ei, ej, eprec):
            H[a, a] += pr
            H[b, b] += pr
            H[a, b] -= pr
            H[b, a] -= pr

        i0, ic = prep["init"]
        inv = 1.0 / cfg.prior_sd ** 2
        for a, c in zip(i0, ic):
            H[a, a] += inv
            H[c, c] += inv
            H[a, c] -= inv
            H[c, a] -= inv

        for c in range(layout.cat_offset, layout.size):
            H[c, c] += 1.0 / cfg.category_prior_sd ** 2

        return H

    # -- public ------------------------------------------------------------
    def fit(self, matches: Sequence[Match], verbose: bool = False) -> PulseRatings:
        prep = self._prepare(matches)
        layout = prep["layout"]

        x0 = np.zeros(layout.size)
        # warm start category means at a sensible spread
        for k, c in enumerate(layout.categories):
            x0[layout.cat_offset + k] = from_pulse(PULSE_ANCHOR + (k - 1) * self.config.level_spread)
        for p in layout.players:
            c = prep["entry_category"][p]
            x0[layout.node_offset[p]:layout.node_offset[p] + len(layout.node_days[p])] = \
                x0[layout.cat_offset + layout.categories.index(c)]

        res = minimize(lambda v: self._objective(v, prep), x0, jac=True,
                       method="L-BFGS-B",
                       options=dict(maxiter=4000, maxfun=20000, ftol=1e-12, gtol=1e-9))
        if verbose:
            print(f"  optimiser: {res.message} | nll={res.fun:.1f} | iters={res.nit}")

        x = res.x
        # centre the population so the display anchor is meaningful
        latest = np.array([layout.latest_index(p) for p in layout.players])
        shift = x[latest].mean()
        x = x - shift

        H = self._hessian(x, prep)
        cov = np.linalg.inv(H + 1e-9 * np.eye(H.shape[0]))

        n_matches: dict[str, int] = {}
        partners: dict[str, set[str]] = {}
        for m in matches:
            for team in (m.team_a, m.team_b):
                for a, b in ((team[0], team[1]), (team[1], team[0])):
                    n_matches[a] = n_matches.get(a, 0) + 1
                    partners.setdefault(a, set()).add(b)

        return PulseRatings(
            config=self.config,
            layout=layout,
            theta=x,
            cov=cov,
            category_means={c: float(to_pulse(x[layout.cat_offset + k]))
                            for k, c in enumerate(layout.categories)},
            entry_category=prep["entry_category"],
            n_matches=n_matches,
            n_partners={p: len(s) for p, s in partners.items()},
        )

    # -- evaluation --------------------------------------------------------
    def predictive_logloss(self, ratings: PulseRatings,
                           held_out: Iterable[Match]) -> tuple[float, int]:
        """Mean per-game log loss on unseen matches. Lower is better.

        Only scores matches where every player already has a rating.
        """
        total, count = 0.0, 0
        known = set(ratings.layout.players)
        for m in held_out:
            if not {*m.team_a, *m.team_b} <= known:
                continue
            p = ratings.expected_game_share(m.team_a, m.team_b)
            p = min(max(p, 1e-6), 1 - 1e-6)
            total += -(m.games_a * np.log(p) + m.games_b * np.log(1 - p))
            count += m.total_games
        return (total / count if count else float("nan")), count

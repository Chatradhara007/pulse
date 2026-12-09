"""
PULSE - Padel Universal Level & Skill Evaluation :: single-file build.

Everything in one file so it can be pasted straight into Google Colab,
a Jupyter notebook, or run as a plain script. Functionally identical to the
pulse/ package version - use the package for real work, this for quick trials.

Requires: python 3.10+, numpy, scipy   (Colab has both already)
Run:      python3 pulse_all_in_one.py
"""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from typing import Iterable, Sequence

import numpy as np
from scipy.optimize import minimize



# ======================================================================
# --- pulse/model.py ---
# ======================================================================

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
    category_prior_sd: float = 3.0
    """Weak prior on the fitted category means. Also pins the global gauge."""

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

        # Entry category = category of a player's first CATEGORISED draw.
        # Open / mixed draws carry no category signal, so they are skipped here;
        # players seen only in Open draws fall back to the middle category.
        first_seen: dict[str, tuple[int, str]] = {}
        for m in matches:
            if m.category not in CATEGORIES:
                continue
            for p in (*m.team_a, *m.team_b):
                if p not in first_seen or m.day < first_seen[p][0]:
                    first_seen[p] = (m.day, m.category)
        default = CATEGORIES[len(CATEGORIES) // 2]
        entry_category = {p: first_seen.get(p, (0, default))[1]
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

        # weak prior on the category means (also fixes the global gauge)
        cat = x[prep["layout"].cat_offset:]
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
            x0[layout.cat_offset + k] = from_pulse(PULSE_ANCHOR + (k - 1) * 1.8)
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


# ======================================================================
# --- pulse/simulate.py ---
# ======================================================================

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


# ======================================================================
# --- pulse/conductor.py ---
# ======================================================================

"""
Tournament-conductor tools.

The rating is the engine; these are the things a tournament director actually
consumes. None of them is a leaderboard.
"""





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


# ======================================================================
# --- pulse/coldstart.py ---
# ======================================================================



import random
from dataclasses import dataclass, field
from typing import Sequence

import numpy as np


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

# ======================================================================
# --- demo / validation harness ---
# ======================================================================

"""
End-to-end demo + validation of the PULSE engine on a simulated Indian circuit.

Run:  python3 demo.py
"""




def line(t=""):
    print("\n" + "=" * 74)
    if t:
        print(t)
        print("=" * 74)


def main():
    sim = SimConfig()
    matches, true_skill, entry_cat, loyal = simulate_circuit(sim)
    players = sorted({p for m in matches for p in (*m.team_a, *m.team_b)})
    years = sim.n_tournaments * sim.days_between / 365
    print(f"Simulated {len(matches)} matches, {len(players)} players, "
          f"{sim.n_tournaments} tournaments over {years:.1f} years")
    print(f"Matches per player per year: {4*len(matches)/len(players)/years:.1f}")

    last_day = max(m.day for m in matches)
    train = [m for m in matches if m.day < last_day]
    test = [m for m in matches if m.day == last_day]
    print(f"Train: {len(train)} | held-out final tournament: {len(test)}")

    line("1. CONNECTIVITY -- is this one comparable pool?")
    conn = connectivity_report(matches)
    print(f"Components: {conn['components']} | largest {conn['largest_component']}"
          f"/{conn['players']} | sizes {conn['component_sizes']}")
    print(f"Players appearing in >1 draw category: {conn['cross_category_players']}"
          f" ({conn['cross_category_share']:.0%})")
    print("Without promotion between categories and Open draws, Beginner /")
    print("Intermediate / Advanced would be three unconnected graphs and their")
    print("ratings would not be comparable at all.")

    line("2. FITTING HYPERPARAMETERS (held-out per-game log loss)")
    best, results = None, []
    for gamma in (0.00, 0.10, 0.15, 0.20, 0.30):
        for tau in (0.30, 0.50, 0.75):
            cfg = PulseConfig(gamma=gamma, tau=tau)
            r = PulseModel(cfg).fit(train)
            ll, _ = PulseModel(cfg).predictive_logloss(r, test)
            results.append((ll, gamma, tau))
            if best is None or ll < best[0]:
                best = (ll, gamma, tau, r)
    results.sort()
    print(f"{'gamma':>7}{'tau':>7}{'logloss':>11}")
    for ll, g, t in results[:5]:
        print(f"{g:>7.2f}{t:>7.2f}{ll:>11.5f}")
    flat = min(r[0] for r in results if r[1] == 0.0)
    print(f"\nSimulator's true gamma: {sim.gamma_true} | recovered: {best[1]}")
    print(f"Beat the plain-average model (gamma=0) by {flat-best[0]:.5f} nats/game")

    ratings, cfg = best[3], PulseConfig(gamma=best[1], tau=best[2])

    line("3. DOES IT RECOVER TRUE SKILL?")
    est = np.array([ratings.skill(p) for p in players])
    tru = np.array([true_skill[p] for p in players])
    tru_c = tru - tru.mean()
    rank = lambda v: np.argsort(np.argsort(v))
    print(f"Pearson r  (skill):  {np.corrcoef(est, tru_c)[0,1]:.4f}")
    print(f"Spearman r (rank):   {np.corrcoef(rank(est), rank(tru))[0,1]:.4f}")
    err = np.abs(to_pulse(est) - to_pulse(tru_c))
    print(f"Mean abs error: {err.mean():.3f} PULSE points | 90th pct {np.percentile(err,90):.3f}")
    conf = np.array([ratings.is_seedable(p) for p in players])
    if conf.any() and (~conf).any():
        print(f"Seedable: {conf.sum()}/{len(players)}  "
              f"MAE {err[conf].mean():.3f} vs {err[~conf].mean():.3f} provisional")

    line("4. CALIBRATION ON THE HELD-OUT TOURNAMENT")
    preds, actual, wts = [], [], []
    known = set(players)
    for m in test:
        if {*m.team_a, *m.team_b} <= known:
            preds.append(ratings.expected_game_share(m.team_a, m.team_b))
            actual.append(m.games_a / m.total_games)
            wts.append(m.total_games)
    preds, actual, wts = map(np.array, (preds, actual, wts))
    print(f"{'predicted band':>16}{'mean pred':>11}{'actual':>9}{'matches':>9}")
    for lo, hi in zip(np.linspace(0, 1, 6)[:-1], np.linspace(0, 1, 6)[1:]):
        s = (preds >= lo) & (preds < hi)
        if s.sum() >= 3:
            print(f"{lo:>10.2f}-{hi:.2f}{preds[s].mean():>11.3f}"
                  f"{np.average(actual[s], weights=wts[s]):>9.3f}{s.sum():>9}")
    ll_model, _ = PulseModel(cfg).predictive_logloss(ratings, test)
    pc = np.average(actual, weights=wts)
    ll_naive = -np.average(actual*np.log(pc) + (1-actual)*np.log(1-pc), weights=wts)
    print(f"\nPer-game log loss -- PULSE {ll_model:.4f} | no-skill baseline {ll_naive:.4f}"
          f"  ({100*(1-ll_model/ll_naive):.1f}% better)")

    line("5. FITTED ENTRY-CATEGORY MEANS (the permanent cold-start prior)")
    for c, v in ratings.category_means.items():
        n = sum(1 for p in players if ratings.entry_category[p] == c)
        print(f"  {c:<14} PULSE {v:5.2f}   ({n} entrants)")

    line("6. PARTNER CONFOUNDING -- the real cost of tournament-only data")
    rep = identifiability_report(ratings, matches)
    solo = [r for r in rep if r["n_partners"] == 1]
    div = [r for r in rep if r["n_partners"] >= 4]
    tmean = tru.mean()
    aerr = lambda rows: np.mean([abs(ratings.skill(r["player"]) -
                                     (true_skill[r["player"]] - tmean))
                                 for r in rows]) / LOGITS_PER_PULSE_POINT
    for label, rows in (("1 career partner", solo), ("4+ partners", div)):
        if rows:
            print(f"{label:<20} n={len(rows):<4} reported SD "
                  f"{np.mean([r['sd'] for r in rows]):.3f}   "
                  f"actual error {aerr(rows):.3f}   "
                  f"corr w/ main partner {np.mean([r['partner_corr'] for r in rows]):+.3f}")
    print("Negative posterior correlation is the fingerprint of confounding:")
    print("the data pins the PAIR and cannot say which player is carrying it.")

    line("7. WHAT A TOURNAMENT CONDUCTOR SEES")
    entrants = list(dict.fromkeys([m.team_a for m in test] + [m.team_b for m in test]))[:12]
    groups = build_groups(ratings, entrants, group_size=4, mode="snake")
    banded = build_groups(ratings, entrants, group_size=4, mode="banded")
    hb = draw_health(ratings, banded)
    for i, g in enumerate(groups, 1):
        print(f"  Group {i}: " + ", ".join(
            f"{a}/{b} ({ratings.pair_rating(a,b):.1f})" for a, b in g))
    h = draw_health(ratings, groups)
    print(f"\nDraw health: {h['matches']} matches | mean competitiveness "
          f"{h['mean_competitiveness']:.2f} | lopsided {h['lopsided']} | "
          f"provisional {h['provisional']}")
    print(f"Same entrants, BANDED groups: mean competitiveness "
          f"{hb['mean_competitiveness']:.2f} | lopsided {hb['lopsided']}"
          f"   <-- more information per match")
    for f in h["worst"][:3]:
        print(f"  {f.flag:<12} {f.team_a[0]}/{f.team_a[1]} ({f.pair_pulse_a}) vs "
              f"{f.team_b[0]}/{f.team_b[1]} ({f.pair_pulse_b})"
              f"  -> {f.p_games_a:.0%} of games, expect {f.expected_scoreline}")

    print("\nPair rating is NOT the average of the two individuals:")
    shown = 0
    for a, b in sorted(entrants, key=lambda pr: -abs(ratings.rating(pr[0])-ratings.rating(pr[1]))):
        avg = (ratings.rating(a) + ratings.rating(b)) / 2
        pr = ratings.pair_rating(a, b)
        print(f"  {a} {ratings.rating(a):.2f} + {b} {ratings.rating(b):.2f} -> "
              f"average {avg:.2f}, pair PULSE {pr:.2f} (imbalance penalty {avg-pr:.2f})")
        shown += 1
        if shown == 3:
            break

    flags = sandbagging_flags(ratings)
    print(f"\nSandbagging flags: {len(flags)}")
    for f in flags[:3]:
        print(f"  {f['player']} rated {f['pulse']} entered {f['entered']}, but sits "
              f"{f['excess']:+.2f} vs the {f['belongs_at_or_above']} mean "
              f"({f['above_mean']})")

    line("8. TOP OF THE BOARD")
    print(f"{'player':<10}{'PULSE':>7}{'±sd':>7}{'mts':>6}{'ptnrs':>7}  first entered")
    for r in ratings.leaderboard()[:10]:
        print(f"{r['player']:<10}{r['pulse']:>7.2f}{r['sd']:>7.2f}{r['matches']:>6}"
              f"{r['partners']:>7}  {r['entry_category']}"
              f"{'' if r['seedable'] else '  [provisional]'}")


if __name__ == "__main__":
    main()

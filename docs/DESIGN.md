# PULSE — Padel Universal Level & Skill Evaluation

A doubles-native, tournament-only rating engine. Not an Elo variant, not a UTR port.

---

## What PULSE is and is not

**PULSE is a rating.** It estimates how good you are right now, on a 1.00–10.00 scale,
with an explicit uncertainty. It is a prediction instrument.

**PULSE is not a ranking.** It does not reward attendance, does not accumulate points,
and does not decay for not playing (uncertainty grows instead). If you want a season
leaderboard for prestige, build it as a separate object with its own rules and label
it clearly. Conflating the two is the most common way systems in this category fail.

**The scale means something concrete.** A 1.00 PULSE gap between two *pairs* means the
stronger pair is expected to win **65% of games**. That is the definition, not a
description — the display scale is calibrated to it (`LOGITS_PER_PULSE_POINT = 0.6190`).

---

## The five decisions that define the system

### 1. Pair strength is the average *minus an imbalance penalty*

```
T = (θ₁ + θ₂)/2  −  γ·|θ₁ − θ₂|
```

Padel punishes the weaker partner. The court is small, the walls keep balls alive,
and any competent pair will hit the large majority of balls at whoever is weaker.
A pair therefore sits closer to its floor than to its mean.

This is algebraically identical to `w·min + (1−w)·max` with `w = 0.5 + γ`, but the
"average, docked for lopsidedness" form is the one to put in front of a tournament
director.

`γ = 0` recovers the tennis-doubles plain-average model. `γ = 0.5` says only the
weaker player matters. **Fit γ from real data.**

### 2. Credit assignment is the derivative — there is no separate rule

```
∂T/∂θ_weak = 0.5 + γ        ∂T/∂θ_strong = 0.5 − γ
```

At γ = 0.15 the weaker partner absorbs 65% of each update, because the model says
they carried more of the causal load. This is what kills the boosting exploit: a
strong player dragging a weak friend to a win produces a small update for the strong
player, and the weak player's gain is bounded because the model already expected the
strong player to compensate. No hand-written anti-boosting heuristic is needed.

### 3. The likelihood is at game level, not match level

Each match is `n` Bernoulli trials, `n` = games played, `p` = per-game win
probability from the pair-strength gap. Margin sensitivity and confidence weighting
both fall out of one binomial likelihood — a 6-4 6-2 carries 18 units of information,
a 6-0 6-0 carries 12.

This works far better in padel than in tennis because padel's underarm serve gives
almost no service advantage, so games-won is a much cleaner skill signal. This is
PULSE's structural advantage over UTR, not a limitation.

*Known approximations:* games within a match are treated as independent (they are
mildly correlated), and the stopping rule at 6 games is ignored. Both are standard
and the bias is small and symmetric. Golden point adds variance that is not skill —
if the feed marks golden-point games, down-weight them.

### 4. Batch whole-history fitting, not incremental updates

A tournament-only player logs a handful of matches a year. An online `Δθ = K(A−E)`
updater would never converge — σ would stay wide forever and ratings would lag a full
season. So PULSE fits **every rating over the entire match history at once** and refits
after each tournament (Whole-History Rating style, Coulom 2008).

Skill is time-varying: each player gets one node per event day, adjacent nodes linked
by a Gaussian random walk with variance `τ²·Δt`. This gives every player a rating
*trajectory*, which is what conductors and players actually want to see.

The whole Indian circuit for a year is a few thousand matches. A full refit is
seconds. You will never need the incremental version.

### 5. Uncertainty is relative, and it exposes partner confounding for free

Uncertainty comes from a Laplace approximation (Gauss-Newton Hessian, inverted).

**Critical detail:** the overall level of the population is not identifiable — adding
a constant to everyone changes no match probability. Raw marginal variance is
therefore dominated by a meaningless global offset. PULSE reports the variance of
`(player − population mean)`, which projects that gauge out. Skipping this makes
every player look wildly uncertain when the relative ordering is in fact precise.

**Partner confounding.** In tournament padel a pair is fixed for the whole event, so
a player who never switches partner is mathematically confounded with that partner:
the data pins the *pair* and cannot say which of the two is carrying it. This is a
rank deficiency, not a modelling failure — no algorithm can fix it. It shows up
automatically as inflated marginal SD plus **strong negative posterior correlation**
between the two players. `conductor.identifiability_report()` surfaces it.

Friendly play is what normally solves this. You have excluded it, so your solvents
are partner rotation, mixed doubles, and Open draws.

---

## Cold start is permanent

In a tournament-only system, cold start is not a launch phase you get past — every
event brings entrants who will never accumulate much history. So the prior is
load-bearing.

Each player's first node is drawn from their **entry category's fitted mean**, and
those category means are fitted jointly with the ratings. A first-time Beginner
entrant starts near the Beginner mean with wide uncertainty, not at a global 5.0.
Draw seeding position is additional prior signal worth adding when available.

---

## Connectivity is a first-class health metric

Ratings are only comparable **within a connected component of the match graph**. Your
three categories are three separate graphs. If nobody ever crosses between them, you
get three internally consistent scales that cannot be compared — and the system fails
at exactly the moment a conductor needs to seed across categories.

The connective tissue is:
1. **Players promoted between categories** — identity persists, so the player links
   the two graphs.
2. **Open / mixed draws** — the strongest bridge available.

`conductor.connectivity_report()` tracks components, sizes, and the share of players
appearing in more than one draw category. Watch it every event.

---

## Tournament tier never enters the rating

PULSE 250 / 500 / 1000 / Masters must **not** multiply rating movement. Opponent
strength already carries the tier's information — higher tiers contain stronger
opponents, and opponent strength is the input. Adding a tier multiplier double-counts
it and rewards showing up over playing well. Tier multipliers belong to the separate
season-ranking object, if you build one.

---

## Validation (see `demo.py`)

Simulated 22 tournaments over 2 years, 180 players, three categories with group
stages, promotion between categories, periodic Open draws, and 35% of players locked
to a single career partner. Final tournament held out.

| Check | Result |
|---|---|
| Skill recovery, Pearson r | **0.948** |
| Rank recovery, Spearman r | **0.949** |
| Mean absolute error | **0.52 PULSE points** (90th pct 1.05) |
| Per-game log loss vs no-skill baseline | 0.639 vs 0.693 (**7.7% better**) |
| Calibration | predicted 0.16/0.32/0.50/0.71/0.86 → actual 0.20/0.37/0.48/0.71/0.82 |
| Category means recovered | 2.72 / 5.10 / 7.19 (true 3.0 / 5.2 / 7.4) |
| Seedable vs provisional MAE | 0.44 vs 0.63 — uncertainty is honest |

**Confounding detection works:**

| Group | Reported SD | Actual error | Corr. with main partner |
|---|---|---|---|
| 1 career partner | 1.28 | 0.66 | **−0.88** |
| 4+ partners | 0.61 | 0.45 | −0.11 |

**Honest caveat on γ.** The simulator used γ = 0.15; the fitter recovered γ = 0.10,
and the log-loss surface is nearly flat in γ (0.001 nats/game). γ is only weakly
identified at this data volume — it needs many *imbalanced* pairs to pin down. Don't
over-tune it early. Open draws with cross-category pairings are what will identify it.

---

## What a conductor actually sees

Not a leaderboard. These:

- **Pair PULSE** — the pair's own rating, which is *not* the average of two individuals
- **Expected game share and projected scoreline** for any hypothetical matchup
- **Draw health** — mean competitiveness, count of lopsided matches, count of
  provisional players, worst three matchups, before publishing
- **Seedable vs provisional** — a plain flag, not a hidden σ
- **Sandbagging flags** — players entering below the category they belong in.
  The test is "you belong a level up", not "you're better than your peers", so
  legitimately strong players in a draw are not flagged.

### Snake vs banded groups — a real trade-off

`build_groups(mode="snake")` spreads seeds so each group has one strong pair. Fairest
qualification path. On the demo data: mean competitiveness **0.38**, six lopsided
matches.

`build_groups(mode="banded")` groups similar-strength pairs together. Same entrants:
mean competitiveness **0.72**, **zero** lopsided matches. Better experience, and far
more information per match for the engine — a 6-0 6-0 tells you almost nothing.

Banded groups need a plate/consolation draw so qualification stays meaningful. Worth
proposing to your partner company: it costs them nothing and roughly doubles your
usable signal per event.

---

## Files

```
pulse/model.py       pair aggregation, WHR-style batch fitter, Laplace uncertainty
pulse/simulate.py    synthetic circuit generator — replace with the real feed loader
pulse/conductor.py   seeding, draw health, connectivity, confounding, sandbagging
demo.py            end-to-end validation harness
```

## Next steps

1. **Load one real tournament** and refit. `Match` is the only interface — swap
   `simulate_circuit` for a loader over the partner company's feed.
2. **Re-fit γ and τ** on real data by held-out log loss. The defaults are simulation
   artefacts.
3. **Capture side of court** (drive/revés) in the schema now, even if unused in v1.
   Retrofitting is impossible, and side-specific ratings are the most defensibly
   padel-native feature available to you.
4. **Anchor the top** with national/IPF results so the Elite end of the scale is real.
5. **Watch connectivity every event.** It is the metric most likely to quietly break.

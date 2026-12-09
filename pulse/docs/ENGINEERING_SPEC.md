# PULSE engineering spec

**Audience:** the developer integrating the rating engine.
**Companion doc:** `DESIGN.md` explains *why* the model is built this way. This
doc explains *what to build*. You do not need to understand the maths to integrate
correctly, but you do need to understand the four constraints in §2 — they are the
ones that break systems when violated.

---

## 1. What the engine is

A Python library that takes a list of tournament matches and returns a rating and an
uncertainty for every player.

```
matches ──► PulseModel.fit() ──► PulseRatings object ──► ratings, predictions, diagnostics
```

It is a pure function of the match history. Same matches in, same ratings out, every
time. No hidden state, no database, no network calls.

**Stack:** Python 3.10+, numpy, scipy. That is the entire dependency list.

**Files:**

| File | Contents | Do you touch it? |
|---|---|---|
| `pulse/model.py` | The rating maths | No |
| `pulse/conductor.py` | Seeding, draw health, diagnostics | No |
| `pulse/coldstart.py` | Rollout planning and assessment (§5B) | No |
| `pulse/simulate.py` | Fake data generator for tests | Delete in production |
| `demo.py` | Validation harness | Reference only |
| `app/index.html` | Scoring app, with a JS port of the engine | See §2.5 |

**You write exactly one thing: a loader that turns our tournament data into `Match`
objects.** Everything else is done.

---

## 2. The four constraints

These are not style preferences. Each one breaks the system if violated.

### 2.1 It is a batch refit, not an incremental update

Every time the engine runs, it recomputes **every rating for every player from the
entire match history**. It does not update one player at a time.

This surprises people who have worked with Elo, where each match nudges two numbers.
PULSE is not Elo. A match played in March can still change a rating computed in
November, because new information about a shared opponent propagates backwards
through the graph.

**Implication:** there is no "add one match" API. There is only "refit everything."

**Cost:** a few thousand matches refits in seconds. Do not optimise this. It will not
be your bottleneck at any realistic scale for the Indian circuit.

**Run it:** once per tournament, after results are final. Not per request, not on a
cron every minute. Ratings only change when matches arrive.

### 2.2 Player IDs must be stable and unique

The single most likely thing to break this project.

The engine identifies players by string ID. If the same human appears as `V. Aakash`
in one draw and `Vijay A` in another, the engine sees two people. Both get wrong
ratings, and no amount of algorithm work fixes it.

**Requirements:**
- One ID per human, stable across every tournament, forever.
- Never reuse an ID.
- Never derive the ID from a name.
- Two players in the same match must have four distinct IDs (the loader rejects
  matches where they don't).

If the upstream tournament system does not have persistent player IDs, **stop and
solve that first.** It is a bigger problem than anything in the algorithm.

Build an admin merge tool early: when you discover `P1042` and `P1876` are the same
person, you need a way to merge them and refit. This will happen.

### 2.3 Games, not sets, not matches

`games_a` and `games_b` are **total games won across the whole match**.

```
6-4, 6-2   →  games_a = 12, games_b = 6
6-3, 4-6, 7-5  →  games_a = 17, games_b = 14
```

Not sets won. Not 1/0 for the winner. The whole margin-sensitivity property of the
system depends on this. If you feed it sets, you have built a worse Elo.

If upstream gives set-by-set scores, sum them in the loader. If upstream gives only
the winner, escalate — that is a data problem that materially degrades the product.

### 2.4 Tournament tier must never enter the rating

We have PULSE 250 / 500 / 1000 / Masters tiers. There will be pressure — probably from
someone reasonable — to make a Masters win move the rating more than a 250 win.

**Do not implement this.** Opponent strength already carries the tier's information:
higher tiers contain stronger opponents, and opponent strength is the input. Adding a
multiplier double-counts it and rewards attendance over performance.

If we want a prestige leaderboard, it is a **separate object** with its own table, its
own endpoint, and a different name. Rating answers "how good are you." Ranking answers
"what have you achieved this season." Do not let them touch.

---

## 3. Data contract

### Input: the `Match` object

```python
Match(
    tournament_id = "HYD-OPEN-2026-03",  # stable string per event
    day           = 412,                  # integer days from any fixed epoch
    category      = "Intermediate",       # Beginner|Intermediate|Advanced|Open
    team_a        = ("P1042", "P1187"),   # stable player IDs
    team_b        = ("P0931", "P1500"),
    games_a       = 12,
    games_b       = 6,
    stage         = "group",              # group|knockout|plate
)
```

Notes on individual fields:

- **`day`** — pick any epoch (first match date is fine) and keep it fixed forever.
  Used only for time-drift spacing, so relative gaps are what matter.
- **`category`** — the draw's category, not the player's level. `"Open"` for
  cross-category draws. Unrecognised values are treated as uncategorised, which is
  safe but loses the cold-start prior.
- **`stage`** — informational to the likelihood, but load-bearing on ingest: a
  `supertiebreak` row must be re-weighted before it reaches the engine (§3.1). Populate
  it accurately.

### 3.1 Super tie-breaks must be down-weighted

Team leagues play a **super tie-break to 10 points, win by 2** when a tie is level after
all rubbers. It is a real competitive result between two pairs, so it belongs in the
rating — but it is **not** eighteen games of evidence.

Feeding the raw points in (`games_a=11, games_b=9`) would give a single shootout more
weight than a full rubber, letting a coin flip move ratings more than a match. Since the
likelihood is binomial over games, the fix is simply to send fewer trials.

**Rule: a super tie-break exports as `1–0` to the winner, with `stage = "supertiebreak"`.**

```python
def rating_weight(match):
    if match.stage == "supertiebreak":
        return (1, 0) if match.games_a > match.games_b else (0, 1)
    return (match.games_a, match.games_b)
```

One game-unit is roughly the real information content of a shootout. The scoring app
already applies this on export, so a CSV from it is correct as-is. If you ingest league
results from any other source, apply it yourself — this is easy to miss and it silently
distorts every rating in a league.

Two related points:

- **The tie result keeps the real score.** The league table shows the decider at its
  actual points and counts it as a rubber won. Only the *rating* export is re-weighted.
- **Keep the points out of any "games won" column.** 10 points is not 10 games; summing
  them into a games tally corrupts the tiebreak arithmetic in the standings.

`stage` is stored but never read by the likelihood, so adding this value is safe for
existing data.

### Expected source table

```sql
CREATE TABLE matches (
  id             BIGSERIAL PRIMARY KEY,
  tournament_id  TEXT NOT NULL,
  played_on      DATE NOT NULL,
  category       TEXT NOT NULL,
  stage          TEXT NOT NULL DEFAULT 'group',   -- group|knockout|plate|league|americano|supertiebreak
  player_a1      TEXT NOT NULL REFERENCES players(id),
  player_a2      TEXT NOT NULL REFERENCES players(id),
  player_b1      TEXT NOT NULL REFERENCES players(id),
  player_b2      TEXT NOT NULL REFERENCES players(id),
  games_a        SMALLINT NOT NULL CHECK (games_a >= 0),
  games_b        SMALLINT NOT NULL CHECK (games_b >= 0),
  CHECK (games_a + games_b > 0),
  CHECK (cardinality(ARRAY[player_a1,player_a2,player_b1,player_b2])
       = cardinality(ARRAY(SELECT DISTINCT unnest(ARRAY[player_a1,player_a2,player_b1,player_b2]))))
);
```

### Add this column now, even though v1 ignores it

```sql
ALTER TABLE matches
  ADD COLUMN player_a1_side CHAR(1),   -- 'D' = drive/right, 'R' = revés/left
  ADD COLUMN player_a2_side CHAR(1),
  ADD COLUMN player_b1_side CHAR(1),
  ADD COLUMN player_b2_side CHAR(1);
```

Padel players are not interchangeable across the court — the revés side finishes
points, the drive side constructs them, and a strong right-side player can be
mediocre on the left. Side-specific ratings are the most defensibly padel-native
feature available to us and no competitor has it.

**It cannot be retrofitted.** Historical matches will never have this data. Every
tournament that passes without capturing it is permanently lost. Capture it from day
one even though nothing reads it yet.

### Output: the `PulseRatings` object

```python
ratings.rating("P1042")           # 6.42  — displayed PULSE, 1.00–10.00
ratings.rating_sd("P1042")        # 0.58  — uncertainty in PULSE points
ratings.is_seedable("P1042")      # True  — sd <= 0.75
ratings.history("P1042")          # [(day, pulse, sd), ...] rating trajectory
ratings.pair_rating("P1042","P1187")   # 6.18 — NOT the average of the two
ratings.expected_game_share(teamA, teamB)   # 0.63
ratings.leaderboard()             # list of dicts, sorted
```

**`pair_rating` is not the mean of two individual ratings.** Padel punishes the weaker
partner, so a pair sits closer to its floor than its average. Do not compute pair
strength in application code — always call `pair_rating()`.

### Scale semantics

A **1.00 PULSE gap between two pairs** means the stronger pair is expected to win
**65% of games**. That is the definition. Use it when writing UI copy.

Advisory display bands (`conductor.band()`): Beginner 1.0–3.0, Intermediate 3.0–5.5,
Advanced 5.5–8.0, Elite 8.0+. These label the rating; they never feed back into it.

---

## 4. Service design

```
POST /admin/refit          run after each tournament; recomputes everything
GET  /players/{id}         rating, sd, seedable, history
GET  /leaderboard          cached leaderboard
POST /draws/preview        pairs in → seeding + competitiveness out
GET  /admin/health         connectivity + confounding diagnostics
```

Reference implementation:

```python
from fastapi import FastAPI, HTTPException
from pulse.model import PulseModel, PulseConfig
from pulse import conductor as C

app = FastAPI()
_ratings = None          # replace with cache/table in production

GAMMA, TAU = 0.10, 0.50  # refit these on real data before launch — see §5

@app.post("/admin/refit")
def refit():
    global _ratings
    matches = load_matches_from_db()
    _ratings = PulseModel(PulseConfig(gamma=GAMMA, tau=TAU)).fit(matches)
    persist_ratings(_ratings)
    return {"players": len(_ratings.layout.players),
            "health": C.connectivity_report(matches)}

@app.get("/players/{pid}")
def player(pid: str):
    if pid not in _ratings.layout.players:
        raise HTTPException(404, "no rated matches for this player")
    return {"pulse": round(_ratings.rating(pid), 2),
            "sd": round(_ratings.rating_sd(pid), 2),
            "band": C.band(_ratings.rating(pid)),
            "seedable": _ratings.is_seedable(pid),
            "history": _ratings.history(pid)}
```

**Persist ratings to a table after each refit** and serve reads from it. Do not hold
the `PulseRatings` object in process memory as the source of truth — it dies on restart
and refitting on boot will make cold starts slow and flaky.

**Store the config used for each refit** (gamma, tau, engine version, match count,
timestamp). When a rating looks wrong three months from now, you will need to know
what produced it.

---

## 5. Before launch: two things must be calibrated

### 5.1 Refit gamma and tau on real data

`PulseConfig` ships with `gamma=0.15, tau=0.55`; the values in §4 (`0.10, 0.50`) are what
a grid search recovered on **simulated** data. Both are placeholders. Always pass
gamma and tau explicitly rather than relying on the library defaults, so the values in
use are visible in our code and logged with each refit.

`gamma` is the imbalance penalty — how hard padel punishes the weaker partner.
`tau` is how fast ratings move between events.

Grid-search both against held-out real tournaments using
`PulseModel.predictive_logloss()`. §5 of the Colab notebook does exactly this. The
no-skill baseline is 0.6931 — if our log loss is near that, the engine is finding no
signal and something upstream is wrong.

**Caveat:** `gamma` is only weakly identified without many *imbalanced* pairs.
Category-segregated draws produce mostly balanced pairs, so early estimates will be
noisy. Don't over-tune it. Open draws are what will eventually pin it down.

### 5.2 Verify connectivity

Ratings are only comparable **within a connected component of the match graph**. Our
three categories are three separate graphs. If nobody ever crosses between them, we
get three internally consistent scales that cannot be compared — and the product fails
at exactly the moment a conductor needs to seed across categories.

```python
C.connectivity_report(matches)
# {'components': 1, 'largest_component': 180, 'fully_connected': True,
#  'cross_category_players': 63, 'cross_category_share': 0.35}
```

**If `components > 1`, a cross-category leaderboard is meaningless.** Ship per-category
ratings only until it resolves. The connective tissue is players promoted between
categories and Open draws.

Expose this on `/admin/health` and watch it after every tournament. It is the metric
most likely to break quietly.

---

## 5A. Seeding an established population (the backfill)

Padel here is already established. The instinct is to assign everyone a starting rating
and let it evolve. **Don't** — that is Elo thinking and does not apply.

Because §2.1 refits the whole history every time, initial values are optimiser
*starting points*, not persistent state. Measured effect of getting them wrong:

| Matches played | MAE, correct prior | MAE, deliberately wrong prior | Delta |
|---|---|---|---|
| 5–9 | 0.87 | 1.40 | 0.53 |
| 10–19 | 0.67 | 0.82 | 0.15 |
| 20–39 | 0.49 | 0.55 | 0.05 |
| 40+ | 0.46 | 0.47 | 0.004 |

Ratings from the two fits correlate at 0.992. Past ~20 matches the prior is irrelevant.

**So the launch task is data volume, not initialisation.** Backfill 12–24 months of the
partner company's historical draws before launch and most active players land in the
20–40 match band immediately.

### Backfill procedure

1. **Build the player-identity layer first.** Historical draws contain name strings, not
   IDs. Expect the same person spelled several ways. This is the bulk of the work and
   the main source of bad ratings — see §2.2. Do not start ingesting until the merge
   tool exists.
2. **Ingest all of it in one pass, then refit once.** Chronological order is irrelevant;
   the fitter is order-independent. Do not refit incrementally per tournament — that
   wastes time and produces the same answer.
3. **Accept degraded old scorelines.** If pre-2025 records carry only set scores,
   approximate games (`6-3` → 6 and 3) rather than excluding the match. A slightly noisy
   match beats a missing one. Mark these rows so they can be revisited.
4. **Run `connectivity_report()` before exposing any rating.** See below.
5. **Re-fit `tau` on the backfill** (§5.1). Expect a *higher* value than a mature market
   — the Indian player pool is improving fast, and too low a `tau` will lag improving
   players by months. This is the parameter most likely to be wrong at launch.

### Gate: connectivity before publication

Historical draws are category-segregated, so day one is when the split-graph risk in
§5.2 is highest. If two years of history contain almost no cross-category play, the
backfill yields **three unconnected scales**, not one.

Make this a hard gate in the ingest pipeline:

```python
conn = C.connectivity_report(matches)
if not conn["fully_connected"]:
    # publish per-category ratings only; suppress any cross-category leaderboard
    log.warning("split graph: %s", conn["component_sizes"])
```

If it comes back split, the fix is a scheduling decision, not a code change — an early
Open draw becomes the highest-priority event on the calendar.

### Priors for genuine first-timers

Cold start is permanent (§8.5), so this path stays live forever. In descending order of
signal:

1. **Entry category** — implemented, fitted from data.
2. **Draw seeding position** — *not implemented*. Organisers seed on knowledge we don't
   have; a first-timer seeded 2nd is real information. Capture `seed_position` on the
   entry record now so it's available when we add it.
3. **Partner's rating** — weak, and note it interacts with the confounding problem in
   §6. Low priority.

### Explicitly rejected

- **Player self-rating.** Correlates poorly with actual level, biased in both
  directions, and imports the subjectivity PULSE exists to remove.
- **Hand-mapping club labels to numeric ratings.** "Advanced" is not the same level
  across clubs; a fixed conversion table bakes that inconsistency in permanently. The
  fitter already recovers what each category means empirically.

---

## 5B. Cold-start planning and assessment (`pulse/coldstart.py`)

Cold start is permanent (§8.5), and it is also the first question any prospective
organiser asks: *how long until this is useful?* That question has a module.

```python
from pulse.coldstart import plan_rollout, assess_rollout

plan = plan_rollout(pool_size=120, session_size=16, rounds=7,
                    sessions_per_week=1, max_sessions=12, loyalty=0.5)
print(plan.summary())        # pitch-ready projection
plan.sessions_for(32)        # -> sessions until 32 players can be seeded

status = assess_rollout(matches)   # real data, any format
print(status.summary())
status.comparable            # False when the graph is split
status.actions()             # ranked, data-derived next steps
```

Both run the **real engine** on simulated or real matches — no formula, no lookup
table — so the projection cannot drift from what the system actually does. A plan
over 12 sessions takes about two seconds.

### Why Americano for the cold start

In a fixed-pair draw every player has exactly one partner, so the data identifies
the *pair*, not the two people in it (§6). Americano rotates partners every round,
which is the only thing that makes individual ratings identifiable quickly. The
planner models Americano for that reason; `assess_rollout` accepts any format.

### The two quantities that trade off

- **Coverage** — distinct players rated at all. Grows with new faces.
- **Confidence** — how narrow each rating is. Grows when the *same* people play again.

The `loyalty` parameter (0…1) sets where a scene sits between them. Low loyalty
also risks a split match graph, which `assess_rollout` reports as
`comparable == False`. Surface that in the admin UI as a hard gate, exactly as in
§5.2 — a combined leaderboard across unconnected groups is meaningless.

### Expose `assess_rollout` in the admin UI

It is the single most useful screen for an operator running a new city: how many
players rated, how many seedable, whether the scale holds together, and a ranked
list of what to do next. The action list is generated from the data, not a
template, so it stays honest as the rollout matures.

---

## 6. Diagnostics to surface in the admin UI

### Partner confounding

In tournament padel a pair is fixed for the whole event. A player who never switches
partner is **mathematically confounded** with that partner: the data pins the *pair*
and cannot say which of the two is carrying it.

This is a rank deficiency in the data, not a bug. No algorithm can fix it. It shows up
as a large `sd` plus a strongly negative posterior correlation.

```python
C.identifiability_report(ratings, matches)
# → [{'player': 'P1042', 'sd': 1.28, 'n_partners': 1,
#     'main_partner': 'P1187', 'partner_corr': -0.88, 'confounded': True}, ...]
```

**UI treatment:** show these players' ratings with wide intervals, or show the pair
rating as the primary number. Do not present a confident individual rating we cannot
justify.

### Sandbagging

Category gatekeeping plus prizes rewards entering below your level.

```python
C.sandbagging_flags(ratings)
# → [{'player': 'P0931', 'pulse': 7.2, 'entered': 'Intermediate',
#     'belongs_at_or_above': 'Advanced', 'excess': 1.9}, ...]
```

The test is "you belong a level up", not "you're better than your peers", so
legitimately strong players within a draw are not flagged. Route these to a human for
review — never auto-reject an entry.

### Draw health

Before a conductor publishes a draw:

```python
groups = C.build_groups(ratings, pairs, group_size=4, mode="snake")
C.draw_health(ratings, groups)
# → {'mean_competitiveness': 0.38, 'lopsided': 6, 'provisional': 2, 'worst': [...]}
```

Two grouping modes, and the trade-off is real:

- **`"snake"`** — spreads seeds so each group has one strong pair. Fairest
  qualification path. Produces some lopsided matches.
- **`"banded"`** — groups similar-strength pairs together. On test data: mean
  competitiveness 0.72 vs 0.38, and **zero** lopsided matches. Better experience, and
  roughly double the information per match for the engine — a 6-0 6-0 tells us almost
  nothing. Needs a plate draw so qualification stays meaningful.

Expose both and let the conductor choose.

---

## 7. Acceptance tests

Port these from `demo.py`. Run against `simulate.py` output in CI.

| # | Test | Pass condition |
|---|---|---|
| 1 | Skill recovery on simulated data | Pearson r ≥ 0.90 |
| 2 | Rank recovery | Spearman r ≥ 0.90 |
| 3 | Beats no-skill baseline | held-out log loss ≤ 0.66 |
| 4 | Calibration | predicted vs actual game share within 0.06 per bin |
| 5 | Seedable players are more accurate | MAE(seedable) < MAE(provisional) |
| 6 | Confounding detected | mean partner_corr ≤ −0.5 for single-partner players |
| 7 | Determinism | same input → identical output, twice |
| 8 | Pair ≠ average | for an imbalanced pair, `pair_rating` < mean of individuals |
| 9 | Loader rejects bad rows | duplicate player in one match → rejected |
| 10 | Sandbagging detector fires | inject a known sandbagger → flagged |

Test 7 matters more than it looks. If a refit produces different numbers from
identical input, something non-deterministic has crept in (dict ordering, unseeded
RNG) and every rating becomes unauditable.

---

## 8. Known limitations — do not "fix" these

Each of these is a deliberate approximation. Read `DESIGN.md` before changing any.

1. **Games within a match are treated as independent.** They are mildly correlated.
   The bias is small and symmetric.
2. **The stopping rule at 6 games is ignored.** Standard simplification.
3. **Golden point is not modelled.** Deciding deuce on one point adds variance that
   isn't skill. If the feed marks golden-point games, they should be down-weighted —
   that is a real enhancement, unlike the two above.
4. **The population's overall level is not identifiable.** Adding a constant to
   everyone changes no prediction. The engine reports uncertainty *relative to the
   population mean* for this reason. If you see code doing gauge projection in
   `_cov_rel`, that is why — do not "simplify" it away or every player's uncertainty
   will jump to ±4.9 and look broken.
5. **Cold start is permanent, not a launch phase.** Every event brings entrants who
   will never accumulate much history. The entry-category prior is load-bearing, not
   a temporary scaffold.

---

## 9. Build order

1. **Players table with stable IDs**, plus an admin merge tool. Nothing else works
   without this.
2. **Matches table** with the side-of-court columns from §3.
3. **Loader** — the one piece of code you write. Reject bad rows loudly; never
   silently drop.
4. **Backfill 12–24 months of historical draws** and refit once (§5A). Check
   connectivity before looking at any rating — it is a hard gate, not a warning.
5. **Calibrate gamma and tau** (§5.1).
6. **Show the top 20 to two or three tournament conductors.** Ask which entries look
   wrong. This is the real acceptance test — it will teach us more than any metric,
   and it should happen before we build UI.
7. Read endpoints, then admin diagnostics, then the draw preview tool.

Do not build player-facing UI before step 6. If the ratings don't match expert
intuition, the screens are wasted work.

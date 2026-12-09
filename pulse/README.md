# PULSE — Padel Universal Level & Skill Evaluation

A doubles-native rating system for padel, plus the scoring app that feeds it.

Not an Elo variant and not a UTR port. Padel is doubles-only and its underarm
serve gives almost no service advantage, which changes what the maths should
look like — see [`docs/DESIGN.md`](docs/DESIGN.md) for why.

---

## What is in here

| Path | What it is |
|---|---|
| `pulse/` | The rating engine. Python, numpy + scipy, no other dependencies. The reference implementation. |
| `web/` | **The PULSE website** (Next.js): public ratings, tournaments, live scores, player history; Host and Admin areas. |
| `supabase/` | **The backend**: database schema + security rules, the TypeScript engine port and job (Edge Functions), tests, local seed. |
| `tools/` | Parity gate (TypeScript engine vs Python) and the local seed generator. |
| `app/index.html` | The original offline scoring app. One self-contained file — open it in a browser. |
| `demo.py` | End-to-end validation of the engine on simulated data. |
| `notebooks/` | Colab notebook, and a single-file build of the engine for pasting. |
| `docs/` | Explainer, design rationale, engineering spec, pitch material. |
| `data/` | CSV template defining the match format the engine expects. |

## Repository layout

```
pulse/
├── web/                        Next.js website (public, player, host, admin areas)
│   ├── src/app/                pages: /, /tournaments, /players, /leaderboard, /me, /host, /admin
│   ├── src/components/         shared UI (match card, live matches, nav, chart)
│   ├── src/lib/                Supabase clients, typed DB, formatting, auth helpers
│   └── e2e/                    Playwright browser tests
├── supabase/                   the entire backend
│   ├── migrations/             schema, security rules (RLS), RPCs, background jobs
│   ├── functions/              Edge Functions: rating-job, send-email, shared TS engine
│   ├── tests/database/         pgTAP tests (permissions, eligibility, host/admin rules)
│   ├── seed.sql                LOCAL test data only (generated; never run in production)
│   └── config.toml             local stack + auth settings
├── pulse/                      Python rating engine: the reference implementation
├── tools/
│   ├── parity/                 proves the TypeScript engine matches Python
│   └── seed/                   generates supabase/seed.sql
├── docs/                       design, engineering spec, roles, go-live, runbook, API contract
├── app/                        original offline scoring app (single HTML file)
├── notebooks/  data/           Colab notebook, CSV template
├── .github/workflows/ci.yml    CI: engine parity, database tests, browser tests, build
├── demo.py  test_permissions.py   Python engine validation and permission tests
└── package.json                Supabase CLI and project scripts
```

Docs: [`ROLES`](docs/ROLES.md) · [`FRONTEND_INTEGRATION`](docs/FRONTEND_INTEGRATION.md) ·
[`GO_LIVE`](docs/GO_LIVE.md) · [`RUNBOOK`](docs/RUNBOOK.md) · [`ENGINEERING_SPEC`](docs/ENGINEERING_SPEC.md)

## Run the website locally

Needs Docker Desktop, Node 22 and Python 3.12. Everything runs on your machine; nothing is sent anywhere.

```bash
npm install                                   # Supabase CLI
cp supabase/functions/.env.example supabase/functions/.env
npx supabase start                            # database, auth, realtime, functions, test inbox
cd web && npm install
cp .env.example .env.local                    # paste the anon key printed by `supabase start`
npm run dev                                   # http://localhost:3000
```

- Sign in on `/login` with the **Local testing only** panel: `admin`, `host1`, `host2`, `p01`–`p40`
  (all `@pulse.test`). The panel is compiled out of production builds.
- Emails (partner requests, confirmations) land in the local inbox at <http://localhost:54324>.
- Database admin UI: <http://localhost:54323>. Fresh test data any time: `npx supabase db reset`.

Tests: `npx supabase test db` (security and registration rules), `cd web && npx playwright test`
(full browser flows), `node tools/parity/check.ts small medium --chunked` (engine parity).
Going to production: [`docs/GO_LIVE.md`](docs/GO_LIVE.md). Operating it: [`docs/RUNBOOK.md`](docs/RUNBOOK.md).

## Start here

**If you are integrating the engine**, read
[`docs/ENGINEERING_SPEC.md`](docs/ENGINEERING_SPEC.md) first. Sections 2 and 3
contain the constraints that break the system when violated, and they are not
obvious if you have worked with Elo before.

**If you want to understand what the number means**, read
[`docs/EXPLAINED.md`](docs/EXPLAINED.md). No maths background needed.

**If you want the equations**, read [`docs/DESIGN.md`](docs/DESIGN.md).

## Run it

```bash
pip install numpy scipy
python demo.py
```

`demo.py` simulates a circuit, fits ratings, and checks the engine recovers
skills it was never shown. Expect roughly 0.95 correlation with true skill and
calibrated predictions. It takes a few seconds.

The scoring app needs nothing installed — open `app/index.html` in any browser,
including a phone. It works offline.

## The engine in five lines

```python
from pulse.model import PulseModel, PulseConfig, Match
from pulse import conductor as C

matches = load_from_your_data()                       # list[Match]
ratings = PulseModel(PulseConfig(gamma=0.10, tau=0.50)).fit(matches)

ratings.rating("player_id")          # 6.42
ratings.rating_sd("player_id")       # 0.58  — always show this
ratings.pair_rating("p1", "p2")      # NOT the average of the two
C.draw_health(ratings, groups)       # check a draw before publishing it
```

A **1.00 gap between two pairs means the stronger pair should win 65% of the
games**. That is the definition of the scale, not a description of it.

## Four things that will bite you

These are expanded in the engineering spec. They are listed here because each
one silently corrupts every rating if missed.

1. **It is a batch refit, not an incremental update.** Every run recomputes
   every rating from the entire history. There is no "add one match" API and
   you should not build one.
2. **Player IDs must be stable and unique.** If one person appears under two
   spellings, they become two players with two wrong ratings, and no amount of
   algorithm work fixes it. This is the most likely thing to break the project.
3. **Games, not sets, not match wins.** `6-4, 6-2` is `games_a=12, games_b=6`.
   Feed it sets and you have built a worse Elo.
4. **Tournament tier must never multiply the rating.** Opponent strength
   already carries that information. A prestige leaderboard is a separate
   object with a separate name.

## Two engines, one set of maths

The Python package is the source of truth. `app/index.html` embeds a JavaScript
port so ratings can be shown live on court with no connection.

They agree to **0.00005 of a rating point** on identical data. If you change
one, re-verify against the other — a silent divergence here makes the app lie,
and nobody will notice until a player disputes a number.

The in-app engine handles a **single event only**. Multi-event history stays in
Python.

## Status

Validated on simulated data. **Not yet validated on real matches** — the
numbers in the docs come from simulation and prove the engine is sound, not
that it is accurate on real players. Calibrating `gamma` and `tau` against real
results is step one of any deployment; see spec §5.

## Licence

None yet — all rights reserved by default. Decide this before the repository
goes public.

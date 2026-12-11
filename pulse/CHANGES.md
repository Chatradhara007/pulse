# Rating fix: levels on one scale (7 Dec 2026)

Players who won more were rated below others because the three levels were fitted onto
the same scale (all means about 5). Now ordered, spaced level anchors and entry category =
highest level played; engine 1.1.0. Python and TypeScript both updated, parity passes.
See `docs/RATING_METHOD.md`. Deploy `rating-job`, then Recompute ratings in Admin.

# Paid host plans (4 Dec 2026)

Anyone can buy host access: footer **Register as host** → `/host/register` (plans) →
`/host/register/details` (host details) → Razorpay Payment Link → `razorpay-webhook`
function grants the plan → confirmation email. Admins and admin-granted hosts are unchanged.

- Rules: one tournament at a time; a tournament counts when results are submitted; a
  running tournament keeps its host after the plan expires; cancelled before any match
  finished = slot back. Enforced in the database (trigger on `tournaments` insert), not the UI.
- Final confirmation popup before creating a tournament (plan hosts only).
- `/admin/hosts`: paid plans (revoke) and unpaid checkouts (Mark paid, for UPI/bank transfers).
- New: migration `20261204000100_host_plans.sql`, test `23_host_plans.test.sql`, function
  `razorpay-webhook`, email templates `host_access_granted` / `host_access_ended`.
- Go-live: apply the migration, deploy `razorpay-webhook` and `send-email`, set
  `RAZORPAY_WEBHOOK_SECRET` (Supabase) and `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` (Vercel),
  add the webhook in Razorpay (event `payment_link.paid`, URL `<project>/functions/v1/razorpay-webhook`).

# Changes · week 1 head start (28 Nov 2026)

UI redesign of the public pages, the live-site bug fixes, repo clean-up, and the
backend groundwork for the video pipeline (data contracts, settings file,
migrations M1–M4). Rating sections show as before (empty until a rating run is
published). Host screens for creating a tournament and managing sponsors rebuilt.

## Deploy order (important)

1. **Apply the 4 new migrations first** (`npx supabase db push`). The new pages read
   `tournaments.is_test`; deploying the web app before the migrations breaks Home and
   Tournaments.
2. Rating sections show by default. `NEXT_PUBLIC_SHOW_RATINGS=false` hides them.
3. Deploy the web app.
4. In Host, open each demo event and press **Mark as test**. They disappear from public
   pages; nothing is deleted.

## Before merging: run these (not possible in the environment this was built in)

```bash
cd web && npm ci && npm run typecheck && npm run lint && npm run build
npx supabase test db            # includes the new 20_cv_foundations test
cd web && npx playwright test   # CI sets NEXT_PUBLIC_SHOW_RATINGS=true for the rating tests
```

What was checked here: all 47 migrations apply cleanly on Postgres 16 (Supabase pieces
stubbed); the new database test passes 21 of 21; all 104 web files parse; a type check
with stubbed libraries found no errors in the changed code; 21 contract and settings
tests pass. The UI has **not** been viewed in a browser yet. Run `npm run dev` and
click through Home, Tournaments, a tournament, Leaderboard, a player, About and Host.

## Live-site bugs fixed

| Bug | Fix | Files |
| --- | --- | --- |
| (Ratings) | Rating sections stay on and show their normal empty states until a run is published. `NEXT_PUBLIC_SHOW_RATINGS=false` swaps them for win–loss tables | `lib/flags.ts`, `lib/results.ts` |
| A live event appeared under "Upcoming" on Home | Live events are never in Upcoming; a live event with no matches isn't shown as "on now" | `app/page.tsx` |
| Host showed "0 of 0 matches · 0%" for a live event | Shows "Live, but no matches yet" instead | `app/host/page.tsx` |
| Demo events visible | `is_test` flag + "Mark as test" button; test events hidden publicly and folded away on the host dashboard | migration M2, `host/t/[id]/test-toggle.tsx` |
| Group matches showed odd times (12:47 am) | Finished matches show "FT", not the stored start time | `components/tournament-live.tsx` |
| Names changed format between groups and knockout ("YASHWANTH / TEJA", "ANIRUDH / V") | One short form everywhere: "Krishna T. & Saran K." | `lib/format.ts` (`shortName`, `pairName`) |
| "1 categories" | `plural()` helper | `lib/format.ts`, host and tournament pages |
| Scrollbar beside the tournament tabs | Hidden | `components/tournament-live.tsx` |
| Same footnote under every group table | Shown once above the groups | `components/tournament-live.tsx` |
| Slow tournament page | Two queries that ran one after another now run in parallel | `app/tournaments/[id]/page.tsx` |

Still open: the 3–4 s load on every page. Check that Supabase and Vercel run in the
same region (both should be Mumbai, ap-south-1 / bom1). Pages read the sign-in cookie,
so they can't be cached as static pages.

## Redesign

- **Design pieces** (`components/ui.tsx`): stronger section titles with an optional label
  above, `StatStrip` (headline numbers), `CourtGraphic` (top-down padel court used as the
  brand graphic), `Icon` + `ICONS`, `SectionLink`.
- **Footer** (`components/footer.tsx`) and an **About** page (`app/about`): the rating
  explainer moved off Home.
- **Home**: headline + featured event (live or next up), stat strip (players, matches
  scored, events, live now), live matches only when something is live, upcoming, top
  men and women, recent results.
- **Tournaments**: segmented filters, cleaner cards (status-coloured date block).
- **Leaderboard**: segmented division filter and search on one row. With ratings
  switched off it becomes a podium + win–loss table.
- **Player page**: bigger header; win rate replaces "strongest pair beaten" until the
  player has a rating.
- `NEXT_PUBLIC_SHOW_RATINGS=false` hides all rating UI from players and the public
  (hosts and admins still see ratings, because seeding uses them).

No new npm packages were added (installs were blocked here). The plan's shadcn/ui,
lucide-react, Recharts and Framer Motion can replace the hand-made pieces later.

## Fonts

Inter for all text and Oswald for scores, ratings and stat numbers (was Schibsted Grotesk
and Barlow Condensed). Both load through `next/font/google` in `app/layout.tsx`; the
`.score` class in `globals.css` drops bold numbers one weight so Oswald stays crisp.

## Host screens

- **New tournament** (`app/host/tournament-form.tsx`): three steps. 1 · the event (name,
  venue, dates; deadline and description tucked behind "optional"). 2 · categories as a
  grid (Men's / Women's / Mixed / Open × Advanced / Intermediate / Beginner), tap to turn
  on. 3 · one set of rules (teams, fee, match format) for every category, with
  "Different rules for one category" for exceptions. Before, all 12 categories were
  listed with a scoring editor each. Sticky footer shows the name and a summary. Same
  `create_tournament` call. The pickleball form is unchanged.
- **Sponsors** (`app/host/t/[id]/brands.tsx`, menu item renamed from "Brands &
  sponsors"): two clear buttons, "Invite a brand" and "Add confirmed sponsor", each
  opening one panel. The invite panel is four numbered questions: which brand (typing
  searches the brand directory and fills in their email and WhatsApp), what you're
  offering, how to reach them, and the message (ready-made, tap Edit to change).
  Before, the directory search, the invite form and the add form were all on screen at
  once, and the package chosen in one form silently applied to another. After sending:
  one card with "Send on WhatsApp" and "Copy link". Same RPCs as before.

## Backend groundwork

| Item | Where |
| --- | --- |
| M1 · player handedness, preferred side, video consent, guardian consent, public-dossier opt-in + 2 player RPCs | `supabase/migrations/20261130000100_players_cv_fields.sql` |
| M2 · `tournaments.is_test` + `set_tournament_test` | `…000200_tournament_is_test.sql` |
| M3 · match `video_uri`, `video_offset_ms`, `court_id`, `point_scoring_required` + `set_match_video` | `…000300_match_video.sql` |
| M4 · court `calibration` (court_calibration.v1) + `set_court_calibration` with shape checks | `…000400_court_calibration.sql` |
| Database test for M1, M2, M4 (M3's RPC still needs a test with a full match fixture) | `supabase/tests/database/20_cv_foundations.test.sql` |
| TypeScript types for the new columns and RPCs | `web/src/lib/database.types.ts` (regenerate with `supabase gen types` to confirm) |
| 8 data contracts as Pydantic models + one sample each + tests | `contracts/`, `testdata/fixtures/` |
| All thresholds and weights in one versioned file, with per-level speed bands (V13, V14), sync tolerances (V10, V11) and venue quality gates (V1). Rating weights are placeholders marked pending | `config/rating_config.yaml` |
| Pipeline folders with owner notes | `ingest/ geometry/ perception/ events/ shots/ metrics/ rating/ platform/` |
| CI: new "Data contracts" job; e2e runs with ratings switched on | `.github/workflows/ci.yml` |

## Clean-up

- Deleted `web-old-backup/` (dead copy of two files).
- `.gitignore` now keeps model weights, videos and pipeline outputs out of git
  (`*.pt`, `*.mp4`, `*.avi`, `vision/runs/`). They were left out of this zip; your
  originals are unchanged. Move them to storage (R2 or Supabase Storage).

## Known limits

- Result tables read up to 1,000 matches per request (Supabase's default row cap). Fine
  for now (about 200 matches); move the win–loss table into a database view before
  1,000 padel matches.
- Not yet built: the player-facing form for handedness/side/consent (RPCs exist), the
  host "Add video" button, and the job queue (M5). Those are week 2–3 tasks.

## 2 Dec 2026 · claim your profile, duplicate clean-up
- Migration `20261202000100_claim_profile.sql`: imported players can be claimed. A sign-up whose verified email matches an imported record links to it automatically; otherwise the person sees "Is this you?" on /me and an admin approves in Admin → Claims. Also fixes `merge_players` failing when both records have the same name, and adds `admin_set_player_contact`.
- Admin → Players → a player without an account: "Link to a sign-in" (add their Gmail/phone ahead of time).
- `supabase/imports/padel_dedupe_preview.sql` / `padel_dedupe_apply.sql`: find and merge look-alike players.

## 3 Dec 2026 · badminton, level fix, leaderboard, scorer consistency
- `20261203000100_badminton.sql`: badminton as a third sport on the rally/game engine (BWF: 3 x 21, win by 2, 30 at 29-all; game winner serves first; no timeouts). `create_badminton_tournament`.
- `20261203000200_levels_from_entry.sql`: player levels (which decide who can enter which category) follow the level a player was rated in, not rating bands, until the level gap is set. `admin_set_levels_source('rating', reason)` switches back.
- Leaderboard: podium, stat strip, likely-range bars, shared ranks for identical ratings, W–L and partner; removed the misleading rating-band badge.
- Scorer screens: Finish is the primary (green) action on both; serving side highlighted the same way; same Undo control.

## 3 Dec 2026 · review fixes
- `20261203000300_review_fixes.sql`: original pickleball messages restored; email auto-link keeps the imported name as an alias and no longer blocks sign-up on a gender mismatch; an approved claim takes the owner's name (organiser's spelling kept as alias).
- Tests: `01_registration` states it checks rating-band levels; new `21_badminton_claims_levels` (39 checks). Full suite: 626 checks, 0 failed (local Postgres 16 with Supabase stand-ins).
- Web: home "Top men/women" use the highest level that has rated players (women had no Advanced, so the list was empty); leaderboard opens on the highest level present; profile rank counts the same level and gender; badminton leagues have no Game Breaker deciders; claim card has "None of these are me".

## 3 Dec 2026 · closing the review gaps (`20261203000400_close_gaps.sql`)
- Rating runs wait for review: Admin → Rating review shows the draft (per-level summary, biggest changes, every player) with Publish / Discard. Drafts are hidden from the public tables. Review can be switched off there.
- A player's rated level is the highest level they played in rated events (trigger on player_ratings; the published Deccan run corrected in place).
- Automatic move-up (never down) while levels follow the level played: 6+ rated matches, bottom of the likely range above 80% of their level and gender, level has 8+ such players. Recorded in player_promotions; rule adjustable (admin_set_promotion_rule).
- Badminton pools rank by BWF order (bd_tiebreak; web bdTiebreak).
- Pickleball/badminton scorer: court clash check and Change court, same as padel.
- Leaderboard and home page use player_results() instead of reading every match; the rating board shows Men / Women (one rating per player, so Mixed/Open only repeated them).
- "None of these are me" saved on the account (claim_dismissals).
- Tests: new 22_close_gaps (32 checks); 01/02/21 fixtures state review off / band levels. Full suite 658 checks, 0 failed.

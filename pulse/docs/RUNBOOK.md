# Runbook

How to operate PULSE day to day, and what to do when something looks wrong.
Almost everything is in the website's **Admin** area; SQL is only needed where noted.

## Everyday

| Task | Where |
|---|---|
| Let someone run tournaments | Admin → Hosts → enter their Gmail + reason |
| Take host access away | Admin → Hosts → Revoke |
| Make a finished tournament count toward ratings | Admin → Tournaments → open it → *Recognise* |
| Fix a wrong score | Admin → Tournaments → match → *Correct score* (reason required) |
| A match never happened / was fake | Admin → Tournaments → match → *Void* |
| Same person, two records | Admin → Players → *Possible duplicates* → open the duplicate → *Merge into* the real id |
| Known strong player with a new account | Admin → Players → player → *Level floor* (e.g. Pro) |
| Possible sandbagger | Admin → Flags → look at their matches → set a floor or mark reviewed |
| Change Pro/Medium cut-offs | Admin → Thresholds (every level is recalculated immediately) |
| See who changed what | Admin → Audit log (can't be edited or deleted) |

Nobody, including Admin, can type in a rating. Ratings change only when the match record changes,
and the engine recomputes automatically.

## Host: when things go wrong on the day

| Situation | What the host does |
|---|---|
| A team doesn't turn up | Matches → Result… → Walkover (not rated) |
| A player gets injured mid-match | Scoring screen → Record retirement (games so far are rated) |
| Player can't come, a sub is available | Entrants → Replace player (played matches keep the original player) |
| Walk-in team / phone entry | Entrants → Add a team (create the player if they're not on PULSE) |
| Category full | Teams go on the waiting list and move up automatically when someone withdraws |
| Rain / date change | Overview → Move the dates (everyone emailed; unplayed matches move too) |
| Event called off | Overview → Cancel tournament (everyone emailed) |
| Many courts at once | Match day tab (every court on one screen) + add Scorers by Gmail |
| Wrong draw published | Draw → Withdraw draw (only before any match starts) |
| Can't submit results | Every match needs a result: finish, walkover or "not played" |

## How ratings get computed

1. A change to rated results (recognise, correct, void, merge, or *Recompute*) queues a **rating run**.
2. The database starts the `rating-job` Edge Function. It works in steps of under 1 second of CPU
   (Supabase allows 2 s per call), saving its progress in Storage (`rating-jobs` bucket) between steps.
3. When finished it writes ratings, history and flags, then publishes them all at once. Levels update with it.
4. At about 1,000 players a full run is 70+ steps, roughly 1–3 minutes. Old ratings stay visible until then.

## Live scores: one-time production settings

These live in the Supabase dashboard, not in the code, so check them on every new project:

1. **Realtime → Settings → turn OFF "Allow public access".** Live channels are private
   (migration `20261003000100_hardening.sql`): only the database can publish a score, and
   viewers can only listen. With public access on, a visitor could still join a public
   channel of the same name, so switch it off once the hardening migration is deployed.
2. **Billing → turn off the spend cap** (with a billing alert), or live viewers stop at 500.
3. After deploying, open a tournament page signed out and check the green "live" dot appears.
   If it doesn't, the `anyone listens to score topics` policy on `realtime.messages` is missing.

## Correcting a knockout result after the next round started

The system refuses to change who won a knockout match once the next match involving that
team has started, because the bracket and the played match would disagree. To correct it:
an admin voids the later match (with a reason), then the result is corrected, and the bracket
rebuilds the later match with the right team. Score corrections that keep the same winner are
always allowed.

## When something is wrong

**A rating run shows "failed"** (Admin → Overview)
- A step is retried automatically; only 5 failures in a row fail a run. Read the error shown.
- "Fewer than 4 recognised matches": nothing to rate yet. Expected on a new install.
- Anything else: press *Recompute ratings now*. If it fails again, check
  Supabase dashboard → Edge Functions → `rating-job` → Logs.
- A run with no progress for 15 minutes is marked failed by the watchdog. Recompute.

**Emails not arriving** (Admin → Overview shows "emails failed")
- Supabase → Edge Functions → `send-email` → Logs. Usually the Resend key or an unverified domain.
- Unsent emails are retried 5 times. Check Resend's dashboard for bounces.

**"Ratings sit on N separate scales"**
- Some groups of players never meet (usually men's and women's). Ratings are fine *within* a group.
  The fix is scheduling, not code: run mixed or open events.

**A player disputes their rating**
- Show them their profile: every match it comes from is listed. If a result is wrong, correct it (Admin)
  and the rating follows. Never "adjust" anything else.

**Someone can't register: "You're rated Pro, so Medium isn't available"**
- Working as intended. Players can always play up, never down. If their level is genuinely wrong because
  of a bad record, fix the record. A floor can only raise a level, never lower it.

## Backups and restore test (once a quarter)

1. Supabase dashboard → Database → Backups: confirm a backup from last night exists.
2. Restore it into the **staging** project (*Restore to new project*, or download and
   `psql` into staging). Open staging's site and check a few players and tournaments.
3. Note the date and result here: `restore tested: ____`.

## Changing the engine

Never edit the engine without re-running the parity gate:

```bash
python tools/parity/export_fixtures.py small medium large
node tools/parity/check.ts small medium large --chunked     # must print PASS ×3
```

The Python package in `pulse/` is the reference; the TypeScript port in
`supabase/functions/_shared/pulse/` must match it to 0.0005 rating points.

## Local development

See the README. `npx supabase db reset` rebuilds the local database with test data at any time.

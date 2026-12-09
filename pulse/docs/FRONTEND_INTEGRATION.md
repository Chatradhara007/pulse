# Wiring a frontend to the PULSE backend

**For:** the developer connecting a frontend (any framework: React, Next.js, Vue, Flutter, plain HTML)
to PULSE. The backend is Supabase only, so there's no separate API server to call. The frontend talks to
Supabase directly with the official client, and **the database enforces every rule**. A frontend can't
break eligibility or permissions even if it gets something wrong; it can only show things badly.

The working reference implementation is `web/` in this repo. When in doubt, copy what it does.

---

## 1. The five rules

1. **Use only the public (anon/publishable) key.** Never put the `service_role` / secret key in a frontend.
2. **Read with `select`, write only with `rpc`.** Every table refuses direct insert, update and delete from the
   browser. All changes go through the functions in §5.
3. **Never decide eligibility in the frontend.** Ask the database (`eligible_categories`, `search_partners`)
   and show its answer. The rules (play up never down, the Pro-partner rule, gender, capacity, floors)
   live in one place, in the database.
4. **Show error messages exactly as returned.** RPC errors (`error.message`) are written for players, for
   example *"You can't play Medium with a Pro partner. Change category or partner."* Don't replace them with
   "Something went wrong".
5. **Nobody sets a rating.** There's no endpoint for it. Ratings change only when results change.

---

## 2. Setup

```bash
npm install @supabase/supabase-js        # + @supabase/ssr if server-rendered (Next.js, SvelteKit…)
```

```ts
import { createClient } from "@supabase/supabase-js";
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
```

| | Local (testing) | Production |
|---|---|---|
| `SUPABASE_URL` | `http://127.0.0.1:54321` | `https://<project-ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | printed by `npx supabase start` | Supabase → Project Settings → API Keys (publishable) |

**Typed API (recommended for TypeScript):** `npx supabase gen types typescript --local > database.types.ts`,
then `createClient<Database>(...)`. Every table, column and RPC argument is then type-checked.
`web/src/lib/database.types.ts` is the current copy.

Other platforms: Flutter → `supabase_flutter`; Swift/Kotlin have official clients too. Plain REST also works
(`POST /rest/v1/rpc/<name>` with `apikey` and `Authorization: Bearer <user JWT>` headers).

---

## 3. Sign-in (Google / Gmail only)

```ts
await supabase.auth.signInWithOAuth({
  provider: "google",
  options: { redirectTo: `${location.origin}/auth/callback?next=/me` },
});
```

- The callback page must exchange the code: `await supabase.auth.exchangeCodeForSession(code)`
  (server-rendered apps; see `web/src/app/auth/callback/route.ts`). Single-page apps using supabase-js in
  the browser handle this automatically.
- **Every callback URL must be allow-listed:** locally in `supabase/config.toml` → `additional_redirect_urls`;
  in production in Supabase → Authentication → URL Configuration. If your frontend runs on a different port
  or domain (for example `http://localhost:5173`), it must be added there or sign-in will fail.
- Before Google is set up (local testing), sign in with the seeded test accounts:
  `supabase.auth.signInWithPassword({ email: "p01@pulse.test", password: "pulse-dev-123" })`.
  Accounts: `admin`, `host1`, `host2`, `p01`–`p40`. Never ship this code path to production.

**After every sign-in, ask who the user is:**

```ts
const { data: me } = await supabase.rpc("whoami");
// { signed_in, email, player_id, is_host, is_admin }
```

- `player_id === null` → the user hasn't completed their profile. Show a one-time form, then call
  `complete_profile` (§5). Registration needs this.
- `is_host` → show the Host area. `is_admin` → show the Admin area. Hiding tabs is cosmetic; the database
  refuses host/admin calls from anyone without the role.

---

## 4. Reading data

Everything public can be read without signing in. Use these shapes (they're what `web/` uses).

### A match with player names, sets and tournament

```ts
const MATCH = `id, tournament_id, stage, round_label, court, scheduled_at, played_on, status,
  games_a, games_b, live_state, video_url,
  a1p:players!matches_a1_fkey(id, full_name), a2p:players!matches_a2_fkey(id, full_name),
  b1p:players!matches_b1_fkey(id, full_name), b2p:players!matches_b2_fkey(id, full_name),
  match_sets(set_no, games_a, games_b),
  tournament_categories(division, level), tournaments(id, name)`;

supabase.from("matches").select(MATCH).eq("status", "live");                    // live now
supabase.from("matches").select(MATCH).eq("tournament_id", id);                 // a tournament
supabase.from("matches").select(MATCH)                                          // a player's history
  .or(`a1.eq.${pid},a2.eq.${pid},b1.eq.${pid},b2.eq.${pid}`).order("played_on", { ascending: false });
```

`status`: `scheduled | live | final | voided`. `live_state` = `{ points: "30-15", serving: "a" | "b" }` while live.
Team A = `a1p`+`a2p`, team B = `b1p`+`b2p`. Sort `match_sets` by `set_no`.

### Other reads

| What | Query |
|---|---|
| Tournaments | `from("tournaments").select("id, name, venue, description, starts_on, ends_on, status, recognised, registration_closes_at, tournament_categories(id, division, level, max_teams, entry_fee)")` |
| Teams in a tournament | `from("entries").select("id, category_id, status, entry_players(player_id, active, players(id, full_name))").eq("tournament_id", id).eq("status", "confirmed")` |
| Player | `from("players").select("id, full_name, gender, city, aliases, merged_into").eq("id", pid)`. If `merged_into` is set, show that player instead. |
| Current ratings / leaderboard | `from("current_ratings").select("player_id, rating, sd, seedable, n_matches, players!player_ratings_player_id_fkey!inner(full_name, gender)").order("rating", { ascending: false })`; filter `players.gender` = `M` / `F` for Men's / Women's |
| Levels | `from("player_levels").select("division, level").eq("player_id", pid)`. `level` null = unrated |
| Rating over time | latest run id from `from("current_run_id").select("run_id")`, then `from("rating_history").select("day, rating").eq("run_id", run).eq("player_id", pid).order("day")` |
| Thresholds | `from("rating_config").select("*")` |

Tournament `status`: `draft` (host/admin only) → `open` → `closed` → `live` → `completed` → `submitted`.
`recognised: true` = counts toward ratings.

Private data (phone, email in `player_contacts`, partner requests, audit log) is only returned to people
allowed to see it. Others get empty results, not errors.

---

## 5. Writing data: the RPCs

Call with `const { data, error } = await supabase.rpc("name", { p_arg: value })`.
On failure, show `error.message` as-is.

### Player

| RPC | Args | Returns | Notes |
|---|---|---|---|
| `whoami` | none | `{signed_in, email, player_id, is_host, is_admin}` | call after sign-in |
| `complete_profile` | `p_full_name, p_gender ('M'\|'F'), p_phone, p_city?` | player id | once; gender can't be changed afterwards (admin only) |
| `eligible_categories` | `p_tournament` | rows `{category_id, division, level, max_teams, teams, allowed, reason}` | **use this to grey out categories and show `reason`** |
| `search_partners` | `p_category, p_query` | rows `{player_id, full_name, city, level, rating, status, reason}` | `status`: `available` / `registered` / `ineligible`. Disable non-available rows and show `reason` |
| `register_team` | `p_category, p_partner` | entry id | sends the partner an email; team confirmed when they accept |
| `register_solo` | `p_category` | entry id | "random teammate" pool |
| `respond_partner_request` | `p_request, p_accept` | `'accepted'` / `'declined'` | both players are emailed |
| `withdraw_entry` | `p_entry` | none | only while registration is open |

Pending requests for the signed-in player:
`from("partner_requests").select("id, expires_at, players!partner_requests_from_player_fkey(full_name), tournaments(name, starts_on), tournament_categories(division, level)").eq("to_player", me.player_id).eq("status", "pending")`.

### Host (their own tournaments)

| RPC | Args |
|---|---|
| `create_tournament` | `p_name, p_venue, p_description, p_starts_on, p_ends_on, p_registration_closes_at (or null), p_categories: [{division, level, max_teams, entry_fee}]` → id |
| `update_tournament` | `p_tournament, p_name, p_venue, p_description, p_starts_on, p_ends_on, p_registration_closes_at` |
| `upsert_category` / `delete_category` | `p_tournament, p_division, p_level, p_max_teams, p_entry_fee?, p_format?` / `p_category` |
| `set_tournament_status` | `p_tournament, p_status`: draft→open→closed→live→completed (and back where sensible) |
| `pair_solo_pool` | `p_category` → number of teams formed |
| `host_withdraw_entry` | `p_entry, p_reason` |
| `create_match` | `p_category, p_entry_a, p_entry_b, p_stage?, p_round_label?, p_court?, p_scheduled_at?` → id |
| `update_live_score` | `p_match, p_sets: [[6,4],[3,2]]` (all sets so far), `p_status?` (`live`/`final`), `p_live?` `{points, serving}` |
| `set_match_details` | `p_match, p_video_url` (YouTube only), `p_court?, p_scheduled_at?, p_sides?` `{a1:'D'\|'R', …}` |
| `delete_match` | `p_match` (scheduled only) |
| `submit_tournament` | `p_tournament`: locks scores for the host and asks the admin to review |

### Admin (every call needs a reason; it goes in the audit log)

`grant_host(p_email, p_reason)` · `revoke_host` · `recognise_tournament(p_tournament, p_recognised, p_reason)` ·
`admin_edit_score(p_match, p_sets, p_reason)` · `void_match` · `merge_players(p_source, p_target, p_reason)` ·
`set_player_removed` · `admin_update_player` · `set_level_floor(p_player, p_division, p_floor|null, p_reason)` ·
`set_rating_config(p_division, p_pro_min, p_medium_min, p_hysteresis, p_reason)` · `queue_recompute(p_reason)` ·
`review_sandbag_flag` · reads: `admin_health()`, `admin_players(p_query)`, `admin_duplicate_candidates()`,
`from("audit_log")`, `from("sandbag_flags")`, `from("host_grants")`.

---

## 6. Live scores (realtime)

Scores are **pushed** by the database (Realtime Broadcast). Never re-query the database on every change;
that doesn't survive thousands of viewers.

```ts
supabase.channel(`tournament:${id}`)            // or `match:${id}`, or `live` (anything live)
  .on("broadcast", { event: "score" }, ({ payload }) => patchRowInMemory(payload))
  .subscribe();
```

`payload` = `{ op, id, tournament_id, status, sets, games_a, games_b, live_state, version, result,
winner, court, round_label, scheduled_at, video_url, players }`. Ignore a payload whose `version` is lower
than the row you hold. Re-fetch only when `op` is INSERT/DELETE or `players` changed, from the CDN-cached
endpoints `/api/tournaments/:id/matches`, `/api/matches/:id`, `/api/matches?status=live` (also the
fallback: poll them every ~5 s while the channel isn't joined). Reference: `web/src/lib/use-live-matches.ts`.

### Scoring (hosts and scorers)

`apply_score(p_match, p_client_id uuid, p_op)`. Generate a fresh `client_id` per tap and keep it when
retrying: a replayed tap is applied once. Ops: `start`, `game {side}`, `new_set`, `points {points:'30-15'}`,
`serve {side}`, `undo`, `finish`, `reopen`, `set_score {sets}`. Send `device_id` and `expected_version`;
error code `PT409` means another device changed the score, so show the latest and let the person tap again.
Results: `set_match_result(p_match, 'walkover'|'retired'|'cancelled', p_winner, p_reason)`.
Scores are validated per category format (`tournament_categories.scoring`).

### Draws, courts, event tools (hosts)

`generate_draw`, `swap_draw_teams`, `publish_draw`, `unpublish_draw`, `set_courts`, `grant_scorer`,
`revoke_scorer`, `host_add_team`, `host_create_player`, `host_replace_player`, `host_search_players`,
`message_entrants`, `reschedule_tournament`, `cancel_tournament`, `set_category_scoring`.
Public reads: `draws`, `draw_entries`, `bracket_nodes` (published only), `tournament_courts`.

## 7. Display rules (so every frontend shows the same truth)

- **Rating:** two decimals (`6.42`). Show the range `rating − sd … rating + sd` ("likely 5.9–6.9").
- **Provisional** when `sd > 0.75`: label it and lead with the range. **Unrated** = no row in `current_ratings`.
- **Levels:** `beginner` / `medium` / `pro` are shown as *Beginner / Medium / Pro*; divisions `MD` / `WD` / `XD` as
  *Men's / Women's / Mixed*. `null` level = *Unrated*.
- **Dates** (`starts_on`, `played_on`, `day`) are calendar days. Show them without timezone conversion.
  Times (`scheduled_at`) are in Hyderabad time (`Asia/Kolkata`).
- **Ratings update after a tournament is recognised**, not during play. Only scores are live.
- If Admin → `admin_health().run.components > 1`, men's and women's ratings aren't on one scale yet, so don't
  show a combined men + women ranking as if it were fair.

## 8. Routes the backend links to

Emails contain links back to the site (`SITE_URL` + path). Your frontend must have these routes, or tell us
your paths and we'll change the email templates (`supabase/functions/send-email/templates.ts`):

| Email | Link |
|---|---|
| Partner request | `/me/requests/<request id>` (accept/decline screen, sign-in required) |
| Registration confirmed, paired, partner withdrew | `/me` |
| Partner declined / unavailable | `/tournaments` |
| Admin: results submitted | `/admin/tournaments/<tournament id>` |

## 9. Checklist to call it "wired"

- [ ] Uses only the anon key; reads via `select`, writes via `rpc`
- [ ] Google sign-in works and the callback URL is allow-listed; `whoami` drives navigation
- [ ] Profile completion via `complete_profile` before registering
- [ ] Registration screens use `eligible_categories` + `search_partners` and show their `reason` text
- [ ] RPC `error.message` shown to the user verbatim
- [ ] Live match screens subscribe to realtime
- [ ] The email link routes from §8 exist
- [ ] The Playwright suite in `web/e2e/` passes against your screens (or equivalent manual checks: the
      Medium + Pro refusal, a full partner registration, live score updating in a second window, a non-admin
      blocked from admin actions)

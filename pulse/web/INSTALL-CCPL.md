# CCPL Season 2 on PULSE

## 1. Database (Supabase SQL editor, in order)
1. supabase/migrations/20261020000100_league_matchday.sql   (new: battles with times/courts, line-ups at the court, Game Breaker)
2. supabase/imports/ccpl_s2.sql
   - First change `CHANGE_ME@gmail.com` (near the top) to the host's Gmail.
   - That account must have signed in to PULSE once and have host access.
   - Creates "CCPL Season 2": 8 squads, 80 players, captains, 28 battles (7 matchdays).

(Or `npx supabase db push` for the migration, then run the import in the SQL editor.)

## 2. Web
Copy web/src over yours, then: cd web; npm run build; npx vercel --prod

## 3. Match day (18 Oct, 4:00 PM)
1. Host: open CCPL Season 2 > Courts & scorers. Add each volunteer's Gmail and tick their court (Center Court / Side Court).
2. Host: Overview > Start event (scoring only works once the event is live).
3. Volunteer: sign in, open Scoring > the battle > for the next match pick both line-ups > "Reveal line-up & start scoring".
4. After each match: "Back to the battle" for the next line-up. At 3-3 the Game Breaker button appears.
5. The table, battle scores and public page update by themselves.

Only matchday 1 has published courts. For later matchdays set each battle's court on the Draw tab (Battle > Lineups & results), or give volunteers access to all courts.

-- Security hardening (7 Dec 2026 review). Additive and safe to re-run on live data.
--
-- 1. player_level_floors was readable by anyone, signed in or not. It holds the
--    admin who set a floor and the admin's written reason ("possible sandbagger",
--    "known strong player"), which is private moderation notes about named people.
--    The public level comes from player_levels (still public); the floor and its
--    reason are admin-only. No web page reads this table: admins use the RPCs.
--
-- 2. rating_runs was readable by anyone. It holds the requesting admin's account
--    id, free-text reasons and raw error messages from the rating job. The public
--    pages only ever use published runs (the leaderboard filters on published, and
--    current_run_id only looks at published runs), so the public sees those and
--    admins see everything.
--
-- 3. food_places.website and maps_url took any text. A link is rendered as a
--    clickable address, so a value like javascript:... must never be stored.
--    NOT VALID: checks every new or changed row without failing on old rows.

drop policy "public floors" on public.player_level_floors;
create policy "admins read floors" on public.player_level_floors
  for select using (public.is_admin());

drop policy "public runs" on public.rating_runs;
create policy "published runs, or admins" on public.rating_runs
  for select using (published or public.is_admin());

alter table public.food_places
  add constraint food_places_website_scheme check (website is null or website ~* '^https?://') not valid,
  add constraint food_places_maps_scheme check (maps_url is null or maps_url ~* '^https?://') not valid;

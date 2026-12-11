-- 20261207000100 (level-scoped records) and 20261207000200 (security hardening).
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000024a0', 'admin24@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000024b0', 'host24@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000024c1', 'player24@pgtap.test', now(), 'authenticated', 'authenticated');
insert into public.admins (email) values ('admin24@pgtap.test');
insert into public.players (id, full_name, gender) values
  ('X1', 'Xavier One', 'M'), ('X2', 'Xavier Two', 'M'), ('X3', 'Xavier Three', 'M'), ('X4', 'Xavier Four', 'M'),
  ('X5', 'Xavier Five', 'M'), ('X6', 'Xavier Six', 'M');
-- Supabase grants these by default; state it so the test checks row-level security, not grants.
grant select on public.player_level_floors, public.rating_runs, public.food_places to anon, authenticated;
create function pg_temp.as_(uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', $1, 'role', 'authenticated')::text, true) $$;

-- X1 plays Advanced (loses) and Intermediate (wins) in one recognised event, plus a walkover and
-- a match in an event that does not count toward ratings.
insert into public.tournaments (id, name, starts_on, ends_on, host_user, status, recognised) values
  ('24000000-0000-0000-0000-000000000001', 'Rated 24', current_date, current_date, '00000000-0000-0000-0000-0000000024b0', 'submitted', true),
  ('24000000-0000-0000-0000-000000000002', 'Unrated 24', current_date, current_date, '00000000-0000-0000-0000-0000000024b0', 'submitted', false);
insert into public.tournament_categories (id, tournament_id, division, level, max_teams) values
  ('24000000-0000-0000-0000-0000000000a1', '24000000-0000-0000-0000-000000000001', 'MD', 'pro', 8),
  ('24000000-0000-0000-0000-0000000000a2', '24000000-0000-0000-0000-000000000001', 'MD', 'medium', 8),
  ('24000000-0000-0000-0000-0000000000a3', '24000000-0000-0000-0000-000000000002', 'MD', 'pro', 8);
insert into public.matches (tournament_id, category_id, played_on, a1, a2, b1, b2, status, games_a, games_b, sets, winner) values
  ('24000000-0000-0000-0000-000000000001', '24000000-0000-0000-0000-0000000000a1', current_date, 'X1', 'X2', 'X3', 'X4', 'final', 4, 12, '[[2,6],[2,6]]', 'b'),
  ('24000000-0000-0000-0000-000000000001', '24000000-0000-0000-0000-0000000000a2', current_date, 'X1', 'X5', 'X3', 'X6', 'final', 12, 6, '[[6,3],[6,3]]', 'a'),
  ('24000000-0000-0000-0000-000000000001', '24000000-0000-0000-0000-0000000000a1', current_date, 'X1', 'X2', 'X5', 'X6', 'final', 0, 0, '[]', 'a'),
  ('24000000-0000-0000-0000-000000000002', '24000000-0000-0000-0000-0000000000a3', current_date, 'X1', 'X2', 'X3', 'X4', 'final', 12, 0, '[[6,0],[6,0]]', 'a');
update public.matches set result = 'walkover' where games_a = 0 and games_b = 0;

-- ── 1. records are counted inside one level ──────────────────────────────
select is((select won || '-' || lost from public.player_results('padel') where player_id = 'X1'), '2-1',
  'player_results adds every level together (unchanged)');
select is((select won || '-' || lost || ' ' || games_for || '-' || games_against from public.player_results_by_level('pro') where player_id = 'X1'), '0-1 4-12',
  'Advanced record: only the Advanced match, not the walkover or the unrated event');
select is((select won || '-' || lost || ' ' || games_for || '-' || games_against from public.player_results_by_level('medium') where player_id = 'X1'), '1-0 12-6',
  'Intermediate record: only the Intermediate match');
select is((select count(*)::int from public.player_results_by_level('beginner')), 0, 'a level nobody played is empty');
select is((select count(*)::int from public.player_results_by_level('pro') where player_id = 'X4'), 1, 'the other Advanced players are listed');
set local role anon;
select lives_ok($$select * from public.player_results_by_level('pro')$$, 'the public leaderboard can read it');
reset role;

-- ── 2. admin notes about players are not public ──────────────────────────
insert into public.player_level_floors (player_id, division, floor, set_by, reason)
  values ('X1', 'MD', 'pro', '00000000-0000-0000-0000-0000000024a0', 'known strong player, entered Beginner');
select set_config('request.jwt.claims', '{}', true);
set local role anon;
select is((select count(*)::int from public.player_level_floors), 0, 'the public cannot read level floors or their reasons');
reset role;
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-0000000024c1');
select is((select count(*)::int from public.player_level_floors), 0, 'nor can a signed-in player');
select pg_temp.as_('00000000-0000-0000-0000-0000000024a0');
select is((select count(*)::int from public.player_level_floors), 1, 'the admin can');
reset role;

-- ── 3. unpublished rating runs are not public ────────────────────────────
insert into public.rating_runs (status, published, error, reason) values
  ('done', true, null, 'published run'),
  ('done', false, 'internal stack trace', 'draft run');
select set_config('request.jwt.claims', '{}', true);
set local role anon;
select is((select count(*)::int from public.rating_runs where reason in ('published run','draft run')), 1, 'the public sees only the published run');
select is((select count(*)::int from public.rating_runs where error = 'internal stack trace'), 0, 'and no internal error text');
reset role;
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-0000000024c1');
select is((select count(*)::int from public.rating_runs where reason in ('published run','draft run')), 1, 'a signed-in player sees only the published run');
select pg_temp.as_('00000000-0000-0000-0000-0000000024a0');
select is((select count(*)::int from public.rating_runs where reason in ('published run','draft run')), 2, 'the admin sees every run');
reset role;
select ok((select run_id from public.current_run_id) is not null, 'the latest published run is still found');

-- ── 4. stored links must be web links ────────────────────────────────────
select throws_ok($$insert into public.food_places (name, website) values ('Bad site', 'javascript:alert(1)')$$, '23514', null,
  'a javascript: website is refused');
select throws_ok($$insert into public.food_places (name, maps_url) values ('Bad map', 'data:text/html,hi')$$, '23514', null,
  'a data: map link is refused');
select lives_ok($$insert into public.food_places (name, website, maps_url) values ('Good cafe', 'https://cafe.example', 'https://maps.example/x')$$,
  'a normal web link is accepted');

select finish();
rollback;

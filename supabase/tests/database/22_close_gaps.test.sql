-- 20261203000400_close_gaps: rating review, highest level played, move-ups,
-- BWF pool ranking, database win-loss totals, claim dismissals.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000022a0', 'admin22@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000022c1', 'player22@pgtap.test', now(), 'authenticated', 'authenticated');
insert into public.admins (email) values ('admin22@pgtap.test');
insert into public.players (id, full_name, gender) values
  ('G1', 'Gopal One', 'M'), ('G2', 'Gopal Two', 'M'), ('G3', 'Gopal Three', 'M'), ('G4', 'Gopal Four', 'M'),
  ('G5', 'Gopal Five', 'M'), ('G6', 'Gopal Six', 'M'),
  ('K1', 'Kiran One', 'M'), ('K2', 'Kiran Two', 'M'), ('K3', 'Kiran Three', 'M'), ('K4', 'Kiran Four', 'M'), ('K5', 'Kiran Five', 'M');
create function pg_temp.as_(uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', $1, 'role', 'authenticated')::text, true) $$;
create function pg_temp.run(vals jsonb) returns bigint language plpgsql as $$
declare r bigint;
begin
  delete from public.rating_runs where status = 'queued';
  insert into public.rating_runs (status) values ('running') returning id into r;
  insert into public.player_ratings (run_id, player_id, rating, sd, seedable, n_matches, n_partners, entry_category)
  select r, x ->> 'p', (x ->> 'r')::numeric, (x ->> 'sd')::numeric, false, (x ->> 'n')::int, 2, x ->> 'c'
    from jsonb_array_elements(vals) x;
  perform public.publish_rating_run(r);
  return r;
end $$;

-- ── a recognised padel event: G1 played Beginner AND Advanced ─────────────
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000022b0', 'host22@pgtap.test');
insert into public.tournaments (id, name, starts_on, ends_on, host_user, status, recognised) values
  ('22000000-0000-0000-0000-000000000001', 'Rated 22', current_date, current_date, '00000000-0000-0000-0000-0000000022b0', 'submitted', true);
insert into public.tournament_categories (id, tournament_id, division, level, max_teams) values
  ('22000000-0000-0000-0000-0000000000b1', '22000000-0000-0000-0000-000000000001', 'MD', 'beginner', 8),
  ('22000000-0000-0000-0000-0000000000a1', '22000000-0000-0000-0000-000000000001', 'MD', 'pro', 8);
insert into public.matches (tournament_id, category_id, played_on, a1, a2, b1, b2, status, games_a, games_b, sets, winner) values
  ('22000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-0000000000b1', current_date, 'G1', 'G2', 'G3', 'G4', 'final', 12, 7, '[[6,3],[6,4]]', 'a'),
  ('22000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-0000000000a1', current_date, 'G1', 'G5', 'G3', 'G6', 'final', 4, 12, '[[2,6],[2,6]]', 'b'),
  ('22000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-0000000000b1', current_date, 'G2', 'G4', 'G5', 'G6', 'final', 0, 0, '[]', 'a');
update public.matches set result = 'walkover' where a1 = 'G2' and b1 = 'G5';

-- ── 1. review before publish ─────────────────────────────────────────────
select is((select review_runs from public.rating_settings), true, 'review is on by default');
select pg_temp.run('[{"p":"G1","r":6.0,"sd":0.4,"n":8,"c":"Beginner"},{"p":"G2","r":5.0,"sd":0.4,"n":8,"c":"Beginner"}]') as r1 \gset
select is((select published from public.rating_runs where id = :r1), false, 'a finished run waits as a draft');
select is((select count(*)::int from public.current_ratings where player_id in ('G1', 'G2')), 0, 'players don''t see it yet');
set local role anon;
select is((select count(*)::int from public.player_ratings where run_id = :r1), 0, 'draft rows are hidden from the public');
reset role;
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-0000000022c1');
select is((select count(*)::int from public.player_ratings where run_id = :r1), 0, 'and from signed-in players');
select throws_ok(format('select public.admin_publish_rating_run(%s, %L)', :r1, 'by a player'), '42501', null, 'players cannot publish');
select throws_ok(format('select * from public.admin_rating_review(%s)', :r1), '42501', null, 'players cannot see the review');
select pg_temp.as_('00000000-0000-0000-0000-0000000022a0');
select is((select count(*)::int from public.admin_rating_review(:r1)), 2, 'the admin sees the draft');

-- ── 2. rated level = the highest level played ───────────────────────────
select is((select level from public.admin_rating_review(:r1) where player_id = 'G1'), 'Advanced', 'G1 played Beginner and Advanced: Advanced');
select is((select level from public.admin_rating_review(:r1) where player_id = 'G2'), 'Beginner', 'G2 only played Beginner');
select lives_ok(format('select public.admin_publish_rating_run(%s, %L)', :r1, 'numbers checked'), 'the admin publishes');
select is((select count(*)::int from public.current_ratings where player_id in ('G1', 'G2')), 2, 'now players see it');
select is((select level::text from public.player_levels where player_id = 'G1' and division = 'MD'), 'pro', 'G1 can enter Advanced');
select throws_ok(format('select public.admin_publish_rating_run(%s, %L)', :r1, 'again'), 'P0001', null, 'publishing twice is refused');
reset role;
select pg_temp.run('[{"p":"G1","r":6.1,"sd":0.4,"n":9,"c":"Beginner"}]') as r2 \gset
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-0000000022a0');
select lives_ok(format('select public.admin_discard_rating_run(%s, %L)', :r2, 'bad import'), 'a draft can be discarded');
select is((select status::text from public.rating_runs where id = :r2), 'failed', 'and is marked so');
select throws_ok(format('select public.admin_publish_rating_run(%s, %L)', :r2, 'publish it anyway'), 'P0001', null, 'a discarded run cannot be published');
select throws_ok(format('select public.admin_discard_rating_run(%s, %L)', :r1, 'try discarding'), 'P0001', null, 'a published run cannot be discarded');
reset role;

-- ── 3. automatic move-up, never down ────────────────────────────────────
update public.rating_settings set promote_min_group = 4, promote_percentile = 0.75, promote_min_matches = 6;
-- Intermediate men with no rated matches here: K1 clearly top, K2 high but unsure, K3 too few matches
select pg_temp.run('[{"p":"K1","r":8.0,"sd":0.3,"n":8,"c":"Intermediate"},{"p":"K2","r":6.9,"sd":2.0,"n":8,"c":"Intermediate"},
                     {"p":"K3","r":6.95,"sd":0.3,"n":3,"c":"Intermediate"},{"p":"K4","r":5.0,"sd":0.5,"n":8,"c":"Intermediate"},
                     {"p":"K5","r":5.2,"sd":0.5,"n":8,"c":"Intermediate"}]') as r3 \gset
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-0000000022a0');
select lives_ok(format('select public.admin_publish_rating_run(%s, %L)', :r3, 'numbers checked'), 'publish');
reset role;
select is((select level::text from public.player_levels where player_id = 'K1' and division = 'MD'), 'pro', 'a confidently top Intermediate moves up to Advanced');
select is((select level::text from public.player_levels where player_id = 'K2' and division = 'MD'), 'medium', 'a high but unsure rating does not');
select is((select level::text from public.player_levels where player_id = 'K3' and division = 'MD'), 'medium', 'nor too few matches');
select is((select from_level::text from public.player_promotions where player_id = 'K1'), 'medium', 'the move-up is recorded');
update public.rating_settings set review_runs = false;
select pg_temp.run('[{"p":"K1","r":5.0,"sd":0.3,"n":10,"c":"Intermediate"},{"p":"K4","r":7.0,"sd":0.3,"n":10,"c":"Intermediate"}]');
select is((select level::text from public.player_levels where player_id = 'K1' and division = 'MD'), 'pro', 'a later dip never moves anyone down');

-- ── 4. badminton pools: BWF order differs from pickleball ────────────────
-- three teams on one win each: X has the best game difference, Y the best point difference
select is(public.bd_tiebreak(array['00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000c']::uuid[],
  '[{"id":"00000000-0000-0000-0000-00000000000a","gf":4,"ga":2,"pf":100,"pa":99,"seed":3},
    {"id":"00000000-0000-0000-0000-00000000000b","gf":3,"ga":3,"pf":120,"pa":90,"seed":1},
    {"id":"00000000-0000-0000-0000-00000000000c","gf":2,"ga":4,"pf":80,"pa":111,"seed":2}]', '[]'),
  array['00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000c']::uuid[],
  'badminton: game difference before point difference');
select is(public.bd_tiebreak(array['00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b']::uuid[],
  '[{"id":"00000000-0000-0000-0000-00000000000a","gf":4,"ga":2,"pf":100,"pa":90,"seed":1},{"id":"00000000-0000-0000-0000-00000000000b","gf":2,"ga":4,"pf":90,"pa":100,"seed":2}]',
  '[{"a":"00000000-0000-0000-0000-00000000000a","b":"00000000-0000-0000-0000-00000000000b","w":"b"}]'),
  array['00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000a']::uuid[], 'two level: their match decides');

-- ── 5. win-loss totals ──────────────────────────────────────────────────
select is((select won || '-' || lost || ' ' || games_for || '-' || games_against from public.player_results('padel') where player_id = 'G1'), '1-1 16-19',
  'G1: one win, one loss, games added up');
select is((select played from public.player_results('padel') where player_id = 'G6'), 1, 'walkovers are left out');

-- ── 6. "None of these are me" sticks to the account ───────────────────
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-0000000022c1');
select lives_ok($$ select public.complete_profile('Gopal Kumar', 'M', '9000000022') $$, 'a newcomer signs up');
select ok(exists (select 1 from public.claim_candidates() where player_id = 'G1'), 'sees look-alike profiles');
select lives_ok($$ select public.dismiss_claim_candidates(array(select player_id from public.claim_candidates())) $$, 'says none of these are him');
select is((select count(*)::int from public.claim_candidates()), 0, 'and they stay hidden on every device');
reset role;

select finish();
rollback;

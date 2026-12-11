-- Scorer access ends when the match ends (requirement for match-day volunteers).
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@pgtap.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'host@pgtap.test',   now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 'ref@pgtap.test',    now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c2', 'ref2@pgtap.test',   now(), 'authenticated', 'authenticated');
insert into public.admins (email) values ('admin@pgtap.test');
insert into public.host_grants (email) values ('host@pgtap.test');

insert into public.players (id, full_name, gender) values
  ('L1', 'Arjun Mehta', 'M'), ('L2', 'Bharat Shah', 'M'), ('L3', 'Chirag Jain', 'M'), ('L4', 'Deepak Nair', 'M'),
  ('L5', 'Eshan Gupta', 'M'), ('L6', 'Farhan Ali', 'M'), ('L7', 'Gautam Rao', 'M'), ('L8', 'Harsh Vora', 'M');

insert into public.tournaments (id, name, starts_on, ends_on, host_user, status) values
  ('31000000-0000-0000-0000-000000000001', 'Live Cup', current_date, current_date,
   '00000000-0000-0000-0000-0000000000b1', 'live');
insert into public.tournament_categories (id, tournament_id, division, level, max_teams, scoring) values
  ('41000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'MD', 'medium', 2, 'bo3');
insert into public.entries (id, tournament_id, category_id, status, created_by) values
  ('51000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'confirmed', 'L1'),
  ('51000000-0000-0000-0000-000000000002', '31000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'confirmed', 'L3');
insert into public.entry_players (entry_id, tournament_id, division, player_id) values
  ('51000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'MD', 'L1'),
  ('51000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'MD', 'L2'),
  ('51000000-0000-0000-0000-000000000002', '31000000-0000-0000-0000-000000000001', 'MD', 'L3'),
  ('51000000-0000-0000-0000-000000000002', '31000000-0000-0000-0000-000000000001', 'MD', 'L4');

-- two matches between the same teams (M1 for the scorer, M2 not)
insert into public.matches (id, tournament_id, category_id, played_on, a1, a2, b1, b2, entry_a, entry_b) values
  ('61000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001',
   current_date, 'L1', 'L2', 'L3', 'L4', '51000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000002'),
  ('61000000-0000-0000-0000-000000000002', '31000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001',
   current_date, 'L1', 'L2', 'L3', 'L4', '51000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000002');

create function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true) $$;
create function pg_temp.m(p text) returns public.matches language sql as $$
  select * from public.matches where id = ('61000000-0000-0000-0000-00000000000' || p)::uuid $$;

-- ── scorer permissions ──────────────────────────────────────────────────
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
set local role authenticated;
select public.grant_scorer('31000000-0000-0000-0000-000000000001', 'ref@pgtap.test', array['61000000-0000-0000-0000-000000000001']::uuid[]);
select public.grant_scorer('31000000-0000-0000-0000-000000000001', 'ref2@pgtap.test');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select is((public.whoami() ->> 'is_scorer')::boolean, true, 'a scorer with an unfinished match is a scorer');
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(), '{"type":"set_score","sets":[[6,4],[6,3]]}') $$, 'scorer enters the score');
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(), '{"type":"finish"}') $$, 'scorer finishes the match');
select is(public.can_score('61000000-0000-0000-0000-000000000001'), false, 'access ends when the match is final');
select throws_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(), '{"type":"reopen"}') $$, '42501', null, 'scorer cannot reopen a finished match');
select throws_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(), '{"type":"set_score","sets":[[6,0],[6,0]]}') $$, '42501', null, 'scorer cannot rewrite a finished match');
select throws_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(), '{"type":"undo"}') $$, '42501', null, 'scorer cannot undo the finish either (host reopens if needed)');
select throws_ok($$ select public.set_match_result('61000000-0000-0000-0000-000000000001', 'retired', 'b', 'injury') $$, '42501', null, 'scorer cannot turn a finished match into a retirement');
select is((public.whoami() ->> 'is_scorer')::boolean, false, 'with nothing left to score, the scoring tab goes away');
reset role;

-- an all-matches scorer keeps access to the matches still to play, not the finished one
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
set local role authenticated;
select is(public.can_score('61000000-0000-0000-0000-000000000001'), false, 'all-matches scorer: finished match is closed');
select is(public.can_score('61000000-0000-0000-0000-000000000002'), true, 'all-matches scorer: unplayed match is open');
reset role;

-- the host can still correct it
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
set local role authenticated;
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(), '{"type":"reopen"}') $$, 'host can reopen');
reset role;
select is((pg_temp.m('1')).status, 'live'::public.match_status, 'reopened by the host');
-- reopened match is live again, so the assigned scorer may finish it again
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select is(public.can_score('61000000-0000-0000-0000-000000000001'), true, 'a match the host reopens is scoreable again by its scorer');
reset role;

-- hosts find returning players who aren't entered yet (no duplicate profiles)
insert into public.players (id, full_name, gender) values ('L9', 'Zorawarqx Returning', 'M');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
set local role authenticated;
select is((select count(*)::int from public.host_search_players('31000000-0000-0000-0000-000000000001', 'Zorawarqx')), 1,
  'host search finds a player who is not in this event yet');
select is((select player_id from public.host_search_players('31000000-0000-0000-0000-000000000001', 'a') limit 1), null,
  'one-letter searches return nothing');
select is((select player_id from public.host_search_players('31000000-0000-0000-0000-000000000001', 'ar') limit 1), 'L1',
  'players already in the event come first');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select throws_ok($$ select * from public.host_search_players('31000000-0000-0000-0000-000000000001', 'Zorawarqx') $$, '42501', null,
  'a scorer cannot search players');
reset role;

-- ── court scorers: one grant covers every match on that court, in turn ──
update public.matches set court = 'Court 1' where id = '61000000-0000-0000-0000-000000000002';
insert into public.matches (id, tournament_id, category_id, played_on, court, a1, a2, b1, b2, entry_a, entry_b) values
  ('61000000-0000-0000-0000-000000000003', '31000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001',
   current_date, 'Court 2', 'L1', 'L2', 'L3', 'L4', '51000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000002'),
  ('61000000-0000-0000-0000-000000000004', '31000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001',
   current_date, 'Court 1', 'L1', 'L2', 'L3', 'L4', '51000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000002');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
set local role authenticated;
select lives_ok($$ select public.grant_scorer('31000000-0000-0000-0000-000000000001', 'ref@pgtap.test', '{}', array['Court 1']) $$,
  'host makes ref the scorer for Court 1');
select is((select courts from public.tournament_scorers where email = 'ref@pgtap.test'), array['Court 1'], 'court grant saved (replacing the match grant)');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select is(public.can_score('61000000-0000-0000-0000-000000000002'), true, 'court scorer: match on their court');
select is(public.can_score('61000000-0000-0000-0000-000000000004'), true, 'court scorer: the next match on their court too');
select is(public.can_score('61000000-0000-0000-0000-000000000003'), false, 'court scorer: not a match on the other court');
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000002', gen_random_uuid(), '{"type":"set_score","sets":[[6,1],[6,2]]}') $$, 'court scorer scores');
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000002', gen_random_uuid(), '{"type":"finish"}') $$, 'and finishes');
select is(public.can_score('61000000-0000-0000-0000-000000000002'), false, 'court scorer: finished match closes');
select is(public.can_score('61000000-0000-0000-0000-000000000004'), true, 'court scorer: moves on to the next match by itself');
select is((public.whoami() ->> 'is_scorer')::boolean, true, 'still a scorer while their court has matches left');
reset role;
-- host moves a match to Court 1: it follows the court
update public.matches set court = 'Court 1' where id = '61000000-0000-0000-0000-000000000003';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select is(public.can_score('61000000-0000-0000-0000-000000000003'), true, 'a match moved onto their court becomes theirs');
reset role;

select * from finish();
rollback;

-- Live scoring: scorer permissions, offline replays, two-device conflicts,
-- format checks, undo of whole results, private live channels, waiting list.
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
set local role authenticated;
select throws_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(), '{"type":"start"}') $$,
  '42501', null, 'a stranger cannot score');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
set local role authenticated;
select lives_ok($$ select public.grant_scorer('31000000-0000-0000-0000-000000000001', 'ref@pgtap.test',
  array['61000000-0000-0000-0000-000000000001']::uuid[]) $$, 'host makes ref a scorer for match 1');
select lives_ok($$ select public.grant_scorer('31000000-0000-0000-0000-000000000001', 'ref2@pgtap.test') $$,
  'host makes ref2 a scorer for every match');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000001',
  '{"type":"start","device_id":"d1000000-0000-0000-0000-000000000001"}') $$, 'the scorer starts their match');
select throws_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000002', gen_random_uuid(), '{"type":"start"}') $$,
  '42501', null, 'but cannot touch a match they were not given');
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000002',
  '{"type":"game","side":"a","device_id":"d1000000-0000-0000-0000-000000000001","expected_version":1}') $$, 'game to A');
-- the same tap arrives again (signal dropped, phone retried)
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000002',
  '{"type":"game","side":"a","device_id":"d1000000-0000-0000-0000-000000000001","expected_version":1}') $$, 'replayed tap is accepted');
reset role;
select is((pg_temp.m('1')).sets, '[[1,0]]'::jsonb, 'a replayed tap is applied once, not twice');
select is((pg_temp.m('1')).version, 2, 'version counts real changes only');

-- ── two devices ─────────────────────────────────────────────────────────
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
set local role authenticated;
select throws_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(),
  '{"type":"game","side":"b","device_id":"d2000000-0000-0000-0000-000000000002","expected_version":1}') $$,
  'PT409', null, 'a tap based on a score another device has since changed is rejected');
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(),
  '{"type":"game","side":"b","device_id":"d2000000-0000-0000-0000-000000000002","expected_version":2}') $$,
  'the same tap on the latest score goes through');
reset role;
select is((pg_temp.m('1')).sets, '[[1,1]]'::jsonb, 'score after both devices');

-- undo of another device's change needs confirming
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select throws_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(),
  '{"type":"undo","device_id":"d1000000-0000-0000-0000-000000000001"}') $$,
  'PT412', null, 'undoing another device''s change asks first');
select is((select public.last_score_change('61000000-0000-0000-0000-000000000001') ->> 'by'), 'ref2@pgtap.test',
  'the scorer can see whose change the undo would remove');
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(),
  '{"type":"undo","device_id":"d1000000-0000-0000-0000-000000000001","confirm_other":true}') $$,
  'and goes through once confirmed');
reset role;
select is((pg_temp.m('1')).sets, '[[1,0]]'::jsonb, 'undo restored the score');

-- ── format checks ───────────────────────────────────────────────────────
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
set local role authenticated;
select throws_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(),
  '{"type":"set_score","sets":[[8,6]]}') $$, 'P0001', null, '8-6 is not a possible set');
select throws_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(),
  '{"type":"set_score","sets":[[6,5],[3,2]]}') $$, 'P0001', null, 'a later set cannot start before the first is finished');
select throws_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(),
  '{"type":"set_score","sets":[[6,4],[6,3],[6,1]]}') $$, 'P0001', null, 'no third set once the match is decided');
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000001', gen_random_uuid(),
  '{"type":"set_score","sets":[[6,4],[7,6]]}') $$, '6-4 7-6 is fine');
select throws_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000002', gen_random_uuid(),
  '{"type":"finish"}') $$, 'P0001', null, 'cannot finish a match with no score');

-- ── undo restores the WHOLE result ─────────────────────────────────────
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000002', gen_random_uuid(),
  '{"type":"start"}') $$, 'match 2 starts');
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000002', gen_random_uuid(),
  '{"type":"set_score","sets":[[3,2]]}') $$, 'match 2 under way');
select lives_ok($$ select public.set_match_result('61000000-0000-0000-0000-000000000002', 'retired', 'b', 'calf injury') $$,
  'retirement recorded');
reset role;
select is(((pg_temp.m('2')).result, (pg_temp.m('2')).winner::text, (pg_temp.m('2')).status::text),
  ('retired'::text, 'b'::text, 'final'::text), 'retired, B wins, final');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
set local role authenticated;
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000002', gen_random_uuid(),
  '{"type":"undo","confirm_other":true}') $$, 'host undoes the retirement');
reset role;
select is(((pg_temp.m('2')).result, (pg_temp.m('2')).winner::text, (pg_temp.m('2')).status::text, (pg_temp.m('2')).result_note),
  ('played'::text, null::text, 'live'::text, null::text), 'undo brings back a live, played match with no winner');
select is((pg_temp.m('2')).sets, '[[3,2]]'::jsonb, 'and its score');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
set local role authenticated;
select lives_ok($$ select public.set_match_result('61000000-0000-0000-0000-000000000002', 'walkover', 'a', 'no show') $$, 'walkover');
select lives_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000002', gen_random_uuid(),
  '{"type":"undo","confirm_other":true}') $$, 'a mistaken walkover can be undone directly');
reset role;
select is((pg_temp.m('2')).result, 'played', 'walkover gone after undo');

-- ── scorer access ends with the event ───────────────────────────────────
update public.tournaments set status = 'completed' where id = '31000000-0000-0000-0000-000000000001';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
set local role authenticated;
select throws_ok($$ select public.apply_score('61000000-0000-0000-0000-000000000002', gen_random_uuid(), '{"type":"game","side":"a"}') $$,
  '42501', null, 'scorers stop once the event is no longer live');
reset role;
update public.tournaments set status = 'live' where id = '31000000-0000-0000-0000-000000000001';

-- ── private live channels ───────────────────────────────────────────────
select ok((select bool_and(private) from realtime.messages where topic like 'match:%' or topic like 'tournament:%' or topic = 'live'),
  'every score broadcast is on a private channel');
select ok((select count(*) from realtime.messages where topic = 'tournament:31000000-0000-0000-0000-000000000001') > 0,
  'the tournament channel received the scores');
set local role anon;
select set_config('realtime.topic', 'tournament:31000000-0000-0000-0000-000000000001', true);
select ok((select count(*) from realtime.messages) > 0, 'a signed-out viewer can listen to a tournament channel');
select throws_ok($$ insert into realtime.messages (topic, event, payload, private)
  values ('tournament:31000000-0000-0000-0000-000000000001', 'score', '{"id":"x","version":9999}', true) $$,
  '42501', null, 'a viewer cannot publish a fake score');
select set_config('realtime.topic', 'admin-secrets', true);
select is((select count(*) from realtime.messages)::int, 0, 'and cannot listen to topics outside the score channels');
reset role;

-- ── waiting list ────────────────────────────────────────────────────────
update public.tournaments set status = 'open' where id = '31000000-0000-0000-0000-000000000001';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
set local role authenticated;
select lives_ok($$ select public.host_add_team('41000000-0000-0000-0000-000000000001', 'L5', 'L6') $$, 'host adds a walk-in team');
reset role;
select is((select e.status::text from public.entries e join public.entry_players p on p.entry_id = e.id where p.player_id = 'L5'),
  'waitlisted', 'a full category puts a new team on the waiting list');
set local role authenticated;
select lives_ok($$ select public.host_withdraw_entry('51000000-0000-0000-0000-000000000002', 'family emergency') $$,
  'a confirmed team withdraws');
reset role;
select is((select e.status::text from public.entries e join public.entry_players p on p.entry_id = e.id where p.player_id = 'L5'),
  'confirmed', 'the waiting team is promoted into the free spot');

select * from finish();
rollback;

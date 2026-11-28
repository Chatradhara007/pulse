-- Pickleball: rules, the rally engine, pool ranking, a full event, and padel left alone.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, aud, role) values
 ('00000000-0000-0000-0000-0000000097a1','h@pb.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000097a2','x@pb.test',now(),'authenticated','authenticated');
insert into public.host_grants (email) values ('h@pb.test');
create table pg_temp.ctx (k text primary key, v text); grant all on pg_temp.ctx to authenticated;
create function pg_temp.v(text) returns uuid language sql as $$ select v::uuid from pg_temp.ctx where k = $1 $$;
create function pg_temp.op(m uuid, o jsonb) returns jsonb language sql as $$ select public.apply_score(m, gen_random_uuid(), o) $$;
create function pg_temp.rallies(m uuid, sides text) returns jsonb language plpgsql as $$
declare r jsonb; c text; begin
  foreach c in array regexp_split_to_array(sides, '') loop r := pg_temp.op(m, jsonb_build_object('type', 'rally', 'side', c)); end loop;
  return r; end $$;
grant execute on function pg_temp.op(uuid, jsonb), pg_temp.rallies(uuid, text) to authenticated;
create function pg_temp.call(r jsonb) returns text language sql as $$
  select (r -> 'sets' -> -1 ->> case r -> 'live_state' ->> 'serving' when 'a' then 0 else 1 end) || '-' ||
         (r -> 'sets' -> -1 ->> case r -> 'live_state' ->> 'serving' when 'a' then 1 else 0 end) || '-' || (r -> 'live_state' ->> 'server') $$;

-- ── rules ──
select is(public.pb_rules('pb_bo3_11') ->> 'best_of', '3', 'preset: best of 3');
select is(public.scoring_rules('pb_1_15') ->> 'games', '15', 'shared machinery reads games = points to win');
select is(public.pb_score_problem('[[11,9]]', 'pb_1_11', true), null, '11-9 is a game');
select ok(public.pb_score_problem('[[12,11]]', 'pb_1_11', true) is not null, '12-11 is not a finished game under win-by-2');
select ok(public.pb_score_problem('[[12,11],[3,2]]', 'pb_bo3_11', false) is not null, '12-11 can''t be followed by another game');
select is(public.pb_score_problem('[[13,11]]', 'pb_1_11', true), null, '13-11 after deuce is fine');
select ok(public.pb_score_problem('[[12,9]]', 'pb_1_11', true) is not null, '12-9 overshoots: the game ended at 11-9');
select is(public.pb_score_problem('[[15,13]]', 'pb_1_11', true), null, '15-13 is reachable through deuce (13-13, 14-13, 15-13)');
select is(public.pb_score_problem('[[15,14]]', '{"sport":"pickleball","best_of":1,"points":11,"cap":15}', true), null, 'hard cap: 15-14 wins');
select ok(public.pb_score_problem('[[16,14]]', '{"sport":"pickleball","best_of":1,"points":11,"cap":15}', true) is not null, 'nothing past the cap');
select ok(public.pb_score_problem('[[8,11],[11,7],[11,9],[11,2]]', 'pb_bo3_11', true) is not null, 'no fourth game in best of 3');
select ok(public.pb_score_problem('[[9,7],[11,7]]', 'pb_bo3_11', false) is not null, 'game 1 must be finished before game 2');
select ok(public.pb_score_problem('[[11,7],[7,11]]', 'pb_bo3_11', true) is not null, 'cannot finish 1-1');
select is(public.pb_score_problem('[[11,7],[7,11],[9,7]]', '{"sport":"pickleball","best_of":3,"points":11,"decider_points":9}', true), null, 'shorter deciding game to 9');
select is(public.pb_rules_problem(public.pb_rules('{"sport":"pickleball","best_of":2}')), 'A pickleball match is best of 1, 3 or 5 games.', 'best of 2 refused');
select is(public.padel_set_complete('bo3', 0, 6, 4), public.set_complete('bo3', 0, 6, 4), 'padel set rules unchanged');

-- ── create a pickleball event ──
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000097a2","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ select public.create_pickleball_tournament('PB Open','','',current_date,current_date,null,'sideout','[{"division":"OD","level":"medium","format":"round_robin"}]') $$,
  '42501', null, 'hosts only');
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000097a1","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ select public.create_pickleball_tournament('PB Open','','',current_date,current_date,null,'fast','[{"division":"OD","level":"medium"}]') $$,
  '22023', null, 'scoring system required');
insert into pg_temp.ctx select 't', public.create_pickleball_tournament('PB Open','Court Club','',current_date,current_date,null,'sideout',
  '[{"division":"OD","level":"medium","format":"round_robin","scoring":"pb_bo3_11"},{"division":"XD","level":"beginner","format":"groups_knockout","scoring":"pb_1_15","knockout_scoring":"pb_bo3_11"}]')::text;
insert into pg_temp.ctx select 'c', id::text from public.tournament_categories where tournament_id = pg_temp.v('t') and division = 'OD';
select is((select sport || '/' || pb_system from public.tournaments where id = pg_temp.v('t')), 'pickleball/sideout', 'sport and system stored');
select is((select scoring::jsonb ->> 'sport' from public.tournament_categories where id = pg_temp.v('c')), 'pickleball', 'category rules are pickleball rules');
select is((select knockout_scoring::jsonb ->> 'best_of' from public.tournament_categories where tournament_id = pg_temp.v('t') and division = 'XD'), '3', 'knockout rules too');
select throws_ok($$ update public.tournament_categories set scoring = 'bo3_stb' where id = pg_temp.v('c') $$, '42501', null, 'no direct writes');
reset role;
select throws_ok($$ update public.tournament_categories set scoring = 'bo3_stb' where id = pg_temp.v('c') $$, '22023', null, 'padel rules refused in a pickleball event');
select throws_ok($$ insert into public.tournament_categories (tournament_id, division, level, max_teams, format) values (pg_temp.v('t'), 'XD', 'pro', 8, 'americano') $$,
  '22023', null, 'Americano needs Open, Men''s or Women''s (partners rotate)');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000097a1","role":"authenticated"}',true);
set local role authenticated;
insert into pg_temp.ctx select 'pt', public.create_tournament('Padel Cup','','',current_date,current_date,null,'[{"division":"OD","level":"medium"}]')::text;
reset role;
select throws_ok($$ update public.tournament_categories set scoring = 'pb_bo3_11' where tournament_id = pg_temp.v('pt') $$, '22023', null, 'pickleball rules refused in a padel event');
select is((select scoring from public.tournament_categories where tournament_id = pg_temp.v('pt')), 'bo3', 'padel default untouched');
select throws_ok($$ update public.tournaments set recognised = true where id = pg_temp.v('t') $$, 'P0001', null, 'pickleball never counts toward padel ratings');

-- ── teams, a round robin, and the rally engine ──
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000097a1","role":"authenticated"}',true);
set local role authenticated;
select public.set_courts(pg_temp.v('t'),'[{"name":"Court 1"},{"name":"Court 2"}]');
select public.set_tournament_status(pg_temp.v('t'),'open');
select throws_ok($$ update public.tournaments set pb_system = 'rally' where id = pg_temp.v('t') $$, '42501', null, 'no direct writes to the system');
do $$ declare i int; begin for i in 1..4 loop
  perform public.host_add_team(pg_temp.v('c'), public.host_create_player('PB A'||i,'M',null), public.host_create_player('PB B'||i,'F',null));
end loop; end $$;
reset role;
select is((select count(*)::int from public.players where full_name like 'PB %' and 'pickleball' = any (sports)), 8, 'entering marks players as pickleball players');
select throws_ok($$ update public.tournaments set pb_system = 'rally' where id = pg_temp.v('t') $$, 'P0001', null, 'scoring system locked once entries open');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000097a1","role":"authenticated"}',true);
set local role authenticated;
insert into pg_temp.ctx select 'd', public.generate_draw(pg_temp.v('c'),'round_robin',4,2,'custom')::text;
select is((select count(*)::int from public.draw_entries where draw_id = pg_temp.v('d') and pair_rating = 0), 4, 'no padel ratings used for seeding');
select public.publish_draw(pg_temp.v('d'), '2026-10-24 08:00+05:30', 20, null);
select public.set_tournament_status(pg_temp.v('t'),'live');
select is((select count(*)::int from public.matches where draw_id = pg_temp.v('d')), 6, 'everyone plays everyone');
insert into pg_temp.ctx select 'm', id::text from public.matches where draw_id = pg_temp.v('d') order by scheduled_at, id limit 1;

select throws_ok($$ select pg_temp.op(pg_temp.v('m'), '{"type":"game","side":"a"}') $$, '22023', null, 'padel game taps refused');
select is(pg_temp.call(pg_temp.op(pg_temp.v('m'), '{"type":"start"}')), '0-0-2', 'side-out game opens 0-0-2');
select is(pg_temp.call(pg_temp.rallies(pg_temp.v('m'), 'a')), '1-0-2', 'serving side wins: point');
select is(pg_temp.call(pg_temp.rallies(pg_temp.v('m'), 'b')), '0-1-1', 'first game, one server only: side out straight away');
select is(pg_temp.call(pg_temp.rallies(pg_temp.v('m'), 'b')), '1-1-1', 'B scores on serve');
select is(pg_temp.call(pg_temp.rallies(pg_temp.v('m'), 'a')), '1-1-2', 'B loses a rally: second server');
select is(pg_temp.call(pg_temp.rallies(pg_temp.v('m'), 'a')), '1-1-1', 'B loses again: side out to A, server 1');
select is(pg_temp.call(pg_temp.rallies(pg_temp.v('m'), 'b')), '1-1-2', 'A loses: their second server');
select lives_ok($$ select pg_temp.op(pg_temp.v('m'), '{"type":"undo"}') $$, 'undo a rally');
select is((select live_state ->> 'server' from public.matches where id = pg_temp.v('m')), '1', 'undo restores the server');
-- A serves out the game: 10 more points on serve (1-1 → 11-1)
select is((pg_temp.rallies(pg_temp.v('m'), 'aaaaaaaaaa') -> 'sets')::text, '[[11, 1], [0, 0]]', 'game ends at 11, next game opens');
select is((select live_state -> 'firsts' from public.matches where id = pg_temp.v('m'))::text, '["a", "b"]', 'B serves first in game 2');
select is(pg_temp.call((select public.match_state(m) from public.matches m where id = pg_temp.v('m'))), '0-0-2', 'game 2 opens 0-0-2 too');
select lives_ok($$ select pg_temp.op(pg_temp.v('m'), '{"type":"timeout","side":"a"}') $$, 'timeout');
select lives_ok($$ select pg_temp.op(pg_temp.v('m'), '{"type":"timeout","side":"a"}') $$, 'second timeout');
select throws_ok($$ select pg_temp.op(pg_temp.v('m'), '{"type":"timeout","side":"a"}') $$, 'P0001', null, 'two per game in games to 11');
-- B (serving, server 2) loses → side out to A; A wins 11 straight
select is((pg_temp.rallies(pg_temp.v('m'), 'aaaaaaaaaaaa') -> 'sets')::text, '[[11, 1], [11, 0]]', 'A wins 2-0');
select throws_ok($$ select pg_temp.rallies(pg_temp.v('m'), 'a') $$, 'P0001', null, 'no rallies after the match is decided');
select is((pg_temp.op(pg_temp.v('m'), '{"type":"finish"}') ->> 'winner'), 'a', 'finished: A wins');
select is((select live_state -> 'firsts' from public.matches where id = pg_temp.v('m'))::text, '["a", "b"]', 'who served first is kept with the result');
select is((select games_a || '-' || games_b from public.matches where id = pg_temp.v('m')), '22-1', 'points totals kept');

-- ── pool ranking (rulebook §7) ──
-- results: T1 beat T2 11-9; T2 beat T3 11-3; T3 beat T1 11-10 ... make a 3-way tie on wins
create table pg_temp.ids as select entry_id, seed from public.draw_entries where draw_id = pg_temp.v('d');
grant select on pg_temp.ids to authenticated;
create function pg_temp.e(n int) returns uuid language sql as $$ select entry_id from pg_temp.ids order by seed offset n - 1 limit 1 $$;
create function pg_temp.play(x int, y int, sa int, sb int) returns void language plpgsql as $$
declare mid uuid; flip boolean; begin
  select id, entry_a = pg_temp.e(y) into mid, flip from public.matches where draw_id = pg_temp.v('d')
     and ((entry_a = pg_temp.e(x) and entry_b = pg_temp.e(y)) or (entry_a = pg_temp.e(y) and entry_b = pg_temp.e(x)));
  perform public.update_live_score(mid, case when flip then jsonb_build_array(jsonb_build_array(sb, sa)) else jsonb_build_array(jsonb_build_array(sa, sb)) end, 'final');
end $$;
grant execute on function pg_temp.e(int), pg_temp.play(int, int, int, int) to authenticated;
reset role;
update public.tournament_categories set scoring = 'pb_1_11' where id = pg_temp.v('c');
update public.matches set scoring = null where draw_id = pg_temp.v('d');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000097a1","role":"authenticated"}',true);
set local role authenticated;
-- 1, 2, 3 each 2 wins (circle among them, all beat 4); differences among the three decide:
-- 1 beat 2 11-9 (+2), 2 beat 3 11-3 (+8), 3 beat 1 11-6 (+5): mini-table 1: +2-5=-3, 2: -2+8=+6, 3: -8+5=-3
select pg_temp.play(1, 2, 11, 9);
select pg_temp.play(2, 3, 11, 3);
select pg_temp.play(3, 1, 11, 6);
select pg_temp.play(1, 4, 11, 0);
select pg_temp.play(2, 4, 12, 10);
select pg_temp.play(3, 4, 11, 5);
reset role;
select is((select rank from public.group_standings(pg_temp.v('d')) where entry_id = pg_temp.e(2)), 1, '3 tied on wins: point difference among them puts team 2 first');
-- teams 1 and 3 still level (-3 each among the three): two left, their own match decides (3 beat 1)
select is((select rank from public.group_standings(pg_temp.v('d')) where entry_id = pg_temp.e(3)), 2, 'then head-to-head between the last two');
select is((select rank from public.group_standings(pg_temp.v('d')) where entry_id = pg_temp.e(4)), 4, 'no wins: last');
select is((select games_for from public.group_standings(pg_temp.v('d')) where entry_id = pg_temp.e(1)), 28, 'points for are counted');
-- a walkover counts as the win only
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000097a1","role":"authenticated"}',true);
set local role authenticated;
select public.set_match_result((select id from public.matches where draw_id = pg_temp.v('d')
  and pg_temp.e(4) in (entry_a, entry_b) and pg_temp.e(1) in (entry_a, entry_b)),
  'walkover', (select case when entry_a = pg_temp.e(1) then 'a' else 'b' end from public.matches where draw_id = pg_temp.v('d')
  and pg_temp.e(4) in (entry_a, entry_b) and pg_temp.e(1) in (entry_a, entry_b)), 'no show');
reset role;
select is((select games_for || '/' || games_against from public.group_standings(pg_temp.v('d')) where entry_id = pg_temp.e(1)), '17/20',
  'walkover: no points either way (11-0 is gone from the totals)');
select is((select won from public.group_standings(pg_temp.v('d')) where entry_id = pg_temp.e(1)), 2, 'but the win stands');

-- tie-break helper: two level, did not decide by head-to-head (no match) → pool difference
select is(public.pb_tiebreak(array['00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002']::uuid[],
  '[{"id":"00000000-0000-0000-0000-000000000001","pf":20,"pa":25,"seed":1},{"id":"00000000-0000-0000-0000-000000000002","pf":22,"pa":18,"seed":2}]', '[]'),
  array['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001']::uuid[], 'pool point difference next');
select is(public.pb_tiebreak(array['00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002']::uuid[],
  '[{"id":"00000000-0000-0000-0000-000000000001","pf":20,"pa":20,"seed":1},{"id":"00000000-0000-0000-0000-000000000002","pf":15,"pa":15,"seed":2}]', '[]'),
  array['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001']::uuid[], 'then fewest conceded (ahead of seed)');

-- ── rally scoring event ──
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000097a1","role":"authenticated"}',true);
set local role authenticated;
insert into pg_temp.ctx select 'rt', public.create_pickleball_tournament('PB Rally','','',current_date,current_date,null,'rally',
  '[{"division":"OD","level":"medium","format":"knockout","scoring":"pb_1_15"}]')::text;
insert into pg_temp.ctx select 'rc', id::text from public.tournament_categories where tournament_id = pg_temp.v('rt');
select public.set_tournament_status(pg_temp.v('rt'),'open');
do $$ declare i int; begin for i in 1..2 loop
  perform public.host_add_team(pg_temp.v('rc'), public.host_create_player('PR A'||i,'M',null), public.host_create_player('PR B'||i,'M',null));
end loop; end $$;
insert into pg_temp.ctx select 'rd', public.generate_draw(pg_temp.v('rc'),'knockout',4,2,'custom')::text;
select public.publish_draw(pg_temp.v('rd'), '2026-10-24 08:00+05:30', 20, null);
select public.set_tournament_status(pg_temp.v('rt'),'live');
insert into pg_temp.ctx select 'rm', id::text from public.matches where draw_id = pg_temp.v('rd') limit 1;
select pg_temp.op(pg_temp.v('rm'), '{"type":"start","side":"b"}');
select is((pg_temp.rallies(pg_temp.v('rm'), 'a') -> 'sets')::text, '[[1, 0]]', 'rally scoring: the receiving side scores too');
select is((select live_state ->> 'serving' from public.matches where id = pg_temp.v('rm')), 'a', 'and takes the serve');
select is((pg_temp.rallies(pg_temp.v('rm'), 'aaaaaaaaaaaaaa') -> 'sets')::text, '[[15, 0]]', 'one game to 15');
select is((pg_temp.op(pg_temp.v('rm'), '{"type":"finish"}') ->> 'winner'), 'a', 'knockout match won');

-- ── pools then knockout (the default format) ──
insert into pg_temp.ctx select 'xc', id::text from public.tournament_categories where tournament_id = pg_temp.v('t') and division = 'XD';
do $$ declare i int; begin for i in 1..8 loop
  perform public.host_add_team(pg_temp.v('xc'), public.host_create_player('PX M'||i,'M',null), public.host_create_player('PX F'||i,'F',null));
end loop; end $$;
insert into pg_temp.ctx select 'xd', public.generate_draw(pg_temp.v('xc'),'groups_knockout',4,2,'custom')::text;
select public.publish_draw(pg_temp.v('xd'), '2026-10-25 08:00+05:30', 20, null);
do $$ declare mid uuid; begin
  for mid in select id from public.matches where draw_id = pg_temp.v('xd') and stage = 'group' loop
    perform pg_temp.op(mid, '{"type":"set_score","sets":[[15,7]]}');
    perform pg_temp.op(mid, '{"type":"finish"}');
  end loop; end $$;
select is((select count(*)::int from public.matches where draw_id = pg_temp.v('xd') and stage = 'knockout'), 2, 'pool winners fill the semi-finals');
select ok((select bool_and((m.scoring::jsonb ->> 'best_of') = '3' and (m.scoring::jsonb ->> 'sport') = 'pickleball')
             from public.matches m where m.draw_id = pg_temp.v('xd') and m.stage = 'knockout'), 'knockouts use best of 3 to 11');
select ok((select bool_and(n.entry_a is not null and n.entry_b is not null) from public.bracket_nodes n where n.draw_id = pg_temp.v('xd') and n.round = 1),
  'both semi-finals have their teams');

-- ── padel scoring keeps working exactly as before ──
select throws_ok($$ select public.apply_score(gen_random_uuid(), gen_random_uuid(), '{"type":"rally","side":"a"}') $$, 'P0001', null, 'unknown match');
reset role;
select is(public.scoring_rules('bo3_stb') ->> 'decider', 'super', 'padel presets unchanged');
select is(public.score_problem('[[7,6],[6,7],[10,8]]', 'bo3_stb', true), null, 'padel super tie-break still valid');
select ok(public.score_problem('[[8,6]]', 'bo3', false) is not null, 'padel validation unchanged');
select * from finish();
rollback;

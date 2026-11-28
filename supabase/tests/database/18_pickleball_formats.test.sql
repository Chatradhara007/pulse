-- Pickleball phases 2 and 3: singles, plate, double elimination, Americano, Mexicano, ladder, league.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, aud, role) values
 ('00000000-0000-0000-0000-0000000098a0','h@pf.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000098a1','u1@pf.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000098a2','u2@pf.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000098a3','u3@pf.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000098a4','u4@pf.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000098a9','x@pf.test',now(),'authenticated','authenticated');
insert into public.host_grants (email) values ('h@pf.test');
create table pg_temp.ctx (k text primary key, v text); grant all on pg_temp.ctx to authenticated;
create function pg_temp.v(text) returns uuid language sql as $$ select v::uuid from pg_temp.ctx where k = $1 $$;
create function pg_temp.s(text) returns text language sql as $$ select v from pg_temp.ctx where k = $1 $$;
create function pg_temp.as_u(n text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000098a' || n, 'role', 'authenticated')::text, true) $$;
create function pg_temp.op(m uuid, o jsonb) returns jsonb language sql as $$ select public.apply_score(m, gen_random_uuid(), o) $$;
-- finish a match with side w winning one game 11-x (or best of 3 straight)
create function pg_temp.win(m uuid, w text, x int default 5) returns void language plpgsql as $$
declare g jsonb; best int; begin
  select (public.scoring_rules(coalesce(mm.scoring, c.scoring)) ->> 'sets')::int into best
    from public.matches mm join public.tournament_categories c on c.id = mm.category_id where mm.id = m;
  g := case when w = 'a' then jsonb_build_array(11, x) else jsonb_build_array(x, 11) end;
  perform pg_temp.op(m, jsonb_build_object('type', 'set_score', 'sets', case when best = 1 then jsonb_build_array(g) else jsonb_build_array(g, g) end));
  perform pg_temp.op(m, '{"type":"finish"}');
end $$;
grant execute on function pg_temp.as_u(text), pg_temp.op(uuid, jsonb), pg_temp.win(uuid, text, int), pg_temp.s(text) to authenticated;

-- players with accounts (for the ladder) and a host
do $$ begin
  for i in 1 .. 4 loop
    perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000098a' || i, 'role', 'authenticated')::text, true);
    perform public.complete_profile('Ladder ' || i, 'M', '98765000' || lpad(i::text, 2, '0'), 'Hyderabad');
  end loop;
end $$;
insert into pg_temp.ctx select 'u' || i, (select id from public.players where full_name = 'Ladder ' || i) from generate_series(1, 4) i;
select pg_temp.as_u('0');
set local role authenticated;

-- ════ singles ════
insert into pg_temp.ctx select 't', public.create_pickleball_tournament('PB Formats','','',current_date,current_date + 30,null,'sideout',
  '[{"division":"MS","level":"medium","format":"round_robin","scoring":"pb_1_11"},
    {"division":"OD","level":"medium","format":"knockout_plate","scoring":"pb_1_11"},
    {"division":"MD","level":"pro","format":"double_elim","scoring":"pb_1_11"},
    {"division":"OD","level":"beginner","format":"americano","scoring":"{\"sport\":\"pickleball\",\"best_of\":1,\"points\":11,\"win_by\":1}"},
    {"division":"WD","level":"medium","format":"mexicano","scoring":"pb_1_11"},
    {"division":"WS","level":"pro","format":"knockout","scoring":"pb_1_11"},
    {"division":"OD","level":"pro","format":"league","scoring":"pb_1_11"}]')::text;
insert into pg_temp.ctx select k, id::text from public.tournament_categories c,
  lateral (select case when c.division = 'MS' then 'ms' when c.format = 'knockout_plate' then 'pl' when c.format = 'double_elim' then 'de'
                       when c.format = 'americano' then 'am' when c.format = 'mexicano' then 'mx' when c.format = 'league' then 'lg' else 'ws' end k) x
 where c.tournament_id = pg_temp.v('t');
select public.set_courts(pg_temp.v('t'),'[{"name":"Court 1"},{"name":"Court 2"},{"name":"Court 3"}]');
select public.set_tournament_status(pg_temp.v('t'),'open');
do $$ declare i int; begin for i in 1..4 loop
  perform public.host_add_single(pg_temp.v('ms'), public.host_create_player('Single M'||i,'M',null));
end loop; end $$;
select throws_ok($$ select public.host_add_single(pg_temp.v('ms'), public.host_create_player('Single F','F',null)) $$, 'P0001', null, 'men''s singles is for men');
select throws_ok($$ select public.host_add_team(pg_temp.v('ms'), public.host_create_player('Two A','M',null), public.host_create_player('Two B','M',null)) $$,
  'P0001', null, 'singles takes one player per entry');
insert into pg_temp.ctx select 'msd', public.pb_generate_draw(pg_temp.v('ms'),'round_robin',4,2,'custom')::text;
select public.publish_draw(pg_temp.v('msd'), (current_date + 1)::timestamp at time zone 'Asia/Kolkata', 20, null);
select is((select count(*)::int from public.matches where draw_id = pg_temp.v('msd') and a2 is null and b2 is null), 6, 'singles matches have one player a side');
insert into pg_temp.ctx select 'm1', id::text from public.matches where draw_id = pg_temp.v('msd') order by id limit 1;
select is(pg_temp.op(pg_temp.v('m1'), '{"type":"start","side":"a"}') -> 'live_state' ->> 'server', '1', 'singles: one server');
select is((pg_temp.op(pg_temp.v('m1'), '{"type":"rally","side":"a"}') -> 'sets')::text, '[[1, 0]]', 'server scores');
select is(pg_temp.op(pg_temp.v('m1'), '{"type":"rally","side":"b"}') -> 'live_state' ->> 'serving', 'b', 'one lost rally: side out (no second server)');
select is((pg_temp.op(pg_temp.v('m1'), '{"type":"rally","side":"b"}') -> 'sets')::text, '[[1, 1]]', 'B scores on serve');
select is(pg_temp.op(pg_temp.v('m1'), '{"type":"rally","side":"a"}') -> 'live_state' ->> 'serving', 'a', 'side out back to A');
insert into pg_temp.ctx select 'pad', public.create_tournament('Padel Night','','',current_date,current_date,null,'[{"division":"OD","level":"medium"}]')::text;
reset role;
select throws_ok($$ insert into public.tournament_categories (tournament_id, division, level, max_teams) values (pg_temp.v('pad'), 'MS', 'pro', 8) $$,
  '22023', null, 'padel has no singles');
select throws_ok($$ insert into public.tournament_categories (tournament_id, division, level, max_teams, format) values (pg_temp.v('pad'), 'MD', 'pro', 8, 'ladder') $$,
  '22023', null, 'padel keeps its own formats');

-- ════ plate ════
select pg_temp.as_u('0');
set local role authenticated;
do $$ declare i int; begin for i in 1..6 loop
  perform public.host_add_team(pg_temp.v('pl'), public.host_create_player('Plate A'||i,'M',null), public.host_create_player('Plate B'||i,'F',null));
end loop; end $$;
insert into pg_temp.ctx select 'pld', public.pb_generate_draw(pg_temp.v('pl'),'knockout_plate',4,2,'custom')::text;
select is((select extra from public.draws where id = pg_temp.v('pld')), 'plate', 'plate draw');
select is((select count(*)::int from public.xb_nodes where draw_id = pg_temp.v('pld') and needed), 3, 'plate: two semis and a final');
select public.publish_draw(pg_temp.v('pld'), (current_date + 1)::timestamp at time zone 'Asia/Kolkata', 20, null);
select is((select count(*)::int from public.matches where draw_id = pg_temp.v('pld') and stage = 'knockout'), 2, 'two first-round matches (two byes)');
select pg_temp.win(id, 'a') from public.matches where draw_id = pg_temp.v('pld') and stage = 'knockout' and draw_round = 1;
select is((select count(*)::int from public.matches where draw_id = pg_temp.v('pld') and stage = 'plate'), 1,
  'both first-round losers face byes in the plate semis, so the plate final is set straight away');
select ok((select m.entry_a is not null and m.entry_b is not null from public.matches m where m.draw_id = pg_temp.v('pld') and m.stage = 'plate'), 'with both losers');

-- ════ double elimination ════
select throws_ok($$ select public.create_pickleball_tournament('Rally DE','','',current_date,current_date,null,'rally','[{"division":"MD","level":"pro","format":"double_elim"}]') $$,
  '22023', null, 'rally scoring is refused in double-elimination doubles');
select lives_ok($$ select public.create_pickleball_tournament('Rally DE singles','','',current_date,current_date,null,'rally','[{"division":"MS","level":"pro","format":"double_elim"}]') $$,
  'but allowed in singles');
do $$ declare i int; begin for i in 1..4 loop
  perform public.host_add_team(pg_temp.v('de'), public.host_create_player('DE A'||i,'M',null), public.host_create_player('DE B'||i,'M',null));
end loop; end $$;
insert into pg_temp.ctx select 'ded', public.pb_generate_draw(pg_temp.v('de'),'double_elim',4,2,'custom')::text;
select is((select string_agg(bracket || round, ',' order by bracket, round) from public.xb_nodes where draw_id = pg_temp.v('ded')),
  'final1,losers1,losers2,reset1', 'losers bracket, grand final and a decider slot');
select public.publish_draw(pg_temp.v('ded'), (current_date + 1)::timestamp at time zone 'Asia/Kolkata', 20, null);
create table pg_temp.seeds as select seed, entry_id from public.draw_entries where draw_id = pg_temp.v('ded');
grant select on pg_temp.seeds to authenticated;
-- first round: seeds 1 and 2 win
select pg_temp.win(id, case when entry_a in (select entry_id from pg_temp.seeds where seed <= 2) then 'a' else 'b' end)
  from public.matches where draw_id = pg_temp.v('ded') and draw_round = 1 and stage = 'knockout' and bracket_node is not null;
select is((select count(*)::int from public.matches m join public.xb_nodes x on x.id = m.xb_node where x.bracket = 'losers' and x.round = 1 and x.draw_id = pg_temp.v('ded')), 1,
  'the two first-round losers meet in the losers bracket');
-- losers round 1: seed 3 beats seed 4
select pg_temp.win(m.id, case when m.entry_a = (select entry_id from pg_temp.seeds where seed = 3) then 'a' else 'b' end)
  from public.matches m join public.xb_nodes x on x.id = m.xb_node where x.bracket = 'losers' and x.round = 1 and x.draw_id = pg_temp.v('ded');
-- winners' final: seed 1 beats seed 2 → seed 2 drops into the losers final
select pg_temp.win(m.id, case when m.entry_a = (select entry_id from pg_temp.seeds where seed = 1) then 'a' else 'b' end)
  from public.matches m join public.bracket_nodes n on n.id = m.bracket_node where n.draw_id = pg_temp.v('ded') and n.round = 2;
select ok((select (select entry_id from pg_temp.seeds where seed = 2) in (m.entry_a, m.entry_b)
             from public.matches m join public.xb_nodes x on x.id = m.xb_node where x.bracket = 'losers' and x.round = 2 and x.draw_id = pg_temp.v('ded')),
  'the winners'' final loser gets a second life in the losers final');
select pg_temp.win(m.id, case when m.entry_a = (select entry_id from pg_temp.seeds where seed = 2) then 'a' else 'b' end)
  from public.matches m join public.xb_nodes x on x.id = m.xb_node where x.bracket = 'losers' and x.round = 2 and x.draw_id = pg_temp.v('ded');
-- grand final: the losers' champion (seed 2) wins → a decider
select pg_temp.win(m.id, case when m.entry_a = (select entry_id from pg_temp.seeds where seed = 2) then 'a' else 'b' end)
  from public.matches m join public.xb_nodes x on x.id = m.xb_node where x.bracket = 'final' and x.draw_id = pg_temp.v('ded');
select is((select count(*)::int from public.matches m join public.xb_nodes x on x.id = m.xb_node where x.bracket = 'reset' and x.draw_id = pg_temp.v('ded')), 1,
  'the unbeaten team lost the grand final, so there is a decider (out after two losses)');
select pg_temp.win(m.id, case when m.entry_a = (select entry_id from pg_temp.seeds where seed = 1) then 'a' else 'b' end)
  from public.matches m join public.xb_nodes x on x.id = m.xb_node where x.bracket = 'reset' and x.draw_id = pg_temp.v('ded');
select is((select winner_entry from public.xb_nodes where bracket = 'reset' and draw_id = pg_temp.v('ded')), (select entry_id from pg_temp.seeds where seed = 1), 'champion decided');

-- ════ Americano ════
do $$ declare i int; begin for i in 1..9 loop
  perform public.host_add_single(pg_temp.v('am'), public.host_create_player('Am '||i, case when i % 2 = 0 then 'F' else 'M' end::public.gender, null));
end loop; end $$;
reset role;
update public.tournament_categories set social_courts = 2 where id = pg_temp.v('am');
select pg_temp.as_u('0');
set local role authenticated;
select is(public.pb_social_next_round(pg_temp.v('am')), 1, 'round 1');
select is((select count(*)::int from public.matches where category_id = pg_temp.v('am') and draw_round = 1), 2, 'two courts, eight play, one sits');
select throws_ok($$ select public.pb_social_next_round(pg_temp.v('am')) $$, 'P0001', null, 'finish the round first');
create table pg_temp.sat1 as select player_id from public.pb_social_standings(pg_temp.v('am')) s
  where not exists (select 1 from public.matches m where m.category_id = pg_temp.v('am') and s.player_id in (m.a1, m.a2, m.b1, m.b2));
grant select on pg_temp.sat1 to authenticated;
select pg_temp.win(id, 'a', 7) from public.matches where category_id = pg_temp.v('am') and draw_round = 1;
select is(public.pb_social_next_round(pg_temp.v('am')), 2, 'round 2');
select ok((select bool_or(s.player_id in (m.a1, m.a2, m.b1, m.b2)) from pg_temp.sat1 s, public.matches m
            where m.category_id = pg_temp.v('am') and m.draw_round = 2), 'whoever sat out plays next');
select is((select count(*)::int from public.matches a join public.matches b on b.category_id = a.category_id and b.draw_round = 2 and a.draw_round = 1
            where a.category_id = pg_temp.v('am')
              and ((least(a.a1, a.a2), greatest(a.a1, a.a2)) in ((least(b.a1, b.a2), greatest(b.a1, b.a2)), (least(b.b1, b.b2), greatest(b.b1, b.b2)))
                or (least(a.b1, a.b2), greatest(a.b1, a.b2)) in ((least(b.a1, b.a2), greatest(b.a1, b.a2)), (least(b.b1, b.b2), greatest(b.b1, b.b2))))), 0,
  'no partnership repeats');
select is(public.pb_social_undo_round(pg_temp.v('am')), 2, 'an unstarted round can be taken back');
select is((select points_for from public.pb_social_standings(pg_temp.v('am')) order by rank limit 1), 11, 'standings: points the player''s side scored');
select is((select sum(sat_out)::int from public.pb_social_standings(pg_temp.v('am'))), 1, 'one sit-out recorded');

-- ════ Mexicano ════
do $$ declare i int; begin for i in 1..8 loop
  perform public.host_add_single(pg_temp.v('mx'), public.host_create_player('Mx '||i,'F',null));
end loop; end $$;
select public.pb_social_next_round(pg_temp.v('mx'));
-- court results give a clear table
do $$ declare m record; k int := 0; begin
  for m in select id from public.matches where category_id = pg_temp.v('mx') and draw_round = 1 order by court loop
    perform pg_temp.win(m.id, 'a', k * 4); k := k + 1;
  end loop; end $$;
select public.pb_social_next_round(pg_temp.v('mx'));
reset role;
create table pg_temp.mxr as select player_id, rank from public.pb_social_standings(pg_temp.v('mx')) where false;
insert into pg_temp.mxr select s.player_id, s.rank from public.pb_social_standings(pg_temp.v('mx')) s;
select ok((select (select rank from pg_temp.mxr where player_id = m.a1) + (select rank from pg_temp.mxr where player_id = m.a2) = 5
              and (select rank from pg_temp.mxr where player_id = m.b1) + (select rank from pg_temp.mxr where player_id = m.b2) = 5
             from public.matches m where m.category_id = pg_temp.v('mx') and m.draw_round = 2
               and 1 in ((select rank from pg_temp.mxr where player_id = m.a1), (select rank from pg_temp.mxr where player_id = m.a2))),
  'Mexicano: 1st + 4th v 2nd + 3rd');

-- ════ ladder ════
select pg_temp.as_u('0');
set local role authenticated;
insert into pg_temp.ctx select 'ld', c::text from (select (select id from public.tournament_categories where tournament_id = pg_temp.v('t') limit 0) c) x;
reset role;
insert into public.tournament_categories (tournament_id, division, level, max_teams, format, scoring, ladder_range)
values (pg_temp.v('t'), 'MS', 'beginner', 32, 'ladder', 'pb_1_11', 2);
update pg_temp.ctx set v = (select id::text from public.tournament_categories where tournament_id = pg_temp.v('t') and format = 'ladder') where k = 'ld';
do $$ begin for i in 1 .. 4 loop
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000098a' || i, 'role', 'authenticated')::text, true);
  perform public.register_single(pg_temp.v('ld'));
end loop; end $$;
select is((select string_agg(p.full_name, ',' order by lp.position) from public.ladder_positions lp join public.entry_players ep on ep.entry_id = lp.entry_id
            join public.players p on p.id = ep.player_id where lp.category_id = pg_temp.v('ld')), 'Ladder 1,Ladder 2,Ladder 3,Ladder 4', 'join at the bottom, in order');
create function pg_temp.entry_of(u text) returns uuid language sql as $$
  select e.id from public.entries e join public.entry_players ep on ep.entry_id = e.id where e.category_id = pg_temp.v('ld') and ep.player_id = pg_temp.s(u) $$;
grant execute on function pg_temp.entry_of(text) to authenticated;
select pg_temp.as_u('4');
set local role authenticated;
select throws_ok($$ select public.ladder_challenge(pg_temp.v('ld'), pg_temp.entry_of('u1')) $$, 'P0001', null, 'only up to 2 places above');
insert into pg_temp.ctx select 'ch', public.ladder_challenge(pg_temp.v('ld'), pg_temp.entry_of('u2'))::text;
select throws_ok($$ select public.ladder_challenge(pg_temp.v('ld'), pg_temp.entry_of('u3')) $$, 'P0001', null, 'one open challenge at a time');
reset role;
select pg_temp.as_u('9');
set local role authenticated;
select throws_ok($$ select public.ladder_respond(pg_temp.v('ch'), true) $$, '42501', null, 'only the challenged player replies');
reset role;
select pg_temp.as_u('2');
set local role authenticated;
insert into pg_temp.ctx select 'lm', public.ladder_respond(pg_temp.v('ch'), true)::text;
reset role;
select pg_temp.as_u('4');
set local role authenticated;
select lives_ok($$ select public.ladder_report(pg_temp.v('ch'), '[[11,8]]') $$, 'challenger reports the win');
reset role;
select is((select string_agg(p.full_name, ',' order by lp.position) from public.ladder_positions lp join public.entry_players ep on ep.entry_id = lp.entry_id
            join public.players p on p.id = ep.player_id where lp.category_id = pg_temp.v('ld')), 'Ladder 1,Ladder 4,Ladder 2,Ladder 3',
  'the winner takes the place; those between drop one');
-- declining drops one place
select pg_temp.as_u('3');
set local role authenticated;
insert into pg_temp.ctx select 'ch2', public.ladder_challenge(pg_temp.v('ld'), pg_temp.entry_of('u4'))::text;
reset role;
select pg_temp.as_u('4');
set local role authenticated;
select public.ladder_respond(pg_temp.v('ch2'), false);
reset role;
select is((select string_agg(p.full_name, ',' order by lp.position) from public.ladder_positions lp join public.entry_players ep on ep.entry_id = lp.entry_id
            join public.players p on p.id = ep.player_id where lp.category_id = pg_temp.v('ld')), 'Ladder 1,Ladder 2,Ladder 4,Ladder 3',
  'declining drops the challenged player one place');
-- no reply in time: same as declining
select pg_temp.as_u('3');
set local role authenticated;
insert into pg_temp.ctx select 'ch3', public.ladder_challenge(pg_temp.v('ld'), pg_temp.entry_of('u4'))::text;
reset role;
update public.ladder_challenges set respond_by = now() - interval '1 minute' where id = pg_temp.v('ch3');
select is(public.expire_ladder_challenges(), 1, 'unanswered challenge expires');
select is((select position from public.ladder_positions where entry_id = pg_temp.entry_of('u4')), 4, 'and the challenged player drops one');

-- ════ league ════
select pg_temp.as_u('0');
set local role authenticated;
do $$ declare s int; i int; ps text[]; begin
  for s in 1 .. 3 loop
    ps := array[public.host_create_player('Lg'||s||' M1','M',null), public.host_create_player('Lg'||s||' M2','M',null),
                public.host_create_player('Lg'||s||' F1','F',null), public.host_create_player('Lg'||s||' F2','F',null)];
    perform public.league_save_squad(pg_temp.v('lg'), null, 'Squad ' || s, ps);
  end loop; end $$;
select throws_ok($$ select public.league_save_squad(pg_temp.v('lg'), null, 'Poachers', array[(select player_id from public.squad_players limit 1)]) $$,
  'P0001', null, 'a player is in one squad only');
select is(public.league_generate_fixtures(pg_temp.v('lg'), false, null, 7), 3, 'three squads: three ties (one sits out each round)');
select is((select count(*)::int from public.tie_rubbers tr join public.ties x on x.id = tr.tie_id where x.category_id = pg_temp.v('lg')), 15, 'five rubbers per tie');
insert into pg_temp.ctx select 'tie', id::text from public.ties where category_id = pg_temp.v('lg') order by round, id limit 1;
create function pg_temp.sq(side text, n text) returns text language sql as $$
  select sp.player_id from public.squad_players sp join public.players p on p.id = sp.player_id
   where sp.squad_id = (select case side when 'home' then home else away end from public.ties where id = pg_temp.v('tie')) and p.full_name like '%' || n $$;
grant execute on function pg_temp.sq(text, text) to authenticated;
create function pg_temp.lineup(side text) returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('no', 1, 'players', jsonb_build_array(pg_temp.sq(side, 'M1'))),
    jsonb_build_object('no', 2, 'players', jsonb_build_array(pg_temp.sq(side, 'F1'))),
    jsonb_build_object('no', 3, 'players', jsonb_build_array(pg_temp.sq(side, 'M1'), pg_temp.sq(side, 'M2'))),
    jsonb_build_object('no', 4, 'players', jsonb_build_array(pg_temp.sq(side, 'F1'), pg_temp.sq(side, 'F2'))),
    jsonb_build_object('no', 5, 'players', jsonb_build_array(pg_temp.sq(side, 'M2'), pg_temp.sq(side, 'F2')))) $$;
grant execute on function pg_temp.lineup(text) to authenticated;
select throws_ok($$ select public.league_set_lineup(pg_temp.v('tie'), 'home', jsonb_build_array(jsonb_build_object('no', 1, 'players', jsonb_build_array(pg_temp.sq('home', 'F1'))))) $$,
  '22023', null, 'a woman can''t play the men''s singles rubber');
select lives_ok($$ select public.league_set_lineup(pg_temp.v('tie'), 'home', pg_temp.lineup('home')) $$, 'home lineup');
select is((select count(*)::int from public.tie_rubbers where tie_id = pg_temp.v('tie') and match_id is not null), 0, 'no matches until both lineups are in');
select lives_ok($$ select public.league_set_lineup(pg_temp.v('tie'), 'away', pg_temp.lineup('away')) $$, 'away lineup');
select is((select count(*)::int from public.tie_rubbers tr join public.matches m on m.id = tr.match_id where tr.tie_id = pg_temp.v('tie')), 5, 'five rubber matches');
select is((select count(*)::int from public.tie_rubbers tr join public.matches m on m.id = tr.match_id where tr.tie_id = pg_temp.v('tie') and m.a2 is null), 2, 'the two singles rubbers are singles');
select is(pg_temp.op((select match_id from public.tie_rubbers where tie_id = pg_temp.v('tie') and no = 1), '{"type":"start","side":"a"}') -> 'live_state' ->> 'singles',
  'true', 'a singles rubber in a league is scored as singles');
-- home wins rubbers 1-3, away 4-5: home takes the tie 3-2
select pg_temp.win(m.id, case when tr.no <= 3 then 'a' else 'b' end) from public.tie_rubbers tr join public.matches m on m.id = tr.match_id where tr.tie_id = pg_temp.v('tie');
select is(public.league_tie_summary(pg_temp.v('tie')) ->> 'winner', 'home', 'home wins the tie 3-2');
select is((select points from public.league_table(pg_temp.v('lg')) where squad_id = (select home from public.ties where id = pg_temp.v('tie'))), 3, '3 points for a tie won');
select is((select rank from public.league_table(pg_temp.v('lg')) where squad_id = (select home from public.ties where id = pg_temp.v('tie'))), 1, 'top of the table');
select is((select rubbers_for || '-' || rubbers_against from public.league_table(pg_temp.v('lg')) where squad_id = (select away from public.ties where id = pg_temp.v('tie'))), '2-3', 'rubbers counted');
-- an even set level at 2-2 needs a decider
reset role;
update public.tournament_categories set league_rubbers = '{MD,WD,XD,MS}' where id = pg_temp.v('lg');
select pg_temp.as_u('0');
set local role authenticated;
insert into pg_temp.ctx select 'tie2', id::text from public.ties where category_id = pg_temp.v('lg') order by round, id offset 1 limit 1;
reset role;
delete from public.tie_rubbers where tie_id = pg_temp.v('tie2');
insert into public.tie_rubbers (tie_id, no, kind) select pg_temp.v('tie2'), o, k from unnest(array['MD','WD','XD','MS']) with ordinality u(k, o);
select pg_temp.as_u('0');
set local role authenticated;
update pg_temp.ctx set v = pg_temp.s('tie2') where k = 'tie';
select public.league_set_lineup(pg_temp.v('tie'), side, jsonb_build_array(
    jsonb_build_object('no', 1, 'players', jsonb_build_array(pg_temp.sq(side, 'M1'), pg_temp.sq(side, 'M2'))),
    jsonb_build_object('no', 2, 'players', jsonb_build_array(pg_temp.sq(side, 'F1'), pg_temp.sq(side, 'F2'))),
    jsonb_build_object('no', 3, 'players', jsonb_build_array(pg_temp.sq(side, 'M1'), pg_temp.sq(side, 'F1'))),
    jsonb_build_object('no', 4, 'players', jsonb_build_array(pg_temp.sq(side, 'M2')))))
  from unnest(array['home', 'away']) side;
select lives_ok($$ select public.league_concede(pg_temp.v('tie'), 4, 'away') $$, 'away can''t field the singles: conceded');
select pg_temp.win(m.id, case when tr.no = 1 then 'a' else 'b' end) from public.tie_rubbers tr join public.matches m on m.id = tr.match_id where tr.tie_id = pg_temp.v('tie');
select is(public.league_tie_summary(pg_temp.v('tie')) ->> 'decider_needed', 'true', '2-2 in an even set: decider needed');
insert into pg_temp.ctx select 'dec', public.league_add_decider(pg_temp.v('tie'), array[pg_temp.sq('home', 'M1'), pg_temp.sq('home', 'F1')],
                                                                array[pg_temp.sq('away', 'M2'), pg_temp.sq('away', 'F2')])::text;
select pg_temp.win(pg_temp.v('dec'), 'b');
select is(public.league_tie_summary(pg_temp.v('tie')) ->> 'winner', 'away', 'the decider settles the tie');
select is((select count(*)::int from public.league_table(pg_temp.v('lg'))), 3, 'every squad in the table');
reset role;
select * from finish();
rollback;

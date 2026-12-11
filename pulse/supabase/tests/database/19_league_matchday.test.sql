-- League match day: fixtures as published, line-ups picked at the court by the volunteer, the Game Breaker.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, aud, role) values
 ('00000000-0000-0000-0000-0000000099b0','h@lm.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000099b1','court@lm.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000099b2','other@lm.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000099b3','fan@lm.test',now(),'authenticated','authenticated');
insert into public.host_grants (email) values ('h@lm.test');
create table pg_temp.ctx (k text primary key, v text); grant all on pg_temp.ctx to authenticated;
create function pg_temp.v(text) returns uuid language sql as $$ select v::uuid from pg_temp.ctx where k = $1 $$;
create function pg_temp.as_u(n text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000099b' || n, 'role', 'authenticated')::text, true) $$;
create function pg_temp.op(m uuid, o jsonb) returns jsonb language sql as $$ select public.apply_score(m, gen_random_uuid(), o) $$;
-- the n-th man / woman of a squad
create function pg_temp.p(side text, g text, n int) returns text language sql as $$
  select sp.player_id from public.squad_players sp join public.players pl on pl.id = sp.player_id
   where sp.squad_id = (select case side when 'h' then home else away end from public.ties where id = pg_temp.v('tie'))
     and pl.gender::text = g order by pl.full_name offset n - 1 limit 1 $$;
create function pg_temp.win(m uuid, w text) returns void language sql as $$
  select pg_temp.op(m, jsonb_build_object('type', 'set_score', 'sets', jsonb_build_array(case w when 'a' then '[15,9]'::jsonb else '[9,15]'::jsonb end)));
  select pg_temp.op(m, '{"type":"finish"}') $$;
grant execute on all functions in schema pg_temp to authenticated;

-- ── setup (as the database, like the import script) ──
with x as (insert into public.tournaments (name, starts_on, ends_on, host_user, sport, pb_system, status)
  values ('Match Day League', current_date, current_date + 30, '00000000-0000-0000-0000-0000000099b0', 'pickleball', 'sideout', 'draft') returning id)
insert into pg_temp.ctx select 't', id::text from x;
with x as (insert into public.tournament_categories (tournament_id, division, level, max_teams, format, scoring, league_rubbers)
  values (pg_temp.v('t'), 'OD', 'pro', 8, 'league', '{"sport":"pickleball","best_of":1,"points":15,"win_by":2,"cap":0,"decider_points":0}',
          '{MD,WD,MS,WS,MD,XD}') returning id)
insert into pg_temp.ctx select 'c', id::text from x;
do $$ declare s int; i int; sid uuid; pid text; begin
  for s in 1 .. 2 loop
    insert into public.squads (category_id, name) values (pg_temp.v('c'), 'Squad ' || s) returning id into sid;
    insert into pg_temp.ctx values ('s' || s, sid::text);
    for i in 1 .. 6 loop
      insert into public.players (full_name, gender) values ('S' || s || ' Man ' || i, 'M') returning id into pid;
      insert into public.squad_players values (sid, pg_temp.v('c'), pid);
      if i = 1 then update public.squads set captain = pid where id = sid; end if;
    end loop;
    for i in 1 .. 4 loop
      insert into public.players (full_name, gender) values ('S' || s || ' Woman ' || i, 'F') returning id into pid;
      insert into public.squad_players values (sid, pg_temp.v('c'), pid);
    end loop;
  end loop;
end $$;
update public.tournaments set status = 'closed' where id = pg_temp.v('t');
insert into public.tournament_scorers (tournament_id, email, match_ids, courts, granted_by)
values (pg_temp.v('t'), 'court@lm.test', '{}', '{Center Court}', '00000000-0000-0000-0000-0000000099b0'),
       (pg_temp.v('t'), 'other@lm.test', '{}', '{Side Court}', '00000000-0000-0000-0000-0000000099b0');

-- ── the host loads a fixture as published ──
select pg_temp.as_u('0');
set local role authenticated;
insert into pg_temp.ctx select 'tie', public.league_add_tie(pg_temp.v('c'), 1, pg_temp.v('s1'), pg_temp.v('s2'), now() + interval '1 hour', 'Center Court')::text;
select is((select count(*)::int from public.tie_rubbers where tie_id = pg_temp.v('tie')), 6, 'six matches a battle');
select is(public.league_rubber_name(pg_temp.v('tie'), 5), 'Men''s doubles 2', 'the second men''s doubles is named as such');
select is((select court from public.ties where id = pg_temp.v('tie')), 'Center Court', 'the fixture keeps its court');
select throws_ok($$ select public.league_add_tie(pg_temp.v('c'), 1, pg_temp.v('s1'), pg_temp.v('s1')) $$, '22023', null, 'a squad can''t play itself');
select lives_ok($$ select public.league_set_decider(pg_temp.v('c'), 25, 2, 'rally', true) $$, 'host sets the Game Breaker: team game to 25, rally');

-- ── at the court, before the event starts: volunteers can't yet ──
select pg_temp.as_u('1');
select is(public.league_tie_access(pg_temp.v('tie')), false, 'scorer has no access before the event is live');
reset role;
update public.tournaments set status = 'live' where id = pg_temp.v('t');
set local role authenticated;
select is(public.league_tie_access(pg_temp.v('tie')), true, 'Center Court scorer can run the Center Court battle');
select pg_temp.as_u('2');
select is(public.league_tie_access(pg_temp.v('tie')), false, 'Side Court scorer can''t');
select throws_ok($$ select public.league_start_rubber(pg_temp.v('tie'), 1, array[pg_temp.p('h','M',1), pg_temp.p('h','M',2)], array[pg_temp.p('a','M',1), pg_temp.p('a','M',2)]) $$,
  '42501', null, 'and is refused');
select pg_temp.as_u('3');
select is(public.league_tie_access(pg_temp.v('tie')), false, 'a fan can''t');

-- ── the volunteer reveals each line-up and scores ──
select pg_temp.as_u('1');
select throws_ok($$ select public.league_start_rubber(pg_temp.v('tie'), 1, array[pg_temp.p('h','M',1), pg_temp.p('h','F',1)], array[pg_temp.p('a','M',1), pg_temp.p('a','M',2)]) $$,
  '22023', null, 'men''s doubles needs two men');
select throws_ok($$ select public.league_start_rubber(pg_temp.v('tie'), 1, array[pg_temp.p('h','M',1), pg_temp.p('a','M',3)], array[pg_temp.p('a','M',1), pg_temp.p('a','M',2)]) $$,
  '22023', null, 'players must be in their own squad');
insert into pg_temp.ctx select 'm1', public.league_start_rubber(pg_temp.v('tie'), 1, array[pg_temp.p('h','M',1), pg_temp.p('h','M',2)], array[pg_temp.p('a','M',1), pg_temp.p('a','M',2)])::text;
select is((select court from public.matches where id = pg_temp.v('m1')), 'Center Court', 'the match is on the battle''s court');
select ok(public.can_score(pg_temp.v('m1')), 'the volunteer can score the match they opened');
-- change of mind before the first point
insert into pg_temp.ctx values ('m1b', public.league_start_rubber(pg_temp.v('tie'), 1, array[pg_temp.p('h','M',3), pg_temp.p('h','M',2)], array[pg_temp.p('a','M',1), pg_temp.p('a','M',2)])::text)
  on conflict (k) do update set v = excluded.v;
select is((select count(*)::int from public.matches where id = pg_temp.v('m1')), 0, 'a re-pick before play replaces the match');
select is((select home_players[1] from public.tie_rubbers where tie_id = pg_temp.v('tie') and no = 1), pg_temp.p('h','M',3), 'with the new line-up');
select is(pg_temp.op(pg_temp.v('m1b'), '{"type":"start"}') -> 'live_state' ->> 'server', '2', 'match 1 is side-out: opens 0-0-2');
select throws_ok($$ select public.league_start_rubber(pg_temp.v('tie'), 1, array[pg_temp.p('h','M',1), pg_temp.p('h','M',2)], array[pg_temp.p('a','M',1), pg_temp.p('a','M',2)]) $$,
  'P0001', null, 'once play starts the line-up is fixed');
select pg_temp.win(pg_temp.v('m1b'), 'a');
-- WD, MS, WS, MD2, XD: home wins 2, away wins 3 → 3-3
do $$ declare m uuid; begin
  m := public.league_start_rubber(pg_temp.v('tie'), 2, array[pg_temp.p('h','F',1), pg_temp.p('h','F',2)], array[pg_temp.p('a','F',1), pg_temp.p('a','F',2)]); perform pg_temp.win(m, 'b');
  m := public.league_start_rubber(pg_temp.v('tie'), 3, array[pg_temp.p('h','M',1)], array[pg_temp.p('a','M',3)]); perform pg_temp.win(m, 'a');
  m := public.league_start_rubber(pg_temp.v('tie'), 4, array[pg_temp.p('h','F',3)], array[pg_temp.p('a','F',3)]); perform pg_temp.win(m, 'b');
  m := public.league_start_rubber(pg_temp.v('tie'), 5, array[pg_temp.p('h','M',4), pg_temp.p('h','M',5)], array[pg_temp.p('a','M',4), pg_temp.p('a','M',5)]); perform pg_temp.win(m, 'a');
  m := public.league_start_rubber(pg_temp.v('tie'), 6, array[pg_temp.p('h','M',6), pg_temp.p('h','F',4)], array[pg_temp.p('a','M',6), pg_temp.p('a','F',4)]); perform pg_temp.win(m, 'b');
end $$;
select is(public.league_tie_summary(pg_temp.v('tie')) ->> 'decider_needed', 'true', '3-3: Game Breaker needed');
select is(public.league_tie_summary(pg_temp.v('tie')) ->> 'winner', null, 'no winner yet');

-- ── the Game Breaker: whole team, rally to 25 ──
insert into pg_temp.ctx select 'gb', public.league_add_decider(pg_temp.v('tie'), null, null)::text;
select is(public.league_add_decider(pg_temp.v('tie'), null, null), pg_temp.v('gb'), 'asking again hands back the same Game Breaker');
select is((select a1 from public.matches where id = pg_temp.v('gb')), (select captain from public.squads where id = pg_temp.v('s1')), 'team game: the captain stands in on the scoresheet');
select is((select pb_system from public.matches where id = pg_temp.v('gb')), 'rally', 'the Game Breaker carries its own scoring system');
select is((select public.pb_rules(scoring) ->> 'points' from public.matches where id = pg_temp.v('gb')), '25', 'to 25');
select pg_temp.op(pg_temp.v('gb'), '{"type":"start"}');
select is((pg_temp.op(pg_temp.v('gb'), '{"type":"rally","side":"b"}') -> 'sets' -> 0 ->> 1), '1', 'rally scoring: the receiving side scores too');
select pg_temp.op(pg_temp.v('gb'), jsonb_build_object('type', 'set_score', 'sets', '[[27,25]]'::jsonb));
select pg_temp.op(pg_temp.v('gb'), '{"type":"finish"}');
select is(public.league_tie_summary(pg_temp.v('tie')) ->> 'winner', 'home', 'home wins the battle on the Game Breaker');
select is((select points from public.league_table(pg_temp.v('c')) where squad_id = pg_temp.v('s1')), 3, '3 points to the winner');
select is((select points || '/' || lost from public.league_table(pg_temp.v('c')) where squad_id = pg_temp.v('s2')), '0/1', 'none to the loser, no draw');
select is((select rubbers_for || '-' || rubbers_against from public.league_table(pg_temp.v('c')) where squad_id = pg_temp.v('s1')), '3-3', 'matches won 3-3');

-- ── the host moves a fixture ──
select pg_temp.as_u('0');
insert into pg_temp.ctx select 'tie2', public.league_add_tie(pg_temp.v('c'), 2, pg_temp.v('s2'), pg_temp.v('s1'), now() + interval '7 days', '')::text;
select lives_ok($$ select public.league_update_tie(pg_temp.v('tie2'), now() + interval '8 days', 'Side Court') $$, 'host sets the court later');
select is((select court from public.ties where id = pg_temp.v('tie2')), 'Side Court', 'court saved');
select pg_temp.as_u('2');
select is(public.league_tie_access(pg_temp.v('tie2')), true, 'now the Side Court scorer can run it');
select pg_temp.as_u('1');
select throws_ok($$ select public.league_update_tie(pg_temp.v('tie2'), now(), 'Center Court') $$, '42501', null, 'volunteers can''t move fixtures');

select * from finish();
rollback;

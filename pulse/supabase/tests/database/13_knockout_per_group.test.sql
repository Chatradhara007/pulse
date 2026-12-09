-- Knockout slots fill as soon as their groups finish, not when every group has.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, aud, role) values
 ('00000000-0000-0000-0000-0000000081a1','h@ko.test',now(),'authenticated','authenticated');
insert into public.host_grants (email) values ('h@ko.test');
create table pg_temp.ctx (k text primary key, v text); grant all on pg_temp.ctx to authenticated;
create function pg_temp.v(text) returns uuid language sql as $$ select v::uuid from pg_temp.ctx where k = $1 $$;
-- play out every match of one group: team A always wins 6-1 (one-set rules)
create function pg_temp.finish_group(g text) returns void language plpgsql as $$
declare mid uuid; begin
  for mid in select id from public.matches where draw_id = pg_temp.v('d') and stage = 'group' and group_label = g and status <> 'final' order by scheduled_at loop
    perform public.apply_score(mid, gen_random_uuid(), '{"type":"set_score","sets":[[6,1]]}');
    perform public.apply_score(mid, gen_random_uuid(), '{"type":"finish"}');
  end loop; end $$;
grant execute on function pg_temp.finish_group(text) to authenticated;

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000081a1","role":"authenticated"}',true);
set local role authenticated;
insert into pg_temp.ctx select 't', public.create_tournament('KO Cup','','',current_date,current_date,null,
  '[{"division":"OD","level":"medium","max_teams":16,"scoring":"one_set"}]')::text;
insert into pg_temp.ctx select 'c', id::text from public.tournament_categories where tournament_id = pg_temp.v('t');
select public.set_courts(pg_temp.v('t'),'[{"name":"Court 1"},{"name":"Court 2"},{"name":"Court 3"},{"name":"Court 4"}]');
select public.set_tournament_status(pg_temp.v('t'),'open');
do $$ declare i int; begin for i in 1..12 loop
  perform public.host_add_team(pg_temp.v('c'), public.host_create_player('Q A'||i,'M',null), public.host_create_player('Q B'||i,'M',null));
end loop; end $$;
insert into pg_temp.ctx select 'd', public.generate_draw(pg_temp.v('c'),'groups_knockout',3,2,'custom')::text;
select public.publish_draw(pg_temp.v('d'), '2026-10-10 08:00+05:30', 20, null);
select public.set_tournament_status(pg_temp.v('t'),'live');
select is((select count(distinct group_label)::int from public.draw_entries where draw_id = pg_temp.v('d')), 4, 'four groups');
-- quarters to 6, semis to 7, final to 8
select lives_ok($$ select public.host_set_match_format(pg_temp.v('c'), 'one_set',
  '{"sets":1,"games":6,"win_by":2,"tiebreak":true,"tb_at":5,"tb_points":7}',
  '{"sets":1,"games":8,"win_by":2,"tiebreak":true,"tb_at":7,"tb_points":7}',
  '{"sets":1,"games":7,"win_by":2,"tiebreak":true,"tb_at":6,"tb_points":7}') $$, 'host sets quarter, semi and final rules');
reset role;
select is((select array_agg((public.scoring_rules(public.knockout_rules_for(id)) ->> 'games')::int order by round, idx)
             from public.bracket_nodes where draw_id = pg_temp.v('d')), array[6,6,6,6,7,7,8], 'QF 6 · SF 7 · final 8');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000081a1","role":"authenticated"}',true);
set local role authenticated;

-- group A finishes alone: its places are known, but no quarter-final has both teams yet
select pg_temp.finish_group('A');
select is((select count(*)::int from public.bracket_nodes where draw_id = pg_temp.v('d') and round = 1
            and (source_a like 'A%' and entry_a is not null or source_b like 'A%' and entry_b is not null)), 2,
  'A1 and A2 are in their knockout slots as soon as group A ends');
select is((select count(*)::int from public.matches where draw_id = pg_temp.v('d') and stage = 'knockout'), 0,
  'no quarter-final yet (the other side still playing)');

-- the group A slots pair with group C: finishing C creates those two quarter-finals
reset role;
create table pg_temp.pairg as select left(case when source_a like 'A%' then source_b else source_a end, 1) as g
  from public.bracket_nodes where draw_id = pg_temp.v('d') and round = 1 and (source_a like 'A%' or source_b like 'A%') limit 1;
grant select on pg_temp.pairg to authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000081a1","role":"authenticated"}',true);
set local role authenticated;
select pg_temp.finish_group((select g from pg_temp.pairg));
select is((select count(*)::int from public.matches where draw_id = pg_temp.v('d') and stage = 'knockout'), 2,
  'both quarter-finals between those two groups are created while the other groups still play');
select is((select count(*)::int from public.matches m join public.bracket_nodes n on n.match_id = m.id
            where n.draw_id = pg_temp.v('d') and m.entry_a = n.entry_a and m.entry_b = n.entry_b), 2, 'with the right teams');
select ok((select bool_and(m.court <> '') from public.matches m where m.draw_id = pg_temp.v('d') and m.stage = 'knockout'), 'they get a court');
select ok((select bool_and((public.scoring_rules(m.scoring) ->> 'games')::int = 6) from public.matches m where m.draw_id = pg_temp.v('d') and m.stage = 'knockout'), 'quarter-finals are first to 6');

-- start one of them; the other two groups finish later and fill the rest
insert into pg_temp.ctx select 'qf', id::text from public.matches where draw_id = pg_temp.v('d') and stage = 'knockout' order by id limit 1;
select lives_ok($$ select public.apply_score(pg_temp.v('qf'), gen_random_uuid(), '{"type":"start"}') $$, 'a quarter-final starts early');
select pg_temp.finish_group(g) from (select distinct group_label g from public.draw_entries where draw_id = pg_temp.v('d')) x
 where g <> 'A' and g <> (select g from pg_temp.pairg);
select is((select count(*)::int from public.matches where draw_id = pg_temp.v('d') and stage = 'knockout'), 4, 'all four quarter-finals exist');
select is((select status::text from public.matches where id = pg_temp.v('qf')), 'live', 'the early quarter-final was left alone');

reset role;
select * from finish();
rollback;

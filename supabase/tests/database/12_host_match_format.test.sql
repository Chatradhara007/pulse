-- Host edits a category's match format mid-tournament.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, aud, role) values
 ('00000000-0000-0000-0000-0000000071a1','h@fmt.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000071a3','x@fmt.test',now(),'authenticated','authenticated');
insert into public.host_grants (email) values ('h@fmt.test');
create table pg_temp.ctx (k text primary key, v text); grant all on pg_temp.ctx to authenticated;
create function pg_temp.v(text) returns uuid language sql as $$ select v::uuid from pg_temp.ctx where k = $1 $$;

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000071a1","role":"authenticated"}',true);
set local role authenticated;
insert into pg_temp.ctx select 't', public.create_tournament('Format Cup','','',current_date,current_date,null,
  '[{"division":"OD","level":"beginner","max_teams":8},{"division":"OD","level":"pro","max_teams":8}]')::text;
insert into pg_temp.ctx select 'rr', id::text from public.tournament_categories where tournament_id = pg_temp.v('t') and level = 'beginner';
insert into pg_temp.ctx select 'ko', id::text from public.tournament_categories where tournament_id = pg_temp.v('t') and level = 'pro';
select public.set_courts(pg_temp.v('t'),'[{"name":"Court 1"},{"name":"Court 2"},{"name":"Court 3"}]');
select public.set_tournament_status(pg_temp.v('t'),'open');
do $$ declare i int; begin for i in 1..4 loop
  perform public.host_add_team(pg_temp.v('rr'), public.host_create_player('F A'||i,'M',null), public.host_create_player('F B'||i,'M',null));
  perform public.host_add_team(pg_temp.v('ko'), public.host_create_player('K A'||i,'M',null), public.host_create_player('K B'||i,'M',null));
end loop; end $$;
insert into pg_temp.ctx select 'd1', public.generate_draw(pg_temp.v('rr'),'round_robin',4,2,'custom')::text;
insert into pg_temp.ctx select 'd2', public.generate_draw(pg_temp.v('ko'),'knockout',4,2,'custom')::text;
select public.publish_draw(pg_temp.v('d1'), '2026-10-10 08:00+05:30', 25, null);
select public.publish_draw(pg_temp.v('d2'), '2026-10-10 08:00+05:30', 25, null);
select public.set_tournament_status(pg_temp.v('t'),'live');

-- one group match finished under the old rules (bo3), one live
insert into pg_temp.ctx select 'fin', id::text from public.matches where category_id = pg_temp.v('rr') order by scheduled_at, court limit 1;
insert into pg_temp.ctx select 'liv', id::text from public.matches where category_id = pg_temp.v('rr') and id <> pg_temp.v('fin') order by scheduled_at, court limit 1;
select public.apply_score(pg_temp.v('fin'), gen_random_uuid(), '{"type":"set_score","sets":[[6,2],[6,3]]}');
select public.apply_score(pg_temp.v('fin'), gen_random_uuid(), '{"type":"finish"}');
select public.move_match_court(pg_temp.v('liv'), 'Court 3');
select public.apply_score(pg_temp.v('liv'), gen_random_uuid(), '{"type":"start"}');

-- host changes the format mid-tournament: first to 4, TB at 3-3
select lives_ok($$ select public.host_set_match_format(pg_temp.v('rr'),
  '{"sets":1,"games":4,"win_by":2,"tiebreak":true,"tb_at":3,"tb_points":7}', '', '') $$, 'host changes group rules mid-tournament');
select is((public.scoring_rules((select scoring from public.tournament_categories where id = pg_temp.v('rr'))) ->> 'games')::int, 4, 'category now first to 4');
select is((select scoring from public.matches where id = pg_temp.v('fin')), 'bo3', 'finished match keeps the rules it was played under');
select is((select scoring from public.matches where id = pg_temp.v('liv')), 'bo3', 'live match keeps its rules');
select is((select count(*)::int from public.matches where category_id = pg_temp.v('rr') and status = 'scheduled' and scoring is not null), 0,
  'upcoming group matches follow the new category rules');
select is((select sets from public.matches where id = pg_temp.v('fin')), '[[6,2],[6,3]]'::jsonb, 'finished score untouched');

-- knockout category: semis and final separately
select lives_ok($$ select public.host_set_match_format(pg_temp.v('ko'), 'one_set',
  '{"sets":1,"games":6,"win_by":2,"tiebreak":true,"tb_at":5,"tb_points":7}',
  '{"sets":1,"games":7,"win_by":2,"tiebreak":true,"tb_at":6,"tb_points":7}') $$, 'host sets semi and final rules');
select is((select count(*)::int from public.matches m join public.bracket_nodes n on n.match_id = m.id
            where m.category_id = pg_temp.v('ko') and n.round = 1 and (public.scoring_rules(m.scoring) ->> 'games')::int = 6), 2,
  'both semi-finals now first to 6');
select is((public.scoring_rules((select final_scoring from public.tournament_categories where id = pg_temp.v('ko'))) ->> 'tb_at')::int, 6, 'final rule saved (TB at 6-6)');
select lives_ok($$ select public.host_set_match_format(pg_temp.v('ko'), 'one_set', '', '') $$, 'clearing knockout rules');
select is((select knockout_scoring from public.tournament_categories where id = pg_temp.v('ko')), null, 'knockout = same as group again');

-- validation and permissions
select throws_ok($$ select public.host_set_match_format(pg_temp.v('rr'), '{"sets":2}', '', '') $$, '22023', null, 'invalid rules refused');
select throws_ok($$ select public.host_set_match_format(pg_temp.v('rr'), '', '', '') $$, '22023', null, 'group rules required');
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000071a3","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ select public.host_set_match_format(pg_temp.v('rr'), 'one_set', '', '') $$, '42501', null, 'a stranger cannot change rules');
reset role; set local role anon;
select throws_ok($$ select public.host_set_match_format(pg_temp.v('rr'), 'one_set', '', '') $$, '42501', null, 'public cannot call it');
reset role;
select * from finish();
rollback;

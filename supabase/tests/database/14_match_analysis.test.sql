-- Video analysis: the host (or the vision worker) uploads it. Only stats of players who agreed are
-- kept, and nobody reads the table directly (see 30_match_report.test.sql for who sees what).
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, aud, role) values
 ('00000000-0000-0000-0000-0000000091b1','h@va.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000091b2','x@va.test',now(),'authenticated','authenticated');
insert into public.host_grants (email) values ('h@va.test');
create table pg_temp.ctx (k text primary key, v text); grant all on pg_temp.ctx to authenticated, anon;
create function pg_temp.v(text) returns uuid language sql as $$ select v::uuid from pg_temp.ctx where k = $1 $$;

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000091b1","role":"authenticated"}',true);
set local role authenticated;
insert into pg_temp.ctx select 't', public.create_tournament('Video Cup','','',current_date,current_date,null,'[{"division":"OD","level":"medium","max_teams":8}]')::text;
insert into pg_temp.ctx select 'c', id::text from public.tournament_categories where tournament_id = pg_temp.v('t');
select public.set_courts(pg_temp.v('t'),'[{"name":"Court 1"}]');
select public.set_tournament_status(pg_temp.v('t'),'open');
do $$ declare i int; begin for i in 1..4 loop
  perform public.host_add_team(pg_temp.v('c'), public.host_create_player('V A'||i,'M',null), public.host_create_player('V B'||i,'M',null));
end loop; end $$;
insert into pg_temp.ctx select 'd', public.generate_draw(pg_temp.v('c'),'round_robin',4,2,'custom')::text;
select public.publish_draw(pg_temp.v('d'), '2026-10-10 08:00+05:30', 25, null);
insert into pg_temp.ctx select 'm', id::text from public.matches where tournament_id = pg_temp.v('t') limit 1;

-- the first player of the match agreed to video stats; the others didn't
reset role;
update public.players set video_consent = true where id = (select a1 from public.matches where id = pg_temp.v('m'));
insert into public.player_video_terms (player_id, is_minor) select a1, false from public.matches where id = pg_temp.v('m');
set local role authenticated;

select lives_ok($$ select public.upload_match_analysis(pg_temp.v('m'),
  jsonb_build_object('version','pulse-vision 0.1','match_id',pg_temp.v('m')::text,'players',jsonb_build_object('A-left',jsonb_build_object('slot','a1','distance_m',812),
    'A-right',jsonb_build_object('slot','a2','distance_m',900), 'B-left',jsonb_build_object('distance_m',901))),
  'https://example.com/v.mp4') $$, 'host uploads an analysis');
reset role;
select is((select (analysis->'players'->'A-left'->>'distance_m')::int from public.match_analysis where match_id = pg_temp.v('m')), 812, 'stored');
select is((select count(*)::int from public.match_analysis a, jsonb_object_keys(a.analysis->'players') where match_id = pg_temp.v('m')), 1,
  'players who did not agree, or cannot be told apart, are not stored');
set local role authenticated;
select lives_ok($$ select public.upload_match_analysis(pg_temp.v('m'), '{"version":"pulse-vision 0.2","players":{}}') $$, 're-upload replaces it');
reset role;
select is((select version from public.match_analysis where match_id = pg_temp.v('m')), 'pulse-vision 0.2', 'new version kept');
select is((select video_url from public.match_analysis where match_id = pg_temp.v('m')), 'https://example.com/v.mp4', 'video link kept when not resent');
set local role authenticated;
select throws_ok($$ select public.upload_match_analysis(pg_temp.v('m'), '{"hello":1}') $$, '22023', null, 'not an analysis file');
select throws_ok($$ select public.upload_match_analysis(pg_temp.v('m'), '{"version":"x","match_id":"00000000-0000-0000-0000-000000000000","players":{}}') $$,
  '22023', null, 'analysis for another match refused');
select throws_ok($$ insert into public.match_analysis (match_id, version, analysis) values (pg_temp.v('m'), 'x', '{}') $$, '42501', null, 'no direct writes');

reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000091b2","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ select public.upload_match_analysis(pg_temp.v('m'), '{"version":"x","players":{}}') $$, '42501', null, 'a stranger cannot upload');
select is((select count(*)::int from public.match_analysis where match_id = pg_temp.v('m')), 0, 'nor read the raw analysis');
reset role; set local role anon;
select is((select count(*)::int from public.match_analysis where match_id = pg_temp.v('m')), 0, 'the public cannot read it');
reset role;
select * from finish();
rollback;

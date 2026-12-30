-- Match report: who may see stats and clips, consent, withdrawal, and the job queue.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, aud, role)
select ('00000000-0000-0000-0000-0000000e000' || i)::uuid, 'u' || i || '@mr.test', now(), 'authenticated', 'authenticated'
from generate_series(1, 7) i;                    -- 1 host, 2-5 the four players, 6 a player elsewhere, 7 another host
insert into public.host_grants (email) values ('u1@mr.test'), ('u7@mr.test');
create table pg_temp.ctx (k text primary key, v text); grant all on pg_temp.ctx to authenticated, anon, service_role;
create function pg_temp.v(text) returns uuid language sql as $$ select v::uuid from pg_temp.ctx where k = $1 $$;
create function pg_temp.be(i int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"00000000-0000-0000-0000-0000000e000%s","role":"authenticated","email":"u%s@mr.test"}', i, i), true) $$;
create function pg_temp.names(j jsonb) returns text language sql as $$
  select coalesce(string_agg(x ->> 'slot', ',' order by x ->> 'slot'), '') from jsonb_array_elements(j -> 'players') x $$;
create function pg_temp.a(v text) returns jsonb language sql as $$
  select jsonb_build_object('version', v, 'match_id', pg_temp.v('m')::text, 'quality', '{}'::jsonb, 'rally_summary', '{"count":3}'::jsonb,
    'teams', '{"A":{"gap_m":3.1,"name":"x"},"B":{"gap_m":4.2}}'::jsonb,
    'players', (select jsonb_object_agg(k, jsonb_build_object('slot', s, 'name', 'x', 'distance_m', 800, 'seen_minutes', 40,
                 'enough_data', true, 'zones', '{"net":0.4}'::jsonb)) from (values ('A-left','a2'),('A-right','a1'),('B-left','b1'),('B-right','b2')) t(k, s))) $$;
create function pg_temp.c(run text) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('rally_id', i, 'set_no', 1, 'game_no', 1, 'games', '[0,0]'::jsonb, 'point_score', '15-0', 'server', 'A',
    'winner', 'B', 'leverage', 'none', 'won_set', false, 'won_match', false, 'duration_s', 9.5, 'highlight_rank', i + 1,
    'storage_path', pg_temp.v('m') || '/' || run || '/' || i || '.mp4')) from generate_series(0, 1) i $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

-- a finished match with four signed-up players
select pg_temp.be(1);
set local role authenticated;
insert into pg_temp.ctx select 't', public.create_tournament('Report Cup','','',current_date,current_date,null,'[{"division":"OD","level":"medium","max_teams":8}]')::text;
insert into pg_temp.ctx select 'c', id::text from public.tournament_categories where tournament_id = pg_temp.v('t');
select public.set_courts(pg_temp.v('t'),'[{"name":"Court 1"}]');
select public.set_tournament_status(pg_temp.v('t'),'open');
do $$ declare i int; begin for i in 1..4 loop
  perform public.host_add_team(pg_temp.v('c'), public.host_create_player('M A'||i,'M',null), public.host_create_player('M B'||i,'M',null));
end loop; end $$;
insert into pg_temp.ctx select 'd', public.generate_draw(pg_temp.v('c'),'round_robin',4,2,'custom')::text;
select public.publish_draw(pg_temp.v('d'), '2026-10-10 08:00+05:30', 25, null);
insert into pg_temp.ctx select 'm', id::text from public.matches where tournament_id = pg_temp.v('t') limit 1;
reset role;
do $$ declare m public.matches; begin
  select * into m from public.matches where id = pg_temp.v('m');
  update public.players set user_id = '00000000-0000-0000-0000-0000000e0002' where id = m.a1;
  update public.players set user_id = '00000000-0000-0000-0000-0000000e0003' where id = m.a2;
  update public.players set user_id = '00000000-0000-0000-0000-0000000e0004' where id = m.b1;
  update public.players set user_id = '00000000-0000-0000-0000-0000000e0005' where id = m.b2;
  insert into public.players (id, user_id, full_name, gender) values ('PMR06', '00000000-0000-0000-0000-0000000e0006', 'Else Where', 'M');
end $$;

-- ── consent ──
set local role authenticated;
select pg_temp.be(2);
select throws_ok($$ select public.set_my_video_choice(true) $$, '22023', null, 'age must be answered');
select throws_ok($$ select public.set_my_video_choice(true, true) $$, '22023', null, 'a minor needs a guardian');
select throws_ok($$ select public.set_my_video_choice(true, true, ' ') $$, '22023', null, 'a blank guardian does not count');
select lives_ok($$ select public.set_my_video_choice(true, true, 'Parent Name', true) $$, 'a minor with a guardian');
select is((select count(*)::int from public.player_video_terms), 1, 'a player sees their own terms');
select pg_temp.be(3);
select is((select count(*)::int from public.player_video_terms), 0, 'and nobody else''s');
reset role;
select is((select guardian_consent or dossier_public from public.players where user_id = '00000000-0000-0000-0000-0000000e0002'), false,
  'the public players table does not reveal a minor, and a minor''s stats are never public');
set local role authenticated;
select lives_ok($$ select public.set_my_video_consent(true) $$, 'the old call still works');
reset role;
select is(public.video_ok((select a2 from public.matches where id = pg_temp.v('m'))), false, 'but is not enough without the age answer');

-- ── asking for a report ──
set local role authenticated;
select pg_temp.be(1);
select throws_ok($$ select public.request_match_report(pg_temp.v('m'), 'A', 'storage://raw/x.mp4') $$, 'P0001', 'Finish the match first.', 'not before the match is over');
reset role;
update public.matches set status = 'final', result = 'played', sets = '[[6,4],[6,3]]' where id = pg_temp.v('m');
set local role authenticated;
select throws_like($$ select public.request_match_report(pg_temp.v('m'), 'A', 'storage://raw/x.mp4') $$, '%not calibrated%', 'needs a calibrated camera');
reset role;
update public.tournament_courts set calibration = '{"H":[[1,0,0],[0,1,0],[0,0,1]]}' where tournament_id = pg_temp.v('t');
set local role authenticated;
select throws_like($$ select public.request_match_report(pg_temp.v('m'), 'A', 'storage://raw/x.mp4') $$, '%which side%', 'needs to know who stood where');
reset role;
update public.matches set a1_side = 'D', b2_side = 'D' where id = pg_temp.v('m');
select is((select public.match_sides(m) from public.matches m where id = pg_temp.v('m')),
  '{"A":{"right_slot":"a1","left_slot":"a2"},"B":{"right_slot":"b2","left_slot":"b1"}}'::jsonb, 'one side given is enough to place the partner');
update public.matches set a2_side = 'D' where id = pg_temp.v('m');
select is((select public.match_sides(m) from public.matches m where id = pg_temp.v('m')), null, 'both on the right is refused, not guessed');
update public.matches set a2_side = null where id = pg_temp.v('m');
set local role authenticated;
select lives_ok($$ select public.request_match_report(pg_temp.v('m'), 'A', 'storage://raw/x.mp4') $$, 'host asks for the report');
select is((select count(*)::int from public.vision_jobs), 1, 'host sees the job');
select pg_temp.be(7);
select throws_ok($$ select public.request_match_report(pg_temp.v('m'), 'A') $$, '42501', null, 'another host cannot');
select is((select count(*)::int from public.vision_jobs), 0, 'nor see the job');
select throws_ok($$ select public.claim_vision_job('me') $$, '42501', null, 'only the worker takes jobs');
select throws_ok($$ select public.finish_vision_job(gen_random_uuid(), 'me', '{}', '[]') $$, '42501', null, 'or finishes them');

-- ── the worker; only one of four agreed ──
reset role; set local role service_role; select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into pg_temp.ctx select 'j', public.claim_vision_job('w1') ->> 'job_id';
select isnt(pg_temp.v('j'), null, 'worker gets the job');
select is(public.claim_vision_job('w2'), null, 'nobody else gets it');
select throws_ok($$ select public.progress_vision_job(pg_temp.v('j'), 'w2', 'x') $$, 'P0001', null, 'another worker cannot report on it');
select lives_ok($$ select public.finish_vision_job(pg_temp.v('j'), 'w1', pg_temp.a('v1'), pg_temp.c('r1')) $$, 'finished');
reset role;
select is((select string_agg(k, ',') from public.match_analysis a, jsonb_object_keys(a.analysis -> 'players') k where match_id = pg_temp.v('m')), 'A-right', 'only the player who agreed is stored');
select is((select count(*)::int from public.match_clips), 0, 'no clips until all four agree');
select is((select count(*)::int from public.vision_trash), 2, 'the uploaded files are thrown away');
select is((select count(*)::int from public.notifications where kind = 'match_report'), 1, 'only that player is told');

-- ── all four agree, b1 makes theirs public; run again ──
set local role authenticated;
select pg_temp.be(3); select public.set_my_video_choice(true, false);
select pg_temp.be(4); select public.set_my_video_choice(true, false, null, true);
select pg_temp.be(5); select public.set_my_video_choice(true, false);
select pg_temp.be(1); select lives_ok($$ select public.request_match_report(pg_temp.v('m'), 'A') $$, 'run again');
reset role; set local role service_role; select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.claim_vision_job('w1');
select public.finish_vision_job(pg_temp.v('j'), 'w1', pg_temp.a('v2'), pg_temp.c('r2'));
reset role;
insert into storage.objects (bucket_id, name) values ('match-clips', pg_temp.v('m') || '/r2/0.mp4'), ('match-clips', pg_temp.v('m') || '/old/9.mp4');
select is((select count(*)::int from public.notifications where kind = 'match_report'), 4, 'each player told once, not twice');

set local role authenticated;
select pg_temp.be(2);
select is(pg_temp.names(public.match_report(pg_temp.v('m'))), 'a1,a2,b1,b2', 'a player sees the match');
select is((public.match_report(pg_temp.v('m')) ->> 'in_match')::boolean, true, 'and is known to be in it');
select is((select count(*)::int from public.match_clips), 2, 'and the clips');
select is((select count(*)::int from storage.objects where bucket_id = 'match-clips'), 1, 'and only files that belong to a clip');
select is((select count(*)::int from public.match_analysis), 0, 'but not the raw table');
select pg_temp.be(4);
select is((select count(*)::int from public.match_clips), 2, 'an opponent in the match sees the clips');
select pg_temp.be(1);
select is((select count(*)::int from public.match_clips), 2, 'so does the host');
select throws_ok($$ insert into public.match_clips (match_id, rally_id, set_no, game_no, games, point_score, winner, duration_s, storage_path)
  values (pg_temp.v('m'), 9, 1, 1, '{0,0}', '0-0', 'A', 5, 'x') $$, '42501', null, 'clips are written by the worker only');
select pg_temp.be(6);
select is(pg_temp.names(public.match_report(pg_temp.v('m'))), 'b1', 'a stranger sees only the public player');
select is(public.match_report(pg_temp.v('m')) -> 'teams', '{}'::jsonb, 'no pair numbers');
select is(public.match_report(pg_temp.v('m')) -> 'not_agreed', 'null'::jsonb, 'nor who agreed');
select is((select count(*)::int from public.match_clips), 0, 'a stranger sees no clips');
select is((select count(*)::int from storage.objects where bucket_id = 'match-clips'), 0, 'nor files');
select is((select count(*)::int from public.player_movement((select b1 from public.matches where id = pg_temp.v('m')))), 1, 'public trends');
select is((select count(*)::int from public.player_movement((select a2 from public.matches where id = pg_temp.v('m')))), 0, 'private trends stay private');
select public.log_report_use(pg_temp.v('m'), 'open');
select pg_temp.be(3);
select is((select count(*)::int from public.player_movement((select a2 from public.matches where id = pg_temp.v('m')))), 1, 'own trends');
select public.log_report_use(pg_temp.v('m'), 'open'); select public.log_report_use(pg_temp.v('m'), 'open');
reset role; set local role anon; select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(pg_temp.names(public.match_report(pg_temp.v('m'))), 'b1', 'signed-out visitors see only the public player');
select throws_ok($$ select count(*) from public.match_clips $$, '42501', null, 'and cannot ask for clips');
reset role;
select is((select string_agg(times::text, ',') from public.report_usage), '2', 'usage counts players of the match only');

-- ── one player withdraws ──
delete from public.vision_trash;
set local role authenticated;
select pg_temp.be(4);
select lives_ok($$ select public.set_my_video_choice(false) $$, 'withdraws');
reset role;
select is((select string_agg(k, ',' order by k) from public.match_analysis a, jsonb_object_keys(a.analysis -> 'players') k where match_id = pg_temp.v('m')), 'A-left,A-right,B-right', 'their stats are deleted');
select is((select a.analysis -> 'teams' ? 'B' from public.match_analysis a where match_id = pg_temp.v('m')), false, 'and their pair''s');
select is((select count(*)::int from public.match_clips), 0, 'every clip is deleted');
select is((select count(*)::int from public.vision_trash), 2, 'and its file queued for deletion');
set local role authenticated;
select pg_temp.be(2);
select is(pg_temp.names(public.match_report(pg_temp.v('m'))), 'a1,a2,b2', 'the others keep their own stats');
select is((select count(*)::int from storage.objects where bucket_id = 'match-clips'), 0, 'files can no longer be opened');
select pg_temp.be(6);
select is(public.match_report(pg_temp.v('m')), null, 'nothing public is left');

-- ── a worker that died ──
select pg_temp.be(1); select public.request_match_report(pg_temp.v('m'), 'B');
reset role; set local role service_role; select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.claim_vision_job('w1');
reset role; update public.vision_jobs set heartbeat_at = now() - interval '20 minutes';
set local role service_role; select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(public.claim_vision_job('w2') ->> 'job_id', pg_temp.v('j')::text, 'a silent worker loses the job');
select throws_ok($$ select public.finish_vision_job(pg_temp.v('j'), 'w1', pg_temp.a('v3'), '[]') $$, 'P0001', null, 'and cannot overwrite the result later');
select lives_ok($$ select public.progress_vision_job(pg_temp.v('j'), 'w2', 'sync', 'Score does not match the video.') $$, 'failure is reported');
reset role;
select is((select status || ':' || error from public.vision_jobs), 'failed:Score does not match the video.', 'and kept for the host');
select * from finish();
rollback;

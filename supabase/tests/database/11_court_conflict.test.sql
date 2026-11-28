-- One live match per court; the scorer can move a match to the court it's really on.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, aud, role) values
 ('00000000-0000-0000-0000-0000000061a1','h@court.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000061a2','v@court.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000061a3','x@court.test',now(),'authenticated','authenticated');
insert into public.host_grants (email) values ('h@court.test');
create table pg_temp.ctx (k text primary key, v text); grant all on pg_temp.ctx to authenticated;
create function pg_temp.v(text) returns uuid language sql as $$ select v::uuid from pg_temp.ctx where k = $1 $$;

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000061a1","role":"authenticated"}',true);
set local role authenticated;
insert into pg_temp.ctx select 't', public.create_tournament('Court Cup','','',current_date,current_date,null,'[{"division":"OD","level":"medium","max_teams":8}]')::text;
insert into pg_temp.ctx select 'c', id::text from public.tournament_categories where tournament_id = pg_temp.v('t');
select public.set_courts(pg_temp.v('t'),'[{"name":"Court 1"},{"name":"Court 2"}]');
select public.set_tournament_status(pg_temp.v('t'),'open');
do $$ declare i int; begin for i in 1..4 loop perform public.host_add_team(pg_temp.v('c'), public.host_create_player('C A'||i,'M',null), public.host_create_player('C B'||i,'M',null)); end loop; end $$;
insert into pg_temp.ctx select 'd', public.generate_draw(pg_temp.v('c'),'round_robin',4,2,'custom')::text;
select public.publish_draw(pg_temp.v('d'), '2026-10-10 08:00+05:30', 25, null);
select public.set_tournament_status(pg_temp.v('t'),'live');
-- two matches both planned for Court 2 (the match-day mix-up)
insert into pg_temp.ctx select 'm1', id::text from public.matches where tournament_id = pg_temp.v('t') order by scheduled_at, court limit 1;
insert into pg_temp.ctx select 'm2', id::text from public.matches where tournament_id = pg_temp.v('t') and id <> pg_temp.v('m1') order by scheduled_at, court limit 1;
select public.host_edit_match(pg_temp.v('m1'), 'Court 2');
select public.host_edit_match(pg_temp.v('m2'), 'Court 2');
select public.grant_scorer(pg_temp.v('t'), 'v@court.test', '{}', array['Court 2']);
reset role;

-- volunteer starts the first match on Court 2
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000061a2","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$ select public.apply_score(pg_temp.v('m1'), gen_random_uuid(), '{"type":"start"}') $$, 'first match starts on Court 2');
select throws_ok($$ select public.apply_score(pg_temp.v('m2'), gen_random_uuid(), '{"type":"start"}') $$, 'PC409', null,
  'second match cannot also go live on Court 2');
select is((select status::text from public.matches where id = pg_temp.v('m2')), 'scheduled', 'second match still not started');

-- the volunteer says it is really on Court 1, then starts it
select throws_ok($$ select public.move_match_court(pg_temp.v('m2'), 'Court 9') $$, '22023', null, 'unknown court refused');
select throws_ok($$ select public.move_match_court(pg_temp.v('m2'), '  ') $$, '22023', null, 'empty court refused');
select lives_ok($$ select public.move_match_court(pg_temp.v('m2'), 'Court 1') $$, 'volunteer moves it to Court 1');
select is((select court from public.matches where id = pg_temp.v('m2')), 'Court 1', 'court changed');
select ok((select pg_temp.v('m2') = any (match_ids) from public.tournament_scorers where email = 'v@court.test'),
  'Court 2 volunteer keeps the match they moved');
select ok(public.can_score(pg_temp.v('m2')), 'and can still score it');
select lives_ok($$ select public.apply_score(pg_temp.v('m2'), gen_random_uuid(), '{"type":"start"}') $$, 'now it starts on Court 1');
select is((select count(*)::int from public.matches where tournament_id = pg_temp.v('t') and status = 'live'), 2, 'two live matches, one per court');

-- a live match can't be moved onto a court that's already live
select throws_ok($$ select public.move_match_court(pg_temp.v('m2'), 'Court 2') $$, 'PC409', null, 'cannot move onto a live court');
select lives_ok($$ select public.move_match_court(pg_temp.v('m2'), 'Court 1') $$, 'same court is a no-op');
reset role;

-- a stranger can't move matches
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000061a3","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ select public.move_match_court(pg_temp.v('m1'), 'Court 1') $$, '42501', null, 'a stranger cannot change courts');
reset role; set local role anon;
select throws_ok($$ select public.move_match_court(pg_temp.v('m1'), 'Court 1') $$, '42501', null, 'public cannot call it');
reset role;

-- host can move a match too; finished matches can't move
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000061a1","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$ select public.apply_score(pg_temp.v('m1'), gen_random_uuid(), '{"type":"set_score","sets":[[6,2],[6,2]]}') $$, 'host enters a full score');
select lives_ok($$ select public.apply_score(pg_temp.v('m1'), gen_random_uuid(), '{"type":"finish"}') $$, 'host finishes match 1');
select throws_ok($$ select public.move_match_court(pg_temp.v('m1'), 'Court 1') $$, 'P0001', null, 'finished match cannot move');
select lives_ok($$ select public.move_match_court(pg_temp.v('m2'), 'Court 2') $$, 'Court 2 is free again: host moves match 2 there');
reset role;
select * from finish();
rollback;

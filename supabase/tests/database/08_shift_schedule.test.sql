-- Host changes timings: one match, or shift the rest of a court/day.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, aud, role) values
 ('00000000-0000-0000-0000-0000000051a1','h@shift.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000051a2','x@shift.test',now(),'authenticated','authenticated');
insert into public.host_grants (email) values ('h@shift.test');
create table pg_temp.ctx (k text primary key, v text); grant all on pg_temp.ctx to authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000051a1","role":"authenticated"}',true);
set local role authenticated;
insert into pg_temp.ctx select 't', public.create_tournament('Shift Cup','','',current_date,current_date,null,'[{"division":"OD","level":"medium","max_teams":8}]')::text;
insert into pg_temp.ctx select 'c', id::text from public.tournament_categories where tournament_id=(select v::uuid from pg_temp.ctx where k='t');
select public.set_courts((select v::uuid from pg_temp.ctx where k='t'),'[{"name":"Court 1"},{"name":"Court 2"}]');
select public.set_tournament_status((select v::uuid from pg_temp.ctx where k='t'),'open');
do $$ declare i int; begin for i in 1..4 loop perform public.host_add_team((select v::uuid from pg_temp.ctx where k='c'), public.host_create_player('S A'||i,'M',null), public.host_create_player('S B'||i,'M',null)); end loop; end $$;
insert into pg_temp.ctx select 'd', public.generate_draw((select v::uuid from pg_temp.ctx where k='c'),'round_robin',4,2,'custom')::text;
select public.publish_draw((select v::uuid from pg_temp.ctx where k='d'), '2026-10-10 08:00+05:30', 25, null);
select public.set_tournament_status((select v::uuid from pg_temp.ctx where k='t'),'live');
reset role;
create table pg_temp.before as select id, scheduled_at, court from public.matches where tournament_id=(select v::uuid from pg_temp.ctx where k='t');
-- start one match so it is live
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000051a1","role":"authenticated"}',true);
set local role authenticated;
insert into pg_temp.ctx select 'live', id::text from public.matches where tournament_id=(select v::uuid from pg_temp.ctx where k='t') order by scheduled_at, court limit 1;
select public.apply_score((select v::uuid from pg_temp.ctx where k='live'), gen_random_uuid(), '{"type":"start"}');
select is(public.shift_schedule((select v::uuid from pg_temp.ctx where k='t'), 20, 'Court 2'),
  (select count(*)::int from public.matches where tournament_id=(select v::uuid from pg_temp.ctx where k='t') and court='Court 2' and status='scheduled'), 'only Court 2 scheduled matches move');
select throws_ok($$ select public.shift_schedule((select v::uuid from pg_temp.ctx where k='t'), 0) $$, '22023', null, '0 minutes refused');
select lives_ok($q$ select public.set_match_details((select id from public.matches where tournament_id=(select v::uuid from pg_temp.ctx where k='t') and status='scheduled' order by scheduled_at limit 1), '', null, '2026-10-10 15:00+05:30') $q$, 'single time change');
reset role;
select is((select count(*)::int from public.matches m join pg_temp.before b using (id) where m.court='Court 2' and m.status='scheduled' and m.scheduled_at = b.scheduled_at + interval '20 min'
   and m.scheduled_at <> '2026-10-10 15:00+05:30'), (select count(*)::int from public.matches where tournament_id=(select v::uuid from pg_temp.ctx where k='t') and court='Court 2' and status='scheduled' and scheduled_at <> '2026-10-10 15:00+05:30'), 'Court 2 moved by 20 min');
select is((select m.scheduled_at from public.matches m where id=(select v::uuid from pg_temp.ctx where k='live')), (select scheduled_at from pg_temp.before where id=(select v::uuid from pg_temp.ctx where k='live')), 'live match untouched');
select ok((select count(*) from public.matches where status='scheduled' and scheduled_at='2026-10-10 15:00+05:30')=1, 'set_match_details moved one match to 3 PM');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000051a2","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ select public.shift_schedule((select v::uuid from pg_temp.ctx where k='t'), 10) $$, '42501', null, 'a stranger cannot shift');
reset role; set local role anon;
select throws_ok($$ select public.shift_schedule((select v::uuid from pg_temp.ctx where k='t'), 10) $$, '42501', null, 'public cannot call it');
reset role;
select * from finish();
rollback;

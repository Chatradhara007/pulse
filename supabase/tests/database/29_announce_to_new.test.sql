-- Announcements reach players who register later only when the host's toggle is on.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000029b1', 'host@ann.test', now(), 'authenticated', 'authenticated');
insert into public.host_grants (email) values ('host@ann.test');
create function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true) $$;
create table pg_temp.ctx (k text primary key, v text);
grant all on pg_temp.ctx to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select v::uuid from pg_temp.ctx where k = p $$;
create function pg_temp.add_team(a text, b text) returns void language plpgsql as $$
begin
  insert into pg_temp.ctx values (a, public.host_create_player(a || ' Tester', 'M', '')), (b, public.host_create_player(b || ' Tester', 'M', ''));
  perform public.host_add_team(pg_temp.id('cat'), (select v from pg_temp.ctx where k = a), (select v from pg_temp.ctx where k = b), 'test');
end $$;
create function pg_temp.got(p text) returns text language sql security definer as $$
  select coalesce(string_agg(n.data ->> 'title', ',' order by n.data ->> 'title'), '')
  from public.notifications n where n.kind = 'announcement' and n.player_id = (select v from pg_temp.ctx where k = p) $$;
grant execute on function pg_temp.id(text), pg_temp.add_team(text, text), pg_temp.got(text) to authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-0000000029b1');
set local role authenticated;
insert into pg_temp.ctx select 't', public.create_tournament('Announce Cup', 'Court', '', current_date, current_date, null,
  '[{"division":"MD","level":"medium","max_teams":8}]')::text;
insert into pg_temp.ctx select 'cat', id::text from public.tournament_categories where tournament_id = pg_temp.id('t');
select public.set_tournament_status(pg_temp.id('t'), 'open');

select pg_temp.add_team('early1', 'early2');
select is(public.post_announcement(pg_temp.id('t'), 'A-on', 'for everyone'), 2, 'sent to the 2 registered (toggle on by default)');
select is(public.post_announcement(pg_temp.id('t'), 'B-off', 'only now', false), 2, 'toggle off: sent to the 2 registered');
select pg_temp.add_team('late1', 'late2');
select is(pg_temp.got('late1'), 'A-on', 'a later player gets only the toggle-on announcement');
select is(pg_temp.got('late2'), 'A-on', 'so does their partner');
select is(pg_temp.got('early1'), 'A-on,B-off', 'earlier players are not sent it twice');
select is((select recipients from public.tournament_announcements where tournament_id = pg_temp.id('t') and title = 'A-on'), 4,
  'the sent count includes later players');

select public.set_tournament_status(pg_temp.id('t'), 'live');
select public.set_tournament_status(pg_temp.id('t'), 'completed');
reset role;
-- a team change after the event: the trigger stays quiet
delete from public.notifications where kind = 'announcement' and player_id = (select v from pg_temp.ctx where k = 'late1');
update public.entry_players set active = true where player_id = (select v from pg_temp.ctx where k = 'late1');
select is(pg_temp.got('late1'), '', 'nothing is sent once the event is completed');

select * from finish();
rollback;

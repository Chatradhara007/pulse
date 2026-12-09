-- 20261207000500: a host's announcement reaches every registered player, and only them.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000027b0', 'host27@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000027b1', 'other27@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000002701', 'a1@pgtap27.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000002702', 'a2@pgtap27.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000002703', 'a3@pgtap27.test', now(), 'authenticated', 'authenticated');
insert into public.players (id, user_id, full_name, gender) values
  ('A1', '00000000-0000-0000-0000-000000002701', 'Ann One', 'M'),
  ('A2', '00000000-0000-0000-0000-000000002702', 'Ann Two', 'M'),
  ('A3', '00000000-0000-0000-0000-000000002703', 'Ann Three', 'M');
insert into public.host_grants (email) values ('host27@pgtap.test'), ('other27@pgtap.test');
insert into public.tournaments (id, name, starts_on, ends_on, host_user, status) values
  ('27000000-0000-0000-0000-000000000001', 'Announce Cup', current_date + 7, current_date + 8, '00000000-0000-0000-0000-0000000027b0', 'open'),
  ('27000000-0000-0000-0000-000000000002', 'Draft Cup', current_date + 7, current_date + 8, '00000000-0000-0000-0000-0000000027b0', 'draft');
insert into public.tournament_categories (id, tournament_id, division, level, max_teams) values
  ('27000000-0000-0000-0000-0000000000c1', '27000000-0000-0000-0000-000000000001', 'MD', 'beginner', 8);
create function pg_temp.as_(uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', $1, 'role', 'authenticated')::text, true) $$;

-- A1 + A2 register as a team; A3 isn't registered
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-000000002701');
select lives_ok($$select public.register_team('27000000-0000-0000-0000-0000000000c1', 'A2')$$, 'A1 invites A2');
select pg_temp.as_('00000000-0000-0000-0000-000000002702');
select lives_ok($$select public.respond_partner_request((select id from public.partner_requests where to_player = 'A2'), true)$$, 'A2 accepts');

-- a stranger and a plain player cannot post
select pg_temp.as_('00000000-0000-0000-0000-000000002703');
select throws_ok($$select public.post_announcement('27000000-0000-0000-0000-000000000001', 'Hi', 'Hello')$$, '42501', null, 'a player cannot post');
select pg_temp.as_('00000000-0000-0000-0000-0000000027b1');
select throws_ok($$select public.post_announcement('27000000-0000-0000-0000-000000000001', 'Hi', 'Hello')$$, '42501', null, 'another host cannot post on this tournament');

-- the host can
select pg_temp.as_('00000000-0000-0000-0000-0000000027b0');
select throws_ok($$select public.post_announcement('27000000-0000-0000-0000-000000000001', '  ', 'Hello')$$, '22023', null, 'a title is required');
select throws_ok($$select public.post_announcement('27000000-0000-0000-0000-000000000001', 'Hi', repeat('x', 1001))$$, '22023', null, 'the message has a length cap');
select throws_ok($$select public.post_announcement('27000000-0000-0000-0000-000000000002', 'Hi', 'Hello')$$, 'P0001', null, 'not on a draft tournament');
select is(public.post_announcement('27000000-0000-0000-0000-000000000001', 'Court change', 'Day 1 moves to Court 4.'), 2, 'host posts: 2 players notified');
reset role;
select is((select count(*)::int from public.notifications where kind = 'announcement' and player_id in ('A1', 'A2')), 2, 'both registered players got a notification');
select is((select count(*)::int from public.notifications where kind = 'announcement' and player_id = 'A3'), 0, 'the unregistered player did not');
select is((select data->>'title' from public.notifications where kind = 'announcement' and player_id = 'A1'), 'Court change', 'it carries the title');
select is((select count(*)::int from public.email_outbox where template = 'announcement'), 0, 'and no email is queued');

-- who can read the text
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-000000002701');
select is((select count(*)::int from public.tournament_announcements), 1, 'a registered player can read it');
select pg_temp.as_('00000000-0000-0000-0000-000000002703');
select is((select count(*)::int from public.tournament_announcements), 0, 'an unregistered player cannot');
select throws_ok($$insert into public.tournament_announcements (tournament_id, title, body) values ('27000000-0000-0000-0000-000000000001', 'x', 'y')$$, '42501', null, 'nobody writes the table directly');

-- ten a day, then stop
select pg_temp.as_('00000000-0000-0000-0000-0000000027b0');
select lives_ok($$select public.post_announcement('27000000-0000-0000-0000-000000000001', 'n', 'm') from generate_series(1, 9)$$, 'nine more is fine');
select throws_ok($$select public.post_announcement('27000000-0000-0000-0000-000000000001', 'n', 'm')$$, 'P0001', null, 'the eleventh in a day is refused');
select finish();
rollback;

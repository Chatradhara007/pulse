-- 20261207000400: registration and partner notices are in-app, not email.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000026b0', 'host26@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000002601', 'n1@pgtap26.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000002602', 'n2@pgtap26.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000002603', 'n3@pgtap26.test', now(), 'authenticated', 'authenticated');
insert into public.players (id, user_id, full_name, gender) values
  ('N1', '00000000-0000-0000-0000-000000002601', 'Nila One', 'M'),
  ('N2', '00000000-0000-0000-0000-000000002602', 'Nila Two', 'M'),
  ('N3', '00000000-0000-0000-0000-000000002603', 'Nila Three', 'M');
insert into public.player_contacts (player_id, email, phone)
select id, lower(id) || '@pgtap26.test', '9000000000' from public.players where id like 'N_';
insert into public.tournaments (id, name, starts_on, ends_on, host_user, status) values
  ('26000000-0000-0000-0000-000000000001', 'Notify Open', current_date + 7, current_date + 8, '00000000-0000-0000-0000-0000000026b0', 'open');
insert into public.tournament_categories (id, tournament_id, division, level, max_teams) values
  ('26000000-0000-0000-0000-0000000000c1', '26000000-0000-0000-0000-000000000001', 'MD', 'beginner', 8);
create function pg_temp.as_(uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', $1, 'role', 'authenticated')::text, true) $$;
create temp table before as select count(*) n from public.email_outbox;

set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-000000002601');
select lives_ok($$select public.register_team('26000000-0000-0000-0000-0000000000c1', 'N2')$$, 'N1 invites N2');
reset role;
select is((select count(*)::int from public.notifications where player_id = 'N2' and kind = 'partner_request'), 1, 'N2 gets an in-app invite');
select ok((select data ? 'request_id' from public.notifications where player_id = 'N2'), 'it carries the request id for the Accept link');
select is((select count(*)::int from public.email_outbox) - (select n::int from before), 0, 'and no email is queued');

-- N3 joins N2 another way: N2's own invite to N3 is accepted, so N1 is told in-app
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-000000002602');
select lives_ok($$select public.register_team('26000000-0000-0000-0000-0000000000c1', 'N3')$$, 'N2 invites N3');
reset role;
create temp table r as select id from public.partner_requests where from_player = 'N2' and to_player = 'N3';
grant select on r to authenticated;
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-000000002603');
select is(public.respond_partner_request((select id from r), true), 'accepted', 'N3 accepts');
reset role;
select is((select count(*)::int from public.notifications where player_id = 'N1' and kind = 'partner_unavailable'), 1, 'N1 is told N2 joined another team');
select is((select count(*)::int from public.notifications where kind = 'registration_confirmed'), 2, 'both new teammates get a confirmation');
select is((select count(*)::int from public.email_outbox) - (select n::int from before), 0, 'still no emails');

-- tournament-wide notices still email
select public.enqueue_email('N1', 'tournament_cancelled', '{"tournament":"Notify Open"}');
select is((select count(*)::int from public.email_outbox) - (select n::int from before), 1, 'a cancellation is still emailed');

-- privacy and read state
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-000000002601');
select is((select count(*)::int from public.notifications), 1, 'N1 sees only their own notifications');
select throws_ok($$insert into public.notifications (player_id, kind) values ('N2', 'x')$$, '42501', null, 'players cannot write notifications');
select public.mark_notifications_read();
select is((select count(*)::int from public.notifications where read_at is null), 0, 'N1 marked theirs read');
reset role;
select is((select count(*)::int from public.notifications where player_id = 'N2' and read_at is null), 2, 'N2''s (invite and confirmation) are untouched');

select finish();
rollback;

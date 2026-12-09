-- 20261207000300: once a player is on a team, invites still waiting for them close.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000025b0', 'host25@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000002501', 'p1@pgtap25.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000002502', 'p2@pgtap25.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000002503', 'p3@pgtap25.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000002504', 'p4@pgtap25.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000002505', 'p5@pgtap25.test', now(), 'authenticated', 'authenticated');
insert into public.players (id, user_id, full_name, gender) values
  ('Q1', '00000000-0000-0000-0000-000000002501', 'Quin One', 'M'),
  ('Q2', '00000000-0000-0000-0000-000000002502', 'Quin Two', 'M'),
  ('Q3', '00000000-0000-0000-0000-000000002503', 'Quin Three', 'M'),
  ('Q4', '00000000-0000-0000-0000-000000002504', 'Quin Four', 'M'),
  ('Q5', '00000000-0000-0000-0000-000000002505', 'Quin Five', 'M');
insert into public.player_contacts (player_id, email, phone)
select id, lower(id) || '@pgtap25.test', '9000000000' from public.players where id like 'Q_';
insert into public.tournaments (id, name, starts_on, ends_on, host_user, status) values
  ('25000000-0000-0000-0000-000000000001', 'Invite Open', current_date + 7, current_date + 8, '00000000-0000-0000-0000-0000000025b0', 'open');
insert into public.tournament_categories (id, tournament_id, division, level, max_teams) values
  ('25000000-0000-0000-0000-0000000000c1', '25000000-0000-0000-0000-000000000001', 'MD', 'beginner', 8);
create function pg_temp.as_(uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', $1, 'role', 'authenticated')::text, true) $$;
create function pg_temp.req(f text, t text) returns uuid language sql as $$
  select id from public.partner_requests where from_player = f and to_player = t order by created_at desc limit 1 $$;
create function pg_temp.st(f text, t text) returns text language sql as $$
  select pr.status || '/' || coalesce(pr.closed_reason, '-') || '/' || e.status
    from public.partner_requests pr join public.entries e on e.id = pr.entry_id
   where pr.from_player = f and pr.to_player = t order by pr.created_at desc limit 1 $$;

-- ── 1. the friend's OWN invite is accepted: my invite to them closes ──────
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-000000002501');
select lives_ok($$select public.register_team('25000000-0000-0000-0000-0000000000c1', 'Q2')$$, 'Q1 invites Q2');
select pg_temp.as_('00000000-0000-0000-0000-000000002502');
select lives_ok($$select public.register_team('25000000-0000-0000-0000-0000000000c1', 'Q3')$$, 'Q2 invites Q3 instead');
reset role;
select is(pg_temp.st('Q1', 'Q2'), 'pending/-/pending_partner', 'both invites wait');
create temp table r1 as select pg_temp.req('Q2', 'Q3') id;
grant select on r1 to authenticated;
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-000000002503');
select is(public.respond_partner_request((select id from r1), true), 'accepted', 'Q3 accepts Q2');
reset role;
select is(pg_temp.st('Q2', 'Q3'), 'accepted/-/confirmed', 'Q2 and Q3 are a team');
select is(pg_temp.st('Q1', 'Q2'), 'cancelled/joined_other_team/cancelled', 'Q1''s invite to Q2 is closed, with the reason');
select ok(not exists (select 1 from public.entry_players ep join public.entries e on e.id = ep.entry_id
                      where ep.player_id = 'Q1' and ep.active), 'Q1 is free to register again');

-- ── 2. the friend accepts someone else's invite: mine closes too ─────────
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-000000002501');
select lives_ok($$select public.register_team('25000000-0000-0000-0000-0000000000c1', 'Q5')$$, 'Q1 invites Q5');
select pg_temp.as_('00000000-0000-0000-0000-000000002504');
select lives_ok($$select public.register_team('25000000-0000-0000-0000-0000000000c1', 'Q5')$$, 'Q4 invites Q5 too');
reset role;
create temp table r2 as select pg_temp.req('Q4', 'Q5') id;
grant select on r2 to authenticated;
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-000000002505');
select is(public.respond_partner_request((select id from r2), true), 'accepted', 'Q5 accepts Q4');
reset role;
select is(pg_temp.st('Q4', 'Q5'), 'accepted/-/confirmed', 'Q4 and Q5 are a team');
select is(pg_temp.st('Q1', 'Q5'), 'cancelled/joined_other_team/cancelled', 'Q1''s invite to Q5 is closed, with the reason');

-- ── 3. the inviter can see why, through the normal read rules ─────────────
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-000000002501');
select is((select count(*)::int from public.partner_requests where from_player = 'Q1' and closed_reason = 'joined_other_team'), 2,
  'Q1 can read both closed invites and why');
reset role;

select finish();
rollback;

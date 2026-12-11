-- Paid host plans (20261204000100_host_plans.sql): checkout, payment, the
-- per-plan limits, one tournament at a time, counted on Submit, a running
-- tournament outliving its plan, and admin / admin-granted hosts untouched.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000023a1', 'boss@plans.test',   now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000023b1', 'granted@plans.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000023c1', 'monthly@plans.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000023c2', 'single@plans.test',  now(), 'authenticated', 'authenticated');
insert into public.admins (email) values ('boss@plans.test');
insert into public.host_grants (email) values ('granted@plans.test');

create function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true) $$;
create table pg_temp.ctx (k text primary key, v text);
grant all on pg_temp.ctx to authenticated, anon;
create function pg_temp.new_event(p_name text) returns uuid language sql as $$
  select public.create_tournament(p_name, 'Court 1', '', current_date, current_date, null,
    '[{"division":"MD","level":"medium","max_teams":8}]') $$;
grant execute on function pg_temp.new_event(text) to authenticated;

-- ── the price list is public ─────────────────────────────────────────────
set local role anon;
select is((select count(*)::int from public.host_plans), 5, 'anyone can read the 5 plans');
reset role;

-- ── checkout ─────────────────────────────────────────────────────────────
select pg_temp.as_user('00000000-0000-0000-0000-0000000023c1');
set local role authenticated;
select ok(not public.is_host(), 'a player is not a host before paying');
select throws_ok($$ select public.start_host_application('monthly', 'Mo Host', '98765 43210', 'Club', 'Hyderabad', '', 'BADGSTIN', 'X') $$,
  '22023', null, 'a malformed GSTIN is refused');
select throws_ok($$ select public.start_host_application('monthly', 'Mo Host', '123', 'Club', 'Hyderabad') $$,
  '22023', null, 'a short phone number is refused');
select throws_ok($$ select public.start_host_application('monthly', 'Mo Host', '98765432101', 'Club', 'Hyderabad') $$,
  '22023', null, 'an 11-digit number is refused');
select throws_ok($$ select public.start_host_application('monthly', 'Mo Host', '98765abcde', 'Club', 'Hyderabad') $$,
  '22023', null, 'letters are refused');
insert into pg_temp.ctx select 'app_m', public.start_host_application('monthly', 'Mo Host', '98765 43210', 'Rally Club', 'Hyderabad', 'Gachibowli', '36ABCDE1234F1Z5', 'Rally Club LLP')::text;
select is((select amount_inr from public.host_applications where id = (select v::uuid from pg_temp.ctx where k = 'app_m')), 1500, 'checkout records the plan price');
select throws_ok($$ select public.activate_host_subscription((select v::uuid from pg_temp.ctx where k = 'app_m'), 'pay_fake', 150000) $$,
  '42501', null, 'a signed-in user cannot grant themselves a plan');
reset role;

-- ── payment (what the razorpay-webhook function calls) ───────────────────
select throws_ok($$ select public.activate_host_subscription((select v::uuid from pg_temp.ctx where k = 'app_m'), 'pay_m1', 100) $$,
  'P0001', null, 'a wrong amount is refused');
select is(public.activate_host_subscription((select v::uuid from pg_temp.ctx where k = 'app_m'), 'pay_m1', 150000) ->> 'status',
  'activated', 'the right amount activates the plan');
select is(public.activate_host_subscription((select v::uuid from pg_temp.ctx where k = 'app_m'), 'pay_m1', 150000) ->> 'status',
  'duplicate', 'the same payment again changes nothing');
select is((select count(*)::int from public.host_subscriptions where email = 'monthly@plans.test'), 1, 'one plan for one payment');
select is((select count(*)::int from public.email_outbox where to_email = 'monthly@plans.test' and template = 'host_access_granted'), 1,
  'a confirmation email is queued');
select ok((select ends_at between now() + interval '29 days' and now() + interval '31 days' from public.host_subscriptions where email = 'monthly@plans.test'),
  'the monthly plan runs 30 days');

-- ── monthly: 2 tournaments, one at a time, counted on Submit ─────────────
select pg_temp.as_user('00000000-0000-0000-0000-0000000023c1');
set local role authenticated;
select ok(public.is_host(), 'paid: now a host');
select is((public.my_host_plan() -> 'next' ->> 'slots_left')::int, 2, '2 tournaments left');
insert into pg_temp.ctx select 't1', pg_temp.new_event('Monthly One')::text;
select isnt((select subscription_id from public.tournaments where id = (select v::uuid from pg_temp.ctx where k = 't1')), null,
  'the tournament is tied to the plan');
select is((public.my_host_plan() -> 'next' ->> 'slots_left')::int, 1, 'creating takes a slot');
select is(public.my_host_plan() -> 'open_tournament' ->> 'name', 'Monthly One', 'the open tournament is reported');
select throws_ok($$ select pg_temp.new_event('Monthly Two') $$, 'P0001', null,
  'a second tournament is refused while the first is not ended');
reset role;

-- the plan expires while the tournament is still running
update public.host_subscriptions set ends_at = now() - interval '1 hour' where email = 'monthly@plans.test';
select pg_temp.as_user('00000000-0000-0000-0000-0000000023c1');
set local role authenticated;
select ok(public.is_host(), 'still a host after expiry: the tournament is not ended');
select lives_ok($$ select public.set_tournament_status((select v::uuid from pg_temp.ctx where k = 't1'), 'open') $$,
  'and can still run it');
select lives_ok($$ select public.cancel_tournament((select v::uuid from pg_temp.ctx where k = 't1'), 'rained out') $$,
  'and can cancel it');
select ok(not public.is_host(), 'expired and nothing running: no longer a host');
select throws_ok($$ select pg_temp.new_event('After expiry') $$, null, null, 'an expired plan cannot create');
reset role;

-- back inside the plan period: the cancelled-before-play tournament gave its slot back
update public.host_subscriptions set ends_at = now() + interval '10 days' where email = 'monthly@plans.test';
select pg_temp.as_user('00000000-0000-0000-0000-0000000023c1');
set local role authenticated;
select is((public.my_host_plan() -> 'next' ->> 'slots_left')::int, 2, 'cancelled before any match: the slot comes back');
insert into pg_temp.ctx select 't2', pg_temp.new_event('Monthly Two')::text;
reset role;
update public.tournaments set status = 'submitted', submitted_at = now() where id = (select v::uuid from pg_temp.ctx where k = 't2');
select pg_temp.as_user('00000000-0000-0000-0000-0000000023c1');
set local role authenticated;
select is((public.my_host_plan() -> 'next' ->> 'used')::int, 1, 'submitted: 1 used');
insert into pg_temp.ctx select 't3', pg_temp.new_event('Monthly Three')::text;
reset role;
update public.tournaments set status = 'submitted', submitted_at = now() where id = (select v::uuid from pg_temp.ctx where k = 't3');
select pg_temp.as_user('00000000-0000-0000-0000-0000000023c1');
set local role authenticated;
select ok(public.my_host_plan() -> 'next' = 'null'::jsonb, 'both slots used: no plan left to create with');
select ok(not public.is_host(), 'both used and submitted: no longer a host');
reset role;

-- hourly sweep emails once
select public.host_plan_sweep();
select public.host_plan_sweep();
select is((select count(*)::int from public.email_outbox where to_email = 'monthly@plans.test' and template = 'host_access_ended'), 1,
  'the plan-ended email is sent once');

-- ── single: no end date, admin marks paid ────────────────────────────────
select pg_temp.as_user('00000000-0000-0000-0000-0000000023c2');
set local role authenticated;
insert into pg_temp.ctx select 'app_s', public.start_host_application('single', 'Sid Single', '+919876543210', 'Smash', 'Hyderabad')::text;
select is((select count(*)::int from public.host_applications), 1, 'a buyer sees only their own checkouts');
select throws_ok($$ select public.admin_mark_host_paid((select v::uuid from pg_temp.ctx where k = 'app_s'), 'trying') $$,
  null, null, 'a non-admin cannot mark a checkout paid');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000023a1');
set local role authenticated;
select is(public.admin_mark_host_paid((select v::uuid from pg_temp.ctx where k = 'app_s'), 'paid by UPI, checked') ->> 'status',
  'activated', 'admin marks a UPI payment as paid');
reset role;
select is((select ends_at from public.host_subscriptions where email = 'single@plans.test'), null, 'single has no end date');
select pg_temp.as_user('00000000-0000-0000-0000-0000000023c2');
set local role authenticated;
select is(public.my_host_plan() -> 'next' -> 'days_left', 'null'::jsonb, 'no days-left count for single');
insert into pg_temp.ctx select 's1', pg_temp.new_event('Single One')::text;
select throws_ok($$ select pg_temp.new_event('Single Two') $$, 'P0001', null, 'single: only one');
reset role;

-- admin revokes (refund): it stops at once, even mid-event
select pg_temp.as_user('00000000-0000-0000-0000-0000000023a1');
set local role authenticated;
select lives_ok($$ select public.revoke_host_subscription((select id from public.host_subscriptions where email = 'single@plans.test'), 'refunded') $$,
  'admin revokes a plan');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000023c2');
set local role authenticated;
select ok(not public.is_host(), 'a revoked plan ends host access');
reset role;

-- ── admin-granted hosts and admins are untouched ─────────────────────────
select pg_temp.as_user('00000000-0000-0000-0000-0000000023b1');
set local role authenticated;
select lives_ok($$ select pg_temp.new_event('Granted One') $$, 'an admin-granted host creates');
select lives_ok($$ select pg_temp.new_event('Granted Two') $$, 'and creates another while the first is open');
select is((select count(*)::int from public.tournaments where name like 'Granted%' and subscription_id is null), 2, 'no plan attached');
select is((public.my_host_plan() ->> 'exempt')::boolean, true, 'reported as exempt (no popup)');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000023a1');
set local role authenticated;
select lives_ok($$ select pg_temp.new_event('Admin One') $$, 'admin creates');
select lives_ok($$ select pg_temp.new_event('Admin Two') $$, 'admin creates again');
reset role;

select * from finish();
rollback;

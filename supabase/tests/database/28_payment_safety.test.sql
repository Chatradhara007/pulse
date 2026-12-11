-- Payment safety (20261211000100_payment_safety.sql): plan starts at payment
-- time, webhook + reconcile together give one plan, second payments and bad
-- amounts are reported to admins once, and the reconcile sweep picks the right
-- checkouts.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000024a1', 'boss@pay.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000024c1', 'buyer@pay.test', now(), 'authenticated', 'authenticated');
insert into public.admins (email) values ('boss@pay.test');

create function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true) $$;
create table pg_temp.ctx (k text primary key, v text);
grant all on pg_temp.ctx to authenticated, anon;

select pg_temp.as_user('00000000-0000-0000-0000-0000000024c1');
set local role authenticated;
insert into pg_temp.ctx select 'a1', public.start_host_application('monthly', 'Buyer One', '9876543210', 'Club', 'Hyderabad')::text;
insert into pg_temp.ctx select 'a2', public.start_host_application('monthly', 'Buyer One', '9876543210', 'Club', 'Hyderabad')::text;
insert into pg_temp.ctx select 'a3', public.start_host_application('monthly', 'Buyer One', '9876543210', 'Club', 'Hyderabad')::text;
select lives_ok($$ select public.attach_payment_link((select v::uuid from pg_temp.ctx where k = 'a2'), 'plink_two', 'https://rzp.io/x2') $$, 'link saved');
select lives_ok($$ select public.attach_payment_link((select v::uuid from pg_temp.ctx where k = 'a3'), 'plink_three', 'https://rzp.io/x3') $$, 'link saved');
select throws_ok($$ select public.activate_host_subscription((select v::uuid from pg_temp.ctx where k = 'a1'), 'pay_x', 150000, now()) $$,
  '42501', null, 'a host cannot switch their own plan on');
select throws_ok($$ select public.report_payment_issue(null, 'x', 'spam') $$, '42501', null, 'a host cannot raise admin alerts');
select throws_ok($$ select * from public.reconcile_due_checkouts(5) $$, '42501', null, 'a host cannot list checkouts');
reset role;

-- ── plan starts when the host paid ───────────────────────────────────────
select is(public.activate_host_subscription((select v::uuid from pg_temp.ctx where k = 'a1'), 'pay_1', 150000, now() - interval '2 days') ->> 'status',
  'activated', 'a late-arriving payment activates');
select ok((select abs(extract(epoch from starts_at - (now() - interval '2 days'))) < 5 from public.host_subscriptions where payment_id = 'pay_1'),
  'the plan starts at the payment time');
select ok((select ends_at::date = (now() - interval '2 days' + interval '30 days')::date from public.host_subscriptions where payment_id = 'pay_1'),
  'and ends 30 days after the payment');
select is(public.activate_host_subscription((select v::uuid from pg_temp.ctx where k = 'a2'), 'pay_2', 150000, now() + interval '1 day') ->> 'status',
  'activated', 'a payment time in the future is accepted');
select ok((select starts_at <= now() from public.host_subscriptions where payment_id = 'pay_2'), 'but the plan never starts in the future');

-- ── webhook and reconcile both arriving ──────────────────────────────────
select is(public.activate_host_subscription((select v::uuid from pg_temp.ctx where k = 'a1'), 'pay_1', 150000, now()) ->> 'status',
  'duplicate', 'the same payment again is a duplicate, not a second payment');
select is((select count(*)::int from public.host_subscriptions where application_id = (select v::uuid from pg_temp.ctx where k = 'a1')), 1,
  'one plan for one payment');
select is((select count(*)::int from public.email_outbox where to_email = 'buyer@pay.test' and template = 'host_access_granted'), 2,
  'one confirmation email per paid checkout');
select is(public.activate_host_subscription((select v::uuid from pg_temp.ctx where k = 'a1'), 'pay_1b', 150000) ->> 'status',
  'already_paid', 'a different second payment for a paid checkout is flagged');

-- ── admin alerts, once ───────────────────────────────────────────────────
select is(public.report_payment_issue((select v::uuid from pg_temp.ctx where k = 'a1'), 'pay_1b', 'paid twice'), true, 'a problem is recorded');
select is(public.report_payment_issue((select v::uuid from pg_temp.ctx where k = 'a1'), 'pay_1b', 'paid twice'), false, 'the same problem again is ignored');
select is((select count(*)::int from public.email_outbox where template = 'admin_payment_issue' and to_email = 'boss@pay.test'), 1,
  'the admin gets one email');
select is(public.report_payment_issue('00000000-0000-0000-0000-00000000ffff', 'pay_ghost', 'unknown checkout'), true,
  'a payment for an unknown checkout is still recorded');

-- ── wrong amount: not activated, and the sweep leaves it for the admin ───
select throws_ok($$ select public.activate_host_subscription((select v::uuid from pg_temp.ctx where k = 'a3'), 'pay_3', 100) $$,
  'P0001', null, 'a wrong amount is refused');
select ok((select (select v::uuid from pg_temp.ctx where k = 'a3') in (select id from public.reconcile_due_checkouts(50))),
  'an unpaid checkout with a link is due for a check');
update public.host_applications set last_reconciled_at = now() where id = (select v::uuid from pg_temp.ctx where k = 'a3');
select ok((select (select v::uuid from pg_temp.ctx where k = 'a3') not in (select id from public.reconcile_due_checkouts(50))),
  'but not again straight after a check');
update public.host_applications set last_reconciled_at = now() - interval '10 minutes' where id = (select v::uuid from pg_temp.ctx where k = 'a3');
select ok((select (select v::uuid from pg_temp.ctx where k = 'a3') in (select id from public.reconcile_due_checkouts(50))),
  'and due again a few minutes later');
select public.report_payment_issue((select v::uuid from pg_temp.ctx where k = 'a3'), 'pay_3', 'wrong amount');
select ok((select (select v::uuid from pg_temp.ctx where k = 'a3') not in (select id from public.reconcile_due_checkouts(50))),
  'a checkout with a recorded problem waits for the admin');
select ok((select (select v::uuid from pg_temp.ctx where k = 'a1') not in (select id from public.reconcile_due_checkouts(50))),
  'paid checkouts are never re-checked');

-- ── the admin backup still works ─────────────────────────────────────────
select pg_temp.as_user('00000000-0000-0000-0000-0000000024a1');
set local role authenticated;
select is(public.admin_mark_host_paid((select v::uuid from pg_temp.ctx where k = 'a3'), 'checked Razorpay, real amount arrived') ->> 'status',
  'activated', 'Mark paid still switches a plan on');
select ok((select count(*) from public.payment_issues) >= 3, 'admins can read payment problems');
reset role;

select * from finish();
rollback;

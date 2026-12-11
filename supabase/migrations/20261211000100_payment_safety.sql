-- Paid host plans: a payment must always reach PULSE.
--
-- Until now a plan was switched on only by Razorpay's webhook. If that message
-- was lost, rejected or never sent, the host had paid and got nothing. Now:
--   * razorpay-reconcile (Edge Function) asks Razorpay directly whether a
--     checkout was paid: when the host lands on the "done" page, and every few
--     minutes for recent unpaid checkouts (pg_cron below).
--   * Problems that need a person (wrong amount, a second payment for an
--     already-paid checkout, a paid checkout PULSE can't match) are recorded once
--     in payment_issues and emailed to the admins, instead of only a log line.
--   * A plan starts when the host paid, not when PULSE found out.
-- Additive: one column, one table, one replaced function (same name, one extra
-- optional argument, so every existing caller keeps working).

alter table public.host_applications add column last_reconciled_at timestamptz;

-- One row per payment problem; the unique key stops repeat alerts on retries.
create table public.payment_issues (
  id              bigint generated always as identity primary key,
  application_id  uuid references public.host_applications (id),
  payment_id      text not null default '',
  problem         text not null,
  created_at      timestamptz not null default now(),
  unique (application_id, payment_id)
);
alter table public.payment_issues enable row level security;
create policy "admins read payment issues" on public.payment_issues for select using (public.is_admin());

-- ── switching a plan on ──────────────────────────────────────────────────
-- Same as before, plus: p_paid_at (Razorpay's payment time) sets the plan
-- start; and a second check for this payment AFTER the checkout row is locked,
-- so the webhook and the reconcile job arriving together give one plan and no
-- false "paid twice" alert.
drop function public.activate_host_subscription(uuid, text, bigint);
create function public.activate_host_subscription(
  p_application uuid, p_payment_id text, p_amount_paise bigint, p_paid_at timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  a public.host_applications;
  pl public.host_plans;
  sid uuid;
  starts timestamptz := least(coalesce(p_paid_at, now()), now());
  ends timestamptz;
begin
  select id into sid from public.host_subscriptions where payment_id = p_payment_id;
  if sid is not null then return jsonb_build_object('status', 'duplicate', 'subscription_id', sid); end if;

  select * into a from public.host_applications where id = p_application for update;
  if a.id is null then raise exception 'Unknown checkout %.', p_application using errcode = 'P0001'; end if;

  -- whoever got here first may have just recorded this same payment
  select id into sid from public.host_subscriptions where payment_id = p_payment_id;
  if sid is not null then return jsonb_build_object('status', 'duplicate', 'subscription_id', sid); end if;

  if a.status = 'paid' then
    -- a different, second payment for a checkout that is already paid: an admin refunds it
    return jsonb_build_object('status', 'already_paid', 'application_id', a.id);
  end if;
  if p_amount_paise <> a.amount_inr::bigint * 100 then
    raise exception 'Paid % paise, expected % for checkout %.', p_amount_paise, a.amount_inr * 100, a.id using errcode = 'P0001';
  end if;

  select * into pl from public.host_plans where code = a.plan_code;
  ends := case when pl.duration_days is null then null else starts + make_interval(days => pl.duration_days) end;
  insert into public.host_subscriptions
    (email, user_id, plan_code, tournament_quota, starts_at, ends_at, application_id, payment_id, amount_inr)
  values (a.email, a.user_id, a.plan_code, pl.tournament_quota, starts, ends, a.id, p_payment_id, a.amount_inr)
  returning id into sid;
  update public.host_applications set status = 'paid', paid_at = now() where id = a.id;

  insert into public.email_outbox (to_email, template, data)
  values (a.email, 'host_access_granted', jsonb_build_object(
    'name', a.full_name, 'plan', pl.name, 'amount', a.amount_inr, 'quota', pl.tournament_quota,
    'ends_at', ends, 'payment_id', p_payment_id));
  return jsonb_build_object('status', 'activated', 'subscription_id', sid);
end
$$;

-- ── telling an admin, once ───────────────────────────────────────────────
create function public.report_payment_issue(p_application uuid, p_payment_id text, p_problem text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  a public.host_applications;
begin
  insert into public.payment_issues (application_id, payment_id, problem)
  values ((select id from public.host_applications where id = p_application), coalesce(p_payment_id, ''), left(coalesce(p_problem, ''), 500))
  on conflict (application_id, payment_id) do nothing;
  if not found then return false; end if;   -- already reported

  select * into a from public.host_applications where id = p_application;
  insert into public.email_outbox (to_email, template, data)
  select ad.email, 'admin_payment_issue', jsonb_build_object(
    'problem', left(coalesce(p_problem, ''), 500), 'payment_id', p_payment_id, 'application_id', p_application,
    'buyer', a.email, 'name', a.full_name, 'phone', a.phone, 'plan', a.plan_code, 'amount', a.amount_inr)
  from public.admins ad;
  return true;
end
$$;

-- ── asking Razorpay every few minutes ────────────────────────────────────
-- Only kicks the function when there is a recent unpaid checkout with a
-- payment link that is due for a check (every 5 min in its first hour, then
-- hourly, for 3 days; payment links expire after 2 days). Checkouts with a
-- recorded problem wait for an admin instead.
create function public.reconcile_due_checkouts(p_limit int default 50)
returns setof public.host_applications
language sql stable security definer set search_path = ''
as $$
  select a.* from public.host_applications a
  where a.status = 'pending' and a.payment_link_id is not null
    and a.created_at > now() - interval '3 days'
    and (a.last_reconciled_at is null
         or a.last_reconciled_at < now() - case when a.created_at > now() - interval '1 hour'
                                                then interval '4 minutes' else interval '55 minutes' end)
    and not exists (select 1 from public.payment_issues i where i.application_id = a.id)
  order by a.created_at desc
  limit p_limit
$$;

create function public.tick_razorpay_reconcile()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.reconcile_due_checkouts(1)) then
    perform public.invoke_function('razorpay-reconcile');
  end if;
end
$$;
select cron.schedule('razorpay-reconcile', '*/5 * * * *', 'select public.tick_razorpay_reconcile()');

-- ── who may call what ───────────────────────────────────────────────────
revoke execute on function public.activate_host_subscription(uuid, text, bigint, timestamptz) from public, anon, authenticated;
revoke execute on function public.report_payment_issue(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.reconcile_due_checkouts(int) from public, anon, authenticated;
revoke execute on function public.tick_razorpay_reconcile() from public, anon, authenticated;
grant execute on function public.activate_host_subscription(uuid, text, bigint, timestamptz) to service_role;
grant execute on function public.report_payment_issue(uuid, text, text) to service_role;
grant execute on function public.reconcile_due_checkouts(int) to service_role;

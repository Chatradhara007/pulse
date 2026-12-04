-- Paid host access: plans, purchases (Razorpay or admin "mark paid") and the
-- per-plan tournament limits.
--
-- Additive only: three new tables, one new column on tournaments, one widened
-- function (is_host). Admins and admin-granted hosts (host_grants) behave
-- exactly as before; none of the rules below apply to them.
--
-- Rules (agreed with the owner, Dec 2026):
--   * A plan gives N tournaments (null = unlimited) for D days (null = no end
--     date: the Single plan lasts until its one tournament is ended).
--   * One tournament at a time: a plan host can't create a new tournament while
--     one of theirs is not yet submitted or cancelled.
--   * A tournament takes a slot when it is created and is "used" when the host
--     presses Submit results. Cancelling before any match finished gives the
--     slot back; cancelling after play started does not.
--   * A tournament outlives its plan: the host keeps managing it until it is
--     submitted or cancelled, even after the plan expires. They just can't
--     create another one.

-- ── the price list ──────────────────────────────────────────────────────
create table public.host_plans (
  code              text primary key,
  name              text not null,
  blurb             text not null default '',
  price_inr         int  not null check (price_inr > 0),
  tournament_quota  int  check (tournament_quota > 0),     -- null = unlimited
  duration_days     int  check (duration_days > 0),        -- null = no end date
  billing           text not null check (billing in ('event', 'monthly', 'yearly')),
  features          text[] not null default '{}',
  recommended       boolean not null default false,
  sort              int not null default 0,
  active            boolean not null default true
);

insert into public.host_plans (code, name, blurb, price_inr, tournament_quota, duration_days, billing, features, recommended, sort) values
  ('single', 'Single event', 'Host one tournament, start to finish.', 1000, 1, null, 'event',
   array['1 tournament', 'No end date: valid until you end it', 'Live scoring, draws and results', 'Every format: groups, knockouts, leagues'], false, 10),
  ('monthly', 'Monthly', 'For clubs that run an event every couple of weeks.', 1500, 2, 30, 'monthly',
   array['2 tournaments every 30 days', 'Live scoring, draws and results', 'Every format: groups, knockouts, leagues', 'Email your entrants'], true, 20),
  ('pro_monthly', 'Pro', 'Run events all month and earn more from sponsors and food stalls.', 2499, null, 30, 'monthly',
   array['Unlimited tournaments for 30 days', 'Multi-court scheduling', 'Custom branding (coming soon)'], false, 30),
  ('yearly', 'Yearly', 'A full season of events.', 7500, 12, 365, 'yearly',
   array['12 tournaments in 365 days', 'Live scoring, draws and results', 'Every format: groups, knockouts, leagues', 'Email your entrants'], true, 40),
  ('pro_yearly', 'Pro yearly', 'A whole year of events, plus sponsor and food-stall tools.', 9999, null, 365, 'yearly',
   array['Unlimited tournaments for 365 days', 'Multi-court scheduling', 'Custom branding (coming soon)'], false, 50);

-- ── what the buyer filled in (host details step) ────────────────────────
create table public.host_applications (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id),
  email             extensions.citext not null,
  plan_code         text not null references public.host_plans (code),
  amount_inr        int  not null,                      -- price when they started, so a price change mid-checkout can't bite
  full_name         text not null,
  phone             text not null,
  club              text not null,
  city              text not null,
  usual_venue       text not null default '',
  gstin             text not null default '',
  billing_name      text not null default '',
  status            text not null default 'pending' check (status in ('pending', 'paid')),
  payment_link_id   text unique,
  payment_link_url  text,
  created_at        timestamptz not null default now(),
  paid_at           timestamptz
);
create index host_applications_user on public.host_applications (user_id, created_at desc);
create index host_applications_pending on public.host_applications (created_at desc) where status = 'pending';

-- ── one row per paid purchase ───────────────────────────────────────────
-- Keyed by Gmail like host_grants, so it applies to whoever signs in with it.
create table public.host_subscriptions (
  id                 uuid primary key default gen_random_uuid(),
  email              extensions.citext not null,
  user_id            uuid references auth.users (id),
  plan_code          text not null references public.host_plans (code),
  tournament_quota   int,                                -- copied from the plan at purchase; null = unlimited
  starts_at          timestamptz not null default now(),
  ends_at            timestamptz,                        -- null = no end date (Single)
  application_id     uuid unique references public.host_applications (id),
  payment_id         text unique,                        -- Razorpay payment id, or manual-<application>; a payment is recorded once
  amount_inr         int not null,
  revoked_at         timestamptz,
  revoked_by         uuid references auth.users (id),
  ended_notified_at  timestamptz,
  created_at         timestamptz not null default now()
);
create index host_subscriptions_email on public.host_subscriptions (email);

alter table public.tournaments add column subscription_id uuid references public.host_subscriptions (id);
create index tournaments_subscription on public.tournaments (subscription_id) where subscription_id is not null;

-- ── read access (writes only through the functions below) ───────────────
alter table public.host_plans enable row level security;
alter table public.host_applications enable row level security;
alter table public.host_subscriptions enable row level security;
create policy "plans are public" on public.host_plans for select using (active or public.is_admin());
create policy "own applications" on public.host_applications for select
  using (user_id = auth.uid() or public.is_admin());
create policy "own subscriptions" on public.host_subscriptions for select
  using (email = public.current_email() or public.is_admin());

-- ── slot counting ───────────────────────────────────────────────────────
-- A tournament holds its plan's slot unless it was cancelled before any match finished.
create function public.host_slots_held(p_sub uuid)
returns int
language sql stable security definer set search_path = ''
as $$
  select count(*)::int from public.tournaments t
  where t.subscription_id = p_sub
    and not (t.status = 'cancelled' and not exists (
      select 1 from public.matches m
      where m.tournament_id = t.id and m.status = 'final' and m.result <> 'cancelled'))
$$;

-- The plan the next new tournament would use: not revoked, not expired, a slot
-- free. The one that runs out first is used first (Single, with no end date, last).
create function public.usable_host_subscription(p_email extensions.citext)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select s.id from public.host_subscriptions s
  where s.email = p_email and s.revoked_at is null and s.starts_at <= now()
    and (s.ends_at is null or s.ends_at > now())
    and (s.tournament_quota is null or public.host_slots_held(s.id) < s.tournament_quota)
  order by s.ends_at nulls last, s.created_at
  limit 1
$$;

-- ── who is a host ───────────────────────────────────────────────────────
-- Same as before (admin, or an admin grant), plus: a usable paid plan, or a
-- tournament they created under a plan that isn't ended yet (so a running
-- event never loses its host when the plan expires).
create or replace function public.is_host()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin()
    or exists (select 1 from public.host_grants h
               where h.email = public.current_email() and h.revoked_at is null)
    or public.usable_host_subscription(public.current_email()) is not null
    or exists (select 1 from public.tournaments t
               join public.host_subscriptions s on s.id = t.subscription_id
               where t.host_user = auth.uid() and s.revoked_at is null
                 and t.status not in ('submitted', 'cancelled'))
$$;

-- ── the limit, enforced on every new tournament ─────────────────────────
-- One trigger covers create_tournament, create_pickleball_tournament and
-- create_badminton_tournament without changing them.
create function public.claim_host_slot()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  em extensions.citext := public.current_email();
  sub uuid;
  open_name text;
begin
  -- Only a signed-in host creating their own tournament (the create RPCs).
  -- Seeds, tests and admin tooling inserting rows directly are untouched.
  if auth.uid() is null or new.host_user is distinct from auth.uid() then
    return new;
  end if;
  if public.is_admin() or exists (select 1 from public.host_grants h where h.email = em and h.revoked_at is null) then
    return new;
  end if;
  -- lock this person's plans first, so two tabs can't both take the last slot
  perform 1 from public.host_subscriptions s where s.email = em and s.revoked_at is null for update;

  select t.name into open_name from public.tournaments t
   where t.host_user = auth.uid() and t.status not in ('submitted', 'cancelled')
   order by t.created_at desc limit 1;
  if open_name is not null then
    raise exception '"%" isn''t ended yet. Submit its results (or cancel it) before you create another tournament.', open_name
      using errcode = 'P0001';
  end if;

  sub := public.usable_host_subscription(em);
  if sub is null then
    raise exception 'Your host plan has no tournaments left or has ended. Choose a plan at /host/register to host again.'
      using errcode = '42501';
  end if;
  new.subscription_id := sub;
  return new;
end
$$;
create trigger tournaments_claim_host_slot before insert on public.tournaments
  for each row execute function public.claim_host_slot();

-- ── what the host dashboard and the confirm popup show ──────────────────
create function public.my_host_plan()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with me as (select public.current_email() as e),
  subs as (
    select s.id, s.plan_code, p.name as plan_name, s.tournament_quota as quota, s.starts_at, s.ends_at,
           public.host_slots_held(s.id) as held,
           (select count(*) from public.tournaments t where t.subscription_id = s.id and t.status = 'submitted')::int as used
    from public.host_subscriptions s
    join public.host_plans p on p.code = s.plan_code
    cross join me
    where s.email = me.e and s.revoked_at is null
  ),
  shaped as (
    select subs.*,
           case when quota is null then null else greatest(quota - held, 0) end as slots_left,
           case when ends_at is null then null
                else greatest(0, ceil(extract(epoch from ends_at - now()) / 86400))::int end as days_left,
           (ends_at is null or ends_at > now()) and (quota is null or held < quota) as can_create
    from subs
  )
  select jsonb_build_object(
    'exempt', public.is_admin() or exists (select 1 from public.host_grants h cross join me
                                           where h.email = me.e and h.revoked_at is null),
    'next', (select to_jsonb(x) from shaped x where x.id = public.usable_host_subscription((select e from me))),
    'plans', coalesce((select jsonb_agg(to_jsonb(x) order by x.starts_at desc) from shaped x), '[]'::jsonb),
    'open_tournament', (select jsonb_build_object('id', t.id, 'name', t.name, 'status', t.status)
                        from public.tournaments t
                        where auth.uid() is not null and t.host_user = auth.uid()
                          and t.status not in ('submitted', 'cancelled')
                        order by t.created_at desc limit 1))
$$;

-- ── checkout ────────────────────────────────────────────────────────────
-- Host details step: records who is buying which plan. Returns the application id.
create function public.start_host_application(
  p_plan text, p_full_name text, p_phone text, p_club text, p_city text,
  p_usual_venue text default '', p_gstin text default '', p_billing_name text default '')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  em extensions.citext := public.current_email();
  pl public.host_plans;
  ph text := regexp_replace(coalesce(p_phone, ''), '[\s\-()]', '', 'g');
  gst text := upper(btrim(coalesce(p_gstin, '')));
  new_id uuid;
begin
  if auth.uid() is null or em is null then
    raise exception 'Please sign in with Google first.' using errcode = '42501';
  end if;
  select * into pl from public.host_plans where code = p_plan and active;
  if pl.code is null then raise exception 'That plan isn''t available.' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_full_name, ''))) not between 2 and 100 then
    raise exception 'Please enter your full name.' using errcode = '22023';
  end if;
  if ph !~ '^\+?[0-9]{10,15}$' then
    raise exception 'Please enter a phone number with 10 to 15 digits.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_club, ''))) not between 2 and 120 then
    raise exception 'Please enter your club or organisation.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_city, ''))) not between 2 and 60 then
    raise exception 'Please enter your city.' using errcode = '22023';
  end if;
  if gst <> '' and gst !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    raise exception 'That GSTIN doesn''t look right. It has 15 characters, like 36ABCDE1234F1Z5.' using errcode = '22023';
  end if;
  if (select count(*) from public.host_applications
       where user_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Too many checkouts today. Please try again tomorrow or contact PULSE.' using errcode = 'P0001';
  end if;
  insert into public.host_applications
    (user_id, email, plan_code, amount_inr, full_name, phone, club, city, usual_venue, gstin, billing_name)
  values
    (auth.uid(), em, pl.code, pl.price_inr, btrim(p_full_name), ph, btrim(p_club), btrim(p_city),
     left(btrim(coalesce(p_usual_venue, '')), 120), gst, left(btrim(coalesce(p_billing_name, '')), 120))
  returning id into new_id;
  return new_id;
end
$$;

-- The checkout route stores the Razorpay link it made (informational; the
-- webhook trusts only Razorpay's signed payload).
create function public.attach_payment_link(p_application uuid, p_link_id text, p_url text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.host_applications
     set payment_link_id = p_link_id, payment_link_url = p_url
   where id = p_application and user_id = auth.uid() and status = 'pending' and payment_link_id is null;
  if not found then raise exception 'Checkout not found.' using errcode = 'P0001'; end if;
end
$$;

-- Payment confirmed: give the plan. Called by the razorpay-webhook function
-- (service role) and by admin_mark_host_paid. Safe to call twice for the same
-- payment: the second call changes nothing.
create function public.activate_host_subscription(p_application uuid, p_payment_id text, p_amount_paise bigint)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  a public.host_applications;
  pl public.host_plans;
  sid uuid;
  ends timestamptz;
begin
  select id into sid from public.host_subscriptions where payment_id = p_payment_id;
  if sid is not null then return jsonb_build_object('status', 'duplicate', 'subscription_id', sid); end if;

  select * into a from public.host_applications where id = p_application for update;
  if a.id is null then raise exception 'Unknown checkout %.', p_application using errcode = 'P0001'; end if;
  if a.status = 'paid' then
    -- a second payment for an already-paid checkout: nothing to grant, an admin refunds it
    return jsonb_build_object('status', 'already_paid', 'application_id', a.id);
  end if;
  if p_amount_paise <> a.amount_inr::bigint * 100 then
    raise exception 'Paid % paise, expected % for checkout %.', p_amount_paise, a.amount_inr * 100, a.id using errcode = 'P0001';
  end if;

  select * into pl from public.host_plans where code = a.plan_code;
  ends := case when pl.duration_days is null then null else now() + make_interval(days => pl.duration_days) end;
  insert into public.host_subscriptions
    (email, user_id, plan_code, tournament_quota, starts_at, ends_at, application_id, payment_id, amount_inr)
  values (a.email, a.user_id, a.plan_code, pl.tournament_quota, now(), ends, a.id, p_payment_id, a.amount_inr)
  returning id into sid;
  update public.host_applications set status = 'paid', paid_at = now() where id = a.id;

  insert into public.email_outbox (to_email, template, data)
  values (a.email, 'host_access_granted', jsonb_build_object(
    'name', a.full_name, 'plan', pl.name, 'amount', a.amount_inr, 'quota', pl.tournament_quota,
    'ends_at', ends, 'payment_id', p_payment_id));
  return jsonb_build_object('status', 'activated', 'subscription_id', sid);
end
$$;

-- ── admin ───────────────────────────────────────────────────────────────
-- Paid outside Razorpay (UPI, bank transfer) or the webhook missed: grant by hand.
create function public.admin_mark_host_paid(p_application uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  amt int;
  r jsonb;
begin
  perform public.require_admin_reason(p_reason);
  select amount_inr into amt from public.host_applications where id = p_application;
  if amt is null then raise exception 'Checkout not found.' using errcode = 'P0001'; end if;
  r := public.activate_host_subscription(p_application, 'manual-' || p_application::text, amt::bigint * 100);
  perform public.write_audit('mark_host_paid', jsonb_build_object('application', p_application), p_reason);
  return r;
end
$$;

-- Refund or abuse: the plan stops at once, including tournaments still running under it.
create function public.revoke_host_subscription(p_subscription uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_admin_reason(p_reason);
  update public.host_subscriptions set revoked_at = now(), revoked_by = auth.uid()
   where id = p_subscription and revoked_at is null;
  if not found then raise exception 'That plan is already revoked or doesn''t exist.' using errcode = 'P0001'; end if;
  perform public.write_audit('revoke_host_subscription', jsonb_build_object('subscription', p_subscription), p_reason);
end
$$;

-- ── hourly: tell hosts when a plan has fully ended ──────────────────────
-- "Ended" = expired or every slot taken, and no tournament under it still running.
create function public.host_plan_sweep()
returns void
language sql security definer set search_path = ''
as $$
  with ended as (
    update public.host_subscriptions s set ended_notified_at = now()
    where s.revoked_at is null and s.ended_notified_at is null
      and ((s.ends_at is not null and s.ends_at <= now())
           or (s.tournament_quota is not null and public.host_slots_held(s.id) >= s.tournament_quota))
      and not exists (select 1 from public.tournaments t
                      where t.subscription_id = s.id and t.status not in ('submitted', 'cancelled'))
    returning s.email, s.plan_code)
  insert into public.email_outbox (to_email, template, data)
  select e.email, 'host_access_ended', jsonb_build_object('plan', p.name)
  from ended e join public.host_plans p on p.code = e.plan_code;
$$;
select cron.schedule('host-plan-sweep', '7 * * * *', 'select public.host_plan_sweep()');

-- ── who may call what ───────────────────────────────────────────────────
revoke execute on function public.host_slots_held(uuid) from public, anon, authenticated;
revoke execute on function public.usable_host_subscription(extensions.citext) from public, anon, authenticated;
revoke execute on function public.claim_host_slot() from public, anon, authenticated;
revoke execute on function public.activate_host_subscription(uuid, text, bigint) from public, anon, authenticated;
revoke execute on function public.host_plan_sweep() from public, anon, authenticated;
revoke execute on function public.my_host_plan() from public, anon;
revoke execute on function public.start_host_application(text, text, text, text, text, text, text, text) from public, anon;
revoke execute on function public.attach_payment_link(uuid, text, text) from public, anon;
revoke execute on function public.admin_mark_host_paid(uuid, text) from public, anon;
revoke execute on function public.revoke_host_subscription(uuid, text) from public, anon;
grant execute on function public.my_host_plan() to authenticated;
grant execute on function public.start_host_application(text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.attach_payment_link(uuid, text, text) to authenticated;
grant execute on function public.admin_mark_host_paid(uuid, text) to authenticated;
grant execute on function public.revoke_host_subscription(uuid, text) to authenticated;
grant execute on function public.activate_host_subscription(uuid, text, bigint) to service_role;

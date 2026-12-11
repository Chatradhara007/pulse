-- Razorpay events after payment: an audit log of every webhook, and plans that
-- end when the money goes back (full refund, lost chargeback). Additive.

-- Every signed webhook Razorpay sends, once per event id (Razorpay delivers at
-- least once). Answers "did Razorpay send it, and what did PULSE do?".
create table public.razorpay_events (
  event_id     text primary key,
  event        text not null,
  payment_id   text,
  payload      jsonb not null,
  result       jsonb,
  received_at  timestamptz not null default now()
);
create index razorpay_events_payment on public.razorpay_events (payment_id);
alter table public.razorpay_events enable row level security;   -- contains buyer contact details
create policy "admins read razorpay events" on public.razorpay_events for select using (public.is_admin());

-- Ends the plan bought with this payment. Returns the plan id, or null when no
-- plan came from it (e.g. a refunded second payment).
create function public.revoke_subscription_for_payment(p_payment_id text)
returns uuid
language sql security definer set search_path = ''
as $$
  update public.host_subscriptions set revoked_at = now()
   where payment_id = p_payment_id and revoked_at is null
  returning id
$$;

revoke execute on function public.revoke_subscription_for_payment(text) from public, anon, authenticated;
grant execute on function public.revoke_subscription_for_payment(text) to service_role;

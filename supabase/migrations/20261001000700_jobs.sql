-- Background jobs: the rating refit driver, email sending, request expiry.
--
-- Edge Functions are invoked from the database with pg_net, using two Vault
-- secrets that differ per environment:
--   project_url  e.g. https://<ref>.supabase.co   (local: http://supabase_kong_pulse:8000)
--   job_secret   shared secret the functions check in the x-job-secret header
-- Locally they are created by seed.sql; in production by docs/GO_LIVE.md.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

alter table public.rating_runs
  add column lease_until timestamptz,
  add column match_signature text,
  add column failures int not null default 0;   -- consecutive failed steps

-- Job state between steps (binary). Private: no policies, so only the
-- service role (the rating-job function) can read or write it.
insert into storage.buckets (id, name, public) values ('rating-jobs', 'rating-jobs', false)
on conflict (id) do nothing;

-- ── rating job lease ────────────────────────────────────────────────────
-- Called by the rating-job function at the start of each step. Returns the
-- run to work on, or nothing if there is no work or another step holds the
-- lease. Also promotes the next queued run and fails stuck ones.
create function public.claim_rating_step()
returns setof public.rating_runs
language plpgsql security definer set search_path = ''
as $$
begin
  update public.rating_runs
     set status = 'failed', error = 'no progress for 15 minutes', lease_until = null, finished_at = now()
   where status = 'running' and coalesce(heartbeat_at, started_at) < now() - interval '15 minutes';

  if not exists (select 1 from public.rating_runs where status = 'running') then
    update public.rating_runs
       set status = 'running', phase = 'optimise', started_at = now(), heartbeat_at = now()
     where status = 'queued';
  end if;

  return query
  update public.rating_runs
     set lease_until = now() + interval '45 seconds', heartbeat_at = now()
   where status = 'running' and (lease_until is null or lease_until < now())
  returning *;
end
$$;

-- A failed step is retried from the last saved state (the next tick picks it
-- up). Only 5 failures IN A ROW fail the run; any success resets the count.
-- p_fatal fails it at once (e.g. nothing to rate).
create function public.release_rating_step(
  p_run bigint, p_phase text, p_error text default null, p_fatal boolean default false)
returns void
language sql security definer set search_path = ''
as $$
  update public.rating_runs
     set lease_until = null, heartbeat_at = now(), steps = steps + 1,
         phase = case when p_error is null then p_phase else phase end,
         failures = case when p_error is null then 0 else failures + 1 end,
         error = p_error,
         status = case when p_error is not null and (p_fatal or failures + 1 >= 5)
                       then 'failed'::public.run_status else status end,
         finished_at = case when p_error is not null and (p_fatal or failures + 1 >= 5)
                            then now() else finished_at end
   where id = p_run;
$$;

revoke execute on function public.claim_rating_step() from public, anon, authenticated;
revoke execute on function public.release_rating_step(bigint, text, text, boolean) from public, anon, authenticated;

-- ── invoking Edge Functions from SQL ───────────────────────────────────
create function public.invoke_function(p_name text, p_body jsonb default '{}')
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  base text;
  secret text;
begin
  select decrypted_secret into base from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'job_secret';
  if base is null or secret is null then
    raise warning 'invoke_function(%): vault secrets project_url / job_secret are not set', p_name;
    return;
  end if;
  perform net.http_post(
    url := base || '/functions/v1/' || p_name,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-job-secret', secret),
    body := p_body,
    timeout_milliseconds := 5000);
end
$$;
revoke execute on function public.invoke_function(text, jsonb) from public, anon, authenticated;

-- Kick the rating job if there is work and nobody holds the lease.
create function public.tick_rating_job()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.rating_runs
             where status = 'queued'
                or (status = 'running' and (lease_until is null or lease_until < now()))) then
    perform public.invoke_function('rating-job');
  end if;
end
$$;
revoke execute on function public.tick_rating_job() from public, anon, authenticated;

create function public.tick_email()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.email_outbox where status = 'pending' and attempts < 5) then
    perform public.invoke_function('send-email');
  end if;
end
$$;
revoke execute on function public.tick_email() from public, anon, authenticated;

-- Start work as soon as it is queued rather than waiting for the next tick.
create function public.on_rating_run_queued()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.tick_rating_job();
  return null;
end
$$;
create trigger rating_runs_kick after insert on public.rating_runs
  for each statement execute function public.on_rating_run_queued();

create function public.on_email_queued()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.invoke_function('send-email');
  return null;
end
$$;
create trigger email_outbox_kick after insert on public.email_outbox
  for each statement execute function public.on_email_queued();

revoke execute on function public.on_rating_run_queued() from public, anon, authenticated;
revoke execute on function public.on_email_queued() from public, anon, authenticated;

-- ── schedules ───────────────────────────────────────────────────────────
select cron.schedule('rating-job-tick', '10 seconds', 'select public.tick_rating_job()');
select cron.schedule('email-tick', '30 seconds', 'select public.tick_email()');
select cron.schedule('expire-partner-requests', '*/15 * * * *', 'select public.expire_partner_requests()');

-- ── email outbox claiming (send-email function) ─────────────────────────
create function public.claim_emails(p_limit int default 20)
returns setof public.email_outbox
language sql security definer set search_path = ''
as $$
  update public.email_outbox o
     set attempts = o.attempts + 1
   where o.id in (select id from public.email_outbox
                  where status = 'pending' and attempts < 5
                  order by created_at limit p_limit
                  for update skip locked)
  returning o.*;
$$;

create function public.finish_email(p_id bigint, p_ok boolean, p_error text default null)
returns void
language sql security definer set search_path = ''
as $$
  update public.email_outbox
     set status = case when p_ok then 'sent' when attempts >= 5 then 'failed' else 'pending' end,
         sent_at = case when p_ok then now() end,
         last_error = p_error
   where id = p_id;
$$;
revoke execute on function public.claim_emails(int) from public, anon, authenticated;
revoke execute on function public.finish_email(bigint, boolean, text) from public, anon, authenticated;

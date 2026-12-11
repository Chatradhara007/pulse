-- Admin read models: rating health and the duplicate-player queue.

-- Mirrors the numbers of coldstart.assess_rollout that an operator acts on.
create function public.admin_health()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  run public.rating_runs;
  latest public.rating_runs;
  out jsonb;
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  select * into run from public.rating_runs where status = 'done' and published order by id desc limit 1;
  select * into latest from public.rating_runs order by id desc limit 1;

  select jsonb_build_object(
    'run', case when run.id is null then null else jsonb_build_object(
      'id', run.id, 'finished_at', run.finished_at, 'n_players', run.n_players, 'n_matches', run.n_matches,
      'components', run.components, 'steps', run.steps, 'engine_version', run.engine_version,
      'gamma', run.gamma, 'tau', run.tau) end,
    'latest', case when latest.id is null then null else jsonb_build_object(
      'id', latest.id, 'status', latest.status, 'phase', latest.phase, 'steps', latest.steps,
      'error', latest.error, 'queued_at', latest.queued_at, 'reason', latest.reason) end,
    'seedable', (select count(*) from public.current_ratings where seedable),
    'mean_sd', (select round(avg(sd), 2) from public.current_ratings),
    'single_partner', (select count(*) from public.current_ratings where n_partners <= 1),
    'players', (select count(*) from public.players where merged_into is null and removed_at is null),
    'with_account', (select count(*) from public.players where user_id is not null and merged_into is null),
    'awaiting_review', (select count(*) from public.tournaments where status = 'submitted' and not recognised),
    'open_flags', (select count(*) from public.sandbag_flags f
                   where f.run_id = run.id and f.reviewed_at is null),
    'emails_failed', (select count(*) from public.email_outbox where status = 'failed')
  ) into out;
  return out;
end
$$;

-- Players who may be the same person. Two people who appeared in the SAME
-- match are provably different, so those pairs are never suggested.
create function public.admin_duplicate_candidates(p_limit int default 50)
returns table (a text, a_name text, b text, b_name text, confidence numeric, why text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query
  with active as (
    select p.id, p.full_name, c.phone, c.email
    from public.players p left join public.player_contacts c on c.player_id = p.id
    where p.merged_into is null and p.removed_at is null
  ),
  pairs as (
    select x.id as a, x.full_name as a_name, y.id as b, y.full_name as b_name,
           extensions.similarity(x.full_name, y.full_name) as sim,
           -- coalesce: a missing phone/email is "not the same", never NULL
           -- (NULL here would make least() below ignore the term → 100%)
           coalesce(x.phone = y.phone, false) as same_phone,
           coalesce(x.email = y.email, false) as same_email
    from active x join active y on x.id < y.id
    where extensions.similarity(x.full_name, y.full_name) >= 0.5
       or coalesce(x.phone = y.phone, false)
       or coalesce(x.email = y.email, false)
  )
  select p.a, p.a_name, p.b, p.b_name,
         round(least(1.0, p.sim * 0.7 + 0.3 * (p.same_phone or p.same_email)::int
                          + 0.15 * (p.same_phone::int + p.same_email::int))::numeric, 2),
         concat_ws(', ',
           case when p.sim >= 0.5 then round(p.sim * 100) || '% similar names' end,
           case when p.same_phone then 'same phone' end,
           case when p.same_email then 'same email' end) || ', never in the same match'
  from pairs p
  where not exists (
    select 1 from public.matches m
    where p.a in (m.a1, m.a2, m.b1, m.b2) and p.b in (m.a1, m.a2, m.b1, m.b2))
  order by 5 desc
  limit p_limit;
end
$$;

revoke execute on function public.admin_health() from public, anon;
revoke execute on function public.admin_duplicate_candidates(int) from public, anon;

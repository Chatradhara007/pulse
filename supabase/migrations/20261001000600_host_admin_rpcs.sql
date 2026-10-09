-- Host and admin RPCs.
--
-- Host = runs their own tournaments and enters results. Cannot make results
-- count toward ratings (recognition is an admin decision), cannot edit after
-- submitting. Admin = corrections to the RECORD, each with a reason in the
-- audit log. Nobody, admin included, can set a rating.

-- ── internal ────────────────────────────────────────────────────────────
create function public.queue_rating_run(p_reason text)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.rating_runs (status, reason, requested_by)
  values ('queued', p_reason, auth.uid())
  on conflict (status) where status in ('queued', 'running') do nothing;
$$;
revoke execute on function public.queue_rating_run(text) from public, anon, authenticated;

create function public.require_host_of(p_tournament uuid, p_allow_submitted boolean default false)
returns public.tournaments
language plpgsql stable security definer set search_path = ''
as $$
declare
  t public.tournaments;
begin
  select * into t from public.tournaments where id = p_tournament;
  if t.id is null then raise exception 'Tournament not found.' using errcode = 'P0001'; end if;
  if not public.hosts_tournament(p_tournament) then
    raise exception 'Only this tournament''s host can do that.' using errcode = '42501';
  end if;
  if t.status = 'submitted' and not p_allow_submitted and not public.is_admin() then
    raise exception 'Results are submitted and locked. Ask an admin for corrections.' using errcode = '42501';
  end if;
  return t;
end
$$;
revoke execute on function public.require_host_of(uuid, boolean) from public, anon, authenticated;

-- ── host: tournaments ───────────────────────────────────────────────────
create function public.create_tournament(
  p_name text, p_venue text, p_description text, p_starts_on date, p_ends_on date,
  p_registration_closes_at timestamptz, p_categories jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  t_id uuid;
  cat jsonb;
begin
  if not public.is_host() then
    raise exception 'Only hosts can create tournaments. Ask the admin for host access.' using errcode = '42501';
  end if;
  if p_ends_on < p_starts_on then
    raise exception 'The end date is before the start date.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_categories) <> 'array' or jsonb_array_length(p_categories) = 0 then
    raise exception 'Add at least one category.' using errcode = '22023';
  end if;

  insert into public.tournaments (name, venue, description, starts_on, ends_on,
                                  registration_closes_at, host_user)
  values (btrim(p_name), coalesce(p_venue, ''), coalesce(p_description, ''), p_starts_on,
          p_ends_on, p_registration_closes_at, auth.uid())
  returning id into t_id;

  for cat in select * from jsonb_array_elements(p_categories) loop
    insert into public.tournament_categories (tournament_id, division, level, max_teams, entry_fee, format)
    values (t_id, (cat->>'division')::public.division, (cat->>'level')::public.level,
            coalesce((cat->>'max_teams')::int, 16), coalesce((cat->>'entry_fee')::int, 0),
            coalesce(cat->>'format', 'groups_knockout'));
  end loop;
  return t_id;
end
$$;

create function public.update_tournament(
  p_tournament uuid, p_name text, p_venue text, p_description text, p_starts_on date,
  p_ends_on date, p_registration_closes_at timestamptz)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_host_of(p_tournament);
  if p_ends_on < p_starts_on then
    raise exception 'The end date is before the start date.' using errcode = '22023';
  end if;
  update public.tournaments
     set name = btrim(p_name), venue = coalesce(p_venue, ''), description = coalesce(p_description, ''),
         starts_on = p_starts_on, ends_on = p_ends_on, registration_closes_at = p_registration_closes_at
   where id = p_tournament;
end
$$;

create function public.upsert_category(
  p_tournament uuid, p_division public.division, p_level public.level,
  p_max_teams int, p_entry_fee int default 0, p_format text default 'groups_knockout')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  c_id uuid;
  taken int;
begin
  perform public.require_host_of(p_tournament);
  select id into c_id from public.tournament_categories
   where tournament_id = p_tournament and division = p_division and level = p_level;
  if c_id is not null then
    select count(*) into taken from public.entries where category_id = c_id and status = 'confirmed';
    if p_max_teams < taken then
      raise exception '% teams are already confirmed — max teams can''t go below that.', taken
        using errcode = 'P0001';
    end if;
    update public.tournament_categories
       set max_teams = p_max_teams, entry_fee = coalesce(p_entry_fee, 0), format = p_format
     where id = c_id;
  else
    insert into public.tournament_categories (tournament_id, division, level, max_teams, entry_fee, format)
    values (p_tournament, p_division, p_level, p_max_teams, coalesce(p_entry_fee, 0), p_format)
    returning id into c_id;
  end if;
  return c_id;
end
$$;

create function public.delete_category(p_category uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t_id uuid;
begin
  select tournament_id into t_id from public.tournament_categories where id = p_category;
  perform public.require_host_of(t_id);
  if exists (select 1 from public.entries where category_id = p_category
             and status in ('confirmed', 'pending_partner', 'solo_pool'))
     or exists (select 1 from public.matches where category_id = p_category) then
    raise exception 'This category already has entries or matches.' using errcode = 'P0001';
  end if;
  delete from public.tournament_categories where id = p_category;
end
$$;

-- draft → open → closed → live → completed  (closed ↔ open allowed; submit is separate)
create function public.set_tournament_status(p_tournament uuid, p_status public.tournament_status)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tournaments := public.require_host_of(p_tournament);
  ok boolean;
begin
  ok := (t.status, p_status) in (
    ('draft', 'open'), ('open', 'draft'), ('open', 'closed'), ('closed', 'open'),
    ('closed', 'live'), ('open', 'live'), ('live', 'completed'), ('completed', 'live'));
  if p_status = 'submitted' then
    raise exception 'Use Submit results to submit.' using errcode = 'P0001';
  end if;
  if not ok then
    raise exception 'Can''t move a tournament from % to %.', t.status, p_status using errcode = 'P0001';
  end if;
  update public.tournaments set status = p_status where id = p_tournament;
end
$$;

-- Pair the random-teammate pool by closest rating (unrated last).
create function public.pair_solo_pool(p_category uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  free_slots int;
  pairs int := 0;
  a record;
  b record;
  e_id uuid;
  label text;
  t_name text;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  perform public.require_host_of(c.tournament_id);
  select name into t_name from public.tournaments where id = c.tournament_id;
  label := public.division_label(c.division) || ' ' || public.level_label(c.level);
  free_slots := c.max_teams - (select count(*) from public.entries
                               where category_id = p_category and status = 'confirmed');

  create temp table solo on commit drop as
    select e.id as entry_id, ep.player_id, p.gender, ep.level_at_entry,
           coalesce(cr.rating, -1) as rating,
           row_number() over (partition by (case when c.division = 'XD' then p.gender::text else 'all' end)
                              order by coalesce(cr.rating, -1) desc, e.created_at) as rn,
           (case when c.division = 'XD' then p.gender::text else 'all' end) as grp
    from public.entries e
    join public.entry_players ep on ep.entry_id = e.id and ep.active
    join public.players p on p.id = ep.player_id
    left join public.current_ratings cr on cr.player_id = ep.player_id
    where e.category_id = p_category and e.status = 'solo_pool';

  for a in
    select * from (
      -- XD: k-th strongest man with k-th strongest woman
      select m.entry_id as e1, m.player_id as p1, m.level_at_entry as l1,
             w.entry_id as e2, w.player_id as p2, w.level_at_entry as l2, m.rn as ord
      from solo m join solo w on w.grp = 'F' and m.grp = 'M' and w.rn = m.rn
      where c.division = 'XD'
      union all
      -- MD/WD: 1+2, 3+4, … (similar strength together)
      select x.entry_id, x.player_id, x.level_at_entry, y.entry_id, y.player_id, y.level_at_entry, x.rn
      from solo x join solo y on y.grp = 'all' and x.grp = 'all' and y.rn = x.rn + 1
      where c.division <> 'XD' and x.rn % 2 = 1
    ) q order by ord
  loop
    exit when pairs >= free_slots;
    perform public.close_entry(a.e1, 'withdrawn');
    perform public.close_entry(a.e2, 'withdrawn');
    insert into public.entries (tournament_id, category_id, status, created_by, confirmed_at)
    values (c.tournament_id, p_category, 'confirmed', a.p1, now()) returning id into e_id;
    insert into public.entry_players (entry_id, tournament_id, division, player_id, level_at_entry)
    values (e_id, c.tournament_id, c.division, a.p1, a.l1),
           (e_id, c.tournament_id, c.division, a.p2, a.l2);
    perform public.enqueue_email(a.p1, 'paired', jsonb_build_object(
      'partner', (select full_name from public.players where id = a.p2), 'tournament', t_name, 'category', label));
    perform public.enqueue_email(a.p2, 'paired', jsonb_build_object(
      'partner', (select full_name from public.players where id = a.p1), 'tournament', t_name, 'category', label));
    pairs := pairs + 1;
  end loop;
  return pairs;
end
$$;

create function public.host_withdraw_entry(p_entry uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  e public.entries;
begin
  select * into e from public.entries where id = p_entry for update;
  perform public.require_host_of(e.tournament_id);
  perform public.close_entry(p_entry, 'withdrawn');
  perform public.write_audit('withdraw_entry', jsonb_build_object('entry', p_entry), coalesce(p_reason, ''));
end
$$;

-- ── host: matches and live scoring ──────────────────────────────────────
create function public.create_match(
  p_category uuid, p_entry_a uuid, p_entry_b uuid, p_stage public.match_stage default 'group',
  p_round_label text default '', p_court text default '', p_scheduled_at timestamptz default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  t public.tournaments;
  pa text[];
  pb text[];
  m_id uuid;
begin
  select * into c from public.tournament_categories where id = p_category;
  t := public.require_host_of(c.tournament_id);
  select array_agg(ep.player_id order by ep.player_id) into pa
    from public.entry_players ep join public.entries e on e.id = ep.entry_id
   where ep.entry_id = p_entry_a and ep.active and e.status = 'confirmed' and e.category_id = p_category;
  select array_agg(ep.player_id order by ep.player_id) into pb
    from public.entry_players ep join public.entries e on e.id = ep.entry_id
   where ep.entry_id = p_entry_b and ep.active and e.status = 'confirmed' and e.category_id = p_category;
  if coalesce(array_length(pa, 1), 0) <> 2 or coalesce(array_length(pb, 1), 0) <> 2 then
    raise exception 'Both teams must be confirmed teams in this category.' using errcode = 'P0001';
  end if;
  if p_entry_a = p_entry_b then
    raise exception 'A team can''t play itself.' using errcode = 'P0001';
  end if;
  insert into public.matches (tournament_id, category_id, stage, round_label, court, scheduled_at,
                              played_on, entry_a, entry_b, a1, a2, b1, b2)
  values (c.tournament_id, p_category, p_stage, coalesce(p_round_label, ''), coalesce(p_court, ''),
          p_scheduled_at, coalesce(p_scheduled_at::date, t.starts_on),
          p_entry_a, p_entry_b, pa[1], pa[2], pb[1], pb[2])
  returning id into m_id;
  return m_id;
end
$$;

-- The live-scoring call. p_sets = [[games_a, games_b], ...] for every set so far.
-- p_live = what the scoreboard shows right now, e.g. {"points": "30-15", "serving": "a"}.
create function public.update_live_score(
  p_match uuid, p_sets jsonb, p_status public.match_status default null, p_live jsonb default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m public.matches;
  i int := 0;
  s jsonb;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(m.tournament_id);
  if m.status = 'voided' then raise exception 'This match was voided.' using errcode = 'P0001'; end if;
  if p_status = 'voided' then raise exception 'Only an admin can void a match.' using errcode = '42501'; end if;
  if jsonb_typeof(p_sets) <> 'array' or jsonb_array_length(p_sets) > 5 then
    raise exception 'Sets must be a list of up to 5 [a, b] scores.' using errcode = '22023';
  end if;

  delete from public.match_sets where match_id = p_match;
  for s in select * from jsonb_array_elements(p_sets) loop
    i := i + 1;
    insert into public.match_sets (match_id, set_no, games_a, games_b)
    values (p_match, i, (s->>0)::int, (s->>1)::int);
  end loop;

  update public.matches
     set status = coalesce(p_status, case when status = 'scheduled' and i > 0 then 'live' else status end),
         started_at = coalesce(started_at, case when coalesce(p_status, 'live') in ('live', 'final') then now() end),
         finished_at = case when p_status = 'final' then now()
                            when p_status = 'live' then null else finished_at end,
         live_state = coalesce(p_live, case when p_status = 'final' then '{}'::jsonb else live_state end)
   where id = p_match;
end
$$;

create function public.set_match_details(
  p_match uuid, p_video_url text, p_court text default null, p_scheduled_at timestamptz default null,
  p_sides jsonb default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;
  -- a video link may be added even after submission; it does not touch the result
  perform public.require_host_of(m.tournament_id, true);
  if p_video_url is not null and p_video_url <> ''
     and p_video_url !~* '^https://(www\.|m\.)?(youtube\.com|youtu\.be)/' then
    raise exception 'Please paste a YouTube link (https://youtube.com/… or https://youtu.be/…).' using errcode = '22023';
  end if;
  update public.matches
     set video_url = nullif(btrim(p_video_url), ''),
         court = coalesce(p_court, court),
         scheduled_at = coalesce(p_scheduled_at, scheduled_at),
         a1_side = coalesce(p_sides->>'a1', a1_side), a2_side = coalesce(p_sides->>'a2', a2_side),
         b1_side = coalesce(p_sides->>'b1', b1_side), b2_side = coalesce(p_sides->>'b2', b2_side)
   where id = p_match;
end
$$;

create function public.delete_match(p_match uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  perform public.require_host_of(m.tournament_id);
  if m.status <> 'scheduled' then
    raise exception 'Only matches that haven''t started can be deleted.' using errcode = 'P0001';
  end if;
  delete from public.matches where id = p_match;
end
$$;

-- One-way door: after this the host cannot change results.
create function public.submit_tournament(p_tournament uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tournaments := public.require_host_of(p_tournament);
begin
  if t.status <> 'completed' then
    raise exception 'Mark the tournament completed before submitting results.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.matches where tournament_id = p_tournament and status = 'live') then
    raise exception 'Some matches are still live. Finish them first.' using errcode = 'P0001';
  end if;
  update public.tournaments set status = 'submitted', submitted_at = now() where id = p_tournament;
  perform public.write_audit('submit_tournament', jsonb_build_object('tournament', p_tournament, 'name', t.name), '');
  insert into public.email_outbox (to_email, template, data)
  select a.email, 'admin_review', jsonb_build_object('tournament', t.name, 'tournament_id', t.id)
  from public.admins a;
end
$$;

-- ── admin: roles ────────────────────────────────────────────────────────
-- The ONLY way anyone gets host access.
create function public.grant_host(p_email text, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  em extensions.citext := lower(btrim(p_email));
begin
  perform public.require_admin_reason(p_reason);
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'That doesn''t look like an email address.' using errcode = '22023';
  end if;
  insert into public.host_grants (email, granted_by, granted_at, revoked_at, revoked_by)
  values (em, auth.uid(), now(), null, null)
  on conflict (email) do update
    set granted_by = auth.uid(), granted_at = now(), revoked_at = null, revoked_by = null;
  perform public.write_audit('grant_host', jsonb_build_object('email', em), p_reason);
end
$$;

create function public.revoke_host(p_email text, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  em extensions.citext := lower(btrim(p_email));
begin
  perform public.require_admin_reason(p_reason);
  update public.host_grants set revoked_at = now(), revoked_by = auth.uid()
   where email = em and revoked_at is null;
  if not found then raise exception 'That email doesn''t have host access.' using errcode = 'P0001'; end if;
  perform public.write_audit('revoke_host', jsonb_build_object('email', em), p_reason);
end
$$;

-- ── admin: the record ───────────────────────────────────────────────────
create function public.recognise_tournament(p_tournament uuid, p_recognised boolean, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tournaments;
begin
  perform public.require_admin_reason(p_reason);
  select * into t from public.tournaments where id = p_tournament for update;
  if t.id is null then raise exception 'Tournament not found.' using errcode = 'P0001'; end if;
  if p_recognised and t.status <> 'submitted' then
    raise exception 'Only submitted tournaments can be recognised.' using errcode = 'P0001';
  end if;
  if t.recognised = p_recognised then return; end if;
  update public.tournaments
     set recognised = p_recognised, recognised_at = case when p_recognised then now() end
   where id = p_tournament;
  perform public.write_audit(case when p_recognised then 'recognise_tournament' else 'unrecognise_tournament' end,
                             jsonb_build_object('tournament', t.id, 'name', t.name), p_reason);
  perform public.queue_rating_run((case when p_recognised then 'recognised ' else 'unrecognised ' end) || t.name);
end
$$;

create function public.admin_edit_score(p_match uuid, p_sets jsonb, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m public.matches;
  before jsonb;
  i int := 0;
  s jsonb;
begin
  perform public.require_admin_reason(p_reason);
  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(jsonb_build_array(games_a, games_b) order by set_no), '[]')
    into before from public.match_sets where match_id = p_match;
  delete from public.match_sets where match_id = p_match;
  for s in select * from jsonb_array_elements(p_sets) loop
    i := i + 1;
    insert into public.match_sets (match_id, set_no, games_a, games_b)
    values (p_match, i, (s->>0)::int, (s->>1)::int);
  end loop;
  perform public.write_audit('edit_score',
    jsonb_build_object('match', p_match, 'before', before, 'after', p_sets), p_reason);
  if (select recognised from public.tournaments where id = m.tournament_id) then
    perform public.queue_rating_run('score corrected');
  end if;
end
$$;

create function public.void_match(p_match uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m public.matches;
begin
  perform public.require_admin_reason(p_reason);
  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;
  if m.status = 'voided' then return; end if;
  update public.matches set status = 'voided', void_reason = p_reason where id = p_match;
  perform public.write_audit('void_match', jsonb_build_object('match', p_match), p_reason);
  if (select recognised from public.tournaments where id = m.tournament_id) then
    perform public.queue_rating_run('match voided');
  end if;
end
$$;

-- Fold `source` into `target`: histories combine, the engine recomputes.
create function public.merge_players(p_source text, p_target text, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  src public.players;
  tgt public.players;
  s text := public.resolve_player(p_source);
  t text := public.resolve_player(p_target);
begin
  perform public.require_admin_reason(p_reason);
  if s = t then raise exception 'These are already the same player.' using errcode = 'P0001'; end if;
  select * into src from public.players where id = s for update;
  select * into tgt from public.players where id = t for update;
  if src.id is null or tgt.id is null then raise exception 'Unknown player.' using errcode = 'P0001'; end if;
  -- provably different people can never be merged
  if exists (select 1 from public.matches m
             where s in (public.resolve_player(m.a1), public.resolve_player(m.a2),
                         public.resolve_player(m.b1), public.resolve_player(m.b2))
               and t in (public.resolve_player(m.a1), public.resolve_player(m.a2),
                         public.resolve_player(m.b1), public.resolve_player(m.b2))) then
    raise exception 'These two appear in the same match, so they are different people.' using errcode = 'P0001';
  end if;
  if src.user_id is not null and tgt.user_id is not null then
    raise exception 'Both records are linked to sign-in accounts. Remove one account''s player first.'
      using errcode = 'P0001';
  end if;

  update public.players
     set merged_into = t, user_id = null
   where id = s;
  update public.players
     set user_id = coalesce(tgt.user_id, src.user_id),
         aliases = (select array_agg(distinct a) from unnest(tgt.aliases || src.aliases || src.full_name) a
                    where a <> tgt.full_name)
   where id = t;
  insert into public.player_contacts (player_id, email, phone)
  select t, c.email, c.phone from public.player_contacts c where c.player_id = s
  on conflict (player_id) do update
    set email = coalesce(public.player_contacts.email, excluded.email),
        phone = coalesce(public.player_contacts.phone, excluded.phone);
  perform public.write_audit('merge_players',
    jsonb_build_object('source', s, 'source_name', src.full_name, 'target', t, 'target_name', tgt.full_name),
    p_reason);
  perform public.queue_rating_run('players merged');
end
$$;

create function public.set_player_removed(p_player text, p_removed boolean, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_admin_reason(p_reason);
  update public.players set removed_at = case when p_removed then now() end where id = p_player;
  if not found then raise exception 'Unknown player.' using errcode = 'P0001'; end if;
  if p_removed then
    update public.entry_players set active = false where player_id = p_player;
  end if;
  perform public.write_audit(case when p_removed then 'remove_player' else 'restore_player' end,
                             jsonb_build_object('player', p_player), p_reason);
end
$$;

create function public.admin_update_player(
  p_player text, p_full_name text, p_gender public.gender, p_city text, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  before public.players;
begin
  perform public.require_admin_reason(p_reason);
  select * into before from public.players where id = p_player for update;
  if before.id is null then raise exception 'Unknown player.' using errcode = 'P0001'; end if;
  update public.players
     set full_name = btrim(p_full_name), gender = p_gender, city = coalesce(nullif(btrim(p_city), ''), city)
   where id = p_player;
  perform public.write_audit('update_player', jsonb_build_object(
    'player', p_player, 'before', jsonb_build_object('name', before.full_name, 'gender', before.gender, 'city', before.city),
    'after', jsonb_build_object('name', p_full_name, 'gender', p_gender, 'city', p_city)), p_reason);
  delete from public.player_levels where player_id = p_player;   -- divisions may change with gender
  perform public.recompute_levels(p_player);
end
$$;

-- A minimum category for a player (null clears it). A floor, not a rating.
create function public.set_level_floor(
  p_player text, p_division public.division, p_floor public.level, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_admin_reason(p_reason);
  if p_floor is null then
    delete from public.player_level_floors where player_id = p_player and division = p_division;
  else
    insert into public.player_level_floors (player_id, division, floor, set_by, reason)
    values (p_player, p_division, p_floor, auth.uid(), p_reason)
    on conflict (player_id, division) do update
      set floor = excluded.floor, set_by = excluded.set_by, set_at = now(), reason = excluded.reason;
  end if;
  perform public.write_audit('set_level_floor',
    jsonb_build_object('player', p_player, 'division', p_division, 'floor', p_floor), p_reason);
  perform public.recompute_levels(p_player);
end
$$;

create function public.set_rating_config(
  p_division public.division, p_pro_min numeric, p_medium_min numeric, p_hysteresis numeric, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  before public.rating_config;
begin
  perform public.require_admin_reason(p_reason);
  select * into before from public.rating_config where division = p_division;
  update public.rating_config
     set pro_min = p_pro_min, medium_min = p_medium_min, hysteresis = p_hysteresis,
         updated_at = now(), updated_by = auth.uid()
   where division = p_division;
  perform public.write_audit('set_rating_config', jsonb_build_object(
    'division', p_division,
    'before', jsonb_build_object('pro_min', before.pro_min, 'medium_min', before.medium_min, 'hysteresis', before.hysteresis),
    'after', jsonb_build_object('pro_min', p_pro_min, 'medium_min', p_medium_min, 'hysteresis', p_hysteresis)),
    p_reason);
  perform public.recompute_levels(null);
end
$$;

create function public.queue_recompute(p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_admin_reason(p_reason);
  perform public.queue_rating_run(p_reason);
  perform public.write_audit('queue_recompute', '{}', p_reason);
end
$$;

create function public.review_sandbag_flag(p_run bigint, p_player text, p_note text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_admin_reason(p_note);
  update public.sandbag_flags set reviewed_at = now(), reviewed_by = auth.uid(), note = p_note
   where run_id = p_run and player_id = p_player;
  perform public.write_audit('review_sandbag_flag',
    jsonb_build_object('run', p_run, 'player', p_player), p_note);
end
$$;

-- Admin view of contacts for the player list (RLS already limits rows to admin).
create function public.admin_players(p_query text default '', p_limit int default 50)
returns table (id text, full_name text, gender public.gender, city text, email extensions.citext,
               phone text, has_account boolean, merged_into text, removed_at timestamptz,
               rating numeric, sd numeric, n_matches int)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query
  select p.id, p.full_name, p.gender, p.city, c.email, c.phone, p.user_id is not null,
         p.merged_into, p.removed_at, cr.rating, cr.sd, cr.n_matches
  from public.players p
  left join public.player_contacts c on c.player_id = p.id
  left join public.current_ratings cr on cr.player_id = p.id
  where coalesce(p_query, '') = '' or p.full_name ilike '%' || p_query || '%'
        or p.id ilike p_query || '%' or c.email ilike '%' || p_query || '%' or c.phone like '%' || p_query || '%'
  order by p.full_name
  limit least(greatest(p_limit, 1), 500);
end
$$;

-- Anonymous visitors can call none of the host/admin RPCs.
do $$
declare
  f text;
begin
  foreach f in array array[
    'create_tournament(text,text,text,date,date,timestamptz,jsonb)',
    'update_tournament(uuid,text,text,text,date,date,timestamptz)',
    'upsert_category(uuid,public.division,public.level,int,int,text)',
    'delete_category(uuid)', 'set_tournament_status(uuid,public.tournament_status)',
    'pair_solo_pool(uuid)', 'host_withdraw_entry(uuid,text)',
    'create_match(uuid,uuid,uuid,public.match_stage,text,text,timestamptz)',
    'update_live_score(uuid,jsonb,public.match_status,jsonb)',
    'set_match_details(uuid,text,text,timestamptz,jsonb)', 'delete_match(uuid)',
    'submit_tournament(uuid)', 'grant_host(text,text)', 'revoke_host(text,text)',
    'recognise_tournament(uuid,boolean,text)', 'admin_edit_score(uuid,jsonb,text)',
    'void_match(uuid,text)', 'merge_players(text,text,text)',
    'set_player_removed(text,boolean,text)',
    'admin_update_player(text,text,public.gender,text,text)',
    'set_level_floor(text,public.division,public.level,text)',
    'set_rating_config(public.division,numeric,numeric,numeric,text)',
    'queue_recompute(text)', 'review_sandbag_flag(bigint,text,text)', 'admin_players(text,int)']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
  end loop;
end
$$;

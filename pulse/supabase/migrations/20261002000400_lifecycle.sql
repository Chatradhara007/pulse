-- Running a tournament when things go wrong.
--
--   * Full category → waiting list (not an error); a team that drops out is
--     replaced automatically by the next team on the list.
--   * Host: add a walk-in team, create a player without an account, replace an
--     injured/absent player, message entrants, reschedule or cancel the event.
--   * Results: a tournament can't be submitted with matches left unresolved.
--   * Ratings: ONLY finished matches of recognised tournaments are rated, and
--     ANY later change to one (score edit, reopen, walkover, replaced player)
--     queues a recompute automatically. Live scores never move a rating.

-- ── eligibility, split so hosts can reuse it ─────────────────────────────
-- Who may play this category together (levels, gender, already entered).
-- p_third_person phrases messages about named players (host screens).
create function public.team_rules_problem(
  p_category uuid, p_me text, p_partner text, p_third_person boolean default false)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  r text;
  g1 public.gender;
  g2 public.gender;
  plv public.level;
begin
  select * into c from public.tournament_categories where id = p_category;
  if c.id is null then return 'That category doesn''t exist.'; end if;
  if p_partner = p_me then return 'Pick two different players.'; end if;

  r := public.player_block_reason(p_category, p_me, p_third_person);
  if r is not null then return r; end if;

  if p_partner is not null then
    select gender into g1 from public.players where id = p_me;
    select gender into g2 from public.players where id = p_partner;
    if c.division = 'XD' and g1 = g2 then
      return 'Mixed needs one man and one woman.';
    end if;
    r := public.player_block_reason(p_category, p_partner, true);
    if r is not null then
      plv := public.player_level(p_partner, c.division);
      -- the case the whole product exists for: a stronger partner drags the team up
      if plv is not null and public.level_rank(plv) > public.level_rank(c.level)
         and r not like '%registered%' and r not like '%can''t play%' then
        return case when p_third_person
                 then (select full_name from public.players where id = p_partner) || ' is rated '
                      || public.level_label(plv) || ', so this team can''t play ' || public.level_label(c.level) || '.'
                 else 'You can''t play ' || public.level_label(c.level) || ' with a '
                      || public.level_label(plv) || ' partner. Change category or partner.' end;
      end if;
      return r;
    end if;
  end if;
  return null;
end
$$;

-- Player-facing check: the window, then the rules. A full category is no
-- longer a refusal; the team goes on the waiting list.
create or replace function public.team_block_reason(p_category uuid, p_me text, p_partner text)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
begin
  select * into c from public.tournament_categories where id = p_category;
  if c.id is null then return 'That category doesn''t exist.'; end if;
  if not public.registration_open(c.tournament_id) then
    return 'Registration for this tournament is closed.';
  end if;
  return public.team_rules_problem(p_category, p_me, p_partner, false);
end
$$;

create function public.category_full(p_category uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select count(*) from public.entries where category_id = p_category and status = 'confirmed')
         >= (select max_teams from public.tournament_categories where id = p_category)
$$;

-- ── accepting a partner: confirmed, or waiting list if full ─────────────
create or replace function public.respond_partner_request(p_request uuid, p_accept boolean)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  me text := public.require_player();
  req public.partner_requests;
  c public.tournament_categories;
  t public.tournaments;
  why text;
  other record;
  label text;
  st public.entry_status;
begin
  select * into req from public.partner_requests where id = p_request for update;
  if req.id is null or req.to_player <> me then
    raise exception 'That request isn''t for you.' using errcode = '42501';
  end if;
  if req.status <> 'pending' then
    raise exception 'This request is no longer open (%).', req.status using errcode = 'P0001';
  end if;
  if req.expires_at < now() then
    update public.partner_requests set status = 'expired', responded_at = now() where id = req.id;
    perform public.close_entry(req.entry_id, 'cancelled');
    raise exception 'This request has expired.' using errcode = 'P0001';
  end if;

  select * into c from public.tournament_categories where id = req.category_id for update;   -- serialises the last spot
  select * into t from public.tournaments where id = req.tournament_id;
  label := public.division_label(c.division) || ' ' || public.level_label(c.level);

  if not p_accept then
    update public.partner_requests set status = 'declined', responded_at = now() where id = req.id;
    perform public.close_entry(req.entry_id, 'cancelled');
    perform public.enqueue_email(req.from_player, 'partner_declined', jsonb_build_object(
      'partner', (select full_name from public.players where id = me), 'tournament', t.name, 'category', label));
    return 'declined';
  end if;

  for other in
    select e.id from public.entries e
    join public.entry_players ep on ep.entry_id = e.id
    where ep.player_id = me and ep.active and e.status = 'solo_pool'
      and ep.tournament_id = req.tournament_id and ep.division = c.division
  loop
    perform public.close_entry(other.id, 'withdrawn');
  end loop;

  update public.entry_players set active = false where entry_id = req.entry_id;
  why := public.team_block_reason(req.category_id, req.from_player, me);
  update public.entry_players set active = true where entry_id = req.entry_id;
  if why is not null then raise exception '%', why using errcode = 'P0001'; end if;

  st := case when public.category_full(req.category_id) then 'waitlisted'::public.entry_status
             else 'confirmed'::public.entry_status end;
  insert into public.entry_players (entry_id, tournament_id, division, player_id, level_at_entry)
  values (req.entry_id, req.tournament_id, c.division, me, public.player_level(me, c.division));
  update public.entries set status = st, confirmed_at = now() where id = req.entry_id;
  update public.partner_requests set status = 'accepted', responded_at = now() where id = req.id;

  for other in
    select pr.id, pr.entry_id, pr.from_player from public.partner_requests pr
    where pr.to_player = me and pr.status = 'pending' and pr.tournament_id = req.tournament_id
      and (select division from public.tournament_categories where id = pr.category_id) = c.division
  loop
    perform public.close_entry(other.entry_id, 'cancelled');
    perform public.enqueue_email(other.from_player, 'partner_unavailable', jsonb_build_object(
      'partner', (select full_name from public.players where id = me), 'tournament', t.name));
  end loop;

  -- confirmation (or waiting-list notice) to BOTH players, only now
  perform public.enqueue_email(p,
      case st when 'confirmed' then 'registration_confirmed' else 'registration_waitlisted' end,
      jsonb_build_object(
        'tournament', t.name, 'tournament_id', t.id, 'starts_on', t.starts_on, 'venue', t.venue, 'category', label,
        'team', (select string_agg(pl.full_name, ' & ' order by pl.full_name)
                 from public.entry_players ep join public.players pl on pl.id = ep.player_id
                 where ep.entry_id = req.entry_id and ep.active)))
  from unnest(array[req.from_player, me]) as p;
  return case st when 'confirmed' then 'accepted' else 'waitlisted' end;
end
$$;

-- A player may leave the waiting list / random pool / a pending request any
-- time before the event; a confirmed team only while registration is open.
create or replace function public.withdraw_entry(p_entry uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me text := public.require_player();
  e public.entries;
  mate text;
begin
  select * into e from public.entries where id = p_entry for update;
  if e.id is null or not exists (select 1 from public.entry_players
                                 where entry_id = p_entry and player_id = me and active) then
    raise exception 'That isn''t your registration.' using errcode = '42501';
  end if;
  if e.status = 'confirmed' and not public.registration_open(e.tournament_id) then
    raise exception 'Registration has closed. Ask the host to withdraw you.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.tournaments where id = e.tournament_id and status in ('live', 'completed', 'submitted', 'cancelled')) then
    raise exception 'The tournament has started. Ask the host.' using errcode = 'P0001';
  end if;
  select player_id into mate from public.entry_players where entry_id = p_entry and player_id <> me and active;
  perform public.close_entry(p_entry, 'withdrawn');
  if mate is not null then
    perform public.enqueue_email(mate, 'partner_withdrew', jsonb_build_object(
      'partner', (select full_name from public.players where id = me),
      'tournament', (select name from public.tournaments where id = e.tournament_id)));
  end if;
end
$$;

-- ── the waiting list moves by itself ─────────────────────────────────────
create function public.promote_waitlist(p_category uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  n int := 0;
  e record;
  c public.tournament_categories;
  t public.tournaments;
begin
  select * into c from public.tournament_categories where id = p_category;
  select * into t from public.tournaments where id = c.tournament_id;
  if t.status in ('live', 'completed', 'submitted', 'cancelled') then return 0; end if;
  if exists (select 1 from public.draws where category_id = p_category and status = 'published') then
    return 0;                                   -- a published draw is never reshuffled silently
  end if;
  for e in select id from public.entries where category_id = p_category and status = 'waitlisted'
           order by confirmed_at nulls last, created_at loop
    exit when public.category_full(p_category);
    update public.entries set status = 'confirmed' where id = e.id;
    perform public.enqueue_email(ep.player_id, 'waitlist_promoted', jsonb_build_object(
        'tournament', t.name, 'tournament_id', t.id, 'starts_on', t.starts_on,
        'category', public.division_label(c.division) || ' ' || public.level_label(c.level)))
      from public.entry_players ep where ep.entry_id = e.id and ep.active;
    n := n + 1;
  end loop;
  return n;
end
$$;

create function public.on_entry_freed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'confirmed' and new.status <> 'confirmed' then
    perform public.promote_waitlist(new.category_id);
  end if;
  return null;
end
$$;
create trigger entries_free_spot after update of status on public.entries
  for each row execute function public.on_entry_freed();

create function public.on_capacity_raised()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.max_teams > old.max_teams then perform public.promote_waitlist(new.id); end if;
  return null;
end
$$;
create trigger categories_capacity after update of max_teams on public.tournament_categories
  for each row execute function public.on_capacity_raised();

-- ── host: the event as a whole ───────────────────────────────────────────
-- Cancelled and submitted events are closed to hosts (admin can still act).
create or replace function public.require_host_of(p_tournament uuid, p_allow_submitted boolean default false)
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
  if not public.is_admin() then
    if t.status = 'cancelled' then
      raise exception 'This tournament was cancelled.' using errcode = '42501';
    end if;
    if t.status = 'submitted' and not p_allow_submitted then
      raise exception 'Results are submitted and locked. Ask an admin for corrections.' using errcode = '42501';
    end if;
  end if;
  return t;
end
$$;

-- every player with an active place in the event (optionally one category)
create function public.entrant_players(p_tournament uuid, p_category uuid default null)
returns table (player_id text)
language sql stable security definer set search_path = '' as $$
  select distinct ep.player_id
  from public.entry_players ep join public.entries e on e.id = ep.entry_id
  where ep.tournament_id = p_tournament and ep.active
    and e.status in ('confirmed', 'waitlisted', 'solo_pool', 'pending_partner')
    and (p_category is null or e.category_id = p_category)
$$;

create function public.cancel_tournament(p_tournament uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tournaments := public.require_host_of(p_tournament);
begin
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Please give a reason. It''s sent to every entrant.' using errcode = '22023';
  end if;
  if t.recognised then
    raise exception 'This tournament already counts toward ratings. Ask the admin.' using errcode = 'P0001';
  end if;
  -- email first, while places are still active
  perform public.enqueue_email(x.player_id, 'tournament_cancelled', jsonb_build_object(
      'tournament', t.name, 'starts_on', t.starts_on, 'reason', p_reason))
    from public.entrant_players(p_tournament) x;
  update public.tournaments set status = 'cancelled', cancel_reason = p_reason where id = p_tournament;
  update public.matches set status = 'final', result = 'cancelled', winner = null, live_state = '{}',
                            result_note = 'Tournament cancelled'
   where tournament_id = p_tournament and status in ('scheduled', 'live');
  update public.partner_requests set status = 'cancelled', responded_at = now()
   where tournament_id = p_tournament and status = 'pending';
  delete from public.tournament_scorers where tournament_id = p_tournament;
  perform public.write_audit('cancel_tournament', jsonb_build_object('tournament', t.id, 'name', t.name), p_reason);
end
$$;

-- New dates; unplayed matches move with the event; everyone is told.
create function public.reschedule_tournament(p_tournament uuid, p_starts_on date, p_ends_on date, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tournaments := public.require_host_of(p_tournament);
  shift int := p_starts_on - t.starts_on;
begin
  if p_ends_on < p_starts_on then raise exception 'The end date is before the start date.' using errcode = '22023'; end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Please give a reason. It''s sent to every entrant.' using errcode = '22023';
  end if;
  if exists (select 1 from public.matches where tournament_id = p_tournament and status <> 'scheduled') then
    raise exception 'Matches have already been played. Change match times instead.' using errcode = 'P0001';
  end if;
  update public.tournaments set starts_on = p_starts_on, ends_on = p_ends_on where id = p_tournament;
  update public.matches set played_on = played_on + shift,
                            scheduled_at = scheduled_at + make_interval(days => shift)
   where tournament_id = p_tournament and status = 'scheduled';
  perform public.enqueue_email(x.player_id, 'tournament_rescheduled', jsonb_build_object(
      'tournament', t.name, 'tournament_id', t.id, 'starts_on', p_starts_on, 'ends_on', p_ends_on, 'reason', p_reason))
    from public.entrant_players(p_tournament) x;
  perform public.write_audit('reschedule_tournament',
    jsonb_build_object('tournament', t.id, 'from', t.starts_on, 'to', p_starts_on), p_reason);
end
$$;

create function public.message_entrants(p_tournament uuid, p_category uuid, p_message text)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tournaments := public.require_host_of(p_tournament, true);
  n int;
begin
  if char_length(btrim(coalesce(p_message, ''))) not between 3 and 1500 then
    raise exception 'Write a message of up to 1,500 characters.' using errcode = '22023';
  end if;
  if (select count(*) from public.audit_log where action = 'message_entrants'
       and detail ->> 'tournament' = p_tournament::text and at > now() - interval '24 hours') >= 10 then
    raise exception 'That''s 10 messages in 24 hours. Please wait before sending more.' using errcode = 'P0001';
  end if;
  perform public.enqueue_email(x.player_id, 'host_message', jsonb_build_object(
      'tournament', t.name, 'tournament_id', t.id, 'message', btrim(p_message)))
    from public.entrant_players(p_tournament, p_category) x;
  get diagnostics n = row_count;
  select count(*) into n from public.entrant_players(p_tournament, p_category);
  perform public.write_audit('message_entrants', jsonb_build_object('tournament', p_tournament, 'recipients', n), '');
  return n;
end
$$;

-- ── host: players and teams ──────────────────────────────────────────────
-- A walk-in with no account. If they sign up later, the admin merges the two.
create function public.host_create_player(p_full_name text, p_gender public.gender, p_phone text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  phone_clean text := regexp_replace(coalesce(p_phone, ''), '[\s\-()]', '', 'g');
  dup record;
  pid text;
begin
  if not public.is_host() then raise exception 'Hosts only.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_full_name, ''))) < 2 then
    raise exception 'Enter the player''s full name.' using errcode = '22023';
  end if;
  if phone_clean !~ '^\+?[0-9]{10,13}$' then
    raise exception 'Enter a valid phone number. It stops duplicate players.' using errcode = '22023';
  end if;
  select p.id, p.full_name into dup from public.player_contacts c join public.players p on p.id = c.player_id
   where right(c.phone, 10) = right(phone_clean, 10) and p.merged_into is null limit 1;
  if dup.id is not null then
    raise exception '% (%) already has this phone number. Use that player.', dup.full_name, dup.id using errcode = 'P0001';
  end if;
  insert into public.players (full_name, gender) values (btrim(p_full_name), p_gender) returning id into pid;
  insert into public.player_contacts (player_id, phone) values (pid, phone_clean);
  perform public.recompute_levels(pid);
  perform public.write_audit('host_create_player', jsonb_build_object('player', pid, 'name', btrim(p_full_name)), '');
  return pid;
end
$$;

-- Enter a team directly (walk-ins, phone entries). The level and gender rules
-- still apply: hosts can't break play-up-never-down either.
create function public.host_add_team(p_category uuid, p_player_1 text, p_player_2 text, p_reason text default '')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  t public.tournaments;
  why text;
  st public.entry_status;
  e_id uuid;
  label text;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null then raise exception 'Category not found.' using errcode = 'P0001'; end if;
  t := public.require_host_of(c.tournament_id);
  if t.status in ('completed', 'submitted') then
    raise exception 'The tournament is finished.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.draws where category_id = p_category and status = 'published') then
    raise exception 'The draw is published. Replace a player in an existing team, or unpublish the draw first.'
      using errcode = 'P0001';
  end if;
  why := public.team_rules_problem(p_category, p_player_1, p_player_2, true);
  if why is not null then raise exception '%', why using errcode = 'P0001'; end if;

  st := case when public.category_full(p_category) then 'waitlisted'::public.entry_status
             else 'confirmed'::public.entry_status end;
  insert into public.entries (tournament_id, category_id, status, created_by, confirmed_at)
  values (c.tournament_id, p_category, st, p_player_1, now()) returning id into e_id;
  insert into public.entry_players (entry_id, tournament_id, division, player_id, level_at_entry)
  values (e_id, c.tournament_id, c.division, p_player_1, public.player_level(p_player_1, c.division)),
         (e_id, c.tournament_id, c.division, p_player_2, public.player_level(p_player_2, c.division));
  label := public.division_label(c.division) || ' ' || public.level_label(c.level);
  perform public.enqueue_email(p, case st when 'confirmed' then 'registration_confirmed' else 'registration_waitlisted' end,
      jsonb_build_object('tournament', t.name, 'tournament_id', t.id, 'starts_on', t.starts_on, 'venue', t.venue,
                         'category', label,
                         'team', (select string_agg(full_name, ' & ' order by full_name) from public.players
                                  where id in (p_player_1, p_player_2))))
    from unnest(array[p_player_1, p_player_2]) p;
  perform public.write_audit('host_add_team',
    jsonb_build_object('tournament', t.id, 'entry', e_id, 'players', jsonb_build_array(p_player_1, p_player_2), 'status', st),
    coalesce(p_reason, ''));
  return e_id;
end
$$;

-- Swap one player in a team (injury, no-show). Matches already played keep
-- the original player (history stays true); unplayed matches get the new one.
create function public.host_replace_player(p_entry uuid, p_out text, p_in text, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  e public.entries;
  c public.tournament_categories;
  t public.tournaments;
  mate text;
  why text;
begin
  select * into e from public.entries where id = p_entry for update;
  if e.id is null then raise exception 'Team not found.' using errcode = 'P0001'; end if;
  t := public.require_host_of(e.tournament_id);
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Please give a reason (e.g. "injured", "didn''t arrive").' using errcode = '22023';
  end if;
  if not exists (select 1 from public.entry_players where entry_id = p_entry and player_id = p_out and active) then
    raise exception 'That player isn''t in this team.' using errcode = 'P0001';
  end if;
  if p_in = p_out then raise exception 'Choose a different player.' using errcode = '22023'; end if;
  select * into c from public.tournament_categories where id = e.category_id;
  select player_id into mate from public.entry_players where entry_id = p_entry and player_id <> p_out and active;

  -- check the NEW team against every rule, with this team's places released
  update public.entry_players set active = false where entry_id = p_entry;
  why := public.team_rules_problem(e.category_id, mate, p_in, true);
  if why is not null then
    update public.entry_players set active = true where entry_id = p_entry and player_id in (mate, p_out);
    raise exception '%', why using errcode = 'P0001';
  end if;
  update public.entry_players set active = true where entry_id = p_entry and player_id = mate;
  insert into public.entry_players (entry_id, tournament_id, division, player_id, level_at_entry)
  values (p_entry, e.tournament_id, c.division, p_in, public.player_level(p_in, c.division))
  on conflict (entry_id, player_id) do update set active = true;

  update public.matches set a1 = case when a1 = p_out then p_in else a1 end,
                           a2 = case when a2 = p_out then p_in else a2 end
   where entry_a = p_entry and status = 'scheduled' and jsonb_array_length(sets) = 0;
  update public.matches set b1 = case when b1 = p_out then p_in else b1 end,
                           b2 = case when b2 = p_out then p_in else b2 end
   where entry_b = p_entry and status = 'scheduled' and jsonb_array_length(sets) = 0;

  perform public.enqueue_email(p, 'player_replaced', jsonb_build_object(
      'tournament', t.name, 'tournament_id', t.id,
      'out', (select full_name from public.players where id = p_out),
      'in', (select full_name from public.players where id = p_in),
      'category', public.division_label(c.division) || ' ' || public.level_label(c.level)))
    from unnest(array[p_in, mate]) p;
  perform public.write_audit('replace_player',
    jsonb_build_object('tournament', t.id, 'entry', p_entry, 'out', p_out, 'in', p_in), p_reason);
end
$$;

-- Host search for players to add (any gender; rules are checked on add).
create function public.host_search_players(p_tournament uuid, p_query text)
returns table (player_id text, full_name text, gender public.gender, city text, rating numeric,
               levels jsonb, has_account boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  q text := btrim(coalesce(p_query, ''));
begin
  perform public.require_host_of(p_tournament, true);
  if char_length(q) < 1 then return; end if;
  return query
  select p.id, p.full_name, p.gender, p.city, cr.rating,
         (select jsonb_object_agg(l.division, l.level) from public.player_levels l where l.player_id = p.id),
         p.user_id is not null
  from public.players p
  left join public.current_ratings cr on cr.player_id = p.id
  where p.merged_into is null and p.removed_at is null
    and (p.full_name ilike '%' || q || '%' or p.id ilike q || '%')
  order by extensions.similarity(p.full_name, q) desc, p.full_name
  limit 20;
end
$$;

-- ── random-teammate pairing, without a temp table ────────────────────────
create or replace function public.pair_solo_pool(p_category uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  free_slots int;
  pairs int := 0;
  a record;
  e_id uuid;
  label text;
  t_name text;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  perform public.require_host_of(c.tournament_id);
  select name into t_name from public.tournaments where id = c.tournament_id;
  label := public.division_label(c.division) || ' ' || public.level_label(c.level);
  free_slots := c.max_teams - (select count(*) from public.entries where category_id = p_category and status = 'confirmed');

  for a in
    with solo as (
      select e.id as entry_id, ep.player_id, ep.level_at_entry,
             row_number() over (partition by (case when c.division = 'XD' then p.gender::text else 'all' end)
                                order by coalesce(cr.rating, -1) desc, e.created_at) as rn,
             (case when c.division = 'XD' then p.gender::text else 'all' end) as grp
      from public.entries e
      join public.entry_players ep on ep.entry_id = e.id and ep.active
      join public.players p on p.id = ep.player_id
      left join public.current_ratings cr on cr.player_id = ep.player_id
      where e.category_id = p_category and e.status = 'solo_pool'
    )
    select * from (
      select m.entry_id as e1, m.player_id as p1, m.level_at_entry as l1,
             w.entry_id as e2, w.player_id as p2, w.level_at_entry as l2, m.rn as ord
      from solo m join solo w on w.grp = 'F' and m.grp = 'M' and w.rn = m.rn
      where c.division = 'XD'
      union all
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
    values (e_id, c.tournament_id, c.division, a.p1, a.l1), (e_id, c.tournament_id, c.division, a.p2, a.l2);
    perform public.enqueue_email(a.p1, 'paired', jsonb_build_object(
      'partner', (select full_name from public.players where id = a.p2), 'tournament', t_name, 'category', label));
    perform public.enqueue_email(a.p2, 'paired', jsonb_build_object(
      'partner', (select full_name from public.players where id = a.p1), 'tournament', t_name, 'category', label));
    pairs := pairs + 1;
  end loop;
  return pairs;
end
$$;

-- ── submitting results: nothing left hanging ────────────────────────────
create or replace function public.submit_tournament(p_tournament uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tournaments := public.require_host_of(p_tournament);
  open_n int;
begin
  if t.status <> 'completed' then
    raise exception 'Mark the tournament completed before submitting results.' using errcode = 'P0001';
  end if;
  select count(*) into open_n from public.matches
   where tournament_id = p_tournament and status in ('scheduled', 'live');
  if open_n > 0 then
    raise exception '% match(es) have no result. Finish them, or record a walkover or cancellation.', open_n
      using errcode = 'P0001';
  end if;
  update public.tournaments set status = 'submitted', submitted_at = now() where id = p_tournament;
  delete from public.tournament_scorers where tournament_id = p_tournament;   -- scorer access ends here
  perform public.write_audit('submit_tournament', jsonb_build_object('tournament', p_tournament, 'name', t.name), '');
  insert into public.email_outbox (to_email, template, data)
  select a.email, 'admin_review', jsonb_build_object('tournament', t.name, 'tournament_id', t.id)
  from public.admins a;
end
$$;

-- ── ratings follow every change to a counted, finished match ────────────
-- Ratings only ever use FINAL matches of RECOGNISED tournaments (see
-- rating_matches_v). A live score never moves a rating. But once a match
-- counts, any later change to it — score corrected, reopened, walkover,
-- player replaced, deleted — re-rates everyone. Many changes in a row
-- collapse into one queued run.
create function public.on_counted_match_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  r public.matches := case when tg_op = 'DELETE' then old else new end;
begin
  if not exists (select 1 from public.tournaments where id = r.tournament_id and recognised) then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    if old.status <> 'final' and new.status <> 'final' then return null; end if;   -- still in play
    if (new.status, new.sets, new.result, new.games_a, new.games_b, new.a1, new.a2, new.b1, new.b2, new.stage, new.played_on)
       is not distinct from
       (old.status, old.sets, old.result, old.games_a, old.games_b, old.a1, old.a2, old.b1, old.b2, old.stage, old.played_on) then
      return null;                                                                   -- nothing the engine reads
    end if;
  elsif r.status <> 'final' then
    return null;
  end if;
  perform public.queue_rating_run('a counted match changed');
  return null;
end
$$;
create trigger matches_rerate after insert or update or delete on public.matches
  for each row execute function public.on_counted_match_change();

-- ── permissions ──────────────────────────────────────────────────────────
do $$
declare
  f text;
begin
  foreach f in array array[
    'promote_waitlist(uuid)', 'on_entry_freed()', 'on_capacity_raised()', 'on_counted_match_change()',
    'entrant_players(uuid,uuid)']
  loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'cancel_tournament(uuid,text)', 'reschedule_tournament(uuid,date,date,text)',
    'message_entrants(uuid,uuid,text)', 'host_create_player(text,public.gender,text)',
    'host_add_team(uuid,text,text,text)', 'host_replace_player(uuid,text,text,text)',
    'host_search_players(uuid,text)']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
  end loop;
end
$$;

-- Player-facing RPCs: profile, eligibility, registration, partner requests.
--
-- Every rule is enforced here, server-side. The website calls these and shows
-- the messages they return; it never decides eligibility itself.

-- ── email outbox (sent by the send-email Edge Function) ─────────────────
create table public.email_outbox (
  id          bigint generated always as identity primary key,
  to_email    extensions.citext not null,
  template    text not null,
  data        jsonb not null default '{}',
  status      text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts    int not null default 0,
  last_error  text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);
create index email_outbox_pending on public.email_outbox (created_at) where status = 'pending';
alter table public.email_outbox enable row level security;   -- no policies: service role only

create function public.enqueue_email(p_player text, p_template text, p_data jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  addr extensions.citext;
begin
  select c.email into addr from public.player_contacts c where c.player_id = p_player;
  if addr is not null then
    insert into public.email_outbox (to_email, template, data) values (addr, p_template, p_data);
  end if;
end
$$;
revoke execute on function public.enqueue_email(text, text, jsonb) from public, anon, authenticated;

-- ── small helpers ───────────────────────────────────────────────────────
create function public.level_label(l public.level)
returns text language sql immutable as $$
  select case l when 'beginner' then 'Beginner' when 'medium' then 'Medium'
                when 'pro' then 'Pro' else 'Unrated' end
$$;

create function public.division_label(d public.division)
returns text language sql immutable as $$
  select case d when 'MD' then 'Men''s' when 'WD' then 'Women''s' else 'Mixed' end
$$;

create function public.require_player()
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  me text := public.current_player_id();
begin
  if auth.uid() is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;
  if me is null then
    raise exception 'Please complete your profile first.' using errcode = 'P0001';
  end if;
  return me;
end
$$;
revoke execute on function public.require_player() from public, anon;

-- ── profile ─────────────────────────────────────────────────────────────
create function public.complete_profile(
  p_full_name text, p_gender public.gender, p_phone text, p_city text default 'Hyderabad')
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  me text;
  cur_gender public.gender;
  phone_clean text := regexp_replace(coalesce(p_phone, ''), '[\s\-()]', '', 'g');
begin
  if auth.uid() is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_full_name, ''))) < 2 then
    raise exception 'Please enter your full name.' using errcode = '22023';
  end if;
  if phone_clean !~ '^\+?[0-9]{10,13}$' then
    raise exception 'Please enter a valid phone number (10 digits).' using errcode = '22023';
  end if;

  select p.id, p.gender into me, cur_gender
  from public.players p where p.user_id = auth.uid();

  if me is null then
    insert into public.players (user_id, full_name, gender, city)
    values (auth.uid(), btrim(p_full_name), p_gender, coalesce(nullif(btrim(p_city), ''), 'Hyderabad'))
    returning id into me;
    insert into public.player_contacts (player_id, email, phone)
    values (me, public.current_email(), phone_clean);
  else
    -- Gender decides which categories you can enter, so only an admin may change it.
    if cur_gender <> p_gender then
      raise exception 'Gender can only be changed by an admin.' using errcode = '42501';
    end if;
    update public.players
       set full_name = btrim(p_full_name),
           city = coalesce(nullif(btrim(p_city), ''), city)
     where id = me;
    insert into public.player_contacts (player_id, email, phone)
    values (me, public.current_email(), phone_clean)
    on conflict (player_id) do update set phone = excluded.phone, email = excluded.email;
  end if;

  perform public.recompute_levels(me);
  return me;
end
$$;

-- Who am I? Roles + player id, for the website's navigation.
create function public.whoami()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'signed_in', auth.uid() is not null,
    'email', public.current_email(),
    'player_id', public.current_player_id(),
    'is_host', public.is_host(),
    'is_admin', public.is_admin())
$$;

-- ── eligibility core ────────────────────────────────────────────────────
create function public.registration_open(t_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.tournaments t
                 where t.id = t_id and t.status = 'open'
                   and (t.registration_closes_at is null or now() < t.registration_closes_at))
$$;

-- Why `p_player` may not enter this category (null = they may).
-- p_as_partner phrases the message about someone else.
create function public.player_block_reason(
  p_category uuid, p_player text, p_as_partner boolean default false)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  pl public.players;
  lv public.level;
  who text;
begin
  select * into c from public.tournament_categories where id = p_category;
  select * into pl from public.players where id = p_player;
  if pl.id is null or pl.removed_at is not null or pl.merged_into is not null then
    return 'That player can''t be selected.';
  end if;
  who := case when p_as_partner then pl.full_name || ' is' else 'You''re' end;

  if c.division = 'MD' and pl.gender <> 'M' then
    return case when p_as_partner then pl.full_name || ' can''t play Men''s.' else 'Men''s categories are for men.' end;
  elsif c.division = 'WD' and pl.gender <> 'F' then
    return case when p_as_partner then pl.full_name || ' can''t play Women''s.' else 'Women''s categories are for women.' end;
  end if;

  if exists (select 1 from public.entry_players ep
             where ep.tournament_id = c.tournament_id and ep.division = c.division
               and ep.player_id = p_player and ep.active) then
    return case when p_as_partner
                then pl.full_name || ' is already registered in ' || public.division_label(c.division) || '.'
                else 'You''re already registered in ' || public.division_label(c.division) || ' for this tournament.' end;
  end if;

  lv := public.player_level(p_player, c.division);
  if not (c.level = any (public.allowed_levels(lv))) then
    if lv is null then
      return who || ' unrated, so ' || public.level_label(c.level)
             || ' isn''t available — unrated players start in Medium or Pro.';
    end if;
    return who || ' rated ' || public.level_label(lv) || ', so '
           || public.level_label(c.level) || ' isn''t available.';
  end if;
  return null;
end
$$;

-- Team-level check: both players, gender mix, capacity, registration window.
create function public.team_block_reason(p_category uuid, p_me text, p_partner text)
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
  if not public.registration_open(c.tournament_id) then
    return 'Registration for this tournament is closed.';
  end if;
  if p_partner = p_me then return 'Pick someone other than yourself.'; end if;

  r := public.player_block_reason(p_category, p_me, false);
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
        return 'You can''t play ' || public.level_label(c.level) || ' with a '
               || public.level_label(plv) || ' partner. Change category or partner.';
      end if;
      return r;
    end if;
  end if;

  if (select count(*) from public.entries e
      where e.category_id = p_category and e.status = 'confirmed') >= c.max_teams then
    return 'This category is full.';
  end if;
  return null;
end
$$;

-- For the registration screen: every category with whether I can enter it.
create function public.eligible_categories(p_tournament uuid)
returns table (category_id uuid, division public.division, level public.level,
               max_teams int, teams int, allowed boolean, reason text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  me text := public.current_player_id();
begin
  return query
  select c.id, c.division, c.level, c.max_teams,
         (select count(*)::int from public.entries e where e.category_id = c.id and e.status = 'confirmed'),
         r.reason is null,
         r.reason
  from public.tournament_categories c
  cross join lateral (select case
       when me is null then 'Sign in and complete your profile to register.'
       else public.team_block_reason(c.id, me, null) end as reason) r
  where c.tournament_id = p_tournament and public.can_see_tournament(p_tournament)
  order by c.division, public.level_rank(c.level) desc;
end
$$;

-- Type-ahead partner search for one category. Only players of a fitting
-- gender appear; registered/ineligible ones are returned but marked.
create function public.search_partners(p_category uuid, p_query text)
returns table (player_id text, full_name text, city text, level public.level,
               rating numeric, status text, reason text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  me text := public.require_player();
  c public.tournament_categories;
  my_gender public.gender;
  want public.gender;
  q text := btrim(coalesce(p_query, ''));
begin
  select * into c from public.tournament_categories where id = p_category;
  select gender into my_gender from public.players where id = me;
  want := case c.division when 'MD' then 'M' when 'WD' then 'F'
                          else (case my_gender when 'M' then 'F' else 'M' end) end::public.gender;
  if char_length(q) < 1 then return; end if;

  return query
  select p.id, p.full_name, p.city, public.player_level(p.id, c.division),
         cr.rating, s.status, s.reason
  from public.players p
  left join public.current_ratings cr on cr.player_id = p.id
  cross join lateral (select public.team_block_reason(p_category, me, p.id) as r) b
  cross join lateral (select
      case when b.r is null then 'available'
           when b.r like '%already registered%' then 'registered'
           else 'ineligible' end as status,
      b.r as reason) s
  where p.gender = want and p.id <> me
    and p.merged_into is null and p.removed_at is null
    and (p.full_name ilike '%' || q || '%' or p.id ilike q || '%')
  order by (s.status = 'available') desc,
           extensions.similarity(p.full_name, q) desc, p.full_name
  limit 20;
end
$$;

-- ── registration ────────────────────────────────────────────────────────
create function public.register_team(p_category uuid, p_partner text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  me text := public.require_player();
  c public.tournament_categories;
  t public.tournaments;
  why text;
  e_id uuid;
  r_id uuid;
begin
  -- lock the category so two simultaneous registrations can't overbook it
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null then raise exception 'That category doesn''t exist.' using errcode = 'P0001'; end if;
  select * into t from public.tournaments where id = c.tournament_id;

  why := public.team_block_reason(p_category, me, p_partner);
  if why is not null then raise exception '%', why using errcode = 'P0001'; end if;

  if (select count(*) from public.partner_requests
      where from_player = me and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many partner requests in the last hour. Please wait a bit.' using errcode = 'P0001';
  end if;

  insert into public.entries (tournament_id, category_id, status, created_by)
  values (c.tournament_id, p_category, 'pending_partner', me) returning id into e_id;
  insert into public.entry_players (entry_id, tournament_id, division, player_id, level_at_entry)
  values (e_id, c.tournament_id, c.division, me, public.player_level(me, c.division));
  insert into public.partner_requests (entry_id, tournament_id, category_id, from_player, to_player)
  values (e_id, c.tournament_id, p_category, me, p_partner) returning id into r_id;

  perform public.enqueue_email(p_partner, 'partner_request', jsonb_build_object(
    'request_id', r_id,
    'from_name', (select full_name from public.players where id = me),
    'tournament', t.name, 'starts_on', t.starts_on,
    'category', public.division_label(c.division) || ' ' || public.level_label(c.level)));
  return e_id;
end
$$;

create function public.register_solo(p_category uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  me text := public.require_player();
  c public.tournament_categories;
  why text;
  e_id uuid;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null then raise exception 'That category doesn''t exist.' using errcode = 'P0001'; end if;
  why := public.team_block_reason(p_category, me, null);
  if why is not null then raise exception '%', why using errcode = 'P0001'; end if;

  insert into public.entries (tournament_id, category_id, status, created_by)
  values (c.tournament_id, p_category, 'solo_pool', me) returning id into e_id;
  insert into public.entry_players (entry_id, tournament_id, division, player_id, level_at_entry)
  values (e_id, c.tournament_id, c.division, me, public.player_level(me, c.division));
  return e_id;
end
$$;

-- Free every player on an entry and close it.
create function public.close_entry(p_entry uuid, p_status public.entry_status)
returns void
language sql security definer set search_path = ''
as $$
  update public.entries set status = p_status, closed_at = now() where id = p_entry;
  update public.entry_players set active = false where entry_id = p_entry;
  update public.partner_requests set status = 'cancelled', responded_at = now()
   where entry_id = p_entry and status = 'pending';
$$;
revoke execute on function public.close_entry(uuid, public.entry_status) from public, anon, authenticated;

create function public.respond_partner_request(p_request uuid, p_accept boolean)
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

  select * into c from public.tournament_categories where id = req.category_id for update;
  select * into t from public.tournaments where id = req.tournament_id;
  label := public.division_label(c.division) || ' ' || public.level_label(c.level);

  if not p_accept then
    update public.partner_requests set status = 'declined', responded_at = now() where id = req.id;
    perform public.close_entry(req.entry_id, 'cancelled');
    perform public.enqueue_email(req.from_player, 'partner_declined', jsonb_build_object(
      'partner', (select full_name from public.players where id = me),
      'tournament', t.name, 'category', label));
    return 'declined';
  end if;

  -- Joining a team replaces my place in the random-teammate pool, if any.
  for other in
    select e.id from public.entries e
    join public.entry_players ep on ep.entry_id = e.id
    where ep.player_id = me and ep.active and e.status = 'solo_pool'
      and ep.tournament_id = req.tournament_id and ep.division = c.division
  loop
    perform public.close_entry(other.id, 'withdrawn');
  end loop;

  -- Re-check everything: ratings or the field may have changed since the invite.
  update public.entry_players set active = false where entry_id = req.entry_id;   -- check inviter fresh
  why := public.team_block_reason(req.category_id, req.from_player, me);
  update public.entry_players set active = true where entry_id = req.entry_id;
  if why is not null then
    raise exception '%', why using errcode = 'P0001';
  end if;

  insert into public.entry_players (entry_id, tournament_id, division, player_id, level_at_entry)
  values (req.entry_id, req.tournament_id, c.division, me, public.player_level(me, c.division));
  update public.entries set status = 'confirmed', confirmed_at = now() where id = req.entry_id;
  update public.partner_requests set status = 'accepted', responded_at = now() where id = req.id;

  -- Any other invitations I had for this division are now moot.
  for other in
    select pr.id, pr.entry_id, pr.from_player from public.partner_requests pr
    where pr.to_player = me and pr.status = 'pending'
      and pr.tournament_id = req.tournament_id
      and (select division from public.tournament_categories where id = pr.category_id) = c.division
  loop
    perform public.close_entry(other.entry_id, 'cancelled');
    perform public.enqueue_email(other.from_player, 'partner_unavailable', jsonb_build_object(
      'partner', (select full_name from public.players where id = me), 'tournament', t.name));
  end loop;

  perform public.enqueue_email(p, 'registration_confirmed', jsonb_build_object(
      'tournament', t.name, 'starts_on', t.starts_on, 'venue', t.venue, 'category', label,
      'team', (select string_agg(pl.full_name, ' & ' order by pl.full_name)
               from public.entry_players ep join public.players pl on pl.id = ep.player_id
               where ep.entry_id = req.entry_id)))
  from unnest(array[req.from_player, me]) as p;
  return 'accepted';
end
$$;

create function public.withdraw_entry(p_entry uuid)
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
  if not public.registration_open(e.tournament_id) then
    raise exception 'Registration has closed — ask the host to withdraw you.' using errcode = 'P0001';
  end if;
  select player_id into mate from public.entry_players
   where entry_id = p_entry and player_id <> me and active;
  perform public.close_entry(p_entry, 'withdrawn');
  if mate is not null then
    perform public.enqueue_email(mate, 'partner_withdrew', jsonb_build_object(
      'partner', (select full_name from public.players where id = me),
      'tournament', (select name from public.tournaments where id = e.tournament_id)));
  end if;
end
$$;

-- Requests past their 48 h: expire and free the inviter (pg_cron, see cron migration).
create function public.expire_partner_requests()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  n int := 0;
begin
  for r in select id, entry_id from public.partner_requests
           where status = 'pending' and expires_at < now() for update skip locked
  loop
    update public.partner_requests set status = 'expired', responded_at = now() where id = r.id;
    perform public.close_entry(r.entry_id, 'cancelled');
    n := n + 1;
  end loop;
  return n;
end
$$;
revoke execute on function public.expire_partner_requests() from public, anon, authenticated;

-- Anonymous visitors may browse; these RPCs need a signed-in user.
revoke execute on function public.complete_profile(text, public.gender, text, text) from public, anon;
revoke execute on function public.search_partners(uuid, text) from public, anon;
revoke execute on function public.register_team(uuid, text) from public, anon;
revoke execute on function public.register_solo(uuid) from public, anon;
revoke execute on function public.respond_partner_request(uuid, boolean) from public, anon;
revoke execute on function public.withdraw_entry(uuid) from public, anon;

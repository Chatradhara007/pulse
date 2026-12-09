-- Food partners: food places have their own PULSE account, menu and UPI ID.
-- Hosts invite them to an event (like a partner request); the place accepts or
-- declines, and accepting opens a stall at that event with the items they chose.
-- The host never touches menus, PINs or payment details.

-- ── tables ───────────────────────────────────────────────────────────────
create table public.food_partners (
  id          uuid primary key default gen_random_uuid(),
  owner_user  uuid not null unique references auth.users (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 60),
  area        text not null default '' check (char_length(area) <= 60),
  cuisines    text[] not null default '{}' check (cardinality(cuisines) <= 8),
  phone       text check (phone is null or phone ~ '^\+?[0-9]{10,13}$'),
  upi_id      text check (upi_id is null or upi_id ~ '^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}$'),
  pay_upi     boolean not null default true,
  pay_counter boolean not null default true,
  verified    boolean not null default false,          -- an admin vouched for them (listed in search)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.food_partner_items (
  id          uuid primary key default gen_random_uuid(),
  partner_id  uuid not null references public.food_partners (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  description text not null default '' check (char_length(description) <= 160),
  section     text not null default 'Menu' check (char_length(btrim(section)) between 1 and 30),
  veg         boolean not null default true,
  price       int not null check (price between 1 and 100000),
  sort        int not null default 0
);
create index food_partner_items_partner on public.food_partner_items (partner_id, sort);

create type public.food_invite_status as enum ('pending', 'accepted', 'declined', 'cancelled', 'expired');

create table public.food_invites (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  partner_id    uuid references public.food_partners (id) on delete set null,
  email         extensions.citext,
  place_name    text not null check (char_length(btrim(place_name)) between 2 and 60),
  whatsapp      text check (whatsapp is null or whatsapp ~ '^\+?[0-9]{10,13}$'),
  note          text not null default '' check (char_length(note) <= 400),
  code          text not null,                       -- in the invite link; lets a new place claim it
  status        public.food_invite_status not null default 'pending',
  reason        text check (reason is null or char_length(reason) <= 200),
  invited_by    uuid references auth.users (id) on delete set null,
  stall_id      uuid references public.food_stalls (id) on delete set null,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  reminded_at   timestamptz,
  responded_at  timestamptz,
  check (partner_id is not null or email is not null)
);
create index food_invites_tournament on public.food_invites (tournament_id, created_at);
create index food_invites_partner on public.food_invites (partner_id) where partner_id is not null;
create index food_invites_email on public.food_invites (email) where email is not null;
create unique index food_invites_one_live_partner on public.food_invites (tournament_id, partner_id)
  where partner_id is not null and status in ('pending', 'accepted');

alter table public.food_stalls
  add column partner_id     uuid references public.food_partners (id) on delete set null,
  add column removed_at     timestamptz,
  add column paused_by_host boolean not null default false;
create unique index food_stalls_one_per_partner on public.food_stalls (tournament_id, partner_id)
  where partner_id is not null and removed_at is null;

alter table public.food_partners enable row level security;
alter table public.food_partner_items enable row level security;
alter table public.food_invites enable row level security;
create policy "partners see their own profile" on public.food_partners for select using (owner_user = auth.uid());
create policy "partners see their own menu" on public.food_partner_items for select
  using (exists (select 1 from public.food_partners p where p.id = partner_id and p.owner_user = auth.uid()));
create policy "hosts see their invites" on public.food_invites for select using (public.hosts_tournament(tournament_id));
revoke insert, update, delete, truncate on public.food_partners, public.food_partner_items, public.food_invites from anon, authenticated;

-- removed stalls disappear from the public menu
drop policy "stalls are public with their tournament" on public.food_stalls;
create policy "stalls are public with their tournament" on public.food_stalls
  for select using (removed_at is null and public.can_see_tournament(tournament_id));
drop policy "menus are public with their stall" on public.food_items;
create policy "menus are public with their stall" on public.food_items
  for select using (exists (select 1 from public.food_stalls s
                            where s.id = stall_id and s.removed_at is null and public.can_see_tournament(s.tournament_id)));
create policy "hosts see removed stalls" on public.food_stalls for select using (public.hosts_tournament(tournament_id));

-- ── helpers ──────────────────────────────────────────────────────────────
create function public.my_food_partner()
returns public.food_partners
language sql stable security definer set search_path = ''
as $$ select * from public.food_partners where owner_user = auth.uid() $$;
revoke execute on function public.my_food_partner() from public, anon;

create function public.user_email(p_user uuid)
returns extensions.citext
language sql stable security definer set search_path = ''
as $$ select u.email::extensions.citext from auth.users u where u.id = p_user $$;
revoke execute on function public.user_email(uuid) from public, anon, authenticated;

-- What both the email and the invite page say about an event.
create function public.food_event_facts(p_tournament uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'tournament_id', t.id, 'tournament', t.name, 'starts_on', t.starts_on, 'ends_on', t.ends_on,
    'venue', coalesce(t.venue, ''), 'status', t.status,
    'host', coalesce((select p.full_name from public.players p where p.user_id = t.host_user limit 1), 'The organiser'),
    'players', (select count(*) * 2 from public.entries e where e.tournament_id = t.id and e.status = 'confirmed'),
    'other_stalls', coalesce((select jsonb_agg(s.name order by s.created_at) from public.food_stalls s
                              where s.tournament_id = t.id and s.removed_at is null), '[]'))
  from public.tournaments t where t.id = p_tournament
$$;
revoke execute on function public.food_event_facts(uuid) from public, anon, authenticated;

-- Invites run 48 hours, and never past the end of the event (India time).
create function public.food_invite_expiry(p_tournament uuid)
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select least(now() + interval '48 hours', ((t.ends_on + 1)::timestamp at time zone 'Asia/Kolkata'))
  from public.tournaments t where t.id = p_tournament
$$;
revoke execute on function public.food_invite_expiry(uuid) from public, anon, authenticated;

create function public.food_send_invite_email(i public.food_invites)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare addr extensions.citext;
begin
  addr := coalesce((select public.user_email(p.owner_user) from public.food_partners p where p.id = i.partner_id), i.email);
  if addr is null then return false; end if;
  insert into public.email_outbox (to_email, template, data)
  values (addr, 'food_invite', public.food_event_facts(i.tournament_id) || jsonb_build_object(
    'invite_id', i.id, 'code', i.code, 'place', i.place_name, 'note', i.note, 'expires_at', i.expires_at));
  return true;
end
$$;
revoke execute on function public.food_send_invite_email(public.food_invites) from public, anon, authenticated;

create function public.food_new_kitchen_secret(p_stall uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  tok text := encode(extensions.gen_random_bytes(18), 'hex');
  rb bytea := extensions.gen_random_bytes(2);
  pin text := lpad(((get_byte(rb, 0) * 256 + get_byte(rb, 1)) % 10000)::text, 4, '0');
begin
  insert into public.food_stall_secrets (stall_id, token_hash, pin_hash)
  values (p_stall, public.food_hash(tok), public.food_hash(p_stall::text || ':' || pin))
  on conflict (stall_id) do update set token_hash = excluded.token_hash, pin_hash = excluded.pin_hash, failed = 0, locked_until = null;
  return jsonb_build_object('token', tok, 'pin', pin);
end
$$;
revoke execute on function public.food_new_kitchen_secret(uuid) from public, anon, authenticated;

-- The kitchen opens two ways: a helper's link + PIN, or the owner signed in
-- (then the "token" is the stall id and no PIN is needed).
create or replace function public.food_kitchen_stall(p_token text, p_pin text, p_soft boolean default false)
returns public.food_stalls
language plpgsql security definer set search_path = ''
as $$
declare
  sec public.food_stall_secrets;
  s public.food_stalls;
begin
  if coalesce(p_token, '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select st.* into s from public.food_stalls st join public.food_partners p on p.id = st.partner_id
     where st.id = p_token::uuid and p.owner_user = auth.uid();
    if s.id is null then
      raise exception 'Sign in with the account that owns this stall.' using errcode = '42501';
    end if;
  else
    select * into sec from public.food_stall_secrets where token_hash = public.food_hash(coalesce(p_token, '')) for update;
    if sec.stall_id is null then
      raise exception 'This kitchen link is not valid any more. Ask the stall owner for the new one.' using errcode = '42501';
    end if;
    if sec.locked_until is not null and sec.locked_until > now() then
      raise exception 'Too many wrong PINs. Try again in a few minutes.' using errcode = '42501';
    end if;
    if sec.pin_hash <> public.food_hash(sec.stall_id::text || ':' || coalesce(p_pin, '')) then
      if p_soft then
        update public.food_stall_secrets
           set failed = failed + 1, locked_until = case when failed + 1 >= 10 then now() + interval '15 minutes' end
         where stall_id = sec.stall_id;
        return null;
      end if;
      raise exception 'Wrong PIN.' using errcode = '42501';
    end if;
    if sec.failed > 0 then
      update public.food_stall_secrets set failed = 0, locked_until = null where stall_id = sec.stall_id;
    end if;
    select * into s from public.food_stalls where id = sec.stall_id;
  end if;
  if s.removed_at is not null then
    raise exception 'The organiser removed this stall from the event.' using errcode = '42501';
  end if;
  if exists (select 1 from public.tournaments where id = s.tournament_id and status in ('submitted', 'cancelled')) then
    raise exception 'This event has finished, so the kitchen screen is closed.' using errcode = '42501';
  end if;
  return s;
end
$$;
revoke execute on function public.food_kitchen_stall(text, text, boolean) from public, anon, authenticated;

-- Opening or pausing from the kitchen also clears a pause the host put on.
create or replace function public.kitchen_set_accepting(p_token text, p_pin text, p_accepting boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare s public.food_stalls;
begin
  s := public.food_kitchen_stall(p_token, p_pin);
  if p_accepting and not exists (select 1 from public.food_items where stall_id = s.id and available) then
    raise exception 'Switch at least one menu item on first.' using errcode = 'P0001';
  end if;
  update public.food_stalls set accepting = p_accepting, paused_by_host = false where id = s.id;
end
$$;

-- ── the food partner ─────────────────────────────────────────────────────
-- Create or update my food place. Returns its id.
create function public.save_food_partner(p_value jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v jsonb := coalesce(p_value, '{}');
  pid uuid;
  phone_clean text := nullif(regexp_replace(coalesce(v ->> 'phone', ''), '[\s\-()]', '', 'g'), '');
  upi text := nullif(btrim(coalesce(v ->> 'upi_id', '')), '');
  pay_upi boolean := coalesce((v ->> 'pay_upi')::boolean, true);
  pay_counter boolean := coalesce((v ->> 'pay_counter')::boolean, true);
  kinds text[];
begin
  if auth.uid() is null or public.current_email() is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(v ->> 'name', ''))) < 2 then
    raise exception 'Enter the name players will see.' using errcode = '22023';
  end if;
  if phone_clean is null or phone_clean !~ '^\+?[0-9]{10,13}$' then
    raise exception 'Enter a phone number we can call about orders (10 digits).' using errcode = '22023';
  end if;
  if upi is not null and upi !~ '^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}$' then
    raise exception 'That UPI ID doesn''t look right. It looks like name@bank.' using errcode = '22023';
  end if;
  if pay_upi and upi is null then
    raise exception 'Add your UPI ID, or turn off "Pay now with UPI".' using errcode = '22023';
  end if;
  if not pay_upi and not pay_counter then
    raise exception 'Choose at least one way to get paid.' using errcode = '22023';
  end if;
  select coalesce(array_agg(btrim(x)) filter (where btrim(x) <> ''), '{}') into kinds
    from jsonb_array_elements_text(coalesce(v -> 'cuisines', '[]')) x;

  insert into public.food_partners (owner_user, name, area, cuisines, phone, upi_id, pay_upi, pay_counter)
  values (auth.uid(), btrim(v ->> 'name'), coalesce(btrim(v ->> 'area'), ''), kinds[1:8], phone_clean, upi, pay_upi, pay_counter)
  on conflict (owner_user) do update set
    name = excluded.name, area = excluded.area, cuisines = excluded.cuisines, phone = excluded.phone,
    upi_id = excluded.upi_id, pay_upi = excluded.pay_upi, pay_counter = excluded.pay_counter, updated_at = now()
  returning id into pid;

  -- invites sent to this email before they had an account are now theirs
  update public.food_invites set partner_id = pid
   where partner_id is null and email = public.current_email() and status = 'pending'
     and not exists (select 1 from public.food_invites o where o.tournament_id = food_invites.tournament_id
                     and o.partner_id = pid and o.status in ('pending', 'accepted'));
  return pid;
end
$$;

-- Replace my saved menu. p_items: [{name, price, section, veg, description}]
create function public.save_food_partner_menu(p_items jsonb)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  me public.food_partners := public.my_food_partner();
  it jsonb;
  i int := 0;
begin
  if me.id is null then raise exception 'Set up your food place first.' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one item.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 150 then raise exception 'That''s more than 150 items.' using errcode = '22023'; end if;
  delete from public.food_partner_items where partner_id = me.id;
  for it in select * from jsonb_array_elements(p_items) loop
    i := i + 1;
    if char_length(btrim(coalesce(it ->> 'name', ''))) < 1 then
      raise exception 'Item % has no name.', i using errcode = '22023';
    end if;
    if coalesce((it ->> 'price')::numeric, 0) < 1 then
      raise exception '% needs a price.', btrim(it ->> 'name') using errcode = '22023';
    end if;
    insert into public.food_partner_items (partner_id, name, description, section, veg, price, sort)
    values (me.id, left(btrim(it ->> 'name'), 60), left(coalesce(btrim(it ->> 'description'), ''), 160),
            left(coalesce(nullif(btrim(it ->> 'section'), ''), 'Menu'), 30), coalesce((it ->> 'veg')::boolean, true),
            round((it ->> 'price')::numeric)::int, i);
  end loop;
  update public.food_partners set updated_at = now() where id = me.id;
  return i;
end
$$;

-- Everything the partner's "My events" page shows.
create function public.partner_dashboard()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare me public.food_partners := public.my_food_partner();
begin
  if me.id is null then return null; end if;
  return jsonb_build_object(
    'partner', to_jsonb(me) - 'owner_user',
    'items', coalesce((select jsonb_agg(to_jsonb(i) - 'partner_id' order by i.sort) from public.food_partner_items i where i.partner_id = me.id), '[]'),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'code', v.code, 'note', v.note, 'expires_at', v.expires_at)
                                          || public.food_event_facts(v.tournament_id) order by v.expires_at)
        from public.food_invites v
        where v.status = 'pending' and v.expires_at > now()
          and (v.partner_id = me.id or (v.partner_id is null and v.email = public.current_email()))), '[]'),
    'stalls', coalesce((select jsonb_agg(jsonb_build_object(
          'id', s.id, 'accepting', s.accepting, 'paused_by_host', s.paused_by_host, 'removed', s.removed_at is not null,
          'items', (select count(*) from public.food_items fi where fi.stall_id = s.id),
          'orders', (select count(*) from public.food_orders o where o.stall_id = s.id and o.status <> 'cancelled'),
          'sales', (select coalesce(sum(o.total), 0) from public.food_orders o where o.stall_id = s.id and o.status <> 'cancelled'),
          'open', (select count(*) from public.food_orders o where o.stall_id = s.id and o.status in ('placed', 'accepted', 'preparing', 'ready')),
          'staff_pin', exists (select 1 from public.food_stall_secrets x where x.stall_id = s.id))
          || public.food_event_facts(s.tournament_id) order by t.starts_on desc)
        from public.food_stalls s join public.tournaments t on t.id = s.tournament_id
        where s.partner_id = me.id), '[]'));
end
$$;

-- A new link + PIN for helpers at my stall (old ones stop working).
create function public.partner_staff_pin(p_stall uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.food_stalls s join public.food_partners p on p.id = s.partner_id
                 where s.id = p_stall and p.owner_user = auth.uid() and s.removed_at is null) then
    raise exception 'That isn''t your stall.' using errcode = '42501';
  end if;
  return public.food_new_kitchen_secret(p_stall);
end
$$;

-- ── invites: what the invite page shows ──────────────────────────────────
create function public.food_invite_view(p_invite uuid, p_code text default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v public.food_invites;
  me public.food_partners := public.my_food_partner();
  st text;
begin
  select * into v from public.food_invites where id = p_invite;
  if v.id is null or not coalesce(v.code = coalesce(p_code, '')
                                   or (me.id is not null and v.partner_id = me.id)
                                   or (v.email is not null and v.email = public.current_email()), false) then
    return null;
  end if;
  st := case when v.status = 'pending' and v.expires_at <= now() then 'expired' else v.status::text end;
  return public.food_event_facts(v.tournament_id) || jsonb_build_object(
    'id', v.id, 'status', st, 'note', v.note, 'place', v.place_name, 'expires_at', v.expires_at, 'reason', v.reason,
    'for_other_partner', v.partner_id is not null and (me.id is null or v.partner_id <> me.id),
    'me', case when me.id is null then null else jsonb_build_object(
      'id', me.id, 'name', me.name, 'upi_id', me.upi_id,
      'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'section', i.section, 'price', i.price, 'veg', i.veg) order by i.sort)
                         from public.food_partner_items i where i.partner_id = me.id), '[]')) end,
    'other_stalls', coalesce((select jsonb_agg(s.name order by s.created_at) from public.food_stalls s
                              where s.tournament_id = v.tournament_id and s.removed_at is null
                                and (me.id is null or s.partner_id is distinct from me.id)), '[]'));
end
$$;

-- Accept (opening a stall with the chosen items) or decline.
create function public.respond_food_invite(
  p_invite uuid, p_code text, p_accept boolean, p_reason text default null,
  p_items uuid[] default null, p_delivery boolean default false, p_delivery_fee int default 0)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v public.food_invites;
  me public.food_partners := public.my_food_partner();
  t public.tournaments;
  sid uuid;
  n int;
  host_addr extensions.citext;
begin
  if auth.uid() is null then raise exception 'Please sign in first.' using errcode = '42501'; end if;
  select * into v from public.food_invites where id = p_invite for update;
  if v.id is null then raise exception 'Invite not found.' using errcode = 'P0001'; end if;
  if v.partner_id is not null then
    if me.id is null or v.partner_id <> me.id then
      raise exception 'This invite was sent to a different food place.' using errcode = '42501';
    end if;
  elsif not coalesce(v.code = coalesce(p_code, '') or v.email = public.current_email(), false) then
    raise exception 'This invite link is incomplete. Open it again from the email.' using errcode = '42501';
  end if;
  if v.status <> 'pending' then raise exception 'This invite was already %.', v.status using errcode = 'P0001'; end if;
  if v.expires_at <= now() then raise exception 'This invite has expired. Ask the organiser to send a new one.' using errcode = 'P0001'; end if;
  select * into t from public.tournaments where id = v.tournament_id;
  if t.status in ('completed', 'submitted', 'cancelled') then
    raise exception 'This event is over.' using errcode = 'P0001';
  end if;

  if not p_accept then
    update public.food_invites
       set status = 'declined', reason = nullif(left(btrim(coalesce(p_reason, '')), 200), ''), responded_at = now(),
           partner_id = coalesce(partner_id, me.id)
     where id = v.id;
  else
    if me.id is null then raise exception 'Set up your food place first.' using errcode = 'P0001'; end if;
    if me.pay_upi and me.upi_id is null then raise exception 'Add your UPI ID first.' using errcode = 'P0001'; end if;
    if exists (select 1 from public.food_stalls where tournament_id = v.tournament_id and partner_id = me.id and removed_at is null) then
      raise exception 'You already have a stall at this event.' using errcode = 'P0001';
    end if;
    select count(*) into n from public.food_partner_items i
     where i.partner_id = me.id and (p_items is null or i.id = any (p_items));
    if n = 0 then raise exception 'Choose at least one item to bring.' using errcode = '22023'; end if;
    if p_delivery and (p_delivery_fee is null or p_delivery_fee not between 0 and 500) then
      raise exception 'Delivery fee must be between ₹0 and ₹500.' using errcode = '22023';
    end if;

    insert into public.food_stalls (tournament_id, partner_id, name, location, upi_id, whatsapp, accepting,
                                    pay_upi, pay_counter, delivery, delivery_fee, sort)
    values (v.tournament_id, me.id, me.name, '', me.upi_id, me.phone, false, me.pay_upi, me.pay_counter,
            coalesce(p_delivery, false), case when p_delivery then coalesce(p_delivery_fee, 0) else 0 end,
            (select count(*) from public.food_stalls where tournament_id = v.tournament_id))
    returning id into sid;
    insert into public.food_items (stall_id, name, description, section, veg, price, sort)
    select sid, i.name, i.description, i.section, i.veg, i.price, i.sort
      from public.food_partner_items i
     where i.partner_id = me.id and (p_items is null or i.id = any (p_items));
    update public.food_invites set status = 'accepted', partner_id = me.id, stall_id = sid, responded_at = now(), reason = null
     where id = v.id;
  end if;

  host_addr := public.user_email(coalesce(v.invited_by, t.host_user));
  if host_addr is not null then
    insert into public.email_outbox (to_email, template, data)
    values (host_addr, 'food_invite_reply', jsonb_build_object(
      'place', coalesce(me.name, v.place_name), 'accepted', p_accept, 'reason', nullif(btrim(coalesce(p_reason, '')), ''),
      'tournament', t.name, 'tournament_id', t.id));
  end if;
  return jsonb_build_object('status', case when p_accept then 'accepted' else 'declined' end, 'stall', sid, 'tournament', t.id);
end
$$;

-- ── the host ─────────────────────────────────────────────────────────────
-- Food places already on PULSE that hosts can invite: verified, or served before.
create function public.search_food_partners(p_query text default '')
returns table (id uuid, name text, area text, cuisines text[], events int, orders int, items int)
language plpgsql stable security definer set search_path = ''
as $$
declare q text := '%' || replace(replace(btrim(coalesce(p_query, '')), '%', ''), '_', '') || '%';
begin
  if not (public.is_host() or public.is_admin()) then
    raise exception 'Only hosts can search food partners.' using errcode = '42501';
  end if;
  return query
    select p.id, p.name, p.area, p.cuisines,
           (select count(distinct s.tournament_id)::int from public.food_stalls s where s.partner_id = p.id),
           (select count(*)::int from public.food_orders o join public.food_stalls s on s.id = o.stall_id
             where s.partner_id = p.id and o.status <> 'cancelled'),
           (select count(*)::int from public.food_partner_items i where i.partner_id = p.id)
      from public.food_partners p
     where (p.verified or exists (select 1 from public.food_stalls s where s.partner_id = p.id))
       and (p.name ilike q or p.area ilike q or array_to_string(p.cuisines, ' ') ilike q)
     order by 5 desc, p.name
     limit 20;
end
$$;

-- Invite a food place: one already on PULSE (p_partner), or anyone by email.
create function public.host_invite_food_partner(
  p_tournament uuid, p_partner uuid default null, p_email text default null,
  p_name text default null, p_whatsapp text default null, p_note text default '')
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tournaments;
  p public.food_partners;
  v public.food_invites;
  addr extensions.citext := nullif(lower(btrim(coalesce(p_email, ''))), '')::extensions.citext;
  wa text := nullif(regexp_replace(coalesce(p_whatsapp, ''), '[\s\-()]', '', 'g'), '');
  sent boolean;
begin
  perform public.require_host_of(p_tournament);
  select * into t from public.tournaments where id = p_tournament;
  if t.status in ('completed', 'submitted', 'cancelled') then
    raise exception 'This event is over.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_note, '')) > 400 then raise exception 'Keep the note under 400 characters.' using errcode = '22023'; end if;
  if wa is not null and wa !~ '^\+?[0-9]{10,13}$' then raise exception 'That WhatsApp number doesn''t look right.' using errcode = '22023'; end if;

  if p_partner is not null then
    select * into p from public.food_partners where id = p_partner;
    if p.id is null then raise exception 'Food partner not found.' using errcode = 'P0001'; end if;
  else
    if addr is null or addr !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'Enter the food place''s email address.' using errcode = '22023';
    end if;
    if char_length(btrim(coalesce(p_name, ''))) < 2 then
      raise exception 'Enter the food place''s name.' using errcode = '22023';
    end if;
    -- already on PULSE under that email? invite their account instead
    select fp.* into p from public.food_partners fp join auth.users u on u.id = fp.owner_user where u.email::extensions.citext = addr;
  end if;

  if p.id is not null and exists (select 1 from public.food_invites where tournament_id = p_tournament and partner_id = p.id and status in ('pending', 'accepted')) then
    raise exception '% already has an invite for this event.', p.name using errcode = 'P0001';
  end if;
  if p.id is null and exists (select 1 from public.food_invites where tournament_id = p_tournament and email = addr and status in ('pending', 'accepted')) then
    raise exception 'That email already has an invite for this event.' using errcode = 'P0001';
  end if;

  insert into public.food_invites (tournament_id, partner_id, email, place_name, whatsapp, note, code, invited_by, expires_at)
  values (p_tournament, p.id, case when p.id is null then addr end, coalesce(p.name, btrim(p_name)), coalesce(wa, p.phone),
          coalesce(btrim(p_note), ''), encode(extensions.gen_random_bytes(12), 'hex'), auth.uid(), public.food_invite_expiry(p_tournament))
  returning * into v;
  sent := public.food_send_invite_email(v);
  perform public.write_audit('host_invite_food_partner', jsonb_build_object('invite', v.id, 'place', v.place_name), '');
  return jsonb_build_object('invite', v.id, 'code', v.code, 'emailed', sent, 'place', v.place_name, 'whatsapp', v.whatsapp);
end
$$;

create function public.host_cancel_food_invite(p_invite uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.food_invites;
begin
  select * into v from public.food_invites where id = p_invite for update;
  if v.id is null then raise exception 'Invite not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(v.tournament_id);
  if v.status <> 'pending' then raise exception 'Only a pending invite can be cancelled.' using errcode = 'P0001'; end if;
  update public.food_invites set status = 'cancelled', responded_at = now() where id = v.id;
end
$$;

-- Email the invite again (at most every 6 hours). Returns the link for WhatsApp.
create function public.host_remind_food_invite(p_invite uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.food_invites;
begin
  select * into v from public.food_invites where id = p_invite for update;
  if v.id is null then raise exception 'Invite not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(v.tournament_id);
  if v.status <> 'pending' or v.expires_at <= now() then raise exception 'This invite is no longer open.' using errcode = 'P0001'; end if;
  if v.reminded_at is not null and v.reminded_at > now() - interval '6 hours' then
    raise exception 'A reminder went out recently. Try WhatsApp instead.' using errcode = 'P0001';
  end if;
  update public.food_invites set reminded_at = now() where id = v.id;
  perform public.food_send_invite_email(v);
  return jsonb_build_object('invite', v.id, 'code', v.code);
end
$$;

-- The share link for an invite (host only), e.g. to send on WhatsApp.
create function public.host_food_invite_code(p_invite uuid)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare v public.food_invites;
begin
  select * into v from public.food_invites where id = p_invite;
  if v.id is null then raise exception 'Invite not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(v.tournament_id);
  return v.code;
end
$$;

create function public.host_remove_food_stall(p_stall uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare s public.food_stalls;
begin
  select * into s from public.food_stalls where id = p_stall for update;
  if s.id is null then raise exception 'Stall not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(s.tournament_id);
  if exists (select 1 from public.food_orders where stall_id = p_stall and status in ('placed', 'accepted', 'preparing', 'ready')) then
    raise exception 'This stall has open orders. Let them finish first.' using errcode = 'P0001';
  end if;
  update public.food_stalls set removed_at = now(), accepting = false where id = p_stall;
  delete from public.food_stall_secrets where stall_id = p_stall;
  perform public.write_audit('host_remove_food_stall', jsonb_build_object('stall', p_stall), '');
end
$$;

-- Emergency stop for every stall at the event; resuming reopens only what the pause closed.
create function public.host_pause_food(p_tournament uuid, p_paused boolean)
returns int
language plpgsql security definer set search_path = ''
as $$
declare n int;
begin
  perform public.require_host_of(p_tournament);
  if p_paused then
    update public.food_stalls set accepting = false, paused_by_host = true
     where tournament_id = p_tournament and removed_at is null and accepting;
  else
    update public.food_stalls set accepting = true, paused_by_host = false
     where tournament_id = p_tournament and removed_at is null and paused_by_host;
  end if;
  get diagnostics n = row_count;
  return n;
end
$$;

-- ── jobs ─────────────────────────────────────────────────────────────────
create function public.expire_food_invites()
returns int
language plpgsql security definer set search_path = ''
as $$
declare n int;
begin
  update public.food_invites set status = 'expired' where status = 'pending' and expires_at <= now();
  get diagnostics n = row_count;
  return n;
end
$$;
revoke execute on function public.expire_food_invites() from public, anon, authenticated;
select cron.schedule('expire-food-invites', '*/15 * * * *', 'select public.expire_food_invites()');

-- ── whoami: food partners get their own menu link ────────────────────────
create or replace function public.whoami()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'signed_in', auth.uid() is not null,
    'email', public.current_email(),
    'player_id', public.current_player_id(),
    'is_host', public.is_host(),
    'is_admin', public.is_admin(),
    'is_food_partner', exists (select 1 from public.food_partners fp where fp.owner_user = auth.uid()),
    'is_scorer', exists (
      select 1 from public.tournament_scorers s
      join public.tournaments t on t.id = s.tournament_id
      where s.email = public.current_email() and t.status in ('closed', 'live')
        and exists (select 1 from public.matches m
                    where m.tournament_id = t.id and m.status in ('scheduled', 'live')
                      and public.scorer_covers(s, m))))
$$;

-- ── permissions ──────────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'save_food_partner(jsonb)', 'save_food_partner_menu(jsonb)', 'partner_dashboard()', 'partner_staff_pin(uuid)',
    'respond_food_invite(uuid,text,boolean,text,uuid[],boolean,int)', 'search_food_partners(text)',
    'host_invite_food_partner(uuid,uuid,text,text,text,text)', 'host_cancel_food_invite(uuid)',
    'host_remind_food_invite(uuid)', 'host_food_invite_code(uuid)', 'host_remove_food_stall(uuid)', 'host_pause_food(uuid,boolean)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  -- the invite page is readable before signing in (with the link's code)
  revoke execute on function public.food_invite_view(uuid, text) from public;
  grant execute on function public.food_invite_view(uuid, text) to anon, authenticated;
end
$$;

-- Food ordering at tournaments (version 1: pay the stall by UPI or at the counter).
--
--   food_stalls   one or more stalls per tournament, set up by the host
--   food_items    the stall's menu (prices in whole rupees)
--   food_orders   orders from players and spectators
--
-- Who can do what
--   * Anyone who can see the tournament sees open stalls and their menus.
--   * Anyone (signed in or not, name + phone) places an order through
--     place_food_order; prices always come from the menu here, never the phone.
--     They track it with the order id + a private code returned once.
--   * The stall works from a private kitchen link + 4-digit PIN (no account);
--     every kitchen call carries both. The host can reset them at any time.
--   * The host manages stalls, menus and sees every order.
-- Payment (v1): a UPI link straight to the stall's UPI ID, or pay at the counter;
-- the stall ticks "paid". A payment gateway replaces this later.

create table public.food_stalls (
  id              uuid primary key default gen_random_uuid(),
  tournament_id   uuid not null references public.tournaments (id) on delete cascade,
  name            text not null check (char_length(btrim(name)) between 2 and 60),
  location        text not null default '' check (char_length(location) <= 80),
  upi_id          text check (upi_id is null or upi_id ~ '^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}$'),
  whatsapp        text check (whatsapp is null or whatsapp ~ '^\+?[0-9]{10,13}$'),
  accepting       boolean not null default false,          -- taking orders right now
  pay_upi         boolean not null default true,
  pay_counter     boolean not null default true,
  delivery        boolean not null default false,          -- runners bring orders to courts
  delivery_fee    int not null default 0 check (delivery_fee between 0 and 500),
  sort            int not null default 0,
  created_at      timestamptz not null default now()
);
create index food_stalls_tournament on public.food_stalls (tournament_id);

-- kept apart so no select policy can ever expose them
create table public.food_stall_secrets (
  stall_id        uuid primary key references public.food_stalls (id) on delete cascade,
  token_hash      text not null,
  pin_hash        text not null,
  failed          int not null default 0,
  locked_until    timestamptz
);

create table public.food_items (
  id          uuid primary key default gen_random_uuid(),
  stall_id    uuid not null references public.food_stalls (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  description text not null default '' check (char_length(description) <= 160),
  section     text not null default 'Menu' check (char_length(btrim(section)) between 1 and 30),
  veg         boolean not null default true,
  price       int not null check (price between 0 and 100000),
  available   boolean not null default true,
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);
create index food_items_stall on public.food_items (stall_id, sort);

create type public.food_order_status as enum ('placed', 'accepted', 'preparing', 'ready', 'done', 'cancelled');

create table public.food_orders (
  id            uuid primary key default gen_random_uuid(),
  stall_id      uuid not null references public.food_stalls (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  number        int not null,                              -- shown as A1, A2 … per stall
  code          text not null,                             -- private tracking code for the customer
  user_id       uuid references auth.users (id),
  name          text not null check (char_length(btrim(name)) between 2 and 60),
  phone         text not null check (phone ~ '^\+?[0-9]{10,13}$'),
  items         jsonb not null,                            -- [{item, name, price, qty, veg}]
  note          text not null default '' check (char_length(note) <= 200),
  fulfilment    text not null check (fulfilment in ('pickup', 'court')),
  court         text check (court is null or char_length(court) <= 30),
  pay_mode      text not null check (pay_mode in ('upi', 'counter')),
  subtotal      int not null,
  delivery_fee  int not null default 0,
  total         int not null,
  paid          boolean not null default false,
  status        public.food_order_status not null default 'placed',
  times         jsonb not null default '{}',               -- status -> when it was reached
  cancel_reason text,
  created_at    timestamptz not null default now(),
  unique (stall_id, number)
);
create index food_orders_stall_status on public.food_orders (stall_id, status, created_at);

alter table public.food_stalls enable row level security;
alter table public.food_stall_secrets enable row level security;
alter table public.food_items enable row level security;
alter table public.food_orders enable row level security;

create policy "stalls are public with their tournament" on public.food_stalls
  for select using (public.can_see_tournament(tournament_id));
create policy "menus are public with their stall" on public.food_items
  for select using (exists (select 1 from public.food_stalls s where s.id = stall_id and public.can_see_tournament(s.tournament_id)));
create policy "hosts see their orders" on public.food_orders
  for select using (public.hosts_tournament(tournament_id));
-- secrets: no policy at all = nobody reads them through the API
revoke insert, update, delete, truncate on public.food_stalls, public.food_items, public.food_orders from anon, authenticated;
revoke all on public.food_stall_secrets from anon, authenticated;

-- ── helpers ──────────────────────────────────────────────────────────────
create function public.food_hash(p text)
returns text language sql immutable set search_path = ''
as $$ select encode(extensions.digest(p, 'sha256'), 'hex') $$;
revoke execute on function public.food_hash(text) from public, anon, authenticated;

-- The stall behind a kitchen link + PIN, or an error. The sign-in call (p_soft) counts wrong
-- PINs and returns null instead of raising, so the count is kept; 10 wrong in a row lock the
-- link for 15 minutes. (The link itself is a long random secret; the PIN is a second lock.)
create function public.food_kitchen_stall(p_token text, p_pin text, p_soft boolean default false)
returns public.food_stalls
language plpgsql security definer set search_path = ''
as $$
declare
  sec public.food_stall_secrets;
  s public.food_stalls;
begin
  select * into sec from public.food_stall_secrets where token_hash = public.food_hash(coalesce(p_token, '')) for update;
  if sec.stall_id is null then
    raise exception 'This kitchen link is not valid any more. Ask the host for the new one.' using errcode = '42501';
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
  if exists (select 1 from public.tournaments where id = s.tournament_id and status in ('submitted', 'cancelled')) then
    raise exception 'This event has finished, so the kitchen screen is closed.' using errcode = '42501';
  end if;
  return s;
end
$$;
revoke execute on function public.food_kitchen_stall(text, text, boolean) from public, anon, authenticated;

-- ── host ─────────────────────────────────────────────────────────────────
-- Create (p_stall null) or update a stall. Returns its id.
create function public.host_save_food_stall(p_tournament uuid, p_stall uuid, p_value jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  sid uuid := p_stall;
  v jsonb := coalesce(p_value, '{}');
begin
  perform public.require_host_of(p_tournament);
  if sid is null then
    insert into public.food_stalls (tournament_id, name, location, upi_id, whatsapp, accepting, pay_upi, pay_counter, delivery, delivery_fee)
    values (p_tournament, btrim(v ->> 'name'), coalesce(btrim(v ->> 'location'), ''), nullif(btrim(v ->> 'upi_id'), ''),
            nullif(regexp_replace(coalesce(v ->> 'whatsapp', ''), '[\s\-()]', '', 'g'), ''),
            coalesce((v ->> 'accepting')::boolean, false), coalesce((v ->> 'pay_upi')::boolean, true),
            coalesce((v ->> 'pay_counter')::boolean, true), coalesce((v ->> 'delivery')::boolean, false),
            coalesce((v ->> 'delivery_fee')::int, 0))
    returning id into sid;
  else
    if not exists (select 1 from public.food_stalls where id = sid and tournament_id = p_tournament) then
      raise exception 'Stall not found.' using errcode = 'P0001';
    end if;
    update public.food_stalls set
      name = coalesce(btrim(v ->> 'name'), name),
      location = coalesce(btrim(v ->> 'location'), location),
      upi_id = case when v ? 'upi_id' then nullif(btrim(v ->> 'upi_id'), '') else upi_id end,
      whatsapp = case when v ? 'whatsapp' then nullif(regexp_replace(coalesce(v ->> 'whatsapp', ''), '[\s\-()]', '', 'g'), '') else whatsapp end,
      accepting = coalesce((v ->> 'accepting')::boolean, accepting),
      pay_upi = coalesce((v ->> 'pay_upi')::boolean, pay_upi),
      pay_counter = coalesce((v ->> 'pay_counter')::boolean, pay_counter),
      delivery = coalesce((v ->> 'delivery')::boolean, delivery),
      delivery_fee = coalesce((v ->> 'delivery_fee')::int, delivery_fee)
    where id = sid;
  end if;
  if exists (select 1 from public.food_stalls where id = sid and pay_upi and upi_id is null) then
    raise exception 'Add the stall''s UPI ID, or turn off "Pay now with UPI".' using errcode = '22023';
  end if;
  if exists (select 1 from public.food_stalls where id = sid and not pay_upi and not pay_counter) then
    raise exception 'Choose at least one way to pay.' using errcode = '22023';
  end if;
  return sid;
end
$$;

create function public.host_delete_food_stall(p_stall uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare s public.food_stalls;
begin
  select * into s from public.food_stalls where id = p_stall;
  if s.id is null then raise exception 'Stall not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(s.tournament_id);
  if exists (select 1 from public.food_orders where stall_id = p_stall and status not in ('done', 'cancelled')) then
    raise exception 'This stall has open orders. Finish or cancel them first.' using errcode = 'P0001';
  end if;
  delete from public.food_stalls where id = p_stall;
end
$$;

-- Create (p_item null) or update a menu item.
create function public.host_save_food_item(p_stall uuid, p_item uuid, p_value jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  s public.food_stalls;
  iid uuid := p_item;
  v jsonb := coalesce(p_value, '{}');
begin
  select * into s from public.food_stalls where id = p_stall;
  if s.id is null then raise exception 'Stall not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(s.tournament_id);
  if iid is null then
    insert into public.food_items (stall_id, name, description, section, veg, price, available, sort)
    values (p_stall, btrim(v ->> 'name'), coalesce(btrim(v ->> 'description'), ''), coalesce(nullif(btrim(v ->> 'section'), ''), 'Menu'),
            coalesce((v ->> 'veg')::boolean, true), (v ->> 'price')::int, coalesce((v ->> 'available')::boolean, true),
            coalesce((v ->> 'sort')::int, (select coalesce(max(sort), 0) + 1 from public.food_items where stall_id = p_stall)))
    returning id into iid;
  else
    update public.food_items set
      name = coalesce(btrim(v ->> 'name'), name),
      description = coalesce(btrim(v ->> 'description'), description),
      section = coalesce(nullif(btrim(v ->> 'section'), ''), section),
      veg = coalesce((v ->> 'veg')::boolean, veg),
      price = coalesce((v ->> 'price')::int, price),
      available = coalesce((v ->> 'available')::boolean, available),
      sort = coalesce((v ->> 'sort')::int, sort)
    where id = iid and stall_id = p_stall;
    if not found then raise exception 'Menu item not found.' using errcode = 'P0001'; end if;
  end if;
  return iid;
end
$$;

create function public.host_delete_food_item(p_item uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare tid uuid;
begin
  select s.tournament_id into tid from public.food_items i join public.food_stalls s on s.id = i.stall_id where i.id = p_item;
  if tid is null then raise exception 'Menu item not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(tid);
  delete from public.food_items where id = p_item;            -- past orders keep their own copy of the item
end
$$;

-- New kitchen link + PIN (shown to the host once). Old devices stop working.
create function public.host_reset_kitchen(p_stall uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.food_stalls;
  tok text := encode(extensions.gen_random_bytes(18), 'hex');
  rb bytea := extensions.gen_random_bytes(2);
  pin text := lpad(((get_byte(rb, 0) * 256 + get_byte(rb, 1)) % 10000)::text, 4, '0');
begin
  select * into s from public.food_stalls where id = p_stall;
  if s.id is null then raise exception 'Stall not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(s.tournament_id);
  insert into public.food_stall_secrets (stall_id, token_hash, pin_hash)
  values (p_stall, public.food_hash(tok), public.food_hash(p_stall::text || ':' || pin))
  on conflict (stall_id) do update set token_hash = excluded.token_hash, pin_hash = excluded.pin_hash, failed = 0, locked_until = null;
  perform public.write_audit('host_reset_kitchen', jsonb_build_object('stall', p_stall), '');
  return jsonb_build_object('token', tok, 'pin', pin);
end
$$;

-- ── customers ────────────────────────────────────────────────────────────
-- p_items: [{"item": "<uuid>", "qty": 2}, …]. Returns what the order page needs.
create function public.place_food_order(
  p_stall uuid, p_items jsonb, p_name text, p_phone text, p_fulfilment text,
  p_court text default null, p_pay text default 'counter', p_note text default '')
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.food_stalls;
  t public.tournaments;
  line jsonb;
  it public.food_items;
  q int;
  lines jsonb := '[]';
  sub int := 0;
  fee int := 0;
  n int;
  oid uuid;
  cd text := encode(extensions.gen_random_bytes(9), 'hex');
  phone_clean text := regexp_replace(coalesce(p_phone, ''), '[\s\-()]', '', 'g');
begin
  select * into s from public.food_stalls where id = p_stall for update;      -- one order number at a time
  if s.id is null then raise exception 'This stall is not available.' using errcode = 'P0001'; end if;
  select * into t from public.tournaments where id = s.tournament_id;
  if not public.can_see_tournament(t.id) or t.status in ('submitted', 'cancelled', 'completed') then
    raise exception 'Food ordering is closed for this event.' using errcode = 'P0001';
  end if;
  if not s.accepting then raise exception '% is not taking orders right now.', s.name using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Please enter your name.' using errcode = '22023'; end if;
  if phone_clean !~ '^\+?[0-9]{10,13}$' then raise exception 'Please enter a valid phone number.' using errcode = '22023'; end if;
  if p_fulfilment not in ('pickup', 'court') then raise exception 'Choose pickup or delivery.' using errcode = '22023'; end if;
  if p_fulfilment = 'court' and not s.delivery then raise exception 'This stall doesn''t deliver to courts; choose pickup.' using errcode = '22023'; end if;
  if p_fulfilment = 'court' and coalesce(btrim(p_court), '') = '' then raise exception 'Choose the court to deliver to.' using errcode = '22023'; end if;
  if p_pay not in ('upi', 'counter') or (p_pay = 'upi' and not s.pay_upi) or (p_pay = 'counter' and not s.pay_counter) then
    raise exception 'That way to pay isn''t available at this stall.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your cart is empty.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 30 then raise exception 'That''s a lot of different items; split the order.' using errcode = '22023'; end if;

  for line in select * from jsonb_array_elements(p_items) loop
    q := coalesce((line ->> 'qty')::int, 0);
    if q < 1 or q > 20 then raise exception 'Quantities must be between 1 and 20.' using errcode = '22023'; end if;
    select * into it from public.food_items where id = (line ->> 'item')::uuid and stall_id = p_stall;
    if it.id is null then raise exception 'An item in your cart is no longer on the menu.' using errcode = 'P0001'; end if;
    if not it.available then raise exception '% just sold out. Remove it and order again.', it.name using errcode = 'P0001'; end if;
    lines := lines || jsonb_build_array(jsonb_build_object('item', it.id, 'name', it.name, 'price', it.price, 'qty', q, 'veg', it.veg));
    sub := sub + it.price * q;
  end loop;
  if p_fulfilment = 'court' then fee := s.delivery_fee; end if;

  select coalesce(max(number), 0) + 1 into n from public.food_orders where stall_id = p_stall;
  insert into public.food_orders (stall_id, tournament_id, number, code, user_id, name, phone, items, note,
                                  fulfilment, court, pay_mode, subtotal, delivery_fee, total, times)
  values (p_stall, s.tournament_id, n, cd, auth.uid(), btrim(p_name), phone_clean, lines, coalesce(btrim(p_note), ''),
          p_fulfilment, case when p_fulfilment = 'court' then btrim(p_court) end, p_pay, sub, fee, sub + fee,
          jsonb_build_object('placed', now()))
  returning id into oid;
  return jsonb_build_object('order', oid, 'code', cd, 'number', n, 'total', sub + fee,
                            'upi_id', case when p_pay = 'upi' then s.upi_id end, 'stall', s.name);
end
$$;

-- What the customer's order page shows (needs the private code).
create function public.food_order_status(p_order uuid, p_code text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'number', o.number, 'status', o.status, 'times', o.times, 'items', o.items, 'note', o.note,
    'fulfilment', o.fulfilment, 'court', o.court, 'pay_mode', o.pay_mode, 'paid', o.paid,
    'subtotal', o.subtotal, 'delivery_fee', o.delivery_fee, 'total', o.total, 'name', o.name,
    'cancel_reason', o.cancel_reason, 'created_at', o.created_at,
    'stall', jsonb_build_object('name', s.name, 'location', s.location, 'upi_id', s.upi_id),
    'tournament', jsonb_build_object('id', t.id, 'name', t.name))
  from public.food_orders o
  join public.food_stalls s on s.id = o.stall_id
  join public.tournaments t on t.id = o.tournament_id
  where o.id = p_order and o.code = p_code
$$;

-- The customer can cancel until the kitchen accepts it.
create function public.cancel_food_order(p_order uuid, p_code text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.food_orders set status = 'cancelled', cancel_reason = 'Cancelled by the customer',
         times = times || jsonb_build_object('cancelled', now())
   where id = p_order and code = p_code and status = 'placed';
  if not found then
    raise exception 'The kitchen has already started this order. Ask at the stall.' using errcode = 'P0001';
  end if;
end
$$;

-- ── kitchen (link + PIN) ─────────────────────────────────────────────────
create function public.kitchen_board(p_token text, p_pin text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare s public.food_stalls;
begin
  s := public.food_kitchen_stall(p_token, p_pin, true);
  if s.id is null then
    return jsonb_build_object('error', 'Wrong PIN.');
  end if;
  return jsonb_build_object(
    'stall', to_jsonb(s) - 'tournament_id',
    'tournament', (select jsonb_build_object('id', t.id, 'name', t.name) from public.tournaments t where t.id = s.tournament_id),
    'orders', coalesce((select jsonb_agg(jsonb_build_object(
        'id', o.id, 'number', o.number, 'name', o.name, 'phone', o.phone, 'items', o.items, 'note', o.note,
        'fulfilment', o.fulfilment, 'court', o.court, 'pay_mode', o.pay_mode, 'paid', o.paid, 'total', o.total,
        'status', o.status, 'created_at', o.created_at, 'times', o.times) order by o.created_at)
      from public.food_orders o
      where o.stall_id = s.id and (o.status not in ('done', 'cancelled') or o.created_at > now() - interval '30 minutes')), '[]'),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'section', i.section, 'available', i.available)
        order by i.sort, i.name) from public.food_items i where i.stall_id = s.id), '[]'),
    'today', (select jsonb_build_object('orders', count(*), 'sales', coalesce(sum(total), 0))
              from public.food_orders o where o.stall_id = s.id and o.status <> 'cancelled'
                and o.created_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'));
end
$$;

create function public.kitchen_set_status(p_token text, p_pin text, p_order uuid, p_status public.food_order_status, p_reason text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  s public.food_stalls;
  o public.food_orders;
  ord constant text[] := array['placed', 'accepted', 'preparing', 'ready', 'done'];
begin
  s := public.food_kitchen_stall(p_token, p_pin);
  select * into o from public.food_orders where id = p_order and stall_id = s.id for update;
  if o.id is null then raise exception 'Order not found.' using errcode = 'P0001'; end if;
  if o.status in ('done', 'cancelled') and p_status <> o.status then
    raise exception 'This order is already closed.' using errcode = 'P0001';
  end if;
  if p_status = 'cancelled' and coalesce(btrim(p_reason), '') = '' then
    raise exception 'Say why (sold out, closing…). The customer sees it.' using errcode = '22023';
  end if;
  if p_status <> 'cancelled' and array_position(ord, p_status::text) < array_position(ord, o.status::text) - 1 then
    raise exception 'An order can only step back one stage.' using errcode = 'P0001';
  end if;
  update public.food_orders
     set status = p_status, cancel_reason = case when p_status = 'cancelled' then btrim(p_reason) end,
         times = times || jsonb_build_object(p_status::text, now())
   where id = p_order;
end
$$;

create function public.kitchen_set_paid(p_token text, p_pin text, p_order uuid, p_paid boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare s public.food_stalls;
begin
  s := public.food_kitchen_stall(p_token, p_pin);
  update public.food_orders set paid = p_paid where id = p_order and stall_id = s.id;
  if not found then raise exception 'Order not found.' using errcode = 'P0001'; end if;
end
$$;

create function public.kitchen_set_available(p_token text, p_pin text, p_item uuid, p_available boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare s public.food_stalls;
begin
  s := public.food_kitchen_stall(p_token, p_pin);
  update public.food_items set available = p_available where id = p_item and stall_id = s.id;
  if not found then raise exception 'Menu item not found.' using errcode = 'P0001'; end if;
end
$$;

create function public.kitchen_set_accepting(p_token text, p_pin text, p_accepting boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare s public.food_stalls;
begin
  s := public.food_kitchen_stall(p_token, p_pin);
  update public.food_stalls set accepting = p_accepting where id = s.id;
end
$$;

-- ── permissions ──────────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'host_save_food_stall(uuid,uuid,jsonb)', 'host_delete_food_stall(uuid)', 'host_save_food_item(uuid,uuid,jsonb)',
    'host_delete_food_item(uuid)', 'host_reset_kitchen(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array[
    'place_food_order(uuid,jsonb,text,text,text,text,text,text)', 'food_order_status(uuid,text)', 'cancel_food_order(uuid,text)',
    'kitchen_board(text,text)', 'kitchen_set_status(text,text,uuid,public.food_order_status,text)',
    'kitchen_set_paid(text,text,uuid,boolean)', 'kitchen_set_available(text,text,uuid,boolean)', 'kitchen_set_accepting(text,text,boolean)'] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end
$$;

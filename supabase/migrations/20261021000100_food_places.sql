-- A directory of food places NOT yet on PULSE (e.g. a Google Maps list), so a host
-- can find a café near the venue and invite it in one tap, by email when we have
-- one and by WhatsApp otherwise. Nothing here is shown to players, and nothing
-- here says a place is "on PULSE": a place joins only when its owner opens the
-- invite and sets up their menu (food_partners).
--
--   food_places                  the directory; hosts and admins only, through RPCs
--   food_invites.place_id        which directory entry an invite came from
--   food_invites check           an invite may now carry only a WhatsApp number
--   search_food_places()         host search, nearest-looking matches first
--   host_invite_food_place()     invite one entry; returns the code for the WhatsApp link

create table public.food_places (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 2 and 60),
  category    text not null default '' check (char_length(category) <= 60),
  area        text not null default '' check (char_length(area) <= 60),
  address     text not null default '' check (char_length(address) <= 300),
  phone       text check (phone is null or phone ~ '^\+?[0-9]{10,13}$'),
  email       extensions.citext,
  website     text check (website is null or char_length(website) <= 300),
  rating      numeric(2, 1),
  reviews     int,
  lat         double precision,
  lng         double precision,
  maps_url    text check (maps_url is null or char_length(maps_url) <= 600),
  source      text not null default '',
  partner_id  uuid references public.food_partners (id) on delete set null,   -- set when the place joins
  hidden      boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (name, address)
);
create index food_places_name_trgm on public.food_places using gin (name extensions.gin_trgm_ops);
alter table public.food_places enable row level security;
-- no select policy: contact details stay behind the host RPCs
revoke all on public.food_places from anon, authenticated;

alter table public.food_invites add column place_id uuid references public.food_places (id) on delete set null;
alter table public.food_invites drop constraint if exists food_invites_check;
alter table public.food_invites add constraint food_invites_check
  check (partner_id is not null or email is not null or whatsapp is not null);
create unique index food_invites_one_live_place on public.food_invites (tournament_id, place_id)
  where place_id is not null and status in ('pending', 'accepted');

-- When a directory place accepts, remember which partner it became.
create or replace function public.food_places_link_partner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.place_id is not null and new.partner_id is not null and new.status = 'accepted' then
    update public.food_places set partner_id = new.partner_id where id = new.place_id and partner_id is null;
  end if;
  return new;
end $$;
create trigger food_invites_link_place after update of status, partner_id on public.food_invites
  for each row execute function public.food_places_link_partner();

create function public.search_food_places(p_tournament uuid, p_query text default '')
returns table (id uuid, name text, category text, area text, rating numeric, reviews int,
               has_email boolean, has_phone boolean, maps_url text, invited boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare q text := '%' || replace(replace(btrim(coalesce(p_query, '')), '%', ''), '_', '') || '%';
begin
  perform public.require_host_of(p_tournament);
  return query
    select f.id, f.name, f.category, f.area, f.rating, f.reviews,
           f.email is not null, f.phone is not null, f.maps_url,
           exists (select 1 from public.food_invites i where i.tournament_id = p_tournament and i.place_id = f.id
                   and i.status in ('pending', 'accepted'))
      from public.food_places f
     where not f.hidden and f.partner_id is null
       and (f.email is not null or f.phone is not null)
       and (f.name ilike q or f.category ilike q or f.area ilike q)
     order by (f.name ilike q) desc, f.reviews desc nulls last, f.name
     limit 25;
end
$$;

create function public.host_invite_food_place(p_tournament uuid, p_place uuid, p_note text default '')
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tournaments;
  f public.food_places;
  v public.food_invites;
  sent boolean := false;
begin
  perform public.require_host_of(p_tournament);
  select * into t from public.tournaments where id = p_tournament;
  if t.status in ('completed', 'submitted', 'cancelled') then
    raise exception 'This event is over.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_note, '')) > 400 then raise exception 'Keep the note under 400 characters.' using errcode = '22023'; end if;
  select * into f from public.food_places where id = p_place and not hidden;
  if f.id is null then raise exception 'That place is not in the directory.' using errcode = 'P0001'; end if;
  if f.partner_id is not null then
    -- it joined since: invite the account instead
    return public.host_invite_food_partner(p_tournament, f.partner_id, null, null, null, p_note);
  end if;
  if f.email is null and f.phone is null then
    raise exception 'No email or phone for % yet.', f.name using errcode = 'P0001';
  end if;
  if exists (select 1 from public.food_invites where tournament_id = p_tournament and status in ('pending', 'accepted')
             and (place_id = f.id or (f.email is not null and email = f.email))) then
    raise exception '% already has an invite for this event.', f.name using errcode = 'P0001';
  end if;

  insert into public.food_invites (tournament_id, place_id, email, place_name, whatsapp, note, code, invited_by, expires_at)
  values (p_tournament, f.id, f.email, f.name, f.phone, coalesce(btrim(p_note), ''),
          encode(extensions.gen_random_bytes(12), 'hex'), auth.uid(), public.food_invite_expiry(p_tournament))
  returning * into v;
  if v.email is not null then sent := public.food_send_invite_email(v); end if;
  perform public.write_audit('host_invite_food_place', jsonb_build_object('invite', v.id, 'place', v.place_name), '');
  return jsonb_build_object('invite', v.id, 'code', v.code, 'emailed', sent, 'place', v.place_name, 'whatsapp', v.whatsapp);
end
$$;

revoke execute on function public.search_food_places(uuid, text), public.host_invite_food_place(uuid, uuid, text) from public, anon;
grant execute on function public.search_food_places(uuid, text), public.host_invite_food_place(uuid, uuid, text) to authenticated;

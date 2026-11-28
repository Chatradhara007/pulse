-- Brands a host can invite in one tap from Brands & sponsors (picking one fills the
-- invite form). Hosts and admins only, through search_brand_directory: the public
-- never sees this list. Contacts are the brands' own published channels.
create table public.brand_directory (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (char_length(btrim(name)) between 2 and 60),
  category    text not null default '' check (char_length(category) <= 60),
  website     text check (website is null or website ~* '^https?://'),
  email       extensions.citext,
  whatsapp    text check (whatsapp is null or whatsapp ~ '^\+?[0-9]{10,13}$'),   -- a number that takes WhatsApp
  phone       text not null default '' check (char_length(phone) <= 40),           -- as published, for a call
  contact_note text not null default '' check (char_length(contact_note) <= 200), -- what this channel is for
  source_url  text,
  hidden      boolean not null default false,
  created_at  timestamptz not null default now()
);
alter table public.brand_directory enable row level security;
revoke all on public.brand_directory from anon, authenticated;

create function public.search_brand_directory(p_tournament uuid, p_query text default '')
returns table (id uuid, name text, category text, website text, email text, whatsapp text, phone text,
               contact_note text, invited boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare q text := '%' || replace(replace(btrim(coalesce(p_query, '')), '%', ''), '_', '') || '%';
begin
  perform public.require_host_of(p_tournament, true);
  return query
    select b.id, b.name, b.category, b.website, b.email::text, b.whatsapp, b.phone, b.contact_note,
           exists (select 1 from public.tournament_sponsors s where s.tournament_id = p_tournament
                   and s.status in ('pending', 'accepted') and lower(s.brand_name) = lower(b.name))
      from public.brand_directory b
     where not b.hidden and (b.name ilike q or b.category ilike q)
     order by b.name
     limit 30;
end
$$;
revoke execute on function public.search_brand_directory(uuid, text) from public, anon;
grant execute on function public.search_brand_directory(uuid, text) to authenticated;

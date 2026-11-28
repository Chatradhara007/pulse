-- Brands & sponsors for a tournament.
--
-- The host invites a brand (email and/or WhatsApp) with what they're asking for:
-- title sponsor, partner, prizes, product, or a stall. The brand opens the link,
-- no account needed (the code in the link is the key), and accepts with its
-- name, logo link, website and what it will give, or declines with a reason.
-- Accepted brands show on the public tournament page under "Supported by".
-- The host can also add a sponsor already agreed offline, reorder and remove.
--
-- Contact details (email, WhatsApp, the brand's offer, amounts) stay private to
-- the host: the public sees only name, tier, logo, website, and only once accepted.

create table public.tournament_sponsors (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  brand_name    text not null check (char_length(btrim(brand_name)) between 2 and 60),
  tier          text not null default 'partner'
                check (tier in ('title', 'partner', 'prizes', 'product', 'stall', 'media')),
  email         extensions.citext,
  whatsapp      text check (whatsapp is null or whatsapp ~ '^\+?[0-9]{10,13}$'),
  ask           text not null default '' check (char_length(ask) <= 600),     -- host's pitch
  offer         text not null default '' check (char_length(offer) <= 600),   -- what the brand will give (private)
  amount        int check (amount is null or amount between 0 and 100000000), -- rupees, private
  logo_url      text check (logo_url is null or (logo_url ~* '^https://' and char_length(logo_url) <= 500)),
  website       text check (website is null or (website ~* '^https?://' and char_length(website) <= 300)),
  tagline       text not null default '' check (char_length(tagline) <= 80),   -- shown publicly
  status        text not null default 'pending'
                check (status in ('pending', 'accepted', 'declined', 'cancelled', 'expired', 'removed')),
  reason        text check (reason is null or char_length(reason) <= 200),
  code          text not null default encode(extensions.gen_random_bytes(12), 'hex'),
  invited_by    uuid references auth.users (id) on delete set null,
  sort          int not null default 0,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz,
  responded_at  timestamptz
);
create index tournament_sponsors_tournament on public.tournament_sponsors (tournament_id, sort, created_at);
create unique index tournament_sponsors_one_live_email on public.tournament_sponsors (tournament_id, email)
  where email is not null and status in ('pending', 'accepted');

alter table public.tournament_sponsors enable row level security;
revoke all on public.tournament_sponsors from anon, authenticated;
-- public columns only, and only accepted brands (or everything for the host)
grant select (id, tournament_id, brand_name, tier, logo_url, website, tagline, status, sort, created_at)
  on public.tournament_sponsors to anon, authenticated;
create policy "accepted sponsors are public" on public.tournament_sponsors for select
  using ((status = 'accepted' and public.can_see_tournament(tournament_id)) or public.hosts_tournament(tournament_id));

create function public.sponsor_tier_label(p_tier text) returns text language sql immutable as $$
  select case p_tier when 'title' then 'Title sponsor' when 'partner' then 'Official partner' when 'prizes' then 'Prize sponsor'
                     when 'product' then 'Product partner' when 'stall' then 'Brand stall' when 'media' then 'Media partner' else 'Partner' end
$$;

-- Everything the host's Brands tab needs, contact details included.
create function public.host_sponsors(p_tournament uuid)
returns setof public.tournament_sponsors
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_host_of(p_tournament, true);
  update public.tournament_sponsors set status = 'expired'
   where tournament_id = p_tournament and status = 'pending' and expires_at is not null and expires_at <= now();
  return query select * from public.tournament_sponsors where tournament_id = p_tournament
                order by case status when 'accepted' then 0 when 'pending' then 1 else 2 end, sort, created_at desc;
end
$$;

create function public.host_invite_brand(
  p_tournament uuid, p_name text, p_tier text default 'partner', p_email text default null,
  p_whatsapp text default null, p_ask text default '')
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tournaments;
  v public.tournament_sponsors;
  addr extensions.citext := nullif(lower(btrim(coalesce(p_email, ''))), '')::extensions.citext;
  wa text := nullif(regexp_replace(coalesce(p_whatsapp, ''), '[\s\-()]', '', 'g'), '');
  sent boolean := false;
begin
  perform public.require_host_of(p_tournament);
  select * into t from public.tournaments where id = p_tournament;
  if t.status in ('submitted', 'cancelled') then raise exception 'This event is over.' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the brand''s name.' using errcode = '22023'; end if;
  if addr is not null and addr !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That email doesn''t look right.' using errcode = '22023'; end if;
  if wa is not null and wa ~ '^[0-9]{10}$' then wa := '+91' || wa; end if;
  if wa is not null and wa !~ '^\+?[0-9]{10,13}$' then raise exception 'That WhatsApp number doesn''t look right.' using errcode = '22023'; end if;
  if addr is null and wa is null then raise exception 'Add an email or a WhatsApp number so the brand gets the invite.' using errcode = '22023'; end if;
  if coalesce(p_tier, '') not in ('title', 'partner', 'prizes', 'product', 'stall', 'media') then
    raise exception 'Pick what you''re asking for.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_ask, '')) > 600 then raise exception 'Keep the message under 600 characters.' using errcode = '22023'; end if;
  if addr is not null and exists (select 1 from public.tournament_sponsors where tournament_id = p_tournament and email = addr and status in ('pending', 'accepted')) then
    raise exception 'That email already has an invite for this event.' using errcode = 'P0001';
  end if;

  insert into public.tournament_sponsors (tournament_id, brand_name, tier, email, whatsapp, ask, invited_by, expires_at, sort)
  values (p_tournament, btrim(p_name), p_tier, addr, wa, btrim(coalesce(p_ask, '')), auth.uid(),
          least(now() + interval '7 days', ((t.ends_on + 1)::timestamp at time zone 'Asia/Kolkata')),
          (select count(*) from public.tournament_sponsors where tournament_id = p_tournament))
  returning * into v;
  if addr is not null then
    insert into public.email_outbox (to_email, template, data)
    values (addr, 'brand_invite', public.food_event_facts(p_tournament) || jsonb_build_object(
      'invite_id', v.id, 'code', v.code, 'brand', v.brand_name, 'tier', public.sponsor_tier_label(v.tier),
      'ask', v.ask, 'expires_at', v.expires_at));
    sent := true;
  end if;
  perform public.write_audit('host_invite_brand', jsonb_build_object('sponsor', v.id, 'brand', v.brand_name), '');
  return jsonb_build_object('invite', v.id, 'code', v.code, 'emailed', sent, 'brand', v.brand_name, 'whatsapp', v.whatsapp);
end
$$;

-- A sponsor agreed outside PULSE: goes straight onto the public page.
create function public.host_add_sponsor(
  p_tournament uuid, p_name text, p_tier text default 'partner', p_logo_url text default null,
  p_website text default null, p_tagline text default '', p_offer text default '', p_amount int default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare sid uuid;
begin
  perform public.require_host_of(p_tournament);
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the brand''s name.' using errcode = '22023'; end if;
  insert into public.tournament_sponsors (tournament_id, brand_name, tier, logo_url, website, tagline, offer, amount,
                                          status, invited_by, responded_at, sort)
  values (p_tournament, btrim(p_name), coalesce(p_tier, 'partner'), nullif(btrim(coalesce(p_logo_url, '')), ''),
          (select case when w is null or w ~* '^https?://' then w else 'https://' || w end
             from (select nullif(btrim(coalesce(p_website, '')), '') as w) x), btrim(coalesce(p_tagline, '')), btrim(coalesce(p_offer, '')), p_amount,
          'accepted', auth.uid(), now(), (select count(*) from public.tournament_sponsors where tournament_id = p_tournament))
  returning id into sid;
  perform public.write_audit('host_add_sponsor', jsonb_build_object('sponsor', sid, 'brand', p_name), '');
  return sid;
exception when check_violation then
  raise exception 'Check the links: the logo must start with https:// and the website with http(s)://.' using errcode = '22023';
end
$$;

create function public.host_set_sponsor(p_sponsor uuid, p_action text, p_sort int default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.tournament_sponsors;
begin
  select * into v from public.tournament_sponsors where id = p_sponsor;
  if v.id is null then raise exception 'Sponsor not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(v.tournament_id);
  case p_action
    when 'cancel' then
      if v.status <> 'pending' then raise exception 'Only a pending invite can be cancelled.' using errcode = 'P0001'; end if;
      update public.tournament_sponsors set status = 'cancelled' where id = v.id;
    when 'remove' then
      update public.tournament_sponsors set status = 'removed' where id = v.id;
    when 'sort' then
      update public.tournament_sponsors set sort = coalesce(p_sort, 0) where id = v.id;
    else raise exception 'Unknown action.' using errcode = '22023';
  end case;
end
$$;

-- The brand's view of its invite: no account, the code is the key.
create function public.brand_invite_view(p_invite uuid, p_code text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v public.tournament_sponsors;
begin
  select * into v from public.tournament_sponsors where id = p_invite;
  if v.id is null or v.code <> coalesce(p_code, '') then
    raise exception 'This invite link is incomplete. Open it again from the message you got.' using errcode = '42501';
  end if;
  return public.food_event_facts(v.tournament_id) || jsonb_build_object(
    'id', v.id, 'brand', v.brand_name, 'tier', v.tier, 'tier_label', public.sponsor_tier_label(v.tier), 'ask', v.ask,
    'status', case when v.status = 'pending' and v.expires_at <= now() then 'expired' else v.status end,
    'expires_at', v.expires_at, 'logo_url', v.logo_url, 'website', v.website, 'tagline', v.tagline,
    'sponsors', coalesce((select jsonb_agg(s.brand_name order by s.sort) from public.tournament_sponsors s
                          where s.tournament_id = v.tournament_id and s.status = 'accepted' and s.id <> v.id), '[]'));
end
$$;

create function public.respond_brand_invite(
  p_invite uuid, p_code text, p_accept boolean, p_name text default null, p_logo_url text default null,
  p_website text default null, p_tagline text default '', p_offer text default '', p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v public.tournament_sponsors;
  t public.tournaments;
  host_addr extensions.citext;
  logo text := nullif(btrim(coalesce(p_logo_url, '')), '');
  site text := nullif(btrim(coalesce(p_website, '')), '');
begin
  select * into v from public.tournament_sponsors where id = p_invite for update;
  if v.id is null or v.code <> coalesce(p_code, '') then
    raise exception 'This invite link is incomplete. Open it again from the message you got.' using errcode = '42501';
  end if;
  if v.status <> 'pending' then raise exception 'This invite was already %.', v.status using errcode = 'P0001'; end if;
  if v.expires_at <= now() then raise exception 'This invite has expired. Ask the organiser to send a new one.' using errcode = 'P0001'; end if;
  select * into t from public.tournaments where id = v.tournament_id;
  if t.status in ('submitted', 'cancelled') then raise exception 'This event is over.' using errcode = 'P0001'; end if;

  if p_accept then
    if logo is not null and logo !~* '^https://' then raise exception 'The logo link must start with https://' using errcode = '22023'; end if;
    if site is not null and site !~* '^https?://' then site := 'https://' || site; end if;
    if char_length(coalesce(p_offer, '')) > 600 then raise exception 'Keep it under 600 characters.' using errcode = '22023'; end if;
    update public.tournament_sponsors
       set status = 'accepted', responded_at = now(),
           brand_name = coalesce(nullif(left(btrim(coalesce(p_name, '')), 60), ''), brand_name),
           logo_url = logo, website = site, tagline = left(btrim(coalesce(p_tagline, '')), 80),
           offer = btrim(coalesce(p_offer, ''))
     where id = v.id;
  else
    update public.tournament_sponsors
       set status = 'declined', responded_at = now(), reason = nullif(left(btrim(coalesce(p_reason, '')), 200), '')
     where id = v.id;
  end if;

  host_addr := public.user_email(coalesce(v.invited_by, t.host_user));
  if host_addr is not null then
    insert into public.email_outbox (to_email, template, data)
    values (host_addr, 'brand_invite_reply', jsonb_build_object(
      'brand', coalesce(nullif(btrim(coalesce(p_name, '')), ''), v.brand_name), 'accepted', p_accept,
      'offer', case when p_accept then nullif(btrim(coalesce(p_offer, '')), '') end,
      'reason', case when not p_accept then nullif(btrim(coalesce(p_reason, '')), '') end,
      'tournament', t.name, 'tournament_id', t.id));
  end if;
  return jsonb_build_object('status', case when p_accept then 'accepted' else 'declined' end, 'tournament', t.id);
exception when check_violation then
  raise exception 'Check the links and try again.' using errcode = '22023';
end
$$;

revoke execute on function public.host_sponsors(uuid), public.host_invite_brand(uuid, text, text, text, text, text),
  public.host_add_sponsor(uuid, text, text, text, text, text, text, int), public.host_set_sponsor(uuid, text, int)
  from public, anon;
grant execute on function public.host_sponsors(uuid), public.host_invite_brand(uuid, text, text, text, text, text),
  public.host_add_sponsor(uuid, text, text, text, text, text, text, int), public.host_set_sponsor(uuid, text, int)
  to authenticated;
grant execute on function public.brand_invite_view(uuid, text), public.respond_brand_invite(uuid, text, boolean, text, text, text, text, text, text)
  to anon, authenticated;

-- PULSE foundation: identity, roles, audit, rating config.
--
-- Ground rules carried over from docs/ROLES.md and the engineering spec:
--   * A rating is computed from the match record. No table here stores an
--     editable rating, and no function sets one.
--   * Player ids are stable, never derived from a name, never reused.
--   * Admin is granted ONLY by SQL (migration/seed). No API can create one.
--   * Host access is granted ONLY by an Admin, to a Gmail address.
--   * Every admin action writes to an append-only audit log with a reason.

create extension if not exists pg_trgm with schema extensions;
create extension if not exists citext with schema extensions;

-- ── enums ────────────────────────────────────────────────────────────────
create type public.gender as enum ('M', 'F');
create type public.division as enum ('MD', 'WD', 'XD');           -- men's, women's, mixed
create type public.level as enum ('beginner', 'medium', 'pro');   -- ordered low → high

-- ── players (public identity) ───────────────────────────────────────────
create sequence public.player_seq start 1001;

create table public.players (
  id           text primary key
               default ('P' || lpad(nextval('public.player_seq')::text, 5, '0')),
  user_id      uuid unique references auth.users (id) on delete set null,
  full_name    text not null check (char_length(btrim(full_name)) between 2 and 80),
  gender       public.gender not null,
  city         text not null default 'Hyderabad' check (char_length(city) <= 60),
  avatar_url   text,
  aliases      text[] not null default '{}',          -- names folded in by merges
  merged_into  text references public.players (id),
  removed_at   timestamptz,                            -- soft delete only: matches reference players
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (merged_into is null or merged_into <> id)
);
comment on table public.players is
  'Public player identity. Contact details live in player_contacts (private).';

create index players_name_trgm on public.players
  using gin (full_name extensions.gin_trgm_ops);
create index players_merged_into on public.players (merged_into);

-- ── private contact details ─────────────────────────────────────────────
create table public.player_contacts (
  player_id  text primary key references public.players (id) on delete cascade,
  email      extensions.citext,
  phone      text check (phone is null or phone ~ '^\+?[0-9]{10,13}$'),
  updated_at timestamptz not null default now()
);
create index player_contacts_phone on public.player_contacts (phone);
create index player_contacts_email on public.player_contacts (email);

-- ── roles ────────────────────────────────────────────────────────────────
-- Admins: written only by migrations / seed. RLS has no write policy, and no
-- function inserts here.
create table public.admins (
  email    extensions.citext primary key,
  added_at timestamptz not null default now(),
  note     text
);

-- Host access, keyed by Gmail address so it applies whether the person has
-- signed in yet or not. Written only through grant_host / revoke_host.
create table public.host_grants (
  email       extensions.citext primary key,
  granted_by  uuid references auth.users (id),
  granted_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  revoked_by  uuid references auth.users (id)
);

-- ── identity helpers ────────────────────────────────────────────────────
-- The confirmed email of the caller (Google accounts are always confirmed).
create function public.current_email()
returns extensions.citext
language sql stable security definer set search_path = ''
as $$
  select u.email::extensions.citext
  from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null
$$;

create function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admins a where a.email = public.current_email())
$$;

-- Admins can do everything a host can.
create function public.is_host()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin() or exists (
    select 1 from public.host_grants h
    where h.email = public.current_email() and h.revoked_at is null)
$$;

-- Follow a merge chain to the surviving player id.
create function public.resolve_player(p text)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  cur text := p;
  nxt text;
  hops int := 0;
begin
  loop
    select merged_into into nxt from public.players where id = cur;
    exit when nxt is null or hops > 20;   -- defensive: never loop
    cur := nxt;
    hops := hops + 1;
  end loop;
  return cur;
end
$$;

create function public.current_player_id()
returns text
language sql stable security definer set search_path = ''
as $$
  select p.id from public.players p
  where p.user_id = auth.uid() and p.merged_into is null and p.removed_at is null
$$;

-- ── audit log (append-only) ─────────────────────────────────────────────
create table public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       uuid,
  actor_email extensions.citext,
  action      text not null,
  detail      jsonb not null default '{}',
  reason      text not null default ''
);
create index audit_log_at on public.audit_log (at desc);

create function public.audit_log_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'audit_log is append-only';
end
$$;
create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function public.audit_log_immutable();

create function public.write_audit(p_action text, p_detail jsonb, p_reason text default '')
returns void
language sql security definer set search_path = ''
as $$
  insert into public.audit_log (actor, actor_email, action, detail, reason)
  values (auth.uid(), public.current_email(), p_action, coalesce(p_detail, '{}'), coalesce(p_reason, ''))
$$;
revoke execute on function public.write_audit(text, jsonb, text) from public, anon, authenticated;

-- Guard used by every admin RPC.
create function public.require_admin_reason(p_reason text)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only an admin can do this.' using errcode = '42501';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then
    raise exception 'Please give a reason — it goes in the audit log.' using errcode = '22023';
  end if;
end
$$;
revoke execute on function public.require_admin_reason(text) from public, anon, authenticated;

-- ── level thresholds (per division, admin-editable) ─────────────────────
create table public.rating_config (
  division    public.division primary key,
  pro_min     numeric(4, 2) not null check (pro_min between 1 and 10),
  medium_min  numeric(4, 2) not null check (medium_min between 1 and 10),
  hysteresis  numeric(3, 2) not null default 0.25 check (hysteresis between 0 and 1),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users (id),
  check (medium_min < pro_min)
);
insert into public.rating_config (division, pro_min, medium_min, hysteresis) values
  ('MD', 6.00, 4.00, 0.25),
  ('WD', 6.00, 4.00, 0.25),
  ('XD', 6.00, 4.00, 0.25);

-- Admin-set minimum category for a player (a floor, NOT a rating).
create table public.player_level_floors (
  player_id  text not null references public.players (id) on delete cascade,
  division   public.division not null,
  floor      public.level not null,
  set_by     uuid references auth.users (id),
  set_at     timestamptz not null default now(),
  reason     text not null,
  primary key (player_id, division)
);

-- updated_at bookkeeping
create function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end
$$;
create trigger players_touch before update on public.players
  for each row execute function public.touch_updated_at();
create trigger player_contacts_touch before update on public.player_contacts
  for each row execute function public.touch_updated_at();

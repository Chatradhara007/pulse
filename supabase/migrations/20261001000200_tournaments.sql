-- Tournaments, registration and the match record.

create type public.tournament_status as enum
  ('draft', 'open', 'closed', 'live', 'completed', 'submitted');
create type public.entry_status as enum
  ('pending_partner', 'confirmed', 'solo_pool', 'withdrawn', 'cancelled');
create type public.request_status as enum
  ('pending', 'accepted', 'declined', 'expired', 'cancelled');
create type public.match_status as enum ('scheduled', 'live', 'final', 'voided');
create type public.match_stage as enum
  ('group', 'knockout', 'plate', 'league', 'americano', 'supertiebreak');

-- ── tournaments ─────────────────────────────────────────────────────────
create table public.tournaments (
  id                      uuid primary key default gen_random_uuid(),
  name                    text not null check (char_length(btrim(name)) between 3 and 100),
  venue                   text not null default '' check (char_length(venue) <= 120),
  city                    text not null default 'Hyderabad',
  description             text not null default '' check (char_length(description) <= 4000),
  starts_on               date not null,
  ends_on                 date not null,
  registration_closes_at  timestamptz,
  host_user               uuid not null references auth.users (id),
  status                  public.tournament_status not null default 'draft',
  recognised              boolean not null default false,   -- counts toward ratings: ADMIN only
  recognised_at           timestamptz,
  submitted_at            timestamptz,
  poster_url              text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create index tournaments_host on public.tournaments (host_user);
create index tournaments_status_date on public.tournaments (status, starts_on desc);
create trigger tournaments_touch before update on public.tournaments
  for each row execute function public.touch_updated_at();

create table public.tournament_categories (
  id             uuid primary key default gen_random_uuid(),
  tournament_id  uuid not null references public.tournaments (id) on delete cascade,
  division       public.division not null,
  level          public.level not null,
  max_teams      int not null check (max_teams between 2 and 256),
  entry_fee      int not null default 0 check (entry_fee >= 0),       -- rupees, informational
  format         text not null default 'groups_knockout'
                 check (format in ('groups_knockout', 'knockout', 'round_robin', 'americano')),
  unique (tournament_id, division, level)
);
create index tournament_categories_tournament on public.tournament_categories (tournament_id);

-- ── entries ──────────────────────────────────────────────────────────────
-- A team entry (2 players) or a solo entry waiting in the random-teammate pool.
create table public.entries (
  id             uuid primary key default gen_random_uuid(),
  tournament_id  uuid not null references public.tournaments (id) on delete cascade,
  category_id    uuid not null references public.tournament_categories (id) on delete cascade,
  status         public.entry_status not null,
  created_by     text not null references public.players (id),
  seed           int,
  created_at     timestamptz not null default now(),
  confirmed_at   timestamptz,
  closed_at      timestamptz
);
create index entries_category_status on public.entries (category_id, status);
create index entries_tournament on public.entries (tournament_id);

create table public.entry_players (
  entry_id        uuid not null references public.entries (id) on delete cascade,
  tournament_id   uuid not null references public.tournaments (id) on delete cascade,
  division        public.division not null,
  player_id       text not null references public.players (id),
  level_at_entry  public.level,           -- level locked at registration (null = unrated)
  active          boolean not null default true,
  primary key (entry_id, player_id)
);
-- Nobody is on two active entries in the same division of a tournament.
create unique index entry_players_one_active
  on public.entry_players (tournament_id, division, player_id) where active;
create index entry_players_player on public.entry_players (player_id);

create table public.partner_requests (
  id            uuid primary key default gen_random_uuid(),
  entry_id      uuid not null references public.entries (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  category_id   uuid not null references public.tournament_categories (id) on delete cascade,
  from_player   text not null references public.players (id),
  to_player     text not null references public.players (id),
  status        public.request_status not null default 'pending',
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '48 hours',
  responded_at  timestamptz,
  check (from_player <> to_player)
);
create unique index partner_requests_one_pending
  on public.partner_requests (entry_id) where status = 'pending';
create index partner_requests_to on public.partner_requests (to_player, status);
create index partner_requests_from on public.partner_requests (from_player, created_at desc);

-- ── matches ──────────────────────────────────────────────────────────────
create table public.matches (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  category_id   uuid not null references public.tournament_categories (id) on delete cascade,
  stage         public.match_stage not null default 'group',
  round_label   text not null default '' check (char_length(round_label) <= 40),
  court         text not null default '' check (char_length(court) <= 30),
  scheduled_at  timestamptz,
  played_on     date not null,
  entry_a       uuid references public.entries (id),
  entry_b       uuid references public.entries (id),
  a1 text not null references public.players (id),
  a2 text not null references public.players (id),
  b1 text not null references public.players (id),
  b2 text not null references public.players (id),
  -- side of court (spec §3): 'D' drive/right, 'R' revés/left. Captured now,
  -- read later — it cannot be retrofitted.
  a1_side char(1) check (a1_side in ('D', 'R')),
  a2_side char(1) check (a2_side in ('D', 'R')),
  b1_side char(1) check (b1_side in ('D', 'R')),
  b2_side char(1) check (b2_side in ('D', 'R')),
  status        public.match_status not null default 'scheduled',
  games_a       int not null default 0 check (games_a >= 0),   -- total games (maintained from sets)
  games_b       int not null default 0 check (games_b >= 0),
  live_state    jsonb not null default '{}',                   -- current set / point display
  video_url     text check (video_url is null or video_url ~* '^https://(www\.|m\.)?(youtube\.com|youtu\.be)/'),
  void_reason   text,
  started_at    timestamptz,
  finished_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- four distinct people (the engine rejects anything else)
  check (a1 <> a2 and a1 <> b1 and a1 <> b2 and a2 <> b1 and a2 <> b2 and b1 <> b2)
);
create index matches_tournament on public.matches (tournament_id, status);
create index matches_live on public.matches (status) where status = 'live';
create index matches_a1 on public.matches (a1);
create index matches_a2 on public.matches (a2);
create index matches_b1 on public.matches (b1);
create index matches_b2 on public.matches (b2);
create trigger matches_touch before update on public.matches
  for each row execute function public.touch_updated_at();

create table public.match_sets (
  match_id    uuid not null references public.matches (id) on delete cascade,
  set_no      smallint not null check (set_no between 1 and 5),
  games_a     smallint not null default 0 check (games_a between 0 and 30),
  games_b     smallint not null default 0 check (games_b between 0 and 30),
  primary key (match_id, set_no)
);

-- Keep matches.games_a/b equal to the sum of the sets (spec §2.3: games, not sets).
create function public.sync_match_games()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  mid uuid := coalesce(new.match_id, old.match_id);
begin
  update public.matches m
     set games_a = coalesce((select sum(s.games_a) from public.match_sets s where s.match_id = mid), 0),
         games_b = coalesce((select sum(s.games_b) from public.match_sets s where s.match_id = mid), 0)
   where m.id = mid;
  return null;
end
$$;
create trigger match_sets_sync after insert or update or delete on public.match_sets
  for each row execute function public.sync_match_games();

-- Live scores stream to every viewer.
alter publication supabase_realtime add table public.matches, public.match_sets;

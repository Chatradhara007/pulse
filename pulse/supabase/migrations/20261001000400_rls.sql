-- Row Level Security. This is the security model; hiding a tab in the website
-- is only convenience.
--
-- Pattern: the public can READ the public record (players, tournaments that
-- are not drafts, matches, ratings, levels). Nobody WRITES a table directly —
-- every write goes through a security-definer RPC that checks the caller's
-- role and ownership. So there are deliberately almost no insert/update/delete
-- policies below.

alter table public.players               enable row level security;
alter table public.player_contacts       enable row level security;
alter table public.admins                enable row level security;
alter table public.host_grants           enable row level security;
alter table public.audit_log             enable row level security;
alter table public.rating_config         enable row level security;
alter table public.player_level_floors   enable row level security;
alter table public.tournaments           enable row level security;
alter table public.tournament_categories enable row level security;
alter table public.entries               enable row level security;
alter table public.entry_players         enable row level security;
alter table public.partner_requests      enable row level security;
alter table public.matches               enable row level security;
alter table public.match_sets            enable row level security;
alter table public.rating_runs           enable row level security;
alter table public.player_ratings        enable row level security;
alter table public.rating_history        enable row level security;
alter table public.sandbag_flags         enable row level security;
alter table public.player_levels         enable row level security;

-- Can the caller see this tournament? Drafts: host + admin only.
create function public.can_see_tournament(t_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.tournaments t
    where t.id = t_id
      and (t.status <> 'draft' or t.host_user = auth.uid() or public.is_admin()))
$$;

-- Is the caller the host of this tournament (or an admin)?
create function public.hosts_tournament(t_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin() or exists (
    select 1 from public.tournaments t
    where t.id = t_id and t.host_user = auth.uid() and public.is_host())
$$;

-- ── public record ───────────────────────────────────────────────────────
create policy "players are public" on public.players
  for select using (true);

create policy "public tournaments" on public.tournaments
  for select using (status <> 'draft' or host_user = auth.uid() or public.is_admin());

create policy "public categories" on public.tournament_categories
  for select using (public.can_see_tournament(tournament_id));

create policy "public entries" on public.entries
  for select using (public.can_see_tournament(tournament_id));

create policy "public entry players" on public.entry_players
  for select using (public.can_see_tournament(tournament_id));

-- Match history is public (decision: CricHeroes-style, see ROLES.md).
create policy "public matches" on public.matches
  for select using (public.can_see_tournament(tournament_id));

create policy "public sets" on public.match_sets
  for select using (exists (
    select 1 from public.matches m
    where m.id = match_id and public.can_see_tournament(m.tournament_id)));

create policy "public rating config" on public.rating_config for select using (true);
create policy "public ratings" on public.player_ratings for select using (true);
create policy "public rating history" on public.rating_history for select using (true);
create policy "public levels" on public.player_levels for select using (true);
create policy "public floors" on public.player_level_floors for select using (true);
create policy "public runs" on public.rating_runs for select using (true);

-- ── private ─────────────────────────────────────────────────────────────
-- Contacts: yourself, the host of a tournament you entered, admin.
create policy "own contact" on public.player_contacts
  for select using (player_id = public.current_player_id());
create policy "admin reads contacts" on public.player_contacts
  for select using (public.is_admin());
create policy "host reads entrant contacts" on public.player_contacts
  for select using (exists (
    select 1 from public.entry_players ep
    join public.tournaments t on t.id = ep.tournament_id
    where ep.player_id = player_contacts.player_id
      and t.host_user = auth.uid() and public.is_host()));

-- Partner requests: the two players involved, the host, admin.
create policy "request parties" on public.partner_requests
  for select using (
    from_player = public.current_player_id()
    or to_player = public.current_player_id()
    or public.hosts_tournament(tournament_id));

create policy "admin reads host grants" on public.host_grants
  for select using (public.is_admin());
create policy "admin reads admins" on public.admins
  for select using (public.is_admin());
create policy "admin reads audit" on public.audit_log
  for select using (public.is_admin());
create policy "admin reads sandbag flags" on public.sandbag_flags
  for select using (public.is_admin());

-- ── grants ──────────────────────────────────────────────────────────────
-- Belt and braces: even with RLS, the API roles get no direct write
-- privileges on any table. Writes happen only inside security-definer RPCs.
revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon, authenticated;

-- Internal helpers are not callable from the API.
revoke execute on function public.audit_log_immutable() from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;
revoke execute on function public.sync_match_games() from public, anon, authenticated;

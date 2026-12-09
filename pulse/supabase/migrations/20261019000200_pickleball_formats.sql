-- Pickleball phases 2 and 3: singles, plate, double elimination, Americano /
-- Mexicano, ladder and league play. Padel is untouched: every new path is
-- reached only through a pickleball tournament, and the padel rules keep the
-- bodies they had.

-- ════ 1. singles ════════════════════════════════════════════════════════
-- A singles match has one player a side: a2 and b2 are empty together.
alter table public.matches alter column a2 drop not null, alter column b2 drop not null;
alter table public.matches drop constraint matches_check;
alter table public.matches add constraint matches_players_check check (
  (a2 is null) = (b2 is null) and a1 <> b1
  and (a2 is null or (a1 <> a2 and a1 <> b2 and a2 <> b1 and a2 <> b2 and b1 <> b2)));

-- formats a category can have (padel keeps its four; the rest are pickleball only)
alter table public.tournament_categories drop constraint tournament_categories_format_check;
alter table public.tournament_categories add constraint tournament_categories_format_check check (format in (
  'groups_knockout', 'knockout', 'round_robin', 'americano',
  'knockout_plate', 'double_elim', 'mexicano', 'ladder', 'league'));

-- settings used by the new formats
alter table public.tournament_categories
  add column social_courts int check (social_courts between 1 and 40),           -- Americano / Mexicano: courts per round
  add column ladder_range int not null default 3 check (ladder_range between 1 and 20),
  add column ladder_days int not null default 7 check (ladder_days between 1 and 60),
  add column league_rubbers text[] not null default '{MS,WS,MD,WD,XD}'
    check (cardinality(league_rubbers) between 1 and 9 and league_rubbers <@ array['MS','WS','MD','WD','XD']),
  add column league_deciders boolean not null default true,
  add column league_min_apps int not null default 0 check (league_min_apps between 0 and 20);

create or replace function public.division_label(d public.division)
returns text language sql immutable as $$
  select case d::text when 'MD' then 'Men''s' when 'WD' then 'Women''s' when 'OD' then 'Open'
                      when 'MS' then 'Men''s singles' when 'WS' then 'Women''s singles' else 'Mixed' end
$$;

-- creating an event with any pickleball format
create or replace function public.create_pickleball_tournament(
  p_name text, p_venue text, p_description text, p_starts_on date, p_ends_on date,
  p_registration_closes_at timestamptz, p_system text, p_categories jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  t_id uuid;
  cat jsonb;
begin
  if not public.is_host() then
    raise exception 'Only hosts can create tournaments. Ask the admin for host access.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) < 3 then raise exception 'Give the tournament a name.' using errcode = '22023'; end if;
  if p_ends_on < p_starts_on then raise exception 'The end date is before the start date.' using errcode = '22023'; end if;
  if p_registration_closes_at is not null and p_registration_closes_at::date > p_ends_on then
    raise exception 'Registration can''t close after the tournament ends.' using errcode = '22023';
  end if;
  if coalesce(p_system, '') not in ('sideout', 'rally') then
    raise exception 'Choose side-out or rally scoring.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_categories) <> 'array' or jsonb_array_length(p_categories) = 0 then
    raise exception 'Add at least one category.' using errcode = '22023';
  end if;
  insert into public.tournaments (name, venue, description, starts_on, ends_on, registration_closes_at, host_user, sport, pb_system)
  values (btrim(p_name), coalesce(p_venue, ''), coalesce(p_description, ''), p_starts_on, p_ends_on,
          p_registration_closes_at, auth.uid(), 'pickleball', p_system)
  returning id into t_id;
  for cat in select * from jsonb_array_elements(p_categories) loop
    if coalesce(cat ->> 'format', 'groups_knockout') not in ('groups_knockout', 'knockout', 'round_robin', 'knockout_plate', 'double_elim',
                                                         'americano', 'mexicano', 'ladder', 'league') then
      raise exception 'Unknown pickleball format.' using errcode = '22023';
    end if;
    insert into public.tournament_categories (tournament_id, division, level, max_teams, entry_fee, format, scoring, knockout_scoring, final_scoring,
                                              social_courts, ladder_range, ladder_days, league_rubbers, league_deciders, league_min_apps)
    values (t_id, (cat ->> 'division')::public.division, (cat ->> 'level')::public.level,
            coalesce((cat ->> 'max_teams')::int, 16), coalesce((cat ->> 'entry_fee')::int, 0),
            coalesce(cat ->> 'format', 'groups_knockout'), coalesce(cat ->> 'scoring', 'pb_bo3_11'),
            nullif(cat ->> 'knockout_scoring', ''), nullif(cat ->> 'final_scoring', ''),
            (cat ->> 'social_courts')::int, coalesce((cat ->> 'ladder_range')::int, 3), coalesce((cat ->> 'ladder_days')::int, 7),
            coalesce(nullif(array(select jsonb_array_elements_text(cat -> 'league_rubbers')), '{}'), '{MS,WS,MD,WD,XD}'),
            coalesce((cat ->> 'league_deciders')::boolean, true), coalesce((cat ->> 'league_min_apps')::int, 0));
  end loop;
  return t_id;
end
$$;

-- one player per entry: singles, Americano / Mexicano and ladder
create function public.pb_individual(p_category uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select c.division::text in ('MS', 'WS') or c.format in ('americano', 'mexicano', 'ladder')
    from public.tournament_categories c where c.id = p_category
$$;

create function public.entry_players_one_if_individual()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.pb_individual(new.category_id) and exists (
       select 1 from public.entry_players ep where ep.entry_id = new.entry_id and ep.player_id <> new.player_id and ep.active) then
    raise exception 'This category is for individual players: one player per entry.' using errcode = 'P0001';
  end if;
  return new;
end
$$;
revoke execute on function public.entry_players_one_if_individual() from public, anon, authenticated;
create trigger entry_players_one_if_individual before insert on public.entry_players
  for each row execute function public.entry_players_one_if_individual();

-- the category guard learns the new formats and singles divisions
create or replace function public.categories_sport_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  sp text;
  sys text;
  pb_default constant text := 'pb_bo3_11';
  singles boolean := new.division::text in ('MS', 'WS');
begin
  select sport, pb_system into sp, sys from public.tournaments where id = new.tournament_id;
  if sp = 'pickleball' then
    if new.scoring is null or new.scoring = 'bo3' then new.scoring := pb_default; end if;
    if not public.pb_is(new.scoring) or (new.knockout_scoring is not null and not public.pb_is(new.knockout_scoring))
       or (new.semi_scoring is not null and not public.pb_is(new.semi_scoring))
       or (new.final_scoring is not null and not public.pb_is(new.final_scoring)) then
      raise exception 'Pickleball events use pickleball scoring.' using errcode = '22023';
    end if;
    if new.format = 'double_elim' and sys = 'rally' and not singles then
      raise exception 'Rally scoring isn''t allowed in double-elimination doubles. Use side-out scoring, or another format.' using errcode = '22023';
    end if;
    if new.format in ('americano', 'mexicano') and new.division::text not in ('OD', 'MD', 'WD') then
      raise exception 'Americano and Mexicano are doubles with rotating partners: use Open, Men''s or Women''s.' using errcode = '22023';
    end if;
    if new.format = 'ladder' and not singles then
      raise exception 'A ladder is for singles: use Men''s or Women''s singles.' using errcode = '22023';
    end if;
    if new.format = 'league' and new.division <> 'OD' then
      raise exception 'A league mixes singles and doubles rubbers: use the Open category.' using errcode = '22023';
    end if;
    new.scoring := public.pb_rules(new.scoring)::text;
    if new.knockout_scoring is not null then new.knockout_scoring := public.pb_rules(new.knockout_scoring)::text; end if;
    if new.semi_scoring is not null then new.semi_scoring := public.pb_rules(new.semi_scoring)::text; end if;
    if new.final_scoring is not null then new.final_scoring := public.pb_rules(new.final_scoring)::text; end if;
  else
    if public.pb_is(new.scoring) or public.pb_is(new.knockout_scoring) or public.pb_is(new.semi_scoring) or public.pb_is(new.final_scoring) then
      raise exception 'Padel events use padel scoring.' using errcode = '22023';
    end if;
    if singles then raise exception 'Padel is played in pairs: no singles categories.' using errcode = '22023'; end if;
    if new.format not in ('groups_knockout', 'knockout', 'round_robin', 'americano') then
      raise exception 'Unknown draw format for padel.' using errcode = '22023';
    end if;
  end if;
  return new;
end
$$;
drop trigger categories_0_sport_guard on public.tournament_categories;
create trigger categories_0_sport_guard before insert or update of scoring, knockout_scoring, semi_scoring, final_scoring, format, division
  on public.tournament_categories for each row execute function public.categories_sport_guard();

-- eligibility (pickleball has no rating gate; singles have a gender)
create or replace function public.pb_player_block_reason(p_category uuid, p_player text, p_as_partner boolean default false)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  pl public.players;
begin
  select * into c from public.tournament_categories where id = p_category;
  select * into pl from public.players where id = p_player;
  if pl.id is null or pl.removed_at is not null or pl.merged_into is not null then
    return 'That player can''t be selected.';
  end if;
  if c.division::text in ('MD', 'MS') and pl.gender <> 'M' then
    return case when p_as_partner then pl.full_name || ' can''t play Men''s.' else 'Men''s categories are for men.' end;
  elsif c.division::text in ('WD', 'WS') and pl.gender <> 'F' then
    return case when p_as_partner then pl.full_name || ' can''t play Women''s.' else 'Women''s categories are for women.' end;
  end if;
  if c.format = 'league' then
    return 'League squads are picked by the organiser.';
  end if;
  if exists (select 1 from public.entry_players ep
             where ep.category_id = p_category and ep.player_id = p_player and ep.active) then
    return case when p_as_partner then pl.full_name || ' is already registered in this category.'
                else 'You''re already registered in this category.' end;
  end if;
  return null;
end
$$;

-- An individual entry: the player themselves …
create function public.register_single(p_category uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  me text := public.require_player();
  c public.tournament_categories;
  t public.tournaments;
  why text;
  st public.entry_status;
  e_id uuid;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null then raise exception 'That category doesn''t exist.' using errcode = 'P0001'; end if;
  if not coalesce(public.pb_individual(p_category), false) then
    raise exception 'This category is for teams: register with a partner.' using errcode = 'P0001';
  end if;
  select * into t from public.tournaments where id = c.tournament_id;
  if not public.registration_open(t.id) and not (c.format = 'ladder' and t.status in ('open', 'closed', 'live')) then
    raise exception 'Registration is closed.' using errcode = 'P0001';
  end if;
  why := public.player_block_reason(p_category, me, false);
  if why is not null then raise exception '%', why using errcode = 'P0001'; end if;
  st := case when public.category_full(p_category) then 'waitlisted'::public.entry_status else 'confirmed'::public.entry_status end;
  insert into public.entries (tournament_id, category_id, status, created_by, confirmed_at)
  values (c.tournament_id, p_category, st, me, now()) returning id into e_id;
  insert into public.entry_players (entry_id, tournament_id, division, player_id, level_at_entry)
  values (e_id, c.tournament_id, c.division, me, null);
  perform public.enqueue_email(me, case st when 'confirmed' then 'registration_confirmed' else 'registration_waitlisted' end,
    jsonb_build_object('tournament', t.name, 'tournament_id', t.id, 'starts_on', t.starts_on, 'venue', t.venue,
                       'category', public.division_label(c.division) || ' ' || public.level_label(c.level),
                       'team', (select full_name from public.players where id = me)));
  return e_id;
end
$$;

-- … or the host
create function public.host_add_single(p_category uuid, p_player text, p_reason text default '')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  t public.tournaments;
  why text;
  st public.entry_status;
  e_id uuid;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null then raise exception 'Category not found.' using errcode = 'P0001'; end if;
  t := public.require_host_of(c.tournament_id);
  if t.status in ('completed', 'submitted') then raise exception 'The tournament is finished.' using errcode = 'P0001'; end if;
  if not coalesce(public.pb_individual(p_category), false) then
    raise exception 'This category is for teams.' using errcode = 'P0001';
  end if;
  if c.format not in ('americano', 'mexicano', 'ladder')
     and exists (select 1 from public.draws where category_id = p_category and status = 'published') then
    raise exception 'The draw is published. Unpublish it first to add players.' using errcode = 'P0001';
  end if;
  why := public.player_block_reason(p_category, p_player, true);
  if why is not null then raise exception '%', why using errcode = 'P0001'; end if;
  st := case when public.category_full(p_category) then 'waitlisted'::public.entry_status else 'confirmed'::public.entry_status end;
  insert into public.entries (tournament_id, category_id, status, created_by, confirmed_at)
  values (c.tournament_id, p_category, st, p_player, now()) returning id into e_id;
  insert into public.entry_players (entry_id, tournament_id, division, player_id, level_at_entry)
  values (e_id, c.tournament_id, c.division, p_player, null);
  perform public.write_audit('host_add_single', jsonb_build_object('tournament', t.id, 'entry', e_id, 'player', p_player), coalesce(p_reason, ''));
  return e_id;
end
$$;

-- ── matches for singles entries ──
create or replace function public.create_entry_match(
  p_draw uuid, p_entry_a uuid, p_entry_b uuid, p_stage public.match_stage, p_round_label text,
  p_group text, p_draw_round int, p_node uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  d public.draws;
  t public.tournaments;
  c public.tournament_categories;
  pa text[]; pb text[];
  m_id uuid;
  ct text;
  sc text;
  is_final boolean;
begin
  select * into d from public.draws where id = p_draw;
  select * into t from public.tournaments where id = d.tournament_id;
  select * into c from public.tournament_categories where id = d.category_id;
  select array_agg(player_id order by player_id) into pa from public.entry_players where entry_id = p_entry_a and active;
  select array_agg(player_id order by player_id) into pb from public.entry_players where entry_id = p_entry_b and active;
  if c.division::text in ('MS', 'WS') then                      -- pickleball singles: one player a side
    if coalesce(array_length(pa, 1), 0) <> 1 or coalesce(array_length(pb, 1), 0) <> 1 then
      raise exception 'A singles entry in this match no longer has its player.' using errcode = 'P0001';
    end if;
  elsif coalesce(array_length(pa, 1), 0) <> 2 or coalesce(array_length(pb, 1), 0) <> 2 then
    raise exception 'A team in this match no longer has two players. Replace the player first.' using errcode = 'P0001';
  end if;
  select cn.name into ct
    from public.tournament_courts cn
   where cn.tournament_id = d.tournament_id
   order by (select count(*) from public.matches m
              where m.tournament_id = d.tournament_id and m.court = cn.name and m.status in ('scheduled', 'live')),
            cn.sort, cn.name
   limit 1;
  if p_stage = 'knockout' then
    is_final := p_node is not null and (select n.round from public.bracket_nodes n where n.id = p_node)
                = (select max(x.round) from public.bracket_nodes x where x.draw_id = p_draw);
    sc := case when is_final then coalesce(c.final_scoring, c.knockout_scoring) else c.knockout_scoring end;
  end if;
  insert into public.matches (tournament_id, category_id, stage, round_label, played_on, entry_a, entry_b,
                              a1, a2, b1, b2, draw_id, group_label, draw_round, bracket_node, court, scoring)
  values (d.tournament_id, d.category_id, p_stage, p_round_label, t.starts_on, p_entry_a, p_entry_b,
          pa[1], pa[2], pb[1], pb[2], p_draw, p_group, p_draw_round, p_node, coalesce(ct, ''), sc)
  returning id into m_id;
  if p_node is not null then update public.bracket_nodes set match_id = m_id where id = p_node; end if;
  return m_id;
end
$$;
revoke execute on function public.create_entry_match(uuid, uuid, uuid, public.match_stage, text, text, int, uuid) from public, anon, authenticated;

-- singles in the rally engine: p_system ''sideout_singles'' / ''rally_singles''
create or replace function public.pb_live_init(p_scoring text, p_system text, p_first text, p_firsts jsonb)
returns jsonb language plpgsql immutable as $$
declare
  r jsonb := public.pb_rules(p_scoring);
  k int := case when (r ->> 'points')::int >= 21 then 3 else 2 end;
  singles boolean := p_system like '%\_singles';
begin
  if p_first not in ('a', 'b') then raise exception 'Say which side serves first.' using errcode = '22023'; end if;
  return jsonb_build_object('pb', true, 'serving', p_first,
                            'server', case when p_system like 'rally%' or singles then 1 else 2 end,   -- doubles side-out: 0-0-2
                            'firsts', coalesce(p_firsts, '[]'::jsonb) || to_jsonb(p_first),
                            'timeouts', jsonb_build_object('a', k, 'b', k))
         || case when singles then '{"singles": true}'::jsonb else '{}'::jsonb end;
end
$$;

create or replace function public.pb_rally(p_sets jsonb, p_live jsonb, p_scoring text, p_system text, p_side text)
returns jsonb language plpgsql immutable as $$
declare
  r jsonb := public.pb_rules(p_scoring);
  need int := (r ->> 'best_of')::int / 2 + 1;
  s jsonb := coalesce(p_sets, '[]'::jsonb);
  ls jsonb := coalesce(p_live, '{}'::jsonb);
  singles boolean := p_system like '%\_singles';
  last int; a int; b int; wa int := 0; wb int := 0;
  serving text; server int; nxt text;
begin
  if p_side not in ('a', 'b') then raise exception 'Say which side won the rally.' using errcode = '22023'; end if;
  if jsonb_array_length(s) = 0 then s := '[[0,0]]'; end if;
  if not (ls ? 'serving') then ls := public.pb_live_init(p_scoring, p_system, 'a', '[]'::jsonb); end if;
  last := jsonb_array_length(s) - 1;
  for i in 0 .. last loop
    a := (s -> i ->> 0)::int; b := (s -> i ->> 1)::int;
    if public.pb_game_complete(r, i, a, b) then
      if a > b then wa := wa + 1; else wb := wb + 1; end if;
    end if;
  end loop;
  if wa >= need or wb >= need then
    raise exception 'The match is over. Tap Finish to record it.' using errcode = 'P0001';
  end if;
  a := (s -> last ->> 0)::int; b := (s -> last ->> 1)::int;
  serving := ls ->> 'serving'; server := coalesce((ls ->> 'server')::int, 1);

  if p_system like 'rally%' then
    if p_side = 'a' then a := a + 1; else b := b + 1; end if;     -- every rally scores
    serving := p_side; server := 1;
  elsif p_side = serving then
    if p_side = 'a' then a := a + 1; else b := b + 1; end if;     -- only the serving side scores
  elsif server = 1 and not singles then
    server := 2;                                                  -- partner serves next
  else
    serving := case serving when 'a' then 'b' else 'a' end;       -- side out
    server := 1;
  end if;
  s := jsonb_set(s, array[last::text], jsonb_build_array(a, b));
  ls := ls || jsonb_build_object('serving', serving, 'server', server);

  if public.pb_game_complete(r, last, a, b) then
    if a > b then wa := wa + 1; else wb := wb + 1; end if;
    if wa < need and wb < need then
      nxt := case coalesce(ls -> 'firsts' ->> last, 'a') when 'a' then 'b' else 'a' end;
      s := s || '[[0,0]]'::jsonb;
      ls := public.pb_live_init(p_scoring, p_system, nxt, ls -> 'firsts');
    end if;
  end if;
  return jsonb_build_object('sets', s, 'live', ls);
end
$$;

-- ── the scoring call knows singles ──
CREATE OR REPLACE FUNCTION public.apply_score(p_match uuid, p_client_id uuid, p_op jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.matches;
  sc text;
  k text := p_op ->> 'type';
  dev uuid := nullif(p_op ->> 'device_id', '')::uuid;
  expected int := nullif(p_op ->> 'expected_version', '')::int;
  s jsonb; ls jsonb; st public.match_status;
  last int; side int; a int; b int;
  prev public.score_events;
  final boolean := false;
  why text;
  restore jsonb;
  sport text;
  pbsys text;
  pr jsonb;
begin
  if p_client_id is null then
    raise exception 'Missing client id.' using errcode = '22023';
  end if;

  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;

  -- a replayed tap (signal came back, request retried): already applied
  if exists (select 1 from public.score_events where match_id = p_match and client_id = p_client_id) then
    return public.match_state(m);
  end if;

  if not public.can_score(p_match) then
    raise exception 'You can''t score this match.' using errcode = '42501';
  end if;
  if m.status = 'voided' then raise exception 'This match was voided.' using errcode = 'P0001'; end if;
  if m.result in ('walkover', 'cancelled') and k not in ('reopen', 'undo') then
    raise exception 'This match was recorded as a %. Reopen it to score.', m.result using errcode = 'P0001';
  end if;

  -- another device changed the score since this one last saw it
  if expected is not null and expected <> m.version and exists (
       select 1 from public.score_events e
       where e.match_id = p_match and e.after_version > expected
         and e.device_id is distinct from dev) then
    raise exception 'The score was updated on another device. Check the latest score and tap again.'
      using errcode = 'PT409', detail = public.match_state(m)::text;
  end if;

  select coalesce(m.scoring, c.scoring) into sc from public.tournament_categories c where c.id = m.category_id;
  select t.sport, t.pb_system into sport, pbsys from public.tournaments t where t.id = m.tournament_id;
  if sport = 'pickleball' and (m.a2 is null or exists (select 1 from public.tournament_categories c
                                      where c.id = m.category_id and c.division::text in ('MS', 'WS'))) then
    pbsys := pbsys || '_singles';                                 -- singles: one server, a side-out on every lost serve
  end if;
  s := m.sets; ls := coalesce(m.live_state, '{}'); st := m.status;
  side := case p_op ->> 'side' when 'a' then 0 when 'b' then 1 end;

  if sport = 'pickleball' and k in ('game', 'new_set', 'points') then
    raise exception 'Pickleball is scored rally by rally.' using errcode = '22023';
  end if;
  if sport <> 'pickleball' and k in ('rally', 'timeout') then
    raise exception 'Unknown scoring action "%".', k using errcode = '22023';
  end if;

  case k
    when 'start' then
      st := 'live';
      if jsonb_array_length(s) = 0 then s := '[[0,0]]'; end if;
      if sport = 'pickleball' and not (ls ? 'serving') then
        ls := public.pb_live_init(sc, pbsys, coalesce(p_op ->> 'side', 'a'), '[]'::jsonb);
      end if;
    when 'game' then
      if side is null then raise exception 'Say which side won the game.' using errcode = '22023'; end if;
      if jsonb_array_length(s) = 0 then s := '[[0,0]]'; end if;
      last := jsonb_array_length(s) - 1;
      a := (s -> last ->> 0)::int; b := (s -> last ->> 1)::int;
      if public.set_complete(sc, last, a, b) then        -- set over: this game starts the next one
        s := s || '[[0,0]]'::jsonb; last := last + 1;
      end if;
      s := jsonb_set(s, array[last::text, side::text], to_jsonb((s -> last ->> side)::int + 1));
      ls := ls || '{"points":"0-0"}'::jsonb;
      if ls ? 'serving' then                              -- serve changes every game
        ls := ls || jsonb_build_object('serving', case ls ->> 'serving' when 'a' then 'b' else 'a' end);
      end if;
      st := 'live';
    when 'new_set' then
      s := s || '[[0,0]]'::jsonb; ls := ls || '{"points":"0-0"}'::jsonb; st := 'live';
    when 'points' then
      if coalesce(p_op ->> 'points', '') !~ '^(0|15|30|40|AD|[0-9]{1,2})-(0|15|30|40|AD|[0-9]{1,2})$' then
        raise exception 'Points look like 30-15.' using errcode = '22023';
      end if;
      ls := ls || jsonb_build_object('points', p_op ->> 'points');
    when 'serve' then
      if side is null then raise exception 'Say which side is serving.' using errcode = '22023'; end if;
      if sport = 'pickleball' then
        -- who serves first in the current game (before its first rally only)
        if jsonb_array_length(s) = 0 then s := '[[0,0]]'; end if;
        last := jsonb_array_length(s) - 1;
        if (s -> last ->> 0)::int + (s -> last ->> 1)::int > 0 then
          raise exception 'The first server can only be chosen before the first rally of a game.' using errcode = 'P0001';
        end if;
        ls := public.pb_live_init(sc, pbsys, p_op ->> 'side',
                (select coalesce(jsonb_agg(x order by o), '[]'::jsonb)
                   from jsonb_array_elements(coalesce(ls -> 'firsts', '[]'::jsonb)) with ordinality f(x, o) where o <= last));
      else
        ls := ls || jsonb_build_object('serving', p_op ->> 'side');
      end if;
    when 'rally' then
      if side is null then raise exception 'Say which side won the rally.' using errcode = '22023'; end if;
      if st = 'final' then raise exception 'This match is finished. Reopen it to correct the score.' using errcode = 'P0001'; end if;
      pr := public.pb_rally(s, ls, sc, pbsys, p_op ->> 'side');
      s := pr -> 'sets'; ls := pr -> 'live'; st := 'live';
    when 'timeout' then
      if side is null then raise exception 'Say which side called the timeout.' using errcode = '22023'; end if;
      if coalesce((ls -> 'timeouts' ->> (p_op ->> 'side'))::int, 0) <= 0 then
        raise exception 'No timeouts left for that side in this game.' using errcode = 'P0001';
      end if;
      ls := jsonb_set(ls, array['timeouts', p_op ->> 'side'], to_jsonb((ls -> 'timeouts' ->> (p_op ->> 'side'))::int - 1));
    when 'undo' then
      select * into prev from public.score_events
       where match_id = p_match and not undone and kind <> 'undo' order by id desc limit 1;
      if prev.id is null then raise exception 'Nothing to undo.' using errcode = 'P0001'; end if;
      if prev.device_id is distinct from dev and coalesce((p_op ->> 'confirm_other')::boolean, false) is not true then
        raise exception 'The last change (%) was made by % on another device %s ago. Undo it anyway?',
          replace(prev.kind, '_', ' '), coalesce(prev.actor_email::text, 'someone'),
          greatest(0, extract(epoch from now() - prev.at)::int)
          using errcode = 'PT412',
                detail = jsonb_build_object('kind', prev.kind, 'by', prev.actor_email, 'at', prev.at)::text;
      end if;
      restore := prev.before;
      s := prev.before -> 'sets'; ls := prev.before -> 'live_state';
      st := (prev.before ->> 'status')::public.match_status;
      update public.score_events set undone = true where id = prev.id;
    when 'finish' then
      last := jsonb_array_length(s) - 1;
      if last >= 0 and (s -> last ->> 0)::int = 0 and (s -> last ->> 1)::int = 0 and last > 0 then
        s := s - last;                                    -- drop an empty trailing set
      end if;
      final := true; st := 'final';
      ls := case when sport = 'pickleball' then jsonb_build_object('firsts', coalesce(ls -> 'firsts', '[]'::jsonb)) else '{}'::jsonb end;
    when 'reopen' then
      st := 'live';
      update public.matches set result = 'played', winner = null, result_note = null where id = p_match;
    when 'set_score' then
      if jsonb_typeof(p_op -> 'sets') <> 'array' then
        raise exception 'Sets must be a list like [[6,4],[3,6]].' using errcode = '22023';
      end if;
      s := p_op -> 'sets';
      final := st = 'final';
    else
      raise exception 'Unknown scoring action "%".', k using errcode = '22023';
  end case;

  why := case when coalesce(restore ->> 'result', 'played') = 'played'
              then public.score_problem(s, sc, final or st = 'final')
              else public.score_problem(s, sc, false) end;
  if why is not null then raise exception '%', why using errcode = 'P0001'; end if;

  insert into public.score_events (match_id, client_id, device_id, actor, actor_email, kind, payload, before, after_version)
  values (p_match, p_client_id, dev, auth.uid(), public.current_email(), k, p_op,
          jsonb_build_object('sets', m.sets, 'live_state', m.live_state, 'status', m.status, 'version', m.version,
                             'result', m.result, 'winner', m.winner, 'result_note', m.result_note),
          m.version + 1);

  update public.matches
     set sets = s, live_state = ls, status = st, version = version + 1,
         started_at = coalesce(started_at, case when st in ('live', 'final') then now() end),
         finished_at = case when st = 'final' then coalesce(finished_at, now()) end,
         score_updated_at = now(), score_updated_by = auth.uid()
   where id = p_match
  returning * into m;
  if restore is not null and restore ? 'result' then
    update public.matches
       set result = restore ->> 'result', winner = (restore ->> 'winner')::char(1),
           result_note = restore ->> 'result_note'
     where id = p_match
    returning * into m;
  end if;
  return public.match_state(m);
end
$function$;
revoke execute on function public.apply_score(uuid, uuid, jsonb) from public, anon;

-- ════ 2. plate and double elimination ═══════════════════════════════════
-- The main knockout keeps using bracket_nodes and its own advancement. Extra
-- brackets live in xb_nodes, wired by xb_feeds: "the Winner / Loser of node X
-- goes to slot a / b of node Y". A slot whose source never plays (a first-round
-- bye) is marked as a bye, and a team facing a bye goes straight through.
alter table public.draws add column extra text check (extra in ('plate', 'double_elim'));

create table public.xb_nodes (
  id           uuid primary key default gen_random_uuid(),
  draw_id      uuid not null references public.draws (id) on delete cascade,
  bracket      text not null check (bracket in ('plate', 'losers', 'final', 'reset')),
  round        int not null,
  idx          int not null,
  label        text not null,
  entry_a      uuid references public.entries (id),
  entry_b      uuid references public.entries (id),
  a_bye        boolean not null default false,
  b_bye        boolean not null default false,
  match_id     uuid references public.matches (id) on delete set null,
  winner_entry uuid references public.entries (id),
  needed       boolean not null default true,              -- false: a bracket path that never gets played
  unique (draw_id, bracket, round, idx)
);
create table public.xb_feeds (
  id         uuid primary key default gen_random_uuid(),
  draw_id    uuid not null references public.draws (id) on delete cascade,
  from_main  uuid references public.bracket_nodes (id) on delete cascade,
  from_xb    uuid references public.xb_nodes (id) on delete cascade,
  outcome    char(1) not null check (outcome in ('W', 'L')),
  to_node    uuid not null references public.xb_nodes (id) on delete cascade,
  to_slot    char(1) not null check (to_slot in ('a', 'b')),
  check ((from_main is null) <> (from_xb is null))
);
create index xb_feeds_main on public.xb_feeds (from_main);
create index xb_feeds_xb on public.xb_feeds (from_xb);
alter table public.matches add column xb_node uuid references public.xb_nodes (id) on delete set null;

alter table public.xb_nodes enable row level security;
alter table public.xb_feeds enable row level security;
create policy "published extra brackets are public" on public.xb_nodes
  for select using (exists (select 1 from public.draws d where d.id = draw_id
                            and (d.status = 'published' or public.hosts_tournament(d.tournament_id))));
create policy "published bracket wiring is public" on public.xb_feeds
  for select using (exists (select 1 from public.draws d where d.id = draw_id
                            and (d.status = 'published' or public.hosts_tournament(d.tournament_id))));
revoke insert, update, delete, truncate on public.xb_nodes, public.xb_feeds from anon, authenticated;

-- one feed; a source that never plays (first-round bye) makes the slot a bye
create function public.xb_wire(p_draw uuid, p_main uuid, p_xb uuid, p_outcome char, p_to uuid, p_slot char)
returns void language plpgsql security definer set search_path = '' as $$
declare bye boolean := false;
begin
  if p_main is not null and p_outcome = 'L' then
    select (n.round = 1 and (n.source_a = 'BYE' or n.source_b = 'BYE')) into bye from public.bracket_nodes n where n.id = p_main;
  end if;
  if bye then
    if p_slot = 'a' then update public.xb_nodes set a_bye = true where id = p_to;
    else update public.xb_nodes set b_bye = true where id = p_to; end if;
  else
    insert into public.xb_feeds (draw_id, from_main, from_xb, outcome, to_node, to_slot)
    values (p_draw, p_main, p_xb, p_outcome, p_to, p_slot);
  end if;
end
$$;
revoke execute on function public.xb_wire(uuid, uuid, uuid, char, uuid, char) from public, anon, authenticated;

-- nodes whose both slots are byes are never played; their winner slot downstream is a bye too
create function public.xb_settle_byes(p_draw uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  n public.xb_nodes;
  f public.xb_feeds;
  changed boolean := true;
begin
  while changed loop
    changed := false;
    for n in select * from public.xb_nodes where draw_id = p_draw and needed and a_bye and b_bye loop
      update public.xb_nodes set needed = false where id = n.id;
      for f in select * from public.xb_feeds where from_xb = n.id and outcome = 'W' loop
        if f.to_slot = 'a' then update public.xb_nodes set a_bye = true where id = f.to_node;
        else update public.xb_nodes set b_bye = true where id = f.to_node; end if;
        delete from public.xb_feeds where id = f.id;
      end loop;
      changed := true;
    end loop;
  end loop;
end
$$;
revoke execute on function public.xb_settle_byes(uuid) from public, anon, authenticated;

-- build the plate / losers bracket for a fresh knockout draw
create function public.xb_build(p_draw uuid, p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  k int;               -- main rounds
  size int;            -- main bracket size
  cnt int;
  lr int;              -- losers round
  j int;
  nid uuid;
  main_final uuid;
  gf uuid;
  reset uuid;
  last_lr uuid;
  mn record;
begin
  select max(round) into k from public.bracket_nodes where draw_id = p_draw;
  size := power(2, k)::int;
  select id into main_final from public.bracket_nodes where draw_id = p_draw and round = k;

  if p_kind = 'plate' then
    if k < 2 then raise exception 'A plate needs at least 3 teams.' using errcode = 'P0001'; end if;
    for r in 1 .. k - 1 loop
      cnt := size / power(2, r + 1)::int;
      for i in 0 .. cnt - 1 loop
        insert into public.xb_nodes (draw_id, bracket, round, idx, label)
        values (p_draw, 'plate', r, i, case when r = k - 1 then 'Plate final'
                                            when r = k - 2 then 'Plate semi-final ' || (i + 1)
                                            else 'Plate round ' || r || ' · ' || (i + 1) end)
        returning id into nid;
        if r = 1 then
          perform public.xb_wire(p_draw, (select id from public.bracket_nodes where draw_id = p_draw and round = 1 and idx = 2 * i), null, 'L', nid, 'a');
          perform public.xb_wire(p_draw, (select id from public.bracket_nodes where draw_id = p_draw and round = 1 and idx = 2 * i + 1), null, 'L', nid, 'b');
        else
          perform public.xb_wire(p_draw, null, (select id from public.xb_nodes where draw_id = p_draw and bracket = 'plate' and round = r - 1 and idx = 2 * i), 'W', nid, 'a');
          perform public.xb_wire(p_draw, null, (select id from public.xb_nodes where draw_id = p_draw and bracket = 'plate' and round = r - 1 and idx = 2 * i + 1), 'W', nid, 'b');
        end if;
      end loop;
    end loop;
  else
    -- losers bracket: 2(k-1) rounds. Odd rounds pair the survivors; even rounds bring in the
    -- losers of the next winners' round (in reverse order, to avoid early rematches).
    if k >= 2 then
      cnt := size / 4;
      for i in 0 .. cnt - 1 loop
        insert into public.xb_nodes (draw_id, bracket, round, idx, label)
        values (p_draw, 'losers', 1, i, 'Losers round 1 · ' || (i + 1)) returning id into nid;
        perform public.xb_wire(p_draw, (select id from public.bracket_nodes where draw_id = p_draw and round = 1 and idx = 2 * i), null, 'L', nid, 'a');
        perform public.xb_wire(p_draw, (select id from public.bracket_nodes where draw_id = p_draw and round = 1 and idx = 2 * i + 1), null, 'L', nid, 'b');
      end loop;
      for j in 1 .. k - 1 loop
        lr := 2 * j;
        cnt := size / power(2, j + 1)::int;
        for i in 0 .. cnt - 1 loop
          insert into public.xb_nodes (draw_id, bracket, round, idx, label)
          values (p_draw, 'losers', lr, i, case when lr = 2 * k - 2 then 'Losers final' else 'Losers round ' || lr || ' · ' || (i + 1) end)
          returning id into nid;
          perform public.xb_wire(p_draw, null, (select id from public.xb_nodes where draw_id = p_draw and bracket = 'losers' and round = lr - 1 and idx = i), 'W', nid, 'a');
          perform public.xb_wire(p_draw, (select id from public.bracket_nodes where draw_id = p_draw and round = j + 1 and idx = cnt - 1 - i), null, 'L', nid, 'b');
        end loop;
        if j < k - 1 then
          lr := 2 * j + 1;
          cnt := size / power(2, j + 2)::int;
          for i in 0 .. cnt - 1 loop
            insert into public.xb_nodes (draw_id, bracket, round, idx, label)
            values (p_draw, 'losers', lr, i, 'Losers round ' || lr || ' · ' || (i + 1)) returning id into nid;
            perform public.xb_wire(p_draw, null, (select id from public.xb_nodes where draw_id = p_draw and bracket = 'losers' and round = lr - 1 and idx = 2 * i), 'W', nid, 'a');
            perform public.xb_wire(p_draw, null, (select id from public.xb_nodes where draw_id = p_draw and bracket = 'losers' and round = lr - 1 and idx = 2 * i + 1), 'W', nid, 'b');
          end loop;
        end if;
      end loop;
      select id into last_lr from public.xb_nodes where draw_id = p_draw and bracket = 'losers' and round = 2 * k - 2;
    end if;
    insert into public.xb_nodes (draw_id, bracket, round, idx, label) values (p_draw, 'final', 1, 0, 'Grand final') returning id into gf;
    insert into public.xb_nodes (draw_id, bracket, round, idx, label, needed) values (p_draw, 'reset', 1, 0, 'Grand final · decider', false) returning id into reset;
    perform public.xb_wire(p_draw, main_final, null, 'W', gf, 'a');
    if last_lr is not null then
      perform public.xb_wire(p_draw, null, last_lr, 'W', gf, 'b');
    else
      perform public.xb_wire(p_draw, main_final, null, 'L', gf, 'b');       -- two teams: the final's loser gets a second life
    end if;
    update public.bracket_nodes set label = 'Winners'' final' where id = main_final;
  end if;
  perform public.xb_settle_byes(p_draw);
end
$$;
revoke execute on function public.xb_build(uuid, text) from public, anon, authenticated;

-- put a team into a slot; replaces an unstarted match if the team changes
create function public.xb_place(p_node uuid, p_slot char, p_entry uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare n public.xb_nodes;
begin
  select * into n from public.xb_nodes where id = p_node for update;
  if (case when p_slot = 'a' then n.entry_a else n.entry_b end) is not distinct from p_entry then return; end if;
  if n.match_id is not null then
    if public.ko_match_started(n.match_id) then
      raise exception 'This changes who plays "%", which has already started. Void that match first (admin), then correct this result.', n.label
        using errcode = 'P0001';
    end if;
    delete from public.matches where id = n.match_id;
    update public.xb_nodes set match_id = null where id = p_node;
  end if;
  if n.winner_entry is not null then perform public.xb_retract(p_node); end if;
  if p_slot = 'a' then update public.xb_nodes set entry_a = p_entry where id = p_node;
  else update public.xb_nodes set entry_b = p_entry where id = p_node; end if;
  perform public.xb_try(p_node);
end
$$;

-- both teams known → create the match; one team and a bye → it goes through
create function public.xb_try(p_node uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  n public.xb_nodes;
  c public.tournament_categories;
  mid uuid;
  f public.xb_feeds;
  through uuid;
begin
  select * into n from public.xb_nodes where id = p_node for update;
  if not n.needed then return; end if;
  if n.entry_a is not null and n.entry_b is not null then
    if n.match_id is null then
      select c2.* into c from public.draws d join public.tournament_categories c2 on c2.id = d.category_id where d.id = n.draw_id;
      mid := public.create_entry_match(n.draw_id, n.entry_a, n.entry_b,
                                       case when n.bracket = 'plate' then 'plate' else 'knockout' end::public.match_stage,
                                       n.label, null, n.round, null);
      update public.matches
         set xb_node = n.id,
             scoring = case when n.bracket in ('final', 'reset') then coalesce(c.final_scoring, c.knockout_scoring)
                            else c.knockout_scoring end
       where id = mid;
      update public.xb_nodes set match_id = mid where id = n.id;
    end if;
  elsif (n.entry_a is not null and n.b_bye) or (n.entry_b is not null and n.a_bye) then
    through := coalesce(n.entry_a, n.entry_b);
    update public.xb_nodes set winner_entry = through where id = n.id;
    for f in select * from public.xb_feeds where from_xb = n.id and outcome = 'W' loop
      perform public.xb_place(f.to_node, f.to_slot, through);
    end loop;
  end if;
end
$$;

-- take a node's result back out of the brackets after it
create function public.xb_retract(p_node uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare f public.xb_feeds;
begin
  update public.xb_nodes set winner_entry = null where id = p_node;
  for f in select * from public.xb_feeds where from_xb = p_node loop
    perform public.xb_clear(f.to_node, f.to_slot);
  end loop;
  -- a grand final result also decides whether the decider is needed
  if exists (select 1 from public.xb_nodes where id = p_node and bracket = 'final') then
    perform public.xb_clear(x.id, 'a'), public.xb_clear(x.id, 'b')
      from public.xb_nodes x where x.draw_id = (select draw_id from public.xb_nodes where id = p_node) and x.bracket = 'reset';
  end if;
end
$$;

create function public.xb_clear(p_node uuid, p_slot char)
returns void language plpgsql security definer set search_path = '' as $$
declare n public.xb_nodes;
begin
  select * into n from public.xb_nodes where id = p_node for update;
  if (case when p_slot = 'a' then n.entry_a else n.entry_b end) is null then return; end if;
  if n.match_id is not null then
    if public.ko_match_started(n.match_id) then
      raise exception '"%" has already started with this team in it. Void that match first (admin), then change this result.', n.label
        using errcode = 'P0001';
    end if;
    delete from public.matches where id = n.match_id;
  end if;
  if n.winner_entry is not null then perform public.xb_retract(p_node); end if;
  if p_slot = 'a' then update public.xb_nodes set entry_a = null, match_id = null where id = p_node;
  else update public.xb_nodes set entry_b = null, match_id = null where id = p_node; end if;
end
$$;
revoke execute on function public.xb_place(uuid, char, uuid) from public, anon, authenticated;
revoke execute on function public.xb_try(uuid) from public, anon, authenticated;
revoke execute on function public.xb_retract(uuid) from public, anon, authenticated;
revoke execute on function public.xb_clear(uuid, char) from public, anon, authenticated;

-- results move teams through the extra brackets
create function public.xb_on_result()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  f public.xb_feeds;
  win uuid;
  lose uuid;
  n public.xb_nodes;
  reset_node uuid;
begin
  if new.draw_id is null or (new.bracket_node is null and new.xb_node is null) then return null; end if;
  if not exists (select 1 from public.draws where id = new.draw_id and extra is not null) then return null; end if;
  if new.status = 'final' and new.winner is not null then
    if old.status = 'final' and old.winner is not distinct from new.winner then return null; end if;
    win := case new.winner when 'a' then new.entry_a else new.entry_b end;
    lose := case new.winner when 'a' then new.entry_b else new.entry_a end;
    if new.xb_node is not null then
      select * into n from public.xb_nodes where id = new.xb_node;
      if n.winner_entry is not null and n.winner_entry <> win then perform public.xb_retract(n.id); end if;
      update public.xb_nodes set winner_entry = win where id = n.id;
      if n.bracket = 'final' then
        select id into reset_node from public.xb_nodes where draw_id = n.draw_id and bracket = 'reset';
        if win = n.entry_b then                        -- the losers' champion beat the unbeaten team: one more
          update public.xb_nodes set needed = true where id = reset_node;
          perform public.xb_place(reset_node, 'a', n.entry_a);
          perform public.xb_place(reset_node, 'b', n.entry_b);
        else
          perform public.xb_clear(reset_node, 'a');
          perform public.xb_clear(reset_node, 'b');
          update public.xb_nodes set needed = false where id = reset_node;
        end if;
      end if;
    end if;
    for f in select * from public.xb_feeds where (from_main = new.bracket_node or from_xb = new.xb_node) loop
      perform public.xb_place(f.to_node, f.to_slot, case f.outcome when 'W' then win else lose end);
    end loop;
  elsif old.status = 'final' and old.winner is not null and (new.status <> 'final' or new.winner is null) then
    if new.xb_node is not null then perform public.xb_retract(new.xb_node); end if;
    for f in select * from public.xb_feeds where (from_main = new.bracket_node or from_xb = new.xb_node) loop
      perform public.xb_clear(f.to_node, f.to_slot);
    end loop;
  end if;
  return null;
end
$$;
revoke execute on function public.xb_on_result() from public, anon, authenticated;
create trigger matches_xb_result after update on public.matches
  for each row execute function public.xb_on_result();

-- pickleball draws: the padel formats as before, plus plate and double elimination
create function public.pb_generate_draw(p_category uuid, p_format text default 'groups_knockout', p_group_size int default 4,
                                        p_qualifiers int default 2, p_seeding text default 'snake')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  d uuid;
  c public.tournament_categories;
begin
  select * into c from public.tournament_categories where id = p_category;
  if c.id is null then raise exception 'Category not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(c.tournament_id);
  if p_format in ('americano', 'mexicano') then raise exception 'Americano and Mexicano are played in rounds: generate each round instead.' using errcode = 'P0001'; end if;
  if p_format in ('ladder', 'league') then raise exception 'Ladders and leagues have no draw.' using errcode = 'P0001'; end if;
  if p_format not in ('knockout_plate', 'double_elim') then
    return public.generate_draw(p_category, p_format, p_group_size, p_qualifiers, p_seeding);
  end if;
  if p_format = 'double_elim' and not (c.division::text in ('MS', 'WS'))
     and (select pb_system from public.tournaments where id = c.tournament_id) = 'rally' then
    raise exception 'Rally scoring isn''t allowed in double-elimination doubles.' using errcode = 'P0001';
  end if;
  d := public.generate_draw(p_category, 'knockout', p_group_size, p_qualifiers, p_seeding);
  update public.draws set extra = case p_format when 'knockout_plate' then 'plate' else 'double_elim' end where id = d;
  perform public.xb_build(d, case p_format when 'knockout_plate' then 'plate' else 'double_elim' end);
  return d;
end
$$;
revoke execute on function public.pb_generate_draw(uuid, text, int, int, text) from public, anon;
grant execute on function public.pb_generate_draw(uuid, text, int, int, text) to authenticated;

-- ════ 3. Americano and Mexicano ═════════════════════════════════════════
-- Individual players; the app makes every round. Partners change each round,
-- everyone plays a single game, and a player's total is the points THEIR side
-- scored in every game they played. Sit-outs rotate: whoever has sat out the
-- most plays next. Americano mixes partners and opponents as evenly as it can;
-- Mexicano pairs by the table (1st+4th v 2nd+3rd on each court).
create function public.pb_social_stats(p_category uuid)
returns table (player_id text, played int, won int, points_for int, points_against int)
language sql stable security definer set search_path = '' as $$
  with ps as (
    select ep.player_id from public.entry_players ep join public.entries e on e.id = ep.entry_id
     where e.category_id = p_category and e.status = 'confirmed' and ep.active
  ),
  sides as (
    select m.a1 as p, m.games_a as f, m.games_b as g, m.winner = 'a' as w, m.status, m.result from public.matches m where m.category_id = p_category and m.stage = 'americano'
    union all select m.a2, m.games_a, m.games_b, m.winner = 'a', m.status, m.result from public.matches m where m.category_id = p_category and m.stage = 'americano'
    union all select m.b1, m.games_b, m.games_a, m.winner = 'b', m.status, m.result from public.matches m where m.category_id = p_category and m.stage = 'americano'
    union all select m.b2, m.games_b, m.games_a, m.winner = 'b', m.status, m.result from public.matches m where m.category_id = p_category and m.stage = 'americano'
  )
  select ps.player_id,
         count(s.p) filter (where s.status = 'final' and s.result <> 'cancelled')::int,
         count(s.p) filter (where s.status = 'final' and s.w)::int,
         coalesce(sum(s.f) filter (where s.status = 'final' and s.result = 'played'), 0)::int,
         coalesce(sum(s.g) filter (where s.status = 'final' and s.result = 'played'), 0)::int
    from ps left join sides s on s.p = ps.player_id
   group by ps.player_id
$$;

create function public.pb_social_standings(p_category uuid)
returns table (player_id text, full_name text, played int, won int, points_for int, points_against int, sat_out int, rank int)
language sql stable security definer set search_path = '' as $$
  with r as (select coalesce(max(draw_round), 0) as n from public.matches
              where category_id = p_category and stage = 'americano' and status = 'final'),
  st as (select s.*, p.full_name from public.pb_social_stats(p_category) s join public.players p on p.id = s.player_id)
  select st.player_id, st.full_name, st.played, st.won, st.points_for, st.points_against,
         greatest(0, (select n from r) - (select count(distinct m.draw_round) from public.matches m
                    where m.category_id = p_category and m.stage = 'americano' and m.status = 'final'
                      and st.player_id in (m.a1, m.a2, m.b1, m.b2)))::int,
         (row_number() over (order by st.points_for desc, st.won desc, st.points_for - st.points_against desc, st.full_name))::int
    from st
$$;

create function public.pb_social_next_round(p_category uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  t public.tournaments;
  players text[];
  courts text[];
  n int; nc int; rnd int;
  play text[];
  arr text[];
  best text[];
  cost int; best_cost int;
  partner jsonb := '{}';
  opp jsonb := '{}';
  m record;
  q int;
  pr text;
  pk text;
  p1 text; p2 text; p3 text; p4 text;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null then raise exception 'Category not found.' using errcode = 'P0001'; end if;
  t := public.require_host_of(c.tournament_id);
  if c.format not in ('americano', 'mexicano') then raise exception 'Rounds are for Americano and Mexicano.' using errcode = 'P0001'; end if;
  if t.status in ('completed', 'submitted', 'cancelled') then raise exception 'The tournament is over.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.matches where category_id = p_category and stage = 'americano' and status not in ('final', 'voided')) then
    raise exception 'Finish every game of this round first.' using errcode = 'P0001';
  end if;
  players := array(select ep.player_id from public.entry_players ep join public.entries e on e.id = ep.entry_id
                    where e.category_id = p_category and e.status = 'confirmed' and ep.active order by ep.player_id);
  n := coalesce(cardinality(players), 0);
  if n < 4 then raise exception 'You need at least 4 players.' using errcode = 'P0001'; end if;
  courts := array(select name from public.tournament_courts where tournament_id = t.id order by sort, name);
  nc := least(n / 4, coalesce(c.social_courts, nullif(cardinality(courts), 0), n / 4));
  select coalesce(max(draw_round), 0) + 1 into rnd from public.matches where category_id = p_category and stage = 'americano';

  -- who plays: most sit-outs first, then fewest games, then chance
  play := array(
    select s.player_id from public.pb_social_stats(p_category) s
     order by (rnd - 1) - (select count(*) from public.matches mm where mm.category_id = p_category and mm.stage = 'americano'
                            and mm.status <> 'voided' and s.player_id in (mm.a1, mm.a2, mm.b1, mm.b2)) desc,
              s.played, random()
     limit nc * 4);

  if c.format = 'mexicano' and rnd > 1 then
    -- by the table: 1+4 v 2+3, 5+8 v 6+7, ...
    best := array(select x from unnest(play) x join public.pb_social_standings(p_category) st on st.player_id = x order by st.rank);
    best := array(select best[g * 4 + k] from generate_series(0, nc - 1) g, unnest(array[1, 4, 2, 3]) with ordinality u(k, o) order by g, o);
  else
    -- history of partners and opponents
    for m in select a1, a2, b1, b2 from public.matches where category_id = p_category and stage = 'americano' and status <> 'voided' loop
      foreach pk in array array[least(m.a1, m.a2) || '|' || greatest(m.a1, m.a2), least(m.b1, m.b2) || '|' || greatest(m.b1, m.b2)] loop
        partner := partner || jsonb_build_object(pk, coalesce((partner ->> pk)::int, 0) + 1);
      end loop;
      foreach pk in array array[least(m.a1, m.b1) || '|' || greatest(m.a1, m.b1), least(m.a1, m.b2) || '|' || greatest(m.a1, m.b2),
                                least(m.a2, m.b1) || '|' || greatest(m.a2, m.b1), least(m.a2, m.b2) || '|' || greatest(m.a2, m.b2)] loop
        opp := opp || jsonb_build_object(pk, coalesce((opp ->> pk)::int, 0) + 1);
      end loop;
    end loop;
    best_cost := null;
    for attempt in 1 .. case when rnd = 1 then 1 else 400 end loop
      arr := array(select x from unnest(play) x order by random());
      cost := 0;
      for q in 0 .. nc - 1 loop
        p1 := arr[q * 4 + 1]; p2 := arr[q * 4 + 2]; p3 := arr[q * 4 + 3]; p4 := arr[q * 4 + 4];
        cost := cost + 100 * coalesce((partner ->> (least(p1, p2) || '|' || greatest(p1, p2)))::int, 0)
                     + 100 * coalesce((partner ->> (least(p3, p4) || '|' || greatest(p3, p4)))::int, 0)
                     + 10 * (coalesce((opp ->> (least(p1, p3) || '|' || greatest(p1, p3)))::int, 0)
                           + coalesce((opp ->> (least(p1, p4) || '|' || greatest(p1, p4)))::int, 0)
                           + coalesce((opp ->> (least(p2, p3) || '|' || greatest(p2, p3)))::int, 0)
                           + coalesce((opp ->> (least(p2, p4) || '|' || greatest(p2, p4)))::int, 0));
      end loop;
      if best_cost is null or cost < best_cost then best_cost := cost; best := arr; end if;
      exit when best_cost = 0;
    end loop;
  end if;

  for q in 0 .. nc - 1 loop
    insert into public.matches (tournament_id, category_id, stage, round_label, played_on, a1, a2, b1, b2, draw_round, court)
    values (t.id, p_category, 'americano', 'Round ' || rnd, greatest(t.starts_on, least(t.ends_on, current_date)),
            best[q * 4 + 1], best[q * 4 + 2], best[q * 4 + 3], best[q * 4 + 4], rnd,
            left(coalesce(courts[q + 1], 'Court ' || (q + 1)), 30));
  end loop;
  perform public.write_audit('pb_social_round', jsonb_build_object('category', p_category, 'round', rnd), '');
  return rnd;
end
$$;

create function public.pb_social_undo_round(p_category uuid)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  rnd int;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null then raise exception 'Category not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(c.tournament_id);
  select max(draw_round) into rnd from public.matches where category_id = p_category and stage = 'americano';
  if rnd is null then raise exception 'There is no round to take back.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.matches where category_id = p_category and stage = 'americano' and draw_round = rnd
             and (status <> 'scheduled' or jsonb_array_length(sets) > 0)) then
    raise exception 'Round % has started, so it can''t be taken back.', rnd using errcode = 'P0001';
  end if;
  delete from public.matches where category_id = p_category and stage = 'americano' and draw_round = rnd;
  return rnd;
end
$$;
revoke execute on function public.pb_social_next_round(uuid) from public, anon;
grant execute on function public.pb_social_next_round(uuid) to authenticated;
revoke execute on function public.pb_social_undo_round(uuid) from public, anon;
grant execute on function public.pb_social_undo_round(uuid) to authenticated;
revoke execute on function public.pb_social_stats(uuid) from public, anon, authenticated;

-- ════ 4. ladder (singles) ═══════════════════════════════════════════════
-- A standing list. A player may challenge someone up to ladder_range places
-- above; the challenged player has ladder_days to reply. Winning as the
-- challenger takes the higher place (everyone in between drops one). Declining,
-- or not replying in time, drops the challenged player one place.
create table public.ladder_positions (
  category_id uuid not null references public.tournament_categories (id) on delete cascade,
  entry_id    uuid not null references public.entries (id) on delete cascade,
  position    int not null check (position >= 1),
  primary key (category_id, entry_id),
  constraint ladder_positions_unique unique (category_id, position) deferrable initially deferred
);
create table public.ladder_challenges (
  id          uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.tournament_categories (id) on delete cascade,
  challenger  uuid not null references public.entries (id) on delete cascade,
  challenged  uuid not null references public.entries (id) on delete cascade,
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'expired', 'played', 'cancelled')),
  created_at  timestamptz not null default now(),
  respond_by  timestamptz not null,
  responded_at timestamptz,
  match_id    uuid references public.matches (id) on delete set null,
  check (challenger <> challenged)
);
create index ladder_challenges_cat on public.ladder_challenges (category_id, created_at desc);
alter table public.ladder_positions enable row level security;
alter table public.ladder_challenges enable row level security;
create policy "ladders are public with their tournament" on public.ladder_positions for select
  using (exists (select 1 from public.tournament_categories c where c.id = category_id and public.can_see_tournament(c.tournament_id)));
create policy "ladder challenges are public with their tournament" on public.ladder_challenges for select
  using (exists (select 1 from public.tournament_categories c where c.id = category_id and public.can_see_tournament(c.tournament_id)));
revoke insert, update, delete, truncate on public.ladder_positions, public.ladder_challenges from anon, authenticated;

-- confirmed entries join at the bottom; withdrawing closes the gap
create function public.ladder_on_entry()
returns trigger language plpgsql security definer set search_path = '' as $$
declare pos int;
begin
  if not exists (select 1 from public.tournament_categories where id = new.category_id and format = 'ladder') then return null; end if;
  if new.status = 'confirmed' and not exists (select 1 from public.ladder_positions where entry_id = new.id) then
    insert into public.ladder_positions (category_id, entry_id, position)
    values (new.category_id, new.id, coalesce((select max(position) from public.ladder_positions where category_id = new.category_id), 0) + 1);
  elsif new.status in ('withdrawn', 'cancelled') then
    select position into pos from public.ladder_positions where entry_id = new.id;
    if pos is not null then
      delete from public.ladder_positions where entry_id = new.id;
      update public.ladder_positions set position = position - 1 where category_id = new.category_id and position > pos;
      update public.ladder_challenges set status = 'cancelled' where status in ('pending', 'accepted') and new.id in (challenger, challenged);
    end if;
  end if;
  return null;
end
$$;
revoke execute on function public.ladder_on_entry() from public, anon, authenticated;
create trigger entries_ladder after insert or update of status on public.entries
  for each row execute function public.ladder_on_entry();

create function public.ladder_drop_one(p_category uuid, p_entry uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare pos int;
begin
  select position into pos from public.ladder_positions where category_id = p_category and entry_id = p_entry;
  if pos is null or not exists (select 1 from public.ladder_positions where category_id = p_category and position = pos + 1) then return; end if;
  update public.ladder_positions set position = case when entry_id = p_entry then pos + 1 else pos end
   where category_id = p_category and position in (pos, pos + 1);
end
$$;
revoke execute on function public.ladder_drop_one(uuid, uuid) from public, anon, authenticated;

-- the caller's entry in a category (or null)
create function public.my_entry(p_category uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select e.id from public.entries e join public.entry_players ep on ep.entry_id = e.id and ep.active
   where e.category_id = p_category and e.status = 'confirmed' and ep.player_id = public.current_player_id() limit 1
$$;

create function public.ladder_challenge(p_category uuid, p_target uuid, p_challenger uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  t public.tournaments;
  me uuid;
  pa int; pb int;
  cid uuid;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null or c.format <> 'ladder' then raise exception 'Ladder not found.' using errcode = 'P0001'; end if;
  select * into t from public.tournaments where id = c.tournament_id;
  if t.status not in ('open', 'closed', 'live') then raise exception 'This ladder isn''t running.' using errcode = 'P0001'; end if;
  if p_challenger is not null then
    perform public.require_host_of(c.tournament_id);
    me := p_challenger;
  else
    me := public.my_entry(p_category);
    if me is null then raise exception 'Join the ladder first.' using errcode = 'P0001'; end if;
  end if;
  select position into pa from public.ladder_positions where category_id = p_category and entry_id = me;
  select position into pb from public.ladder_positions where category_id = p_category and entry_id = p_target;
  if pa is null or pb is null then raise exception 'Both players must be on the ladder.' using errcode = 'P0001'; end if;
  if pb >= pa then raise exception 'You can only challenge players above you.' using errcode = 'P0001'; end if;
  if pa - pb > c.ladder_range then
    raise exception 'You can challenge up to % places above you.', c.ladder_range using errcode = 'P0001';
  end if;
  if exists (select 1 from public.ladder_challenges where category_id = p_category and status in ('pending', 'accepted')
             and (challenger in (me, p_target) or challenged in (me, p_target))) then
    raise exception 'One of you already has an open challenge. Finish it first.' using errcode = 'P0001';
  end if;
  insert into public.ladder_challenges (category_id, challenger, challenged, respond_by)
  values (p_category, me, p_target, now() + make_interval(days => c.ladder_days)) returning id into cid;
  perform public.enqueue_email(ep.player_id, 'ladder_challenge', jsonb_build_object(
      'tournament', t.name, 'tournament_id', t.id, 'category_id', p_category, 'challenge_id', cid, 'days', c.ladder_days,
      'from_name', (select string_agg(p.full_name, ' & ') from public.entry_players x join public.players p on p.id = x.player_id
                     where x.entry_id = me and x.active)))
    from public.entry_players ep where ep.entry_id = p_target and ep.active;
  return cid;
end
$$;

create function public.ladder_respond(p_challenge uuid, p_accept boolean)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  ch public.ladder_challenges;
  c public.tournament_categories;
  t public.tournaments;
  mid uuid;
begin
  select * into ch from public.ladder_challenges where id = p_challenge for update;
  if ch.id is null then raise exception 'Challenge not found.' using errcode = 'P0001'; end if;
  select * into c from public.tournament_categories where id = ch.category_id;
  select * into t from public.tournaments where id = c.tournament_id;
  if not coalesce(public.hosts_tournament(t.id) or public.my_entry(ch.category_id) = ch.challenged, false) then
    raise exception 'Only the challenged player (or the host) can reply.' using errcode = '42501';
  end if;
  if ch.status <> 'pending' then raise exception 'This challenge was already %.', ch.status using errcode = 'P0001'; end if;
  if not p_accept then
    update public.ladder_challenges set status = 'declined', responded_at = now() where id = ch.id;
    perform public.ladder_drop_one(ch.category_id, ch.challenged);
    return null;
  end if;
  insert into public.matches (tournament_id, category_id, stage, round_label, played_on, a1, b1, entry_a, entry_b, court)
  values (t.id, ch.category_id, 'ladder', 'Ladder challenge', greatest(t.starts_on, least(t.ends_on, current_date)),
          (select player_id from public.entry_players where entry_id = ch.challenger and active limit 1),
          (select player_id from public.entry_players where entry_id = ch.challenged and active limit 1),
          ch.challenger, ch.challenged, '')
  returning id into mid;
  update public.ladder_challenges set status = 'accepted', responded_at = now(), match_id = mid where id = ch.id;
  return mid;
end
$$;

-- either player (or the host) reports the final score of an accepted challenge
create function public.ladder_report(p_challenge uuid, p_sets jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  ch public.ladder_challenges;
  m public.matches;
  sc text;
  why text;
begin
  select * into ch from public.ladder_challenges where id = p_challenge for update;
  if ch.id is null or ch.match_id is null then raise exception 'That challenge has no match yet.' using errcode = 'P0001'; end if;
  if ch.status <> 'accepted' then raise exception 'This challenge is %.', ch.status using errcode = 'P0001'; end if;
  select * into m from public.matches where id = ch.match_id for update;
  if not coalesce(public.hosts_tournament(m.tournament_id) or public.my_entry(ch.category_id) in (ch.challenger, ch.challenged), false) then
    raise exception 'Only the two players (or the host) can report this score.' using errcode = '42501';
  end if;
  select coalesce(m.scoring, c.scoring) into sc from public.tournament_categories c where c.id = m.category_id;
  why := public.score_problem(p_sets, sc, true);
  if why is not null then raise exception '%', why using errcode = 'P0001'; end if;
  insert into public.score_events (match_id, client_id, actor, actor_email, kind, payload, before, after_version)
  values (m.id, gen_random_uuid(), auth.uid(), public.current_email(), 'set_score', jsonb_build_object('sets', p_sets, 'status', 'final'),
          jsonb_build_object('sets', m.sets, 'live_state', m.live_state, 'status', m.status, 'version', m.version), m.version + 1);
  update public.matches set sets = p_sets, status = 'final', result = 'played', version = version + 1,
         started_at = coalesce(started_at, now()), finished_at = now(), score_updated_at = now(), score_updated_by = auth.uid()
   where id = m.id;
end
$$;

-- a finished challenge moves the ladder
create function public.ladder_on_result()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ch public.ladder_challenges;
  pa int; pb int;
begin
  if new.stage <> 'ladder' or new.status <> 'final' or new.winner is null then return null; end if;
  if old.status = 'final' then return null; end if;                  -- applied once
  select * into ch from public.ladder_challenges where match_id = new.id for update;
  if ch.id is null or ch.status <> 'accepted' then return null; end if;
  update public.ladder_challenges set status = 'played' where id = ch.id;
  if new.winner = 'a' then                                            -- the challenger won: takes the place
    select position into pa from public.ladder_positions where entry_id = ch.challenger;
    select position into pb from public.ladder_positions where entry_id = ch.challenged;
    if pa is not null and pb is not null and pa > pb then
      update public.ladder_positions set position = case when entry_id = ch.challenger then pb else position + 1 end
       where category_id = ch.category_id and position between pb and pa and (entry_id = ch.challenger or position < pa);
    end if;
  end if;
  return null;
end
$$;
revoke execute on function public.ladder_on_result() from public, anon, authenticated;
create trigger matches_ladder_result after update on public.matches
  for each row execute function public.ladder_on_result();

create function public.expire_ladder_challenges()
returns int language plpgsql security definer set search_path = '' as $$
declare ch public.ladder_challenges; n int := 0;
begin
  for ch in select * from public.ladder_challenges where status = 'pending' and respond_by <= now() for update loop
    update public.ladder_challenges set status = 'expired', responded_at = now() where id = ch.id;
    perform public.ladder_drop_one(ch.category_id, ch.challenged);
    n := n + 1;
  end loop;
  return n;
end
$$;
revoke execute on function public.expire_ladder_challenges() from public, anon, authenticated;
select cron.schedule('expire-ladder-challenges', '*/30 * * * *', 'select public.expire_ladder_challenges()');

-- host: put players in a starting order (e.g. by ability) before challenges begin
create function public.ladder_set_order(p_category uuid, p_entries uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare c public.tournament_categories;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null or c.format <> 'ladder' then raise exception 'Ladder not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(c.tournament_id);
  if (select count(*) from public.ladder_positions where category_id = p_category) <> cardinality(p_entries)
     or exists (select 1 from public.ladder_positions where category_id = p_category and not (entry_id = any (p_entries))) then
    raise exception 'List every player on the ladder exactly once.' using errcode = '22023';
  end if;
  update public.ladder_positions lp set position = x.o
    from unnest(p_entries) with ordinality x(e, o) where lp.category_id = p_category and lp.entry_id = x.e;
end
$$;

revoke execute on function public.ladder_challenge(uuid, uuid, uuid) from public, anon;
grant execute on function public.ladder_challenge(uuid, uuid, uuid) to authenticated;
revoke execute on function public.ladder_respond(uuid, boolean) from public, anon;
grant execute on function public.ladder_respond(uuid, boolean) to authenticated;
revoke execute on function public.ladder_report(uuid, jsonb) from public, anon;
grant execute on function public.ladder_report(uuid, jsonb) to authenticated;
revoke execute on function public.ladder_set_order(uuid, uuid[]) from public, anon;
grant execute on function public.ladder_set_order(uuid, uuid[]) to authenticated;

-- ════ 5. league play ════════════════════════════════════════════════════
-- Squads meet in ties. A tie is a fixed set of rubbers (default: men's and
-- women's singles, men's, women's and mixed doubles). One point per rubber won;
-- the tie goes to the squad with more. League table: 3 for a win, 1 for a draw
-- (even rubber sets with deciders off), 0 for a loss; ordered by points, rubbers
-- won, game difference, point difference, head-to-head, then name.
-- An even set that finishes level is settled by a decider: one game to 11, any
-- two eligible players a side, recorded as its own match.
create table public.squads (
  id          uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.tournament_categories (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 40),
  created_at  timestamptz not null default now(),
  unique (category_id, name)
);
create table public.squad_players (
  squad_id    uuid not null references public.squads (id) on delete cascade,
  category_id uuid not null references public.tournament_categories (id) on delete cascade,
  player_id   text not null references public.players (id),
  primary key (squad_id, player_id),
  unique (category_id, player_id)                              -- one squad per player per league
);
create table public.ties (
  id           uuid primary key default gen_random_uuid(),
  category_id  uuid not null references public.tournament_categories (id) on delete cascade,
  round        int not null,
  home         uuid not null references public.squads (id) on delete cascade,
  away         uuid not null references public.squads (id) on delete cascade,
  scheduled_on date,
  check (home <> away)
);
create index ties_category on public.ties (category_id, round);
create table public.tie_rubbers (
  tie_id      uuid not null references public.ties (id) on delete cascade,
  no          int not null,
  kind        text not null check (kind in ('MS', 'WS', 'MD', 'WD', 'XD', 'DEC')),
  home_players text[],
  away_players text[],
  match_id    uuid references public.matches (id) on delete set null,
  conceded    char(1) check (conceded in ('h', 'a')),          -- that side couldn't field it: the other wins at the minimum margin
  primary key (tie_id, no)
);
alter table public.squads enable row level security;
alter table public.squad_players enable row level security;
alter table public.ties enable row level security;
alter table public.tie_rubbers enable row level security;
create policy "squads are public" on public.squads for select
  using (exists (select 1 from public.tournament_categories c where c.id = category_id and public.can_see_tournament(c.tournament_id)));
create policy "squad players are public" on public.squad_players for select
  using (exists (select 1 from public.tournament_categories c where c.id = category_id and public.can_see_tournament(c.tournament_id)));
create policy "ties are public" on public.ties for select
  using (exists (select 1 from public.tournament_categories c where c.id = category_id and public.can_see_tournament(c.tournament_id)));
create policy "rubbers are public" on public.tie_rubbers for select
  using (exists (select 1 from public.ties t join public.tournament_categories c on c.id = t.category_id
                 where t.id = tie_id and public.can_see_tournament(c.tournament_id)));
revoke insert, update, delete, truncate on public.squads, public.squad_players, public.ties, public.tie_rubbers from anon, authenticated;

create function public.league_cat(p_category uuid)
returns public.tournament_categories language plpgsql security definer set search_path = '' as $$
declare c public.tournament_categories;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null or c.format <> 'league' then raise exception 'League not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(c.tournament_id);
  return c;
end
$$;
revoke execute on function public.league_cat(uuid) from public, anon, authenticated;

create function public.league_save_squad(p_category uuid, p_squad uuid, p_name text, p_players text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.tournament_categories := public.league_cat(p_category);
  sid uuid := p_squad;
  bad text;
begin
  if sid is null then
    insert into public.squads (category_id, name) values (p_category, btrim(p_name)) returning id into sid;
  else
    update public.squads set name = btrim(p_name) where id = sid and category_id = p_category;
    if not found then raise exception 'Squad not found.' using errcode = 'P0001'; end if;
  end if;
  if p_players is not null then
    select p.full_name into bad from unnest(p_players) x join public.squad_players sp on sp.player_id = x and sp.category_id = p_category and sp.squad_id <> sid
      join public.players p on p.id = x limit 1;
    if bad is not null then raise exception '% is already in another squad.', bad using errcode = 'P0001'; end if;
    delete from public.squad_players where squad_id = sid and not (player_id = any (p_players));
    insert into public.squad_players (squad_id, category_id, player_id)
    select sid, p_category, x from unnest(p_players) x on conflict do nothing;
  end if;
  return sid;
end
$$;

create function public.league_delete_squad(p_squad uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare cat uuid;
begin
  select category_id into cat from public.squads where id = p_squad;
  if cat is null then raise exception 'Squad not found.' using errcode = 'P0001'; end if;
  perform public.league_cat(cat);
  if exists (select 1 from public.ties where home = p_squad or away = p_squad) then
    raise exception 'This squad has fixtures. Clear the fixtures first.' using errcode = 'P0001';
  end if;
  delete from public.squads where id = p_squad;
end
$$;

-- Every squad plays every other (circle method), once or home and away.
create function public.league_generate_fixtures(p_category uuid, p_double boolean default false,
                                                p_first date default null, p_days int default 7)
returns int language plpgsql security definer set search_path = '' as $$
declare
  c public.tournament_categories := public.league_cat(p_category);
  t public.tournaments;
  s uuid[];
  n int;
  rounds int;
  r int; i int;
  h uuid; a uuid;
  tid uuid;
  made int := 0;
  legs int := case when p_double then 2 else 1 end;
begin
  select * into t from public.tournaments where id = c.tournament_id;
  if exists (select 1 from public.tie_rubbers tr join public.ties x on x.id = tr.tie_id
             where x.category_id = p_category and (tr.match_id is not null or tr.conceded is not null)) then
    raise exception 'Ties have results already, so the fixtures can''t be redrawn.' using errcode = 'P0001';
  end if;
  delete from public.ties where category_id = p_category;
  s := array(select id from public.squads where category_id = p_category order by random());
  n := coalesce(cardinality(s), 0);
  if n < 2 then raise exception 'Add at least two squads.' using errcode = 'P0001'; end if;
  if n % 2 = 1 then s := s || null::uuid; n := n + 1; end if;          -- a bye each round
  rounds := n - 1;
  for leg in 1 .. legs loop
    for r in 0 .. rounds - 1 loop
      for i in 0 .. n / 2 - 1 loop
        h := s[i + 1]; a := s[n - i];
        if h is not null and a is not null then
          if (r % 2 = 1 and i = 0) <> (leg = 2) then tid := h; h := a; a := tid; end if;   -- balance home and away
          insert into public.ties (category_id, round, home, away, scheduled_on)
          values (p_category, (leg - 1) * rounds + r + 1, h, a,
                  coalesce(p_first, t.starts_on) + ((leg - 1) * rounds + r) * greatest(p_days, 0))
          returning id into tid;
          insert into public.tie_rubbers (tie_id, no, kind)
          select tid, o, k from unnest(c.league_rubbers) with ordinality u(k, o);
          made := made + 1;
        end if;
      end loop;
      s := array[s[1]] || s[n:n] || s[2:n - 1];                        -- rotate everyone but the first
    end loop;
  end loop;
  return made;
end
$$;

-- p_lineup: [{"no": 1, "players": ["P01001"]}, {"no": 3, "players": ["P01002","P01003"]}, ...]
create function public.league_set_lineup(p_tie uuid, p_side text, p_lineup jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  x public.ties;
  c public.tournament_categories;
  t public.tournaments;
  sq uuid;
  item jsonb;
  ru public.tie_rubbers;
  ps text[];
  g text;
  mid uuid;
begin
  select * into x from public.ties where id = p_tie for update;
  if x.id is null then raise exception 'Tie not found.' using errcode = 'P0001'; end if;
  c := public.league_cat(x.category_id);
  select * into t from public.tournaments where id = c.tournament_id;
  if p_side not in ('home', 'away') then raise exception 'Say home or away.' using errcode = '22023'; end if;
  sq := case p_side when 'home' then x.home else x.away end;
  for item in select * from jsonb_array_elements(coalesce(p_lineup, '[]')) loop
    select * into ru from public.tie_rubbers where tie_id = p_tie and no = (item ->> 'no')::int for update;
    if ru.tie_id is null or ru.kind = 'DEC' then raise exception 'Rubber % isn''t part of this tie.', item ->> 'no' using errcode = 'P0001'; end if;
    if ru.match_id is not null and public.ko_match_started(ru.match_id) then
      raise exception 'Rubber % has started; its lineup is fixed.', ru.no using errcode = 'P0001';
    end if;
    ps := array(select jsonb_array_elements_text(item -> 'players'));
    if cardinality(ps) <> (case when ru.kind in ('MS', 'WS') then 1 else 2 end) then
      raise exception 'Rubber % (%) needs % player(s).', ru.no, ru.kind, case when ru.kind in ('MS', 'WS') then 1 else 2 end using errcode = '22023';
    end if;
    if cardinality(ps) = 2 and ps[1] = ps[2] then raise exception 'Rubber %: pick two different players.', ru.no using errcode = '22023'; end if;
    if exists (select 1 from unnest(ps) p where not exists (select 1 from public.squad_players sp where sp.squad_id = sq and sp.player_id = p)) then
      raise exception 'Rubber %: every player must be in the squad.', ru.no using errcode = '22023';
    end if;
    select string_agg(pl.gender::text, '' order by pl.gender::text) into g from unnest(ps) p join public.players pl on pl.id = p;
    if (ru.kind in ('MS', 'MD') and g !~ '^M+$') or (ru.kind in ('WS', 'WD') and g !~ '^F+$') or (ru.kind = 'XD' and g <> 'FM') then
      raise exception 'Rubber % (%): the players don''t fit that rubber (%).', ru.no, ru.kind,
        case ru.kind when 'XD' then 'one man and one woman' when 'MS' then 'a man' when 'WS' then 'a woman' when 'MD' then 'two men' else 'two women' end
        using errcode = '22023';
    end if;
    if p_side = 'home' then update public.tie_rubbers set home_players = ps, conceded = null where tie_id = p_tie and no = ru.no;
    else update public.tie_rubbers set away_players = ps, conceded = null where tie_id = p_tie and no = ru.no; end if;
    select * into ru from public.tie_rubbers where tie_id = p_tie and no = ru.no;
    if ru.match_id is not null then
      delete from public.matches where id = ru.match_id;
      update public.tie_rubbers set match_id = null where tie_id = p_tie and no = ru.no;
    end if;
    if ru.home_players is not null and ru.away_players is not null then
      insert into public.matches (tournament_id, category_id, stage, round_label, played_on, a1, a2, b1, b2, draw_round, court)
      values (t.id, c.id, 'league', left('R' || x.round || ' · Rubber ' || ru.no || ' · ' || ru.kind, 40),
              coalesce(x.scheduled_on, t.starts_on), ru.home_players[1], ru.home_players[2], ru.away_players[1], ru.away_players[2], x.round, '')
      returning id into mid;
      update public.tie_rubbers set match_id = mid where tie_id = p_tie and no = ru.no;
    end if;
  end loop;
end
$$;

-- a side that can't field a rubber concedes it at the minimum margin
create function public.league_concede(p_tie uuid, p_no int, p_side text)
returns void language plpgsql security definer set search_path = '' as $$
declare x public.ties; ru public.tie_rubbers;
begin
  select * into x from public.ties where id = p_tie;
  if x.id is null then raise exception 'Tie not found.' using errcode = 'P0001'; end if;
  perform public.league_cat(x.category_id);
  select * into ru from public.tie_rubbers where tie_id = p_tie and no = p_no for update;
  if ru.tie_id is null then raise exception 'Rubber not found.' using errcode = 'P0001'; end if;
  if ru.match_id is not null and public.ko_match_started(ru.match_id) then
    raise exception 'That rubber has started. Record a retirement instead.' using errcode = 'P0001';
  end if;
  if ru.match_id is not null then delete from public.matches where id = ru.match_id; end if;
  update public.tie_rubbers set match_id = null, conceded = case p_side when 'home' then 'h' when 'away' then 'a' else null end
   where tie_id = p_tie and no = p_no;
end
$$;

-- results of one tie
create function public.league_tie_summary(p_tie uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  x public.ties;
  c public.tournament_categories;
  ru record;
  rh int := 0; ra int := 0; gh int := 0; ga int := 0; ph int := 0; pa int := 0;
  open int := 0;
  dec_w text;
  regular int := 0;
  need int;
  w char(1);
begin
  select * into x from public.ties where id = p_tie;
  select * into c from public.tournament_categories where id = x.category_id;
  need := (public.pb_rules(c.scoring) ->> 'best_of')::int / 2 + 1;
  for ru in select tr.*, m.status, m.winner, m.result, m.sets, coalesce(m.scoring, c.scoring) as rules, m.games_a, m.games_b
              from public.tie_rubbers tr left join public.matches m on m.id = tr.match_id where tr.tie_id = p_tie order by tr.no loop
    if ru.kind <> 'DEC' then regular := regular + 1; end if;
    if ru.conceded is not null then
      w := case ru.conceded when 'h' then 'b' else 'a' end;
      if ru.kind = 'DEC' then dec_w := w; continue; end if;
      if w = 'a' then rh := rh + 1; gh := gh + need; else ra := ra + 1; ga := ga + need; end if;
    elsif ru.match_id is not null and ru.status = 'final' and ru.winner is not null then
      if ru.kind = 'DEC' then dec_w := ru.winner; continue; end if;
      if ru.winner = 'a' then rh := rh + 1; else ra := ra + 1; end if;
      gh := gh + (select count(*) from jsonb_array_elements(ru.sets) with ordinality s(v, i)
                   where public.set_complete(ru.rules, (i - 1)::int, (v ->> 0)::int, (v ->> 1)::int) and (v ->> 0)::int > (v ->> 1)::int);
      ga := ga + (select count(*) from jsonb_array_elements(ru.sets) with ordinality s(v, i)
                   where public.set_complete(ru.rules, (i - 1)::int, (v ->> 0)::int, (v ->> 1)::int) and (v ->> 1)::int > (v ->> 0)::int);
      if ru.result = 'played' then ph := ph + ru.games_a; pa := pa + ru.games_b; end if;   -- walkovers / retirements: the win only
    elsif ru.kind <> 'DEC' then
      open := open + 1;
    end if;
  end loop;
  return jsonb_build_object(
    'rubbers_home', rh, 'rubbers_away', ra, 'games_home', gh, 'games_away', ga, 'points_home', ph, 'points_away', pa,
    'open', open, 'decider_needed', open = 0 and rh = ra and regular % 2 = 0 and c.league_deciders and dec_w is null,
    'winner', case when open > 0 then null
                   when rh > ra then 'home' when ra > rh then 'away'
                   when dec_w = 'a' then 'home' when dec_w = 'b' then 'away'
                   when not c.league_deciders then 'draw' end);
end
$$;

-- the decider: any two eligible players a side, one game to 11
create function public.league_add_decider(p_tie uuid, p_home text[], p_away text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  x public.ties;
  c public.tournament_categories;
  t public.tournaments;
  sm jsonb;
  mid uuid;
  nxt int;
  p text;
begin
  select * into x from public.ties where id = p_tie for update;
  if x.id is null then raise exception 'Tie not found.' using errcode = 'P0001'; end if;
  c := public.league_cat(x.category_id);
  select * into t from public.tournaments where id = c.tournament_id;
  sm := public.league_tie_summary(p_tie);
  if not (sm ->> 'decider_needed')::boolean then raise exception 'This tie doesn''t need a decider.' using errcode = 'P0001'; end if;
  if cardinality(p_home) <> 2 or cardinality(p_away) <> 2 or p_home[1] = p_home[2] or p_away[1] = p_away[2] then
    raise exception 'Name two different players for each squad.' using errcode = '22023';
  end if;
  foreach p in array p_home || p_away loop
    if not exists (select 1 from public.squad_players sp where sp.player_id = p and sp.squad_id = case when p = any (p_home) then x.home else x.away end) then
      raise exception 'Decider players must be in their squad.' using errcode = '22023';
    end if;
    if c.league_min_apps > 0 and (select count(*) from public.tie_rubbers tr join public.ties y on y.id = tr.tie_id join public.matches m on m.id = tr.match_id
           where y.category_id = c.id and tr.kind <> 'DEC' and m.status = 'final' and p in (m.a1, m.a2, m.b1, m.b2)) < c.league_min_apps then
      raise exception '% hasn''t played the % regular rubbers needed for a decider.', (select full_name from public.players where id = p), c.league_min_apps
        using errcode = 'P0001';
    end if;
  end loop;
  select max(no) + 1 into nxt from public.tie_rubbers where tie_id = p_tie;
  insert into public.matches (tournament_id, category_id, stage, round_label, played_on, a1, a2, b1, b2, draw_round, court, scoring)
  values (t.id, c.id, 'league', left('R' || x.round || ' · Decider', 40), coalesce(x.scheduled_on, t.starts_on),
          p_home[1], p_home[2], p_away[1], p_away[2], x.round, '', public.pb_rules('pb_1_11')::text)
  returning id into mid;
  insert into public.tie_rubbers (tie_id, no, kind, home_players, away_players, match_id) values (p_tie, nxt, 'DEC', p_home, p_away, mid);
  return mid;
end
$$;

create function public.league_table(p_category uuid)
returns table (squad_id uuid, name text, played int, won int, drawn int, lost int, points int,
               rubbers_for int, rubbers_against int, games_for int, games_against int, points_for int, points_against int, rank int)
language plpgsql stable security definer set search_path = '' as $$
declare
  rows jsonb := '[]';
  tie record;
  sm jsonb;
  results jsonb := '[]';
begin
  for tie in select * from public.ties where category_id = p_category loop
    sm := public.league_tie_summary(tie.id);
    if sm ->> 'winner' is not null then
      results := results || jsonb_build_array(jsonb_build_object('home', tie.home, 'away', tie.away) || sm);
    end if;
  end loop;
  return query
  with r as (select * from jsonb_to_recordset(results) as x(home uuid, away uuid, winner text, rubbers_home int, rubbers_away int,
                                                             games_home int, games_away int, points_home int, points_away int)),
  per as (
    select home as sq, winner = 'home' as w, winner = 'draw' as d, winner = 'away' as l, rubbers_home as rf, rubbers_away as ra,
           games_home as gf, games_away as ga, points_home as pf, points_away as pa from r
    union all
    select away, winner = 'away', winner = 'draw', winner = 'home', rubbers_away, rubbers_home, games_away, games_home, points_away, points_home from r
  ),
  agg as (
    select s.id, s.name, count(p.sq)::int as played, count(*) filter (where p.w)::int as won, count(*) filter (where p.d)::int as drawn,
           count(*) filter (where p.l)::int as lost,
           (3 * count(*) filter (where p.w) + count(*) filter (where p.d))::int as pts,
           coalesce(sum(p.rf), 0)::int as rf, coalesce(sum(p.ra), 0)::int as ra, coalesce(sum(p.gf), 0)::int as gf, coalesce(sum(p.ga), 0)::int as ga,
           coalesce(sum(p.pf), 0)::int as pf, coalesce(sum(p.pa), 0)::int as pa
      from public.squads s left join per p on p.sq = s.id where s.category_id = p_category group by s.id, s.name
  ),
  -- head-to-head between squads level on everything above: points from their ties
  h2h as (
    select a.id, coalesce(sum(case when (r.home = a.id and r.winner = 'home') or (r.away = a.id and r.winner = 'away') then 3
                                   when r.winner = 'draw' then 1 else 0 end), 0) as hp
      from agg a left join r on (r.home = a.id or r.away = a.id)
       and exists (select 1 from agg o where o.id <> a.id and o.id in (r.home, r.away)
                   and o.pts = a.pts and o.rf = a.rf and o.gf - o.ga = a.gf - a.ga and o.pf - o.pa = a.pf - a.pa)
     group by a.id
  )
  select a.id, a.name, a.played, a.won, a.drawn, a.lost, a.pts, a.rf, a.ra, a.gf, a.ga, a.pf, a.pa,
         (row_number() over (order by a.pts desc, a.rf desc, a.gf - a.ga desc, a.pf - a.pa desc, h.hp desc, a.name))::int
    from agg a join h2h h on h.id = a.id;
end
$$;

revoke execute on function public.league_save_squad(uuid, uuid, text, text[]) from public, anon;
grant execute on function public.league_save_squad(uuid, uuid, text, text[]) to authenticated;
revoke execute on function public.league_delete_squad(uuid) from public, anon;
grant execute on function public.league_delete_squad(uuid) to authenticated;
revoke execute on function public.league_generate_fixtures(uuid, boolean, date, int) from public, anon;
grant execute on function public.league_generate_fixtures(uuid, boolean, date, int) to authenticated;
revoke execute on function public.league_set_lineup(uuid, text, jsonb) from public, anon;
grant execute on function public.league_set_lineup(uuid, text, jsonb) to authenticated;
revoke execute on function public.league_concede(uuid, int, text) from public, anon;
grant execute on function public.league_concede(uuid, int, text) to authenticated;
revoke execute on function public.league_add_decider(uuid, text[], text[]) from public, anon;
grant execute on function public.league_add_decider(uuid, text[], text[]) to authenticated;

-- ── permissions for the individual entries ──
revoke execute on function public.register_single(uuid) from public, anon;
grant execute on function public.register_single(uuid) to authenticated;
revoke execute on function public.host_add_single(uuid, text, text) from public, anon;
grant execute on function public.host_add_single(uuid, text, text) to authenticated;

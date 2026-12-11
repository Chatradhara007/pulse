-- League match day (CCPL-style team leagues).
--
-- * Fixtures can be loaded as given (date, time, court) instead of generated.
-- * Line-ups are revealed at the court: the volunteer scoring the battle picks
--   who plays each match just before it starts, and the match is created then.
-- * The deciding game (a "Game Breaker") has its own rules and scoring system,
--   and can be a whole-team game with no named players.

alter table public.ties
  add column starts_at timestamptz,
  add column court text not null default '' check (char_length(court) <= 30);
alter table public.squads add column captain text references public.players (id);
alter table public.tournament_categories
  add column league_decider_rules text,                                   -- pickleball rules for the decider; null = one game to 11
  add column league_decider_system text check (league_decider_system in ('sideout', 'rally')),  -- null = the event's system
  add column league_decider_team boolean not null default false;          -- whole squad plays it: no line-up
alter table public.matches add column pb_system text check (pb_system in ('sideout', 'rally'));

-- Can the signed-in user run this battle at the court? The host, an admin, or a
-- scorer whose grant covers the tie's court (or the whole event) while it's live.
create function public.league_tie_access(p_tie uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.is_admin() or exists (
    select 1 from public.ties x join public.tournament_categories c on c.id = x.category_id
      join public.tournaments t on t.id = c.tournament_id
     where x.id = p_tie and t.status not in ('submitted', 'cancelled')
       and ((t.host_user = auth.uid() and public.is_host())
            or (t.status = 'live' and exists (
                  select 1 from public.tournament_scorers s
                   where s.tournament_id = t.id and s.email = public.current_email()
                     and ((cardinality(s.match_ids) = 0 and cardinality(s.courts) = 0)
                          or (x.court <> '' and x.court = any (s.courts))))))), false)
$$;
grant execute on function public.league_tie_access(uuid) to authenticated;

-- "Men's doubles 2" when a tie has the same kind twice
create function public.league_rubber_name(p_tie uuid, p_no int)
returns text language sql stable security definer set search_path = '' as $$
  select case tr.kind when 'MS' then 'Men''s singles' when 'WS' then 'Women''s singles' when 'MD' then 'Men''s doubles'
                      when 'WD' then 'Women''s doubles' when 'XD' then 'Mixed doubles' else 'Game Breaker' end
         || case when tr.kind <> 'DEC' and (select count(*) from public.tie_rubbers o where o.tie_id = tr.tie_id and o.kind = tr.kind) > 1
                 then ' ' || (select count(*) from public.tie_rubbers o where o.tie_id = tr.tie_id and o.kind = tr.kind and o.no <= tr.no)
                 else '' end
    from public.tie_rubbers tr where tr.tie_id = p_tie and tr.no = p_no
$$;
grant execute on function public.league_rubber_name(uuid, int) to anon, authenticated;

-- a fixture as given: round (matchday), home, away, start time, court
create function public.league_add_tie(p_category uuid, p_round int, p_home uuid, p_away uuid,
                                      p_starts_at timestamptz default null, p_court text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.tournament_categories := public.league_cat(p_category);
  tid uuid;
begin
  if p_home = p_away then raise exception 'A squad can''t play itself.' using errcode = '22023'; end if;
  if not exists (select 1 from public.squads where id = p_home and category_id = p_category)
     or not exists (select 1 from public.squads where id = p_away and category_id = p_category) then
    raise exception 'Both squads must be in this league.' using errcode = '22023';
  end if;
  insert into public.ties (category_id, round, home, away, scheduled_on, starts_at, court)
  values (p_category, greatest(coalesce(p_round, 1), 1), p_home, p_away,
          (p_starts_at at time zone 'Asia/Kolkata')::date, p_starts_at, left(btrim(coalesce(p_court, '')), 30))
  returning id into tid;
  insert into public.tie_rubbers (tie_id, no, kind)
  select tid, o, k from unnest(c.league_rubbers) with ordinality u(k, o);
  return tid;
end
$$;

-- move a fixture: time and court (its matches not yet started follow it)
create function public.league_update_tie(p_tie uuid, p_starts_at timestamptz, p_court text)
returns void language plpgsql security definer set search_path = '' as $$
declare x public.ties;
begin
  select * into x from public.ties where id = p_tie for update;
  if x.id is null then raise exception 'Fixture not found.' using errcode = 'P0001'; end if;
  perform public.league_cat(x.category_id);
  update public.ties set starts_at = p_starts_at, court = left(btrim(coalesce(p_court, '')), 30),
         scheduled_on = coalesce((p_starts_at at time zone 'Asia/Kolkata')::date, scheduled_on)
   where id = p_tie;
  update public.matches m set court = left(btrim(coalesce(p_court, '')), 30)
    from public.tie_rubbers tr
   where tr.tie_id = p_tie and tr.match_id = m.id and m.status = 'scheduled';
end
$$;

-- the decider's rules: points, win by, scoring system, whole-team or named players
create function public.league_set_decider(p_category uuid, p_points int, p_win_by int, p_system text, p_team boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.tournament_categories := public.league_cat(p_category);
begin
  if p_points not between 5 and 31 or p_win_by not in (1, 2) then
    raise exception 'A decider is one game to 5–31 points, win by 1 or 2.' using errcode = '22023';
  end if;
  if p_system is not null and p_system not in ('sideout', 'rally') then raise exception 'Choose side-out or rally.' using errcode = '22023'; end if;
  update public.tournament_categories
     set league_decider_rules = public.pb_rules(jsonb_build_object('sport', 'pickleball', 'best_of', 1, 'points', p_points,
                                                                   'win_by', p_win_by, 'cap', 0, 'decider_points', 0)::text)::text,
         league_decider_system = p_system, league_decider_team = coalesce(p_team, false)
   where id = c.id;
end
$$;

-- squad captain (the team game's representative, and shown on the squad)
create function public.league_set_captain(p_squad uuid, p_player text)
returns void language plpgsql security definer set search_path = '' as $$
declare cat uuid;
begin
  select category_id into cat from public.squads where id = p_squad;
  if cat is null then raise exception 'Squad not found.' using errcode = 'P0001'; end if;
  perform public.league_cat(cat);
  if p_player is not null and not exists (select 1 from public.squad_players where squad_id = p_squad and player_id = p_player) then
    raise exception 'The captain must be in the squad.' using errcode = '22023';
  end if;
  update public.squads set captain = p_player where id = p_squad;
end
$$;

-- the line-up rules for one side of one match
create function public.league_check_side(p_squad uuid, p_kind text, p_no int, p_players text[])
returns void language plpgsql stable security definer set search_path = '' as $$
declare g text; need int := case when p_kind in ('MS', 'WS') then 1 else 2 end;
begin
  if coalesce(cardinality(p_players), 0) <> need then
    raise exception 'Match % needs % player(s) a side.', p_no, need using errcode = '22023';
  end if;
  if need = 2 and p_players[1] = p_players[2] then raise exception 'Match %: pick two different players.', p_no using errcode = '22023'; end if;
  if exists (select 1 from unnest(p_players) p where not exists (select 1 from public.squad_players sp where sp.squad_id = p_squad and sp.player_id = p)) then
    raise exception 'Match %: every player must be in the squad.', p_no using errcode = '22023';
  end if;
  select string_agg(pl.gender::text, '' order by pl.gender::text) into g from unnest(p_players) p join public.players pl on pl.id = p;
  if (p_kind in ('MS', 'MD') and g !~ '^M+$') or (p_kind in ('WS', 'WD') and g !~ '^F+$') or (p_kind = 'XD' and g <> 'FM') then
    raise exception 'Match % (%): the players don''t fit (%).', p_no, p_kind,
      case p_kind when 'XD' then 'one man and one woman' when 'MS' then 'a man' when 'WS' then 'a woman' when 'MD' then 'two men' else 'two women' end
      using errcode = '22023';
  end if;
end
$$;
revoke execute on function public.league_check_side(uuid, text, int, text[]) from public, anon, authenticated;

-- At the court: name who plays this match for each side, and open it for scoring.
-- Returns the match to score. Re-picking is allowed until the first point.
create function public.league_start_rubber(p_tie uuid, p_no int, p_home text[], p_away text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  x public.ties;
  c public.tournament_categories;
  t public.tournaments;
  ru public.tie_rubbers;
  mid uuid;
begin
  select * into x from public.ties where id = p_tie for update;
  if x.id is null then raise exception 'Battle not found.' using errcode = 'P0001'; end if;
  if not public.league_tie_access(p_tie) then
    raise exception 'You can''t run this battle. Ask the host to add you as a scorer for %.', coalesce(nullif(x.court, ''), 'this event')
      using errcode = '42501';
  end if;
  select * into c from public.tournament_categories where id = x.category_id;
  select * into t from public.tournaments where id = c.tournament_id;
  select * into ru from public.tie_rubbers where tie_id = p_tie and no = p_no for update;
  if ru.tie_id is null or ru.kind = 'DEC' then raise exception 'Match % isn''t part of this battle.', p_no using errcode = 'P0001'; end if;
  if ru.conceded is not null then raise exception 'Match % was conceded.', p_no using errcode = 'P0001'; end if;
  if ru.match_id is not null and public.ko_match_started(ru.match_id) then
    raise exception 'Match % has started; its players are fixed.', p_no using errcode = 'P0001';
  end if;
  perform public.league_check_side(x.home, ru.kind, ru.no, p_home);
  perform public.league_check_side(x.away, ru.kind, ru.no, p_away);
  if ru.match_id is not null then delete from public.matches where id = ru.match_id; end if;
  insert into public.matches (tournament_id, category_id, stage, round_label, played_on, scheduled_at, a1, a2, b1, b2, draw_round, court)
  values (t.id, c.id, 'league', left('Matchday ' || x.round || ' · ' || public.league_rubber_name(p_tie, p_no), 40),
          coalesce(x.scheduled_on, t.starts_on), coalesce(x.starts_at, now()),
          p_home[1], p_home[2], p_away[1], p_away[2], x.round, x.court)
  returning id into mid;
  update public.tie_rubbers set home_players = p_home, away_players = p_away, match_id = mid, conceded = null
   where tie_id = p_tie and no = p_no;
  perform public.write_audit('league_start_rubber', jsonb_build_object('tie', p_tie, 'no', p_no, 'match', mid), '');
  return mid;
end
$$;

-- The decider, now with the category's own rules: named players (two a side),
-- or a whole-team game (captains stand in as the names on the scoresheet).
create or replace function public.league_add_decider(p_tie uuid, p_home text[], p_away text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  x public.ties;
  c public.tournament_categories;
  t public.tournaments;
  sm jsonb;
  mid uuid;
  nxt int;
  p text;
  h text[] := coalesce(p_home, '{}');
  a text[] := coalesce(p_away, '{}');
begin
  select * into x from public.ties where id = p_tie for update;
  if x.id is null then raise exception 'Tie not found.' using errcode = 'P0001'; end if;
  if not public.league_tie_access(p_tie) then raise exception 'You can''t run this battle.' using errcode = '42501'; end if;
  select * into c from public.tournament_categories where id = x.category_id;
  select * into t from public.tournaments where id = c.tournament_id;
  if exists (select 1 from public.tie_rubbers where tie_id = p_tie and kind = 'DEC') then
    select match_id into mid from public.tie_rubbers where tie_id = p_tie and kind = 'DEC';
    return mid;                                                   -- already created: hand it back
  end if;
  sm := public.league_tie_summary(p_tie);
  if not (sm ->> 'decider_needed')::boolean then raise exception 'This tie doesn''t need a decider.' using errcode = 'P0001'; end if;
  if c.league_decider_team and cardinality(h) = 0 and cardinality(a) = 0 then
    h := array[coalesce((select captain from public.squads where id = x.home),
                        (select player_id from public.squad_players where squad_id = x.home order by player_id limit 1))];
    a := array[coalesce((select captain from public.squads where id = x.away),
                        (select player_id from public.squad_players where squad_id = x.away order by player_id limit 1))];
    if h[1] is null or a[1] is null then raise exception 'Both squads need players.' using errcode = 'P0001'; end if;
  else
    if cardinality(h) <> 2 or cardinality(a) <> 2 or h[1] = h[2] or a[1] = a[2] then
      raise exception 'Name two different players for each squad.' using errcode = '22023';
    end if;
    foreach p in array h || a loop
      if not exists (select 1 from public.squad_players sp where sp.player_id = p and sp.squad_id = case when p = any (h) then x.home else x.away end) then
        raise exception 'Decider players must be in their squad.' using errcode = '22023';
      end if;
      if c.league_min_apps > 0 and (select count(*) from public.tie_rubbers tr join public.ties y on y.id = tr.tie_id join public.matches m on m.id = tr.match_id
             where y.category_id = c.id and tr.kind <> 'DEC' and m.status = 'final' and p in (m.a1, m.a2, m.b1, m.b2)) < c.league_min_apps then
        raise exception '% hasn''t played the % regular rubbers needed for a decider.', (select full_name from public.players where id = p), c.league_min_apps
          using errcode = 'P0001';
      end if;
    end loop;
  end if;
  select max(no) + 1 into nxt from public.tie_rubbers where tie_id = p_tie;
  insert into public.matches (tournament_id, category_id, stage, round_label, played_on, scheduled_at, a1, a2, b1, b2, draw_round, court, scoring, pb_system)
  values (t.id, c.id, 'league', left('Matchday ' || x.round || ' · Game Breaker' || case when c.league_decider_team then ' (team)' else '' end, 40),
          coalesce(x.scheduled_on, t.starts_on), now(), h[1], h[2], a[1], a[2], x.round, x.court,
          coalesce(c.league_decider_rules, public.pb_rules('pb_1_11')::text), c.league_decider_system)
  returning id into mid;
  insert into public.tie_rubbers (tie_id, no, kind, home_players, away_players, match_id) values (p_tie, nxt, 'DEC', h, a, mid);
  return mid;
end
$$;

revoke execute on function public.league_add_tie(uuid, int, uuid, uuid, timestamptz, text) from public, anon;
grant execute on function public.league_add_tie(uuid, int, uuid, uuid, timestamptz, text) to authenticated;
revoke execute on function public.league_update_tie(uuid, timestamptz, text) from public, anon;
grant execute on function public.league_update_tie(uuid, timestamptz, text) to authenticated;
revoke execute on function public.league_set_decider(uuid, int, int, text, boolean) from public, anon;
grant execute on function public.league_set_decider(uuid, int, int, text, boolean) to authenticated;
revoke execute on function public.league_set_captain(uuid, text) from public, anon;
grant execute on function public.league_set_captain(uuid, text) to authenticated;
revoke execute on function public.league_start_rubber(uuid, int, text[], text[]) from public, anon;
grant execute on function public.league_start_rubber(uuid, int, text[], text[]) to authenticated;

-- ── scoring: a match's own system wins over the event's ──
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
  pbsys := coalesce(m.pb_system, pbsys);                          -- a match can carry its own system (a rally Game Breaker)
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

-- ── a volunteer with league battles to run counts as a scorer (shows the Scoring link) ──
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
        and (exists (select 1 from public.matches m
                     where m.tournament_id = t.id and m.status in ('scheduled', 'live')
                       and public.scorer_covers(s, m))
             or exists (select 1 from public.ties x join public.tournament_categories c on c.id = x.category_id
                        where c.tournament_id = t.id and cardinality(s.match_ids) = 0
                          and (cardinality(s.courts) = 0 or (x.court <> '' and x.court = any (s.courts)))))))
$$;

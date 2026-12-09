-- Badminton.
--
-- Badminton is a rally-scored game sport, so it runs on the same game engine as
-- pickleball (pb_*): matches are best of N games, every rally scores, the rally
-- winner serves. What is badminton-specific (BWF Laws of Badminton):
--   * 3 games to 21, win by 2, and at 29-all the side reaching 30 wins (cap 30);
--     15-point variants cap at 21
--   * rally scoring only (pb_system is always 'rally')
--   * the winner of a game serves first in the next game
--   * no timeouts (intervals at 11 and between games are not scored events)
--   * singles (MS, WS), doubles (MD, WD) and mixed (XD); no Americano/Mexicano
--   * results never feed the padel ratings (rating_matches_v reads padel only)
--
-- Every function below is its previous body with only the sport checks widened
-- from 'pickleball' to ('pickleball', 'badminton'), plus the badminton lines.

-- ── sport columns ─────────────────────────────────────────────────────────
alter table public.tournaments drop constraint tournaments_sport_check;
alter table public.tournaments add constraint tournaments_sport_check check (sport in ('padel', 'pickleball', 'badminton'));
alter table public.tournaments drop constraint tournaments_pickleball_system;
alter table public.tournaments add constraint tournaments_pickleball_system check (sport = 'padel' or pb_system is not null);
alter table public.tournaments add constraint tournaments_badminton_rally check (sport <> 'badminton' or pb_system = 'rally');

alter table public.players drop constraint players_sports_check;
alter table public.players add constraint players_sports_check
  check (cardinality(sports) between 1 and 3 and sports <@ array['padel', 'pickleball', 'badminton']);

-- ── apply_score: badminton uses the rally engine ──────────────────────────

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
  if sport in ('pickleball', 'badminton') and (m.a2 is null or exists (select 1 from public.tournament_categories c
                                      where c.id = m.category_id and c.division::text in ('MS', 'WS'))) then
    pbsys := pbsys || '_singles';                                 -- singles: one server, a side-out on every lost serve
  end if;
  s := m.sets; ls := coalesce(m.live_state, '{}'); st := m.status;
  side := case p_op ->> 'side' when 'a' then 0 when 'b' then 1 end;

  if sport in ('pickleball', 'badminton') and k in ('game', 'new_set', 'points') then
    raise exception 'This sport is scored rally by rally.' using errcode = '22023';
  end if;
  if sport not in ('pickleball', 'badminton') and k in ('rally', 'timeout') then
    raise exception 'Unknown scoring action "%".', k using errcode = '22023';
  end if;

  case k
    when 'start' then
      st := 'live';
      if jsonb_array_length(s) = 0 then s := '[[0,0]]'; end if;
      if sport in ('pickleball', 'badminton') and not (ls ? 'serving') then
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
      if sport in ('pickleball', 'badminton') then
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
      ls := case when sport in ('pickleball', 'badminton') then jsonb_build_object('firsts', coalesce(ls -> 'firsts', '[]'::jsonb)) else '{}'::jsonb end;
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

-- ── categories_sport_guard: badminton categories (BWF 3 x 21 by default) ───

CREATE OR REPLACE FUNCTION public.categories_sport_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  sp text;
  sys text;
  pb_default text := 'pb_bo3_11';
  singles boolean := new.division::text in ('MS', 'WS');
begin
  select sport, pb_system into sp, sys from public.tournaments where id = new.tournament_id;
  if sp = 'badminton' then pb_default := 'bd_bo3_21'; end if;
  if sp in ('pickleball', 'badminton') then
    if new.scoring is null or new.scoring = 'bo3' then new.scoring := pb_default; end if;
    if not public.pb_is(new.scoring) or (new.knockout_scoring is not null and not public.pb_is(new.knockout_scoring))
       or (new.semi_scoring is not null and not public.pb_is(new.semi_scoring))
       or (new.final_scoring is not null and not public.pb_is(new.final_scoring)) then
      raise exception 'Pickleball and badminton events use their own game scoring, not padel sets.' using errcode = '22023';
    end if;
    if sp = 'badminton' and new.format in ('americano', 'mexicano') then
      raise exception 'Americano and Mexicano are padel and pickleball formats.' using errcode = '22023';
    end if;
    if sp = 'pickleball' and new.format = 'double_elim' and sys = 'rally' and not singles then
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
$function$;

-- ── entry_strength: badminton follows the pickleball path ─────────────────

CREATE OR REPLACE FUNCTION public.entry_strength(p_entry uuid)
 RETURNS TABLE(pair_rating numeric, provisional boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.entries e join public.tournaments t on t.id = e.tournament_id
             where e.id = p_entry and t.sport in ('pickleball', 'badminton')) then
    return query select 0::numeric, true;
  else
    return query select * from public.padel_entry_strength(p_entry);
  end if;
end
$function$;

-- ── group_standings: badminton follows the pickleball path ────────────────

CREATE OR REPLACE FUNCTION public.group_standings(p_draw uuid)
 RETURNS TABLE(group_label text, entry_id uuid, seed integer, played integer, won integer, lost integer, sets_for integer, sets_against integer, games_for integer, games_against integer, rank integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.draws d join public.tournaments t on t.id = d.tournament_id
             where d.id = p_draw and t.sport in ('pickleball', 'badminton')) then
    return query select * from public.pb_group_standings(p_draw);
  else
    return query select * from public.padel_group_standings(p_draw);
  end if;
end
$function$;

-- ── player_block_reason: badminton follows the pickleball path ────────────

CREATE OR REPLACE FUNCTION public.player_block_reason(p_category uuid, p_player text, p_as_partner boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.tournament_categories c join public.tournaments t on t.id = c.tournament_id
             where c.id = p_category and t.sport in ('pickleball', 'badminton')) then
    return public.pb_player_block_reason(p_category, p_player, p_as_partner);
  end if;
  return public.padel_player_block_reason(p_category, p_player, p_as_partner);
end
$function$;

-- ── pb_is: bd_ presets and badminton rules are game-scored ────────────────

CREATE OR REPLACE FUNCTION public.pb_is(p text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
begin
  if p is null then return false; end if;
  if p like 'pb\_%' or p like 'bd\_%' then return true; end if;
  if p like '{%' then
    begin
      return coalesce(p::jsonb ->> 'sport', '') in ('pickleball', 'badminton');
    exception when others then
      return false;
    end;
  end if;
  return false;
end
$function$;

-- ── pb_rules: badminton presets; rules remember their sport ───────────────

CREATE OR REPLACE FUNCTION public.pb_rules(p text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare
  src jsonb;
  r jsonb;
begin
  src := case p
    when 'pb_bo3_11' then '{"best_of":3,"points":11}'
    when 'pb_1_11'   then '{"best_of":1,"points":11}'
    when 'pb_1_15'   then '{"best_of":1,"points":15}'
    when 'pb_1_21'   then '{"best_of":1,"points":21}'
    when 'pb_bo3_15' then '{"best_of":3,"points":15}'
    when 'pb_bo5_11' then '{"best_of":5,"points":11}'
    -- badminton (BWF Laws: 3 games to 21, win by 2, 30 wins at 29-all)
    when 'bd_bo3_21' then '{"sport":"badminton","best_of":3,"points":21,"cap":30}'
    when 'bd_1_21'   then '{"sport":"badminton","best_of":1,"points":21,"cap":30}'
    when 'bd_bo3_15' then '{"sport":"badminton","best_of":3,"points":15,"cap":21}'
    when 'bd_1_15'   then '{"sport":"badminton","best_of":1,"points":15,"cap":21}'
    else null end::jsonb;
  if src is null then
    if p like 'pb\_%' or p like 'bd\_%' then raise exception 'Unknown scoring format.' using errcode = '22023'; end if;
    src := p::jsonb;
  end if;
  r := '{"best_of":3,"points":11,"win_by":2,"cap":0,"decider_points":0}'::jsonb
       || jsonb_strip_nulls(jsonb_build_object('best_of', src -> 'best_of', 'points', src -> 'points', 'win_by', src -> 'win_by',
                                               'cap', src -> 'cap', 'decider_points', src -> 'decider_points'));
  return r || jsonb_build_object('sport', case when src ->> 'sport' = 'badminton' then 'badminton' else 'pickleball' end, 'sets', r -> 'best_of', 'games', r -> 'points', 'tiebreak', false,
                                 'tb_at', r -> 'points', 'tb_points', 7, 'decider', 'set', 'super_points', 10, 'timed', false);
end
$function$;

-- ── pb_rules_problem: neutral wording ─────────────────────────────────────

CREATE OR REPLACE FUNCTION public.pb_rules_problem(r jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare bo int; pts int; wb int; cap int; dp int;
begin
  begin
    bo := (r ->> 'best_of')::int; pts := (r ->> 'points')::int; wb := (r ->> 'win_by')::int;
    cap := (r ->> 'cap')::int; dp := (r ->> 'decider_points')::int;
  exception when others then
    return 'Those scoring rules are not valid.';
  end;
  if bo not in (1, 3, 5) then return 'A match is best of 1, 3 or 5 games.'; end if;
  if pts not between 5 and 25 then return 'Games go to between 5 and 25 points (usually 11, 15 or 21).'; end if;
  if wb not in (1, 2) then return 'A game is won by 1 or 2 points.'; end if;
  if cap <> 0 and (cap <= pts or cap > 30) then return 'A hard cap must be above the game target and at most 30.'; end if;
  if dp <> 0 and (bo = 1 or dp not between 5 and pts) then
    return 'A shorter deciding game needs best of 3 or 5, and goes to fewer points than the other games.';
  end if;
  return null;
end
$function$;

-- ── scoring_rules_problem ─────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.scoring_rules_problem(r jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
begin
  if coalesce(r ->> 'sport', '') in ('pickleball', 'badminton') then return public.pb_rules_problem(r); end if;
  return public.padel_scoring_rules_problem(r);
end
$function$;

-- ── pb_live_init: no timeouts in badminton ────────────────────────────────

CREATE OR REPLACE FUNCTION public.pb_live_init(p_scoring text, p_system text, p_first text, p_firsts jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare
  r jsonb := public.pb_rules(p_scoring);
  k int := case when r ->> 'sport' = 'badminton' then 0 when (r ->> 'points')::int >= 21 then 3 else 2 end;   -- badminton: intervals, no timeouts
  singles boolean := p_system like '%\_singles';
begin
  if p_first not in ('a', 'b') then raise exception 'Say which side serves first.' using errcode = '22023'; end if;
  return jsonb_build_object('pb', true, 'serving', p_first,
                            'server', case when p_system like 'rally%' or singles then 1 else 2 end,   -- doubles side-out: 0-0-2
                            'firsts', coalesce(p_firsts, '[]'::jsonb) || to_jsonb(p_first),
                            'timeouts', jsonb_build_object('a', k, 'b', k))
         || case when singles then '{"singles": true}'::jsonb else '{}'::jsonb end;
end
$function$;

-- ── pb_rally: in badminton the winner of a game serves first in the next ───

CREATE OR REPLACE FUNCTION public.pb_rally(p_sets jsonb, p_live jsonb, p_scoring text, p_system text, p_side text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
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
      nxt := case when r ->> 'sport' = 'badminton' then case when a > b then 'a' else 'b' end   -- BWF: game winner serves first
                  else case coalesce(ls -> 'firsts' ->> last, 'a') when 'a' then 'b' else 'a' end end;
      s := s || '[[0,0]]'::jsonb;
      ls := public.pb_live_init(p_scoring, p_system, nxt, ls -> 'firsts');
    end if;
  end if;
  return jsonb_build_object('sets', s, 'live', ls);
end
$function$;

-- ── set_my_sports ─────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.set_my_sports(p_sports text[])
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me text := public.current_player_id();
  v text[] := array(select distinct x from unnest(coalesce(p_sports, '{}')) x where x in ('padel', 'pickleball', 'badminton') order by 1);
begin
  if me is null then raise exception 'Please complete your profile first.' using errcode = 'P0001'; end if;
  if cardinality(v) = 0 then raise exception 'Pick at least one sport.' using errcode = '22023'; end if;
  update public.players set sports = v where id = me;
  return v;
end
$function$;

-- ── tournament_sport_guard: wording ───────────────────────────────────────

CREATE OR REPLACE FUNCTION public.tournament_sport_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if new.sport is distinct from old.sport and exists (select 1 from public.tournament_categories where tournament_id = new.id) then
    raise exception 'The sport can''t change once the tournament has categories.' using errcode = 'P0001';
  end if;
  if new.pb_system is distinct from old.pb_system and old.status <> 'draft' then
    raise exception 'The scoring system was published with the event and can''t change after entries open.' using errcode = 'P0001';
  end if;
  if new.recognised and not old.recognised and new.sport <> 'padel' then
    raise exception 'Only padel results count toward PULSE ratings.' using errcode = 'P0001';
  end if;
  return new;
end
$function$;

-- ── create_badminton_tournament (rally scoring is the only system in badminton) ───

CREATE FUNCTION public.create_badminton_tournament(p_name text, p_venue text, p_description text, p_starts_on date, p_ends_on date, p_registration_closes_at timestamp with time zone, p_categories jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if jsonb_typeof(p_categories) <> 'array' or jsonb_array_length(p_categories) = 0 then
    raise exception 'Add at least one category.' using errcode = '22023';
  end if;
  insert into public.tournaments (name, venue, description, starts_on, ends_on, registration_closes_at, host_user, sport, pb_system)
  values (btrim(p_name), coalesce(p_venue, ''), coalesce(p_description, ''), p_starts_on, p_ends_on,
          p_registration_closes_at, auth.uid(), 'badminton', 'rally')
  returning id into t_id;
  for cat in select * from jsonb_array_elements(p_categories) loop
    if coalesce(cat ->> 'format', 'groups_knockout') not in ('groups_knockout', 'knockout', 'round_robin', 'knockout_plate', 'double_elim',
                                                         'ladder', 'league') then
      raise exception 'Unknown badminton format.' using errcode = '22023';
    end if;
    insert into public.tournament_categories (tournament_id, division, level, max_teams, entry_fee, format, scoring, knockout_scoring, final_scoring,
                                              social_courts, ladder_range, ladder_days, league_rubbers, league_deciders, league_min_apps)
    values (t_id, (cat ->> 'division')::public.division, (cat ->> 'level')::public.level,
            coalesce((cat ->> 'max_teams')::int, 16), coalesce((cat ->> 'entry_fee')::int, 0),
            coalesce(cat ->> 'format', 'groups_knockout'), coalesce(cat ->> 'scoring', 'bd_bo3_21'),
            nullif(cat ->> 'knockout_scoring', ''), nullif(cat ->> 'final_scoring', ''),
            (cat ->> 'social_courts')::int, coalesce((cat ->> 'ladder_range')::int, 3), coalesce((cat ->> 'ladder_days')::int, 7),
            coalesce(nullif(array(select jsonb_array_elements_text(cat -> 'league_rubbers')), '{}'), '{MS,WS,MD,WD,XD}'),
            coalesce((cat ->> 'league_deciders')::boolean, false), coalesce((cat ->> 'league_min_apps')::int, 0));
  end loop;
  return t_id;
end
$function$;
revoke execute on function public.create_badminton_tournament(text, text, text, date, date, timestamptz, jsonb) from public, anon;
grant execute on function public.create_badminton_tournament(text, text, text, date, date, timestamptz, jsonb) to authenticated;

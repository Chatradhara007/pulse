-- Pickleball (phase 1: doubles).
--
-- A tournament now has a sport. Padel is the default and nothing about it
-- changes: every padel rule below is the previous function body, renamed
-- padel_*, and the public function only hands pickleball off to pb_*.
--
-- Pickleball rules follow the circuit rulebook (USA Pickleball for the laws):
--   * a match is best of 1, 3 or 5 GAMES to 11, 15 or 21 points, win by 2,
--     optional hard cap, optional shorter deciding game (to 7 or 9)
--   * side-out scoring (default; only the serving side scores, server 1 then
--     server 2, a side-out after both; each game opens 0-0-2) or rally scoring,
--     declared per event and locked once entries open
--   * pool ranking: wins, head-to-head (exactly two tied), point difference among
--     the tied teams only, pool point difference, fewest points conceded, seed
--   * walkovers and retirements count as wins but never in point difference
--   * results never feed the padel ratings
-- Games are stored where padel stores sets: matches.sets = [[11,9],[7,11],...].

-- ── sport on tournaments and players ─────────────────────────────────────
alter table public.tournaments
  add column sport text not null default 'padel' check (sport in ('padel', 'pickleball')),
  add column pb_system text check (pb_system in ('sideout', 'rally')),
  add constraint tournaments_pickleball_system check (sport <> 'pickleball' or pb_system is not null),
  add constraint tournaments_pickleball_not_rated check (sport = 'padel' or not recognised);
create index tournaments_sport on public.tournaments (sport, starts_on desc);

alter table public.players
  add column sports text[] not null default '{padel}'
    check (cardinality(sports) between 1 and 2 and sports <@ array['padel', 'pickleball']);

-- The sport is fixed once categories exist; the scoring system once entries open.
create function public.tournament_sport_guard()
returns trigger language plpgsql as $$
begin
  if new.sport is distinct from old.sport and exists (select 1 from public.tournament_categories where tournament_id = new.id) then
    raise exception 'The sport can''t change once the tournament has categories.' using errcode = 'P0001';
  end if;
  if new.pb_system is distinct from old.pb_system and old.status <> 'draft' then
    raise exception 'The scoring system was published with the event and can''t change after entries open.' using errcode = 'P0001';
  end if;
  if new.recognised and not old.recognised and new.sport <> 'padel' then
    raise exception 'Pickleball results don''t count toward PULSE padel ratings.' using errcode = 'P0001';
  end if;
  return new;
end
$$;
create trigger tournaments_sport_guard before update on public.tournaments
  for each row execute function public.tournament_sport_guard();

-- Entering a pickleball event marks the player as a pickleball player.
create function public.entry_players_mark_sport()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.players p set sports = array(select distinct unnest(p.sports || array[t.sport]) order by 1)
    from public.tournaments t
   where t.id = new.tournament_id and p.id = new.player_id and not (t.sport = any (p.sports));
  return new;
end
$$;
revoke execute on function public.entry_players_mark_sport() from public, anon, authenticated;
create trigger entry_players_mark_sport after insert on public.entry_players
  for each row execute function public.entry_players_mark_sport();

create function public.set_my_sports(p_sports text[])
returns text[]
language plpgsql security definer set search_path = ''
as $$
declare
  me text := public.current_player_id();
  v text[] := array(select distinct x from unnest(coalesce(p_sports, '{}')) x where x in ('padel', 'pickleball') order by 1);
begin
  if me is null then raise exception 'Please complete your profile first.' using errcode = 'P0001'; end if;
  if cardinality(v) = 0 then raise exception 'Pick at least one sport.' using errcode = '22023'; end if;
  update public.players set sports = v where id = me;
  return v;
end
$$;

-- ── pickleball rules ─────────────────────────────────────────────────────
-- Stored as a rules object that ALSO carries the padel-shaped keys the shared
-- machinery reads (sets = games in the match, games = points to win a game).
create function public.pb_is(p text)
returns boolean language plpgsql immutable as $$
begin
  if p is null then return false; end if;
  if p like 'pb\_%' then return true; end if;
  if p like '{%' then
    begin
      return coalesce(p::jsonb ->> 'sport', '') = 'pickleball';
    exception when others then
      return false;
    end;
  end if;
  return false;
end
$$;

create function public.pb_rules(p text)
returns jsonb language plpgsql immutable as $$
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
    else null end::jsonb;
  if src is null then
    if p like 'pb\_%' then raise exception 'Unknown pickleball format.' using errcode = '22023'; end if;
    src := p::jsonb;
  end if;
  r := '{"best_of":3,"points":11,"win_by":2,"cap":0,"decider_points":0}'::jsonb
       || jsonb_strip_nulls(jsonb_build_object('best_of', src -> 'best_of', 'points', src -> 'points', 'win_by', src -> 'win_by',
                                               'cap', src -> 'cap', 'decider_points', src -> 'decider_points'));
  return r || jsonb_build_object('sport', 'pickleball', 'sets', r -> 'best_of', 'games', r -> 'points', 'tiebreak', false,
                                 'tb_at', r -> 'points', 'tb_points', 7, 'decider', 'set', 'super_points', 10, 'timed', false);
end
$$;

create function public.pb_rules_problem(r jsonb)
returns text language plpgsql immutable as $$
declare bo int; pts int; wb int; cap int; dp int;
begin
  begin
    bo := (r ->> 'best_of')::int; pts := (r ->> 'points')::int; wb := (r ->> 'win_by')::int;
    cap := (r ->> 'cap')::int; dp := (r ->> 'decider_points')::int;
  exception when others then
    return 'Those pickleball rules are not valid.';
  end;
  if bo not in (1, 3, 5) then return 'A pickleball match is best of 1, 3 or 5 games.'; end if;
  if pts not between 5 and 25 then return 'Games go to between 5 and 25 points (usually 11, 15 or 21).'; end if;
  if wb not in (1, 2) then return 'A game is won by 1 or 2 points.'; end if;
  if cap <> 0 and (cap <= pts or cap > 30) then return 'A hard cap must be above the game target and at most 30.'; end if;
  if dp <> 0 and (bo = 1 or dp not between 5 and pts) then
    return 'A shorter deciding game needs best of 3 or 5, and goes to fewer points than the other games.';
  end if;
  return null;
end
$$;

-- points needed in game p_idx (0-based)
create function public.pb_target(r jsonb, p_idx int)
returns int language sql immutable as $$
  select case when (r ->> 'decider_points')::int > 0 and p_idx = (r ->> 'best_of')::int - 1
              then (r ->> 'decider_points')::int else (r ->> 'points')::int end
$$;

create function public.pb_game_complete(r jsonb, p_idx int, a int, b int)
returns boolean language plpgsql immutable as $$
declare
  hi int := greatest(a, b);
  lo int := least(a, b);
  cap int := (r ->> 'cap')::int;
begin
  return (hi >= public.pb_target(r, p_idx) and hi - lo >= (r ->> 'win_by')::int)
      or (cap > 0 and hi >= cap and hi > lo);
end
$$;

create function public.pb_score_problem(p_sets jsonb, p_scoring text, p_final boolean)
returns text language plpgsql immutable as $$
declare
  r jsonb := public.pb_rules(p_scoring);
  n int := jsonb_array_length(p_sets);
  bo int := (r ->> 'best_of')::int;
  need int := (r ->> 'best_of')::int / 2 + 1;
  a int; b int; hi int; lo int; wa int := 0; wb int := 0;
begin
  if n > bo then return format('This format has at most %s game(s).', bo); end if;
  for i in 0 .. n - 1 loop
    begin
      a := (p_sets -> i ->> 0)::int;
      b := (p_sets -> i ->> 1)::int;
    exception when others then
      return 'Scores must be whole numbers.';
    end;
    if a is null or b is null or a < 0 or b < 0 then return 'Scores must be whole numbers.'; end if;
    if a > 99 or b > 99 then return 'That score is too high.'; end if;
    if wa >= need or wb >= need then return 'The match was already decided before this game.'; end if;
    hi := greatest(a, b); lo := least(a, b);
    if public.pb_game_complete(r, i, a, b) then
      if public.pb_game_complete(r, i, hi - 1, lo) then
        return format('%s-%s is not a possible game score: the game ends as soon as a side reaches %s with a %s-point lead%s.',
                      a, b, public.pb_target(r, i), r ->> 'win_by',
                      case when (r ->> 'cap')::int > 0 then format(' (or %s)', r ->> 'cap') else '' end);
      end if;
      if a > b then wa := wa + 1; else wb := wb + 1; end if;
    elsif i < n - 1 then
      return format('Game %s is not finished, but a later game has a score.', i + 1);
    end if;
  end loop;
  if p_final then
    if n = 0 then return 'Enter the score before finishing the match.'; end if;
    if wa < need and wb < need then
      return 'The match is not decided yet. Finish the games, or record a retirement or walkover.';
    end if;
  end if;
  return null;
end
$$;

-- ── the rally engine ─────────────────────────────────────────────────────
-- Live state: {pb, serving: 'a'|'b', server: 1|2, firsts: ['a','b',...] (who served
-- first in each game), timeouts: {a, b} left this game}.
create function public.pb_live_init(p_scoring text, p_system text, p_first text, p_firsts jsonb)
returns jsonb language plpgsql immutable as $$
declare
  r jsonb := public.pb_rules(p_scoring);
  k int := case when (r ->> 'points')::int >= 21 then 3 else 2 end;
begin
  if p_first not in ('a', 'b') then raise exception 'Say which side serves first.' using errcode = '22023'; end if;
  return jsonb_build_object('pb', true, 'serving', p_first,
                            'server', case when p_system = 'rally' then 1 else 2 end,   -- side-out: a game opens 0-0-2
                            'firsts', coalesce(p_firsts, '[]'::jsonb) || to_jsonb(p_first),
                            'timeouts', jsonb_build_object('a', k, 'b', k));
end
$$;

create function public.pb_rally(p_sets jsonb, p_live jsonb, p_scoring text, p_system text, p_side text)
returns jsonb language plpgsql immutable as $$
declare
  r jsonb := public.pb_rules(p_scoring);
  need int := (r ->> 'best_of')::int / 2 + 1;
  s jsonb := coalesce(p_sets, '[]'::jsonb);
  ls jsonb := coalesce(p_live, '{}'::jsonb);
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

  if p_system = 'rally' then
    if p_side = 'a' then a := a + 1; else b := b + 1; end if;     -- every rally scores
    serving := p_side; server := 1;
  elsif p_side = serving then
    if p_side = 'a' then a := a + 1; else b := b + 1; end if;     -- only the serving side scores
  elsif server = 1 then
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
      -- next game: the side that received first in this one serves first
      nxt := case coalesce(ls -> 'firsts' ->> last, 'a') when 'a' then 'b' else 'a' end;
      s := s || '[[0,0]]'::jsonb;
      ls := public.pb_live_init(p_scoring, p_system, nxt, ls -> 'firsts');
    end if;
  end if;
  return jsonb_build_object('sets', s, 'live', ls);
end
$$;

-- ── pool ranking ─────────────────────────────────────────────────────────
-- p_teams: [{id, pf, pa, seed}], p_ms: [{a, b, w, pa, pb, counts}] (counts = points count:
-- false for walkovers and retirements). Orders teams level on wins.
create function public.pb_tiebreak(p_ids uuid[], p_teams jsonb, p_ms jsonb)
returns uuid[] language plpgsql immutable as $$
declare
  res uuid[] := '{}';
  wa int; wb int;
  crit int;
  keys jsonb;
  kv numeric;
  grp uuid[];
begin
  if cardinality(p_ids) <= 1 then return p_ids; end if;
  -- 1. exactly two level: their match decides
  if cardinality(p_ids) = 2 then
    select count(*) filter (where (m ->> 'a')::uuid = p_ids[1] and m ->> 'w' = 'a' or (m ->> 'b')::uuid = p_ids[1] and m ->> 'w' = 'b'),
           count(*) filter (where (m ->> 'a')::uuid = p_ids[2] and m ->> 'w' = 'a' or (m ->> 'b')::uuid = p_ids[2] and m ->> 'w' = 'b')
      into wa, wb
      from jsonb_array_elements(p_ms) m
     where (m ->> 'a')::uuid = any (p_ids) and (m ->> 'b')::uuid = any (p_ids);
    if wa > wb then return p_ids; end if;
    if wb > wa then return array[p_ids[2], p_ids[1]]; end if;
  end if;
  -- 2. point difference among the tied only, 3. across the pool, 4. fewest conceded
  for crit in 1 .. 3 loop
    select jsonb_object_agg(t.id::text, case crit
             when 1 then coalesce((select sum(case when (m ->> 'a')::uuid = t.id then (m ->> 'pa')::int - (m ->> 'pb')::int
                                                   else (m ->> 'pb')::int - (m ->> 'pa')::int end)
                                     from jsonb_array_elements(p_ms) m
                                    where (m ->> 'counts')::boolean and (m ->> 'a')::uuid = any (p_ids) and (m ->> 'b')::uuid = any (p_ids)
                                      and ((m ->> 'a')::uuid = t.id or (m ->> 'b')::uuid = t.id)), 0)
             when 2 then (x ->> 'pf')::int - (x ->> 'pa')::int
             else -(x ->> 'pa')::int end)
      into keys
      from unnest(p_ids) t(id)
      join jsonb_array_elements(p_teams) x on (x ->> 'id')::uuid = t.id;
    if (select count(distinct value) from jsonb_each(keys)) > 1 then
      for kv in select distinct (value)::numeric from jsonb_each(keys) order by 1 desc loop
        grp := array(select t.id from unnest(p_ids) with ordinality t(id, o) where (keys ->> t.id::text)::numeric = kv order by o);
        res := res || public.pb_tiebreak(grp, p_teams, p_ms);
      end loop;
      return res;
    end if;
  end loop;
  -- 5. seed (stands in for the host's public draw)
  return array(select (x ->> 'id')::uuid from jsonb_array_elements(p_teams) x
                where (x ->> 'id')::uuid = any (p_ids) order by (x ->> 'seed')::int);
end
$$;

create function public.pb_group_standings(p_draw uuid)
returns table (group_label text, entry_id uuid, seed int, played int, won int, lost int,
               sets_for int, sets_against int, games_for int, games_against int, rank int)
language plpgsql stable security definer set search_path = ''
as $$
declare
  rows jsonb;
  ms jsonb;
  teams jsonb;
  g text;
  w int;
  ordered uuid[];
  ranks jsonb := '{}';
begin
  with sc as (
    select c.scoring from public.draws d join public.tournament_categories c on c.id = d.category_id where d.id = p_draw
  ),
  mm as (
    select m.*, coalesce(m.scoring, (select scoring from sc)) as rules from public.matches m
     where m.draw_id = p_draw and m.stage = 'group' and m.status = 'final' and m.result <> 'cancelled'
  ),
  per as (
    select mm.entry_a, mm.entry_b, mm.winner,
           (select count(*) from jsonb_array_elements(mm.sets) with ordinality x(s, i)
             where public.set_complete(mm.rules, (i - 1)::int, (s ->> 0)::int, (s ->> 1)::int) and (s ->> 0)::int > (s ->> 1)::int)::int as ga,
           (select count(*) from jsonb_array_elements(mm.sets) with ordinality x(s, i)
             where public.set_complete(mm.rules, (i - 1)::int, (s ->> 0)::int, (s ->> 1)::int) and (s ->> 1)::int > (s ->> 0)::int)::int as gb,
           case when mm.result = 'played' then mm.games_a else 0 end as pa,       -- walkovers / retirements: the win only
           case when mm.result = 'played' then mm.games_b else 0 end as pb
      from mm
  ),
  r as (
    select entry_a as entry_id, (winner = 'a')::int as w, (winner = 'b')::int as l, ga as gf, gb as gg, pa as pf, pb as pg from per
    union all
    select entry_b, (winner = 'b')::int, (winner = 'a')::int, gb, ga, pb, pa from per
  ),
  agg as (
    select de.group_label, de.entry_id, de.seed, count(r.entry_id)::int as played,
           coalesce(sum(r.w), 0)::int as won, coalesce(sum(r.l), 0)::int as lost,
           coalesce(sum(r.gf), 0)::int as sets_for, coalesce(sum(r.gg), 0)::int as sets_against,
           coalesce(sum(r.pf), 0)::int as games_for, coalesce(sum(r.pg), 0)::int as games_against
      from public.draw_entries de left join r on r.entry_id = de.entry_id
     where de.draw_id = p_draw and de.group_label is not null
     group by de.group_label, de.entry_id, de.seed
  )
  select coalesce(jsonb_agg(to_jsonb(agg)), '[]') into rows from agg;

  select coalesce(jsonb_agg(jsonb_build_object('a', m.entry_a, 'b', m.entry_b, 'w', m.winner,
                                               'pa', m.games_a, 'pb', m.games_b, 'counts', m.result = 'played')), '[]')
    into ms
    from public.matches m
   where m.draw_id = p_draw and m.stage = 'group' and m.status = 'final' and m.result <> 'cancelled' and m.winner is not null;

  for g in select distinct x ->> 'group_label' from jsonb_array_elements(rows) x order by 1 loop
    select jsonb_agg(jsonb_build_object('id', x ->> 'entry_id', 'pf', x -> 'games_for', 'pa', x -> 'games_against', 'seed', x -> 'seed'))
      into teams from jsonb_array_elements(rows) x where x ->> 'group_label' = g;
    ordered := '{}';
    for w in select distinct (x ->> 'won')::int from jsonb_array_elements(rows) x where x ->> 'group_label' = g order by 1 desc loop
      ordered := ordered || public.pb_tiebreak(
        array(select (x ->> 'entry_id')::uuid from jsonb_array_elements(rows) x
               where x ->> 'group_label' = g and (x ->> 'won')::int = w order by (x ->> 'seed')::int),
        teams, ms);
    end loop;
    for i in 1 .. cardinality(ordered) loop
      ranks := ranks || jsonb_build_object(ordered[i]::text, i);
    end loop;
  end loop;

  return query
    select x ->> 'group_label', (x ->> 'entry_id')::uuid, (x ->> 'seed')::int, (x ->> 'played')::int, (x ->> 'won')::int,
           (x ->> 'lost')::int, (x ->> 'sets_for')::int, (x ->> 'sets_against')::int, (x ->> 'games_for')::int,
           (x ->> 'games_against')::int, (ranks ->> (x ->> 'entry_id'))::int
      from jsonb_array_elements(rows) x
     order by 1, 11;
end
$$;

-- ── creating a pickleball tournament ─────────────────────────────────────
-- p_categories: [{division, level, max_teams, entry_fee, format, scoring, knockout_scoring, final_scoring}]
-- scoring values are pickleball presets (pb_bo3_11, pb_1_15, ...) or rules objects.
create function public.create_pickleball_tournament(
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
    if cat ->> 'format' not in ('groups_knockout', 'knockout', 'round_robin') then
      raise exception 'Pickleball formats: pools then knockout, straight knockout or round robin.' using errcode = '22023';
    end if;
    insert into public.tournament_categories (tournament_id, division, level, max_teams, entry_fee, format, scoring, knockout_scoring, final_scoring)
    values (t_id, (cat ->> 'division')::public.division, (cat ->> 'level')::public.level,
            coalesce((cat ->> 'max_teams')::int, 16), coalesce((cat ->> 'entry_fee')::int, 0),
            coalesce(cat ->> 'format', 'groups_knockout'), coalesce(cat ->> 'scoring', 'pb_bo3_11'),
            nullif(cat ->> 'knockout_scoring', ''), nullif(cat ->> 'final_scoring', ''));
  end loop;
  return t_id;
end
$$;

-- Every scoring column of a category must match the event's sport. Fires before
-- the existing guards (trigger names sort first), turning pickleball presets into
-- full rules objects and the padel default into the pickleball one.
create function public.categories_sport_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  sp text;
  pb_default constant text := 'pb_bo3_11';
begin
  select sport into sp from public.tournaments where id = new.tournament_id;
  if sp = 'pickleball' then
    if new.scoring is null or new.scoring = 'bo3' then new.scoring := pb_default; end if;
    if not public.pb_is(new.scoring) or (new.knockout_scoring is not null and not public.pb_is(new.knockout_scoring))
       or (new.semi_scoring is not null and not public.pb_is(new.semi_scoring))
       or (new.final_scoring is not null and not public.pb_is(new.final_scoring)) then
      raise exception 'Pickleball events use pickleball scoring.' using errcode = '22023';
    end if;
    if new.format not in ('groups_knockout', 'knockout', 'round_robin') then
      raise exception 'Pickleball formats: pools then knockout, straight knockout or round robin.' using errcode = '22023';
    end if;
    new.scoring := public.pb_rules(new.scoring)::text;
    if new.knockout_scoring is not null then new.knockout_scoring := public.pb_rules(new.knockout_scoring)::text; end if;
    if new.semi_scoring is not null then new.semi_scoring := public.pb_rules(new.semi_scoring)::text; end if;
    if new.final_scoring is not null then new.final_scoring := public.pb_rules(new.final_scoring)::text; end if;
  elsif public.pb_is(new.scoring) or public.pb_is(new.knockout_scoring) or public.pb_is(new.semi_scoring) or public.pb_is(new.final_scoring) then
    raise exception 'Padel events use padel scoring.' using errcode = '22023';
  end if;
  return new;
end
$$;
revoke execute on function public.categories_sport_guard() from public, anon, authenticated;
create trigger categories_0_sport_guard before insert or update of scoring, knockout_scoring, semi_scoring, final_scoring, format
  on public.tournament_categories for each row execute function public.categories_sport_guard();

-- ── ratings: padel only ──────────────────────────────────────────────────
create or replace view public.rating_matches_v
with (security_invoker = true) as
with resolved as (
  select m.id, m.tournament_id, m.played_on, m.stage, c.level,
         public.resolve_player(m.a1) as a1, public.resolve_player(m.a2) as a2,
         public.resolve_player(m.b1) as b1, public.resolve_player(m.b2) as b2,
         m.games_a, m.games_b
  from public.matches m
  join public.tournaments t on t.id = m.tournament_id
  join public.tournament_categories c on c.id = m.category_id
  where t.recognised and t.sport = 'padel' and m.status = 'final' and m.result in ('played', 'retired')
)
select id, tournament_id, played_on,
       case level when 'beginner' then 'Beginner'
                  when 'medium'   then 'Intermediate'
                  else 'Advanced' end as category,
       stage::text as stage, a1, a2, b1, b2,
       case when stage = 'supertiebreak' then (games_a > games_b)::int else games_a end as games_a,
       case when stage = 'supertiebreak' then (games_b > games_a)::int else games_b end as games_b
from resolved
where a1 <> a2 and a1 <> b1 and a1 <> b2 and a2 <> b1 and a2 <> b2 and b1 <> b2
  and games_a + games_b > 0;

-- ════ padel rules, unchanged, under padel_* names; the public names dispatch ════
create or replace function public.padel_scoring_rules(p_scoring text)
returns jsonb language sql immutable as $$
  select case
    when p_scoring like '{%' then
      '{"sets":3,"games":6,"win_by":2,"tiebreak":true,"tb_at":6,"tb_points":7,"decider":"set","super_points":10,"timed":false}'::jsonb
      || p_scoring::jsonb
    when p_scoring = 'bo3_stb' then
      '{"sets":3,"games":6,"win_by":2,"tiebreak":true,"tb_at":6,"tb_points":7,"decider":"super","super_points":10,"timed":false}'::jsonb
    when p_scoring = 'one_set' then
      '{"sets":1,"games":6,"win_by":2,"tiebreak":true,"tb_at":6,"tb_points":7,"decider":"set","super_points":10,"timed":false}'::jsonb
    when p_scoring = 'pro_set' then
      '{"sets":1,"games":9,"win_by":2,"tiebreak":true,"tb_at":8,"tb_points":7,"decider":"set","super_points":10,"timed":false}'::jsonb
    when p_scoring = 'timed' then
      '{"sets":1,"games":6,"win_by":2,"tiebreak":false,"tb_at":6,"tb_points":7,"decider":"set","super_points":10,"timed":true}'::jsonb
    else
      '{"sets":3,"games":6,"win_by":2,"tiebreak":true,"tb_at":6,"tb_points":7,"decider":"set","super_points":10,"timed":false}'::jsonb
  end
$$;
create or replace function public.scoring_rules(p_scoring text)
returns jsonb language sql immutable as $$
  select case when public.pb_is(p_scoring) then public.pb_rules(p_scoring) else public.padel_scoring_rules(p_scoring) end
$$;
create or replace function public.padel_scoring_rules_problem(r jsonb)
returns text language plpgsql immutable as $$
begin
  begin
    if (r ->> 'sets')::int not in (1, 3, 5, 7, 9) then return 'Number of sets must be 1, 3, 5, 7 or 9.'; end if;
    if (r ->> 'games')::int not between 1 and 20 then return 'Games per set must be between 1 and 20.'; end if;
    if (r ->> 'win_by')::int not in (1, 2) then return 'A set is won by a lead of 1 or 2 games.'; end if;
    if (r ->> 'tb_points')::int not between 3 and 30 then return 'A tie-break goes to between 3 and 30 points.'; end if;
    if (r ->> 'super_points')::int not between 3 and 30 then return 'A super tie-break goes to between 3 and 30 points.'; end if;
    if r ->> 'decider' not in ('set', 'super') then return 'The deciding set is a normal set or a super tie-break.'; end if;
    if (r ->> 'tiebreak')::boolean then
      if (r ->> 'win_by')::int = 1 then return 'A tie-break only applies when a set is won by 2 games.'; end if;
      if (r ->> 'tb_at')::int not between 1 and (r ->> 'games')::int then
        return 'The tie-break must start at or below the games needed to win a set.';
      end if;
    end if;
    perform (r ->> 'timed')::boolean;
  exception when others then
    return 'Those scoring rules are not valid.';
  end;
  return null;
end
$$;
create or replace function public.scoring_rules_problem(r jsonb)
returns text language plpgsql immutable as $$
begin
  if coalesce(r ->> 'sport', '') = 'pickleball' then return public.pb_rules_problem(r); end if;
  return public.padel_scoring_rules_problem(r);
end
$$;
create or replace function public.padel_set_complete(p_scoring text, p_idx int, a int, b int)
returns boolean language plpgsql immutable as $$
declare
  r jsonb := public.scoring_rules(p_scoring);
  hi int := greatest(a, b);
  lo int := least(a, b);
  n int := (r ->> 'sets')::int;
  g int := (r ->> 'games')::int;
begin
  if (r ->> 'timed')::boolean then return false; end if;
  if n > 1 and p_idx = n - 1 and r ->> 'decider' = 'super' then
    return hi >= (r ->> 'super_points')::int and hi - lo >= 2;
  end if;
  return (hi >= g and hi - lo >= (r ->> 'win_by')::int)
      or ((r ->> 'tiebreak')::boolean and hi = (r ->> 'tb_at')::int + 1 and lo = (r ->> 'tb_at')::int);
end
$$;
create or replace function public.set_complete(p_scoring text, p_idx int, a int, b int)
returns boolean language plpgsql immutable as $$
begin
  if public.pb_is(p_scoring) then return public.pb_game_complete(public.pb_rules(p_scoring), p_idx, a, b); end if;
  return public.padel_set_complete(p_scoring, p_idx, a, b);
end
$$;
create or replace function public.padel_score_problem(p_sets jsonb, p_scoring text, p_final boolean)
returns text
language plpgsql stable as $$
declare
  r jsonb := public.scoring_rules(p_scoring);
  n int := jsonb_array_length(p_sets);
  need int := public.sets_to_win(p_scoring);
  max_sets int := (r ->> 'sets')::int;
  g int := (r ->> 'games')::int;
  wby int := (r ->> 'win_by')::int;
  tb boolean := (r ->> 'tiebreak')::boolean;
  tba int := (r ->> 'tb_at')::int;
  timed boolean := (r ->> 'timed')::boolean;
  sp int := (r ->> 'super_points')::int;
  a int; b int; hi int; lo int; wa int := 0; wb int := 0;
begin
  if n > max_sets then
    return format('This format has at most %s set(s).', max_sets);
  end if;
  for i in 0 .. n - 1 loop
    begin
      a := (p_sets -> i ->> 0)::int;
      b := (p_sets -> i ->> 1)::int;
    exception when others then
      return 'Scores must be whole numbers.';
    end;
    if a is null or b is null or a < 0 or b < 0 then return 'Scores must be whole numbers.'; end if;
    if wa >= need or wb >= need then return 'The match was already decided before this set.'; end if;
    hi := greatest(a, b); lo := least(a, b);

    if timed then
      if hi > 99 then return 'That score is too high.'; end if;
    elsif max_sets > 1 and i = max_sets - 1 and r ->> 'decider' = 'super' then
      if hi > sp and hi - lo <> 2 then
        return format('Super tie-break %s-%s is not possible: past %s it ends at a 2-point lead.', a, b, sp);
      end if;
    else
      if hi > g and not (hi - lo = wby or (tb and hi = tba + 1 and lo = tba)) then
        return format('%s-%s is not a possible set score.', a, b);
      end if;
      if tb and hi > tba + 1 then
        return format('%s-%s is not possible: at %s-%s a tie-break decides the set.', a, b, tba, tba);
      end if;
    end if;

    if public.set_complete(p_scoring, i, a, b) then
      if a > b then wa := wa + 1; else wb := wb + 1; end if;
    elsif i < n - 1 then
      return format('Set %s is not finished, but a later set has a score.', i + 1);
    end if;
  end loop;

  if p_final then
    if n = 0 then return 'Enter the score before finishing the match.'; end if;
    if timed then return null; end if;
    if wa < need and wb < need then
      return 'The match is not decided yet. Finish the sets, or record a retirement or walkover.';
    end if;
  end if;
  return null;
end
$$;
create or replace function public.score_problem(p_sets jsonb, p_scoring text, p_final boolean)
returns text language plpgsql stable as $$
begin
  if public.pb_is(p_scoring) then return public.pb_score_problem(p_sets, p_scoring, p_final); end if;
  return public.padel_score_problem(p_sets, p_scoring, p_final);
end
$$;
create or replace function public.padel_group_standings(p_draw uuid)
returns table (group_label text, entry_id uuid, seed int, played int, won int, lost int,
               sets_for int, sets_against int, games_for int, games_against int, rank int)
language sql stable security definer set search_path = ''
as $$
  with sc as (
    select c.scoring from public.draws d join public.tournament_categories c on c.id = d.category_id where d.id = p_draw
  ),
  ms as (
    select m.*, coalesce(m.scoring, (select scoring from sc)) as rules from public.matches m
    where m.draw_id = p_draw and m.stage = 'group' and m.status = 'final' and m.result <> 'cancelled'
  ),
  per as (
    select ms.id, ms.entry_a, ms.entry_b, ms.winner, ms.result,
           case when ms.result = 'walkover' then case ms.winner when 'a' then public.sets_to_win(ms.rules) else 0 end
                else (select count(*) from jsonb_array_elements(ms.sets) with ordinality x(s, i)
                      where public.set_complete(ms.rules, (i - 1)::int, (s ->> 0)::int, (s ->> 1)::int)
                        and (s ->> 0)::int > (s ->> 1)::int)::int end as sa,
           case when ms.result = 'walkover' then case ms.winner when 'b' then public.sets_to_win(ms.rules) else 0 end
                else (select count(*) from jsonb_array_elements(ms.sets) with ordinality x(s, i)
                      where public.set_complete(ms.rules, (i - 1)::int, (s ->> 0)::int, (s ->> 1)::int)
                        and (s ->> 1)::int > (s ->> 0)::int)::int end as sb,
           case when ms.result = 'walkover' then case ms.winner when 'a' then 6 * public.sets_to_win(ms.rules) else 0 end
                else ms.games_a end as ga,
           case when ms.result = 'walkover' then case ms.winner when 'b' then 6 * public.sets_to_win(ms.rules) else 0 end
                else ms.games_b end as gb
    from ms
  ),
  rows as (
    select entry_a as entry_id, (winner = 'a')::int as w, (winner = 'b')::int as l, sa as sf, sb as sg, ga as gf, gb as gg from per
    union all
    select entry_b, (winner = 'b')::int, (winner = 'a')::int, sb, sa, gb, ga from per
  ),
  agg as (
    select de.group_label, de.entry_id, de.seed,
           count(r.entry_id)::int as played, coalesce(sum(r.w), 0)::int as won, coalesce(sum(r.l), 0)::int as lost,
           coalesce(sum(r.sf), 0)::int as sets_for, coalesce(sum(r.sg), 0)::int as sets_against,
           coalesce(sum(r.gf), 0)::int as games_for, coalesce(sum(r.gg), 0)::int as games_against
    from public.draw_entries de left join rows r on r.entry_id = de.entry_id
    where de.draw_id = p_draw and de.group_label is not null
    group by de.group_label, de.entry_id, de.seed
  ),
  -- wins against the teams it is level with (2 tied: their own match decides;
  -- 3 tied in a circle: everyone has 1, so the differences decide)
  h2h as (
    select a.entry_id,
           (select count(*) from per p join agg o on o.entry_id <> a.entry_id and o.group_label = a.group_label and o.won = a.won
             where (p.entry_a = a.entry_id and p.entry_b = o.entry_id and p.winner = 'a')
                or (p.entry_b = a.entry_id and p.entry_a = o.entry_id and p.winner = 'b'))::int as hw
    from agg a
  )
  select a.group_label, a.entry_id, a.seed, a.played, a.won, a.lost, a.sets_for, a.sets_against,
         a.games_for, a.games_against,
         (row_number() over (partition by a.group_label
                 order by a.won desc, h.hw desc, (a.sets_for - a.sets_against) desc,
                          (a.games_for - a.games_against) desc, a.games_for desc, a.seed))::int
  from agg a join h2h h on h.entry_id = a.entry_id
$$;
create or replace function public.group_standings(p_draw uuid)
returns table (group_label text, entry_id uuid, seed int, played int, won int, lost int,
               sets_for int, sets_against int, games_for int, games_against int, rank int)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.draws d join public.tournaments t on t.id = d.tournament_id
             where d.id = p_draw and t.sport = 'pickleball') then
    return query select * from public.pb_group_standings(p_draw);
  else
    return query select * from public.padel_group_standings(p_draw);
  end if;
end
$$;
create or replace function public.padel_player_block_reason(p_category uuid, p_player text, p_as_partner boolean default false)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  pl public.players;
  lv public.level;
  who text;
begin
  select * into c from public.tournament_categories where id = p_category;
  select * into pl from public.players where id = p_player;
  if pl.id is null or pl.removed_at is not null or pl.merged_into is not null then
    return 'That player can''t be selected.';
  end if;
  who := case when p_as_partner then pl.full_name || ' is' else 'You''re' end;

  if c.division = 'MD' and pl.gender <> 'M' then
    return case when p_as_partner then pl.full_name || ' can''t play Men''s.' else 'Men''s categories are for men.' end;
  elsif c.division = 'WD' and pl.gender <> 'F' then
    return case when p_as_partner then pl.full_name || ' can''t play Women''s.' else 'Women''s categories are for women.' end;
  end if;

  if exists (select 1 from public.entry_players ep
             where ep.category_id = p_category and ep.player_id = p_player and ep.active) then
    return case when p_as_partner
                then pl.full_name || ' is already registered in this category.'
                else 'You''re already registered in this category.' end;
  end if;

  lv := public.player_level(p_player, c.division);
  if not (c.level = any (public.allowed_levels(lv))) then
    return who || ' rated ' || public.level_label(lv) || ', so '
           || public.level_label(c.level) || ' isn''t available.';
  end if;
  return null;
end
$$;
create or replace function public.pb_player_block_reason(p_category uuid, p_player text, p_as_partner boolean default false)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  pl public.players;
  lv public.level;
  who text;
begin
  select * into c from public.tournament_categories where id = p_category;
  select * into pl from public.players where id = p_player;
  if pl.id is null or pl.removed_at is not null or pl.merged_into is not null then
    return 'That player can''t be selected.';
  end if;
  who := case when p_as_partner then pl.full_name || ' is' else 'You''re' end;

  if c.division = 'MD' and pl.gender <> 'M' then
    return case when p_as_partner then pl.full_name || ' can''t play Men''s.' else 'Men''s categories are for men.' end;
  elsif c.division = 'WD' and pl.gender <> 'F' then
    return case when p_as_partner then pl.full_name || ' can''t play Women''s.' else 'Women''s categories are for women.' end;
  end if;

  if exists (select 1 from public.entry_players ep
             where ep.category_id = p_category and ep.player_id = p_player and ep.active) then
    return case when p_as_partner
                then pl.full_name || ' is already registered in this category.'
                else 'You''re already registered in this category.' end;
  end if;

  return null;
end
$$;
create or replace function public.player_block_reason(p_category uuid, p_player text, p_as_partner boolean default false)
returns text
language plpgsql stable security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.tournament_categories c join public.tournaments t on t.id = c.tournament_id
             where c.id = p_category and t.sport = 'pickleball') then
    return public.pb_player_block_reason(p_category, p_player, p_as_partner);
  end if;
  return public.padel_player_block_reason(p_category, p_player, p_as_partner);
end
$$;
create or replace function public.padel_entry_strength(p_entry uuid)
returns table (pair_rating numeric, provisional boolean)
language sql stable security definer set search_path = '' as $$
  with ps as (
    select coalesce(cr.rating,
             case c.level when 'beginner' then 3.0 when 'medium' then 5.0 else 7.0 end) as r,
           (cr.rating is null or cr.sd > 0.75) as prov
    from public.entry_players ep
    join public.entries e on e.id = ep.entry_id
    join public.tournament_categories c on c.id = e.category_id
    left join public.current_ratings cr on cr.player_id = public.resolve_player(ep.player_id)
    where ep.entry_id = p_entry and ep.active
  )
  select round(public.pair_pulse(min(r), max(r), public.current_gamma()), 2), bool_or(prov)
  from ps
$$;
-- pickleball has no ratings yet: every team is level, so seeding follows the draw's
-- seeding choice (registration order, random or the host's own order)
create or replace function public.entry_strength(p_entry uuid)
returns table (pair_rating numeric, provisional boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.entries e join public.tournaments t on t.id = e.tournament_id
             where e.id = p_entry and t.sport = 'pickleball') then
    return query select 0::numeric, true;
  else
    return query select * from public.padel_entry_strength(p_entry);
  end if;
end
$$;

-- ════ the scoring call: pickleball adds rally / timeout and its serve rules ════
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

-- ── permissions ──────────────────────────────────────────────────────────
revoke execute on function public.set_my_sports(text[]) from public, anon;
grant execute on function public.set_my_sports(text[]) to authenticated;
revoke execute on function public.create_pickleball_tournament(text, text, text, date, date, timestamptz, text, jsonb) from public, anon;
grant execute on function public.create_pickleball_tournament(text, text, text, date, date, timestamptz, text, jsonb) to authenticated;
revoke execute on function public.pb_group_standings(uuid) from public, anon, authenticated;
revoke execute on function public.padel_group_standings(uuid) from public, anon, authenticated;

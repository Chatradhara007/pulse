-- Custom scoring: hosts (and Admin) set the rules of every category themselves.
--
-- tournament_categories.scoring is now EITHER a preset key (bo3, bo3_stb,
-- one_set, pro_set, timed: kept as shortcuts) OR a JSON rules object:
--   sets          sets in the match, odd: 1, 3, 5 ... (first to sets/2+1 wins)
--   games         games to win a set                          (padel: 6)
--   win_by        lead needed to win a set, 1 or 2            (padel: 2)
--   tiebreak      play a tie-break when games reach tb_at     (padel: true)
--   tb_at         games each that trigger it                  (padel: 6; recorded as tb_at+1 - tb_at)
--   tb_points     points to win a tie-break, win by 2         (padel: 7)
--   decider       'set' (a normal last set) or 'super' (last set is a super tie-break)
--   super_points  points to win the super tie-break, win by 2 (10)
--   timed         free scoring: any games, no structure
-- Points inside a game (15/30/40, deuce, advantage) are called on court;
-- the system records games, as before.

alter table public.tournament_categories drop constraint if exists tournament_categories_scoring_check;

-- Preset key or JSON object -> full rules. Anything else falls back to bo3.
create function public.scoring_rules(p_scoring text)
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

-- Why these rules can't be used (null = fine).
create function public.scoring_rules_problem(r jsonb)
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

-- Normalise and validate on every write, so no path (RPC, seed, SQL) can store bad rules.
create function public.categories_scoring_guard()
returns trigger language plpgsql as $$
declare
  why text;
begin
  if new.scoring is null then new.scoring := 'bo3'; end if;
  if new.scoring like '{%' then
    begin
      perform new.scoring::jsonb;
    exception when others then
      raise exception 'Those scoring rules are not valid.' using errcode = '22023';
    end;
    why := public.scoring_rules_problem(public.scoring_rules(new.scoring));
    if why is not null then raise exception '%', why using errcode = '22023'; end if;
    new.scoring := public.scoring_rules(new.scoring)::text;   -- canonical, complete
  elsif new.scoring not in ('bo3', 'bo3_stb', 'one_set', 'pro_set', 'timed') then
    raise exception 'Unknown scoring format.' using errcode = '22023';
  end if;
  return new;
end
$$;
create trigger categories_scoring_guard before insert or update of scoring on public.tournament_categories
  for each row execute function public.categories_scoring_guard();

-- ── the rules engine (same signatures as before; every caller keeps working) ──
create or replace function public.sets_to_win(p_scoring text)
returns int language sql immutable as $$
  select (public.scoring_rules(p_scoring) ->> 'sets')::int / 2 + 1
$$;

create or replace function public.set_complete(p_scoring text, p_idx int, a int, b int)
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

create or replace function public.score_problem(p_sets jsonb, p_scoring text, p_final boolean)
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

create or replace function public.score_winner(p_sets jsonb, p_scoring text)
returns char(1)
language plpgsql immutable as $$
declare
  a int; b int; wa int := 0; wb int := 0; ga int := 0; gb int := 0;
begin
  for i in 0 .. jsonb_array_length(p_sets) - 1 loop
    a := (p_sets -> i ->> 0)::int; b := (p_sets -> i ->> 1)::int;
    ga := ga + a; gb := gb + b;
    if public.set_complete(p_scoring, i, a, b) then
      if a > b then wa := wa + 1; else wb := wb + 1; end if;
    end if;
  end loop;
  if (public.scoring_rules(p_scoring) ->> 'timed')::boolean then
    return case when ga > gb then 'a' when gb > ga then 'b' end;
  end if;
  return case when wa >= public.sets_to_win(p_scoring) then 'a'
              when wb >= public.sets_to_win(p_scoring) then 'b' end;
end
$$;

-- Host (own event) or Admin (any event) changes a category's rules. After play
-- has started only an Admin can, with a reason, and it is audited.
drop function if exists public.set_category_scoring(uuid, text);
create function public.set_category_scoring(p_category uuid, p_scoring text, p_reason text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  started boolean;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null then raise exception 'Category not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(c.tournament_id);
  started := exists (select 1 from public.matches where category_id = p_category
                     and (status <> 'scheduled' or jsonb_array_length(sets) > 0));
  if started then
    if not public.is_admin() then
      raise exception 'Matches in this category have started, so the rules are fixed. Ask an Admin to change them.' using errcode = 'P0001';
    end if;
    if coalesce(btrim(p_reason), '') = '' then
      raise exception 'Give a reason for changing the rules after play has started.' using errcode = 'P0001';
    end if;
  end if;
  update public.tournament_categories set scoring = p_scoring where id = p_category;   -- the guard validates
  if started then
    insert into public.audit_log (actor, action, detail, reason)
    values (auth.uid(), 'set_category_scoring',
            jsonb_build_object('category', p_category, 'from', c.scoring, 'to', p_scoring), p_reason);
  end if;
end
$$;
revoke execute on function public.set_category_scoring(uuid, text, text) from public, anon;
grant execute on function public.set_category_scoring(uuid, text, text) to authenticated;

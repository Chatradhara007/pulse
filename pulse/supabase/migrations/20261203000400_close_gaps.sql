-- Closing the gaps from the 3 Dec review.
--   1. Rating runs wait for an admin: a finished run is saved as a draft and only
--      players see it after Admin -> Ratings -> Publish. Drafts are visible to admins only.
--   2. A player's rated level is the HIGHEST level they played in rated events
--      (11 Deccan players played two levels; before, the first one counted).
--   3. Automatic move-up while levels are rated separately: one level up when a
--      player is confidently near the top of their level. Never down.
--   4. Badminton pools rank by BWF rules (wins, head-to-head for two, then game
--      difference, then point difference).
--   5. Win-loss totals computed in the database (the leaderboard read every match).
--   6. "None of these are me" on claim suggestions is saved to the account.

-- ── settings ──────────────────────────────────────────────────────────────
alter table public.rating_settings
  add column review_runs         boolean not null default true,
  add column promote_min_matches int     not null default 6    check (promote_min_matches between 1 and 100),
  add column promote_percentile  numeric not null default 0.80 check (promote_percentile > 0.5 and promote_percentile < 1),
  add column promote_min_group   int     not null default 8    check (promote_min_group between 2 and 1000);

-- ── 1. review before publish ─────────────────────────────────────────────
alter table public.rating_runs
  add column reviewed_by uuid references auth.users (id),
  add column reviewed_at timestamptz,
  add column review_note text;

-- the rating job calls this when a run finishes; with review on, the run waits
create or replace function public.publish_rating_run(p_run bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce((select review_runs from public.rating_settings), true) then
    update public.rating_runs set status = 'done', phase = 'review', published = false, finished_at = now()
     where id = p_run;
    return;
  end if;
  update public.rating_runs
     set status = 'done', phase = 'done', published = true, finished_at = now()
   where id = p_run;
  perform public.recompute_levels(null);
end
$$;

create function public.admin_publish_rating_run(p_run bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare r public.rating_runs;
begin
  perform public.require_admin_reason(p_reason);
  select * into r from public.rating_runs where id = p_run for update;
  if r.id is null then raise exception 'Unknown run.' using errcode = 'P0001'; end if;
  if r.status <> 'done' then raise exception 'Only a finished run can be published.' using errcode = 'P0001'; end if;
  if r.published then raise exception 'This run is already published.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.rating_runs x where x.published and x.id > p_run) then
    raise exception 'A newer run is already published.' using errcode = 'P0001';
  end if;
  update public.rating_runs
     set published = true, phase = 'done', reviewed_by = auth.uid(), reviewed_at = now(), review_note = btrim(p_reason)
   where id = p_run;
  perform public.recompute_levels(null);
  perform public.write_audit('publish_rating_run', jsonb_build_object('run', p_run), p_reason);
end
$$;

create function public.admin_discard_rating_run(p_run bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare r public.rating_runs;
begin
  perform public.require_admin_reason(p_reason);
  select * into r from public.rating_runs where id = p_run for update;
  if r.id is null then raise exception 'Unknown run.' using errcode = 'P0001'; end if;
  if r.published then raise exception 'A published run can''t be discarded. Publish a newer run instead.' using errcode = 'P0001'; end if;
  if r.status in ('queued', 'running') then raise exception 'Wait for the run to finish first.' using errcode = 'P0001'; end if;
  update public.rating_runs
     set status = 'failed', phase = 'discarded', error = 'Discarded by admin: ' || btrim(p_reason),
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = btrim(p_reason)
   where id = p_run;
  perform public.write_audit('discard_rating_run', jsonb_build_object('run', p_run), p_reason);
end
$$;

-- draft vs what players see now, one row per player in the draft
create function public.admin_rating_review(p_run bigint)
returns table (player_id text, full_name text, gender text, level text, rating numeric, sd numeric, n_matches int,
               current_rating numeric, change numeric)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query
  select r.player_id, p.full_name, p.gender::text, r.entry_category, r.rating, r.sd, r.n_matches,
         c.rating, round(r.rating - c.rating, 3)
    from public.player_ratings r
    join public.players p on p.id = r.player_id
    left join public.current_ratings c on c.player_id = r.player_id
   where r.run_id = p_run
   order by r.entry_category, p.gender, r.rating desc;
end
$$;

-- drafts must not leak through the public tables
drop policy "public ratings" on public.player_ratings;
create policy "published ratings, or admins" on public.player_ratings for select
  using (exists (select 1 from public.rating_runs x where x.id = run_id and x.published) or public.is_admin());
drop policy "public rating history" on public.rating_history;
create policy "published history, or admins" on public.rating_history for select
  using (exists (select 1 from public.rating_runs x where x.id = run_id and x.published) or public.is_admin());

revoke execute on function public.admin_publish_rating_run(bigint, text) from public, anon;
grant execute on function public.admin_publish_rating_run(bigint, text) to authenticated;
revoke execute on function public.admin_discard_rating_run(bigint, text) from public, anon;
grant execute on function public.admin_discard_rating_run(bigint, text) to authenticated;
revoke execute on function public.admin_rating_review(bigint) from public, anon;
grant execute on function public.admin_rating_review(bigint) to authenticated;

-- ── 2. rated level = highest level played ────────────────────────────────
create function public.highest_rated_level(p_player text)
returns text
language sql stable security definer set search_path = ''
as $$
  select v.category from public.rating_matches_v v
   where p_player in (v.a1, v.a2, v.b1, v.b2)
   order by case v.category when 'Advanced' then 3 when 'Intermediate' then 2 else 1 end desc
   limit 1
$$;

create function public.player_ratings_highest_level()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.entry_category := coalesce(public.highest_rated_level(new.player_id), new.entry_category);
  return new;
end
$$;
revoke execute on function public.player_ratings_highest_level() from public, anon, authenticated;
create trigger player_ratings_highest_level before insert on public.player_ratings
  for each row execute function public.player_ratings_highest_level();

-- the run already published (Deccan) gets the same correction
update public.player_ratings r
   set entry_category = coalesce(public.highest_rated_level(r.player_id), r.entry_category)
 where r.run_id = (select run_id from public.current_run_id);

-- ── 3. automatic move-up (never down) ────────────────────────────────────
create table public.player_promotions (
  player_id   text primary key references public.players (id),
  level       public.level not null,
  from_level  public.level not null,
  run_id      bigint references public.rating_runs (id),
  promoted_at timestamptz not null default now()
);
alter table public.player_promotions enable row level security;
create policy "anyone reads promotions" on public.player_promotions for select using (true);

-- record move-ups earned in the current published run
create function public.apply_promotions()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  st public.rating_settings;
  n int;
begin
  select * into st from public.rating_settings;
  with cur as (
    select r.player_id, r.rating, r.sd, r.n_matches, r.entry_category, r.run_id, p.gender
      from public.current_ratings r join public.players p on p.id = r.player_id
     where p.merged_into is null and p.removed_at is null
  ),
  grp as (
    select entry_category, gender, count(*) as n,
           percentile_cont(st.promote_percentile) within group (order by rating) as cut
      from cur group by entry_category, gender
  ),
  winners as (
    select c.player_id, c.run_id,
           case c.entry_category when 'Beginner' then 'beginner'::public.level else 'medium'::public.level end as from_level,
           case c.entry_category when 'Beginner' then 'medium'::public.level else 'pro'::public.level end as to_level
      from cur c join grp g on g.entry_category = c.entry_category and g.gender = c.gender
     where c.entry_category in ('Beginner', 'Intermediate')
       and c.n_matches >= st.promote_min_matches
       and g.n >= st.promote_min_group
       and c.rating - c.sd >= g.cut
  )
  insert into public.player_promotions as pp (player_id, level, from_level, run_id)
  select player_id, to_level, from_level, run_id from winners
  on conflict (player_id) do update
    set level = excluded.level, from_level = pp.from_level, run_id = excluded.run_id, promoted_at = now()
    where public.level_rank(excluded.level) > public.level_rank(pp.level);
  get diagnostics n = row_count;
  return n;
end
$$;
revoke execute on function public.apply_promotions() from public, anon, authenticated;

-- recompute_levels: moves-up count, while levels follow the level played
CREATE OR REPLACE FUNCTION public.recompute_levels(p_player text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n int;
begin
  if coalesce((select levels_from = 'entry' from public.rating_settings), true) then
    perform public.apply_promotions();
  end if;
  with targets as (
    select p.id as player_id, d.division
    from public.players p
    cross join lateral unnest(public.divisions_for(p.gender)) as d(division)
    where p.merged_into is null and p.removed_at is null
      and (p_player is null or p.id = p_player)
  ),
  calc as (
    select t.player_id, t.division,
           cr.rating, cr.entry_category,
           coalesce((select st.levels_from = 'entry' from public.rating_settings st), true) as per_level,
           cfg.pro_min, cfg.medium_min, cfg.hysteresis,
           prev.rating_level as prev_level, f.floor, pr.level as promoted
    from targets t
    join public.rating_config cfg on cfg.division = t.division
    left join public.current_ratings cr on cr.player_id = t.player_id
    left join public.player_levels prev on prev.player_id = t.player_id and prev.division = t.division
    left join public.player_level_floors f on f.player_id = t.player_id and f.division = t.division
    left join public.player_promotions pr on pr.player_id = t.player_id
  ),
  lv as (
    select player_id, division, floor,
           case
             when rating is null then null
             -- levels were rated in separate draws: take the level they played at
             -- (or the level they were moved up to: never down)
             when per_level then case when public.level_rank(promoted) > public.level_rank(
                                             case entry_category when 'Advanced' then 'pro'::public.level
                                                                 when 'Intermediate' then 'medium'::public.level
                                                                 else 'beginner'::public.level end)
                                      then promoted
                                      else case entry_category when 'Advanced' then 'pro'::public.level
                                                               when 'Intermediate' then 'medium'::public.level
                                                               when 'Beginner' then 'beginner'::public.level end end
             when rating >= pro_min - case when prev_level = 'pro' then hysteresis else 0 end
               then 'pro'::public.level
             when rating >= medium_min - case when prev_level in ('pro', 'medium') then hysteresis else 0 end
               then 'medium'::public.level
             else 'beginner'::public.level
           end as rating_level
    from calc
  )
  insert into public.player_levels as pl (player_id, division, level, rating_level, floor, updated_at)
  select player_id, division,
         case when public.level_rank(floor) > public.level_rank(rating_level) then floor
              else coalesce(rating_level, floor) end,
         rating_level, floor, now()
  from lv
  on conflict (player_id, division) do update
    set level = excluded.level, rating_level = excluded.rating_level,
        floor = excluded.floor, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  return n;
end
$function$;

create function public.admin_set_promotion_rule(p_min_matches int, p_percentile numeric, p_min_group int, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_admin_reason(p_reason);
  update public.rating_settings
     set promote_min_matches = p_min_matches, promote_percentile = p_percentile, promote_min_group = p_min_group, updated_at = now();
  perform public.recompute_levels(null);
  perform public.write_audit('set_promotion_rule',
    jsonb_build_object('min_matches', p_min_matches, 'percentile', p_percentile, 'min_group', p_min_group), p_reason);
end
$$;
revoke execute on function public.admin_set_promotion_rule(int, numeric, int, text) from public, anon;
grant execute on function public.admin_set_promotion_rule(int, numeric, int, text) to authenticated;

create function public.admin_set_rating_review(p_on boolean, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_admin_reason(p_reason);
  update public.rating_settings set review_runs = p_on, updated_at = now();
  perform public.write_audit('set_rating_review', jsonb_build_object('on', p_on), p_reason);
end
$$;
revoke execute on function public.admin_set_rating_review(boolean, text) from public, anon;
grant execute on function public.admin_set_rating_review(boolean, text) to authenticated;

select public.recompute_levels(null);

-- ── 4. badminton pool ranking (BWF) ──────────────────────────────────────
-- Level on wins: two -> their match; three or more -> game difference, then point
-- difference across the pool; whenever exactly two remain level -> their match; then seed.
create function public.bd_tiebreak(p_ids uuid[], p_teams jsonb, p_ms jsonb)
returns uuid[]
language plpgsql immutable
as $$
declare
  res uuid[] := '{}';
  wa int; wb int;
  crit int;
  keys jsonb;
  kv numeric;
  grp uuid[];
begin
  if cardinality(p_ids) <= 1 then return p_ids; end if;
  if cardinality(p_ids) = 2 then
    select count(*) filter (where (m ->> 'a')::uuid = p_ids[1] and m ->> 'w' = 'a' or (m ->> 'b')::uuid = p_ids[1] and m ->> 'w' = 'b'),
           count(*) filter (where (m ->> 'a')::uuid = p_ids[2] and m ->> 'w' = 'a' or (m ->> 'b')::uuid = p_ids[2] and m ->> 'w' = 'b')
      into wa, wb
      from jsonb_array_elements(p_ms) m
     where (m ->> 'a')::uuid = any (p_ids) and (m ->> 'b')::uuid = any (p_ids);
    if wa > wb then return p_ids; end if;
    if wb > wa then return array[p_ids[2], p_ids[1]]; end if;
  end if;
  for crit in 1 .. 2 loop
    select jsonb_object_agg(t.id::text, case crit
             when 1 then coalesce((x ->> 'gf')::int, 0) - coalesce((x ->> 'ga')::int, 0)
             else (x ->> 'pf')::int - (x ->> 'pa')::int end)
      into keys
      from unnest(p_ids) t(id)
      join jsonb_array_elements(p_teams) x on (x ->> 'id')::uuid = t.id;
    if (select count(distinct value) from jsonb_each(keys)) > 1 then
      for kv in select distinct (value)::numeric from jsonb_each(keys) order by 1 desc loop
        grp := array(select t.id from unnest(p_ids) with ordinality t(id, o) where (keys ->> t.id::text)::numeric = kv order by o);
        res := res || public.bd_tiebreak(grp, p_teams, p_ms);
      end loop;
      return res;
    end if;
  end loop;
  return array(select (x ->> 'id')::uuid from jsonb_array_elements(p_teams) x
                where (x ->> 'id')::uuid = any (p_ids) order by (x ->> 'seed')::int);
end
$$;

-- pb_group_standings: badminton pools use bd_tiebreak
CREATE OR REPLACE FUNCTION public.pb_group_standings(p_draw uuid)
 RETURNS TABLE(group_label text, entry_id uuid, seed integer, played integer, won integer, lost integer, sets_for integer, sets_against integer, games_for integer, games_against integer, rank integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  rows jsonb;
  ms jsonb;
  teams jsonb;
  g text;
  w int;
  ordered uuid[];
  ranks jsonb := '{}';
  bd boolean := exists (select 1 from public.draws d join public.tournaments t on t.id = d.tournament_id
                         where d.id = p_draw and t.sport = 'badminton');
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
    select jsonb_agg(jsonb_build_object('id', x ->> 'entry_id', 'pf', x -> 'games_for', 'pa', x -> 'games_against', 'seed', x -> 'seed',
                                        'gf', x -> 'sets_for', 'ga', x -> 'sets_against'))
      into teams from jsonb_array_elements(rows) x where x ->> 'group_label' = g;
    ordered := '{}';
    for w in select distinct (x ->> 'won')::int from jsonb_array_elements(rows) x where x ->> 'group_label' = g order by 1 desc loop
      ordered := ordered || case when bd then public.bd_tiebreak(
        array(select (x ->> 'entry_id')::uuid from jsonb_array_elements(rows) x
               where x ->> 'group_label' = g and (x ->> 'won')::int = w order by (x ->> 'seed')::int),
        teams, ms) else public.pb_tiebreak(
        array(select (x ->> 'entry_id')::uuid from jsonb_array_elements(rows) x
               where x ->> 'group_label' = g and (x ->> 'won')::int = w order by (x ->> 'seed')::int),
        teams, ms) end;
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
$function$;

-- ── 5. win-loss totals in the database ───────────────────────────────────
-- Same rules as web/src/lib/results.ts: finished padel matches outside test events;
-- walkovers and cancelled matches left out; retirements count with the games played.
create function public.player_results(p_sport text default 'padel')
returns table (player_id text, full_name text, gender text, played int, won int, lost int, games_for int, games_against int)
language sql stable security definer set search_path = ''
as $$
  with m as (
    select mt.winner, mt.games_a, mt.games_b, mt.sets,
           (select coalesce(sum((s ->> 0)::int), 0) from jsonb_array_elements(mt.sets) s) as ga,
           (select coalesce(sum((s ->> 1)::int), 0) from jsonb_array_elements(mt.sets) s) as gb,
           mt.a1, mt.a2, mt.b1, mt.b2
      from public.matches mt join public.tournaments t on t.id = mt.tournament_id
     where mt.status = 'final' and t.sport = p_sport and not t.is_test
       and mt.winner is not null and mt.result not in ('walkover', 'cancelled')
  ),
  sides as (
    select public.resolve_player(x.p) as pid, (m.winner = 'a') as won, m.ga as gf, m.gb as gg
      from m cross join lateral (values (m.a1), (m.a2)) x(p) where x.p is not null
    union all
    select public.resolve_player(x.p), (m.winner = 'b'), m.gb, m.ga
      from m cross join lateral (values (m.b1), (m.b2)) x(p) where x.p is not null
  )
  select s.pid, p.full_name, p.gender::text, count(*)::int, count(*) filter (where s.won)::int,
         count(*) filter (where not s.won)::int, sum(s.gf)::int, sum(s.gg)::int
    from sides s join public.players p on p.id = s.pid
   where p.removed_at is null
   group by s.pid, p.full_name, p.gender
$$;
grant execute on function public.player_results(text) to anon, authenticated;

-- ── 6. claim suggestions dismissed on the account ────────────────────────
create table public.claim_dismissals (
  user_id   uuid not null references auth.users (id) on delete cascade,
  player_id text not null references public.players (id),
  created_at timestamptz not null default now(),
  primary key (user_id, player_id)
);
alter table public.claim_dismissals enable row level security;   -- reached through the functions only

create function public.dismiss_claim_candidates(p_players text[])
returns void
language sql security definer set search_path = ''
as $$
  insert into public.claim_dismissals (user_id, player_id)
  select auth.uid(), x from unnest(coalesce(p_players, '{}')) x
   where auth.uid() is not null and exists (select 1 from public.players p where p.id = x)
  on conflict do nothing
$$;
revoke execute on function public.dismiss_claim_candidates(text[]) from public, anon;
grant execute on function public.dismiss_claim_candidates(text[]) to authenticated;

-- claim_candidates: skip what the person said isn't them
CREATE OR REPLACE FUNCTION public.claim_candidates()
 RETURNS TABLE(player_id text, full_name text, similarity numeric, n_matches integer, events text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me public.players;
begin
  select * into me from public.players where user_id = auth.uid() and merged_into is null and removed_at is null;
  if me.id is null then return; end if;
  return query
  with cand as (
    select p.id, p.full_name,
           extensions.similarity(p.full_name, me.full_name) as sim,
           (select array_agg(w order by w) from unnest(string_to_array(btrim(lower(regexp_replace(p.full_name, '[^A-Za-z ]', '', 'g'))), ' ')) w where w <> '') as pw,
           (select array_agg(w order by w) from unnest(string_to_array(btrim(lower(regexp_replace(me.full_name, '[^A-Za-z ]', '', 'g'))), ' ')) w where w <> '') as mw
      from public.players p
     where p.user_id is null and p.merged_into is null and p.removed_at is null
       and not exists (select 1 from public.claim_dismissals d where d.user_id = auth.uid() and d.player_id = p.id)
       and p.gender = me.gender and p.id <> me.id
  )
  select c.id, c.full_name, round(c.sim::numeric, 2),
         (select count(*)::int from public.matches m where c.id in (m.a1, m.a2, m.b1, m.b2)),
         (select string_agg(distinct t.name, ', ')
            from public.entry_players ep join public.tournaments t on t.id = ep.tournament_id
           where ep.player_id = c.id and not t.is_test)
    from cand c
   where c.sim >= 0.3
      -- any shared word, e.g. "Vijay" in "Vijay Anand"
      or exists (select 1 from unnest(c.pw) a join unnest(c.mw) b on a = b and length(a) >= 3)
   order by c.sim desc, c.full_name
   limit 8;
end
$function$;

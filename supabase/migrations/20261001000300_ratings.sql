-- Ratings: what the engine sees, what it writes, and the levels derived from it.
--
-- Ratings are written ONLY by the rating-job Edge Function (service role) as a
-- complete run. No API lets a person write a rating.

create type public.run_status as enum ('queued', 'running', 'done', 'failed');

-- ── what the engine is allowed to see (mirrors Store.rating_matches) ─────
--   * only FINAL matches of RECOGNISED tournaments
--   * voided matches excluded (they stay in the record for the audit)
--   * merged players resolved to their surviving id
--   * a super tie-break counts as one game to the winner (spec §3.1)
--   * our levels map onto the engine's entry categories so its prior works
create view public.rating_matches_v
with (security_invoker = true) as
with resolved as (
  select m.id, m.tournament_id, m.played_on, m.stage, c.level,
         public.resolve_player(m.a1) as a1, public.resolve_player(m.a2) as a2,
         public.resolve_player(m.b1) as b1, public.resolve_player(m.b2) as b2,
         m.games_a, m.games_b
  from public.matches m
  join public.tournaments t on t.id = m.tournament_id
  join public.tournament_categories c on c.id = m.category_id
  where t.recognised and m.status = 'final'
)
select id, tournament_id, played_on,
       case level when 'beginner' then 'Beginner'
                  when 'medium'   then 'Intermediate'
                  else 'Advanced' end as category,
       stage::text as stage, a1, a2, b1, b2,
       case when stage = 'supertiebreak' then (games_a > games_b)::int else games_a end as games_a,
       case when stage = 'supertiebreak' then (games_b > games_a)::int else games_b end as games_b
from resolved
where a1 <> a2 and a1 <> b1 and a1 <> b2 and a2 <> b1 and a2 <> b2 and b1 <> b2  -- a merge can collapse a match
  and games_a + games_b > 0;

-- ── runs ─────────────────────────────────────────────────────────────────
create table public.rating_runs (
  id              bigint generated always as identity primary key,
  status          public.run_status not null default 'queued',
  phase           text not null default 'queued',
  reason          text not null default '',
  requested_by    uuid references auth.users (id),
  queued_at       timestamptz not null default now(),
  started_at      timestamptz,
  heartbeat_at    timestamptz,
  finished_at     timestamptz,
  gamma           numeric not null default 0.10,
  tau             numeric not null default 0.50,
  engine_version  text,
  n_matches       int,
  n_players       int,
  components      int,
  steps           int not null default 0,
  optimiser       jsonb,
  error           text,
  published       boolean not null default false
);
-- at most one run executing and one waiting (a change during a run queues the next)
create unique index rating_runs_one_per_state on public.rating_runs (status)
  where status in ('queued', 'running');

-- Resumable job state between Edge Function steps lives in the private
-- Storage bucket `rating-jobs` (see the jobs migration): a binary upload costs
-- almost no CPU, unlike encoding megabytes through a bytea column.

create table public.player_ratings (
  run_id          bigint not null references public.rating_runs (id) on delete cascade,
  player_id       text not null references public.players (id),
  rating          numeric(5, 3) not null,
  sd              numeric(5, 3) not null,
  seedable        boolean not null,
  n_matches       int not null,
  n_partners      int not null,
  entry_category  text not null,
  main_partner    text references public.players (id),
  partner_corr    numeric(5, 3),
  primary key (run_id, player_id)
);
create index player_ratings_player on public.player_ratings (player_id);

create table public.rating_history (
  run_id     bigint not null references public.rating_runs (id) on delete cascade,
  player_id  text not null references public.players (id),
  day        date not null,
  rating     numeric(5, 3) not null,
  primary key (run_id, player_id, day)
);

create table public.sandbag_flags (
  run_id      bigint not null references public.rating_runs (id) on delete cascade,
  player_id   text not null references public.players (id),
  rating      numeric(5, 3) not null,
  entered     text not null,
  belongs_at  text not null,
  excess      numeric(5, 3) not null,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id),
  note        text,
  primary key (run_id, player_id)
);

-- the latest published run
create view public.current_run_id
with (security_invoker = true) as
select max(id) as run_id from public.rating_runs where status = 'done' and published;

create view public.current_ratings
with (security_invoker = true) as
select r.*
from public.player_ratings r
where r.run_id = (select run_id from public.current_run_id);

-- ── levels (derived; recomputed after each run or floor change) ──────────
create table public.player_levels (
  player_id     text not null references public.players (id) on delete cascade,
  division      public.division not null,
  level         public.level,          -- null = unrated with no floor
  rating_level  public.level,          -- what the rating alone says (with hysteresis)
  floor         public.level,
  updated_at    timestamptz not null default now(),
  primary key (player_id, division)
);

create function public.level_rank(l public.level)
returns int language sql immutable as $$
  select case l when 'beginner' then 1 when 'medium' then 2 when 'pro' then 3 else 0 end
$$;

create function public.divisions_for(g public.gender)
returns public.division[] language sql immutable as $$
  select case g when 'M' then array['MD', 'XD']::public.division[]
                else array['WD', 'XD']::public.division[] end
$$;

-- Recompute levels for one player, or everyone when p_player is null.
-- Hysteresis: moving UP happens at the threshold; moving DOWN only once the
-- rating is `hysteresis` below the threshold of the level currently held.
create function public.recompute_levels(p_player text default null)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  n int;
begin
  with targets as (
    select p.id as player_id, d.division
    from public.players p
    cross join lateral unnest(public.divisions_for(p.gender)) as d(division)
    where p.merged_into is null and p.removed_at is null
      and (p_player is null or p.id = p_player)
  ),
  calc as (
    select t.player_id, t.division,
           cr.rating, cfg.pro_min, cfg.medium_min, cfg.hysteresis,
           prev.rating_level as prev_level, f.floor
    from targets t
    join public.rating_config cfg on cfg.division = t.division
    left join public.current_ratings cr on cr.player_id = t.player_id
    left join public.player_levels prev on prev.player_id = t.player_id and prev.division = t.division
    left join public.player_level_floors f on f.player_id = t.player_id and f.division = t.division
  ),
  lv as (
    select player_id, division, floor,
           case
             when rating is null then null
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
$$;
revoke execute on function public.recompute_levels(text) from public, anon, authenticated;

-- Called by the rating job once all rows of a run are written.
create function public.publish_rating_run(p_run bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.rating_runs
     set status = 'done', phase = 'done', published = true, finished_at = now()
   where id = p_run;
  perform public.recompute_levels(null);
end
$$;
revoke execute on function public.publish_rating_run(bigint) from public, anon, authenticated;

-- Level of a player in a division (null = unrated, no floor).
create function public.player_level(p_player text, p_division public.division)
returns public.level
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select l.level from public.player_levels l
      where l.player_id = p_player and l.division = p_division),
    (select f.floor from public.player_level_floors f
      where f.player_id = p_player and f.division = p_division))
$$;

-- Categories a player may enter given their level. The core anti-sandbagging
-- rule: you may always play UP, never DOWN. Unrated with no floor may not
-- enter Beginner (a fresh account is exactly how a pro would sandbag).
create function public.allowed_levels(p_level public.level)
returns public.level[]
language sql immutable as $$
  select case p_level
           when 'pro'      then array['pro']::public.level[]
           when 'medium'   then array['medium', 'pro']::public.level[]
           when 'beginner' then array['beginner', 'medium', 'pro']::public.level[]
           else array['medium', 'pro']::public.level[]
         end
$$;

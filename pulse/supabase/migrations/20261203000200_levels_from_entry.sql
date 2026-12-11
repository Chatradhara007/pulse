-- Levels follow the level a player entered, while levels are rated separately.
--
-- The first published run (Deccan Padel Cup 2.0) rated Beginner, Intermediate and
-- Advanced in separate draws with almost no players crossing between them, so the
-- three groups are not on one scale (Advanced averaged 4.55, Beginner 4.97).
-- player_levels was still derived from rating bands (Intermediate from 4,
-- Advanced from 6), which decide who may enter which category. That blocked
-- most Beginners from Beginner events and pushed some Intermediates to Advanced.
--
-- Until the statistics team sets the gap between levels, a player's level is the
-- category they were rated in (current_ratings.entry_category). Admin floors still
-- apply. When the levels are on one scale, an admin switches back:
--   select public.admin_set_levels_source('rating', 'level gap agreed');

create table public.rating_settings (
  id          boolean primary key default true check (id),
  levels_from text not null default 'entry' check (levels_from in ('entry', 'rating')),
  updated_at  timestamptz not null default now()
);
insert into public.rating_settings default values;
alter table public.rating_settings enable row level security;
create policy "anyone reads rating settings" on public.rating_settings for select to anon, authenticated using (true);

CREATE OR REPLACE FUNCTION public.recompute_levels(p_player text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
           cr.rating, cr.entry_category,
           coalesce((select st.levels_from = 'entry' from public.rating_settings st), true) as per_level,
           cfg.pro_min, cfg.medium_min, cfg.hysteresis,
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
             -- levels were rated in separate draws: take the level they played at
             when per_level then case entry_category when 'Advanced' then 'pro'::public.level
                                                     when 'Intermediate' then 'medium'::public.level
                                                     when 'Beginner' then 'beginner'::public.level end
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

create function public.admin_set_levels_source(p_source text, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_admin_reason(p_reason);
  if p_source not in ('entry', 'rating') then
    raise exception 'Choose entry (the level played) or rating (rating bands).' using errcode = '22023';
  end if;
  update public.rating_settings set levels_from = p_source, updated_at = now();
  perform public.recompute_levels();
  perform public.write_audit('set_levels_source', jsonb_build_object('source', p_source), p_reason);
end
$$;
revoke execute on function public.admin_set_levels_source(text, text) from public, anon;
grant execute on function public.admin_set_levels_source(text, text) to authenticated;

select public.recompute_levels();

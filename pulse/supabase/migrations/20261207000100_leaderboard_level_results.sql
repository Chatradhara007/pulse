-- Win-loss record of a player inside ONE level (Advanced / Intermediate / Beginner).
--
-- The rating board ranks players per level, but the W-L shown next to each rating
-- came from player_results(), which adds up every match a player ever played. A
-- player who entered Advanced and also played another level therefore showed a
-- record that did not match the level they are ranked in (for example an Advanced
-- finalist listed with 10 matches after 5 Advanced matches). This counts only the
-- matches played in categories of the given level, in recognised events, the same
-- matches the rating is built from.

create function public.player_results_by_level(p_level public.level)
returns table (player_id text, full_name text, gender text, played int, won int, lost int, games_for int, games_against int)
language sql stable security definer set search_path = ''
as $$
  with m as (
    select mt.winner,
           (select coalesce(sum((s ->> 0)::int), 0) from jsonb_array_elements(mt.sets) s) as ga,
           (select coalesce(sum((s ->> 1)::int), 0) from jsonb_array_elements(mt.sets) s) as gb,
           mt.a1, mt.a2, mt.b1, mt.b2
      from public.matches mt
      join public.tournaments t on t.id = mt.tournament_id
      join public.tournament_categories c on c.id = mt.category_id
     where mt.status = 'final' and t.sport = 'padel' and not t.is_test and t.recognised
       and c.level = p_level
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
revoke execute on function public.player_results_by_level(public.level) from public;
grant execute on function public.player_results_by_level(public.level) to anon, authenticated;

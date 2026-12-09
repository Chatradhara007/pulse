-- Groups aren't final until play starts: after publishing, the host can still
-- swap two teams (between groups, or within one). Each team takes over the
-- other's place, so every fixture, time and court stays; only the names change.
-- Allowed while neither team has started a match and the knockout hasn't begun.
create function public.swap_published_teams(p_draw uuid, p_entry_1 uuid, p_entry_2 uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.draws;
  g1 text; g2 text;
begin
  select * into d from public.draws where id = p_draw for update;
  if d.id is null then raise exception 'Draw not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(d.tournament_id);
  if d.status = 'draft' then
    perform public.swap_draw_teams(p_draw, p_entry_1, p_entry_2);
    return;
  end if;
  if d.format not in ('groups_knockout', 'round_robin') then
    raise exception 'Only group draws can swap teams after publishing.' using errcode = 'P0001';
  end if;
  if p_entry_1 = p_entry_2 then raise exception 'Pick two different teams.' using errcode = '22023'; end if;
  select group_label into g1 from public.draw_entries where draw_id = p_draw and entry_id = p_entry_1;
  select group_label into g2 from public.draw_entries where draw_id = p_draw and entry_id = p_entry_2;
  if g1 is null or g2 is null then raise exception 'Both teams must be in this draw.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.matches m where m.draw_id = p_draw
              and (m.entry_a in (p_entry_1, p_entry_2) or m.entry_b in (p_entry_1, p_entry_2))
              and (m.status <> 'scheduled' or jsonb_array_length(coalesce(m.sets, '[]'::jsonb)) > 0)) then
    raise exception 'One of these teams has already started a match, so it can''t change places.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.matches m where m.draw_id = p_draw and m.stage = 'knockout') then
    raise exception 'The knockout has started; groups are fixed.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.entry_players ep where ep.entry_id in (p_entry_1, p_entry_2) and ep.active
              group by ep.entry_id having count(*) <> 2)
     or (select count(distinct ep.entry_id) from public.entry_players ep where ep.entry_id in (p_entry_1, p_entry_2) and ep.active) <> 2 then
    raise exception 'A team needs two players. Replace the missing player first.' using errcode = 'P0001';
  end if;

  update public.draw_entries set group_label = case entry_id when p_entry_1 then g2 else g1 end
   where draw_id = p_draw and entry_id in (p_entry_1, p_entry_2);

  with sw as (
    select m.id,
           case m.entry_a when p_entry_1 then p_entry_2 when p_entry_2 then p_entry_1 else m.entry_a end as ea,
           case m.entry_b when p_entry_1 then p_entry_2 when p_entry_2 then p_entry_1 else m.entry_b end as eb
      from public.matches m
     where m.draw_id = p_draw and (m.entry_a in (p_entry_1, p_entry_2) or m.entry_b in (p_entry_1, p_entry_2))
  ), pl as (
    select sw.id, sw.ea, sw.eb,
           (select array_agg(player_id order by player_id) from public.entry_players where entry_id = sw.ea and active) as pa,
           (select array_agg(player_id order by player_id) from public.entry_players where entry_id = sw.eb and active) as pb
      from sw
  )
  update public.matches m
     set entry_a = pl.ea, entry_b = pl.eb, a1 = pl.pa[1], a2 = pl.pa[2], b1 = pl.pb[1], b2 = pl.pb[2],
         a1_side = null, a2_side = null, b1_side = null, b2_side = null
    from pl
   where m.id = pl.id;
  perform public.draw_recompute_health(p_draw);
end
$$;
revoke execute on function public.swap_published_teams(uuid, uuid, uuid) from public, anon;
grant execute on function public.swap_published_teams(uuid, uuid, uuid) to authenticated;

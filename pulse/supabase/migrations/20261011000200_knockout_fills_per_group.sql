-- Knockout fills group by group.
--
-- Before: the quarter-finals filled only when EVERY group match of the
-- category had finished, so one slow group held up the whole knockout.
-- Now: as soon as a group's last match finishes, its qualifiers go into their
-- knockout slots ("Winner Group A" → the team). A knockout match is created
-- (and appears for the scorers) as soon as both of its teams are known.
--
-- Corrections still work: if a finished group result is changed or reopened
-- and that moves who qualified, the affected slot updates, as long as that
-- knockout match hasn't started. If it has started, the change is refused
-- with a clear message (an admin voids the knockout match first).

-- The team in a group place ('A1' = winner of group A), once that group is done.
create or replace function public.group_place(p_draw uuid, p_source text)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select s.entry_id
    from public.group_standings(p_draw) s
   where p_source ~ '^[A-Z][1-9][0-9]?$'
     and s.group_label = left(p_source, 1)
     and s.rank = substr(p_source, 2)::int
     and not exists (select 1 from public.matches m
                      where m.draw_id = p_draw and m.stage = 'group' and m.group_label = left(p_source, 1)
                        and m.status not in ('final', 'voided'))
   limit 1
$$;
revoke execute on function public.group_place(uuid, text) from public, anon, authenticated;

create or replace function public.draw_fill_from_groups(p_draw uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.draws;
  n public.bracket_nodes;
  want_a uuid;
  want_b uuid;
begin
  select * into d from public.draws where id = p_draw;
  if d.id is null or d.format <> 'groups_knockout' then return; end if;
  for n in select * from public.bracket_nodes where draw_id = p_draw and round = 1 order by idx for update loop
    want_a := public.group_place(p_draw, n.source_a);
    want_b := public.group_place(p_draw, n.source_b);
    continue when want_a is not distinct from n.entry_a and want_b is not distinct from n.entry_b;
    if n.match_id is not null and public.ko_match_started(n.match_id) then
      raise exception 'This changes who qualified from the groups, but % has already started. Void that knockout match first (admin), then correct this result.', n.label
        using errcode = 'P0001';
    end if;
    if n.match_id is not null then                       -- not started yet: rebuild it with the right teams
      update public.bracket_nodes set match_id = null where id = n.id;
      delete from public.matches where id = n.match_id;
    end if;
    update public.bracket_nodes set entry_a = want_a, entry_b = want_b, winner_entry = null where id = n.id;
  end loop;
  perform public.bracket_kickoff(p_draw);               -- creates the matches whose two teams are known
end
$$;
revoke execute on function public.draw_fill_from_groups(uuid) from public, anon, authenticated;

-- Reopening a finished group match takes its group's teams back out of
-- knockout slots that haven't started (they come back when it's finished).
create or replace function public.on_match_result()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  win uuid;
begin
  if new.draw_id is null then return null; end if;
  if exists (select 1 from public.tournaments where id = new.tournament_id and status = 'cancelled') then
    return null;
  end if;
  if new.status = 'final' and (old.status is distinct from 'final' or old.winner is distinct from new.winner
                               or old.result is distinct from new.result or old.sets is distinct from new.sets) then
    if new.bracket_node is not null then
      win := case new.winner when 'a' then new.entry_a when 'b' then new.entry_b end;
      if win is not null then perform public.bracket_advance(new.bracket_node, win);
      else perform public.bracket_retract(new.bracket_node); end if;
    elsif new.stage = 'group' then
      perform public.draw_fill_from_groups(new.draw_id);
    end if;
  elsif old.status = 'final' and new.status <> 'final' then
    if new.bracket_node is not null then
      perform public.bracket_retract(new.bracket_node);   -- result taken back: out of the next round
    elsif new.stage = 'group' then
      perform public.draw_fill_from_groups(new.draw_id);
    end if;
  end if;
  return null;
end
$$;
revoke execute on function public.on_match_result() from public, anon, authenticated;

-- Fill now for events already in progress (groups that are already finished).
do $$
declare
  r record;
begin
  for r in select id from public.draws where format = 'groups_knockout' and status = 'published' loop
    begin
      perform public.draw_fill_from_groups(r.id);
    exception when others then
      raise notice 'draw %: %', r.id, sqlerrm;            -- leave that draw as it was
    end;
  end loop;
end
$$;

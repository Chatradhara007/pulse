-- Host edits a match after the draw is published (the schedule isn't final
-- until it's played): court, start time, round name and the two teams.
-- And knockout slots before they're filled: their name ('Quarter-final 1')
-- and who goes there ('A1' = winner of group A, 'C2' = runner-up of C).
--
-- Teams can only change before the match starts. In a group match the new
-- teams must come from that same group (otherwise the group table breaks).

create function public.host_edit_match(
  p_match uuid, p_court text default null, p_scheduled_at timestamptz default null,
  p_round_label text default null, p_entry_a uuid default null, p_entry_b uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m public.matches;
  ea uuid; eb uuid;
  pa text[]; pb text[];
  lbl text := nullif(btrim(p_round_label), '');
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(m.tournament_id);
  if lbl is not null and length(lbl) > 40 then
    raise exception 'Keep the round name under 40 characters.' using errcode = '22023';
  end if;

  ea := coalesce(p_entry_a, m.entry_a);
  eb := coalesce(p_entry_b, m.entry_b);
  if ea is distinct from m.entry_a or eb is distinct from m.entry_b then
    if m.status <> 'scheduled' or jsonb_array_length(coalesce(m.sets, '[]'::jsonb)) > 0 then
      raise exception 'Teams can only be changed before the match starts.' using errcode = 'P0001';
    end if;
    if ea is null or eb is null or ea = eb then
      raise exception 'Pick two different teams.' using errcode = '22023';
    end if;
    if exists (select 1 from public.entries e where e.id in (ea, eb)
               and (e.category_id <> m.category_id or e.status <> 'confirmed'))
       or (select count(*) from public.entries e where e.id in (ea, eb)) <> 2 then
      raise exception 'Both teams must be confirmed teams in this category.' using errcode = 'P0001';
    end if;
    if m.draw_id is not null and m.stage = 'group' and
       (select count(*) from public.draw_entries de
         where de.draw_id = m.draw_id and de.entry_id in (ea, eb) and de.group_label = m.group_label) <> 2 then
      raise exception 'In a group match both teams must be in group %. To move a team to another group, cancel and redo the draw.', m.group_label
        using errcode = 'P0001';
    end if;
    select array_agg(player_id order by player_id) into pa from public.entry_players where entry_id = ea and active;
    select array_agg(player_id order by player_id) into pb from public.entry_players where entry_id = eb and active;
    if coalesce(array_length(pa, 1), 0) <> 2 or coalesce(array_length(pb, 1), 0) <> 2 then
      raise exception 'A team needs two players. Replace the missing player first.' using errcode = 'P0001';
    end if;
    update public.matches
       set entry_a = ea, entry_b = eb, a1 = pa[1], a2 = pa[2], b1 = pb[1], b2 = pb[2],
           a1_side = null, a2_side = null, b1_side = null, b2_side = null
     where id = p_match;
    if m.bracket_node is not null then
      update public.bracket_nodes set entry_a = ea, entry_b = eb where id = m.bracket_node;
    end if;
  end if;

  update public.matches
     set court = coalesce(nullif(btrim(p_court), ''), court),
         scheduled_at = coalesce(p_scheduled_at, scheduled_at),
         round_label = coalesce(lbl, round_label)
   where id = p_match;
  if lbl is not null and m.bracket_node is not null then
    update public.bracket_nodes set label = lbl where id = m.bracket_node;
  end if;
end
$$;

create function public.host_edit_knockout(
  p_node uuid, p_label text default null, p_source_a text default null, p_source_b text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  n public.bracket_nodes;
  d public.draws;
  lbl text := nullif(btrim(p_label), '');
  sa text := upper(nullif(btrim(p_source_a), ''));
  sb text := upper(nullif(btrim(p_source_b), ''));
  s text;
begin
  select * into n from public.bracket_nodes where id = p_node for update;
  if n.id is null then raise exception 'Knockout slot not found.' using errcode = 'P0001'; end if;
  select * into d from public.draws where id = n.draw_id;
  perform public.require_host_of(d.tournament_id);

  if lbl is not null then
    if length(lbl) > 40 then raise exception 'Keep the name under 40 characters.' using errcode = '22023'; end if;
    update public.bracket_nodes set label = lbl where id = p_node;
    if n.match_id is not null then update public.matches set round_label = lbl where id = n.match_id; end if;
  end if;

  if (sa is not null and sa is distinct from n.source_a) or (sb is not null and sb is distinct from n.source_b) then
    if d.format <> 'groups_knockout' or n.round <> 1 then
      raise exception 'Only first-round knockout slots of a groups + knockout draw take group places (A1, C2…).' using errcode = 'P0001';
    end if;
    if n.entry_a is not null or n.entry_b is not null or n.match_id is not null then
      raise exception 'Teams are already in this slot, so who plays here can''t change any more.' using errcode = 'P0001';
    end if;
    foreach s in array array[coalesce(sa, n.source_a), coalesce(sb, n.source_b)] loop
      if s !~ '^[A-Z][1-9][0-9]?$' then
        raise exception '"%" isn''t a group place. Use a group letter and a finishing position, like A1 or C2.', s using errcode = '22023';
      end if;
      if (select count(*) from public.draw_entries de where de.draw_id = d.id and de.group_label = left(s, 1))
         < substr(s, 2)::int then
        raise exception 'Group % doesn''t have a team finishing %.', left(s, 1), substr(s, 2) using errcode = '22023';
      end if;
    end loop;
    -- a place already used elsewhere swaps over: A1 here and C2 there become C2 here and A1 there
    if sa is not null and sa is distinct from n.source_a then
      update public.bracket_nodes set source_a = case when source_a = sa then n.source_a else source_a end,
                                      source_b = case when source_b = sa then n.source_a else source_b end
       where draw_id = d.id and round = 1 and id <> p_node;
      update public.bracket_nodes set source_b = n.source_a where id = p_node and source_b = sa;
      update public.bracket_nodes set source_a = sa where id = p_node;
    end if;
    select * into n from public.bracket_nodes where id = p_node;
    if sb is not null and sb is distinct from n.source_b then
      update public.bracket_nodes set source_a = case when source_a = sb then n.source_b else source_a end,
                                      source_b = case when source_b = sb then n.source_b else source_b end
       where draw_id = d.id and round = 1 and id <> p_node;
      update public.bracket_nodes set source_a = n.source_b where id = p_node and source_a = sb;
      update public.bracket_nodes set source_b = sb where id = p_node;
    end if;
    if exists (select 1 from public.bracket_nodes x
                where x.draw_id = d.id and x.round = 1 and (x.entry_a is not null or x.entry_b is not null)
                  and x.id <> p_node and (x.source_a in (sa, sb) or x.source_b in (sa, sb))) then
      raise exception 'The slot that place would swap with already has its teams.' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.bracket_nodes x, unnest(array[x.source_a, x.source_b]) src
                where x.draw_id = d.id and x.round = 1 group by src having count(*) > 1) then
      raise exception 'Each group place can only be used once.' using errcode = 'P0001';
    end if;
  end if;
end
$$;

revoke execute on function public.host_edit_match(uuid, text, timestamptz, text, uuid, uuid) from public, anon;
grant execute on function public.host_edit_match(uuid, text, timestamptz, text, uuid, uuid) to authenticated;
revoke execute on function public.host_edit_knockout(uuid, text, text, text) from public, anon;
grant execute on function public.host_edit_knockout(uuid, text, text, text) to authenticated;

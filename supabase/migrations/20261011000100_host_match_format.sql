-- Host changes a category's match format mid-tournament (Settings button).
--
-- Rules change on the day ("Beginners semis are now first to 6"). The host can
-- set all three stages of a category at once: group stage, knockout rounds and
-- the final. The change applies to every match that hasn't started; matches
-- already live or finished keep the rules they were played under, so their
-- scores stay valid and the group tables don't change.
--
--   p_group     group-stage rules (preset key or JSON rules)
--   p_knockout  knockout-round rules; '' or null = same as the group stage
--   p_final     final rules;          '' or null = same as the knockout rounds
create function public.host_set_match_format(
  p_category uuid, p_group text, p_knockout text default null, p_final text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  t public.tournaments;
  ko text := nullif(btrim(coalesce(p_knockout, '')), '');
  fi text := nullif(btrim(coalesce(p_final, '')), '');
  gr text := nullif(btrim(coalesce(p_group, '')), '');
  kept int; changed int;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null then raise exception 'Category not found.' using errcode = 'P0001'; end if;
  select * into t from public.tournaments where id = c.tournament_id;
  perform public.require_host_of(c.tournament_id);
  if t.status in ('submitted', 'cancelled') then
    raise exception 'This event is closed, so its rules can''t change.' using errcode = 'P0001';
  end if;
  if gr is null then raise exception 'Choose the group-stage rules.' using errcode = '22023'; end if;

  -- group matches follow the category's rules (scoring is null). Before the
  -- rules change, pin the old rules on group matches already live or played.
  if public.scoring_rules(gr) is distinct from public.scoring_rules(c.scoring) then
    update public.matches m set scoring = c.scoring
     where m.category_id = p_category and m.stage = 'group' and m.scoring is null
       and (m.status <> 'scheduled' or jsonb_array_length(m.sets) > 0);
  end if;
  update public.tournament_categories
     set scoring = gr, knockout_scoring = ko, final_scoring = fi
   where id = p_category;                       -- the guards validate and tidy all three
  select * into c from public.tournament_categories where id = p_category;

  -- matches that haven't started take the new rules
  update public.matches m set scoring = null
   where m.category_id = p_category and m.stage = 'group'
     and m.status = 'scheduled' and jsonb_array_length(m.sets) = 0 and m.scoring is not null;
  update public.matches m
     set scoring = case when n.round = (select max(x.round) from public.bracket_nodes x where x.draw_id = n.draw_id)
                        then coalesce(c.final_scoring, c.knockout_scoring) else c.knockout_scoring end
    from public.bracket_nodes n
   where n.match_id = m.id and m.category_id = p_category and m.stage = 'knockout'
     and m.status = 'scheduled' and jsonb_array_length(m.sets) = 0;

  select count(*) filter (where status = 'scheduled' and jsonb_array_length(sets) = 0),
         count(*) filter (where not (status = 'scheduled' and jsonb_array_length(sets) = 0) and status <> 'voided')
    into changed, kept
    from public.matches where category_id = p_category;

  insert into public.audit_log (actor, action, detail, reason)
  values (auth.uid(), 'host_set_match_format',
          jsonb_build_object('category', p_category, 'group', c.scoring, 'knockout', c.knockout_scoring, 'final', c.final_scoring),
          'Match format changed by the host');

  return jsonb_build_object('upcoming', changed, 'kept', kept);
end
$$;
revoke execute on function public.host_set_match_format(uuid, text, text, text) from public, anon;
grant execute on function public.host_set_match_format(uuid, text, text, text) to authenticated;

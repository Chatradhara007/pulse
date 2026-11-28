-- Semi-finals can have their own rules.
--
-- Stages a category can set now:  groups · knockout (quarter-finals and
-- earlier) · semi-finals · final.  semi_scoring null = same as knockout;
-- final_scoring null = same as knockout (unchanged).
alter table public.tournament_categories add column semi_scoring text;

create function public.semi_scoring_guard()
returns trigger language plpgsql as $$
declare why text;
begin
  if new.semi_scoring is not null then
    if new.semi_scoring like '{%' then
      why := public.scoring_rules_problem(public.scoring_rules(new.semi_scoring));
      if why is not null then raise exception 'Semi-final rules: %', why using errcode = '22023'; end if;
      new.semi_scoring := public.scoring_rules(new.semi_scoring)::text;
    elsif new.semi_scoring not in ('bo3', 'bo3_stb', 'one_set', 'pro_set', 'timed') then
      raise exception 'Unknown semi-final scoring format.' using errcode = '22023';
    end if;
  end if;
  return new;
end
$$;
revoke execute on function public.semi_scoring_guard() from public, anon, authenticated;
create trigger categories_semi_scoring_guard before insert or update of semi_scoring
  on public.tournament_categories for each row execute function public.semi_scoring_guard();

-- The rules for a knockout slot: final round → final, the round before → semi.
create function public.knockout_rules_for(p_node uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select case
           when n.round = mx.r then coalesce(c.final_scoring, c.knockout_scoring)
           when n.round = mx.r - 1 then coalesce(c.semi_scoring, c.knockout_scoring)
           else c.knockout_scoring end
    from public.bracket_nodes n
    join public.draws d on d.id = n.draw_id
    join public.tournament_categories c on c.id = d.category_id
    cross join lateral (select max(x.round) r from public.bracket_nodes x where x.draw_id = n.draw_id) mx
   where n.id = p_node
$$;
revoke execute on function public.knockout_rules_for(uuid) from public, anon, authenticated;

-- Knockout matches get their round's rules when they're created.
create function public.knockout_match_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.stage = 'knockout' and new.bracket_node is not null then
    new.scoring := public.knockout_rules_for(new.bracket_node);
  end if;
  return new;
end
$$;
revoke execute on function public.knockout_match_rules() from public, anon, authenticated;
create trigger matches_knockout_rules before insert on public.matches
  for each row execute function public.knockout_match_rules();

-- Host settings: now with semi-finals.
drop function if exists public.host_set_match_format(uuid, text, text, text);
create function public.host_set_match_format(
  p_category uuid, p_group text, p_knockout text default null, p_final text default null, p_semi text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  t public.tournaments;
  ko text := nullif(btrim(coalesce(p_knockout, '')), '');
  sf text := nullif(btrim(coalesce(p_semi, '')), '');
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

  if public.scoring_rules(gr) is distinct from public.scoring_rules(c.scoring) then
    update public.matches m set scoring = c.scoring
     where m.category_id = p_category and m.stage = 'group' and m.scoring is null
       and (m.status <> 'scheduled' or jsonb_array_length(m.sets) > 0);
  end if;
  update public.tournament_categories
     set scoring = gr, knockout_scoring = ko, semi_scoring = sf, final_scoring = fi
   where id = p_category;

  update public.matches m set scoring = null
   where m.category_id = p_category and m.stage = 'group'
     and m.status = 'scheduled' and jsonb_array_length(m.sets) = 0 and m.scoring is not null;
  update public.matches m set scoring = public.knockout_rules_for(m.bracket_node)
   where m.category_id = p_category and m.stage = 'knockout' and m.bracket_node is not null
     and m.status = 'scheduled' and jsonb_array_length(m.sets) = 0;

  select count(*) filter (where status = 'scheduled' and jsonb_array_length(sets) = 0),
         count(*) filter (where not (status = 'scheduled' and jsonb_array_length(sets) = 0) and status <> 'voided')
    into changed, kept
    from public.matches where category_id = p_category;
  select * into c from public.tournament_categories where id = p_category;
  insert into public.audit_log (actor, action, detail, reason)
  values (auth.uid(), 'host_set_match_format',
          jsonb_build_object('category', p_category, 'group', c.scoring, 'knockout', c.knockout_scoring,
                             'semi', c.semi_scoring, 'final', c.final_scoring),
          'Match format changed by the host');
  return jsonb_build_object('upcoming', changed, 'kept', kept);
end
$$;
revoke execute on function public.host_set_match_format(uuid, text, text, text, text) from public, anon;
grant execute on function public.host_set_match_format(uuid, text, text, text, text) to authenticated;

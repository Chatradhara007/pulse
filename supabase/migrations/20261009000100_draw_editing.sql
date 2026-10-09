-- Draw editing: random / custom draws, free placement, discarding a draft,
-- and host player entry limited to the tournament's own registrants.
--
--   generate_draw     p_seeding also takes 'random' (shuffled) and 'custom'
--                     (registration order, for the host to arrange).
--   place_draw_team   move a team to any first-round knockout slot (byes too)
--                     or to another group. Draft only.
--   discard_draw      throw a draft away.
--   host_search_players  only players registered in this tournament.
--   host_create_player   phone is optional: a host can enter a name alone.

alter table public.draws drop constraint draws_seeding_check;
alter table public.draws add constraint draws_seeding_check
  check (seeding in ('snake', 'banded', 'random', 'custom'));

-- ── generate (draft) ─────────────────────────────────────────────────────
create or replace function public.generate_draw(
  p_category uuid, p_format text default 'groups_knockout', p_group_size int default 4,
  p_qualifiers int default 2, p_seeding text default 'snake')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  t public.tournaments;
  d_id uuid;
  n int;
  n_groups int;
  k int;
  size int;
  rounds int;
  ord int[];
  src text[] := '{}';
  sd text := coalesce(p_seeding, 'snake');
begin
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null then raise exception 'Category not found.' using errcode = 'P0001'; end if;
  t := public.require_host_of(c.tournament_id);
  if t.status in ('draft', 'cancelled') then
    raise exception 'Open the tournament before making a draw.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.draws where category_id = p_category and status = 'published') then
    raise exception 'This draw is already published. Unpublish it first (only possible before any match starts).'
      using errcode = 'P0001';
  end if;
  if p_format not in ('groups_knockout', 'knockout', 'round_robin') then
    raise exception 'Unknown draw format.' using errcode = '22023';
  end if;
  if sd not in ('snake', 'banded', 'random', 'custom') then
    raise exception 'Unknown draw type.' using errcode = '22023';
  end if;

  select count(*) into n from public.entries where category_id = p_category and status = 'confirmed';
  if n < 2 then raise exception 'At least 2 confirmed teams are needed.' using errcode = 'P0001'; end if;
  if p_format = 'groups_knockout' and n < 4 then
    raise exception 'Groups + knockout needs at least 4 teams. Use round robin or knockout.' using errcode = 'P0001';
  end if;

  delete from public.draws where category_id = p_category;     -- regenerate replaces the draft
  insert into public.draws (tournament_id, category_id, format, group_size, qualifiers, seeding, created_by)
  values (c.tournament_id, p_category, p_format, coalesce(p_group_size, 4), coalesce(p_qualifiers, 2), sd, auth.uid())
  returning id into d_id;

  -- seeds: strongest pair first; random shuffles; custom keeps registration order
  insert into public.draw_entries (draw_id, entry_id, seed, pair_rating, provisional)
  select d_id, s.id,
         row_number() over (order by case when sd = 'random' then random() else 0 end,
                                     case when sd = 'custom' then 0 else -s.pr end,
                                     s.created_at),
         s.pr, s.prov
  from (select e.id, e.created_at, es.pair_rating as pr, es.provisional as prov
        from public.entries e cross join lateral public.entry_strength(e.id) es
        where e.category_id = p_category and e.status = 'confirmed') s;

  if p_format = 'round_robin' then
    update public.draw_entries set group_label = 'A' where draw_id = d_id;
  elsif p_format = 'groups_knockout' then
    n_groups := greatest(1, ceil(n::numeric / greatest(coalesce(p_group_size, 4), 3)))::int;
    if n_groups = 1 then n_groups := 2; end if;           -- a knockout needs at least two groups feeding it
    if sd <> 'banded' then
      -- 1→A, 2→B, …, then back: every group gets one strong pair
      update public.draw_entries de set group_label = chr(65 + (case when ((de.seed - 1) / n_groups) % 2 = 0
                                                                      then (de.seed - 1) % n_groups
                                                                      else n_groups - 1 - (de.seed - 1) % n_groups end))
       where de.draw_id = d_id;
    else
      -- banded: similar strength together (closer matches, needs a plate)
      update public.draw_entries de set group_label = chr(65 + least(n_groups - 1, ((de.seed - 1) * n_groups) / n))
       where de.draw_id = d_id;
    end if;

    -- knockout fed by group places: winners first, then runners-up, …
    k := least(coalesce(p_qualifiers, 2), (n / n_groups));
    for r in 1 .. k loop
      for g in 0 .. n_groups - 1 loop
        src := src || (chr(65 + g) || r);
      end loop;
    end loop;
  else
    select array_agg('seed ' || seed order by seed) into src from public.draw_entries where draw_id = d_id;
  end if;

  -- bracket skeleton
  if p_format <> 'round_robin' then
    size := 2;
    while size < array_length(src, 1) loop size := size * 2; end loop;
    rounds := (ln(size) / ln(2))::int;
    ord := public.bracket_order(size);
    for r in 1 .. rounds loop
      for i in 0 .. (size / power(2, r))::int - 1 loop
        insert into public.bracket_nodes (draw_id, round, idx, label, source_a, source_b)
        values (d_id, r, i, public.round_label(r, rounds, i),
                case when r = 1 then coalesce(src[ord[2 * i + 1]], 'BYE') end,
                case when r = 1 then coalesce(src[ord[2 * i + 2]], 'BYE') end);
      end loop;
    end loop;
    if p_format = 'knockout' then
      update public.bracket_nodes n
         set entry_a = (select entry_id from public.draw_entries where draw_id = d_id and 'seed ' || seed = n.source_a),
             entry_b = (select entry_id from public.draw_entries where draw_id = d_id and 'seed ' || seed = n.source_b)
       where n.draw_id = d_id and n.round = 1;
    end if;
  end if;

  perform public.draw_recompute_health(d_id);
  return d_id;
end
$$;

-- ── place a team anywhere (draft) ────────────────────────────────────────
-- Knockout: p_node + p_side ('a'/'b') of a first-round match. The team swaps
-- places with whoever is there, or takes the bye (its old slot becomes the bye).
-- Groups + knockout: p_group moves the team into that group.
create function public.place_draw_team(
  p_draw uuid, p_entry uuid, p_group text default null, p_node uuid default null, p_side text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.draws;
  src public.bracket_nodes;
  tgt public.bracket_nodes;
  src_side text;
  t_entry uuid;
  t_source text;
  s_source text;
  g_from text;
  need int;
begin
  select * into d from public.draws where id = p_draw for update;
  if d.id is null then raise exception 'Draw not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(d.tournament_id);
  if d.status <> 'draft' then
    raise exception 'The draw is published. Withdraw it to move teams.' using errcode = 'P0001';
  end if;
  select group_label into g_from from public.draw_entries where draw_id = p_draw and entry_id = p_entry;
  if not found then raise exception 'That team isn''t in this draw.' using errcode = 'P0001'; end if;

  if p_node is not null then
    if d.format <> 'knockout' then
      raise exception 'Only a knockout draw has fixed bracket places. Move teams between groups instead.' using errcode = 'P0001';
    end if;
    if p_side not in ('a', 'b') then raise exception 'Pick a side of the match.' using errcode = '22023'; end if;
    select * into tgt from public.bracket_nodes where id = p_node and draw_id = p_draw and round = 1 for update;
    if tgt.id is null then raise exception 'That place isn''t in the first round of this draw.' using errcode = 'P0001'; end if;
    select * into src from public.bracket_nodes
     where draw_id = p_draw and round = 1 and (entry_a = p_entry or entry_b = p_entry) for update;
    src_side := case when src.entry_a = p_entry then 'a' else 'b' end;
    if src.id = tgt.id and src_side = p_side then return; end if;

    t_entry  := case p_side when 'a' then tgt.entry_a else tgt.entry_b end;
    t_source := case p_side when 'a' then tgt.source_a else tgt.source_b end;
    s_source := case src_side when 'a' then src.source_a else src.source_b end;
    update public.bracket_nodes
       set entry_a  = case when id = src.id and src_side = 'a' then t_entry  when id = tgt.id and p_side = 'a' then p_entry  else entry_a end,
           entry_b  = case when id = src.id and src_side = 'b' then t_entry  when id = tgt.id and p_side = 'b' then p_entry  else entry_b end,
           source_a = case when id = src.id and src_side = 'a' then t_source when id = tgt.id and p_side = 'a' then s_source else source_a end,
           source_b = case when id = src.id and src_side = 'b' then t_source when id = tgt.id and p_side = 'b' then s_source else source_b end
     where id in (src.id, tgt.id);
    if exists (select 1 from public.bracket_nodes
               where draw_id = p_draw and round = 1 and entry_a is null and entry_b is null) then
      raise exception 'That would leave a match with two byes. Swap with a team instead.' using errcode = 'P0001';
    end if;

  elsif p_group is not null then
    if d.format <> 'groups_knockout' then
      raise exception 'This draw has no groups to move between.' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.draw_entries where draw_id = p_draw and group_label = p_group) then
      raise exception 'Group % doesn''t exist in this draw.', p_group using errcode = 'P0001';
    end if;
    if g_from = p_group then return; end if;
    -- the group left behind must still fill every knockout place it feeds
    select greatest(2, coalesce(max(substr(s, 2)::int), 0)) into need
      from public.bracket_nodes n, unnest(array[n.source_a, n.source_b]) s
     where n.draw_id = p_draw and n.round = 1 and s ~ ('^' || g_from || '[0-9]$');
    if (select count(*) from public.draw_entries where draw_id = p_draw and group_label = g_from) - 1 < need then
      raise exception 'Group % needs at least % teams. Swap teams instead.', g_from, need using errcode = 'P0001';
    end if;
    update public.draw_entries set group_label = p_group where draw_id = p_draw and entry_id = p_entry;
  else
    raise exception 'Choose where the team goes.' using errcode = '22023';
  end if;

  perform public.draw_recompute_health(p_draw);
end
$$;

-- ── discard a draft ──────────────────────────────────────────────────────
create function public.discard_draw(p_draw uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.draws;
begin
  select * into d from public.draws where id = p_draw for update;
  if d.id is null then raise exception 'Draw not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(d.tournament_id);
  if d.status <> 'draft' then
    raise exception 'The draw is published. Withdraw it first.' using errcode = 'P0001';
  end if;
  delete from public.draws where id = p_draw;
  perform public.write_audit('discard_draw', jsonb_build_object('draw', p_draw, 'tournament', d.tournament_id), '');
end
$$;

-- ── host player entry ────────────────────────────────────────────────────
-- Search only the people registered in this tournament (any category, any
-- live entry). Anyone else is entered by name with host_create_player.
create or replace function public.host_search_players(p_tournament uuid, p_query text)
returns table (player_id text, full_name text, gender public.gender, city text, rating numeric,
               levels jsonb, has_account boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  q text := btrim(coalesce(p_query, ''));
begin
  perform public.require_host_of(p_tournament, true);
  if char_length(q) < 1 then return; end if;
  return query
  select p.id, p.full_name, p.gender, p.city, cr.rating,
         (select jsonb_object_agg(l.division, l.level) from public.player_levels l where l.player_id = p.id),
         p.user_id is not null
  from public.players p
  left join public.current_ratings cr on cr.player_id = p.id
  where p.merged_into is null and p.removed_at is null
    and exists (select 1 from public.entry_players ep join public.entries e on e.id = ep.entry_id
                where ep.player_id = p.id and ep.active and e.tournament_id = p_tournament
                  and e.status in ('confirmed', 'waitlisted', 'solo_pool', 'pending_partner'))
    and (p.full_name ilike '%' || q || '%' or p.id ilike q || '%')
  order by extensions.similarity(p.full_name, q) desc, p.full_name
  limit 20;
end
$$;

-- A walk-in with no account. The phone is optional; when given it still
-- stops duplicates. If they sign up later, the admin merges the two.
create or replace function public.host_create_player(p_full_name text, p_gender public.gender, p_phone text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  phone_clean text := regexp_replace(coalesce(p_phone, ''), '[\s\-()]', '', 'g');
  dup record;
  pid text;
begin
  if not public.is_host() then raise exception 'Hosts only.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_full_name, ''))) < 2 then
    raise exception 'Enter the player''s full name.' using errcode = '22023';
  end if;
  if phone_clean <> '' then
    if phone_clean !~ '^\+?[0-9]{10,13}$' then
      raise exception 'Enter a valid phone number, or leave it empty.' using errcode = '22023';
    end if;
    select p.id, p.full_name into dup from public.player_contacts c join public.players p on p.id = c.player_id
     where right(c.phone, 10) = right(phone_clean, 10) and p.merged_into is null limit 1;
    if dup.id is not null then
      raise exception '% (%) already has this phone number. Use that player.', dup.full_name, dup.id using errcode = 'P0001';
    end if;
  end if;
  insert into public.players (full_name, gender) values (btrim(p_full_name), p_gender) returning id into pid;
  insert into public.player_contacts (player_id, phone) values (pid, nullif(phone_clean, ''));
  perform public.recompute_levels(pid);
  perform public.write_audit('host_create_player', jsonb_build_object('player', pid, 'name', btrim(p_full_name)), '');
  return pid;
end
$$;

revoke execute on function public.place_draw_team(uuid, uuid, text, uuid, text) from public, anon;
revoke execute on function public.discard_draw(uuid) from public, anon;

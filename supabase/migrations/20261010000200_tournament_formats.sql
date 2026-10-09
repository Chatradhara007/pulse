-- Tournament formats like Deccan Padel Cup 2.0 (10 Oct 2026).
--
--   1. Open categories (division 'OD'): any gender combination.
--   2. A player may enter several categories of one event (e.g. Advanced AND
--      Intermediate), never the same category twice.
--   3. Unrated players may enter any level, Beginner included (a first event
--      has nobody rated yet). Rated players still can't play below their level.
--   4. Scoring per stage: a category can give its knockout rounds and its final
--      their own rules (group: 1 set to 6, tie-break at 5-5; QF/SF: 1 set to 7;
--      final: 1 set to 8). Each match keeps the rules it was created with.
--   5. Group ranking: wins, then head-to-head between the tied teams, then set
--      and game difference.
--   6. Four groups → quarter-finals A1×C2, A2×C1, B1×D2, B2×D1; semi-finals
--      W(QF1)×W(QF3), W(QF2)×W(QF4) (the usual cross-group draw).

-- ── 1. open division ────────────────────────────────────────────────────
insert into public.rating_config (division, pro_min, medium_min, hysteresis)
values ('OD', 6.00, 4.00, 0.25) on conflict (division) do nothing;

create or replace function public.divisions_for(g public.gender)
returns public.division[] language sql immutable as $$
  select case g when 'M' then array['MD', 'XD', 'OD']::public.division[]
                else array['WD', 'XD', 'OD']::public.division[] end
$$;

create or replace function public.division_label(d public.division)
returns text language sql immutable as $$
  select case d when 'MD' then 'Men''s' when 'WD' then 'Women''s' when 'OD' then 'Open' else 'Mixed' end
$$;

create or replace function public.level_label(l public.level)
returns text language sql immutable as $$
  select case l when 'beginner' then 'Beginner' when 'medium' then 'Intermediate' when 'pro' then 'Advanced' else 'Unrated' end
$$;

select public.recompute_levels(null);   -- every player gets an Open level row

-- ── 2. one entry per CATEGORY, not per division ─────────────────────────
alter table public.entry_players add column category_id uuid references public.tournament_categories (id) on delete cascade;
update public.entry_players ep set category_id = e.category_id from public.entries e where e.id = ep.entry_id;
create function public.entry_players_fill_category()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select category_id into new.category_id from public.entries where id = new.entry_id;
  return new;
end
$$;
revoke execute on function public.entry_players_fill_category() from public, anon, authenticated;
create trigger entry_players_category before insert or update of entry_id on public.entry_players
  for each row execute function public.entry_players_fill_category();
alter table public.entry_players alter column category_id set not null;
drop index public.entry_players_one_active;
create unique index entry_players_one_active on public.entry_players (category_id, player_id) where active;

-- ── 3. unrated players may enter any level ──────────────────────────────
create or replace function public.allowed_levels(p_level public.level)
returns public.level[] language sql immutable as $$
  select case p_level
           when 'pro'    then array['pro']::public.level[]
           when 'medium' then array['medium', 'pro']::public.level[]
           else array['beginner', 'medium', 'pro']::public.level[]      -- beginner, or unrated
         end
$$;

create or replace function public.player_block_reason(p_category uuid, p_player text, p_as_partner boolean default false)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
  pl public.players;
  lv public.level;
  who text;
begin
  select * into c from public.tournament_categories where id = p_category;
  select * into pl from public.players where id = p_player;
  if pl.id is null or pl.removed_at is not null or pl.merged_into is not null then
    return 'That player can''t be selected.';
  end if;
  who := case when p_as_partner then pl.full_name || ' is' else 'You''re' end;

  if c.division = 'MD' and pl.gender <> 'M' then
    return case when p_as_partner then pl.full_name || ' can''t play Men''s.' else 'Men''s categories are for men.' end;
  elsif c.division = 'WD' and pl.gender <> 'F' then
    return case when p_as_partner then pl.full_name || ' can''t play Women''s.' else 'Women''s categories are for women.' end;
  end if;

  if exists (select 1 from public.entry_players ep
             where ep.category_id = p_category and ep.player_id = p_player and ep.active) then
    return case when p_as_partner
                then pl.full_name || ' is already registered in this category.'
                else 'You''re already registered in this category.' end;
  end if;

  lv := public.player_level(p_player, c.division);
  if not (c.level = any (public.allowed_levels(lv))) then
    return who || ' rated ' || public.level_label(lv) || ', so '
           || public.level_label(c.level) || ' isn''t available.';
  end if;
  return null;
end
$$;

-- level names changed (Intermediate / Advanced): fix the article
CREATE OR REPLACE FUNCTION public.team_rules_problem(p_category uuid, p_me text, p_partner text, p_third_person boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c public.tournament_categories;
  r text;
  g1 public.gender;
  g2 public.gender;
  plv public.level;
begin
  select * into c from public.tournament_categories where id = p_category;
  if c.id is null then return 'That category doesn''t exist.'; end if;
  if p_partner = p_me then return 'Pick two different players.'; end if;

  r := public.player_block_reason(p_category, p_me, p_third_person);
  if r is not null then return r; end if;

  if p_partner is not null then
    select gender into g1 from public.players where id = p_me;
    select gender into g2 from public.players where id = p_partner;
    if c.division = 'XD' and g1 = g2 then
      return 'Mixed needs one man and one woman.';
    end if;
    r := public.player_block_reason(p_category, p_partner, true);
    if r is not null then
      plv := public.player_level(p_partner, c.division);
      -- the case the whole product exists for: a stronger partner drags the team up
      if plv is not null and public.level_rank(plv) > public.level_rank(c.level)
         and r not like '%registered%' and r not like '%can''t play%' then
        return case when p_third_person
                 then (select full_name from public.players where id = p_partner) || ' is rated '
                      || public.level_label(plv) || ', so this team can''t play ' || public.level_label(c.level) || '.'
                 else 'You can''t play ' || public.level_label(c.level)
                      || case when public.level_label(plv) ~ '^[AEIOU]' then ' with an ' else ' with a ' end
                      || public.level_label(plv) || ' partner. Change category or partner.' end;
      end if;
      return r;
    end if;
  end if;
  return null;
end
$function$;

-- partner search: Open categories take anyone
create or replace function public.search_partners(p_category uuid, p_query text)
returns table (player_id text, full_name text, city text, level public.level, rating numeric, status text, reason text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  me text := public.require_player();
  c public.tournament_categories;
  my_gender public.gender;
  want public.gender;
  q text := btrim(coalesce(p_query, ''));
begin
  select * into c from public.tournament_categories where id = p_category;
  select gender into my_gender from public.players where id = me;
  want := case c.division when 'MD' then 'M' when 'WD' then 'F'
                          when 'XD' then (case my_gender when 'M' then 'F' else 'M' end) end::public.gender;
  if char_length(q) < 1 then return; end if;

  return query
  select p.id, p.full_name, p.city, public.player_level(p.id, c.division),
         cr.rating, s.status, s.reason
  from public.players p
  left join public.current_ratings cr on cr.player_id = p.id
  cross join lateral (select public.team_block_reason(p_category, me, p.id) as r) b
  cross join lateral (select
      case when b.r is null then 'available'
           when b.r like '%already registered%' then 'registered'
           else 'ineligible' end as status,
      b.r as reason) s
  where (want is null or p.gender = want) and p.id <> me
    and p.merged_into is null and p.removed_at is null
    and (p.full_name ilike '%' || q || '%' or p.id ilike q || '%')
  order by (s.status = 'available') desc,
           extensions.similarity(p.full_name, q) desc, p.full_name
  limit 20;
end
$$;

-- ── 4. scoring per stage ─────────────────────────────────────────────────
alter table public.tournament_categories
  add column knockout_scoring text,      -- null = same as the group stage
  add column final_scoring text;         -- null = same as the knockout rounds
alter table public.matches add column scoring text;   -- null = the category's group rules

-- the same validation the main scoring column gets
create function public.stage_scoring_guard()
returns trigger language plpgsql as $$
declare why text;
begin
  if new.knockout_scoring is not null then
    if new.knockout_scoring like '{%' then
      why := public.scoring_rules_problem(public.scoring_rules(new.knockout_scoring));
      if why is not null then raise exception 'Knockout rules: %', why using errcode = '22023'; end if;
      new.knockout_scoring := public.scoring_rules(new.knockout_scoring)::text;
    elsif new.knockout_scoring not in ('bo3', 'bo3_stb', 'one_set', 'pro_set', 'timed') then
      raise exception 'Unknown knockout scoring format.' using errcode = '22023';
    end if;
  end if;
  if new.final_scoring is not null then
    if new.final_scoring like '{%' then
      why := public.scoring_rules_problem(public.scoring_rules(new.final_scoring));
      if why is not null then raise exception 'Final rules: %', why using errcode = '22023'; end if;
      new.final_scoring := public.scoring_rules(new.final_scoring)::text;
    elsif new.final_scoring not in ('bo3', 'bo3_stb', 'one_set', 'pro_set', 'timed') then
      raise exception 'Unknown final scoring format.' using errcode = '22023';
    end if;
  end if;
  return new;
end
$$;
revoke execute on function public.stage_scoring_guard() from public, anon, authenticated;
create trigger categories_stage_scoring_guard before insert or update of knockout_scoring, final_scoring
  on public.tournament_categories for each row execute function public.stage_scoring_guard();

-- The rules a match is played under.
create function public.match_scoring(p_match uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(m.scoring, c.scoring)
  from public.matches m join public.tournament_categories c on c.id = m.category_id
  where m.id = p_match
$$;

-- Host (own event, before play) or admin sets the knockout / final rules.
create function public.set_stage_scoring(p_category uuid, p_knockout text, p_final text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null then raise exception 'Category not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(c.tournament_id);
  update public.tournament_categories
     set knockout_scoring = nullif(btrim(p_knockout), ''), final_scoring = nullif(btrim(p_final), '')
   where id = p_category;
  -- knockout matches not started yet follow the new rules
  update public.matches m
     set scoring = case when n.round = (select max(round) from public.bracket_nodes x where x.draw_id = n.draw_id)
                        then coalesce(nullif(btrim(p_final), ''), nullif(btrim(p_knockout), ''))
                        else nullif(btrim(p_knockout), '') end
    from public.bracket_nodes n
   where n.match_id = m.id and m.category_id = p_category and m.stage = 'knockout'
     and m.status = 'scheduled' and jsonb_array_length(m.sets) = 0;
end
$$;
revoke execute on function public.set_stage_scoring(uuid, text, text) from public, anon;

-- Knockout matches get their stage's rules when the draw creates them.
create or replace function public.create_entry_match(
  p_draw uuid, p_entry_a uuid, p_entry_b uuid, p_stage public.match_stage, p_round_label text,
  p_group text, p_draw_round int, p_node uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  d public.draws;
  t public.tournaments;
  c public.tournament_categories;
  pa text[]; pb text[];
  m_id uuid;
  ct text;
  sc text;
  is_final boolean;
begin
  select * into d from public.draws where id = p_draw;
  select * into t from public.tournaments where id = d.tournament_id;
  select * into c from public.tournament_categories where id = d.category_id;
  select array_agg(player_id order by player_id) into pa from public.entry_players where entry_id = p_entry_a and active;
  select array_agg(player_id order by player_id) into pb from public.entry_players where entry_id = p_entry_b and active;
  if coalesce(array_length(pa, 1), 0) <> 2 or coalesce(array_length(pb, 1), 0) <> 2 then
    raise exception 'A team in this match no longer has two players. Replace the player first.' using errcode = 'P0001';
  end if;
  select cn.name into ct
    from public.tournament_courts cn
   where cn.tournament_id = d.tournament_id
   order by (select count(*) from public.matches m
              where m.tournament_id = d.tournament_id and m.court = cn.name and m.status in ('scheduled', 'live')),
            cn.sort, cn.name
   limit 1;
  if p_stage = 'knockout' then
    is_final := p_node is not null and (select n.round from public.bracket_nodes n where n.id = p_node)
                = (select max(x.round) from public.bracket_nodes x where x.draw_id = p_draw);
    sc := case when is_final then coalesce(c.final_scoring, c.knockout_scoring) else c.knockout_scoring end;
  end if;
  insert into public.matches (tournament_id, category_id, stage, round_label, played_on, entry_a, entry_b,
                              a1, a2, b1, b2, draw_id, group_label, draw_round, bracket_node, court, scoring)
  values (d.tournament_id, d.category_id, p_stage, p_round_label, t.starts_on, p_entry_a, p_entry_b,
          pa[1], pa[2], pb[1], pb[2], p_draw, p_group, p_draw_round, p_node, coalesce(ct, ''), sc)
  returning id into m_id;
  if p_node is not null then update public.bracket_nodes set match_id = m_id where id = p_node; end if;
  return m_id;
end
$$;
revoke execute on function public.create_entry_match(uuid, uuid, uuid, public.match_stage, text, text, int, uuid)
  from public, anon, authenticated;

-- ── 5. group ranking: wins, head-to-head, then differences ──────────────
create or replace function public.group_standings(p_draw uuid)
returns table (group_label text, entry_id uuid, seed int, played int, won int, lost int,
               sets_for int, sets_against int, games_for int, games_against int, rank int)
language sql stable security definer set search_path = ''
as $$
  with sc as (
    select c.scoring from public.draws d join public.tournament_categories c on c.id = d.category_id where d.id = p_draw
  ),
  ms as (
    select m.*, coalesce(m.scoring, (select scoring from sc)) as rules from public.matches m
    where m.draw_id = p_draw and m.stage = 'group' and m.status = 'final' and m.result <> 'cancelled'
  ),
  per as (
    select ms.id, ms.entry_a, ms.entry_b, ms.winner, ms.result,
           case when ms.result = 'walkover' then case ms.winner when 'a' then public.sets_to_win(ms.rules) else 0 end
                else (select count(*) from jsonb_array_elements(ms.sets) with ordinality x(s, i)
                      where public.set_complete(ms.rules, (i - 1)::int, (s ->> 0)::int, (s ->> 1)::int)
                        and (s ->> 0)::int > (s ->> 1)::int)::int end as sa,
           case when ms.result = 'walkover' then case ms.winner when 'b' then public.sets_to_win(ms.rules) else 0 end
                else (select count(*) from jsonb_array_elements(ms.sets) with ordinality x(s, i)
                      where public.set_complete(ms.rules, (i - 1)::int, (s ->> 0)::int, (s ->> 1)::int)
                        and (s ->> 1)::int > (s ->> 0)::int)::int end as sb,
           case when ms.result = 'walkover' then case ms.winner when 'a' then 6 * public.sets_to_win(ms.rules) else 0 end
                else ms.games_a end as ga,
           case when ms.result = 'walkover' then case ms.winner when 'b' then 6 * public.sets_to_win(ms.rules) else 0 end
                else ms.games_b end as gb
    from ms
  ),
  rows as (
    select entry_a as entry_id, (winner = 'a')::int as w, (winner = 'b')::int as l, sa as sf, sb as sg, ga as gf, gb as gg from per
    union all
    select entry_b, (winner = 'b')::int, (winner = 'a')::int, sb, sa, gb, ga from per
  ),
  agg as (
    select de.group_label, de.entry_id, de.seed,
           count(r.entry_id)::int as played, coalesce(sum(r.w), 0)::int as won, coalesce(sum(r.l), 0)::int as lost,
           coalesce(sum(r.sf), 0)::int as sets_for, coalesce(sum(r.sg), 0)::int as sets_against,
           coalesce(sum(r.gf), 0)::int as games_for, coalesce(sum(r.gg), 0)::int as games_against
    from public.draw_entries de left join rows r on r.entry_id = de.entry_id
    where de.draw_id = p_draw and de.group_label is not null
    group by de.group_label, de.entry_id, de.seed
  ),
  -- wins against the teams it is level with (2 tied: their own match decides;
  -- 3 tied in a circle: everyone has 1, so the differences decide)
  h2h as (
    select a.entry_id,
           (select count(*) from per p join agg o on o.entry_id <> a.entry_id and o.group_label = a.group_label and o.won = a.won
             where (p.entry_a = a.entry_id and p.entry_b = o.entry_id and p.winner = 'a')
                or (p.entry_b = a.entry_id and p.entry_a = o.entry_id and p.winner = 'b'))::int as hw
    from agg a
  )
  select a.group_label, a.entry_id, a.seed, a.played, a.won, a.lost, a.sets_for, a.sets_against,
         a.games_for, a.games_against,
         (row_number() over (partition by a.group_label
                 order by a.won desc, h.hw desc, (a.sets_for - a.sets_against) desc,
                          (a.games_for - a.games_against) desc, a.games_for desc, a.seed))::int
  from agg a join h2h h on h.entry_id = a.entry_id
$$;

-- ── 6. cross-group quarter-finals for four groups ───────────────────────
create function public.cross_group_fixtures(p_draw uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (select format from public.draws where id = p_draw) <> 'groups_knockout' then return; end if;
  if (select count(distinct group_label) from public.draw_entries where draw_id = p_draw) <> 4
     or (select count(*) from public.bracket_nodes where draw_id = p_draw and round = 1) <> 4
     or exists (select 1 from public.bracket_nodes where draw_id = p_draw and round = 1
                 and (source_a not like '_1' and source_a not like '_2')) then
    return;                                       -- only the 4 groups × top 2 layout
  end if;
  -- bracket slots 0+1 feed semi-final 1, slots 2+3 feed semi-final 2
  update public.bracket_nodes n set source_a = v.sa, source_b = v.sb, label = v.lbl
    from (values (0, 'A1', 'C2', 'Quarter-final 1'), (1, 'B1', 'D2', 'Quarter-final 3'),
                 (2, 'A2', 'C1', 'Quarter-final 2'), (3, 'B2', 'D1', 'Quarter-final 4')) v(idx, sa, sb, lbl)
   where n.draw_id = p_draw and n.round = 1 and n.idx = v.idx;
end
$$;
revoke execute on function public.cross_group_fixtures(uuid) from public, anon, authenticated;

-- ── the scoring calls use each match's own rules ────────────────────────
CREATE OR REPLACE FUNCTION public.apply_score(p_match uuid, p_client_id uuid, p_op jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.matches;
  sc text;
  k text := p_op ->> 'type';
  dev uuid := nullif(p_op ->> 'device_id', '')::uuid;
  expected int := nullif(p_op ->> 'expected_version', '')::int;
  s jsonb; ls jsonb; st public.match_status;
  last int; side int; a int; b int;
  prev public.score_events;
  final boolean := false;
  why text;
  restore jsonb;
begin
  if p_client_id is null then
    raise exception 'Missing client id.' using errcode = '22023';
  end if;

  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;

  -- a replayed tap (signal came back, request retried): already applied
  if exists (select 1 from public.score_events where match_id = p_match and client_id = p_client_id) then
    return public.match_state(m);
  end if;

  if not public.can_score(p_match) then
    raise exception 'You can''t score this match.' using errcode = '42501';
  end if;
  if m.status = 'voided' then raise exception 'This match was voided.' using errcode = 'P0001'; end if;
  if m.result in ('walkover', 'cancelled') and k not in ('reopen', 'undo') then
    raise exception 'This match was recorded as a %. Reopen it to score.', m.result using errcode = 'P0001';
  end if;

  -- another device changed the score since this one last saw it
  if expected is not null and expected <> m.version and exists (
       select 1 from public.score_events e
       where e.match_id = p_match and e.after_version > expected
         and e.device_id is distinct from dev) then
    raise exception 'The score was updated on another device. Check the latest score and tap again.'
      using errcode = 'PT409', detail = public.match_state(m)::text;
  end if;

  select coalesce(m.scoring, c.scoring) into sc from public.tournament_categories c where c.id = m.category_id;
  s := m.sets; ls := coalesce(m.live_state, '{}'); st := m.status;
  side := case p_op ->> 'side' when 'a' then 0 when 'b' then 1 end;

  case k
    when 'start' then
      st := 'live';
      if jsonb_array_length(s) = 0 then s := '[[0,0]]'; end if;
    when 'game' then
      if side is null then raise exception 'Say which side won the game.' using errcode = '22023'; end if;
      if jsonb_array_length(s) = 0 then s := '[[0,0]]'; end if;
      last := jsonb_array_length(s) - 1;
      a := (s -> last ->> 0)::int; b := (s -> last ->> 1)::int;
      if public.set_complete(sc, last, a, b) then        -- set over: this game starts the next one
        s := s || '[[0,0]]'::jsonb; last := last + 1;
      end if;
      s := jsonb_set(s, array[last::text, side::text], to_jsonb((s -> last ->> side)::int + 1));
      ls := ls || '{"points":"0-0"}'::jsonb;
      if ls ? 'serving' then                              -- serve changes every game
        ls := ls || jsonb_build_object('serving', case ls ->> 'serving' when 'a' then 'b' else 'a' end);
      end if;
      st := 'live';
    when 'new_set' then
      s := s || '[[0,0]]'::jsonb; ls := ls || '{"points":"0-0"}'::jsonb; st := 'live';
    when 'points' then
      if coalesce(p_op ->> 'points', '') !~ '^(0|15|30|40|AD|[0-9]{1,2})-(0|15|30|40|AD|[0-9]{1,2})$' then
        raise exception 'Points look like 30-15.' using errcode = '22023';
      end if;
      ls := ls || jsonb_build_object('points', p_op ->> 'points');
    when 'serve' then
      if side is null then raise exception 'Say which side is serving.' using errcode = '22023'; end if;
      ls := ls || jsonb_build_object('serving', p_op ->> 'side');
    when 'undo' then
      select * into prev from public.score_events
       where match_id = p_match and not undone and kind <> 'undo' order by id desc limit 1;
      if prev.id is null then raise exception 'Nothing to undo.' using errcode = 'P0001'; end if;
      if prev.device_id is distinct from dev and coalesce((p_op ->> 'confirm_other')::boolean, false) is not true then
        raise exception 'The last change (%) was made by % on another device %s ago. Undo it anyway?',
          replace(prev.kind, '_', ' '), coalesce(prev.actor_email::text, 'someone'),
          greatest(0, extract(epoch from now() - prev.at)::int)
          using errcode = 'PT412',
                detail = jsonb_build_object('kind', prev.kind, 'by', prev.actor_email, 'at', prev.at)::text;
      end if;
      restore := prev.before;
      s := prev.before -> 'sets'; ls := prev.before -> 'live_state';
      st := (prev.before ->> 'status')::public.match_status;
      update public.score_events set undone = true where id = prev.id;
    when 'finish' then
      last := jsonb_array_length(s) - 1;
      if last >= 0 and (s -> last ->> 0)::int = 0 and (s -> last ->> 1)::int = 0 and last > 0 then
        s := s - last;                                    -- drop an empty trailing set
      end if;
      final := true; st := 'final'; ls := '{}';
    when 'reopen' then
      st := 'live';
      update public.matches set result = 'played', winner = null, result_note = null where id = p_match;
    when 'set_score' then
      if jsonb_typeof(p_op -> 'sets') <> 'array' then
        raise exception 'Sets must be a list like [[6,4],[3,6]].' using errcode = '22023';
      end if;
      s := p_op -> 'sets';
      final := st = 'final';
    else
      raise exception 'Unknown scoring action "%".', k using errcode = '22023';
  end case;

  why := case when coalesce(restore ->> 'result', 'played') = 'played'
              then public.score_problem(s, sc, final or st = 'final')
              else public.score_problem(s, sc, false) end;
  if why is not null then raise exception '%', why using errcode = 'P0001'; end if;

  insert into public.score_events (match_id, client_id, device_id, actor, actor_email, kind, payload, before, after_version)
  values (p_match, p_client_id, dev, auth.uid(), public.current_email(), k, p_op,
          jsonb_build_object('sets', m.sets, 'live_state', m.live_state, 'status', m.status, 'version', m.version,
                             'result', m.result, 'winner', m.winner, 'result_note', m.result_note),
          m.version + 1);

  update public.matches
     set sets = s, live_state = ls, status = st, version = version + 1,
         started_at = coalesce(started_at, case when st in ('live', 'final') then now() end),
         finished_at = case when st = 'final' then coalesce(finished_at, now()) end,
         score_updated_at = now(), score_updated_by = auth.uid()
   where id = p_match
  returning * into m;
  if restore is not null and restore ? 'result' then
    update public.matches
       set result = restore ->> 'result', winner = (restore ->> 'winner')::char(1),
           result_note = restore ->> 'result_note'
     where id = p_match
    returning * into m;
  end if;
  return public.match_state(m);
end
$function$;

CREATE OR REPLACE FUNCTION public.update_live_score(p_match uuid, p_sets jsonb, p_status match_status DEFAULT NULL::match_status, p_live jsonb DEFAULT NULL::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.matches;
  sc text;
  st public.match_status;
  why text;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;
  if p_status = 'voided' then raise exception 'Only an admin can void a match.' using errcode = '42501'; end if;
  perform public.require_host_of(m.tournament_id);
  if m.status = 'voided' then raise exception 'This match was voided.' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_sets) <> 'array' then
    raise exception 'Sets must be a list like [[6,4],[3,6]].' using errcode = '22023';
  end if;
  select coalesce(m.scoring, c.scoring) into sc from public.tournament_categories c where c.id = m.category_id;
  st := coalesce(p_status, case when m.status = 'scheduled' and jsonb_array_length(p_sets) > 0 then 'live' else m.status end);
  why := public.score_problem(p_sets, sc, st = 'final');
  if why is not null then raise exception '%', why using errcode = 'P0001'; end if;

  insert into public.score_events (match_id, client_id, actor, actor_email, kind, payload, before, after_version)
  values (p_match, gen_random_uuid(), auth.uid(), public.current_email(), 'set_score',
          jsonb_build_object('sets', p_sets, 'status', st),
          jsonb_build_object('sets', m.sets, 'live_state', m.live_state, 'status', m.status, 'version', m.version),
          m.version + 1);
  update public.matches
     set sets = p_sets, status = st, result = 'played', version = version + 1,
         live_state = coalesce(p_live, case when st = 'final' then '{}'::jsonb else live_state end),
         started_at = coalesce(started_at, case when st in ('live', 'final') then now() end),
         finished_at = case when st = 'final' then coalesce(finished_at, now()) end,
         score_updated_at = now(), score_updated_by = auth.uid()
   where id = p_match;
end
$function$;

CREATE OR REPLACE FUNCTION public.admin_edit_score(p_match uuid, p_sets jsonb, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.matches;
  sc text;
  why text;
begin
  perform public.require_admin_reason(p_reason);
  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;
  select coalesce(m.scoring, c.scoring) into sc from public.tournament_categories c where c.id = m.category_id;
  why := public.score_problem(p_sets, sc, true);
  if why is not null then raise exception '%', why using errcode = 'P0001'; end if;
  update public.matches
     set sets = p_sets, status = 'final', result = 'played', version = version + 1,
         score_updated_at = now(), score_updated_by = auth.uid()
   where id = p_match;
  perform public.write_audit('edit_score', jsonb_build_object('match', p_match, 'before', m.sets, 'after', p_sets), p_reason);
  if (select recognised from public.tournaments where id = m.tournament_id) then
    perform public.queue_rating_run('score corrected');
  end if;
end
$function$;

CREATE OR REPLACE FUNCTION public.match_derive()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  sc text;
  rj jsonb;
  r record;
  a int; b int; ga int := 0; gb int := 0;
begin
  select coalesce(new.scoring, c.scoring) into sc from public.tournament_categories c where c.id = new.category_id;
  rj := public.scoring_rules(sc);
  select (rj ->> 'sets')::int as sets, rj ->> 'decider' as decider, (rj ->> 'timed')::boolean as timed into r;
  for i in 0 .. jsonb_array_length(new.sets) - 1 loop
    a := (new.sets -> i ->> 0)::int; b := (new.sets -> i ->> 1)::int;
    if r.sets > 1 and i = r.sets - 1 and r.decider = 'super' and not r.timed then
      -- a match tie-break is one shootout, not 10+ games of evidence (spec §3.1)
      if public.set_complete(sc, i, a, b) then
        if a > b then ga := ga + 1; else gb := gb + 1; end if;
      end if;
    else
      ga := ga + a; gb := gb + b;
    end if;
  end loop;
  new.games_a := ga;
  new.games_b := gb;
  if new.result = 'played' then
    new.winner := case when new.status = 'final' then public.score_winner(new.sets, sc) end;
  end if;
  return new;
end
$function$;

-- generate_draw: unchanged except the cross-group quarter-finals
CREATE OR REPLACE FUNCTION public.generate_draw(p_category uuid, p_format text DEFAULT 'groups_knockout'::text, p_group_size integer DEFAULT 4, p_qualifiers integer DEFAULT 2, p_seeding text DEFAULT 'snake'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

  perform public.cross_group_fixtures(d_id);           -- 4 groups: A1×C2, A2×C1, B1×D2, B2×D1
  perform public.draw_recompute_health(d_id);
  return d_id;
end
$function$;

revoke execute on function public.apply_score(uuid, uuid, jsonb) from public, anon;
revoke execute on function public.update_live_score(uuid, jsonb, public.match_status, jsonb) from public, anon;
revoke execute on function public.admin_edit_score(uuid, jsonb, text) from public, anon;
revoke execute on function public.match_derive() from public, anon, authenticated;
revoke execute on function public.generate_draw(uuid, text, int, int, text) from public, anon;

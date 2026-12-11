-- Draws: from closed registration to a published, self-advancing draw sheet.
--
--   generate_draw     seeds teams by PAIR rating (padel punishes the weaker
--                     partner, so a pair is not its average) and builds groups
--                     and/or a knockout bracket. A draft: only the host sees it.
--   swap_draw_teams   the host may move whole teams; seeds stay the system's.
--   publish_draw      creates every match, schedules courts and times, emails
--                     players. Public from then on, and kept in the archive.
--   unpublish_draw    only before any match has started, with a reason.
--   advancement       group winners fill the bracket and knockout winners move
--                     on automatically as results come in (byes too).

create table public.draws (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  category_id   uuid not null unique references public.tournament_categories (id) on delete cascade,
  format        text not null check (format in ('groups_knockout', 'knockout', 'round_robin')),
  group_size    int not null default 4 check (group_size between 3 and 8),
  qualifiers    int not null default 2 check (qualifiers between 1 and 4),
  seeding       text not null default 'snake' check (seeding in ('snake', 'banded')),
  status        text not null default 'draft' check (status in ('draft', 'published')),
  health        jsonb not null default '{}',
  created_by    uuid references auth.users (id),
  created_at    timestamptz not null default now(),
  published_at  timestamptz,
  published_by  uuid references auth.users (id)
);
create index draws_tournament on public.draws (tournament_id);

create table public.draw_entries (
  draw_id      uuid not null references public.draws (id) on delete cascade,
  entry_id     uuid not null references public.entries (id) on delete cascade,
  seed         int not null,
  pair_rating  numeric(5, 2) not null,
  provisional  boolean not null default false,
  group_label  text,                         -- 'A', 'B', … (null in a pure knockout)
  primary key (draw_id, entry_id)
);

create table public.bracket_nodes (
  id           uuid primary key default gen_random_uuid(),
  draw_id      uuid not null references public.draws (id) on delete cascade,
  round        int not null,                 -- 1 = first knockout round
  idx          int not null,                 -- position in the round, 0-based
  label        text not null,                -- 'Quarter-final 2', 'Final'
  source_a     text,                         -- 'A1' (group A winner), 'seed 3', 'BYE'
  source_b     text,
  entry_a      uuid references public.entries (id),
  entry_b      uuid references public.entries (id),
  match_id     uuid,
  winner_entry uuid references public.entries (id),
  unique (draw_id, round, idx)
);

alter table public.matches
  add column draw_id      uuid references public.draws (id) on delete set null,
  add column group_label  text,
  add column draw_round   int,
  add column bracket_node uuid references public.bracket_nodes (id) on delete set null;
alter table public.bracket_nodes
  add constraint bracket_nodes_match_fk foreign key (match_id) references public.matches (id) on delete set null;
create index matches_draw on public.matches (draw_id);

alter table public.draws         enable row level security;
alter table public.draw_entries  enable row level security;
alter table public.bracket_nodes enable row level security;
create policy "published draws are public" on public.draws
  for select using (status = 'published' or public.hosts_tournament(tournament_id));
create policy "published draw entries are public" on public.draw_entries
  for select using (exists (select 1 from public.draws d where d.id = draw_id
                            and (d.status = 'published' or public.hosts_tournament(d.tournament_id))));
create policy "published brackets are public" on public.bracket_nodes
  for select using (exists (select 1 from public.draws d where d.id = draw_id
                            and (d.status = 'published' or public.hosts_tournament(d.tournament_id))));
revoke insert, update, delete, truncate on public.draws, public.draw_entries, public.bracket_nodes from anon, authenticated;

-- ── pair strength (the engine's formula, display scale) ──────────────────
-- pair = average of the two, docked gamma * |gap|  (model.pair_strength)
create function public.current_gamma()
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select gamma from public.rating_runs where status = 'done' and published
                   order by id desc limit 1), 0.10)
$$;

create function public.pair_pulse(r1 numeric, r2 numeric, gamma numeric)
returns numeric language sql immutable as $$
  select least(10, greatest(1, 5 + (
    0.5 * ((r1 - 5) * 0.619 + (r2 - 5) * 0.619)
    - gamma * sqrt(power((r1 - r2) * 0.619, 2) + 0.0025)) / 0.619))
$$;

-- Expected share of games for pair-rating a against b (1.00 gap = 65%).
create function public.expected_share(a numeric, b numeric)
returns numeric language sql immutable as $$
  select 1 / (1 + exp(-((a - b) * 0.619)))
$$;

-- An entry's pair rating. Unrated players count at the middle of the
-- category they entered (and make the pair provisional).
create function public.entry_strength(p_entry uuid)
returns table (pair_rating numeric, provisional boolean)
language sql stable security definer set search_path = '' as $$
  with ps as (
    select coalesce(cr.rating,
             case c.level when 'beginner' then 3.0 when 'medium' then 5.0 else 7.0 end) as r,
           (cr.rating is null or cr.sd > 0.75) as prov
    from public.entry_players ep
    join public.entries e on e.id = ep.entry_id
    join public.tournament_categories c on c.id = e.category_id
    left join public.current_ratings cr on cr.player_id = public.resolve_player(ep.player_id)
    where ep.entry_id = p_entry and ep.active
  )
  select round(public.pair_pulse(min(r), max(r), public.current_gamma()), 2), bool_or(prov)
  from ps
$$;

-- Seed slot order for a bracket of p_size (1 v size, 2 v size-1, …).
create function public.bracket_order(p_size int)
returns int[] language plpgsql immutable as $$
declare
  o int[] := array[1, 2];
  nxt int[];
  s int;
  n int;
begin
  if p_size < 2 then return array[1]; end if;
  while array_length(o, 1) < p_size loop
    n := array_length(o, 1) * 2 + 1;
    nxt := '{}';
    foreach s in array o loop nxt := nxt || s || (n - s); end loop;
    o := nxt;
  end loop;
  return o;
end
$$;

create function public.round_label(p_round int, p_rounds int, p_idx int)
returns text language sql immutable as $$
  select case p_rounds - p_round
           when 0 then 'Final'
           when 1 then 'Semi-final ' || (p_idx + 1)
           when 2 then 'Quarter-final ' || (p_idx + 1)
           else 'Round of ' || (power(2, p_rounds - p_round + 1))::int || ' · ' || (p_idx + 1)
         end
$$;

-- ── health: how competitive will this draw be? ──────────────────────────
create function public.draw_recompute_health(p_draw uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  d public.draws;
  h jsonb;
begin
  select * into d from public.draws where id = p_draw;
  with pairs as (
    -- every group pairing, or every first-round knockout pairing
    select x.entry_id as a, y.entry_id as b, x.pair_rating as ra, y.pair_rating as rb,
           x.group_label as grp, (x.provisional or y.provisional) as prov
    from public.draw_entries x join public.draw_entries y
      on y.draw_id = x.draw_id and x.group_label is not null and y.group_label = x.group_label and x.entry_id < y.entry_id
    where x.draw_id = p_draw
    union all
    select n.entry_a, n.entry_b, xa.pair_rating, xb.pair_rating, n.label, (xa.provisional or xb.provisional)
    from public.bracket_nodes n
    join public.draw_entries xa on xa.draw_id = n.draw_id and xa.entry_id = n.entry_a
    join public.draw_entries xb on xb.draw_id = n.draw_id and xb.entry_id = n.entry_b
    where n.draw_id = p_draw and n.round = 1 and d.format = 'knockout'
  ),
  scored as (
    select *, 1 - abs(2 * public.expected_share(ra, rb) - 1) as comp from pairs
  )
  select jsonb_build_object(
    'matches', count(*),
    'mean_competitiveness', round(coalesce(avg(comp), 0), 2),
    'lopsided', count(*) filter (where comp < 0.35),
    'provisional_matches', count(*) filter (where prov),
    'worst', coalesce((select jsonb_agg(w) from (
        select jsonb_build_object('a', a, 'b', b, 'group', grp, 'share', round(public.expected_share(ra, rb), 2),
                                  'competitiveness', round(comp, 2)) as w
        from scored order by comp limit 3) z), '[]'))
  into h from scored;
  update public.draws set health = h where id = p_draw;
  return h;
end
$$;

-- ── generate (draft) ─────────────────────────────────────────────────────
create function public.generate_draw(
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

  select count(*) into n from public.entries where category_id = p_category and status = 'confirmed';
  if n < 2 then raise exception 'At least 2 confirmed teams are needed.' using errcode = 'P0001'; end if;
  if p_format = 'groups_knockout' and n < 4 then
    raise exception 'Groups + knockout needs at least 4 teams. Use round robin or knockout.' using errcode = 'P0001';
  end if;

  delete from public.draws where category_id = p_category;     -- regenerate replaces the draft
  insert into public.draws (tournament_id, category_id, format, group_size, qualifiers, seeding, created_by)
  values (c.tournament_id, p_category, p_format, coalesce(p_group_size, 4), coalesce(p_qualifiers, 2),
          coalesce(p_seeding, 'snake'), auth.uid())
  returning id into d_id;

  -- seeds: strongest pair first
  insert into public.draw_entries (draw_id, entry_id, seed, pair_rating, provisional)
  select d_id, s.id, row_number() over (order by s.pr desc, s.created_at), s.pr, s.prov
  from (select e.id, e.created_at, es.pair_rating as pr, es.provisional as prov
        from public.entries e cross join lateral public.entry_strength(e.id) es
        where e.category_id = p_category and e.status = 'confirmed') s;

  if p_format = 'round_robin' then
    update public.draw_entries set group_label = 'A' where draw_id = d_id;
  elsif p_format = 'groups_knockout' then
    n_groups := greatest(1, ceil(n::numeric / greatest(coalesce(p_group_size, 4), 3)))::int;
    if n_groups = 1 then n_groups := 2; end if;           -- a knockout needs at least two groups feeding it
    if coalesce(p_seeding, 'snake') = 'snake' then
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

-- Swap two teams (between groups, or between bracket positions). Draft only.
create function public.swap_draw_teams(p_draw uuid, p_entry_1 uuid, p_entry_2 uuid)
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
  if d.status <> 'draft' then
    raise exception 'The draw is published. Unpublish it to move teams.' using errcode = 'P0001';
  end if;
  select group_label into g1 from public.draw_entries where draw_id = p_draw and entry_id = p_entry_1;
  select group_label into g2 from public.draw_entries where draw_id = p_draw and entry_id = p_entry_2;
  if not found then raise exception 'Both teams must be in this draw.' using errcode = 'P0001'; end if;
  update public.draw_entries set group_label = case entry_id when p_entry_1 then g2 else g1 end
   where draw_id = p_draw and entry_id in (p_entry_1, p_entry_2);
  -- knockout positions
  update public.bracket_nodes
     set entry_a = case when entry_a = p_entry_1 then p_entry_2 when entry_a = p_entry_2 then p_entry_1 else entry_a end,
         entry_b = case when entry_b = p_entry_1 then p_entry_2 when entry_b = p_entry_2 then p_entry_1 else entry_b end
   where draw_id = p_draw and round = 1;
  perform public.draw_recompute_health(p_draw);
end
$$;

-- ── matches from a draw ──────────────────────────────────────────────────
create function public.create_entry_match(
  p_draw uuid, p_entry_a uuid, p_entry_b uuid, p_stage public.match_stage, p_round_label text,
  p_group text, p_draw_round int, p_node uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  d public.draws;
  t public.tournaments;
  pa text[]; pb text[];
  m_id uuid;
begin
  select * into d from public.draws where id = p_draw;
  select * into t from public.tournaments where id = d.tournament_id;
  select array_agg(player_id order by player_id) into pa from public.entry_players where entry_id = p_entry_a and active;
  select array_agg(player_id order by player_id) into pb from public.entry_players where entry_id = p_entry_b and active;
  if coalesce(array_length(pa, 1), 0) <> 2 or coalesce(array_length(pb, 1), 0) <> 2 then
    raise exception 'A team in this match no longer has two players. Replace the player first.' using errcode = 'P0001';
  end if;
  insert into public.matches (tournament_id, category_id, stage, round_label, played_on, entry_a, entry_b,
                              a1, a2, b1, b2, draw_id, group_label, draw_round, bracket_node)
  values (d.tournament_id, d.category_id, p_stage, p_round_label, t.starts_on, p_entry_a, p_entry_b,
          pa[1], pa[2], pb[1], pb[2], p_draw, p_group, p_draw_round, p_node)
  returning id into m_id;
  if p_node is not null then update public.bracket_nodes set match_id = m_id where id = p_node; end if;
  return m_id;
end
$$;

-- Put a team into the next bracket node (or straight through on a bye).
create function public.bracket_advance(p_node uuid, p_winner uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  n public.bracket_nodes;
  nx public.bracket_nodes;
  m public.matches;
begin
  select * into n from public.bracket_nodes where id = p_node for update;
  update public.bracket_nodes set winner_entry = p_winner where id = p_node;
  select * into nx from public.bracket_nodes
   where draw_id = n.draw_id and round = n.round + 1 and idx = n.idx / 2 for update;
  if nx.id is null then return; end if;                        -- that was the final

  if n.idx % 2 = 0 then update public.bracket_nodes set entry_a = p_winner where id = nx.id;
  else update public.bracket_nodes set entry_b = p_winner where id = nx.id; end if;
  select * into nx from public.bracket_nodes where id = nx.id;

  if nx.match_id is not null then
    -- a corrected result upstream: fix the next match only if it hasn't started
    select * into m from public.matches where id = nx.match_id;
    if m.status = 'scheduled' and jsonb_array_length(m.sets) = 0 then
      delete from public.matches where id = m.id;
      update public.bracket_nodes set match_id = null where id = nx.id;
      nx.match_id := null;
    else
      raise warning 'bracket %: result changed after the next match started; the admin must correct it', nx.id;
      return;
    end if;
  end if;
  if nx.entry_a is not null and nx.entry_b is not null then
    perform public.create_entry_match(nx.draw_id, nx.entry_a, nx.entry_b, 'knockout', nx.label, null, nx.round, nx.id);
  end if;
end
$$;

-- Byes and ready first-round nodes after the bracket is (re)filled.
create function public.bracket_kickoff(p_draw uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  n public.bracket_nodes;
begin
  for n in select * from public.bracket_nodes where draw_id = p_draw and round = 1 and match_id is null
                                                and winner_entry is null order by idx loop
    if n.entry_a is not null and n.entry_b is not null then
      perform public.create_entry_match(p_draw, n.entry_a, n.entry_b, 'knockout', n.label, null, 1, n.id);
    elsif (n.entry_a is not null and n.source_b = 'BYE') or (n.entry_b is not null and n.source_a = 'BYE') then
      perform public.bracket_advance(n.id, coalesce(n.entry_a, n.entry_b));
    end if;
  end loop;
end
$$;

-- ── standings ────────────────────────────────────────────────────────────
-- Rank: wins, then set difference, then game difference, then seed.
-- A walkover counts as a straight-sets win (6-0 per set needed).
create function public.group_standings(p_draw uuid)
returns table (group_label text, entry_id uuid, seed int, played int, won int, lost int,
               sets_for int, sets_against int, games_for int, games_against int, rank int)
language sql stable security definer set search_path = ''
as $$
  with sc as (
    select c.scoring from public.draws d join public.tournament_categories c on c.id = d.category_id where d.id = p_draw
  ),
  ms as (
    select m.*, (select scoring from sc) as scoring from public.matches m
    where m.draw_id = p_draw and m.stage = 'group' and m.status = 'final' and m.result <> 'cancelled'
  ),
  per as (
    select ms.id, ms.entry_a, ms.entry_b, ms.winner, ms.result,
           case when ms.result = 'walkover' then case ms.winner when 'a' then public.sets_to_win(ms.scoring) else 0 end
                else (select count(*) from jsonb_array_elements(ms.sets) with ordinality x(s, i)
                      where public.set_complete(ms.scoring, (i - 1)::int, (s ->> 0)::int, (s ->> 1)::int)
                        and (s ->> 0)::int > (s ->> 1)::int)::int end as sa,
           case when ms.result = 'walkover' then case ms.winner when 'b' then public.sets_to_win(ms.scoring) else 0 end
                else (select count(*) from jsonb_array_elements(ms.sets) with ordinality x(s, i)
                      where public.set_complete(ms.scoring, (i - 1)::int, (s ->> 0)::int, (s ->> 1)::int)
                        and (s ->> 1)::int > (s ->> 0)::int)::int end as sb,
           case when ms.result = 'walkover' then case ms.winner when 'a' then 6 * public.sets_to_win(ms.scoring) else 0 end
                else ms.games_a end as ga,
           case when ms.result = 'walkover' then case ms.winner when 'b' then 6 * public.sets_to_win(ms.scoring) else 0 end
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
  )
  select a.*, (row_number() over (partition by a.group_label
                 order by a.won desc, (a.sets_for - a.sets_against) desc,
                          (a.games_for - a.games_against) desc, a.games_for desc, a.seed))::int
  from agg a
  order by a.group_label, 11
$$;

-- When every group match is done, fill the knockout from the standings.
create function public.draw_fill_from_groups(p_draw uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.draws;
begin
  select * into d from public.draws where id = p_draw;
  if d.format <> 'groups_knockout' then return; end if;
  if exists (select 1 from public.matches where draw_id = p_draw and stage = 'group' and status <> 'final') then
    return;                                                  -- groups still playing
  end if;
  if exists (select 1 from public.matches m join public.bracket_nodes n on n.match_id = m.id
             where n.draw_id = p_draw and (m.status <> 'scheduled' or jsonb_array_length(m.sets) > 0)) then
    return;                                                  -- knockout already under way: don't reshuffle
  end if;
  -- (re)fill round 1 from current standings
  delete from public.matches where draw_id = p_draw and stage = 'knockout';
  update public.bracket_nodes set entry_a = null, entry_b = null, winner_entry = null, match_id = null
   where draw_id = p_draw;
  update public.bracket_nodes n
     set entry_a = (select s.entry_id from public.group_standings(p_draw) s where s.group_label || s.rank = n.source_a),
         entry_b = (select s.entry_id from public.group_standings(p_draw) s where s.group_label || s.rank = n.source_b)
   where n.draw_id = p_draw and n.round = 1;
  perform public.bracket_kickoff(p_draw);
end
$$;

-- Results drive the draw.
create function public.on_match_result()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  win uuid;
begin
  if new.draw_id is null then return null; end if;
  -- a cancelled event closes its unplayed matches; that must not grow a bracket
  if exists (select 1 from public.tournaments where id = new.tournament_id and status = 'cancelled') then
    return null;
  end if;
  if new.status = 'final' and (old.status is distinct from 'final' or old.winner is distinct from new.winner
                               or old.result is distinct from new.result or old.sets is distinct from new.sets) then
    if new.bracket_node is not null then
      win := case new.winner when 'a' then new.entry_a when 'b' then new.entry_b end;
      if win is not null then perform public.bracket_advance(new.bracket_node, win); end if;
    elsif new.stage = 'group' then
      perform public.draw_fill_from_groups(new.draw_id);
    end if;
  end if;
  return null;
end
$$;
create trigger matches_drive_draw after update of status, winner, result, sets on public.matches
  for each row execute function public.on_match_result();

-- ── publish ──────────────────────────────────────────────────────────────
-- Creates matches and schedules them: earliest free slot on any court, never
-- the same team twice in one slot.
create function public.publish_draw(
  p_draw uuid, p_start_at timestamptz default null, p_match_minutes int default 45, p_courts text[] default null)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  d public.draws;
  t public.tournaments;
  c public.tournament_categories;
  grp text;
  teams uuid[];
  n int; tmp uuid;
  courts text[];
  pending uuid[];
  busy uuid[];
  slot int := 0;
  used int;
  mid uuid;
  ea uuid; eb uuid;
  made int;
  label text;
begin
  select * into d from public.draws where id = p_draw for update;
  if d.id is null then raise exception 'Draw not found.' using errcode = 'P0001'; end if;
  t := public.require_host_of(d.tournament_id);
  if d.status = 'published' then raise exception 'Already published.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.draw_entries de join public.entries e on e.id = de.entry_id
             where de.draw_id = p_draw and e.status <> 'confirmed') then
    raise exception 'A team in this draw has withdrawn. Generate the draw again.' using errcode = 'P0001';
  end if;
  select * into c from public.tournament_categories where id = d.category_id;

  -- round robin inside each group (circle method)
  for grp in select distinct group_label from public.draw_entries where draw_id = p_draw and group_label is not null order by 1 loop
    select array_agg(entry_id order by seed) into teams from public.draw_entries where draw_id = p_draw and group_label = grp;
    n := array_length(teams, 1);
    if n % 2 = 1 then teams := teams || null::uuid; n := n + 1; end if;
    label := case when d.format = 'round_robin' then 'Round robin' else 'Group ' || grp end;
    for r in 1 .. n - 1 loop
      for i in 1 .. n / 2 loop
        if teams[i] is not null and teams[n + 1 - i] is not null then
          perform public.create_entry_match(p_draw, teams[i], teams[n + 1 - i], 'group',
                                            label || ' · Round ' || r, grp, r, null);
        end if;
      end loop;
      -- rotate all but the first
      tmp := teams[n];
      for i in reverse n .. 3 loop teams[i] := teams[i - 1]; end loop;
      teams[2] := tmp;
    end loop;
  end loop;

  update public.draws set status = 'published', published_at = now(), published_by = auth.uid() where id = p_draw;
  perform public.bracket_kickoff(p_draw);                    -- pure knockout: round 1 + byes

  -- schedule what exists now (group stage / first knockout round)
  courts := coalesce(nullif(p_courts, '{}'),
                     (select array_agg(name order by sort, name) from public.tournament_courts where tournament_id = d.tournament_id),
                     array['Court 1']);
  select array_agg(id order by coalesce(draw_round, 0), group_label nulls last, id) into pending
    from public.matches where draw_id = p_draw and status = 'scheduled';
  made := coalesce(array_length(pending, 1), 0);
  if p_start_at is not null then
    while coalesce(array_length(pending, 1), 0) > 0 loop
      busy := '{}'; used := 0;
      foreach mid in array pending loop
        exit when used >= array_length(courts, 1);
        select entry_a, entry_b into ea, eb from public.matches where id = mid;
        continue when ea = any (busy) or eb = any (busy);
        used := used + 1;
        update public.matches
           set court = courts[used], scheduled_at = p_start_at + make_interval(mins => slot * greatest(p_match_minutes, 10)),
               played_on = (p_start_at + make_interval(mins => slot * greatest(p_match_minutes, 10)))::date
         where id = mid;
        busy := busy || ea || eb;
        pending := array_remove(pending, mid);
      end loop;
      slot := slot + 1;
    end loop;
  end if;

  -- tell every player in the category
  insert into public.email_outbox (to_email, template, data)
  select distinct pc.email, 'draw_published',
         jsonb_build_object('tournament', t.name, 'tournament_id', t.id,
                            'category', public.division_label(c.division) || ' ' || public.level_label(c.level))
  from public.draw_entries de
  join public.entry_players ep on ep.entry_id = de.entry_id and ep.active
  join public.player_contacts pc on pc.player_id = ep.player_id
  where de.draw_id = p_draw and pc.email is not null;

  perform public.write_audit('publish_draw', jsonb_build_object('draw', p_draw, 'tournament', t.id, 'matches', made), '');
  return made;
end
$$;

create function public.unpublish_draw(p_draw uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.draws;
begin
  select * into d from public.draws where id = p_draw for update;
  if d.id is null then raise exception 'Draw not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(d.tournament_id);
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Please give a reason. Players can see that the draw changed.' using errcode = '22023';
  end if;
  if exists (select 1 from public.matches where draw_id = p_draw
             and (status <> 'scheduled' or jsonb_array_length(sets) > 0)) then
    raise exception 'Matches have started, so the draw can''t be withdrawn. Use walkovers or replace players instead.'
      using errcode = 'P0001';
  end if;
  delete from public.matches where draw_id = p_draw;
  update public.bracket_nodes set entry_a = case when (select format from public.draws where id = p_draw) = 'knockout' and round = 1 then entry_a end,
                                  entry_b = case when (select format from public.draws where id = p_draw) = 'knockout' and round = 1 then entry_b end,
                                  winner_entry = null, match_id = null
   where draw_id = p_draw;
  update public.draws set status = 'draft', published_at = null, published_by = null where id = p_draw;
  perform public.write_audit('unpublish_draw', jsonb_build_object('draw', p_draw), p_reason);
end
$$;

-- ── courts and streams ───────────────────────────────────────────────────
create table public.tournament_courts (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 30),
  stream_url    text check (stream_url is null or stream_url ~* '^https://'),
  sort          int not null default 0,
  unique (tournament_id, name)
);
alter table public.tournament_courts enable row level security;
create policy "courts are public" on public.tournament_courts for select using (public.can_see_tournament(tournament_id));
revoke insert, update, delete, truncate on public.tournament_courts from anon, authenticated;

alter table public.tournaments
  add column stream_url text check (stream_url is null or stream_url ~* '^https://'),
  add column cancel_reason text;

-- Replace the court list: [{"name":"Court 1","stream_url":"https://youtube.com/…"}, …]
create function public.set_courts(p_tournament uuid, p_courts jsonb, p_stream_url text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  ct jsonb;
  i int := 0;
begin
  perform public.require_host_of(p_tournament, true);
  if jsonb_typeof(p_courts) <> 'array' then raise exception 'Courts must be a list.' using errcode = '22023'; end if;
  if coalesce(p_stream_url, '') <> '' and p_stream_url !~* '^https://' then
    raise exception 'Stream links must start with https://' using errcode = '22023';
  end if;
  delete from public.tournament_courts where tournament_id = p_tournament;
  for ct in select * from jsonb_array_elements(p_courts) loop
    if coalesce(ct ->> 'stream_url', '') <> '' and (ct ->> 'stream_url') !~* '^https://' then
      raise exception 'Stream links must start with https:// (%).', ct ->> 'name' using errcode = '22023';
    end if;
    insert into public.tournament_courts (tournament_id, name, stream_url, sort)
    values (p_tournament, btrim(ct ->> 'name'), nullif(btrim(ct ->> 'stream_url'), ''), i);
    i := i + 1;
  end loop;
  update public.tournaments set stream_url = nullif(btrim(p_stream_url), '') where id = p_tournament;
end
$$;

-- ── permissions ──────────────────────────────────────────────────────────
do $$
declare
  f text;
begin
  foreach f in array array[
    'draw_recompute_health(uuid)', 'create_entry_match(uuid,uuid,uuid,public.match_stage,text,text,int,uuid)',
    'bracket_advance(uuid,uuid)', 'bracket_kickoff(uuid)', 'draw_fill_from_groups(uuid)', 'on_match_result()']
  loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'generate_draw(uuid,text,int,int,text)', 'swap_draw_teams(uuid,uuid,uuid)',
    'publish_draw(uuid,timestamptz,int,text[])', 'unpublish_draw(uuid,text)', 'set_courts(uuid,jsonb,text)']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
  end loop;
end
$$;

-- Scorer access ends when the match ends (10 Oct 2026).
--
-- Before: a scorer kept full access to a match for as long as the event was
-- live, so after finishing a match they could still reopen it or overwrite the
-- final score (and, in a knockout, pull the winner back out of the next round).
-- Now:
--   * a scorer can only score matches that are still scheduled or live;
--   * once a match is final (finished, walkover, retirement, not played) only
--     the host or an admin can touch it;
--   * whoami.is_scorer is true only while the scorer still has a match to score.
--   * a scorer can be given whole COURTS: they score whichever match is on
--     that court, and move on to the next one by themselves (no re-granting
--     40 matches one by one).
-- What a grant covers: the listed matches, plus every match on the listed
-- courts; with no matches and no courts listed, every match in the event.
-- Host and admin rights are unchanged.

alter table public.tournament_scorers add column courts text[] not null default '{}';

-- Does this grant cover this match?
create function public.scorer_covers(s public.tournament_scorers, m public.matches)
returns boolean language sql immutable as $$
  select (cardinality(s.match_ids) = 0 and cardinality(s.courts) = 0)
      or m.id = any (s.match_ids)
      or (m.court <> '' and m.court = any (s.courts))
$$;
revoke execute on function public.scorer_covers(public.tournament_scorers, public.matches) from public, anon, authenticated;

create or replace function public.can_score(p_match uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin() or exists (
    select 1 from public.matches m join public.tournaments t on t.id = m.tournament_id
    where m.id = p_match
      and t.status not in ('submitted', 'cancelled')
      and (
        (t.host_user = auth.uid() and public.is_host())
        or (t.status = 'live'
            and m.status in ('scheduled', 'live')          -- access ends when the match does
            and exists (
              select 1 from public.tournament_scorers s
              where s.tournament_id = t.id and s.email = public.current_email()
                and public.scorer_covers(s, m)))
      ))
$$;

create or replace function public.whoami()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'signed_in', auth.uid() is not null,
    'email', public.current_email(),
    'player_id', public.current_player_id(),
    'is_host', public.is_host(),
    'is_admin', public.is_admin(),
    'is_scorer', exists (
      select 1 from public.tournament_scorers s
      join public.tournaments t on t.id = s.tournament_id
      where s.email = public.current_email() and t.status in ('closed', 'live')
        and exists (select 1 from public.matches m
                    where m.tournament_id = t.id and m.status in ('scheduled', 'live')
                      and public.scorer_covers(s, m))))
$$;

-- ── host player search: everyone, not just this event's entrants ─────────
-- Searching only the event's entrants made hosts re-create walk-ins who
-- already had a PULSE profile, splitting their match history (and rating)
-- across two records. Names, gender, city and rating are public anyway.
-- People already in this event are listed first.
create or replace function public.host_search_players(p_tournament uuid, p_query text)
returns table (player_id text, full_name text, gender public.gender, city text, rating numeric,
               levels jsonb, has_account boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  q text := btrim(coalesce(p_query, ''));
begin
  perform public.require_host_of(p_tournament, true);
  if char_length(q) < 2 then return; end if;
  return query
  select p.id, p.full_name, p.gender, p.city, cr.rating,
         (select jsonb_object_agg(l.division, l.level) from public.player_levels l where l.player_id = p.id),
         p.user_id is not null
  from public.players p
  left join public.current_ratings cr on cr.player_id = p.id
  where p.merged_into is null and p.removed_at is null
    and (p.full_name ilike '%' || q || '%' or p.id ilike q || '%'
         or p.aliases::text ilike '%' || q || '%')
  order by exists (select 1 from public.entry_players ep join public.entries e on e.id = ep.entry_id
                   where ep.player_id = p.id and ep.active and e.tournament_id = p_tournament) desc,
           extensions.similarity(p.full_name, q) desc, p.full_name
  limit 20;
end
$$;

-- ── grant a scorer matches and/or courts ────────────────────────────────
drop function public.grant_scorer(uuid, text, uuid[]);
create function public.grant_scorer(p_tournament uuid, p_email text, p_match_ids uuid[] default '{}',
                                    p_courts text[] default '{}')
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  em extensions.citext := lower(btrim(p_email));
  cs text[] := coalesce((select array_agg(distinct btrim(c)) from unnest(coalesce(p_courts, '{}')) c
                         where btrim(c) <> ''), '{}');
begin
  perform public.require_host_of(p_tournament);
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'That doesn''t look like an email address.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_match_ids, '{}')) mid
             where not exists (select 1 from public.matches where id = mid and tournament_id = p_tournament)) then
    raise exception 'Some of those matches aren''t in this tournament.' using errcode = 'P0001';
  end if;
  insert into public.tournament_scorers (tournament_id, email, match_ids, courts, granted_by)
  values (p_tournament, em, coalesce(p_match_ids, '{}'), cs, auth.uid())
  on conflict (tournament_id, email) do update
    set match_ids = excluded.match_ids, courts = excluded.courts, granted_by = excluded.granted_by, granted_at = now();
  perform public.write_audit('grant_scorer',
    jsonb_build_object('tournament', p_tournament, 'email', em, 'matches', coalesce(p_match_ids, '{}'), 'courts', cs), '');
end
$$;
revoke execute on function public.grant_scorer(uuid, text, uuid[], text[]) from public, anon;

-- ── matches the draw creates later get a court ──────────────────────────
-- Semi-finals, finals and knockout rounds after a group stage are created
-- when earlier results come in. They used to have no court, so court scorers
-- never saw them and they fell off the match-day court view. Now each one
-- goes to the event court with the fewest matches still to play (ties: the
-- court order the host set). The host can still move it.
create or replace function public.create_entry_match(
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
  ct text;
begin
  select * into d from public.draws where id = p_draw;
  select * into t from public.tournaments where id = d.tournament_id;
  select array_agg(player_id order by player_id) into pa from public.entry_players where entry_id = p_entry_a and active;
  select array_agg(player_id order by player_id) into pb from public.entry_players where entry_id = p_entry_b and active;
  if coalesce(array_length(pa, 1), 0) <> 2 or coalesce(array_length(pb, 1), 0) <> 2 then
    raise exception 'A team in this match no longer has two players. Replace the player first.' using errcode = 'P0001';
  end if;
  select c.name into ct
    from public.tournament_courts c
   where c.tournament_id = d.tournament_id
   order by (select count(*) from public.matches m
              where m.tournament_id = d.tournament_id and m.court = c.name and m.status in ('scheduled', 'live')),
            c.sort, c.name
   limit 1;
  insert into public.matches (tournament_id, category_id, stage, round_label, played_on, entry_a, entry_b,
                              a1, a2, b1, b2, draw_id, group_label, draw_round, bracket_node, court)
  values (d.tournament_id, d.category_id, p_stage, p_round_label, t.starts_on, p_entry_a, p_entry_b,
          pa[1], pa[2], pb[1], pb[2], p_draw, p_group, p_draw_round, p_node, coalesce(ct, ''))
  returning id into m_id;
  if p_node is not null then update public.bracket_nodes set match_id = m_id where id = p_node; end if;
  return m_id;
end
$$;
revoke execute on function public.create_entry_match(uuid, uuid, uuid, public.match_stage, text, text, int, uuid)
  from public, anon, authenticated;

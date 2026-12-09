-- Live scoring v2: built for thousands of viewers and real venues.
--
--   * ONE write per tap. The score lives on the match row (matches.sets); the
--     old match_sets table (delete + re-insert per tap, ~5 writes) is gone.
--   * Viewers are PUSHED the new score (Realtime Broadcast from the database).
--     They never re-query the database when a point is scored.
--   * Every change is a score_event with a client-generated id: a tap replayed
--     after a signal drop is applied once, never twice. Undo restores the
--     state before the last change.
--   * Two devices on one match can't silently overwrite each other: a tap
--     based on a score another device has since changed is rejected (PT409)
--     and the device shows the latest score instead.
--   * Scores are validated for the category's format (no 9-0 sets).
--   * Walkover / retirement are explicit results, not fake scores.
--   * Scorer: a helper (volunteer, referee) a host lets score their event.

-- ── scoring formats ──────────────────────────────────────────────────────
--   bo3      best of 3 sets to 6 (tie-break at 6-6, recorded 7-6)
--   bo3_stb  two sets to 6, third set is a super tie-break to 10 (win by 2)
--   one_set  a single set to 6
--   pro_set  a single set to 9 (tie-break at 8-8, recorded 9-8)
--   timed    free scoring (Americano, timed rounds): any games, no structure
alter table public.tournament_categories
  add column scoring text not null default 'bo3'
  check (scoring in ('bo3', 'bo3_stb', 'one_set', 'pro_set', 'timed'));

-- ── the score lives on the match ─────────────────────────────────────────
alter table public.matches
  add column sets jsonb not null default '[]'
    check (jsonb_typeof(sets) = 'array'),
  add column version int not null default 0,                 -- bumps on every score change
  add column result text not null default 'played'
    check (result in ('played', 'walkover', 'retired', 'cancelled')),
  add column winner char(1) check (winner in ('a', 'b')),
  add column result_note text,
  add column score_updated_at timestamptz,
  add column score_updated_by uuid references auth.users (id);

update public.matches m
   set sets = coalesce((select jsonb_agg(jsonb_build_array(s.games_a, s.games_b) order by s.set_no)
                        from public.match_sets s where s.match_id = m.id), '[]');

drop trigger match_sets_sync on public.match_sets;
drop function public.sync_match_games();
drop table public.match_sets;                    -- also leaves the realtime publication

-- Viewers get scores by broadcast now; row-change streaming re-ran RLS per
-- viewer per change and made every phone re-query.
alter publication supabase_realtime drop table public.matches;

-- ── validation ───────────────────────────────────────────────────────────
create function public.sets_to_win(p_scoring text)
returns int language sql immutable as $$
  select case p_scoring when 'bo3' then 2 when 'bo3_stb' then 2 else 1 end
$$;

-- Is set number p_idx (0-based) with score a-b complete under this format?
create function public.set_complete(p_scoring text, p_idx int, a int, b int)
returns boolean language sql immutable as $$
  select case
    when p_scoring = 'timed' then false
    when p_scoring = 'bo3_stb' and p_idx = 2 then greatest(a, b) >= 10 and abs(a - b) >= 2
    when p_scoring = 'pro_set' then (greatest(a, b) = 9 and abs(a - b) >= 2) or greatest(a, b) = 10
                                    or (greatest(a, b) = 9 and least(a, b) = 8)
    else (greatest(a, b) = 6 and abs(a - b) >= 2) or greatest(a, b) = 7
  end
$$;

-- Why this score is impossible for the format (null = fine). p_final also
-- requires the match to be decided.
create function public.score_problem(p_sets jsonb, p_scoring text, p_final boolean)
returns text
language plpgsql stable as $$
declare
  n int := jsonb_array_length(p_sets);
  need int := public.sets_to_win(p_scoring);
  max_sets int := case when p_scoring in ('bo3', 'bo3_stb') then 3 else 1 end;
  a int; b int; hi int; lo int; wa int := 0; wb int := 0;
begin
  if n > max_sets then
    return format('This format has at most %s set(s).', max_sets);
  end if;
  for i in 0 .. n - 1 loop
    begin
      a := (p_sets -> i ->> 0)::int;
      b := (p_sets -> i ->> 1)::int;
    exception when others then
      return 'Scores must be whole numbers.';
    end;
    if a is null or b is null or a < 0 or b < 0 then return 'Scores must be whole numbers.'; end if;
    if wa >= need or wb >= need then return 'The match was already decided before this set.'; end if;
    hi := greatest(a, b); lo := least(a, b);

    if p_scoring = 'timed' then
      if hi > 99 then return 'That score is too high.'; end if;
    elsif p_scoring = 'bo3_stb' and i = 2 then
      if hi > 10 and hi - lo <> 2 then
        return format('Super tie-break %s-%s isn''t possible: past 10 it ends at a 2-point lead.', a, b);
      end if;
    elsif p_scoring = 'pro_set' then
      if hi > 10 or (hi = 10 and lo <> 8 and lo <> 9) or (hi = 10 and lo = 9) then
        return format('%s-%s isn''t a possible pro-set score.', a, b);
      end if;
    else
      if hi > 7 or (hi = 7 and lo not in (5, 6)) then
        return format('%s-%s isn''t a possible set score (sets end 6-x with a 2-game lead, 7-5 or 7-6).', a, b);
      end if;
    end if;

    if public.set_complete(p_scoring, i, a, b) then
      if a > b then wa := wa + 1; else wb := wb + 1; end if;
    elsif i < n - 1 then
      return format('Set %s isn''t finished, but a later set has a score.', i + 1);
    end if;
  end loop;

  if p_final then
    if n = 0 then return 'Enter the score before finishing the match.'; end if;
    if p_scoring = 'timed' then return null; end if;
    if wa < need and wb < need then
      return 'The match isn''t decided yet. Finish the sets, or record a retirement or walkover.';
    end if;
  end if;
  return null;
end
$$;

-- Winner from the sets (null while undecided; null for a level timed match).
create function public.score_winner(p_sets jsonb, p_scoring text)
returns char(1)
language plpgsql immutable as $$
declare
  a int; b int; wa int := 0; wb int := 0; ga int := 0; gb int := 0;
begin
  for i in 0 .. jsonb_array_length(p_sets) - 1 loop
    a := (p_sets -> i ->> 0)::int; b := (p_sets -> i ->> 1)::int;
    ga := ga + a; gb := gb + b;
    if public.set_complete(p_scoring, i, a, b) then
      if a > b then wa := wa + 1; else wb := wb + 1; end if;
    end if;
  end loop;
  if p_scoring = 'timed' then
    return case when ga > gb then 'a' when gb > ga then 'b' end;
  end if;
  return case when wa >= public.sets_to_win(p_scoring) then 'a'
              when wb >= public.sets_to_win(p_scoring) then 'b' end;
end
$$;

-- Keep games_a/b (what the rating engine reads: games, not sets) and the
-- winner in step with the sets, inside the same row write.
create function public.match_derive()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  sc text;
  a int; b int; ga int := 0; gb int := 0;
begin
  select scoring into sc from public.tournament_categories where id = new.category_id;
  for i in 0 .. jsonb_array_length(new.sets) - 1 loop
    a := (new.sets -> i ->> 0)::int; b := (new.sets -> i ->> 1)::int;
    if sc = 'bo3_stb' and i = 2 then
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
$$;
create trigger matches_derive before insert or update of sets, status, result, winner, category_id
  on public.matches for each row execute function public.match_derive();

update public.matches set sets = sets;    -- fill games/winner for existing rows

-- ── push scores to viewers ───────────────────────────────────────────────
-- Topics (public, read-only for viewers):
--   match:<id>          one match, for its own page and the scorer
--   tournament:<id>     every match of an event (draw, courts, results)
--   live                anything going live / leaving live (home page)
-- Drafts are never broadcast.
create function public.broadcast_match()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  r public.matches := case when tg_op = 'DELETE' then old else new end;
  t_status public.tournament_status;
  msg jsonb;
begin
  if tg_op = 'UPDATE' and new.sets = old.sets and new.status = old.status and new.live_state = old.live_state
     and new.result = old.result and new.court = old.court and new.scheduled_at is not distinct from old.scheduled_at
     and new.video_url is not distinct from old.video_url and new.a1 = old.a1 and new.a2 = old.a2
     and new.b1 = old.b1 and new.b2 = old.b2 then
    return null;                                -- nothing a viewer can see changed
  end if;
  select status into t_status from public.tournaments where id = r.tournament_id;
  if t_status is null or t_status = 'draft' then return null; end if;

  msg := jsonb_build_object(
    'op', tg_op, 'id', r.id, 'tournament_id', r.tournament_id, 'status', r.status,
    'sets', r.sets, 'games_a', r.games_a, 'games_b', r.games_b, 'live_state', r.live_state,
    'version', r.version, 'result', r.result, 'winner', r.winner, 'court', r.court,
    'round_label', r.round_label, 'scheduled_at', r.scheduled_at, 'video_url', r.video_url,
    'players', jsonb_build_array(r.a1, r.a2, r.b1, r.b2));
  perform realtime.send(msg, 'score', 'match:' || r.id::text, false);
  perform realtime.send(msg, 'score', 'tournament:' || r.tournament_id::text, false);
  if r.status = 'live' or (tg_op = 'UPDATE' and old.status = 'live') then
    perform realtime.send(msg, 'score', 'live', false);
  end if;
  return null;
exception when others then
  -- a broadcast problem must never block saving a score
  raise warning 'broadcast_match: %', sqlerrm;
  return null;
end
$$;
create trigger matches_broadcast after insert or update or delete on public.matches
  for each row execute function public.broadcast_match();

-- ── scorers ──────────────────────────────────────────────────────────────
create table public.tournament_scorers (
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  email         extensions.citext not null,
  match_ids     uuid[] not null default '{}',     -- empty = every match in the event
  granted_by    uuid references auth.users (id),
  granted_at    timestamptz not null default now(),
  primary key (tournament_id, email)
);
alter table public.tournament_scorers enable row level security;
create policy "host and scorer see scorer grants" on public.tournament_scorers
  for select using (public.hosts_tournament(tournament_id) or email = public.current_email());

-- May the caller change this match's score right now?
--   admin: always (corrections)       host: own event until submitted
--   scorer: assigned matches, only while the event is live
create function public.can_score(p_match uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin() or exists (
    select 1 from public.matches m join public.tournaments t on t.id = m.tournament_id
    where m.id = p_match
      and t.status not in ('submitted', 'cancelled')
      and (
        (t.host_user = auth.uid() and public.is_host())
        or (t.status = 'live' and exists (
              select 1 from public.tournament_scorers s
              where s.tournament_id = t.id and s.email = public.current_email()
                and (cardinality(s.match_ids) = 0 or m.id = any (s.match_ids))))
      ))
$$;

create function public.grant_scorer(p_tournament uuid, p_email text, p_match_ids uuid[] default '{}')
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  em extensions.citext := lower(btrim(p_email));
begin
  perform public.require_host_of(p_tournament);
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'That doesn''t look like an email address.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_match_ids, '{}')) mid
             where not exists (select 1 from public.matches where id = mid and tournament_id = p_tournament)) then
    raise exception 'Some of those matches aren''t in this tournament.' using errcode = 'P0001';
  end if;
  insert into public.tournament_scorers (tournament_id, email, match_ids, granted_by)
  values (p_tournament, em, coalesce(p_match_ids, '{}'), auth.uid())
  on conflict (tournament_id, email) do update set match_ids = excluded.match_ids, granted_by = excluded.granted_by, granted_at = now();
  perform public.write_audit('grant_scorer', jsonb_build_object('tournament', p_tournament, 'email', em), '');
end
$$;

create function public.revoke_scorer(p_tournament uuid, p_email text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_host_of(p_tournament, true);
  delete from public.tournament_scorers where tournament_id = p_tournament and email = lower(btrim(p_email));
end
$$;

-- ── the score log ────────────────────────────────────────────────────────
create table public.score_events (
  id            bigint generated always as identity primary key,
  match_id      uuid not null references public.matches (id) on delete cascade,
  client_id     uuid not null,             -- generated on the device, per tap
  device_id     uuid,                      -- which phone (conflict detection)
  actor         uuid references auth.users (id),
  actor_email   extensions.citext,
  kind          text not null,
  payload       jsonb not null default '{}',
  before        jsonb not null,            -- {sets, live_state, status, version}
  after_version int not null,
  undone        boolean not null default false,
  at            timestamptz not null default now(),
  unique (match_id, client_id)
);
create index score_events_match on public.score_events (match_id, id desc);
alter table public.score_events enable row level security;
create policy "host and admin read score log" on public.score_events
  for select using (exists (select 1 from public.matches m where m.id = match_id and public.hosts_tournament(m.tournament_id)));

create function public.match_state(m public.matches)
returns jsonb language sql stable as $$
  select jsonb_build_object('id', m.id, 'status', m.status, 'sets', m.sets, 'live_state', m.live_state,
                            'version', m.version, 'result', m.result, 'winner', m.winner,
                            'games_a', m.games_a, 'games_b', m.games_b)
$$;

-- THE scoring call. p_op is one of:
--   {type:'start'} {type:'game', side:'a'|'b'} {type:'new_set'} {type:'points', points:'30-15'}
--   {type:'serve', side} {type:'undo'} {type:'finish'} {type:'reopen'}
--   {type:'set_score', sets:[[6,4],[2,1]]}             (manual correction)
-- Optional on any op: expected_version, device_id (sent by the scoring screen).
-- Returns the match state after the change.
create function public.apply_score(p_match uuid, p_client_id uuid, p_op jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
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
  if m.result in ('walkover', 'cancelled') and k <> 'reopen' then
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

  select scoring into sc from public.tournament_categories where id = m.category_id;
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

  why := public.score_problem(s, sc, final or st = 'final');
  if why is not null then raise exception '%', why using errcode = 'P0001'; end if;

  insert into public.score_events (match_id, client_id, device_id, actor, actor_email, kind, payload, before, after_version)
  values (p_match, p_client_id, dev, auth.uid(), public.current_email(), k, p_op,
          jsonb_build_object('sets', m.sets, 'live_state', m.live_state, 'status', m.status, 'version', m.version),
          m.version + 1);

  update public.matches
     set sets = s, live_state = ls, status = st, version = version + 1,
         started_at = coalesce(started_at, case when st in ('live', 'final') then now() end),
         finished_at = case when st = 'final' then coalesce(finished_at, now()) end,
         score_updated_at = now(), score_updated_by = auth.uid()
   where id = p_match
  returning * into m;
  return public.match_state(m);
end
$$;

-- Walkover / retirement / cancelled match: explicit results.
--   walkover   winner given, no games played: NOT rated
--   retired    p_winner is the side that did NOT retire; games so far ARE rated
--   cancelled  never played (both teams out, weather): no winner, not rated
create function public.set_match_result(p_match uuid, p_result text, p_winner char(1), p_reason text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  m public.matches;
  host boolean;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;
  host := public.hosts_tournament(m.tournament_id);
  if not (host or (p_result = 'retired' and public.can_score(p_match))) then
    raise exception 'Only the host can record this result.' using errcode = '42501';
  end if;
  if not public.is_admin() and exists (select 1 from public.tournaments where id = m.tournament_id and status in ('submitted', 'cancelled')) then
    raise exception 'Results are locked. Ask an admin for corrections.' using errcode = '42501';
  end if;
  if p_result not in ('walkover', 'retired', 'cancelled') then
    raise exception 'Result must be walkover, retired or cancelled.' using errcode = '22023';
  end if;
  if p_result in ('walkover', 'retired') and p_winner not in ('a', 'b') then
    raise exception 'Say which side wins.' using errcode = '22023';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Please give a reason (e.g. "team didn''t arrive", "injury").' using errcode = '22023';
  end if;

  insert into public.score_events (match_id, client_id, actor, actor_email, kind, payload, before, after_version)
  values (p_match, gen_random_uuid(), auth.uid(), public.current_email(), p_result,
          jsonb_build_object('winner', p_winner, 'reason', p_reason),
          jsonb_build_object('sets', m.sets, 'live_state', m.live_state, 'status', m.status, 'version', m.version),
          m.version + 1);
  update public.matches
     set result = p_result,
         winner = case when p_result = 'cancelled' then null else p_winner end,
         result_note = p_reason,
         status = 'final', live_state = '{}', version = version + 1,
         finished_at = now(), score_updated_at = now(), score_updated_by = auth.uid()
   where id = p_match
  returning * into m;
  perform public.write_audit('match_' || p_result, jsonb_build_object('match', p_match, 'winner', p_winner), p_reason);
  return public.match_state(m);
end
$$;

-- ── older entry points, rebuilt on the new model ────────────────────────
-- update_live_score: whole-score save (kept for compatibility); one write.
create or replace function public.update_live_score(
  p_match uuid, p_sets jsonb, p_status public.match_status default null, p_live jsonb default null)
returns void
language plpgsql security definer set search_path = ''
as $$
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
  select scoring into sc from public.tournament_categories where id = m.category_id;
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
$$;

create or replace function public.admin_edit_score(p_match uuid, p_sets jsonb, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m public.matches;
  sc text;
  why text;
begin
  perform public.require_admin_reason(p_reason);
  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;
  select scoring into sc from public.tournament_categories where id = m.category_id;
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
$$;

-- ── what the engine sees: walkovers and cancelled matches carry no games ─
create or replace view public.rating_matches_v
with (security_invoker = true) as
with resolved as (
  select m.id, m.tournament_id, m.played_on, m.stage, c.level,
         public.resolve_player(m.a1) as a1, public.resolve_player(m.a2) as a2,
         public.resolve_player(m.b1) as b1, public.resolve_player(m.b2) as b2,
         m.games_a, m.games_b
  from public.matches m
  join public.tournaments t on t.id = m.tournament_id
  join public.tournament_categories c on c.id = m.category_id
  where t.recognised and m.status = 'final' and m.result in ('played', 'retired')
)
select id, tournament_id, played_on,
       case level when 'beginner' then 'Beginner'
                  when 'medium'   then 'Intermediate'
                  else 'Advanced' end as category,
       stage::text as stage, a1, a2, b1, b2,
       case when stage = 'supertiebreak' then (games_a > games_b)::int else games_a end as games_a,
       case when stage = 'supertiebreak' then (games_b > games_a)::int else games_b end as games_b
from resolved
where a1 <> a2 and a1 <> b1 and a1 <> b2 and a2 <> b1 and a2 <> b2 and b1 <> b2
  and games_a + games_b > 0;

-- ── whoami knows about scorers ───────────────────────────────────────────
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
    'is_scorer', exists (select 1 from public.tournament_scorers s
                         join public.tournaments t on t.id = s.tournament_id
                         where s.email = public.current_email() and t.status in ('closed', 'live')))
$$;

-- ── permissions ──────────────────────────────────────────────────────────
revoke insert, update, delete, truncate on public.tournament_scorers, public.score_events from anon, authenticated;
revoke execute on function public.match_derive() from public, anon, authenticated;
revoke execute on function public.broadcast_match() from public, anon, authenticated;
revoke execute on function public.apply_score(uuid, uuid, jsonb) from public, anon;
revoke execute on function public.set_match_result(uuid, text, char, text) from public, anon;
revoke execute on function public.grant_scorer(uuid, text, uuid[]) from public, anon;
revoke execute on function public.revoke_scorer(uuid, text) from public, anon;

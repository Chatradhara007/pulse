-- Hardening after the live-scoring / draws review (3 Oct 2026).
--
--   1. Live channels are PRIVATE. Before this, anyone with the public key could
--      broadcast a fake score to every viewer (public Broadcast channels accept
--      client messages). Now only the database can send; viewers can only listen.
--   2. Undo restores the whole result (walkover / retired / cancelled, winner,
--      note), not just the sets, and asks before undoing another device's change.
--   3. The bracket can no longer silently disagree with its matches: a result
--      change that would alter a round that has already started is refused with
--      a clear message, and taking a result back (undo / reopen) takes the team
--      back out of the next round if that match hasn't started.

-- ── 1. private live channels ─────────────────────────────────────────────
create or replace function public.broadcast_match()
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
     and new.b1 = old.b1 and new.b2 = old.b2 and new.winner is not distinct from old.winner then
    return null;
  end if;
  select status into t_status from public.tournaments where id = r.tournament_id;
  if t_status is null or t_status = 'draft' then return null; end if;

  msg := jsonb_build_object(
    'op', tg_op, 'id', r.id, 'tournament_id', r.tournament_id, 'status', r.status,
    'sets', r.sets, 'games_a', r.games_a, 'games_b', r.games_b, 'live_state', r.live_state,
    'version', r.version, 'result', r.result, 'winner', r.winner, 'court', r.court,
    'round_label', r.round_label, 'scheduled_at', r.scheduled_at, 'video_url', r.video_url,
    'players', jsonb_build_array(r.a1, r.a2, r.b1, r.b2));
  -- private = true: only subscribers allowed by the policies below receive it,
  -- and nobody but the database can publish on these topics
  perform realtime.send(msg, 'score', 'match:' || r.id::text, true);
  perform realtime.send(msg, 'score', 'tournament:' || r.tournament_id::text, true);
  if r.status = 'live' or (tg_op = 'UPDATE' and old.status = 'live') then
    perform realtime.send(msg, 'score', 'live', true);
  end if;
  return null;
exception when others then
  raise warning 'broadcast_match: %', sqlerrm;
  return null;
end
$$;
revoke execute on function public.broadcast_match() from public, anon, authenticated;

-- Everyone (signed in or not) may LISTEN on the public score topics.
-- There is deliberately NO insert policy: clients cannot send on any topic.
drop policy if exists "anyone listens to score topics" on realtime.messages;
create policy "anyone listens to score topics" on realtime.messages
  for select to anon, authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (realtime.topic() = 'live'
         or realtime.topic() ~ '^match:[0-9a-f-]{36}$'
         or realtime.topic() ~ '^tournament:[0-9a-f-]{36}$')
  );

-- ── 2. undo restores the whole result ───────────────────────────────────
-- Every logged change remembers result / winner / note as they were before it.
-- (apply_score records them itself because 'reopen' changes the row before
-- logging; the trigger covers set_match_result and update_live_score.)
create or replace function public.score_event_capture_result()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare m public.matches;
begin
  if not (new.before ? 'result') then
    select * into m from public.matches where id = new.match_id;
    new.before := new.before || jsonb_build_object('result', m.result, 'winner', m.winner, 'result_note', m.result_note);
  end if;
  return new;
end
$$;
create trigger score_events_capture_result before insert on public.score_events
  for each row execute function public.score_event_capture_result();
revoke execute on function public.score_event_capture_result() from public, anon, authenticated;

-- What the next undo would take back (the scoring screen shows it on the button).
create or replace function public.last_score_change(p_match uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case when public.can_score(p_match) then (
    select jsonb_build_object('kind', e.kind, 'by', e.actor_email, 'device_id', e.device_id, 'at', e.at)
      from public.score_events e
     where e.match_id = p_match and not e.undone and e.kind <> 'undo'
     order by e.id desc limit 1)
  end
$$;
revoke execute on function public.last_score_change(uuid) from public, anon;

create or replace function public.apply_score(p_match uuid, p_client_id uuid, p_op jsonb)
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
$$;
revoke execute on function public.apply_score(uuid, uuid, jsonb) from public, anon;

-- ── 3. the bracket never silently disagrees with its matches ────────────
create or replace function public.ko_match_started(p_match uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.matches
                 where id = p_match and status <> 'voided'
                   and (status <> 'scheduled' or jsonb_array_length(sets) > 0))
$$;

create or replace function public.bracket_advance(p_node uuid, p_winner uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  n public.bracket_nodes;
  nx public.bracket_nodes;
  slot_now uuid;
begin
  select * into n from public.bracket_nodes where id = p_node for update;
  select * into nx from public.bracket_nodes
   where draw_id = n.draw_id and round = n.round + 1 and idx = n.idx / 2 for update;
  update public.bracket_nodes set winner_entry = p_winner where id = p_node;
  if nx.id is null then return; end if;                        -- that was the final

  slot_now := case when n.idx % 2 = 0 then nx.entry_a else nx.entry_b end;
  if slot_now is not distinct from p_winner then return; end if;   -- same team goes through: nothing to do

  if nx.match_id is not null and public.ko_match_started(nx.match_id) then
    raise exception 'This changes who plays "%", which has already started. Void that match first (admin), then correct this result.', nx.label
      using errcode = 'P0001';
  end if;
  if nx.match_id is not null then
    delete from public.matches where id = nx.match_id;
    update public.bracket_nodes set match_id = null where id = nx.id;
  end if;
  -- the old team may have moved on further (only possible via unplayed matches): clear the path
  perform public.bracket_retract(nx.id);

  if n.idx % 2 = 0 then update public.bracket_nodes set entry_a = p_winner where id = nx.id;
  else update public.bracket_nodes set entry_b = p_winner where id = nx.id; end if;
  select * into nx from public.bracket_nodes where id = nx.id;
  if nx.entry_a is not null and nx.entry_b is not null then
    perform public.create_entry_match(nx.draw_id, nx.entry_a, nx.entry_b, 'knockout', nx.label, null, nx.round, nx.id);
  end if;
end
$$;

-- Take node p_node's winner back out of the rounds after it (undo / reopen).
-- Refuses if a later match involving that path has already started.
create or replace function public.bracket_retract(p_node uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  n public.bracket_nodes;
  nx public.bracket_nodes;
begin
  select * into n from public.bracket_nodes where id = p_node for update;
  if n.winner_entry is null then return; end if;
  select * into nx from public.bracket_nodes
   where draw_id = n.draw_id and round = n.round + 1 and idx = n.idx / 2 for update;
  update public.bracket_nodes set winner_entry = null where id = p_node;
  if nx.id is null then return; end if;
  if nx.match_id is not null and public.ko_match_started(nx.match_id) then
    raise exception '"%" has already started with this team in it. Void that match first (admin), then change this result.', nx.label
      using errcode = 'P0001';
  end if;
  perform public.bracket_retract(nx.id);
  if nx.match_id is not null then
    delete from public.matches where id = nx.match_id;
  end if;
  update public.bracket_nodes
     set match_id = null,
         entry_a = case when n.idx % 2 = 0 then null else entry_a end,
         entry_b = case when n.idx % 2 = 1 then null else entry_b end
   where id = nx.id;
end
$$;

-- Group results changing after the knockout started: refuse if the change
-- would alter who qualified; allow it (and do nothing) if it wouldn't.
create or replace function public.draw_fill_from_groups(p_draw uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d public.draws;
  changed boolean;
begin
  select * into d from public.draws where id = p_draw;
  if d.format <> 'groups_knockout' then return; end if;
  if exists (select 1 from public.matches where draw_id = p_draw and stage = 'group' and status <> 'final') then
    return;                                                  -- groups still playing
  end if;
  if exists (select 1 from public.matches m join public.bracket_nodes n on n.match_id = m.id
             where n.draw_id = p_draw and public.ko_match_started(m.id)) then
    select exists (
      select 1 from public.bracket_nodes n
       where n.draw_id = p_draw and n.round = 1
         and (n.entry_a is distinct from (select s.entry_id from public.group_standings(p_draw) s where s.group_label || s.rank = n.source_a)
           or n.entry_b is distinct from (select s.entry_id from public.group_standings(p_draw) s where s.group_label || s.rank = n.source_b)))
      into changed;
    if changed then
      raise exception 'This changes who qualified from the groups, but the knockout has already started. Void the affected knockout matches first (admin), then correct this result.'
        using errcode = 'P0001';
    end if;
    return;
  end if;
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

-- Results drive the draw, in both directions now.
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
  elsif old.status = 'final' and new.status <> 'final' and new.bracket_node is not null then
    -- result taken back (undo / reopen): the team comes back out of the next round
    perform public.bracket_retract(new.bracket_node);
  end if;
  return null;
end
$$;

revoke execute on function public.bracket_advance(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.bracket_retract(uuid) from public, anon, authenticated;
revoke execute on function public.ko_match_started(uuid) from public, anon, authenticated;
revoke execute on function public.draw_fill_from_groups(uuid) from public, anon, authenticated;
revoke execute on function public.on_match_result() from public, anon, authenticated;

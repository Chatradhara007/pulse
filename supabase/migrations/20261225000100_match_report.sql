-- Match report: consent, analysis jobs, clips, and who may see what.
--
-- Rules, enforced here and not in the website:
--   * A player's video stats exist only while that player agrees (video_ok).
--   * A clip shows all four players, so clips exist only while all four agree.
--   * Stats and clips are for the four players and the event's host. Anyone else sees
--     only the stats of players who chose to make theirs public.
--   * Withdrawing consent deletes the player's stats and every clip they are in.
-- Nothing here touches ratings: those come from game results only.

-- ════ 1. consent ════════════════════════════════════════════════════════
-- Age and guardian details are private. public.players is readable by everyone, so
-- they can't live there.
create table public.player_video_terms (
  player_id     text primary key references public.players (id) on delete cascade,
  is_minor      boolean not null,
  guardian_name text check (guardian_name is null or char_length(btrim(guardian_name)) between 2 and 80),
  agreed_at     timestamptz not null default now()
);
alter table public.player_video_terms enable row level security;
create policy "own video terms" on public.player_video_terms for select
  using (player_id = public.current_player_id());
revoke insert, update, delete, truncate on public.player_video_terms from anon, authenticated;
revoke all on public.player_video_terms from anon;

-- May this player's video stats exist? No answer about age = no.
create function public.video_ok(p_player text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.players p join public.player_video_terms t on t.player_id = p.id
     where p.id = public.resolve_player(p_player) and p.video_consent
       and (not t.is_minor or t.guardian_name is not null))
$$;
revoke execute on function public.video_ok(text) from public, anon, authenticated;

create function public.set_my_video_choice(p_consent boolean, p_is_minor boolean default null,
                                           p_guardian_name text default null, p_public boolean default false)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me text := public.current_player_id();
  guardian text := nullif(btrim(coalesce(p_guardian_name, '')), '');
begin
  if me is null then raise exception 'Please complete your profile first.' using errcode = 'P0001'; end if;
  if coalesce(p_consent, false) then
    if p_is_minor is null then
      raise exception 'Please say whether you are 18 or older.' using errcode = '22023';
    end if;
    if p_is_minor and guardian is null then
      raise exception 'A parent or guardian must agree for players under 18.' using errcode = '22023';
    end if;
    insert into public.player_video_terms (player_id, is_minor, guardian_name)
    values (me, p_is_minor, case when p_is_minor then guardian end)
    on conflict (player_id) do update
      set is_minor = excluded.is_minor, guardian_name = excluded.guardian_name, agreed_at = now();
  else
    delete from public.player_video_terms where player_id = me;
  end if;
  -- guardian consent stays in the private table: players.guardian_consent would tell everyone who is a minor
  perform public.set_my_video_consent(coalesce(p_consent, false),
    coalesce(p_public, false) and not coalesce(p_is_minor, false), false);
end
$$;
revoke execute on function public.set_my_video_choice(boolean, boolean, text, boolean) from public, anon;
grant execute on function public.set_my_video_choice(boolean, boolean, text, boolean) to authenticated;

-- ════ 2. clips and files ════════════════════════════════════════════════
create table public.match_clips (
  id             uuid primary key default gen_random_uuid(),
  match_id       uuid not null references public.matches (id) on delete cascade,
  rally_id       int not null check (rally_id >= 0),
  set_no         int not null check (set_no >= 1),
  game_no        int not null check (game_no >= 1),
  games          int[] not null check (cardinality(games) = 2),
  point_score    text not null,
  server         char(1) check (server in ('A', 'B')),
  winner         char(1) not null check (winner in ('A', 'B')),
  leverage       text not null default 'none'
                 check (leverage in ('golden_point', 'break_point', 'tiebreak', '30_40', 'none')),
  won_set        boolean not null default false,
  won_match      boolean not null default false,
  duration_s     numeric(6, 2) not null check (duration_s > 0),
  highlight_rank int check (highlight_rank >= 1),
  storage_path   text not null unique,
  unique (match_id, rally_id)
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('match-clips', 'match-clips', false, 52428800, '{video/mp4}')
on conflict (id) do nothing;

-- Files the worker must delete from storage. The database can't delete them itself, but a
-- file without a match_clips row can no longer be opened by anyone.
create table public.vision_trash (
  storage_path text primary key,
  created_at   timestamptz not null default now()
);
alter table public.vision_trash enable row level security;   -- no policies: worker only
revoke all on public.vision_trash from anon, authenticated;

create function public.trash_clip_file()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.vision_trash (storage_path) values (old.storage_path) on conflict do nothing;
  return old;
end
$$;
revoke execute on function public.trash_clip_file() from public, anon, authenticated;
create trigger match_clips_trash after delete on public.match_clips
  for each row execute function public.trash_clip_file();

-- The player in one place of a match ("a1", "a2", "b1", "b2").
create function public.match_slot_player(m public.matches, p_slot text)
returns text language sql stable security definer set search_path = '' as $$
  select public.resolve_player(case p_slot when 'a1' then m.a1 when 'a2' then m.a2 when 'b1' then m.b1 when 'b2' then m.b2 end)
$$;
revoke execute on function public.match_slot_player(public.matches, text) from public, anon, authenticated;

create function public.match_all_video_ok(m public.matches)
returns boolean language sql stable security definer set search_path = '' as $$
  select m.a2 is not null and m.b2 is not null
     and public.video_ok(m.a1) and public.video_ok(m.a2) and public.video_ok(m.b1) and public.video_ok(m.b2)
$$;
revoke execute on function public.match_all_video_ok(public.matches) from public, anon, authenticated;

create function public.in_match(m public.matches)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_player_id() in (
    public.resolve_player(m.a1), public.resolve_player(m.a2), public.resolve_player(m.b1), public.resolve_player(m.b2)), false)
$$;
revoke execute on function public.in_match(public.matches) from public, anon, authenticated;

create function public.can_see_clips(p_match uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.matches m where m.id = p_match and m.status <> 'voided'
                   and (public.in_match(m) or public.hosts_tournament(m.tournament_id))
                   and public.match_all_video_ok(m))
$$;
revoke execute on function public.can_see_clips(uuid) from public, anon;
grant execute on function public.can_see_clips(uuid) to authenticated;

alter table public.match_clips enable row level security;
create policy "clips for the players and host, if all four agreed" on public.match_clips
  for select to authenticated using (public.can_see_clips(match_id));
revoke all on public.match_clips from anon;
revoke insert, update, delete, truncate on public.match_clips from authenticated;

-- match_clips' own policy applies inside this one
create policy "clip files follow match_clips" on storage.objects
  for select to authenticated
  using (bucket_id = 'match-clips' and exists (select 1 from public.match_clips c where c.storage_path = name));

-- ════ 3. the analysis is no longer public ═══════════════════════════════
drop policy "analysis is public with its match" on public.match_analysis;
create policy "admins read raw analysis" on public.match_analysis for select using (public.is_admin());

-- Keep only what players agreed to: their own numbers, and pair numbers when both agreed.
create function public.consented_analysis(m public.matches, p_analysis jsonb)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select p_analysis
    || jsonb_build_object('players', coalesce((
         select jsonb_object_agg(e.key, e.value - 'name')
           from jsonb_each(p_analysis -> 'players') e
          where public.video_ok(public.match_slot_player(m, e.value ->> 'slot'))), '{}'::jsonb))
    || jsonb_build_object('teams', coalesce((
         select jsonb_object_agg(e.key, e.value - 'name')
           from jsonb_each(case when jsonb_typeof(p_analysis -> 'teams') = 'object' then p_analysis -> 'teams' else '{}'::jsonb end) e
          where public.video_ok(public.match_slot_player(m, lower(e.key) || '1'))
            and public.video_ok(public.match_slot_player(m, lower(e.key) || '2'))), '{}'::jsonb))
$$;
revoke execute on function public.consented_analysis(public.matches, jsonb) from public, anon, authenticated;

create or replace function public.upload_match_analysis(p_match uuid, p_analysis jsonb, p_video_url text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m public.matches;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;
  if coalesce(auth.role(), '') <> 'service_role' and not public.hosts_tournament(m.tournament_id) then
    raise exception 'Only this tournament''s host or an admin can add video analysis.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_analysis) <> 'object' or p_analysis ->> 'version' is null or jsonb_typeof(p_analysis -> 'players') <> 'object' then
    raise exception 'This is not a pulse-vision analysis.json.' using errcode = '22023';
  end if;
  if p_analysis ->> 'match_id' is not null and p_analysis ->> 'match_id' <> p_match::text then
    raise exception 'This analysis was made for a different match (%).', p_analysis ->> 'match_id' using errcode = '22023';
  end if;
  insert into public.match_analysis (match_id, version, analysis, video_url, created_by)
  values (p_match, p_analysis ->> 'version', public.consented_analysis(m, p_analysis), nullif(btrim(p_video_url), ''), auth.uid())
  on conflict (match_id) do update
    set version = excluded.version, analysis = excluded.analysis,
        video_url = coalesce(excluded.video_url, public.match_analysis.video_url), updated_at = now();
  perform public.write_audit('upload_match_analysis', jsonb_build_object('match', p_match, 'version', p_analysis ->> 'version'), '');
end
$$;

-- Withdrawing consent (from any screen) deletes, it doesn't just hide.
create function public.purge_player_video()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  m public.matches;
begin
  for m in
    select x.* from public.matches x
     where new.id in (public.resolve_player(x.a1), public.resolve_player(x.a2), public.resolve_player(x.b1), public.resolve_player(x.b2))
       and (exists (select 1 from public.match_analysis a where a.match_id = x.id)
            or exists (select 1 from public.match_clips c where c.match_id = x.id))
  loop
    update public.match_analysis set analysis = public.consented_analysis(m, analysis), updated_at = now() where match_id = m.id;
    delete from public.match_clips where match_id = m.id;
  end loop;
  return null;
end
$$;
revoke execute on function public.purge_player_video() from public, anon, authenticated;
create trigger players_video_withdrawn after update of video_consent on public.players
  for each row when (old.video_consent and not new.video_consent) execute function public.purge_player_video();

-- ════ 4. jobs ═══════════════════════════════════════════════════════════
create table public.vision_jobs (
  id                uuid primary key default gen_random_uuid(),
  match_id          uuid not null unique references public.matches (id) on delete cascade,   -- a re-run reuses the row
  status            text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  stage             text not null default '',
  error             text,
  near_team         char(1) not null check (near_team in ('A', 'B')),
  first_point_end_s numeric check (first_point_end_s >= 0),
  attempts          int not null default 0,
  worker            text,
  version           text,
  requested_by      uuid references auth.users (id) on delete set null,
  requested_at      timestamptz not null default now(),
  heartbeat_at      timestamptz,
  finished_at       timestamptz
);
create index vision_jobs_open on public.vision_jobs (requested_at) where status in ('queued', 'running');
alter table public.vision_jobs enable row level security;
create policy "host sees video jobs" on public.vision_jobs for select to authenticated
  using (exists (select 1 from public.matches m where m.id = match_id and public.hosts_tournament(m.tournament_id)));
revoke all on public.vision_jobs from anon;
revoke insert, update, delete, truncate on public.vision_jobs from authenticated;

-- Who stands on which side of each pair. The sides entered for this match win over the
-- players' usual sides. Null when it can't be told: guessing would swap two people's stats.
create function public.match_sides(m public.matches)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  out jsonb := '{}';
  t text; s1 text; s2 text; first_right boolean;
begin
  foreach t in array array['a', 'b'] loop
    s1 := case t when 'a' then m.a1_side else m.b1_side end;
    s2 := case t when 'a' then m.a2_side else m.b2_side end;
    if s1 is null and s2 is null then
      select p.preferred_side into s1 from public.players p where p.id = public.match_slot_player(m, t || '1');
      select p.preferred_side into s2 from public.players p where p.id = public.match_slot_player(m, t || '2');
    end if;
    first_right := case
      when (s1 = 'D' and s2 is distinct from 'D') or (s2 = 'R' and s1 is distinct from 'R') then true
      when (s1 = 'R' and s2 is distinct from 'R') or (s2 = 'D' and s1 is distinct from 'D') then false end;
    if first_right is null then return null; end if;
    out := out || jsonb_build_object(upper(t), jsonb_build_object(
      'right_slot', t || case when first_right then '1' else '2' end,
      'left_slot',  t || case when first_right then '2' else '1' end));
  end loop;
  return out;
end
$$;
revoke execute on function public.match_sides(public.matches) from public, anon, authenticated;

create function public.request_match_report(p_match uuid, p_near_team text, p_video_uri text default null,
                                            p_first_point_end_s numeric default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  m public.matches;
  court public.tournament_courts;
  sport text;
  job uuid;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(m.tournament_id, true);
  select t.sport into sport from public.tournaments t where t.id = m.tournament_id;
  if sport <> 'padel' or m.a2 is null or m.b2 is null then
    raise exception 'Match reports are for padel doubles.' using errcode = 'P0001';
  end if;
  if m.status <> 'final' or m.result not in ('played', 'retired') then
    raise exception 'Finish the match first.' using errcode = 'P0001';
  end if;
  if p_near_team is null or p_near_team not in ('A', 'B') then
    raise exception 'Say which team started nearest the camera.' using errcode = '22023';
  end if;
  if nullif(btrim(p_video_uri), '') is not null then
    update public.matches set video_uri = btrim(p_video_uri) where id = p_match returning * into m;
  end if;
  if m.video_uri is null then
    raise exception 'Add the recording first.' using errcode = 'P0001';
  end if;
  select * into court from public.tournament_courts c
   where c.tournament_id = m.tournament_id and (c.id = m.court_id or (m.court_id is null and c.name = m.court)) limit 1;
  if court.id is null or court.calibration is null then
    raise exception 'This court''s camera is not calibrated yet.' using errcode = 'P0001';
  end if;
  if public.match_sides(m) is null then
    raise exception 'Set which side each player played, so the stats go to the right person.' using errcode = 'P0001';
  end if;
  if not (public.video_ok(m.a1) or public.video_ok(m.a2) or public.video_ok(m.b1) or public.video_ok(m.b2)) then
    raise exception 'None of the players has agreed to video stats yet.' using errcode = 'P0001';
  end if;
  insert into public.vision_jobs as j (match_id, near_team, first_point_end_s, requested_by)
  values (p_match, p_near_team, p_first_point_end_s, auth.uid())
  on conflict (match_id) do update
    set status = 'queued', stage = '', error = null, near_team = excluded.near_team,
        first_point_end_s = excluded.first_point_end_s, attempts = 0, worker = null,
        requested_by = excluded.requested_by, requested_at = now(), finished_at = null
    where j.status <> 'running' or j.heartbeat_at < now() - interval '15 minutes'
  returning id into job;
  if job is null then raise exception 'This match is being analysed right now.' using errcode = 'P0001'; end if;
  perform public.write_audit('request_match_report', jsonb_build_object('match', p_match), '');
  return job;
end
$$;
revoke execute on function public.request_match_report(uuid, text, text, numeric) from public, anon;
grant execute on function public.request_match_report(uuid, text, text, numeric) to authenticated;

-- The worker takes the oldest job, or one whose worker went silent. Everything it needs comes back.
create function public.claim_vision_job(p_worker text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  j public.vision_jobs;
  m public.matches;
begin
  update public.vision_jobs set status = 'failed', finished_at = now(),
         error = 'The analysis stopped three times without finishing. Check the worker''s log.'
   where status = 'running' and heartbeat_at < now() - interval '15 minutes' and attempts >= 3;
  select * into j from public.vision_jobs
   where status = 'queued' or (status = 'running' and heartbeat_at < now() - interval '15 minutes')
   order by requested_at limit 1 for update skip locked;
  if j.id is null then return null; end if;
  update public.vision_jobs
     set status = 'running', stage = 'starting', error = null, worker = p_worker, attempts = attempts + 1, heartbeat_at = now()
   where id = j.id returning * into j;
  select * into m from public.matches where id = j.match_id;
  return jsonb_build_object(
    'job_id', j.id, 'match_id', m.id, 'video_uri', m.video_uri, 'near_team', j.near_team,
    'first_point_end_s', j.first_point_end_s, 'final_sets', m.sets,
    'rules', public.scoring_rules(public.match_scoring(m.id)),
    'sides', public.match_sides(m), 'all_agreed', public.match_all_video_ok(m),
    'calibration', (select c.calibration from public.tournament_courts c
                     where c.tournament_id = m.tournament_id and (c.id = m.court_id or (m.court_id is null and c.name = m.court)) limit 1),
    'events', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', e.id, 'kind', e.kind, 'payload', e.payload, 'before', e.before, 'after_version', e.after_version,
                  'undone', e.undone, 'device_id', e.device_id, 'at', e.at) order by e.id), '[]'::jsonb)
                 from public.score_events e where e.match_id = m.id));
end
$$;

create function public.progress_vision_job(p_job uuid, p_worker text, p_stage text, p_error text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.vision_jobs
     set stage = p_stage, heartbeat_at = now(), error = left(p_error, 500),
         status = case when p_error is null then status else 'failed' end,
         finished_at = case when p_error is null then null else now() end
   where id = p_job and worker = p_worker and status = 'running';
  if not found then raise exception 'This job belongs to another worker now.' using errcode = 'P0001'; end if;
end
$$;

create or replace function public.in_app_kind(p_template text)
returns boolean language sql immutable as $$
  select p_template in ('partner_request', 'partner_declined', 'partner_unavailable', 'partner_withdrew',
                        'registration_confirmed', 'registration_waitlisted', 'waitlist_promoted',
                        'paired', 'player_replaced', 'announcement', 'match_report')
$$;

-- Everything appears at once, with consent checked again: it may have changed during the run.
create function public.finish_vision_job(p_job uuid, p_worker text, p_analysis jsonb, p_clips jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  j public.vision_jobs;
  m public.matches;
  pid text;
begin
  select * into j from public.vision_jobs where id = p_job for update;
  if j.id is null or j.status <> 'running' or j.worker is distinct from p_worker then
    raise exception 'This job belongs to another worker now.' using errcode = 'P0001';
  end if;
  select * into m from public.matches where id = j.match_id;
  -- lock the players so a consent change waits until this is saved, then cleans it up
  perform 1 from public.players p where p.id in (public.resolve_player(m.a1), public.resolve_player(m.a2),
    public.resolve_player(m.b1), public.resolve_player(m.b2)) order by p.id for share;
  perform public.upload_match_analysis(m.id, p_analysis);
  delete from public.match_clips where match_id = m.id;                        -- old files go to the trash
  if public.match_all_video_ok(m) then
    insert into public.match_clips (match_id, rally_id, set_no, game_no, games, point_score, server, winner, leverage,
                                    won_set, won_match, duration_s, highlight_rank, storage_path)
    select m.id, c.rally_id, c.set_no, c.game_no, c.games, c.point_score, c.server, c.winner, c.leverage,
           c.won_set, c.won_match, c.duration_s, c.highlight_rank, c.storage_path
      from jsonb_to_recordset(coalesce(p_clips, '[]'::jsonb)) as c(
        rally_id int, set_no int, game_no int, games int[], point_score text, server char(1), winner char(1),
        leverage text, won_set boolean, won_match boolean, duration_s numeric, highlight_rank int, storage_path text);
  else
    insert into public.vision_trash (storage_path)
    select c ->> 'storage_path' from jsonb_array_elements(coalesce(p_clips, '[]'::jsonb)) c on conflict do nothing;
  end if;
  update public.vision_jobs set status = 'done', stage = 'done', error = null, finished_at = now(),
         version = p_analysis ->> 'version' where id = j.id;
  -- tell each player once, however often the match is re-run
  foreach pid in array array[m.a1, m.a2, m.b1, m.b2] loop
    pid := public.resolve_player(pid);
    if public.video_ok(pid) and not exists (select 1 from public.notifications n where n.player_id = pid
         and n.kind = 'match_report' and n.data ->> 'match_id' = m.id::text) then
      perform public.enqueue_email(pid, 'match_report', jsonb_build_object('match_id', m.id, 'tournament_id', m.tournament_id,
        'tournament', (select t.name from public.tournaments t where t.id = m.tournament_id)));
    end if;
  end loop;
end
$$;

revoke execute on function public.claim_vision_job(text) from public, anon, authenticated;
revoke execute on function public.progress_vision_job(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.finish_vision_job(uuid, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.claim_vision_job(text) to service_role;
grant execute on function public.progress_vision_job(uuid, text, text, text) to service_role;
grant execute on function public.finish_vision_job(uuid, text, jsonb, jsonb) to service_role;
grant select, delete on public.vision_trash to service_role;

-- ════ 5. what the website reads ═════════════════════════════════════════
create function public.match_report(p_match uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  m public.matches;
  a jsonb;
  inside boolean;
  host boolean;
  shown jsonb;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null or m.status = 'voided' or not public.can_see_tournament(m.tournament_id) then return null; end if;
  select x.analysis into a from public.match_analysis x where x.match_id = p_match;
  if a is null then return null; end if;
  inside := public.in_match(m);
  host := public.hosts_tournament(m.tournament_id);
  a := public.consented_analysis(m, a);
  select coalesce(jsonb_agg(e.value || jsonb_build_object('player_id', p.id, 'name', p.full_name)
                            order by e.value ->> 'slot'), '[]'::jsonb) into shown
    from jsonb_each(a -> 'players') e
    join public.players p on p.id = public.match_slot_player(m, e.value ->> 'slot')
   where inside or host or p.dossier_public;
  if not (inside or host) and jsonb_array_length(shown) = 0 then return null; end if;
  return jsonb_build_object(
    'players', shown,
    'teams', case when inside or host then a -> 'teams' else '{}'::jsonb end,
    'rally_summary', a -> 'rally_summary', 'quality', a -> 'quality',
    'in_match', inside,
    'my_choice', case when inside then public.video_ok(public.current_player_id()) end,
    -- a number, not names: nobody should be pushed into agreeing
    'not_agreed', case when inside or host then
       (select count(*) from unnest(array[m.a1, m.a2, m.b1, m.b2]) x where not public.video_ok(x)) end);
end
$$;
revoke execute on function public.match_report(uuid) from public;
grant execute on function public.match_report(uuid) to anon, authenticated;

create function public.player_movement(p_player text)
returns table (match_id uuid, played_on date, tournament text, distance_m int, net_share numeric, minutes numeric)
language sql stable security definer set search_path = ''
as $$
  select m.id, m.played_on, t.name, (e.value ->> 'distance_m')::int, (e.value -> 'zones' ->> 'net')::numeric,
         (e.value ->> 'seen_minutes')::numeric
    from public.players p
    join public.matches m on m.status = 'final' and p.id in (public.resolve_player(m.a1), public.resolve_player(m.a2),
                                                             public.resolve_player(m.b1), public.resolve_player(m.b2))
    join public.tournaments t on t.id = m.tournament_id and public.can_see_tournament(t.id)
    join public.match_analysis a on a.match_id = m.id
    cross join lateral jsonb_each(a.analysis -> 'players') e
   where p.id = public.resolve_player(p_player) and public.video_ok(p.id)
     and (p.id = public.current_player_id() or p.dossier_public)
     and public.match_slot_player(m, e.value ->> 'slot') = p.id
     and (e.value ->> 'enough_data')::boolean
   order by m.played_on desc, m.id limit 50
$$;
revoke execute on function public.player_movement(text) from public;
grant execute on function public.player_movement(text) to anon, authenticated;

-- What pilot players open and share. One row per player, match and action.
create table public.report_usage (
  match_id  uuid not null references public.matches (id) on delete cascade,
  player_id text not null references public.players (id) on delete cascade,
  kind      text not null check (kind in ('open', 'play', 'share')),
  times     int not null default 1,
  last_at   timestamptz not null default now(),
  primary key (match_id, player_id, kind)
);
alter table public.report_usage enable row level security;
create policy "admins read report usage" on public.report_usage for select using (public.is_admin());
revoke all on public.report_usage from anon;
revoke insert, update, delete, truncate on public.report_usage from authenticated;

create function public.log_report_use(p_match uuid, p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.matches;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null or not public.in_match(m) or p_kind not in ('open', 'play', 'share') then return; end if;
  insert into public.report_usage as u (match_id, player_id, kind) values (p_match, public.current_player_id(), p_kind)
  on conflict (match_id, player_id, kind) do update set times = u.times + 1, last_at = now();
end
$$;
revoke execute on function public.log_report_use(uuid, text) from public, anon;
grant execute on function public.log_report_use(uuid, text) to authenticated;

-- M3 · Match video for the vision pipeline (build plan §5; vulnerabilities V10, V11).
--
--   video_uri              the original recording: an https link or a storage path
--                          (storage://raw/{match_id}/original.mp4). The existing
--                          video_url stays the public YouTube link for viewers.
--   video_offset_ms        video time (ms) of score-log time 0, i.e. the first
--                          serve. Set by the sync tool; the pipeline re-anchors at
--                          every game start from there.
--   court_id               which calibrated court camera filmed it.
--   point_scoring_required the scorer must tap every point on this match (not just
--                          games), so the score log can mark rally ends.

alter table public.matches
  add column video_uri               text check (video_uri is null or video_uri ~* '^(https://|storage://)'),
  add column video_offset_ms         int check (video_offset_ms is null or video_offset_ms >= 0),
  add column court_id                uuid references public.tournament_courts (id) on delete set null,
  add column point_scoring_required  boolean not null default false;
create index matches_with_video on public.matches (tournament_id) where video_uri is not null;

-- Host or admin attaches (or replaces) the recording for one of their matches.
create function public.set_match_video(p_match uuid, p_video_uri text, p_court uuid default null,
                                       p_offset_ms int default null, p_point_scoring boolean default true)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m public.matches;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(m.tournament_id, true);
  if p_court is not null and not exists (
    select 1 from public.tournament_courts c where c.id = p_court and c.tournament_id = m.tournament_id) then
    raise exception 'That court belongs to a different tournament.' using errcode = '22023';
  end if;
  update public.matches
     set video_uri = nullif(btrim(p_video_uri), ''),
         court_id = coalesce(p_court, court_id),
         video_offset_ms = coalesce(p_offset_ms, video_offset_ms),
         point_scoring_required = coalesce(p_point_scoring, point_scoring_required)
   where id = p_match;
  perform public.write_audit('set_match_video',
    jsonb_build_object('match', p_match, 'court', p_court, 'offset_ms', p_offset_ms), '');
end
$$;
revoke execute on function public.set_match_video(uuid, text, uuid, int, boolean) from public, anon;
grant execute on function public.set_match_video(uuid, text, uuid, int, boolean) to authenticated, service_role;

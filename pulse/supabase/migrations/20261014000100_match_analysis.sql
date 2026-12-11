-- Video analysis for a match (pulse-vision output).
--
-- One row per match: the analysis.json the vision pipeline writes (player
-- distance, zones, heatmaps, rallies, change of ends). Public when the match is
-- public, like scores. Written only by the match's host, an admin, or the
-- vision worker (service role). It never touches ratings: ratings come from
-- game results only.
create table public.match_analysis (
  match_id    uuid primary key references public.matches (id) on delete cascade,
  version     text not null,
  analysis    jsonb not null,
  video_url   text check (video_url is null or video_url ~* '^https://'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references auth.users (id)
);
alter table public.match_analysis enable row level security;
create policy "analysis is public with its match" on public.match_analysis
  for select using (exists (select 1 from public.matches m where m.id = match_id
                            and public.can_see_tournament(m.tournament_id)));
revoke insert, update, delete, truncate on public.match_analysis from anon, authenticated;

create function public.upload_match_analysis(p_match uuid, p_analysis jsonb, p_video_url text default null)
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
  values (p_match, p_analysis ->> 'version', p_analysis, nullif(btrim(p_video_url), ''), auth.uid())
  on conflict (match_id) do update
    set version = excluded.version, analysis = excluded.analysis,
        video_url = coalesce(excluded.video_url, public.match_analysis.video_url), updated_at = now();
  perform public.write_audit('upload_match_analysis', jsonb_build_object('match', p_match, 'version', p_analysis ->> 'version'), '');
end
$$;
revoke execute on function public.upload_match_analysis(uuid, jsonb, text) from public, anon;
grant execute on function public.upload_match_analysis(uuid, jsonb, text) to authenticated, service_role;

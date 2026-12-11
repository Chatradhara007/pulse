-- Match day: the host pushes the rest of the schedule later (or earlier) in
-- one go, e.g. "everything still to play on Court 2 is 20 minutes late".
-- Only matches that haven't started move; live and finished matches never do.
-- Single-match time changes already go through set_match_details.
create function public.shift_schedule(
  p_tournament uuid, p_minutes int, p_court text default null, p_from timestamptz default null)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  n int;
begin
  perform public.require_host_of(p_tournament);
  if p_minutes is null or p_minutes = 0 or p_minutes not between -240 and 480 then
    raise exception 'Choose a shift between -240 and 480 minutes (not 0).' using errcode = '22023';
  end if;
  update public.matches
     set scheduled_at = scheduled_at + make_interval(mins => p_minutes)
   where tournament_id = p_tournament
     and status = 'scheduled'
     and scheduled_at is not null
     and (nullif(btrim(p_court), '') is null or court = btrim(p_court))
     and (p_from is null or scheduled_at >= p_from);
  get diagnostics n = row_count;
  return n;
end
$$;

revoke execute on function public.shift_schedule(uuid, int, text, timestamptz) from public, anon;
grant execute on function public.shift_schedule(uuid, int, text, timestamptz) to authenticated;

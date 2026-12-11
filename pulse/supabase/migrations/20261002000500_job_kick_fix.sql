-- Only wake the rating job when a run was actually queued.
--
-- queue_rating_run() is "insert … on conflict do nothing": while a run is
-- already waiting, extra requests insert nothing. The old statement trigger
-- still fired an HTTP call to the Edge Function every time — hundreds of them
-- when many counted matches change at once (bulk corrections, imports).

drop trigger rating_runs_kick on public.rating_runs;

create or replace function public.on_rating_run_queued()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from new_rows) then
    perform public.tick_rating_job();
  end if;
  return null;
end
$$;

create trigger rating_runs_kick after insert on public.rating_runs
  referencing new table as new_rows
  for each statement execute function public.on_rating_run_queued();

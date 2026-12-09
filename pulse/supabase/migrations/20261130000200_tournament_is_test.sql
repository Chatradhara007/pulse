-- M2 · Test events (audit issue 4).
--
-- A test tournament stays fully usable by its host, but public pages (Home,
-- Tournaments, Leaderboard results) leave it out, and the host dashboard files it
-- under "Test events". Marking an event as a test never deletes anything.

alter table public.tournaments add column is_test boolean not null default false;
create index tournaments_public on public.tournaments (status, starts_on desc) where not is_test;

create function public.set_tournament_test(p_tournament uuid, p_is_test boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_host_of(p_tournament, true);
  update public.tournaments set is_test = coalesce(p_is_test, false) where id = p_tournament;
  perform public.write_audit('set_tournament_test',
    jsonb_build_object('tournament', p_tournament, 'is_test', coalesce(p_is_test, false)), '');
end
$$;
revoke execute on function public.set_tournament_test(uuid, boolean) from public, anon;
grant execute on function public.set_tournament_test(uuid, boolean) to authenticated;

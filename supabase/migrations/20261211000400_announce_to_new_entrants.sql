-- Announcements can also reach players who register after they were sent.
-- include_new (the host's toggle, on by default): anyone who joins the tournament
-- later gets that announcement as a notification, once.

-- Existing announcements stay as they were sent; new ones default to on.
alter table public.tournament_announcements add column include_new boolean not null default false;
alter table public.tournament_announcements alter column include_new set default true;

drop function public.post_announcement(uuid, text, text);
create function public.post_announcement(p_tournament uuid, p_title text, p_body text, p_include_new boolean default true)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tournaments := public.require_host_of(p_tournament, true);
  v_title text := btrim(coalesce(p_title, ''));
  v_body  text := btrim(coalesce(p_body, ''));
  a_id uuid;
  n int := 0;
  x record;
begin
  if t.status in ('draft', 'cancelled') then
    raise exception 'Announcements go to registered players, so open the tournament first.' using errcode = 'P0001';
  end if;
  if v_title = '' or v_body = '' then
    raise exception 'Add a title and a message.' using errcode = '22023';
  end if;
  if char_length(v_title) > 80 then raise exception 'Keep the title under 80 characters.' using errcode = '22023'; end if;
  if char_length(v_body) > 1000 then raise exception 'Keep the message under 1000 characters.' using errcode = '22023'; end if;
  if (select count(*) from public.tournament_announcements
       where tournament_id = p_tournament and created_at > now() - interval '1 day') >= 10 then
    raise exception 'That''s 10 announcements today. Please wait before posting another.' using errcode = 'P0001';
  end if;

  insert into public.tournament_announcements (tournament_id, posted_by, title, body, include_new)
  values (p_tournament, auth.uid(), v_title, v_body, coalesce(p_include_new, true)) returning id into a_id;

  for x in select player_id from public.entrant_players(p_tournament) loop
    perform public.enqueue_email(x.player_id, 'announcement', jsonb_build_object(
      'tournament', t.name, 'tournament_id', t.id, 'announcement_id', a_id,
      'title', v_title, 'body', left(v_body, 200)));
    n := n + 1;
  end loop;
  update public.tournament_announcements set recipients = n where id = a_id;
  perform public.write_audit('post_announcement', jsonb_build_object('tournament', t.id, 'announcement', a_id, 'recipients', n));
  return n;
end
$$;
revoke execute on function public.post_announcement(uuid, text, text, boolean) from public, anon;
grant execute on function public.post_announcement(uuid, text, text, boolean) to authenticated;

-- Every way of joining a tournament (self-registration, accepting a partner,
-- host adding or replacing a player) writes entry_players, so one trigger covers all.
create function public.send_announcements_to_new_entrant()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tournaments;
  a record;
begin
  if not new.active or not exists (
    select 1 from public.entries e
    where e.id = new.entry_id and e.status in ('confirmed', 'waitlisted', 'solo_pool', 'pending_partner'))
  then return new; end if;

  select * into t from public.tournaments where id = new.tournament_id;
  if t.status in ('draft', 'cancelled', 'completed', 'submitted') then return new; end if;

  for a in
    select x.* from public.tournament_announcements x
    where x.tournament_id = new.tournament_id and x.include_new
      and not exists (select 1 from public.notifications n
                      where n.player_id = new.player_id and n.kind = 'announcement'
                        and n.data ->> 'announcement_id' = x.id::text)
    order by x.created_at
  loop
    perform public.enqueue_email(new.player_id, 'announcement', jsonb_build_object(
      'tournament', t.name, 'tournament_id', t.id, 'announcement_id', a.id,
      'title', a.title, 'body', left(a.body, 200)));
    update public.tournament_announcements set recipients = recipients + 1 where id = a.id;
  end loop;
  return new;
end
$$;
revoke execute on function public.send_announcements_to_new_entrant() from public, anon, authenticated;
create trigger entry_players_get_announcements after insert or update of active, player_id on public.entry_players
  for each row execute function public.send_announcements_to_new_entrant();

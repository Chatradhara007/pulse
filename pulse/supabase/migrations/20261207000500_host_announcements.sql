-- Host announcements: a host posts a message to everyone registered for their tournament.
-- Each registered player gets an in-app notification; the full text also lives on the
-- tournament page (visible to entrants and the host only).

create table public.tournament_announcements (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  posted_by     uuid references auth.users (id) on delete set null,
  title         text not null check (char_length(title) between 1 and 80),
  body          text not null check (char_length(body) between 1 and 1000),
  recipients    int  not null default 0,
  created_at    timestamptz not null default now()
);
create index tournament_announcements_recent on public.tournament_announcements (tournament_id, created_at desc);

-- Is the signed-in player registered for this tournament (any live entry)?
create function public.is_entrant_of(p_tournament uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.entrant_players(p_tournament) x
    join public.players p on p.id = x.player_id
    where p.user_id = auth.uid())
$$;
revoke execute on function public.is_entrant_of(uuid) from public, anon;
grant execute on function public.is_entrant_of(uuid) to authenticated;

alter table public.tournament_announcements enable row level security;
create policy "entrants and host read announcements" on public.tournament_announcements for select
  using (public.hosts_tournament(tournament_id) or public.is_entrant_of(tournament_id));
revoke insert, update, delete on public.tournament_announcements from anon, authenticated;
revoke all on public.tournament_announcements from anon;

-- announcement joins the in-app kinds (everything else is unchanged)
create or replace function public.in_app_kind(p_template text)
returns boolean language sql immutable as $$
  select p_template in ('partner_request', 'partner_declined', 'partner_unavailable', 'partner_withdrew',
                        'registration_confirmed', 'registration_waitlisted', 'waitlist_promoted',
                        'paired', 'player_replaced', 'announcement')
$$;

-- Post a message to every player registered for the tournament. Returns how many were notified.
create function public.post_announcement(p_tournament uuid, p_title text, p_body text)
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

  insert into public.tournament_announcements (tournament_id, posted_by, title, body)
  values (p_tournament, auth.uid(), v_title, v_body) returning id into a_id;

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
revoke execute on function public.post_announcement(uuid, text, text) from public, anon;
grant execute on function public.post_announcement(uuid, text, text) to authenticated;

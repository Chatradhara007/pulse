-- In-app notifications replace the registration and partner emails (cheaper than email).
-- enqueue_email() keeps its signature, so every existing caller is unchanged: kinds in
-- the in-app list now become a row in public.notifications instead of an outbox email.
-- Tournament-wide notices (cancelled, rescheduled, host messages) and ladder challenges
-- still go by email.

create table public.notifications (
  id         bigint generated always as identity primary key,
  player_id  text not null references public.players (id) on delete cascade,
  kind       text not null,
  data       jsonb not null default '{}',
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index notifications_player_recent on public.notifications (player_id, created_at desc);
create index notifications_player_unread on public.notifications (player_id) where read_at is null;

alter table public.notifications enable row level security;
create policy "own notifications" on public.notifications for select
  using (player_id in (select p.id from public.players p where p.user_id = auth.uid()));
revoke insert, update, delete on public.notifications from anon, authenticated;
revoke all on public.notifications from anon;

create function public.in_app_kind(p_template text)
returns boolean language sql immutable as $$
  select p_template in ('partner_request', 'partner_declined', 'partner_unavailable', 'partner_withdrew',
                        'registration_confirmed', 'registration_waitlisted', 'waitlist_promoted',
                        'paired', 'player_replaced')
$$;

create or replace function public.enqueue_email(p_player text, p_template text, p_data jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  addr extensions.citext;
begin
  if public.in_app_kind(p_template) then
    insert into public.notifications (player_id, kind, data) values (p_player, p_template, p_data);
    return;
  end if;
  select c.email into addr from public.player_contacts c where c.player_id = p_player;
  if addr is not null then
    insert into public.email_outbox (to_email, template, data) values (addr, p_template, p_data);
  end if;
end
$$;
revoke execute on function public.enqueue_email(text, text, jsonb) from public, anon, authenticated;

-- Invites closed because the friend joined another team now tell the inviter too.
create or replace function public.close_invites_for(p_player text, p_tournament uuid, p_division public.division, p_except_entry uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select pr.id, pr.entry_id, pr.from_player, c.division, c.level, t.name as tname, t.id as tid
    from public.partner_requests pr
    join public.tournament_categories c on c.id = pr.category_id
    join public.tournaments t on t.id = pr.tournament_id
    where pr.to_player = p_player and pr.status = 'pending'
      and pr.tournament_id = p_tournament and c.division = p_division
      and pr.entry_id <> p_except_entry
    for update of pr
  loop
    update public.partner_requests
       set status = 'cancelled', closed_reason = 'joined_other_team', responded_at = now()
     where id = r.id;
    perform public.close_entry(r.entry_id, 'cancelled');
    perform public.enqueue_email(r.from_player, 'partner_unavailable', jsonb_build_object(
      'partner', (select full_name from public.players where id = p_player),
      'tournament', r.tname, 'tournament_id', r.tid,
      'category', public.division_label(r.division) || ' ' || public.level_label(r.level)));
  end loop;
end
$$;
revoke execute on function public.close_invites_for(text, uuid, public.division, uuid) from public, anon, authenticated;

-- The signed-in player marks their notifications read (all, or up to one id).
create function public.mark_notifications_read(p_upto bigint default null)
returns void
language sql security definer set search_path = ''
as $$
  update public.notifications n set read_at = now()
   where n.read_at is null
     and n.player_id in (select p.id from public.players p where p.user_id = auth.uid())
     and (p_upto is null or n.id <= p_upto)
$$;
revoke execute on function public.mark_notifications_read(bigint) from public, anon;
grant execute on function public.mark_notifications_read(bigint) to authenticated;

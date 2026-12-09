-- Once a player is on a team in a division, every other invite waiting for them in
-- that division is closed, however they got on the team (accepted an invite, had
-- their own invite accepted, added by the host, paired from the pool, promoted).
-- Before this, only "accepted someone else's invite" closed them, so an inviter
-- could wait 48 hours on someone who was already playing with another partner.
-- The inviter is told on their profile (closed_reason), not by email.

alter table public.partner_requests add column closed_reason text
  check (closed_reason is null or closed_reason in ('joined_other_team'));

create function public.close_invites_for(p_player text, p_tournament uuid, p_division public.division, p_except_entry uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select pr.id, pr.entry_id from public.partner_requests pr
    join public.tournament_categories c on c.id = pr.category_id
    where pr.to_player = p_player and pr.status = 'pending'
      and pr.tournament_id = p_tournament and c.division = p_division
      and pr.entry_id <> p_except_entry
    for update of pr
  loop
    update public.partner_requests
       set status = 'cancelled', closed_reason = 'joined_other_team', responded_at = now()
     where id = r.id;
    perform public.close_entry(r.entry_id, 'cancelled');
  end loop;
end
$$;
revoke execute on function public.close_invites_for(text, uuid, public.division, uuid) from public, anon, authenticated;

-- An entry becomes a team (players already on it).
create function public.on_entry_teamed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.close_invites_for(ep.player_id, ep.tournament_id, ep.division, new.id)
     from public.entry_players ep where ep.entry_id = new.id and ep.active;
  return null;
end
$$;
create trigger entries_close_invites
  after update of status on public.entries
  for each row
  when (new.status in ('confirmed', 'waitlisted') and old.status not in ('confirmed', 'waitlisted'))
  execute function public.on_entry_teamed();

-- A player is added to an entry that is already a team.
create function public.on_entry_player_added()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.active and exists (select 1 from public.entries e
                            where e.id = new.entry_id and e.status in ('confirmed', 'waitlisted')) then
    perform public.close_invites_for(new.player_id, new.tournament_id, new.division, new.entry_id);
  end if;
  return null;
end
$$;
create trigger entry_players_close_invites
  after insert on public.entry_players
  for each row execute function public.on_entry_player_added();

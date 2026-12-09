-- The bell updates the moment a notification is created (Supabase Realtime; row-level
-- security still decides who receives what), and a notification is marked read as soon as
-- its player opens the page it points to.
alter publication supabase_realtime add table public.notifications;

create function public.mark_notifications_read_ids(p_ids bigint[])
returns void
language sql security definer set search_path = ''
as $$
  update public.notifications n set read_at = now()
   where n.read_at is null
     and n.id = any(p_ids)
     and n.player_id in (select p.id from public.players p where p.user_id = auth.uid())
$$;
revoke execute on function public.mark_notifications_read_ids(bigint[]) from public, anon;
grant execute on function public.mark_notifications_read_ids(bigint[]) to authenticated;

-- Players can clear notifications: one (or several) by id, or all of their own at once.
create function public.clear_notifications(p_ids bigint[] default null)
returns int
language plpgsql security definer set search_path = ''
as $$
declare n int;
begin
  delete from public.notifications x
   where x.player_id in (select p.id from public.players p where p.user_id = auth.uid())
     and (p_ids is null or x.id = any(p_ids));
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.clear_notifications(bigint[]) from public, anon;
grant execute on function public.clear_notifications(bigint[]) to authenticated;

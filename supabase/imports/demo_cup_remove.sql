-- Removes the PULSE Demo Cup (mock) and its 16 demo players. Safe to run more than once.
-- The demo food place stays (it is the stall account's own menu); delete it from the
-- food_partners table if you don't want it.
do $$
declare t uuid; ids text[];
begin
  for t in select id from public.tournaments where name = 'PULSE Demo Cup (mock)' loop
    select array_agg(distinct ep.player_id) into ids from public.entry_players ep where ep.tournament_id = t;
    delete from public.food_orders where tournament_id = t;
    delete from public.tournaments where id = t;   -- cascades to courts, categories, entries, draws, matches, stalls, invites
    update public.players set removed_at = now()
     where id = any(coalesce(ids, '{}')) and full_name like 'Demo %' and user_id is null and removed_at is null;
  end loop;
end
$$;

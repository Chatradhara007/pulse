-- Rating evidence under custom scoring: a super tie-break (however configured) counts as one
-- shootout result, not 10+ games. Same rule as before, now read from the category's rules.
create or replace function public.match_derive()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  sc text;
  rj jsonb;
  r record;
  a int; b int; ga int := 0; gb int := 0;
begin
  select scoring into sc from public.tournament_categories where id = new.category_id;
  rj := public.scoring_rules(sc);
  select (rj ->> 'sets')::int as sets, rj ->> 'decider' as decider, (rj ->> 'timed')::boolean as timed into r;
  for i in 0 .. jsonb_array_length(new.sets) - 1 loop
    a := (new.sets -> i ->> 0)::int; b := (new.sets -> i ->> 1)::int;
    if r.sets > 1 and i = r.sets - 1 and r.decider = 'super' and not r.timed then
      -- a match tie-break is one shootout, not 10+ games of evidence (spec §3.1)
      if public.set_complete(sc, i, a, b) then
        if a > b then ga := ga + 1; else gb := gb + 1; end if;
      end if;
    else
      ga := ga + a; gb := gb + b;
    end if;
  end loop;
  new.games_a := ga;
  new.games_b := gb;
  if new.result = 'played' then
    new.winner := case when new.status = 'final' then public.score_winner(new.sets, sc) end;
  end if;
  return new;
end
$$;

update public.matches set sets = sets;    -- re-derive games for existing rows

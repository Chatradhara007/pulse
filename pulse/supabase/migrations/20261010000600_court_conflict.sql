-- One court, one live match.
--
-- On match day pairs don't always go to the court the schedule says: two
-- matches planned for Court 2 can end up playing at the same time, one on
-- Court 1 and one on Court 2. Then the second scorer to tap Start would put
-- two "live" matches on Court 2 and the Live courts screen shows the wrong one.
--
-- 1. The database refuses a second live match on a court (errcode PC409), so
--    the scoring screen can ask "which court is this match really on?".
-- 2. move_match_court lets whoever may score the match (host, admin, or the
--    volunteer scorer) change its court before or during play. A volunteer
--    who scores by court keeps access to the match they just moved.

create function public.one_live_match_per_court()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  other public.matches;
begin
  if new.status = 'live' and btrim(coalesce(new.court, '')) <> ''
     and (tg_op = 'INSERT' or old.status is distinct from 'live' or old.court is distinct from new.court) then
    select * into other from public.matches m
     where m.tournament_id = new.tournament_id and m.court = new.court
       and m.status = 'live' and m.id <> new.id
     limit 1;
    if other.id is not null then
      raise exception '% already has a live match. Choose the court this match is really being played on.', new.court
        using errcode = 'PC409', detail = other.id::text;
    end if;
  end if;
  return new;
end
$$;
revoke execute on function public.one_live_match_per_court() from public, anon, authenticated;

create trigger matches_one_live_per_court before insert or update of status, court on public.matches
  for each row execute function public.one_live_match_per_court();

create function public.move_match_court(p_match uuid, p_court text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m public.matches;
  c text := btrim(coalesce(p_court, ''));
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found.' using errcode = 'P0001'; end if;
  if not public.can_score(p_match) then
    raise exception 'You can''t change the court of this match.' using errcode = '42501';
  end if;
  if m.status not in ('scheduled', 'live') then
    raise exception 'Only a match that hasn''t finished can change court.' using errcode = 'P0001';
  end if;
  if c = '' or length(c) > 30 then
    raise exception 'Pick a court.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.tournament_courts where tournament_id = m.tournament_id and name = c)
     and not exists (select 1 from public.matches where tournament_id = m.tournament_id and court = c) then
    raise exception '"%" isn''t one of this event''s courts.', c using errcode = '22023';
  end if;
  if c = m.court then return; end if;

  -- a volunteer scoring "by court" would lose this match by moving it: keep it on their list
  update public.tournament_scorers s
     set match_ids = array_append(s.match_ids, m.id)
   where s.tournament_id = m.tournament_id
     and s.email = public.current_email()
     and not (m.id = any (s.match_ids))
     and not (cardinality(s.match_ids) = 0 and cardinality(s.courts) = 0);

  update public.matches set court = c where id = p_match;   -- the trigger refuses a court that's already live
end
$$;
revoke execute on function public.move_match_court(uuid, text) from public, anon;
grant execute on function public.move_match_court(uuid, text) to authenticated;

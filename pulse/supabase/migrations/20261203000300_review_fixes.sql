-- Fixes from the 3 Dec review (safe to run whether or not the 2-3 Dec migrations
-- were already applied; each function is replaced whole).
--   * pickleball validation messages back to their original wording (badminton
--     gets its own)
--   * complete_profile: when a sign-in email links to an imported player, the
--     imported name is kept as an alias; a gender mismatch no longer blocks the
--     sign-up (it creates a normal profile the person can claim instead)
--   * admin_decide_claim: the claimed profile takes the name its owner typed;
--     the organiser's spelling stays searchable as an alias

-- ── pb_rules_problem: keep the pickleball wording players and tests know ──
CREATE OR REPLACE FUNCTION public.pb_rules_problem(r jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare bo int; pts int; wb int; cap int; dp int;
begin
  begin
    bo := (r ->> 'best_of')::int; pts := (r ->> 'points')::int; wb := (r ->> 'win_by')::int;
    cap := (r ->> 'cap')::int; dp := (r ->> 'decider_points')::int;
  exception when others then
    return 'Those pickleball rules are not valid.';
  end;
  if bo not in (1, 3, 5) then return case when r ->> 'sport' = 'badminton' then 'A badminton match is best of 1, 3 or 5 games.' else 'A pickleball match is best of 1, 3 or 5 games.' end; end if;
  if pts not between 5 and 25 then return 'Games go to between 5 and 25 points (usually 11, 15 or 21).'; end if;
  if wb not in (1, 2) then return 'A game is won by 1 or 2 points.'; end if;
  if cap <> 0 and (cap <= pts or cap > 30) then return 'A hard cap must be above the game target and at most 30.'; end if;
  if dp <> 0 and (bo = 1 or dp not between 5 and pts) then
    return 'A shorter deciding game needs best of 3 or 5, and goes to fewer points than the other games.';
  end if;
  return null;
end
$function$;

-- ── complete_profile: auto-link keeps the imported name; a gender clash no longer blocks sign-up ──
CREATE OR REPLACE FUNCTION public.complete_profile(p_full_name text, p_gender gender, p_phone text, p_city text DEFAULT 'Hyderabad'::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me text;
  cur_gender public.gender;
  pre text;
  pre_gender public.gender;
  phone_clean text := regexp_replace(coalesce(p_phone, ''), '[\s\-()]', '', 'g');
begin
  if auth.uid() is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_full_name, ''))) < 2 then
    raise exception 'Please enter your full name.' using errcode = '22023';
  end if;
  if phone_clean !~ '^\+?[0-9]{10,13}$' then
    raise exception 'Please enter a valid phone number (10 digits).' using errcode = '22023';
  end if;

  select p.id, p.gender into me, cur_gender
  from public.players p where p.user_id = auth.uid();

  if me is null then
    -- an imported record that already carries this verified email is this person
    select p.id, p.gender into pre, pre_gender
      from public.players p join public.player_contacts c on c.player_id = p.id
     where c.email = public.current_email()
       and p.user_id is null and p.merged_into is null and p.removed_at is null
     order by p.created_at
     limit 1;
    if pre is not null and pre_gender <> p_gender then
      -- the imported record says otherwise: don't link, don't block the sign-up;
      -- the person can still claim it and an admin sorts the gender out
      pre := null;
    end if;
    if pre is not null then
      update public.players p
         set user_id = auth.uid(), full_name = btrim(p_full_name),
             city = coalesce(nullif(btrim(p_city), ''), p.city),
             -- keep the name organisers used, so search still finds it
             aliases = case when lower(p.full_name) = lower(btrim(p_full_name)) or p.full_name = any (p.aliases) then p.aliases
                            else p.aliases || p.full_name end
       where p.id = pre;
      update public.player_contacts set phone = phone_clean, email = public.current_email() where player_id = pre;
      perform public.write_audit('claim_profile_by_email', jsonb_build_object('player', pre), 'verified email match');
      me := pre;
    else
      insert into public.players (user_id, full_name, gender, city)
      values (auth.uid(), btrim(p_full_name), p_gender, coalesce(nullif(btrim(p_city), ''), 'Hyderabad'))
      returning id into me;
      insert into public.player_contacts (player_id, email, phone)
      values (me, public.current_email(), phone_clean);
    end if;
  else
    -- Gender decides which categories you can enter, so only an admin may change it.
    if cur_gender <> p_gender then
      raise exception 'Gender can only be changed by an admin.' using errcode = '42501';
    end if;
    update public.players
       set full_name = btrim(p_full_name),
           city = coalesce(nullif(btrim(p_city), ''), city)
     where id = me;
    insert into public.player_contacts (player_id, email, phone)
    values (me, public.current_email(), phone_clean)
    on conflict (player_id) do update set phone = excluded.phone, email = excluded.email;
  end if;

  perform public.recompute_levels(me);
  return me;
end
$function$;

-- ── admin_decide_claim: the claimed profile takes the owner's name ──
CREATE OR REPLACE FUNCTION public.admin_decide_claim(p_claim uuid, p_approve boolean, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c public.player_claims;
  own text;
  tgt text;
  own_sports text[];
  own_name text;
begin
  perform public.require_admin_reason(p_reason);
  select * into c from public.player_claims where id = p_claim for update;
  if c.id is null then raise exception 'Unknown claim.' using errcode = 'P0001'; end if;
  if c.status <> 'pending' then raise exception 'This claim was already decided.' using errcode = 'P0001'; end if;

  if not p_approve then
    update public.player_claims
       set status = 'rejected', decision_reason = btrim(p_reason), decided_at = now(), decided_by = auth.uid()
     where id = c.id;
    perform public.write_audit('reject_claim',
      jsonb_build_object('claim', c.id, 'user', c.user_id, 'target', c.target_player), p_reason);
    return;
  end if;

  own := public.resolve_player(c.own_player);
  tgt := public.resolve_player(c.target_player);
  if (select user_id from public.players where id = tgt) is not null then
    raise exception 'That profile already belongs to a signed-in player.' using errcode = 'P0001';
  end if;
  select sports, full_name into own_sports, own_name from public.players where id = own;

  -- folds the sign-up record into the imported one; the imported record keeps its
  -- id, matches and rating and takes over the sign-in account
  perform public.merge_players(own, tgt, 'Claimed by account owner: ' || btrim(p_reason));

  -- the profile now shows the name its owner chose; the organiser's name stays an alias
  update public.players p
     set sports = array(select distinct unnest(p.sports || coalesce(own_sports, '{}')) order by 1),
         full_name = coalesce(own_name, p.full_name),
         aliases = array(select distinct a from unnest(p.aliases || p.full_name) a
                         where a is not null and lower(a) <> lower(coalesce(own_name, p.full_name)))
   where p.id = tgt;

  update public.player_claims
     set status = 'approved', decision_reason = btrim(p_reason), decided_at = now(), decided_by = auth.uid()
   where id = c.id;
  -- anyone else asking for the same profile is turned away
  update public.player_claims
     set status = 'rejected', decision_reason = 'Profile was claimed by another player.',
         decided_at = now(), decided_by = auth.uid()
   where status = 'pending' and target_player = c.target_player and id <> c.id;
  perform public.write_audit('approve_claim',
    jsonb_build_object('claim', c.id, 'user', c.user_id, 'target', tgt), p_reason);
  perform public.recompute_levels(tgt);
end
$function$;

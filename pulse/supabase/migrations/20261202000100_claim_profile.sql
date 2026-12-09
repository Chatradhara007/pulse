-- M3 · Claim your profile.
--
-- Imported players (tournament sheets, league imports) exist as name-only records
-- with no sign-in account. When one of them later signs up, complete_profile makes
-- a NEW record for them, so their results sit on a different profile. This migration
-- joins the two:
--
--   1. Automatic: if an imported record carries the same VERIFIED sign-in email
--      (an admin can add it with admin_set_player_contact), complete_profile links
--      the new account to that record straight away. Nothing new is created.
--   2. By request: after completing their profile, a person sees "Is this you?" with
--      look-alike unclaimed profiles and asks to claim one. An admin approves, which
--      folds the sign-up record into the imported one (merge_players), so the
--      imported profile keeps its id, matches and rating and now belongs to them.
--
-- Phone numbers are typed by the user, not verified, so a phone match is shown to
-- the admin as a hint and never links anything by itself.


-- ── fix: merging two records with the SAME name ─────────────────────────
-- merge_players folded the source name into aliases but dropped names equal to the
-- target's, leaving NULL for the NOT NULL aliases column when the names were
-- identical (the normal case for a claim). Only change: coalesce to '{}'.
create or replace function public.merge_players(p_source text, p_target text, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  src public.players;
  tgt public.players;
  s text := public.resolve_player(p_source);
  t text := public.resolve_player(p_target);
begin
  perform public.require_admin_reason(p_reason);
  if s = t then raise exception 'These are already the same player.' using errcode = 'P0001'; end if;
  select * into src from public.players where id = s for update;
  select * into tgt from public.players where id = t for update;
  if src.id is null or tgt.id is null then raise exception 'Unknown player.' using errcode = 'P0001'; end if;
  -- provably different people can never be merged
  if exists (select 1 from public.matches m
             where s in (public.resolve_player(m.a1), public.resolve_player(m.a2),
                         public.resolve_player(m.b1), public.resolve_player(m.b2))
               and t in (public.resolve_player(m.a1), public.resolve_player(m.a2),
                         public.resolve_player(m.b1), public.resolve_player(m.b2))) then
    raise exception 'These two appear in the same match, so they are different people.' using errcode = 'P0001';
  end if;
  if src.user_id is not null and tgt.user_id is not null then
    raise exception 'Both records are linked to sign-in accounts. Remove one account''s player first.'
      using errcode = 'P0001';
  end if;

  update public.players
     set merged_into = t, user_id = null
   where id = s;
  update public.players
     set user_id = coalesce(tgt.user_id, src.user_id),
         aliases = coalesce((select array_agg(distinct a) from unnest(tgt.aliases || src.aliases || src.full_name) a
                         where a <> tgt.full_name), '{}')
   where id = t;
  insert into public.player_contacts (player_id, email, phone)
  select t, c.email, c.phone from public.player_contacts c where c.player_id = s
  on conflict (player_id) do update
    set email = coalesce(public.player_contacts.email, excluded.email),
        phone = coalesce(public.player_contacts.phone, excluded.phone);
  perform public.write_audit('merge_players',
    jsonb_build_object('source', s, 'source_name', src.full_name, 'target', t, 'target_name', tgt.full_name),
    p_reason);
  perform public.queue_rating_run('players merged');
end
$$;
-- ── claims ──────────────────────────────────────────────────────────────
create table public.player_claims (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  own_player      text not null references public.players (id),   -- the record the sign-up created
  target_player   text not null references public.players (id),   -- the imported record they say is theirs
  note            text check (note is null or char_length(note) <= 300),
  status          text not null default 'pending'
                  check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decision_reason text,
  created_at      timestamptz not null default now(),
  decided_at      timestamptz,
  decided_by      uuid references auth.users (id),
  check (own_player <> target_player)
);
create unique index player_claims_one_pending_per_user on public.player_claims (user_id) where status = 'pending';
create index player_claims_target on public.player_claims (target_player) where status = 'pending';
alter table public.player_claims enable row level security;   -- no policies: reached only through the functions below

-- ── 1. automatic link by verified email ─────────────────────────────────
create or replace function public.complete_profile(
  p_full_name text, p_gender public.gender, p_phone text, p_city text default 'Hyderabad')
returns text
language plpgsql security definer set search_path = ''
as $$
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
    if pre is not null then
      if pre_gender <> p_gender then
        raise exception 'Gender can only be changed by an admin.' using errcode = '42501';
      end if;
      update public.players
         set user_id = auth.uid(), full_name = btrim(p_full_name),
             city = coalesce(nullif(btrim(p_city), ''), city)
       where id = pre;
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
$$;

-- ── admin: attach an email / phone to an imported player ────────────────
-- When the email is later used to sign in, complete_profile links the account.
create function public.admin_set_player_contact(p_player text, p_email text, p_phone text, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  em text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  ph text := nullif(regexp_replace(coalesce(p_phone, ''), '[\s\-()]', '', 'g'), '');
  pl public.players;
begin
  perform public.require_admin_reason(p_reason);
  select * into pl from public.players where id = p_player;
  if pl.id is null then raise exception 'Unknown player.' using errcode = 'P0001'; end if;
  if em is not null and em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'That does not look like an email address.' using errcode = '22023';
  end if;
  if ph is not null and ph !~ '^\+?[0-9]{10,13}$' then
    raise exception 'Phone must be 10 digits.' using errcode = '22023';
  end if;
  if em is not null and exists (select 1 from public.player_contacts c
                                 where c.email = em and c.player_id <> p_player) then
    raise exception 'That email already belongs to another player. Merge them instead.' using errcode = 'P0001';
  end if;
  insert into public.player_contacts (player_id, email, phone)
  values (p_player, em, ph)
  on conflict (player_id) do update
    set email = coalesce(excluded.email, public.player_contacts.email),
        phone = coalesce(excluded.phone, public.player_contacts.phone),
        updated_at = now();
  perform public.write_audit('set_player_contact', jsonb_build_object('player', p_player), p_reason);
end
$$;
revoke execute on function public.admin_set_player_contact(text, text, text, text) from public, anon;
grant execute on function public.admin_set_player_contact(text, text, text, text) to authenticated;

-- ── 2. claim by request ─────────────────────────────────────────────────
-- Unclaimed profiles that look like the signed-in person (same gender). Only public
-- facts come back: id, name, how many matches and which events.
create function public.claim_candidates()
returns table (player_id text, full_name text, similarity numeric, n_matches int, events text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  me public.players;
begin
  select * into me from public.players where user_id = auth.uid() and merged_into is null and removed_at is null;
  if me.id is null then return; end if;
  return query
  with cand as (
    select p.id, p.full_name,
           extensions.similarity(p.full_name, me.full_name) as sim,
           (select array_agg(w order by w) from unnest(string_to_array(btrim(lower(regexp_replace(p.full_name, '[^A-Za-z ]', '', 'g'))), ' ')) w where w <> '') as pw,
           (select array_agg(w order by w) from unnest(string_to_array(btrim(lower(regexp_replace(me.full_name, '[^A-Za-z ]', '', 'g'))), ' ')) w where w <> '') as mw
      from public.players p
     where p.user_id is null and p.merged_into is null and p.removed_at is null
       and p.gender = me.gender and p.id <> me.id
  )
  select c.id, c.full_name, round(c.sim::numeric, 2),
         (select count(*)::int from public.matches m where c.id in (m.a1, m.a2, m.b1, m.b2)),
         (select string_agg(distinct t.name, ', ')
            from public.entry_players ep join public.tournaments t on t.id = ep.tournament_id
           where ep.player_id = c.id and not t.is_test)
    from cand c
   where c.sim >= 0.3
      -- any shared word, e.g. "Vijay" in "Vijay Anand"
      or exists (select 1 from unnest(c.pw) a join unnest(c.mw) b on a = b and length(a) >= 3)
   order by c.sim desc, c.full_name
   limit 8;
end
$$;
revoke execute on function public.claim_candidates() from public, anon;
grant execute on function public.claim_candidates() to authenticated;

create function public.request_claim(p_player text, p_note text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  me public.players;
  tgt public.players;
  new_id uuid;
begin
  select * into me from public.players where user_id = auth.uid() and merged_into is null and removed_at is null;
  if me.id is null then
    raise exception 'Complete your profile first.' using errcode = 'P0001';
  end if;
  select * into tgt from public.players where id = p_player;
  if tgt.id is null or tgt.merged_into is not null or tgt.removed_at is not null then
    raise exception 'That profile is not available.' using errcode = 'P0001';
  end if;
  if tgt.user_id is not null then
    raise exception 'That profile already belongs to a signed-in player.' using errcode = 'P0001';
  end if;
  if tgt.gender <> me.gender then
    raise exception 'That profile is in the other division. Ask an admin if your details are wrong.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.player_claims where user_id = auth.uid()) >= 5 then
    raise exception 'Too many claim requests. Please contact an admin.' using errcode = 'P0001';
  end if;
  -- one open request at a time: a new one replaces the old
  update public.player_claims set status = 'cancelled', decided_at = now()
   where user_id = auth.uid() and status = 'pending';
  insert into public.player_claims (user_id, own_player, target_player, note)
  values (auth.uid(), me.id, tgt.id, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into new_id;
  return new_id;
end
$$;
revoke execute on function public.request_claim(text, text) from public, anon;
grant execute on function public.request_claim(text, text) to authenticated;

create function public.my_claim()
returns table (id uuid, status text, target_player text, target_name text, decision_reason text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.status, c.target_player, p.full_name, c.decision_reason, c.created_at
    from public.player_claims c join public.players p on p.id = c.target_player
   where c.user_id = auth.uid() and c.status in ('pending', 'rejected')
   order by c.created_at desc
   limit 1
$$;
revoke execute on function public.my_claim() from public, anon;
grant execute on function public.my_claim() to authenticated;

create function public.cancel_claim()
returns void
language sql security definer set search_path = ''
as $$
  update public.player_claims set status = 'cancelled', decided_at = now()
   where user_id = auth.uid() and status = 'pending'
$$;
revoke execute on function public.cancel_claim() from public, anon;
grant execute on function public.cancel_claim() to authenticated;

-- ── admin: review and decide ────────────────────────────────────────────
create function public.admin_claims(p_status text default 'pending')
returns table (
  id uuid, status text, created_at timestamptz, note text,
  user_email text, user_phone text,
  own_player text, own_name text,
  target_player text, target_name text, target_matches int, target_events text,
  similarity numeric, phone_match boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query
  select c.id, c.status, c.created_at, c.note,
         oc.email::text, oc.phone,
         o.id, o.full_name,
         t.id, t.full_name,
         (select count(*)::int from public.matches m where t.id in (m.a1, m.a2, m.b1, m.b2)),
         (select string_agg(distinct tt.name, ', ')
            from public.entry_players ep join public.tournaments tt on tt.id = ep.tournament_id
           where ep.player_id = t.id),
         round(extensions.similarity(o.full_name, t.full_name)::numeric, 2),
         coalesce(oc.phone is not null and oc.phone = tc.phone, false)
    from public.player_claims c
    join public.players o on o.id = c.own_player
    join public.players t on t.id = c.target_player
    left join public.player_contacts oc on oc.player_id = o.id
    left join public.player_contacts tc on tc.player_id = t.id
   where c.status = p_status
   order by c.created_at;
end
$$;
revoke execute on function public.admin_claims(text) from public, anon;
grant execute on function public.admin_claims(text) to authenticated;

create function public.admin_decide_claim(p_claim uuid, p_approve boolean, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c public.player_claims;
  own text;
  tgt text;
  own_sports text[];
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
  select sports into own_sports from public.players where id = own;

  -- folds the sign-up record into the imported one; the imported record keeps its
  -- id, matches and rating and takes over the sign-in account
  perform public.merge_players(own, tgt, 'Claimed by account owner: ' || btrim(p_reason));

  update public.players p
     set sports = array(select distinct unnest(p.sports || coalesce(own_sports, '{}')) order by 1)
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
$$;
revoke execute on function public.admin_decide_claim(uuid, boolean, text) from public, anon;
grant execute on function public.admin_decide_claim(uuid, boolean, text) to authenticated;

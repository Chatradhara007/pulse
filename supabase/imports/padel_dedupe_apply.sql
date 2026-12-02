-- ═══════════════════════════════════════════════════════════════════════
-- DUPLICATE PLAYERS, STEP 2 OF 2: APPLY
-- ═══════════════════════════════════════════════════════════════════════
-- Run step 1 (padel_dedupe_preview.sql) first, pick the pairs that really are
-- the same person, and put their merge_pair values in `merges` below.
-- Paste this WHOLE file into Supabase → SQL Editor and Run. One transaction:
-- if any pair fails (for example two people who played in one match), nothing
-- changes. Each merge is written to the audit log under your admin email.
--
-- A merge folds the left record into the right one. The right record keeps its
-- id, matches and any sign-in account; the left name is kept as an alias so
-- search still finds it. Afterwards, clear `merges` so a rerun does nothing.

begin;

do $$
declare
  -- ── settings ────────────────────────────────────────────────────────
  admin_email text   := 'CHANGE-ME@gmail.com';
  merges      text[] := array[]::text[];   -- e.g. array['P01010>P01011', 'P01020>P01021']
  -- ────────────────────────────────────────────────────────────────────
  admin_id uuid;
  pair text;
  src text;
  tgt text;
  n int := 0;
begin
  select u.id into admin_id from auth.users u where lower(u.email) = lower(admin_email);
  if admin_id is null then
    raise exception 'No account for %. Set admin_email at the top to your admin Gmail.', admin_email;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  if not public.is_admin() then
    raise exception '% is not an admin (Admin → Admins).', admin_email;
  end if;

  foreach pair in array merges loop
    src := btrim(split_part(pair, '>', 1));
    tgt := btrim(split_part(pair, '>', 2));
    if src = '' or tgt = '' then raise exception 'Bad entry "%": use FOLD_ID>KEEP_ID.', pair; end if;
    -- already merged by an earlier run: skip quietly
    continue when public.resolve_player(src) = public.resolve_player(tgt);
    perform public.merge_players(src, tgt, 'Duplicate profile: same person as ' || tgt);
    n := n + 1;
  end loop;

  raise notice 'Merged % pair(s).', n;
end
$$;

select 'players shown on the site' as what, count(*)::text as value
  from public.players where merged_into is null and removed_at is null;

commit;

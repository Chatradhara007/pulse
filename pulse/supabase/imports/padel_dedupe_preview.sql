-- ═══════════════════════════════════════════════════════════════════════
-- DUPLICATE PLAYERS, STEP 1 OF 2: PREVIEW (read-only, changes nothing)
-- ═══════════════════════════════════════════════════════════════════════
-- Paste into Supabase → SQL Editor → Run. One row per pair of visible players
-- of the SAME gender whose names look alike (spelling, swapped order, initials,
-- shortened first name).
--
--   merge_pair   ready to paste into step 2's `merges` list: 'FOLD_ID>KEEP_ID'
--                (the record on the left folds into the one on the right).
--                Suggested keep: the one with an account, else with more
--                matches, else the longer name.
--   same_match   'YES' means both appear in one match, so they are provably
--                different people. Step 2 refuses to merge them. Do not list them.
--   strength     STRONG = same words in a different order, or one name is an
--                initial/short form of the other.  CHECK = only spelled alike.
--
-- Decide by eye. Two different people can share a first name (Vishnu, Vijay).
-- Download as CSV and tick the ones that really are the same person.

with vis as (
  select p.id, p.full_name, p.gender, p.user_id is not null as has_account,
         lower(regexp_replace(p.full_name, '[^A-Za-z ]', '', 'g')) as clean,
         (select count(*) from public.matches m
           where p.id in (m.a1, m.a2, m.b1, m.b2)) as n_matches,
         (select count(*) from public.entry_players ep where ep.player_id = p.id) as n_entries
    from public.players p
   where p.merged_into is null and p.removed_at is null
),
words as (
  select v.id,
         (select array_agg(w order by w) from unnest(string_to_array(btrim(v.clean), ' ')) w
           where w <> '') as ws,
         (select array_agg(left(w, 1) order by w) from unnest(string_to_array(btrim(v.clean), ' ')) w
           where w <> '') as initials
    from vis v
),
pairs as (
  select a.id as id_a, b.id as id_b,
         a.full_name as name_a, b.full_name as name_b, a.gender,
         extensions.similarity(a.full_name, b.full_name) as sim,
         (wa.ws = wb.ws) as same_words,
         -- every word of the shorter name is a prefix of some word in the longer one
         (not exists (select 1 from unnest(case when cardinality(wa.ws) <= cardinality(wb.ws) then wa.ws else wb.ws end) s
                      where not exists (select 1 from unnest(case when cardinality(wa.ws) <= cardinality(wb.ws) then wb.ws else wa.ws end) l
                                        where l like s || '%'))) as prefix_form,
         a.has_account as acc_a, b.has_account as acc_b,
         a.n_matches as m_a, b.n_matches as m_b, a.n_entries as e_a, b.n_entries as e_b
    from vis a
    join vis b on a.id < b.id and a.gender = b.gender
    join words wa on wa.id = a.id
    join words wb on wb.id = b.id
)
select
  case when (acc_a, m_a, e_a, length(name_a)) >= (acc_b, m_b, e_b, length(name_b))
       then id_b || '>' || id_a else id_a || '>' || id_b end as merge_pair,
  id_a, name_a, m_a as matches_a, acc_a as account_a,
  id_b, name_b, m_b as matches_b, acc_b as account_b,
  round(sim::numeric, 2) as similarity,
  case when same_words or prefix_form then 'STRONG' else 'CHECK' end as strength,
  case when exists (select 1 from public.matches m
                     where id_a in (m.a1, m.a2, m.b1, m.b2) and id_b in (m.a1, m.a2, m.b1, m.b2))
       then 'YES' else 'no' end as same_match,
  case when acc_a and acc_b then 'BOTH HAVE ACCOUNTS' else '' end as note
  from pairs
 where sim >= 0.45 or same_words or prefix_form
 order by (case when same_words or prefix_form then 0 else 1 end), sim desc, name_a;

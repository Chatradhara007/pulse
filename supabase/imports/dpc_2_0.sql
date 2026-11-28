-- ═══════════════════════════════════════════════════════════════════════
-- DECCAN PADEL CUP 2.0 — load the whole event from the official draw sheets
-- ═══════════════════════════════════════════════════════════════════════
-- Run ONCE in Supabase → SQL Editor, AFTER all migrations are pushed.
--
-- Before running:
--   1. The host (or admin) must have signed in to the website at least once
--      with the Gmail below, so their account exists.
--   2. Check the four settings just below (host Gmail, date, start time,
--      minutes per slot).
--
-- What it creates (all through the normal host functions, so every rule is
-- checked): the tournament, 4 categories with the booklet's scoring, Court 1
-- and Court 2, every player, every team, the groups exactly as on the draw
-- sheets, the group matches, and an order of play over the 2 courts where
-- nobody is on court twice at the same time.
--
-- What it leaves to the host on the day (website → Host → the tournament):
--   * press Live when play starts (scoring opens then);
--   * add one scorer per court (Overview → Scorers → By court);
--   * "Raju & Partner": replace the placeholder with the real partner
--     (Entrants → Replace) as soon as you know who it is.
-- Quarter-finals, semi-finals and finals are created automatically as group
-- results come in, with the booklet's pairings and scoring.
-- ═══════════════════════════════════════════════════════════════════════

begin;

do $$
declare
  -- ── settings: check these ───────────────────────────────────────────
  host_email   text        := 'CHANGE-ME@gmail.com';            -- the host's Gmail (signed in once already)
  event_date   date        := date '2026-10-10';
  first_match  timestamptz := timestamptz '2026-10-10 08:00 Asia/Kolkata';
  slot_minutes int         := 25;                              -- time per match slot on a court
  venue        text        := '';
  -- ────────────────────────────────────────────────────────────────────

  host_id uuid;
  t_id uuid;
  cj jsonb;
  cats jsonb := '{}';
  c_id uuid;
  d_id uuid;
  team record;
  e_id uuid;
  p1 text; p2 text;
  slot int := 0;
  used int;
  busy text[];
  last_busy text[] := '{}';
  m record;
  placed boolean;
  courts text[] := array['Court 1', 'Court 2'];
  pending int;
  guard int := 0;
  group_rules text := '{"sets":1,"games":6,"win_by":2,"tiebreak":true,"tb_at":5,"tb_points":7,"tb_golden":true}';   -- set to 6, tie-break to 7 at 5-5, golden point at 6-6
  ko_rules    text := '{"sets":1,"games":7,"win_by":2,"tiebreak":true,"tb_at":6,"tb_points":7}';   -- set to 7, tie-break at 6-6
  final_rules text := '{"sets":1,"games":8,"win_by":2,"tiebreak":true,"tb_at":7,"tb_points":7}';   -- set to 8, tie-break at 7-7
begin
  select id into host_id from auth.users where lower(email) = lower(host_email);
  if host_id is null then
    raise exception 'No account for %. Sign in to the website once with that Gmail, then run this again.', host_email;
  end if;
  if not exists (select 1 from public.host_grants where email = lower(host_email) and revoked_at is null)
     and not exists (select 1 from public.admins where email = lower(host_email)) then
    raise exception '% is not a host. Admin → Hosts → grant access first.', host_email;
  end if;
  if exists (select 1 from public.tournaments where name = 'Deccan Padel Cup 2.0' and status <> 'cancelled') then
    raise exception 'Deccan Padel Cup 2.0 already exists. Cancel or delete it before loading again.';
  end if;
  -- act as the host for the rest of the script
  perform set_config('request.jwt.claims', json_build_object('sub', host_id, 'role', 'authenticated')::text, true);

  -- ── tournament and categories ─────────────────────────────────────────
  t_id := public.create_tournament('Deccan Padel Cup 2.0', venue,
    'Group stage: one set to 6, tie-break to 7 at 5-5 (golden point at 6-6 in the tie-break). '
    || 'Top 2 of each group qualify. Quarter-finals and semi-finals: one set to 7, tie-break at 6-6. '
    || 'Final: one set to 8, tie-break at 7-7. Every win earns 2 points; head-to-head breaks ties. '
    || 'Report 30 minutes before your match. Self-refereed.',
    event_date, event_date, null,
    jsonb_build_array(
      jsonb_build_object('division', 'XD', 'level', 'medium',   'max_teams', 6,  'format', 'groups_knockout', 'scoring', group_rules),
      jsonb_build_object('division', 'OD', 'level', 'pro',      'max_teams', 12, 'format', 'groups_knockout', 'scoring', group_rules),
      jsonb_build_object('division', 'OD', 'level', 'medium',   'max_teams', 16, 'format', 'groups_knockout', 'scoring', group_rules),
      jsonb_build_object('division', 'OD', 'level', 'beginner', 'max_teams', 10, 'format', 'groups_knockout', 'scoring', group_rules)));
  for cj in select jsonb_build_object('id', id, 'key', case when division = 'XD' then 'MIX' else level::text end)
             from public.tournament_categories where tournament_id = t_id loop
    cats := cats || jsonb_build_object(cj ->> 'key', cj ->> 'id');
    perform public.set_stage_scoring((cj ->> 'id')::uuid, ko_rules, final_rules);
  end loop;
  perform public.set_courts(t_id, '[{"name":"Court 1"},{"name":"Court 2"}]'::jsonb, null);
  perform public.set_tournament_status(t_id, 'open');

  -- ── players: one record per person, shared across categories ──────────
  create temp table dpc_players (k text primary key, name text, gender public.gender, id text) on commit drop;
  insert into dpc_players (k, name, gender) values
    -- Mixed women
    ('maithili', 'Maithili', 'F'), ('sameeksha', 'Sameeksha', 'F'), ('joshita', 'Joshita', 'F'),
    ('veda', 'Veda', 'F'), ('likhitha', 'Likhitha', 'F'), ('rithika', 'Rithika', 'F'),
    -- people who play in more than one category (one record each)
    ('krishna_teja', 'Krishna Teja', 'M'), ('yashwanth', 'Yashwanth', 'M'), ('rahat', 'Rahat Achanta', 'M'),
    ('vishnu_pullela', 'Vishnu Pullela', 'M'), ('sai_teja', 'Sai Teja', 'M'), ('prithvi', 'Prithvi', 'M'),
    ('showrya', 'Showrya', 'M'), ('fujju', 'Fujju', 'M'), ('vijay_aakash', 'Vijay Aakash', 'M'),
    ('abhishek_k', 'Abhishek K', 'M'), ('deepak_arora', 'Deepak Arora', 'M'),
    -- Advanced
    ('atif', 'Atif Hyder', 'M'), ('saran', 'Saran Kavali', 'M'), ('ajay_pruthvi', 'Ajay Pruthvi', 'M'),
    ('sandeep', 'Sandeep', 'M'), ('vineeth', 'Vineeth Muthyala', 'M'), ('adhiraj', 'Adhiraj Sandhu', 'M'),
    ('hansh', 'Hansh', 'M'), ('sai_mahidhar', 'Sai Mahidhar', 'M'), ('sai_vishnu', 'Sai Vishnu', 'M'),
    ('shubham', 'Shubham Sharma', 'M'), ('tarun', 'Tarun Anirudh', 'M'), ('dhiraj', 'Dhiraj V', 'M'),
    ('akshay', 'Akshay Gupta', 'M'), ('akhil', 'Akhil Prasad', 'M'),
    -- Intermediate
    ('rishi', 'Rishi Dev', 'M'), ('aadarsh', 'M Aadarsh', 'M'), ('afroze', 'Afroze Khan', 'M'),
    ('shriram', 'Shriram Alluri', 'M'), ('banudeep', 'Banudeep', 'M'), ('m_prudhvi', 'M Prudhvi', 'M'),
    ('raju_int', 'Raju', 'M'), ('raju_partner', 'Raju''s partner (TBC)', 'M'),
    ('visakh', 'Visakh V S', 'M'), ('vijay_anand', 'Vijay Anand', 'M'), ('yash', 'Yash Agarwal', 'M'),
    ('rudvik', 'Rudvik Pandya', 'M'), ('pranav', 'Pranav Myadam', 'M'), ('ashok', 'Ashok Pidamarthi', 'M'),
    ('bharath', 'Bharath', 'M'), ('muzammil', 'Muzammil', 'M'), ('nikhil_i', 'Nikhil Indukuri', 'M'),
    ('prem', 'Prem Sanjay', 'M'), ('aditya', 'Aditya', 'M'), ('charan', 'Charan', 'M'),
    ('rithvik', 'Rithvik Sunkara', 'M'), ('jude', 'Jude Raymond', 'M'), ('bavatarak', 'Bavatarak', 'M'),
    ('varun', 'Varun', 'M'), ('abhin', 'Abhin', 'M'), ('pdr', 'PDR', 'M'),
    -- Beginners
    ('aryan', 'Aryan Gumi', 'M'), ('vedhas', 'Vedhas', 'M'), ('anil', 'J Anil Kumar', 'M'),
    ('chinthala_raju', 'Chinthala Raju', 'M'), ('pragnya', 'Pragnya', 'F'), ('ajey', 'Ajey Ved', 'M'),
    ('ashish', 'Ashish Komaragiri', 'M'), ('akhilesh', 'Akhilesh Valluri', 'M'), ('vatsav', 'Vatsav', 'M'),
    ('gangadhar', 'Gangadhar Reddy', 'M'), ('jaswanth', 'Jaswanth Reddy', 'M'), ('wesley', 'Wesley Sunny', 'M'),
    ('vishnu_beg', 'Vishnu', 'M'), ('raju_beg', 'Raju', 'M'), ('pradeep', 'Pradeep', 'M'),
    ('santosh', 'Santosh Tandrothu', 'M'), ('priyanshu', 'Priyanshu', 'M'), ('kaif', 'Kaif', 'M'),
    ('nikhil_a', 'Nikhil A', 'M'), ('surya', 'Surya T', 'M');
  update dpc_players set id = public.host_create_player(name, gender, null);

  -- ── teams, in draw-sheet order: category, group, position, player 1, player 2 ──
  create temp table dpc_teams (cat text, grp text, pos int, a text, b text, entry uuid) on commit drop;
  insert into dpc_teams (cat, grp, pos, a, b) values
    ('MIX', 'A', 1, 'krishna_teja', 'maithili'), ('MIX', 'A', 2, 'rahat', 'sameeksha'), ('MIX', 'A', 3, 'prithvi', 'joshita'),
    ('MIX', 'B', 1, 'vishnu_pullela', 'veda'), ('MIX', 'B', 2, 'yashwanth', 'likhitha'), ('MIX', 'B', 3, 'sai_teja', 'rithika'),

    ('pro', 'A', 1, 'yashwanth', 'krishna_teja'), ('pro', 'A', 2, 'showrya', 'fujju'), ('pro', 'A', 3, 'atif', 'saran'),
    ('pro', 'B', 1, 'vishnu_pullela', 'rahat'), ('pro', 'B', 2, 'ajay_pruthvi', 'sandeep'), ('pro', 'B', 3, 'vineeth', 'adhiraj'),
    ('pro', 'C', 1, 'sai_teja', 'hansh'), ('pro', 'C', 2, 'sai_mahidhar', 'sai_vishnu'), ('pro', 'C', 3, 'deepak_arora', 'shubham'),
    ('pro', 'D', 1, 'tarun', 'dhiraj'), ('pro', 'D', 2, 'vijay_aakash', 'abhishek_k'), ('pro', 'D', 3, 'akshay', 'akhil'),

    ('medium', 'A', 1, 'rishi', 'aadarsh'), ('medium', 'A', 2, 'afroze', 'shriram'), ('medium', 'A', 3, 'banudeep', 'm_prudhvi'), ('medium', 'A', 4, 'raju_int', 'raju_partner'),
    ('medium', 'B', 1, 'visakh', 'vijay_anand'), ('medium', 'B', 2, 'yash', 'rudvik'), ('medium', 'B', 3, 'pranav', 'ashok'), ('medium', 'B', 4, 'bharath', 'muzammil'),
    ('medium', 'C', 1, 'abhishek_k', 'vijay_aakash'), ('medium', 'C', 2, 'prithvi', 'nikhil_i'), ('medium', 'C', 3, 'prem', 'deepak_arora'), ('medium', 'C', 4, 'aditya', 'charan'),
    ('medium', 'D', 1, 'rithvik', 'jude'), ('medium', 'D', 2, 'fujju', 'showrya'), ('medium', 'D', 3, 'bavatarak', 'varun'), ('medium', 'D', 4, 'abhin', 'pdr'),

    ('beginner', 'A', 1, 'aryan', 'vedhas'), ('beginner', 'A', 2, 'anil', 'chinthala_raju'), ('beginner', 'A', 3, 'pragnya', 'ajey'),
    ('beginner', 'A', 4, 'ashish', 'akhilesh'), ('beginner', 'A', 5, 'vatsav', 'gangadhar'),
    ('beginner', 'B', 1, 'jaswanth', 'wesley'), ('beginner', 'B', 2, 'vishnu_beg', 'raju_beg'), ('beginner', 'B', 3, 'pradeep', 'santosh'),
    ('beginner', 'B', 4, 'priyanshu', 'kaif'), ('beginner', 'B', 5, 'nikhil_a', 'surya');

  for team in select * from dpc_teams order by cat, grp, pos loop
    select id into p1 from dpc_players where k = team.a;
    select id into p2 from dpc_players where k = team.b;
    if p1 is null or p2 is null then raise exception 'Unknown player key in team % % %', team.cat, team.grp, team.pos; end if;
    e_id := public.host_add_team((cats ->> team.cat)::uuid, p1, p2, 'Deccan Padel Cup 2.0 draw sheet');
    update dpc_teams dt set entry = e_id where dt.cat = team.cat and dt.grp = team.grp and dt.pos = team.pos;
  end loop;

  -- ── draws: groups exactly as on the sheets, then publish ──────────────
  for team in select distinct cat from dpc_teams loop
    c_id := (cats ->> team.cat)::uuid;
    d_id := public.generate_draw(c_id, 'groups_knockout',
              case team.cat when 'medium' then 4 when 'beginner' then 5 else 3 end, 2, 'custom');
    update public.draw_entries de set group_label = t.grp, seed = -(ascii(t.grp) * 10 + t.pos)
      from dpc_teams t where t.entry = de.entry_id and de.draw_id = d_id;
    update public.draw_entries de set seed = -de.seed - 640 where de.draw_id = d_id;       -- A1=11, A2=12 … D4=44
    if exists (select 1 from public.draw_entries where draw_id = d_id and seed <= 0) then
      raise exception 'A team in % was not placed in its group.', team.cat;
    end if;
    perform public.publish_draw(d_id, null, slot_minutes, null);
  end loop;

  -- ── order of play: 2 courts, nobody on court twice in the same slot, and
  -- (where possible) nobody playing two slots in a row. Groups go round by
  -- round, categories interleaved.
  loop
    guard := guard + 1;
    exit when guard > 400;
    select count(*) into pending from public.matches
     where tournament_id = t_id and stage = 'group' and scheduled_at is null;
    exit when pending = 0;
    busy := '{}'; used := 0;
    for placed in select unnest(array[false, true]) loop       -- pass 1: rested players only; pass 2: anyone free
      for m in select id, array[a1, a2, b1, b2] as ps from public.matches
                where tournament_id = t_id and stage = 'group' and scheduled_at is null
                order by draw_round, group_label, category_id, id loop
        exit when used >= array_length(courts, 1);
        continue when m.ps && busy;
        continue when not placed and m.ps && last_busy;
        used := used + 1;
        update public.matches set court = courts[used],
               scheduled_at = first_match + make_interval(mins => slot * slot_minutes),
               played_on = (first_match + make_interval(mins => slot * slot_minutes))::date
         where id = m.id;
        busy := busy || m.ps;
      end loop;
    end loop;
    last_busy := busy;
    slot := slot + 1;
  end loop;

  raise notice 'Deccan Padel Cup 2.0 loaded: tournament %, % teams, % group matches over % slots (last group slot starts %).',
    t_id, (select count(*) from dpc_teams),
    (select count(*) from public.matches where tournament_id = t_id),
    slot, to_char((first_match + make_interval(mins => (slot - 1) * slot_minutes)) at time zone 'Asia/Kolkata', 'HH24:MI');
end
$$;

commit;

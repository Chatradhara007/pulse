-- CCPL Season 2 (Centre Court Pickleball League, Hyderabad) on PULSE.
-- Source: thehpl.in (Season 2 teams, rosters and fixtures), read 17 Oct 2026.
--
-- Run ONCE in the Supabase SQL editor, AFTER the migrations up to
-- 20261020000100_league_matchday.sql. Change host_email below first: that
-- account becomes the tournament's host and must already have host access.
--
-- Format: 8 franchises, single round robin over 7 matchdays (28 battles).
-- Each battle: MD, WD, MS, WS, MD 2, XD, each one game to 15, win by 2,
-- side-out scoring. At 3-3 a Game Breaker decides it (set here as a whole-team
-- game to 25, win by 2, rally scoring: change it on the Draw tab if CCPL's
-- rule differs). 3 points per battle won; top 4 qualify for the playoffs.
-- Line-ups are not in the data: the volunteer picks them at the court.

do $$
declare
  host_email text := 'CHANGE_ME@gmail.com';          -- <-- the host's Gmail
  host uuid;
  t_id uuid;
  c_id uuid;
  r record;
  pid text;
  sid uuid;
begin
  select id into host from auth.users where lower(email) = lower(host_email);
  if host is null then raise exception 'No account for %. Sign in to PULSE with it once, then run this again.', host_email; end if;
  if exists (select 1 from public.tournaments where name = 'CCPL Season 2' and sport = 'pickleball') then
    raise exception 'CCPL Season 2 is already on PULSE.';
  end if;

  insert into public.tournaments (name, venue, description, starts_on, ends_on, host_user, sport, pb_system, status)
  values ('CCPL Season 2', 'Centre Court, Hyderabad',
          'Centre Court Pickleball League, Season 2. 8 franchises, round robin over 7 matchdays, top 4 to the playoffs. Line-ups are revealed at the court.',
          date '2026-10-18', date '2026-11-28', host, 'pickleball', 'sideout', 'draft')
  returning id into t_id;
  insert into public.tournament_courts (tournament_id, name, sort) values (t_id, 'Center Court', 1), (t_id, 'Side Court', 2);

  insert into public.tournament_categories (tournament_id, division, level, max_teams, entry_fee, format, scoring,
                                            league_rubbers, league_deciders, league_min_apps,
                                            league_decider_rules, league_decider_system, league_decider_team)
  values (t_id, 'OD', 'pro', 8, 0, 'league',
          '{"sport":"pickleball","best_of":1,"points":15,"win_by":2,"cap":0,"decider_points":0}',
          '{MD,WD,MS,WS,MD,XD}', true, 0,
          public.pb_rules('{"sport":"pickleball","best_of":1,"points":25,"win_by":2,"cap":0,"decider_points":0}')::text, 'rally', true)
  returning id into c_id;

  -- players: reuse a PULSE player with the same name and gender, else create one
  for r in select * from (values
    ('The Mavericks', 'Sreekar Mothukuri', 'M', true),
    ('The Mavericks', 'Siddharth Reddy Vaada', 'M', false),
    ('The Mavericks', 'Sama Sathwika', 'F', false),
    ('The Mavericks', 'Kavya Kundavarapu', 'F', false),
    ('The Mavericks', 'Rohan Kumar', 'M', false),
    ('The Mavericks', 'Gyan Grahith Movva', 'M', false),
    ('The Mavericks', 'Thaniya', 'F', false),
    ('The Mavericks', 'Aahan Reddy Budidha', 'M', false),
    ('The Mavericks', 'Vinayak Kaza', 'M', false),
    ('The Mavericks', 'Mohammed Amaan', 'M', false),
    ('The Chargers', 'Nikit M Reddy', 'M', true),
    ('The Chargers', 'Padma Veda Manikonda', 'F', false),
    ('The Chargers', 'Thamin Ansari', 'M', false),
    ('The Chargers', 'Dhruva Hegde', 'M', false),
    ('The Chargers', 'Sayam Bothra', 'M', false),
    ('The Chargers', 'Dhanush', 'M', false),
    ('The Chargers', 'Deepti Iyer', 'F', false),
    ('The Chargers', 'Srikar Alla', 'M', false),
    ('The Chargers', 'S D Tohipka Gangboir', 'F', false),
    ('The Chargers', 'Prajwal Reddy Patlolla', 'M', false),
    ('Dasos Dynamos', 'Vivek Reddy Priyadarshini', 'M', true),
    ('Dasos Dynamos', 'Soli Colah', 'M', false),
    ('Dasos Dynamos', 'Vikram Lagadapati', 'M', false),
    ('Dasos Dynamos', 'Malishka', 'F', false),
    ('Dasos Dynamos', 'Diya Mattipati', 'F', false),
    ('Dasos Dynamos', 'Kaushal Pujala', 'M', false),
    ('Dasos Dynamos', 'Nikitha Yenibera', 'F', false),
    ('Dasos Dynamos', 'Tanisq Mallpani', 'M', false),
    ('Dasos Dynamos', 'Siddharth Alapati', 'M', false),
    ('Dasos Dynamos', 'Sai Rushi', 'M', false),
    ('Starry Smashers', 'Heman', 'M', false),
    ('Starry Smashers', 'Shiva Pranay Reddy', 'M', false),
    ('Starry Smashers', 'C Prajeeth Reddy', 'M', false),
    ('Starry Smashers', 'Darshini K', 'F', false),
    ('Starry Smashers', 'Anand Vijay', 'M', false),
    ('Starry Smashers', 'Sarvani Chintalapalli', 'F', false),
    ('Starry Smashers', 'RahulReddy Chilumula', 'M', false),
    ('Starry Smashers', 'Siddharth Reddy', 'M', false),
    ('Starry Smashers', 'Girish Karri', 'M', false),
    ('Starry Smashers', 'Abhaya Vemuri', 'F', true),
    ('Keerthi Warriors', 'Gopi Nath Reddy', 'M', true),
    ('Keerthi Warriors', 'Apurva Vemuri', 'F', false),
    ('Keerthi Warriors', 'Trishank Gupta', 'M', false),
    ('Keerthi Warriors', 'Gia Gandhi', 'F', false),
    ('Keerthi Warriors', 'Anutej Reddy', 'M', false),
    ('Keerthi Warriors', 'Kushaalvarma.N Namburi', 'M', false),
    ('Keerthi Warriors', 'Satwick Vinta', 'M', false),
    ('Keerthi Warriors', 'Payyavula Bhavya', 'F', false),
    ('Keerthi Warriors', 'Rohan Karthik Vunnam', 'M', false),
    ('Keerthi Warriors', 'Rohith Gadde', 'M', false),
    ('The Raptors', 'Karunesh Reddy', 'M', true),
    ('The Raptors', 'Vijaytej Raju Gangapatnam', 'M', false),
    ('The Raptors', 'Rishabh Rama Kumar', 'M', false),
    ('The Raptors', 'Fayrouz Zaidi', 'F', false),
    ('The Raptors', 'Shriya Kontham', 'F', false),
    ('The Raptors', 'Akshath Kumar', 'M', false),
    ('The Raptors', 'Koneru Nithin', 'M', false),
    ('The Raptors', 'Shrenik Reddy', 'M', false),
    ('The Raptors', 'Bathuku Abhishek Yadav', 'M', false),
    ('The Raptors', 'Kanukula Avanthika Reddy', 'F', false),
    ('The Titans', 'Nikhil Tummalapalli', 'M', true),
    ('The Titans', 'VVS Basanth Pedapati', 'M', false),
    ('The Titans', 'Muni Ananth Mani', 'M', false),
    ('The Titans', 'Dinesh Kilaru', 'M', false),
    ('The Titans', 'Shivani Amineni', 'F', false),
    ('The Titans', 'Dharanidhar Reddy', 'M', false),
    ('The Titans', 'V. Hansh', 'M', false),
    ('The Titans', 'Veda Raju Prapurna', 'F', false),
    ('The Titans', 'Datla Ashritha Raju', 'F', false),
    ('The Titans', 'Sravya Shivani Chilakalapudi', 'F', false),
    ('All Stars', 'Sameer Varma', 'M', true),
    ('All Stars', 'Sanjana Sirimalla', 'F', false),
    ('All Stars', 'Eshita Raju Kalidindi', 'F', false),
    ('All Stars', 'Niesha Enja', 'F', false),
    ('All Stars', 'Minal Shaik Kalyan', 'F', false),
    ('All Stars', 'Kritin Reddy Kothapally', 'M', false),
    ('All Stars', 'Macherla Theertha Shashank', 'M', false),
    ('All Stars', 'Siddharth Ravipati', 'M', false),
    ('All Stars', 'Vishnu Vardhan', 'M', false),
    ('All Stars', 'Bhaskar Paramatmuni', 'M', false)
  ) as v(team, name, gender, captain) loop
    select id into sid from public.squads where category_id = c_id and name = r.team;
    if sid is null then insert into public.squads (category_id, name) values (c_id, r.team) returning id into sid; end if;
    select id into pid from public.players
     where lower(full_name) = lower(r.name) and gender = r.gender::public.gender and merged_into is null and removed_at is null
     order by created_at limit 1;
    if pid is null then
      insert into public.players (full_name, gender, city) values (r.name, r.gender::public.gender, 'Hyderabad') returning id into pid;
    end if;
    insert into public.squad_players (squad_id, category_id, player_id) values (sid, c_id, pid);
    if r.captain then update public.squads set captain = pid where id = sid; end if;
  end loop;

  -- the 28 battles, as published (courts are only published for matchday 1)
  for r in select * from (values
    (1, 'Dasos Dynamos', 'The Raptors', timestamptz '2026-10-18 16:00+05:30', 'Side Court'),
    (1, 'The Mavericks', 'The Titans', timestamptz '2026-10-18 16:00+05:30', 'Center Court'),
    (1, 'All Stars', 'Keerthi Warriors', timestamptz '2026-10-18 20:00+05:30', 'Side Court'),
    (1, 'The Chargers', 'Starry Smashers', timestamptz '2026-10-18 20:00+05:30', 'Center Court'),
    (2, 'Dasos Dynamos', 'Starry Smashers', timestamptz '2026-10-24 16:00+05:30', ''),
    (2, 'All Stars', 'The Raptors', timestamptz '2026-10-24 16:00+05:30', ''),
    (2, 'Keerthi Warriors', 'The Mavericks', timestamptz '2026-10-24 20:00+05:30', ''),
    (2, 'The Chargers', 'The Titans', timestamptz '2026-10-24 20:00+05:30', ''),
    (3, 'All Stars', 'The Chargers', timestamptz '2026-10-31 16:00+05:30', ''),
    (3, 'The Mavericks', 'Starry Smashers', timestamptz '2026-10-31 16:00+05:30', ''),
    (3, 'The Titans', 'The Raptors', timestamptz '2026-10-31 20:00+05:30', ''),
    (3, 'Dasos Dynamos', 'Keerthi Warriors', timestamptz '2026-10-31 20:00+05:30', ''),
    (4, 'Keerthi Warriors', 'Starry Smashers', timestamptz '2026-11-07 16:00+05:30', ''),
    (4, 'Dasos Dynamos', 'The Titans', timestamptz '2026-11-07 16:00+05:30', ''),
    (4, 'The Mavericks', 'All Stars', timestamptz '2026-11-07 20:00+05:30', ''),
    (4, 'The Chargers', 'The Raptors', timestamptz '2026-11-07 20:00+05:30', ''),
    (5, 'All Stars', 'The Titans', timestamptz '2026-11-14 16:00+05:30', ''),
    (5, 'The Chargers', 'Keerthi Warriors', timestamptz '2026-11-14 16:00+05:30', ''),
    (5, 'Dasos Dynamos', 'The Mavericks', timestamptz '2026-11-14 20:00+05:30', ''),
    (5, 'Starry Smashers', 'The Raptors', timestamptz '2026-11-14 20:00+05:30', ''),
    (6, 'The Chargers', 'The Mavericks', timestamptz '2026-11-21 16:00+05:30', ''),
    (6, 'Keerthi Warriors', 'The Raptors', timestamptz '2026-11-21 16:00+05:30', ''),
    (6, 'All Stars', 'Dasos Dynamos', timestamptz '2026-11-21 20:00+05:30', ''),
    (6, 'Starry Smashers', 'The Titans', timestamptz '2026-11-21 20:00+05:30', ''),
    (7, 'The Mavericks', 'The Raptors', timestamptz '2026-11-28 16:00+05:30', ''),
    (7, 'All Stars', 'Starry Smashers', timestamptz '2026-11-28 16:00+05:30', ''),
    (7, 'Keerthi Warriors', 'The Titans', timestamptz '2026-11-28 20:00+05:30', ''),
    (7, 'Dasos Dynamos', 'The Chargers', timestamptz '2026-11-28 20:00+05:30', '')
  ) as v(md, home, away, starts_at, court) loop
    insert into public.ties (category_id, round, home, away, scheduled_on, starts_at, court)
    values (c_id, r.md, (select id from public.squads where category_id = c_id and name = r.home),
            (select id from public.squads where category_id = c_id and name = r.away),
            (r.starts_at at time zone 'Asia/Kolkata')::date, r.starts_at, r.court)
    returning id into sid;
    insert into public.tie_rubbers (tie_id, no, kind)
    select sid, o, k from unnest(array['MD','WD','MS','WS','MD','XD']) with ordinality u(k, o);
  end loop;

  update public.tournaments set status = 'closed' where id = t_id;   -- public; the host presses Start on match day
  raise notice 'CCPL Season 2 created: /host/t/%', t_id;
end
$$;

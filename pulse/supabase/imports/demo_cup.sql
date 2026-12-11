-- PULSE Demo Cup: a mock padel tournament for walkthroughs and demos.
--
-- Run ONCE in the Supabase SQL editor. Change the three emails below first.
--   host_email      your host Gmail (must have signed in once and have host access)
--   partner_email   a second Gmail to play the food stall (signed in once), or leave '' to skip
--   volunteer_email a Gmail to score as a volunteer (signed in once is NOT needed), or leave ''
--
-- What it creates
--   * "PULSE Demo Cup (mock)" for today, status: registration open (public)
--   * Court 1, Court 2
--   * Men's Doubles · Medium, 8 confirmed teams (16 demo players, all named "Demo …")
--   * a volunteer scorer for both courts
--   * a food place "Rally Café (demo)" with a 10-item menu, owned by partner_email,
--     ready for the host to invite from Food & drinks
-- It is never recognised, so it never touches real ratings.
-- To remove everything afterwards, run supabase/imports/demo_cup_remove.sql.

do $$
declare
  host_email      text := 'CHANGE_ME@gmail.com';   -- <-- host Gmail
  partner_email   text := '';                      -- <-- food stall Gmail (optional)
  volunteer_email text := '';                      -- <-- volunteer Gmail (optional)
  host uuid; partner_user uuid; fp uuid;
  t_id uuid; c_id uuid; e_id uuid; p1 text; p2 text;
  r record;
begin
  select id into host from auth.users where lower(email) = lower(host_email);
  if host is null then raise exception 'No account for %. Sign in to PULSE with it once, then run this again.', host_email; end if;
  if exists (select 1 from public.tournaments where name = 'PULSE Demo Cup (mock)' and status not in ('cancelled')) then
    raise exception 'PULSE Demo Cup (mock) already exists. Run demo_cup_remove.sql first to start over.';
  end if;

  insert into public.tournaments (name, venue, description, starts_on, ends_on, host_user, sport, status)
  values ('PULSE Demo Cup (mock)', 'The Rally Club, Hyderabad',
          'A mock event for demos. Results here are not real and never count toward ratings.',
          (now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, host, 'padel', 'open')
  returning id into t_id;

  insert into public.tournament_courts (tournament_id, name, sort) values (t_id, 'Court 1', 1), (t_id, 'Court 2', 2);

  insert into public.tournament_categories (tournament_id, division, level, max_teams, format)
  values (t_id, 'MD', 'medium', 8, 'groups_knockout') returning id into c_id;

  for r in select * from (values
    ('Demo Arjun Rao', 'Demo Karthik Reddy'), ('Demo Vikram Shah', 'Demo Rohan Mehta'),
    ('Demo Aditya Varma', 'Demo Sai Kiran'), ('Demo Nikhil Jain', 'Demo Pranav Iyer'),
    ('Demo Rahul Nair', 'Demo Siddharth Das'), ('Demo Harsha Gupta', 'Demo Manoj Kumar'),
    ('Demo Teja Prasad', 'Demo Akhil Menon'), ('Demo Varun Bose', 'Demo Kiran Patel')
  ) as v(a, b) loop
    insert into public.players (full_name, gender) values (r.a, 'M') returning id into p1;
    insert into public.players (full_name, gender) values (r.b, 'M') returning id into p2;
    insert into public.entries (tournament_id, category_id, status, created_by, confirmed_at)
    values (t_id, c_id, 'confirmed', p1, now()) returning id into e_id;
    insert into public.entry_players (entry_id, tournament_id, division, player_id, level_at_entry)
    values (e_id, t_id, 'MD', p1, 'medium'), (e_id, t_id, 'MD', p2, 'medium');
  end loop;

  if btrim(volunteer_email) <> '' then
    insert into public.tournament_scorers (tournament_id, email, courts, granted_by)
    values (t_id, lower(btrim(volunteer_email)), array['Court 1', 'Court 2'], host);
  end if;

  if btrim(partner_email) <> '' then
    select id into partner_user from auth.users where lower(email) = lower(partner_email);
    if partner_user is null then raise exception 'No account for %. Sign in to PULSE with it once (or leave partner_email empty).', partner_email; end if;
    select id into fp from public.food_partners where owner_user = partner_user;
    if fp is null then
      insert into public.food_partners (owner_user, name, area, cuisines, phone, upi_id, pay_upi, pay_counter, verified)
      values (partner_user, 'Rally Café (demo)', 'Jubilee Hills', array['Chai & snacks', 'Juices & smoothies'],
              '9999999999', 'rallycafe@okhdfcbank', true, true, true)
      returning id into fp;
      insert into public.food_partner_items (partner_id, section, name, price, veg, sort) values
        (fp, 'Drinks', 'Masala chai', 30, true, 1), (fp, 'Drinks', 'Filter coffee', 40, true, 2),
        (fp, 'Drinks', 'Fresh lime soda', 60, true, 3), (fp, 'Drinks', 'Watermelon juice', 80, true, 4),
        (fp, 'Drinks', 'Electrolyte water', 50, true, 5),
        (fp, 'Snacks', 'Veg puff', 40, true, 6), (fp, 'Snacks', 'Samosa (2)', 40, true, 7),
        (fp, 'Snacks', 'Chicken sandwich', 120, false, 8), (fp, 'Snacks', 'Paneer wrap', 140, true, 9),
        (fp, 'Snacks', 'Banana & peanut butter toast', 90, true, 10);
    end if;
  end if;

  raise notice 'PULSE Demo Cup created: /host/t/%', t_id;
end
$$;

-- Registration, eligibility and role rules, exercised as real users.
-- Run: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

-- ── fixtures (as postgres) ─────────────────────────────────────────────
-- auth users: admin, host, an outsider, 5 men, 2 women
insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@pgtap.test',   now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', 'host@pgtap.test',    now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000c', 'nobody@pgtap.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000001', 'm1@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000002', 'm2@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000003', 'm3@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000004', 'm4@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000005', 'm5@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000006', 'w1@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000000000007', 'w2@pgtap.test', now(), 'authenticated', 'authenticated');
insert into public.admins (email) values ('admin@pgtap.test');
insert into public.host_grants (email) values ('host@pgtap.test');

insert into public.players (id, user_id, full_name, gender) values
  ('T_M1', '00000000-0000-0000-0000-000000000001', 'Pro Man',      'M'),
  ('T_M2', '00000000-0000-0000-0000-000000000002', 'Mid Man',      'M'),
  ('T_M3', '00000000-0000-0000-0000-000000000003', 'Beg Man',      'M'),
  ('T_M4', '00000000-0000-0000-0000-000000000004', 'Unrated Man',  'M'),
  ('T_M5', '00000000-0000-0000-0000-000000000005', 'Beg Man Two',  'M'),
  ('T_W1', '00000000-0000-0000-0000-000000000006', 'Mid Woman',    'F'),
  ('T_W2', '00000000-0000-0000-0000-000000000007', 'Unrated Woman','F');
insert into public.player_contacts (player_id, email, phone)
select id, lower(replace(id, 'T_', '')) || '@pgtap.test', '9000000000' from public.players where id like 'T\_%';

-- these tests check levels from rating bands (20261203000200 defaults to the level played)
update public.rating_settings set levels_from = 'rating';
update public.rating_settings set review_runs = false;   -- publish straight away (review is tested in 22)
-- a published rating run: M1 pro, M2 medium, M3/M5 beginner, W1 medium; M4/W2 unrated
insert into public.rating_runs (status) values ('running');
insert into public.player_ratings (run_id, player_id, rating, sd, seedable, n_matches, n_partners, entry_category)
select (select max(id) from public.rating_runs), p, r, 0.5, true, 10, 3, 'Intermediate'
from (values ('T_M1', 7.0), ('T_M2', 5.0), ('T_M3', 3.0), ('T_M5', 3.5), ('T_W1', 4.5)) v(p, r);
select public.publish_rating_run((select max(id) from public.rating_runs));

insert into public.tournaments (id, name, starts_on, ends_on, host_user, status) values
  ('10000000-0000-0000-0000-000000000001', 'Test Open', current_date + 7, current_date + 8,
   '00000000-0000-0000-0000-00000000000b', 'open');
insert into public.tournament_categories (id, tournament_id, division, level, max_teams) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'MD', 'beginner', 8),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'MD', 'medium', 8),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'MD', 'pro', 8),
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'XD', 'medium', 8),
  ('20000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', 'WD', 'beginner', 8);

-- ── levels ──────────────────────────────────────────────────────────────
select is(public.player_level('T_M1', 'MD'), 'pro'::public.level, 'rating 7.0 → Pro');
select is(public.player_level('T_M2', 'MD'), 'medium'::public.level, 'rating 5.0 → Medium');
select is(public.player_level('T_M3', 'MD'), 'beginner'::public.level, 'rating 3.0 → Beginner');
select is(public.player_level('T_M4', 'MD'), null::public.level, 'no rating, no floor → unrated');
select is(public.player_level('T_W1', 'XD'), 'medium'::public.level, 'women get Mixed levels too');

-- ── as Pro Man ─────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;

select is((select allowed from public.eligible_categories('10000000-0000-0000-0000-000000000001')
           where division = 'MD' and level = 'medium'), false, 'Pro cannot pick Medium');
select is((select reason from public.eligible_categories('10000000-0000-0000-0000-000000000001')
           where division = 'MD' and level = 'medium'),
          'You''re rated Advanced, so Intermediate isn''t available.', 'and is told why');
select is((select allowed from public.eligible_categories('10000000-0000-0000-0000-000000000001')
           where division = 'MD' and level = 'pro'), true, 'Pro can pick Pro');
select throws_ok($$ select public.grant_host('x@gmail.com', 'because') $$, '42501', null,
                 'a player cannot grant host access');
select throws_ok($$ update public.audit_log set reason = 'x' $$, null, null,
                 'players cannot touch the audit log');
select is((select count(*)::int from public.player_contacts where player_id <> 'T_M1'), 0,
          'a player sees only their own contact details');

-- ── as Mid Man: the sandbagging case ──────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}', true);

select is((select array_agg(level order by level) from public.eligible_categories('10000000-0000-0000-0000-000000000001')
           where division = 'MD' and allowed), array['medium', 'pro']::public.level[],
          'Medium player may enter Medium or Pro');
select throws_ok($$ select public.register_team('20000000-0000-0000-0000-000000000002', 'T_M1') $$,
                 'P0001', 'You can''t play Intermediate with an Advanced partner. Change category or partner.',
                 'Medium + Pro partner in Medium is refused');
select is((select status from public.search_partners('20000000-0000-0000-0000-000000000002', 'Pro')
           where player_id = 'T_M1'), 'ineligible', 'search marks the Pro partner ineligible for Medium');
select is((select count(*)::int from public.search_partners('20000000-0000-0000-0000-000000000002', 'Woman')), 0,
          'Men''s partner search shows no women');
select lives_ok($$ select public.register_team('20000000-0000-0000-0000-000000000003', 'T_M1') $$,
                'Medium + Pro may enter Pro');

-- ── as Beg Man ─────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}', true);

select is((select array_agg(level order by level) from public.eligible_categories('10000000-0000-0000-0000-000000000001')
           where division = 'MD' and allowed), array['beginner', 'medium', 'pro']::public.level[],
          'Beginner may enter every Men''s category');
select is((select status from public.search_partners('20000000-0000-0000-0000-000000000001', 'Mid Man')
           where player_id = 'T_M2'), 'ineligible', 'a Medium player entered elsewhere is ineligible for Beginner (by level, not because of the other entry)');
select throws_ok($$ select public.register_team('20000000-0000-0000-0000-000000000001', 'T_M2') $$,
                 'P0001', 'You can''t play Beginner with an Intermediate partner. Change category or partner.', 'cannot pick a partner rated above the category');
select is(public.team_block_reason('20000000-0000-0000-0000-000000000001', 'T_M3', 'T_M4'), null,
          'an unrated partner may enter Beginner (a first event has nobody rated yet)');
select lives_ok($$ select public.register_team('20000000-0000-0000-0000-000000000001', 'T_M5') $$,
                'Beginner + Beginner may enter Beginner');
select throws_ok($$ select public.register_team('20000000-0000-0000-0000-000000000001', 'T_M4') $$,
                 'P0001', 'You''re already registered in this category.', 'but nobody enters the same category twice');
select throws_ok($$ select public.register_team('20000000-0000-0000-0000-000000000004', 'T_M5') $$,
                 'P0001', 'Mixed needs one man and one woman.', 'Mixed needs one man and one woman');
select lives_ok($$ select public.register_team('20000000-0000-0000-0000-000000000004', 'T_W1') $$,
                'Beginner man + Medium woman may enter Mixed Medium');

-- ── as Beg Man Two: accept the invitation ─────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000005","role":"authenticated"}', true);
select is(public.respond_partner_request(
            (select id from public.partner_requests where to_player = 'T_M5' and status = 'pending'), true),
          'accepted', 'partner accepts');

reset role;
select is((select e.status from public.entries e join public.partner_requests r on r.entry_id = e.id
           where r.to_player = 'T_M5'), 'confirmed'::public.entry_status, 'the team is confirmed');
-- in-app since 20261207000400 (see 26_in_app_notifications)
select is((select count(*)::int from public.notifications where kind = 'registration_confirmed'
           and player_id in ('T_M3', 'T_M5')), 2, 'both players get a confirmation notification');
select is((select count(*)::int from public.notifications where kind = 'partner_request'
           and player_id = 'T_M5'), 1, 'the partner got a request notification');

-- ── as Unrated Man ─────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.register_solo('20000000-0000-0000-0000-000000000001') $$,
                'unrated may enter Beginner solo');
select lives_ok($$ select public.register_solo('20000000-0000-0000-0000-000000000002') $$,
                'unrated may join the Medium random-teammate pool');

-- ── as the host ────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
select throws_ok($$ select public.grant_host('x@gmail.com', 'because') $$, '42501', null,
                 'a host cannot grant host access');
select throws_ok($$ select public.recognise_tournament('10000000-0000-0000-0000-000000000001', true, 'mine') $$,
                 '42501', null, 'a host cannot make their own tournament count');
select is((select count(*)::int from public.player_contacts where player_id like 'T\_M%'), 4,
          'the host sees contacts of their entrants only');

-- ── as an outsider ─────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', true);
select throws_ok($$ select public.set_tournament_status('10000000-0000-0000-0000-000000000001', 'closed') $$,
                 '42501', null, 'a non-host cannot run someone''s tournament');
select throws_ok($$ select public.create_tournament('x', '', '', current_date, current_date, null,
                    '[{"division":"MD","level":"pro","max_teams":8}]') $$,
                 '42501', null, 'a non-host cannot create tournaments');

-- ── as the admin ───────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
select throws_ok($$ select public.grant_host('new.host@gmail.com', '') $$, '22023', null,
                 'admin actions need a reason');
select lives_ok($$ select public.grant_host('New.Host@Gmail.com', 'runs Saturday Americanos') $$,
                'admin grants host access to a Gmail');
select lives_ok($$ select public.set_level_floor('T_M3', 'MD', 'pro', 'known county player') $$,
                'admin sets a Pro floor');
select is(public.player_level('T_M3', 'MD'), 'pro'::public.level, 'the floor lifts the level to Pro');

-- ── anonymous ──────────────────────────────────────────────────────────
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$ select public.grant_host('x@gmail.com', 'because') $$, '42501', null,
                 'anonymous visitors cannot call admin functions');

select * from finish();
rollback;

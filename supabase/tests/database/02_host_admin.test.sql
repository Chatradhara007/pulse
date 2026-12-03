-- Host and admin rules: scoring ownership, the submit lock, recognition,
-- merges, hysteresis, the duplicate queue.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@pgtap.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'host@pgtap.test',   now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b2', 'other@pgtap.test',  now(), 'authenticated', 'authenticated');
insert into public.admins (email) values ('admin@pgtap.test');
insert into public.host_grants (email) values ('host@pgtap.test'), ('other@pgtap.test');

insert into public.players (id, full_name, gender) values
  ('H1', 'Anil Kumar', 'M'), ('H2', 'Bala Reddy', 'M'), ('H3', 'Chetan Rao', 'M'), ('H4', 'Dinesh Iyer', 'M'),
  ('H5', 'Anil Kumarr', 'M');   -- a typo duplicate of H1 that never played
insert into public.player_contacts (player_id, phone) values ('H1', '9111111111'), ('H5', null);

insert into public.tournaments (id, name, starts_on, ends_on, host_user, status) values
  ('30000000-0000-0000-0000-000000000001', 'Host Cup', current_date, current_date,
   '00000000-0000-0000-0000-0000000000b1', 'live');
-- third set is a super tie-break: the admin correction below enters 10-8
insert into public.tournament_categories (id, tournament_id, division, level, max_teams, scoring) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'MD', 'medium', 8, 'bo3_stb');
insert into public.entries (id, tournament_id, category_id, status, created_by) values
  ('50000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 'confirmed', 'H1'),
  ('50000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 'confirmed', 'H3');
insert into public.entry_players (entry_id, tournament_id, division, player_id) values
  ('50000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'MD', 'H1'),
  ('50000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'MD', 'H2'),
  ('50000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'MD', 'H3'),
  ('50000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'MD', 'H4');

-- ── the host runs the match ────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
set local role authenticated;

select lives_ok($$ select public.create_match('40000000-0000-0000-0000-000000000001',
  '50000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002') $$, 'host creates a match');
select lives_ok($$ select public.update_live_score((select id from public.matches where tournament_id = '30000000-0000-0000-0000-000000000001'), '[[6,4],[3,2]]', 'live',
  '{"points":"30-15","serving":"a"}') $$, 'host enters a live score');
reset role;
select is((select games_a || '-' || games_b from public.matches where tournament_id = '30000000-0000-0000-0000-000000000001'), '9-6', 'match games = sum of the sets (games, not sets)');
select is((select status::text from public.matches where tournament_id = '30000000-0000-0000-0000-000000000001'), 'live', 'the match is live');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.update_live_score((select id from public.matches where tournament_id = '30000000-0000-0000-0000-000000000001'), '[[6,4]]', 'voided') $$,
  '42501', null, 'a host cannot void a match');
select throws_ok($$ select public.submit_tournament('30000000-0000-0000-0000-000000000001') $$,
  'P0001', 'Mark the tournament completed before submitting results.', 'cannot submit before completing');
select lives_ok($$ select public.update_live_score((select id from public.matches where tournament_id = '30000000-0000-0000-0000-000000000001'), '[[6,4],[6,2]]', 'final') $$, 'host finishes the match');
select lives_ok($$ select public.set_tournament_status('30000000-0000-0000-0000-000000000001', 'completed') $$, 'host completes');
select lives_ok($$ select public.submit_tournament('30000000-0000-0000-0000-000000000001') $$, 'host submits');
select throws_ok($$ select public.update_live_score((select id from public.matches where tournament_id = '30000000-0000-0000-0000-000000000001'), '[[0,6],[0,6]]', 'final') $$,
  '42501', null, 'after submitting, the host cannot change the score');
select lives_ok($$ select public.set_match_details((select id from public.matches where tournament_id = '30000000-0000-0000-0000-000000000001'), 'https://youtu.be/dQw4w9WgXcQ') $$,
  'but can still add a video link');
select throws_ok($$ select public.set_match_details((select id from public.matches where tournament_id = '30000000-0000-0000-0000-000000000001'), 'https://evil.example/x') $$,
  '22023', null, 'only YouTube links are accepted');

-- ── another host cannot touch it ──────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}', true);
select throws_ok($$ select public.set_match_details((select id from public.matches where tournament_id = '30000000-0000-0000-0000-000000000001'), 'https://youtu.be/dQw4w9WgXcQ') $$,
  '42501', null, 'a different host cannot edit this tournament');

-- ── admin ──────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select lives_ok($$ select public.recognise_tournament('30000000-0000-0000-0000-000000000001', true, 'checked with host') $$,
  'admin recognises the tournament');
reset role;
select is((select count(*)::int from public.rating_runs where status = 'queued'), 1, 'recognising queues a rating run');
select is((select count(*)::int from public.rating_matches_v where tournament_id = '30000000-0000-0000-0000-000000000001'), 1, 'the engine now sees the match');
select is((select games_a || '-' || games_b from public.rating_matches_v where tournament_id = '30000000-0000-0000-0000-000000000001'), '12-6', 'as total games');
set local role authenticated;
select lives_ok($$ select public.admin_edit_score((select id from public.matches where tournament_id = '30000000-0000-0000-0000-000000000001'), '[[6,4],[4,6],[10,8]]', 'super tie-break typo') $$,
  'admin corrects a score');
select throws_ok($$ select public.merge_players('H1', 'H3', 'same guy?') $$, 'P0001',
  'These two appear in the same match, so they are different people.', 'people from the same match can never be merged');
select is((select count(*)::int from public.admin_duplicate_candidates(10) where a = 'H1' and b = 'H5'), 1,
  'a typo duplicate is suggested');
select ok((select confidence < 1 from public.admin_duplicate_candidates(10) where a = 'H1' and b = 'H5'),
  'a missing phone does not inflate confidence to 100%');
select lives_ok($$ select public.merge_players('H5', 'H1', 'typo duplicate') $$, 'admin merges the duplicate');
reset role;
select is(public.resolve_player('H5'), 'H1', 'the merged id resolves to the survivor');

-- ── hysteresis: a Pro only drops once clearly below the line ──────────
update public.rating_settings set levels_from = 'rating', review_runs = false;   -- band levels, published straight away
insert into public.rating_runs (status) values ('running');
insert into public.player_ratings (run_id, player_id, rating, sd, seedable, n_matches, n_partners, entry_category)
values ((select max(id) from public.rating_runs), 'H2', 6.2, 0.5, true, 10, 3, 'Advanced');
select public.publish_rating_run((select max(id) from public.rating_runs));
delete from public.rating_runs where status = 'queued';   -- clear the queue slot
insert into public.rating_runs (status) values ('running');
insert into public.player_ratings (run_id, player_id, rating, sd, seedable, n_matches, n_partners, entry_category)
values ((select max(id) from public.rating_runs), 'H2', 5.85, 0.5, true, 11, 3, 'Advanced');
select public.publish_rating_run((select max(id) from public.rating_runs));
select is(public.player_level('H2', 'MD'), 'pro'::public.level, '5.85 stays Pro (within the 0.25 buffer below 6.00)');

select * from finish();
rollback;

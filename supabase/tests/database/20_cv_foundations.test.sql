-- M1–M4: player CV fields, test events, match video, court calibration.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
 ('00000000-0000-0000-0000-0000000c0001','host@cv.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000c0002','other@cv.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000c0003','p1@cv.test',now(),'authenticated','authenticated');
insert into public.host_grants (email) values ('host@cv.test'), ('other@cv.test');
insert into public.players (id, user_id, full_name, gender) values
 ('PCV01', '00000000-0000-0000-0000-0000000c0003', 'Camera Player', 'M');
insert into public.tournaments (id, name, starts_on, ends_on, host_user) values
 ('00000000-0000-0000-0000-00000000cf01', 'CV Test Cup', '2026-12-26', '2026-12-26', '00000000-0000-0000-0000-0000000c0001');
insert into public.tournament_courts (id, tournament_id, name) values
 ('00000000-0000-0000-0000-00000000cc01', '00000000-0000-0000-0000-00000000cf01', 'Court 1');

-- ── schema ──
select has_column('public', 'players', 'handedness', 'players.handedness');
select has_column('public', 'players', 'video_consent', 'players.video_consent');
select col_default_is('public', 'players', 'dossier_public', 'false', 'dossier is private by default');
select has_column('public', 'tournaments', 'is_test', 'tournaments.is_test');
select has_column('public', 'matches', 'video_offset_ms', 'matches.video_offset_ms');
select has_column('public', 'matches', 'point_scoring_required', 'matches.point_scoring_required');
select has_column('public', 'tournament_courts', 'calibration', 'tournament_courts.calibration');

-- ── M1: the player sets their own play profile and consent ──
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000c0003","role":"authenticated"}',true);
select lives_ok($$ select public.set_my_play_profile('L', 'R') $$, 'player sets handedness and side');
select throws_ok($$ select public.set_my_play_profile('X', 'R') $$, '22023', null, 'bad handedness refused');
select lives_ok($$ select public.set_my_video_consent(true, false) $$, 'player gives video consent');
reset role;
select results_eq($$ select handedness::text, preferred_side::text, video_consent, dossier_public from public.players where id = 'PCV01' $$,
  $$ values ('L', 'R', true, false) $$, 'profile and consent stored');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000c0003","role":"authenticated"}',true);
select lives_ok($$ select public.set_my_video_consent(false, true) $$, 'withdrawing consent');
reset role;
select is((select dossier_public from public.players where id = 'PCV01'), false, 'no public dossier without consent');

-- ── M2: only the host marks a test event ──
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000c0002","role":"authenticated"}',true);
select throws_ok($$ select public.set_tournament_test('00000000-0000-0000-0000-00000000cf01', true) $$, '42501', null,
  'another host cannot mark it');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000c0001","role":"authenticated"}',true);
select lives_ok($$ select public.set_tournament_test('00000000-0000-0000-0000-00000000cf01', true) $$, 'host marks it a test');
reset role;
select is((select is_test from public.tournaments where id = '00000000-0000-0000-0000-00000000cf01'), true, 'is_test stored');

-- ── M4: calibration shape is checked ──
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000c0001","role":"authenticated"}',true);
select throws_ok($$ select public.set_court_calibration('00000000-0000-0000-0000-00000000cc01', '{"H": [[1,0,0],[0,1,0]]}') $$,
  '22023', null, 'not a court_calibration.v1 record');
select throws_ok($$ select public.set_court_calibration('00000000-0000-0000-0000-00000000cc01',
  '{"stamp":{"contract":"court_calibration.v1"},"H":[[1,0,0],[0,1,0]],"reproj_error_m":0.05}') $$,
  '22023', null, 'H must be 3x3');
select lives_ok($$ select public.set_court_calibration('00000000-0000-0000-0000-00000000cc01',
  '{"stamp":{"contract":"court_calibration.v1"},"H":[[1,0,0],[0,1,0],[0,0,1]],"reproj_error_m":0.05}', 'High behind baseline') $$,
  'host saves a valid calibration');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000c0002","role":"authenticated"}',true);
select throws_ok($$ select public.set_court_calibration('00000000-0000-0000-0000-00000000cc01',
  '{"stamp":{"contract":"court_calibration.v1"},"H":[[1,0,0],[0,1,0],[0,0,1]],"reproj_error_m":0.05}') $$,
  '42501', null, 'another host cannot calibrate this court');
reset role;
select isnt((select calibrated_at from public.tournament_courts where id = '00000000-0000-0000-0000-00000000cc01'), null, 'calibrated_at set');

select * from finish();
rollback;

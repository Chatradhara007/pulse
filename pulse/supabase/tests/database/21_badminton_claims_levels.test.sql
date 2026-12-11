-- Badminton (20261203000100), levels from the level played (…0200),
-- claiming an imported profile (20261202000100 + …0300).
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000021a0', 'admin21@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000021b0', 'host21@pgtap.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000021c1', 'imported21@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000021c2', 'newbie21@pgtap.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000021c3', 'other21@pgtap.test', now(), 'authenticated', 'authenticated');
insert into public.admins (email) values ('admin21@pgtap.test');
insert into public.host_grants (email) values ('host21@pgtap.test');
insert into public.players (id, full_name, gender) values
  ('B21M1', 'Kidambi Test', 'M'), ('B21M2', 'Lakshya Test', 'M'),
  ('I21A', 'Hansh', 'M'), ('I21B', 'Vishnu', 'M'), ('I21W', 'Imported Woman', 'F'),
  ('L21B', 'Strong Beginner', 'M'), ('L21A', 'Weak Advanced', 'M');
create temp table ctx (k text primary key, v text);
grant all on ctx to authenticated;
create function pg_temp.v(text) returns text language sql as $$ select v from ctx where k = $1 $$;
create function pg_temp.as_(uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', $1, 'role', 'authenticated')::text, true) $$;

-- ── levels follow the level played ──────────────────────────────────────
update public.rating_settings set review_runs = false;   -- publish straight away (review is tested in 22)
insert into public.rating_runs (status) values ('running');
insert into public.player_ratings (run_id, player_id, rating, sd, seedable, n_matches, n_partners, entry_category)
select (select max(id) from public.rating_runs), p, r, 1.9, false, 5, 1, c
from (values ('L21B', 5.9, 'Beginner'), ('L21A', 3.1, 'Advanced')) v(p, r, c);
select public.publish_rating_run((select max(id) from public.rating_runs));
select is((select level::text from public.player_levels where player_id = 'L21B' and division = 'MD'), 'beginner', 'a Beginner rated 5.9 stays Beginner');
select is((select level::text from public.player_levels where player_id = 'L21A' and division = 'MD'), 'pro', 'an Advanced player rated 3.1 stays Advanced');
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-0000000021c3');
select throws_ok($$ select public.admin_set_levels_source('rating', 'try') $$, '42501', null, 'only admins switch the level source');
select throws_ok($$ update public.rating_settings set levels_from = 'rating' $$, null, null, 'nobody writes the setting directly');
select pg_temp.as_('00000000-0000-0000-0000-0000000021a0');
select lives_ok($$ select public.admin_set_levels_source('rating', 'level gap agreed') $$, 'admin switches to rating bands');
select is((select level::text from public.player_levels where player_id = 'L21B' and division = 'MD'), 'medium', 'then the 5.9 is Intermediate');
select lives_ok($$ select public.admin_set_levels_source('entry', 'back') $$, 'and back');
reset role;

-- ── badminton ───────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-0000000021b0');
select lives_ok($$ insert into ctx select 't', public.create_badminton_tournament('Badminton 21', 'Gachibowli', '', current_date, current_date, null,
  '[{"division":"MS","level":"medium","format":"knockout"},{"division":"XD","level":"medium","format":"round_robin","scoring":"bd_1_21"}]')::text $$, 'host creates a badminton event');
select is((select sport || '/' || pb_system from public.tournaments where id = pg_temp.v('t')::uuid), 'badminton/rally', 'badminton is always rally scoring');
select is((select scoring::jsonb ->> 'cap' from public.tournament_categories where tournament_id = pg_temp.v('t')::uuid and division = 'MS'), '30', 'BWF cap: 30 wins at 29-all');
reset role;
select throws_ok($$ insert into public.tournament_categories (tournament_id, division, level, format, max_teams) values (pg_temp.v('t')::uuid, 'OD', 'beginner', 'americano', 8) $$,
  '22023', null, 'no Americano in badminton');
with x as (insert into public.matches (tournament_id, category_id, played_on, a1, b1)
  select pg_temp.v('t')::uuid, c.id, current_date, 'B21M1', 'B21M2' from public.tournament_categories c
  where c.tournament_id = pg_temp.v('t')::uuid and c.division = 'MS' returning id)
insert into ctx select 'm', id::text from x;
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-0000000021b0');
select lives_ok($$ select public.apply_score(pg_temp.v('m')::uuid, gen_random_uuid(), '{"type":"start","side":"a"}') $$, 'start');
select lives_ok($$ select public.apply_score(pg_temp.v('m')::uuid, gen_random_uuid(), jsonb_build_object('type','rally','side', case when i <= 15 then 'b' else 'a' end))
                   from generate_series(1, 36) i $$, 'game 1: 21-15');
select is((select (sets -> 1)::text || (live_state ->> 'serving') from public.matches where id = pg_temp.v('m')::uuid), '[0, 0]a', 'the game winner serves first in game 2');
select is((select (live_state -> 'timeouts')::text from public.matches where id = pg_temp.v('m')::uuid), '{"a": 0, "b": 0}', 'no timeouts in badminton');
select lives_ok($$ select public.apply_score(pg_temp.v('m')::uuid, gen_random_uuid(), jsonb_build_object('type','rally','side', case when i % 2 = 1 then 'a' else 'b' end))
                   from generate_series(1, 58) i $$, '29-all');
select lives_ok($$ select public.apply_score(pg_temp.v('m')::uuid, gen_random_uuid(), '{"type":"rally","side":"b"}') $$, '30-29');
select is((select (sets -> 1)::text from public.matches where id = pg_temp.v('m')::uuid), '[29, 30]', 'the side reaching 30 wins at 29-all');
select throws_ok($$ select public.apply_score(pg_temp.v('m')::uuid, gen_random_uuid(), '{"type":"game","side":"a"}') $$, '22023', null, 'padel-style game taps are refused');
reset role;
select throws_ok($$ update public.tournaments set recognised = true where id = pg_temp.v('t')::uuid $$, 'P0001', null, 'badminton never counts toward ratings');
select is(public.pb_rules('pb_bo3_11') ->> 'sport', 'pickleball', 'pickleball presets unchanged');

-- ── claims ──────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.as_('00000000-0000-0000-0000-0000000021a0');
select lives_ok($$ select public.admin_set_player_contact('I21A', 'Imported21@pgtap.test', '9876543210', 'from the sheet') $$, 'admin adds an email to an imported player');
select throws_ok($$ select public.admin_set_player_contact('I21B', 'imported21@pgtap.test', null, 'dup') $$, 'P0001', null, 'one email, one player');
select pg_temp.as_('00000000-0000-0000-0000-0000000021c1');
select is(public.complete_profile('Hansh Vardhan', 'M', '9876543210'), 'I21A', 'signing in with that email links to the imported player');
select is((select aliases from public.players where id = 'I21A'), array['Hansh'], 'the imported name stays searchable');

select pg_temp.as_('00000000-0000-0000-0000-0000000021c2');
select lives_ok($$ insert into ctx select 'me', public.complete_profile('Vishnu Vardhan', 'M', '9000000001') $$, 'a newcomer signs up');
select ok(exists (select 1 from public.claim_candidates() where player_id = 'I21B'), 'and is asked: is this you?');
select ok(not exists (select 1 from public.claim_candidates() where player_id = 'I21W'), 'never shown the other gender');
select throws_ok($$ select public.request_claim('I21A') $$, 'P0001', null, 'a profile with an account cannot be claimed');
select lives_ok($$ insert into ctx select 'c', public.request_claim('I21B', 'played DPC')::text $$, 'claim requested');
select throws_ok($$ select public.admin_decide_claim(pg_temp.v('c')::uuid, true, 'me') $$, '42501', null, 'players cannot approve claims');
select is((select count(*) from public.player_claims), 0::bigint, 'claims are invisible to players (row security)');
select pg_temp.as_('00000000-0000-0000-0000-0000000021a0');
select lives_ok($$ select public.admin_decide_claim(pg_temp.v('c')::uuid, true, 'confirmed on call') $$, 'admin approves');
select is((select full_name from public.players where id = 'I21B'), 'Vishnu Vardhan', 'the profile takes the owner''s name');
select ok((select 'Vishnu' = any (aliases) from public.players where id = 'I21B'), 'the organiser''s name is an alias');
select is((select merged_into from public.players where id = pg_temp.v('me')), 'I21B', 'the sign-up record folds into it');
select pg_temp.as_('00000000-0000-0000-0000-0000000021c2');
select is(public.current_player_id(), 'I21B', 'the account now owns the imported profile');

-- gender clash on an email link does not block sign-up
select pg_temp.as_('00000000-0000-0000-0000-0000000021a0');
select lives_ok($$ select public.admin_set_player_contact('I21W', 'other21@pgtap.test', null, 'sheet') $$, 'email on a women''s profile');
select pg_temp.as_('00000000-0000-0000-0000-0000000021c3');
select isnt(public.complete_profile('Other Man', 'M', '9000000002'), 'I21W', 'a man signing in with it gets his own profile, not an error');
reset role;

select finish();
rollback;

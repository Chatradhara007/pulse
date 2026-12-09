-- Draws: generate, publish, automatic advancement, and the bracket never
-- silently disagreeing with its matches after a correction or an undo.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-0000000000b1', 'host@pgtap.test', now(), 'authenticated', 'authenticated');
insert into public.host_grants (email) values ('host@pgtap.test');

insert into public.players (id, full_name, gender) values
  ('K1', 'Kiran One', 'M'), ('K2', 'Kiran Two', 'M'), ('K3', 'Kiran Three', 'M'), ('K4', 'Kiran Four', 'M'),
  ('K5', 'Kiran Five', 'M'), ('K6', 'Kiran Six', 'M'), ('K7', 'Kiran Seven', 'M'), ('K8', 'Kiran Eight', 'M');
insert into public.tournaments (id, name, starts_on, ends_on, host_user, status) values
  ('32000000-0000-0000-0000-000000000001', 'Draw Cup', current_date, current_date,
   '00000000-0000-0000-0000-0000000000b1', 'closed');
insert into public.tournament_categories (id, tournament_id, division, level, max_teams, scoring) values
  ('42000000-0000-0000-0000-000000000001', '32000000-0000-0000-0000-000000000001', 'MD', 'medium', 8, 'one_set');
insert into public.entries (id, tournament_id, category_id, status, created_by)
select ('52000000-0000-0000-0000-00000000000' || i)::uuid, '32000000-0000-0000-0000-000000000001',
       '42000000-0000-0000-0000-000000000001', 'confirmed', 'K' || (2 * i - 1)
from generate_series(1, 4) i;
insert into public.entry_players (entry_id, tournament_id, division, player_id)
select ('52000000-0000-0000-0000-00000000000' || i)::uuid, '32000000-0000-0000-0000-000000000001', 'MD', 'K' || p
from generate_series(1, 4) i, lateral (values (2 * i - 1), (2 * i)) v(p);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);

-- helpers (run as the test owner)
create function pg_temp.m_sets(p uuid) returns jsonb language sql as $$ select sets from public.matches where id = p $$;
create function pg_temp.node(r int, i int) returns public.bracket_nodes language sql as $$
  select n.* from public.bracket_nodes n join public.draws d on d.id = n.draw_id
  where d.category_id = '42000000-0000-0000-0000-000000000001' and n.round = r and n.idx = i $$;
create function pg_temp.score(p_match uuid, p_op text) returns jsonb language sql as $$
  select public.apply_score(p_match, gen_random_uuid(), p_op::jsonb) $$;

set local role authenticated;
select lives_ok($$ select public.generate_draw('42000000-0000-0000-0000-000000000001', 'knockout') $$, 'host generates a knockout draw');
select lives_ok($$ select public.publish_draw((select id from public.draws where category_id = '42000000-0000-0000-0000-000000000001')) $$,
  'and publishes it');
reset role;
select is((select count(*)::int from public.matches where tournament_id = '32000000-0000-0000-0000-000000000001'), 2,
  'publishing creates the two semi-finals');
select is((pg_temp.node(2, 0)).match_id, null, 'no final until both semi-finals are decided');

update public.tournaments set status = 'live' where id = '32000000-0000-0000-0000-000000000001';
set local role authenticated;
select lives_ok($$ select pg_temp.score((pg_temp.node(1, 0)).match_id, '{"type":"set_score","sets":[[6,2]]}');
                   select pg_temp.score((pg_temp.node(1, 0)).match_id, '{"type":"finish"}') $$, 'semi-final 1 finished');
select lives_ok($$ select pg_temp.score((pg_temp.node(1, 1)).match_id, '{"type":"set_score","sets":[[6,3]]}');
                   select pg_temp.score((pg_temp.node(1, 1)).match_id, '{"type":"finish"}') $$, 'semi-final 2 finished');
reset role;
select isnt((pg_temp.node(2, 0)).match_id, null, 'the final is created automatically');
select is(((pg_temp.node(2, 0)).entry_a, (pg_temp.node(2, 0)).entry_b),
          ((pg_temp.node(1, 0)).entry_a, (pg_temp.node(1, 1)).entry_a), 'with both semi-final winners');

-- take semi 2 back (undo) before the final starts: the final disappears
set local role authenticated;
select lives_ok($$ select public.apply_score((pg_temp.node(1, 1)).match_id, gen_random_uuid(), '{"type":"undo","confirm_other":true}') $$,
  'host undoes finishing semi-final 2');
reset role;
select is((pg_temp.node(2, 0)).match_id, null, 'the final is withdrawn while semi-final 2 is open again');
select is((pg_temp.node(2, 0)).entry_b, null, 'and semi-final 2''s team is out of the final slot');
select is((pg_temp.node(2, 0)).entry_a, (pg_temp.node(1, 0)).entry_a, 'semi-final 1''s winner stays in');

-- semi 2 is finished again, the other way round this time
set local role authenticated;
select lives_ok($$ select pg_temp.score((pg_temp.node(1, 1)).match_id, '{"type":"set_score","sets":[[3,6]]}') $$, 'corrected to 3-6');
select lives_ok($$ select pg_temp.score((pg_temp.node(1, 1)).match_id, '{"type":"finish"}') $$, 'and finished');
reset role;
select is((pg_temp.node(2, 0)).entry_b, (pg_temp.node(1, 1)).entry_b, 'the final now has the new winner of semi-final 2');

-- the final starts
set local role authenticated;
select lives_ok($$ select pg_temp.score((pg_temp.node(2, 0)).match_id, '{"type":"start"}') $$, 'the final starts');

-- a correction that does NOT change who won is fine
select lives_ok($$ select pg_temp.score((pg_temp.node(1, 0)).match_id, '{"type":"set_score","sets":[[6,4]]}') $$,
  'semi-final 1 score corrected (same winner) after the final started');
-- a correction that DOES change who won is refused, not silently half-applied
select throws_like($$ select pg_temp.score((pg_temp.node(1, 0)).match_id, '{"type":"set_score","sets":[[4,6]]}') $$,
  '%already started%', 'changing semi-final 1''s winner after the final started is refused');
select throws_like($$ select public.apply_score((pg_temp.node(1, 0)).match_id, gen_random_uuid(), '{"type":"reopen"}') $$,
  '%already started%', 'and so is reopening it');
reset role;
select is((pg_temp.m_sets((pg_temp.node(1, 0)).match_id)), '[[6,4]]'::jsonb, 'semi-final 1 keeps its last valid score');

select * from finish();
rollback;

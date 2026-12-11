-- Host edits a published schedule: court, time, round name, teams; and the
-- knockout slots (names and which group places meet).
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, aud, role) values
 ('00000000-0000-0000-0000-0000000e0101','h@edit.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000e0102','x@edit.test',now(),'authenticated','authenticated');
insert into public.host_grants (email) values ('h@edit.test');
create function pg_temp.as_host() returns void language sql as $$
  select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000e0101","role":"authenticated"}',true) $$;
create table pg_temp.ctx (k text primary key, v text); grant all on pg_temp.ctx to authenticated;
create function pg_temp.v(p text) returns uuid language sql as $$ select v::uuid from pg_temp.ctx where k = p $$;

select pg_temp.as_host();
set local role authenticated;
insert into pg_temp.ctx select 't', public.create_tournament('Edit Cup','','',current_date,current_date,null,'[{"division":"OD","level":"pro","max_teams":12}]')::text;
insert into pg_temp.ctx select 'c', id::text from public.tournament_categories where tournament_id = pg_temp.v('t');
select public.set_courts(pg_temp.v('t'),'[{"name":"Court 1"},{"name":"Court 2"}]');
select public.set_tournament_status(pg_temp.v('t'),'open');
do $$ declare i int; begin for i in 1..12 loop
  perform public.host_add_team(pg_temp.v('c'), public.host_create_player('E A'||i,'M',null), public.host_create_player('E B'||i,'M',null)); end loop; end $$;
insert into pg_temp.ctx select 'd', public.generate_draw(pg_temp.v('c'),'groups_knockout',3,2,'custom')::text;
select public.publish_draw(pg_temp.v('d'), '2026-10-10 08:00+05:30', 25, null);
insert into pg_temp.ctx select 'm', id::text from public.matches where draw_id = pg_temp.v('d') and group_label = 'A' order by scheduled_at limit 1;
insert into pg_temp.ctx select 'a3', entry_id::text from public.draw_entries de where draw_id = pg_temp.v('d') and group_label = 'A'
  and entry_id not in (select entry_a from public.matches where id = pg_temp.v('m') union select entry_b from public.matches where id = pg_temp.v('m'));
insert into pg_temp.ctx select 'b1', entry_id::text from public.draw_entries where draw_id = pg_temp.v('d') and group_label = 'B' limit 1;

-- court, time, name
select lives_ok($$ select public.host_edit_match(pg_temp.v('m'), 'Court 2', '2026-10-10 10:00+05:30', 'Group A · Match 1') $$, 'court, time and name change');
select results_eq($$ select court, scheduled_at, round_label from public.matches where id = pg_temp.v('m') $$,
  $$ values ('Court 2'::text, '2026-10-10 10:00+05:30'::timestamptz, 'Group A · Match 1'::text) $$, 'saved');
-- teams
select lives_ok($$ select public.host_edit_match(pg_temp.v('m'), p_entry_b => pg_temp.v('a3')) $$, 'swap in the third group A team');
select is((select entry_b from public.matches where id = pg_temp.v('m')), pg_temp.v('a3'), 'team B changed');
select is((select b1 from public.matches where id = pg_temp.v('m')),
  (select min(player_id) from public.entry_players where entry_id = pg_temp.v('a3') and active), 'players follow the team');
select throws_ok($$ select public.host_edit_match(pg_temp.v('m'), p_entry_b => pg_temp.v('b1')) $$, 'P0001', null, 'a group B team can''t enter a group A match');
select throws_ok($$ select public.host_edit_match(pg_temp.v('m'), p_entry_b => (select entry_a from public.matches where id = pg_temp.v('m'))) $$,
  '22023', null, 'a team can''t play itself');

-- knockout slots
insert into pg_temp.ctx select 'qf0', id::text from public.bracket_nodes where draw_id = pg_temp.v('d') and round = 1 and idx = 0;
select is((select source_a || 'x' || source_b from public.bracket_nodes where id = pg_temp.v('qf0')), 'A1xC2', 'QF1 starts A1×C2');
select lives_ok($$ select public.host_edit_knockout(pg_temp.v('qf0'), 'QF 1 (Court 1)', null, 'B2') $$, 'rename and move B2 into QF1');
select is((select label from public.bracket_nodes where id = pg_temp.v('qf0')), 'QF 1 (Court 1)', 'renamed');
select results_eq($$ select source_a || 'x' || source_b from public.bracket_nodes where draw_id = pg_temp.v('d') and round = 1 order by idx $$,
  array['A1xB2', 'B1xD2', 'A2xC1', 'C2xD1'], 'B2 and C2 swapped slots');
select throws_ok($$ select public.host_edit_knockout(pg_temp.v('qf0'), null, 'Z1') $$, '22023', null, 'no group Z');
select throws_ok($$ select public.host_edit_knockout(pg_temp.v('qf0'), null, 'A4') $$, '22023', null, 'group A has only 3 teams');
select lives_ok($$ select public.host_edit_knockout((select id from public.bracket_nodes where draw_id = pg_temp.v('d') order by round desc limit 1), 'Grand Final') $$, 'rename the final');
reset role;

-- a stranger and the public can't
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000e0102","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ select public.host_edit_match(pg_temp.v('m'), 'Court 1') $$, '42501', null, 'stranger can''t edit a match');
select throws_ok($$ select public.host_edit_knockout(pg_temp.v('qf0'), 'Mine') $$, '42501', null, 'stranger can''t edit the knockout');
reset role;
set local role anon;
select throws_ok($$ select public.host_edit_match(pg_temp.v('m'), 'Court 1') $$, '42501', null, 'public can''t either');
reset role;

-- once started, teams are fixed (court still movable)
select pg_temp.as_host();
set local role authenticated;
select public.set_tournament_status(pg_temp.v('t'),'live');
select public.apply_score(pg_temp.v('m'), gen_random_uuid(), '{"type":"start"}');
select throws_ok($$ select public.host_edit_match(pg_temp.v('m'), p_entry_b => (select entry_b from public.matches where draw_id = pg_temp.v('d') and group_label = 'A' and id <> pg_temp.v('m') limit 1)) $$,
  'P0001', null, 'teams fixed once the match starts');
select lives_ok($$ select public.host_edit_match(pg_temp.v('m'), 'Court 1') $$, 'court can still move');

-- play the groups: QF1 is A1×B2 with the new name
do $$ declare m record; begin
  for m in select * from public.matches where draw_id = pg_temp.v('d') and stage = 'group' and status <> 'final' loop
    perform public.apply_score(m.id, gen_random_uuid(), '{"type":"set_score","sets":[[6,3],[6,4]]}');
    perform public.apply_score(m.id, gen_random_uuid(), '{"type":"finish"}');
  end loop; end $$;
reset role;
select is((select round_label from public.matches m join public.bracket_nodes n on n.match_id = m.id where n.id = pg_temp.v('qf0')),
  'QF 1 (Court 1)', 'the quarter-final match carries the new name');
select is((select entry_b from public.bracket_nodes where id = pg_temp.v('qf0')),
  (select entry_id from public.group_standings(pg_temp.v('d')) where group_label = 'B' and rank = 2), 'and B2 plays in it');
select pg_temp.as_host();
set local role authenticated;
select throws_ok($$ select public.host_edit_knockout(pg_temp.v('qf0'), null, 'D1') $$, 'P0001', null, 'filled slot: places locked');
-- host overrides the quarter-final teams by hand
select lives_ok($$ select public.host_edit_match((select match_id from public.bracket_nodes where id = pg_temp.v('qf0')),
  p_entry_b => (select entry_id from public.group_standings(pg_temp.v('d')) where group_label = 'D' and rank = 2)) $$, 'knockout match teams editable before it starts');
select is((select entry_b from public.bracket_nodes where id = pg_temp.v('qf0')),
  (select entry_id from public.group_standings(pg_temp.v('d')) where group_label = 'D' and rank = 2), 'bracket follows the match');
reset role;
select * from finish();
rollback;

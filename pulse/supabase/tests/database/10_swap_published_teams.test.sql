-- After publishing, the host swaps teams between groups; fixtures stay put.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, aud, role) values
 ('00000000-0000-0000-0000-0000000f0101','h@swap.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000f0102','x@swap.test',now(),'authenticated','authenticated');
insert into public.host_grants (email) values ('h@swap.test');
create table pg_temp.ctx (k text primary key, v text); grant all on pg_temp.ctx to authenticated;
create function pg_temp.v(p text) returns uuid language sql as $$ select v::uuid from pg_temp.ctx where k = p $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000f0101","role":"authenticated"}',true);
set local role authenticated;
insert into pg_temp.ctx select 't', public.create_tournament('Swap Cup','','',current_date,current_date,null,'[{"division":"OD","level":"pro","max_teams":12}]')::text;
insert into pg_temp.ctx select 'c', id::text from public.tournament_categories where tournament_id = pg_temp.v('t');
select public.set_courts(pg_temp.v('t'),'[{"name":"Court 1"},{"name":"Court 2"}]');
select public.set_tournament_status(pg_temp.v('t'),'open');
do $$ declare i int; begin for i in 1..12 loop
  perform public.host_add_team(pg_temp.v('c'), public.host_create_player('W A'||i,'M',null), public.host_create_player('W B'||i,'M',null)); end loop; end $$;
insert into pg_temp.ctx select 'd', public.generate_draw(pg_temp.v('c'),'groups_knockout',3,2,'random')::text;
select is((select count(distinct group_label)::int from public.draw_entries where draw_id = pg_temp.v('d')), 4, 'random draw: 4 groups of 3');
select public.publish_draw(pg_temp.v('d'), '2026-10-10 08:00+05:30', 25, null);
insert into pg_temp.ctx select 'x', entry_id::text from public.draw_entries where draw_id = pg_temp.v('d') and group_label = 'A' order by seed limit 1;
insert into pg_temp.ctx select 'y', entry_id::text from public.draw_entries where draw_id = pg_temp.v('d') and group_label = 'B' order by seed limit 1;
reset role;
create table pg_temp.before as select id, scheduled_at, court, entry_a, entry_b, group_label from public.matches where draw_id = pg_temp.v('d');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000f0101","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$ select public.swap_published_teams(pg_temp.v('d'), pg_temp.v('x'), pg_temp.v('y')) $$, 'swap a group A team with a group B team');
reset role;
select is((select group_label from public.draw_entries where draw_id = pg_temp.v('d') and entry_id = pg_temp.v('x')), 'B', 'X now in group B');
select is((select group_label from public.draw_entries where draw_id = pg_temp.v('d') and entry_id = pg_temp.v('y')), 'A', 'Y now in group A');
select is((select count(*)::int from public.matches m join pg_temp.before b using (id)
            where b.group_label = 'A' and (b.entry_a = pg_temp.v('x') or b.entry_b = pg_temp.v('x'))
              and (m.entry_a = pg_temp.v('y') or m.entry_b = pg_temp.v('y'))
              and m.scheduled_at = b.scheduled_at and m.court = b.court), 2, 'Y takes X''s two group A fixtures, same times and courts');
select is((select count(*)::int from public.matches m where m.draw_id = pg_temp.v('d') and m.group_label = 'A'
            and (m.entry_a = pg_temp.v('x') or m.entry_b = pg_temp.v('x'))), 0, 'X has no group A matches left');
select is((select count(*)::int from public.matches m join public.draw_entries a on a.draw_id = m.draw_id and a.entry_id = m.entry_a
            join public.draw_entries b on b.draw_id = m.draw_id and b.entry_id = m.entry_b
            where m.draw_id = pg_temp.v('d') and (a.group_label <> m.group_label or b.group_label <> m.group_label)), 0, 'every match is inside its group');
select is((select a1 from public.matches where draw_id = pg_temp.v('d') and entry_a = pg_temp.v('y') limit 1),
  (select min(player_id) from public.entry_players where entry_id = pg_temp.v('y') and active), 'player names follow the team');

-- started teams are fixed
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000f0101","role":"authenticated"}',true);
set local role authenticated;
select public.set_tournament_status(pg_temp.v('t'),'live');
insert into pg_temp.ctx select 'm', id::text from public.matches where draw_id = pg_temp.v('d') and group_label = 'C' order by scheduled_at limit 1;
select public.apply_score(pg_temp.v('m'), gen_random_uuid(), '{"type":"start"}');
select throws_ok($$ select public.swap_published_teams(pg_temp.v('d'), (select entry_a from public.matches where id = pg_temp.v('m')), pg_temp.v('x')) $$,
  'P0001', null, 'a team that has started playing can''t be swapped');
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000f0102","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ select public.swap_published_teams(pg_temp.v('d'), pg_temp.v('x'), pg_temp.v('y')) $$, '42501', null, 'a stranger can''t swap');
reset role;
select * from finish();
rollback;

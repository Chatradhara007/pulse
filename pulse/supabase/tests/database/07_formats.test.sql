-- Tournament-format rules added for Deccan Padel Cup 2.0: open categories,
-- one player in several categories, unrated players in Beginner, scoring per
-- stage, head-to-head in group ranking, cross-group quarter-finals.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-00000000f0b1', 'host@fmt.test', now(), 'authenticated', 'authenticated');
insert into public.host_grants (email) values ('host@fmt.test');
create function pg_temp.as_host() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000f0b1","role":"authenticated"}', true) $$;
create table pg_temp.ctx (k text primary key, v text);
grant all on pg_temp.ctx to authenticated;

select pg_temp.as_host();
set local role authenticated;
insert into pg_temp.ctx select 't', public.create_tournament('Format Cup', '', '', current_date, current_date, null,
  '[{"division":"OD","level":"pro","max_teams":12,"scoring":"{\"sets\":1,\"games\":6,\"tb_at\":5}"},
    {"division":"OD","level":"beginner","max_teams":12,"scoring":"{\"sets\":1,\"games\":6,\"tb_at\":5}"}]')::text;
insert into pg_temp.ctx select 'pro', id::text from public.tournament_categories where tournament_id = (select v::uuid from pg_temp.ctx where k = 't') and level = 'pro';
insert into pg_temp.ctx select 'beg', id::text from public.tournament_categories where tournament_id = (select v::uuid from pg_temp.ctx where k = 't') and level = 'beginner';
select lives_ok($$ select public.set_stage_scoring((select v::uuid from pg_temp.ctx where k = 'pro'),
  '{"sets":1,"games":7,"tb_at":6}', '{"sets":1,"games":8,"tb_at":7}') $$, 'knockout and final rules set');
select throws_ok($$ select public.set_stage_scoring((select v::uuid from pg_temp.ctx where k = 'pro'), '{"sets":2}', null) $$,
  '22023', null, 'bad knockout rules are refused');
select lives_ok($$ select public.set_tournament_status((select v::uuid from pg_temp.ctx where k = 't'), 'open') $$, 'open');

-- 12 players → 6 teams in Advanced; a woman + a man is fine in an Open category
do $$
declare i int; a text; b text;
begin
  for i in 1 .. 12 loop
    a := public.host_create_player('Fmt A' || i, (case when i = 1 then 'F' else 'M' end)::public.gender, null);
    b := public.host_create_player('Fmt B' || i, 'M'::public.gender, null);
    insert into pg_temp.ctx values ('pa' || i, a), ('pb' || i, b);
  end loop;
end $$;
select lives_ok($$ select public.host_add_team((select v::uuid from pg_temp.ctx where k = 'pro'),
  (select v from pg_temp.ctx where k = 'pa1'), (select v from pg_temp.ctx where k = 'pb1')) $$, 'Open: a woman and a man may team up');
select lives_ok($$ select public.host_add_team((select v::uuid from pg_temp.ctx where k = 'beg'),
  (select v from pg_temp.ctx where k = 'pa1'), (select v from pg_temp.ctx where k = 'pb1')) $$,
  'the same unrated pair may also play Beginner in the same event');
select throws_ok($$ select public.host_add_team((select v::uuid from pg_temp.ctx where k = 'pro'),
  (select v from pg_temp.ctx where k = 'pa1'), (select v from pg_temp.ctx where k = 'pb2')) $$,
  'P0001', null, 'but not the same category twice');
do $$ declare i int; begin
  for i in 2 .. 12 loop
    perform public.host_add_team((select v::uuid from pg_temp.ctx where k = 'pro'),
      (select v from pg_temp.ctx where k = 'pa' || i), (select v from pg_temp.ctx where k = 'pb' || i));
  end loop;
end $$;

-- 12 teams, groups of 3 → 4 groups → cross-group quarter-finals
insert into pg_temp.ctx select 'd', public.generate_draw((select v::uuid from pg_temp.ctx where k = 'pro'), 'groups_knockout', 3, 2, 'custom')::text;
select results_eq($$ select source_a || 'x' || source_b from public.bracket_nodes where draw_id = (select v::uuid from pg_temp.ctx where k = 'd') and round = 1 order by idx $$,
  array['A1xC2', 'B1xD2', 'A2xC1', 'B2xD1'], 'quarter-finals A1×C2, B1×D2 (semi 1) and A2×C1, B2×D1 (semi 2)');
select is((select publish_draw from public.publish_draw((select v::uuid from pg_temp.ctx where k = 'd'), null, 25, null)), 12, 'published: 12 group matches');
select lives_ok($$ select public.set_tournament_status((select v::uuid from pg_temp.ctx where k = 't'), 'live') $$, 'live');

-- group rules: one set to 6, tie-break at 5-5
select throws_ok($$ select public.apply_score((select id from public.matches where draw_id = (select v::uuid from pg_temp.ctx where k = 'd') limit 1),
  gen_random_uuid(), '{"type":"set_score","sets":[[7,5]]}') $$, 'P0001', null, 'group: 7-5 is not possible (tie-break at 5-5)');

-- play the groups: in group A make a 2-way tie on wins where head-to-head and game difference disagree
do $$
declare m record; ga text; sc jsonb; e_a1 uuid; e_a2 uuid; e_a3 uuid;
begin
  select entry_id into e_a1 from public.draw_entries where draw_id = (select v::uuid from pg_temp.ctx where k = 'd') and group_label = 'A' order by seed limit 1;
  select entry_id into e_a2 from public.draw_entries where draw_id = (select v::uuid from pg_temp.ctx where k = 'd') and group_label = 'A' order by seed offset 1 limit 1;
  select entry_id into e_a3 from public.draw_entries where draw_id = (select v::uuid from pg_temp.ctx where k = 'd') and group_label = 'A' order by seed offset 2 limit 1;
  insert into pg_temp.ctx values ('a1', e_a1), ('a2', e_a2), ('a3', e_a3);
  for m in select * from public.matches where draw_id = (select v::uuid from pg_temp.ctx where k = 'd') and stage = 'group' order by id loop
    if m.group_label = 'A' then
      -- A1 beats A2 6-5; A2 beats A3 6-0; A3 beats A1 6-5 → everyone 1 win (circle): differences decide
      sc := case
        when m.entry_a = e_a1 and m.entry_b = e_a2 then '[[6,5]]' when m.entry_a = e_a2 and m.entry_b = e_a1 then '[[5,6]]'
        when m.entry_a = e_a2 and m.entry_b = e_a3 then '[[6,0]]' when m.entry_a = e_a3 and m.entry_b = e_a2 then '[[0,6]]'
        when m.entry_a = e_a3 and m.entry_b = e_a1 then '[[6,5]]' else '[[5,6]]' end;
    else
      sc := '[[6,4]]';
    end if;
    perform public.apply_score(m.id, gen_random_uuid(), jsonb_build_object('type', 'set_score', 'sets', sc));
    perform public.apply_score(m.id, gen_random_uuid(), '{"type":"finish"}');
  end loop;
end $$;

reset role;
select is((select count(*)::int from public.group_standings((select v::uuid from pg_temp.ctx where k = 'd')) where group_label = 'A' and won = 1), 3,
  'group A is a 3-way circle (1 win each)');
select is((select entry_id from public.group_standings((select v::uuid from pg_temp.ctx where k = 'd')) where group_label = 'A' and rank = 1),
  (select v::uuid from pg_temp.ctx where k = 'a2'), 'in a 3-way circle head-to-head can''t separate them, so game difference does (A2 +5)');

-- head-to-head: 4-team round robin in Beginner. T1 and T2 both win 2; T2 has the
-- far better game difference, but T1 beat T2, so T1 ranks first.
select pg_temp.as_host();
set local role authenticated;
do $$ declare i int; begin
  for i in 2 .. 4 loop
    perform public.host_add_team((select v::uuid from pg_temp.ctx where k = 'beg'),
      (select v from pg_temp.ctx where k = 'pa' || i), (select v from pg_temp.ctx where k = 'pb' || i));
  end loop;
end $$;
insert into pg_temp.ctx select 'rr', public.generate_draw((select v::uuid from pg_temp.ctx where k = 'beg'), 'round_robin', 4, 2, 'custom')::text;
select ok(public.publish_draw((select v::uuid from pg_temp.ctx where k = 'rr'), null, 25, null) = 6, 'round robin published: 6 matches');
do $$
declare m record; t text[]; w text; sc jsonb;
  -- winner of each pairing, and the score from the winner's side
  res jsonb := '{"1-2":["1",[6,5]],"1-4":["1",[6,5]],"1-3":["3",[6,5]],"2-3":["2",[6,0]],"2-4":["2",[6,0]],"3-4":["4",[6,0]]}';
  ka text; kb text; key text; win text; ws jsonb;
begin
  for m in select * from public.matches where draw_id = (select v::uuid from pg_temp.ctx where k = 'rr') loop
    select substr(p.full_name, 6) into ka from public.players p where p.id = m.a1 and p.full_name like 'Fmt A%'
      union all select substr(p.full_name, 6) from public.players p where p.id = m.a2 and p.full_name like 'Fmt A%' limit 1;
    select substr(p.full_name, 6) into kb from public.players p where p.id = m.b1 and p.full_name like 'Fmt A%'
      union all select substr(p.full_name, 6) from public.players p where p.id = m.b2 and p.full_name like 'Fmt A%' limit 1;
    key := least(ka, kb) || '-' || greatest(ka, kb);
    win := res -> key ->> 0; ws := res -> key -> 1;
    sc := case when win = ka then jsonb_build_array(ws) else jsonb_build_array(jsonb_build_array(ws -> 1, ws -> 0)) end;
    perform public.apply_score(m.id, gen_random_uuid(), jsonb_build_object('type', 'set_score', 'sets', sc));
    perform public.apply_score(m.id, gen_random_uuid(), '{"type":"finish"}');
  end loop;
end $$;
reset role;
select results_eq($$ select p.full_name from public.group_standings((select v::uuid from pg_temp.ctx where k = 'rr')) s
                    join public.entry_players ep on ep.entry_id = s.entry_id and ep.active
                    join public.players p on p.id = ep.player_id and p.full_name like 'Fmt A%' order by s.rank $$,
  array['Fmt A1', 'Fmt A2', 'Fmt A4', 'Fmt A3'],
  'head-to-head decides 2-way ties: T1 above T2 (despite worse games), T4 above T3');

-- knockout matches carry their stage rules
select pg_temp.as_host();
set local role authenticated;
select is((select count(*)::int from public.matches where draw_id = (select v::uuid from pg_temp.ctx where k = 'd') and stage = 'knockout'), 4, 'four quarter-finals created');
select is((select distinct (public.match_scoring(id))::jsonb ->> 'games' from public.matches where draw_id = (select v::uuid from pg_temp.ctx where k = 'd') and stage = 'knockout'),
  '7', 'quarter-finals are a set to 7');
select lives_ok($$ select public.apply_score((select id from public.matches where draw_id = (select v::uuid from pg_temp.ctx where k = 'd') and stage = 'knockout' order by id limit 1),
  gen_random_uuid(), '{"type":"set_score","sets":[[7,5]]}') $$, 'a quarter-final can end 7-5');
reset role;

select * from finish();
rollback;

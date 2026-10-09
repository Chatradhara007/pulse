-- A whole tournament day, end to end, the way it will run at the venue:
-- admin makes a host → host creates the event, courts and walk-in teams →
-- draw (groups + knockout) published over 2 courts → event goes live →
-- one volunteer per court scores every match through to the final →
-- host completes and submits → admin recognises → a rating run is queued.
-- Also checks what the public, a volunteer and a stranger can and can't do.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('00000000-0000-0000-0000-00000000d0a1', 'boss@day.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000d0b1', 'host@day.test',  now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000d0c1', 'court1@day.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000d0c2', 'court2@day.test', now(), 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000d0e1', 'stranger@day.test', now(), 'authenticated', 'authenticated');
insert into public.admins (email) values ('boss@day.test');

create function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true) $$;
create table pg_temp.ctx (k text primary key, v text);
grant all on pg_temp.ctx to authenticated, anon;

-- ── admin makes a host ───────────────────────────────────────────────────
select pg_temp.as_user('00000000-0000-0000-0000-00000000d0a1');
set local role authenticated;
select lives_ok($$ select public.grant_host('host@day.test', 'runs the Saturday event') $$, 'admin grants host access');
reset role;

-- ── host sets up the event ───────────────────────────────────────────────
select pg_temp.as_user('00000000-0000-0000-0000-00000000d0b1');
set local role authenticated;
insert into pg_temp.ctx select 't', public.create_tournament('Saturday Open', 'Rally Club', '', current_date, current_date, null,
  '[{"division":"MD","level":"medium","max_teams":8,"format":"groups_knockout"}]')::text;
select isnt((select v from pg_temp.ctx where k = 't'), null, 'host creates the tournament');
insert into pg_temp.ctx select 'c', id::text from public.tournament_categories where tournament_id = (select v::uuid from pg_temp.ctx where k = 't');
select lives_ok($$ select public.set_courts((select v::uuid from pg_temp.ctx where k = 't'),
  '[{"name":"Court 1"},{"name":"Court 2"}]') $$, 'host sets two courts');
reset role;

-- the public cannot see a draft
set local role anon;
select pg_temp.as_user(null);
select is((select count(*)::int from public.tournaments where name = 'Saturday Open'), 0, 'a draft is invisible to the public');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000d0b1');
set local role authenticated;
select lives_ok($$ select public.set_tournament_status((select v::uuid from pg_temp.ctx where k = 't'), 'open') $$, 'registration opens');
-- 16 walk-ins by name only, paired into 8 teams
do $$
declare i int; p1 text; p2 text;
begin
  for i in 1 .. 8 loop
    p1 := public.host_create_player('Walkin A' || i, 'M', null);
    p2 := public.host_create_player('Walkin B' || i, 'M', null);
    perform public.host_add_team((select v::uuid from pg_temp.ctx where k = 'c'), p1, p2, 'walk-in');
  end loop;
end $$;
select is((select count(*)::int from public.entries where category_id = (select v::uuid from pg_temp.ctx where k = 'c') and status = 'confirmed'),
  8, '8 walk-in teams confirmed');

insert into pg_temp.ctx select 'd', public.generate_draw((select v::uuid from pg_temp.ctx where k = 'c'), 'groups_knockout', 4, 2, 'snake')::text;
select is((select public.publish_draw((select v::uuid from pg_temp.ctx where k = 'd'), now(), 30, null)), 12,
  'draw published: 12 group matches');
select is((select count(*)::int from public.matches where tournament_id = (select v::uuid from pg_temp.ctx where k = 't') and court = ''),
  0, 'every group match has a court');
select lives_ok($$ select public.set_tournament_status((select v::uuid from pg_temp.ctx where k = 't'), 'live') $$, 'event goes live');
select lives_ok($$ select public.grant_scorer((select v::uuid from pg_temp.ctx where k = 't'), 'court1@day.test', '{}', array['Court 1']) $$, 'volunteer 1 gets Court 1');
select lives_ok($$ select public.grant_scorer((select v::uuid from pg_temp.ctx where k = 't'), 'court2@day.test', '{}', array['Court 2']) $$, 'volunteer 2 gets Court 2');
reset role;

-- ── the public sees it now; contacts stay private ───────────────────────
select pg_temp.as_user(null);
set local role anon;
select is((select count(*)::int from public.matches where tournament_id = (select v::uuid from pg_temp.ctx where k = 't')), 12, 'public sees the schedule');
select is((select count(*)::int from public.player_contacts), 0, 'public sees no phone numbers or emails');
select throws_ok($$ select public.apply_score((select id from public.matches limit 1), gen_random_uuid(), '{"type":"start"}') $$,
  '42501', null, 'the public cannot score');
reset role;

-- a stranger with an account cannot score or grant
select pg_temp.as_user('00000000-0000-0000-0000-00000000d0e1');
set local role authenticated;
select throws_ok($$ select public.apply_score((select id from public.matches where tournament_id = (select v::uuid from pg_temp.ctx where k = 't') limit 1),
  gen_random_uuid(), '{"type":"start"}') $$, '42501', null, 'a stranger cannot score');
select throws_ok($$ select public.grant_scorer((select v::uuid from pg_temp.ctx where k = 't'), 'me@day.test') $$, '42501', null, 'a stranger cannot make scorers');
reset role;

-- a volunteer cannot do host things
select pg_temp.as_user('00000000-0000-0000-0000-00000000d0c1');
set local role authenticated;
select throws_ok($$ select public.grant_scorer((select v::uuid from pg_temp.ctx where k = 't'), 'friend@day.test') $$, '42501', null, 'a volunteer cannot add scorers');
select throws_ok($$ select public.submit_tournament((select v::uuid from pg_temp.ctx where k = 't')) $$, '42501', null, 'a volunteer cannot submit');
select throws_ok($$ select public.apply_score((select id from public.matches where tournament_id = (select v::uuid from pg_temp.ctx where k = 't') and court = 'Court 2' limit 1),
  gen_random_uuid(), '{"type":"start"}') $$, '42501', null, 'Court 1 volunteer cannot score Court 2');
reset role;

-- ── the day: each volunteer plays out their court until nothing is left ──
-- (side A always wins 6-3 6-4; new knockout matches appear as results come in)
create table pg_temp.log (court text, match uuid, round text);
grant all on pg_temp.log to authenticated;
set local role authenticated;
do $$
declare
  m record; guard int := 0; scorer uuid;
  t uuid := (select v::uuid from pg_temp.ctx where k = 't');
begin
  loop
    guard := guard + 1;
    exit when guard > 100;
    select id, court, round_label into m from public.matches
     where tournament_id = t and status in ('scheduled', 'live')
     order by draw_round nulls last, scheduled_at nulls last, id limit 1;
    exit when m.id is null;
    scorer := case m.court when 'Court 1' then '00000000-0000-0000-0000-00000000d0c1'::uuid
                           when 'Court 2' then '00000000-0000-0000-0000-00000000d0c2'::uuid end;
    if scorer is null then raise exception 'match % (%) has no court, so no volunteer can see it', m.id, m.round_label; end if;
    perform pg_temp.as_user(scorer);
    perform public.apply_score(m.id, gen_random_uuid(), '{"type":"start"}');
    perform public.apply_score(m.id, gen_random_uuid(), '{"type":"set_score","sets":[[6,3],[6,4]]}');
    perform public.apply_score(m.id, gen_random_uuid(), '{"type":"finish"}');
    if public.can_score(m.id) then raise exception 'volunteer still has access to finished match %', m.id; end if;
    insert into pg_temp.log values (m.court, m.id, m.round_label);
  end loop;
end $$;
reset role;

select is((select count(*)::int from pg_temp.log), 15, 'volunteers scored all 15 matches: 12 group + 2 semis + final');
select is((select count(*)::int from pg_temp.log where court = 'Court 1') > 0 and (select count(*)::int from pg_temp.log where court = 'Court 2') > 0,
  true, 'both courts were used');
select is((select count(*)::int from public.matches where tournament_id = (select v::uuid from pg_temp.ctx where k = 't') and stage = 'knockout' and court = ''),
  0, 'semi-finals and final got a court automatically');
select is((select count(*)::int from public.matches where tournament_id = (select v::uuid from pg_temp.ctx where k = 't') and status <> 'final'),
  0, 'nothing left unfinished');
select isnt((select winner_entry from public.bracket_nodes n join public.draws d on d.id = n.draw_id
              where d.id = (select v::uuid from pg_temp.ctx where k = 'd') order by n.round desc limit 1), null, 'the final has a winner');

-- live updates went out on the public topics
select ok((select count(*) from realtime.messages where topic = 'tournament:' || (select v from pg_temp.ctx where k = 't')) > 0,
  'score updates were broadcast to the tournament topic');
select pg_temp.as_user(null);
set local role anon;
do $$ begin perform set_config('realtime.topic', 'tournament:' || (select v from pg_temp.ctx where k = 't'), true); end $$;
select ok((select count(*) from realtime.messages) > 0, 'a signed-out viewer may listen to the tournament topic');
do $$ begin perform set_config('realtime.topic', 'admin-secrets', true); end $$;
select is((select count(*)::int from realtime.messages), 0, 'but not to any other topic');
reset role;

-- with nothing left on their court, the volunteer's scoring tab goes away
select pg_temp.as_user('00000000-0000-0000-0000-00000000d0c1');
select is((public.whoami() ->> 'is_scorer')::boolean, false, 'volunteer has nothing left to score');

-- ── close out ───────────────────────────────────────────────────────────
select pg_temp.as_user('00000000-0000-0000-0000-00000000d0b1');
set local role authenticated;
select lives_ok($$ select public.set_tournament_status((select v::uuid from pg_temp.ctx where k = 't'), 'completed') $$, 'host marks it completed');
select lives_ok($$ select public.submit_tournament((select v::uuid from pg_temp.ctx where k = 't')) $$, 'host submits results');
select throws_ok($$ select public.apply_score((select id from public.matches where tournament_id = (select v::uuid from pg_temp.ctx where k = 't') limit 1),
  gen_random_uuid(), '{"type":"reopen"}') $$, '42501', null, 'after submitting, the host cannot change results');
reset role;
select is((select count(*)::int from public.tournament_scorers where tournament_id = (select v::uuid from pg_temp.ctx where k = 't')), 0,
  'all volunteer access removed on submit');
select ok((select count(*) from public.email_outbox where template = 'admin_review') > 0, 'admin is emailed to review');

select pg_temp.as_user('00000000-0000-0000-0000-00000000d0a1');
set local role authenticated;
select lives_ok($$ select public.recognise_tournament((select v::uuid from pg_temp.ctx where k = 't'), true, 'clean event, checked') $$, 'admin recognises it');
reset role;
select ok((select count(*) from public.rating_runs where status in ('queued', 'running')) > 0, 'a rating run is queued');
select is((select count(*)::int from public.rating_matches_v where tournament_id = (select v::uuid from pg_temp.ctx where k = 't')), 15,
  'all 15 matches reach the rating engine');
select ok((select count(*) from net.calls where url like '%/functions/v1/rating-job') > 0
          or not exists (select 1 from vault.decrypted_secrets where name = 'project_url'),
  'the rating job was called (when the vault secrets are set)');

select * from finish();
rollback;

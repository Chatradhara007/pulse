-- Food partners end to end: host invites → place signs up and accepts → stall runs → host controls.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, aud, role) values
 ('00000000-0000-0000-0000-0000000096a1','h@fp.test',now(),'authenticated','authenticated'),   -- host
 ('00000000-0000-0000-0000-0000000096a2','p@fp.test',now(),'authenticated','authenticated'),   -- Green Bowl owner
 ('00000000-0000-0000-0000-0000000096a3','x@fp.test',now(),'authenticated','authenticated'),   -- stranger
 ('00000000-0000-0000-0000-0000000096a4','q@fp.test',now(),'authenticated','authenticated');   -- Dosa Street owner
insert into public.host_grants (email) values ('h@fp.test');
create table pg_temp.ctx (k text primary key, v text); grant all on pg_temp.ctx to authenticated, anon;
create function pg_temp.v(text) returns text language sql as $$ select v from pg_temp.ctx where k = $1 $$;
create function pg_temp.as_user(text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', $1, 'role', 'authenticated')::text, true) $$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"anon"}', true) $$;
grant execute on function pg_temp.as_user(text), pg_temp.as_anon() to authenticated, anon;

-- ── host invites a new place by email ──
select pg_temp.as_user('00000000-0000-0000-0000-0000000096a1');
set local role authenticated;
insert into pg_temp.ctx select 't', public.create_tournament('Partner Cup','','',current_date + 3,current_date + 4,null,'[{"division":"OD","level":"medium","max_teams":8}]')::text;
select public.set_tournament_status(pg_temp.v('t')::uuid,'open');
select throws_ok($$ select public.host_invite_food_partner(pg_temp.v('t')::uuid, null, 'not-an-email', 'Green Bowl') $$, '22023', null, 'needs a real email');
insert into pg_temp.ctx select 'inv', public.host_invite_food_partner(pg_temp.v('t')::uuid, null, 'P@fp.test', 'Green Bowl', '98765 43210', 'Stall by Court 1, no fee')::text;
select is((pg_temp.v('inv')::jsonb ->> 'emailed')::boolean, true, 'invite emailed');
select throws_ok($$ select public.host_invite_food_partner(pg_temp.v('t')::uuid, null, 'p@fp.test', 'Green Bowl') $$, 'P0001', null, 'no duplicate invite to the same email');
select is((select count(*)::int from public.food_invites where tournament_id = pg_temp.v('t')::uuid), 1, 'host sees the invite');
reset role;
select is((select template from public.email_outbox where to_email = 'p@fp.test' order by id desc limit 1), 'food_invite', 'email queued to the place');
select ok((select (data ->> 'code') = pg_temp.v('inv')::jsonb ->> 'code' from public.email_outbox where to_email = 'p@fp.test' order by id desc limit 1), 'email carries the link code');
insert into pg_temp.ctx values ('i', pg_temp.v('inv')::jsonb ->> 'invite'), ('c', pg_temp.v('inv')::jsonb ->> 'code');

-- ── anyone with the link can read it; nobody without ──
select pg_temp.as_anon();
set local role anon;
select is(public.food_invite_view(pg_temp.v('i')::uuid, pg_temp.v('c')) ->> 'status', 'pending', 'invite page opens with the code');
select is(public.food_invite_view(pg_temp.v('i')::uuid, pg_temp.v('c')) ->> 'tournament', 'Partner Cup', 'shows the event');
select is(public.food_invite_view(pg_temp.v('i')::uuid, 'wrong'), null, 'wrong code shows nothing');
select throws_ok($$ select public.respond_food_invite(pg_temp.v('i')::uuid, pg_temp.v('c'), true) $$, '42501', null, 'must sign in to answer');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000096a3');
set local role authenticated;
select is(public.food_invite_view(pg_temp.v('i')::uuid, 'wrong'), null, 'signed-in stranger with a wrong code sees nothing');
select throws_ok($$ select public.respond_food_invite(pg_temp.v('i')::uuid, 'wrong', false) $$, '42501', null, 'and cannot answer it');
reset role;

-- ── the place signs in, sets up, and accepts ──
select pg_temp.as_user('00000000-0000-0000-0000-0000000096a2');
set local role authenticated;
select throws_ok($$ select public.respond_food_invite(pg_temp.v('i')::uuid, pg_temp.v('c'), true) $$, 'P0001', null, 'set up first');
select throws_ok($$ select public.save_food_partner('{"name":"Green Bowl Co.","phone":"9876543210","upi_id":"bad upi"}') $$, '22023', null, 'bad UPI refused');
select throws_ok($$ select public.save_food_partner('{"name":"Green Bowl Co.","phone":"98765"}') $$, '22023', null, 'bad phone refused');
insert into pg_temp.ctx select 'p', public.save_food_partner('{"name":"Green Bowl Co.","area":"Banjara Hills","cuisines":["Bowls","Juices"],"phone":"98765 43210","upi_id":"greenbowl@okhdfcbank"}')::text;
select is(public.food_invite_view(pg_temp.v('i')::uuid) ->> 'for_other_partner', 'false', 'the email invite is now theirs, no code needed');
select is(public.save_food_partner_menu('[{"name":"Buddha bowl","section":"Bowls","price":240},{"name":"Chicken rice bowl","section":"Bowls","price":280,"veg":false},{"name":"Mango smoothie","section":"Juices","price":150}]'), 3, 'menu saved');
select throws_ok($$ select public.save_food_partner_menu('[{"name":"Free thing","price":0}]') $$, '22023', null, 'items need a price');
select is(jsonb_array_length(public.food_invite_view(pg_temp.v('i')::uuid) -> 'me' -> 'items'), 3, 'invite page lists my menu');
select is((public.whoami() ->> 'is_food_partner')::boolean, true, 'whoami knows');
insert into pg_temp.ctx select 'skip', (select id::text from public.food_partner_items where name = 'Mango smoothie');
select throws_ok($$ select public.respond_food_invite(pg_temp.v('i')::uuid, null, true, null, array[]::uuid[]) $$, '22023', null, 'must bring something');
insert into pg_temp.ctx select 'acc', public.respond_food_invite(pg_temp.v('i')::uuid, null, true, null,
  (select array_agg(id) from public.food_partner_items where name <> 'Mango smoothie'), true, 20)::text;
insert into pg_temp.ctx values ('s', pg_temp.v('acc')::jsonb ->> 'stall');
select is(pg_temp.v('acc')::jsonb ->> 'status', 'accepted', 'accepted');
select throws_ok($$ select public.respond_food_invite(pg_temp.v('i')::uuid, null, true) $$, 'P0001', null, 'cannot answer twice');
reset role;
select is((select count(*)::int from public.food_items where stall_id = pg_temp.v('s')::uuid), 2, 'stall has the 2 chosen items');
select is((select row(name, upi_id, delivery, delivery_fee, accepting)::text from public.food_stalls where id = pg_temp.v('s')::uuid),
  row('Green Bowl Co.', 'greenbowl@okhdfcbank', true, 20, false)::text, 'stall copies the profile, starts closed');
select is((select template from public.email_outbox where to_email = 'h@fp.test' order by id desc limit 1), 'food_invite_reply', 'host emailed about the reply');

-- ── the owner runs the kitchen from their account (no PIN) ──
select pg_temp.as_user('00000000-0000-0000-0000-0000000096a2');
set local role authenticated;
select is(jsonb_array_length(public.kitchen_board(pg_temp.v('s'), '') -> 'orders'), 0, 'owner opens the kitchen');
select lives_ok($$ select public.kitchen_set_accepting(pg_temp.v('s'), '', true) $$, 'owner opens for orders');
insert into pg_temp.ctx select 'pin', public.partner_staff_pin(pg_temp.v('s')::uuid)::text;
reset role;

select pg_temp.as_anon();
set local role anon;
insert into pg_temp.ctx select 'o', public.place_food_order(pg_temp.v('s')::uuid,
  jsonb_build_array(jsonb_build_object('item', (select id from public.food_items where stall_id = pg_temp.v('s')::uuid and name = 'Buddha bowl'), 'qty', 2)),
  'Vijay', '9876543210', 'court', 'Court 2', 'upi')::text;
select is((pg_temp.v('o')::jsonb ->> 'total')::int, 2 * 240 + 20, 'player orders at the partner stall');
select is(jsonb_array_length(public.kitchen_board(pg_temp.v('pin')::jsonb ->> 'token', pg_temp.v('pin')::jsonb ->> 'pin') -> 'orders'), 1, 'helper with the staff PIN sees it');
select throws_ok($$ select public.kitchen_board(pg_temp.v('s'), '') $$, '42501', null, 'stall id alone is not enough for others');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000096a3');
set local role authenticated;
select throws_ok($$ select public.kitchen_board(pg_temp.v('s'), '') $$, '42501', null, 'stranger cannot open the owner kitchen');
select throws_ok($$ select public.partner_staff_pin(pg_temp.v('s')::uuid) $$, '42501', null, 'stranger cannot make a staff PIN');
select throws_ok($$ select public.search_food_partners('') $$, '42501', null, 'only hosts search partners');
select is(public.partner_dashboard(), null, 'no dashboard without a profile');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000096a2');
set local role authenticated;
select is((public.partner_dashboard() -> 'stalls' -> 0 ->> 'orders')::int, 1, 'dashboard counts orders');
select is((public.partner_dashboard() -> 'stalls' -> 0 ->> 'staff_pin')::boolean, true, 'dashboard knows a staff PIN exists');
reset role;

-- ── a second place, invited from the directory, declines ──
select pg_temp.as_user('00000000-0000-0000-0000-0000000096a4');
set local role authenticated;
insert into pg_temp.ctx select 'q', public.save_food_partner('{"name":"Dosa Street","phone":"9000000000","pay_upi":false}')::text;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000096a1');
set local role authenticated;
select is((select count(*)::int from public.search_food_partners('')), 1, 'search lists places that have served (not brand-new ones)');
select is((select name from public.search_food_partners('bowl')), 'Green Bowl Co.', 'search by name');
select is((select events from public.search_food_partners('banjara')), 1, 'search by area, with track record');
select throws_ok($$ select public.host_invite_food_partner(pg_temp.v('t')::uuid, pg_temp.v('p')::uuid) $$, 'P0001', null, 'already at this event');
insert into pg_temp.ctx select 'inv2', public.host_invite_food_partner(pg_temp.v('t')::uuid, pg_temp.v('q')::uuid)::text;
reset role;
select is((select to_email::text from public.email_outbox order by id desc limit 1), 'q@fp.test', 'directory invite goes to the account email');
select pg_temp.as_user('00000000-0000-0000-0000-0000000096a3');
set local role authenticated;
select throws_ok($$ select public.respond_food_invite((pg_temp.v('inv2')::jsonb ->> 'invite')::uuid, pg_temp.v('inv2')::jsonb ->> 'code', false) $$,
  '42501', null, 'someone else cannot answer a directory invite, even with the link');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000096a4');
set local role authenticated;
select is(jsonb_array_length(public.partner_dashboard() -> 'invites'), 1, 'invite shows on their dashboard');
select lives_ok($$ select public.respond_food_invite((pg_temp.v('inv2')::jsonb ->> 'invite')::uuid, null, false, 'Booked that weekend') $$, 'declines');
reset role;
select is((select row(status, reason)::text from public.food_invites where id = (pg_temp.v('inv2')::jsonb ->> 'invite')::uuid),
  row('declined', 'Booked that weekend')::text, 'host sees the reason');

-- ── host controls: pause, resume, remove, cancel, expiry ──
select pg_temp.as_user('00000000-0000-0000-0000-0000000096a1');
set local role authenticated;
select is(public.host_pause_food(pg_temp.v('t')::uuid, true), 1, 'pause closes the open stall');
reset role;
select pg_temp.as_anon();
set local role anon;
select throws_ok($$ select public.place_food_order(pg_temp.v('s')::uuid, jsonb_build_array(jsonb_build_object('item', (select id from public.food_items where stall_id = pg_temp.v('s')::uuid limit 1), 'qty', 1)), 'A', '9876543210', 'pickup') $$,
  'P0001', null, 'no orders while paused');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000096a1');
set local role authenticated;
select is(public.host_pause_food(pg_temp.v('t')::uuid, false), 1, 'resume reopens it');
select throws_ok($$ select public.host_remove_food_stall(pg_temp.v('s')::uuid) $$, 'P0001', null, 'cannot remove with an open order');
insert into pg_temp.ctx select 'inv3', public.host_invite_food_partner(pg_temp.v('t')::uuid, null, 'c@fp.test', 'Chai Stop')::text;
select lives_ok($$ select public.host_cancel_food_invite((pg_temp.v('inv3')::jsonb ->> 'invite')::uuid) $$, 'cancel an invite');
insert into pg_temp.ctx select 'inv4', public.host_invite_food_partner(pg_temp.v('t')::uuid, null, 'e@fp.test', 'Late Cafe')::text;
select lives_ok($$ select public.host_remind_food_invite((pg_temp.v('inv4')::jsonb ->> 'invite')::uuid) $$, 'send a reminder');
select throws_ok($$ select public.host_remind_food_invite((pg_temp.v('inv4')::jsonb ->> 'invite')::uuid) $$, 'P0001', null, 'not twice in 6 hours');
reset role;
update public.food_invites set expires_at = now() - interval '1 minute' where id = (pg_temp.v('inv4')::jsonb ->> 'invite')::uuid;
select is(public.expire_food_invites(), 1, 'old invites expire');

select pg_temp.as_user('00000000-0000-0000-0000-0000000096a2');
set local role authenticated;
select lives_ok($$ select public.kitchen_set_status(pg_temp.v('s'), '', (pg_temp.v('o')::jsonb ->> 'order')::uuid, 'done') $$, 'owner completes the order');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000096a1');
set local role authenticated;
select lives_ok($$ select public.host_remove_food_stall(pg_temp.v('s')::uuid) $$, 'host removes the stall');
reset role;
select pg_temp.as_anon();
set local role anon;
select is((select count(*)::int from public.food_stalls where id = pg_temp.v('s')::uuid), 0, 'removed stall is off the public menu');
select throws_ok($$ select public.kitchen_board(pg_temp.v('pin')::jsonb ->> 'token', pg_temp.v('pin')::jsonb ->> 'pin') $$, '42501', null, 'staff link dies with it');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000096a2');
set local role authenticated;
select throws_ok($$ select public.kitchen_board(pg_temp.v('s'), '') $$, '42501', null, 'owner kitchen closed too');
reset role;
select * from finish();
rollback;

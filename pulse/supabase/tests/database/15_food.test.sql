-- Food ordering: host sets up a stall, a guest orders, the kitchen works it with link + PIN.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (id, email, email_confirmed_at, aud, role) values
 ('00000000-0000-0000-0000-0000000095f1','h@food.test',now(),'authenticated','authenticated'),
 ('00000000-0000-0000-0000-0000000095f2','x@food.test',now(),'authenticated','authenticated');
insert into public.host_grants (email) values ('h@food.test');
create table pg_temp.ctx (k text primary key, v text); grant all on pg_temp.ctx to authenticated, anon;
create function pg_temp.v(text) returns text language sql as $$ select v from pg_temp.ctx where k = $1 $$;

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000095f1","role":"authenticated"}',true);
set local role authenticated;
insert into pg_temp.ctx select 't', public.create_tournament('Food Cup','','',current_date,current_date,null,'[{"division":"OD","level":"medium","max_teams":8}]')::text;
select public.set_tournament_status(pg_temp.v('t')::uuid,'open');

-- host: stall + menu
select throws_ok($$ select public.host_save_food_stall(pg_temp.v('t')::uuid, null, '{"name":"Courtside Kitchen","pay_upi":true}') $$,
  '22023', null, 'UPI payments need a UPI ID');
insert into pg_temp.ctx select 's', public.host_save_food_stall(pg_temp.v('t')::uuid, null,
  '{"name":"Courtside Kitchen","location":"By Court 1","upi_id":"courtside@okicici","whatsapp":"+91 98765 43210","delivery":true,"delivery_fee":20}')::text;
select is((select whatsapp from public.food_stalls where id = pg_temp.v('s')::uuid), '+919876543210', 'phone tidied');
insert into pg_temp.ctx select 'chai', public.host_save_food_item(pg_temp.v('s')::uuid, null, '{"name":"Masala chai","section":"Drinks","price":40}')::text;
insert into pg_temp.ctx select 'wrap', public.host_save_food_item(pg_temp.v('s')::uuid, null, '{"name":"Chicken wrap","section":"Wraps","price":220,"veg":false}')::text;
insert into pg_temp.ctx select 'club', public.host_save_food_item(pg_temp.v('s')::uuid, null, '{"name":"Club sandwich","price":160,"available":false}')::text;
insert into pg_temp.ctx select 'kit', public.host_reset_kitchen(pg_temp.v('s')::uuid)::text;
select ok((select (pg_temp.v('kit')::jsonb ->> 'pin') ~ '^[0-9]{4}$'), 'a 4-digit PIN');
select ok((select length(pg_temp.v('kit')::jsonb ->> 'token') = 36), 'a long random link token');
reset role;
select is((select count(*)::int from public.food_stall_secrets where token_hash = pg_temp.v('kit')::jsonb ->> 'token'), 0, 'only a hash is stored');

-- a stranger can't manage it
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000095f2","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ select public.host_save_food_item(pg_temp.v('s')::uuid, null, '{"name":"x","price":1}') $$, '42501', null, 'stranger cannot edit the menu');
select throws_ok($$ select public.host_reset_kitchen(pg_temp.v('s')::uuid) $$, '42501', null, 'stranger cannot get the kitchen link');
select throws_ok($$ select count(*) from public.food_stall_secrets $$, '42501', null, 'secrets are not readable');

-- a guest (not signed in) orders
reset role;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
select is((select count(*)::int from public.food_items where stall_id = pg_temp.v('s')::uuid), 3, 'public sees the menu');
select throws_ok($$ select public.place_food_order(pg_temp.v('s')::uuid, jsonb_build_array(jsonb_build_object('item', pg_temp.v('chai'), 'qty', 1)), 'Vijay', '9876543210', 'pickup') $$,
  'P0001', null, 'stall not taking orders yet');
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000095f1","role":"authenticated"}',true);
set local role authenticated;
select public.host_save_food_stall(pg_temp.v('t')::uuid, pg_temp.v('s')::uuid, '{"accepting":true}');
reset role;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
select throws_ok($$ select public.place_food_order(pg_temp.v('s')::uuid, jsonb_build_array(jsonb_build_object('item', pg_temp.v('club'), 'qty', 1)), 'Vijay', '9876543210', 'pickup') $$,
  'P0001', null, 'sold-out item refused');
select throws_ok($$ select public.place_food_order(pg_temp.v('s')::uuid, jsonb_build_array(jsonb_build_object('item', pg_temp.v('chai'), 'qty', 1)), 'Vijay', '123', 'pickup') $$,
  '22023', null, 'bad phone refused');
select throws_ok($$ select public.place_food_order(pg_temp.v('s')::uuid, jsonb_build_array(jsonb_build_object('item', pg_temp.v('chai'), 'qty', 1)), 'Vijay', '9876543210', 'court') $$,
  '22023', null, 'delivery needs a court');
insert into pg_temp.ctx select 'o', public.place_food_order(pg_temp.v('s')::uuid,
  jsonb_build_array(jsonb_build_object('item', pg_temp.v('chai'), 'qty', 2, 'price', 1), jsonb_build_object('item', pg_temp.v('wrap'), 'qty', 1)),
  'Vijay A', '98765 43210', 'court', 'Court 2', 'upi', 'less spicy')::text;
select is((pg_temp.v('o')::jsonb ->> 'total')::int, 2 * 40 + 220 + 20, 'total from menu prices + delivery (a price sent by the phone is ignored)');
select is((pg_temp.v('o')::jsonb ->> 'number')::int, 1, 'first order number');
select is(pg_temp.v('o')::jsonb ->> 'upi_id', 'courtside@okicici', 'UPI ID returned for the pay link');
select is((select count(*)::int from public.food_orders), 0, 'guests cannot list orders');
select is(public.food_order_status((pg_temp.v('o')::jsonb ->> 'order')::uuid, pg_temp.v('o')::jsonb ->> 'code') ->> 'status', 'placed', 'customer tracks with the code');
select is(public.food_order_status((pg_temp.v('o')::jsonb ->> 'order')::uuid, 'wrong'), null, 'wrong code shows nothing');
insert into pg_temp.ctx select 'o2', public.place_food_order(pg_temp.v('s')::uuid, jsonb_build_array(jsonb_build_object('item', pg_temp.v('chai'), 'qty', 1)), 'Rithika', '9876500000', 'pickup')::text;
select is((pg_temp.v('o2')::jsonb ->> 'number')::int, 2, 'numbers count up');
select lives_ok($$ select public.cancel_food_order((pg_temp.v('o2')::jsonb ->> 'order')::uuid, pg_temp.v('o2')::jsonb ->> 'code') $$, 'customer cancels before it is accepted');

-- the kitchen
select is(public.kitchen_board(pg_temp.v('kit')::jsonb ->> 'token', '0000x') ->> 'error', 'Wrong PIN.', 'wrong PIN rejected');
select throws_ok($$ select public.kitchen_board('not-a-token', '1234') $$, '42501', null, 'unknown link rejected');
select is(jsonb_array_length(public.kitchen_board(pg_temp.v('kit')::jsonb ->> 'token', pg_temp.v('kit')::jsonb ->> 'pin') -> 'orders'), 2, 'kitchen sees its orders');
select lives_ok($$ select public.kitchen_set_status(pg_temp.v('kit')::jsonb ->> 'token', pg_temp.v('kit')::jsonb ->> 'pin', (pg_temp.v('o')::jsonb ->> 'order')::uuid, 'accepted') $$, 'accept');
select throws_ok($$ select public.cancel_food_order((pg_temp.v('o')::jsonb ->> 'order')::uuid, pg_temp.v('o')::jsonb ->> 'code') $$, 'P0001', null, 'no cancelling once accepted');
select lives_ok($$ select public.kitchen_set_status(pg_temp.v('kit')::jsonb ->> 'token', pg_temp.v('kit')::jsonb ->> 'pin', (pg_temp.v('o')::jsonb ->> 'order')::uuid, 'ready') $$, 'ready');
select lives_ok($$ select public.kitchen_set_paid(pg_temp.v('kit')::jsonb ->> 'token', pg_temp.v('kit')::jsonb ->> 'pin', (pg_temp.v('o')::jsonb ->> 'order')::uuid, true) $$, 'mark paid');
select throws_ok($$ select public.kitchen_set_status(pg_temp.v('kit')::jsonb ->> 'token', pg_temp.v('kit')::jsonb ->> 'pin', (pg_temp.v('o')::jsonb ->> 'order')::uuid, 'cancelled') $$, '22023', null, 'cancelling needs a reason');
select lives_ok($$ select public.kitchen_set_available(pg_temp.v('kit')::jsonb ->> 'token', pg_temp.v('kit')::jsonb ->> 'pin', pg_temp.v('chai')::uuid, false) $$, 'kitchen marks sold out');
select throws_ok($$ select public.place_food_order(pg_temp.v('s')::uuid, jsonb_build_array(jsonb_build_object('item', pg_temp.v('chai'), 'qty', 1)), 'Vijay', '9876543210', 'pickup') $$,
  'P0001', null, 'and it cannot be ordered');
select is(public.food_order_status((pg_temp.v('o')::jsonb ->> 'order')::uuid, pg_temp.v('o')::jsonb ->> 'code') ->> 'paid', 'true', 'customer sees paid');
select throws_ok($$ select public.kitchen_set_status(pg_temp.v('kit')::jsonb ->> 'token', '9999', (pg_temp.v('o')::jsonb ->> 'order')::uuid, 'done') $$, '42501', null, 'actions need the PIN');

-- reset: old link stops working; 10 wrong PINs lock it
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000095f1","role":"authenticated"}',true);
set local role authenticated;
insert into pg_temp.ctx select 'kit2', public.host_reset_kitchen(pg_temp.v('s')::uuid)::text;
select is((select count(*)::int from public.food_orders where stall_id = pg_temp.v('s')::uuid), 2, 'host sees all orders');
reset role;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
select throws_ok($$ select public.kitchen_board(pg_temp.v('kit')::jsonb ->> 'token', pg_temp.v('kit')::jsonb ->> 'pin') $$, '42501', null, 'old link dead after reset');
select public.kitchen_board(pg_temp.v('kit2')::jsonb ->> 'token', 'bad!') from generate_series(1, 10);
select throws_ok($$ select public.kitchen_board(pg_temp.v('kit2')::jsonb ->> 'token', pg_temp.v('kit2')::jsonb ->> 'pin') $$, '42501', null, 'locked after 10 wrong PINs');
reset role;
select * from finish();
rollback;

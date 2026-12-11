-- Pick tallies (decision 62): a full or read-only admin reads how often each
-- seated player is picked, open games included, and never who picked them.
-- Every fixture ID is fake and in the 9000... range. The file runs in one
-- transaction that is rolled back.
begin;

select plan(14);

grant all on all tables in schema pg_temp to anon, authenticated, service_role;
grant all on all sequences in schema pg_temp to anon, authenticated, service_role;

create function pg_temp.u(n integer) returns uuid language sql as $$
  select ('a0000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid
$$;
-- The person row of sign-in n.
create function pg_temp.p(n integer) returns uuid language sql as $$
  select pg_temp.u(100 + n)
$$;

create function pg_temp.as_user(n integer) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.headers', '{}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- Sets the request headers the way the API gateway does.
create function pg_temp.hdr(v text) returns void language plpgsql as $$
begin
  perform set_config('request.headers', json_build_object('x-view-as', v)::text, true);
end $$;

-- One seat's tally on game 301, as text: first/second/pickers.
create function pg_temp.tally(n integer) returns text language sql as $$
  select t.first_picks || '/' || t.second_picks || '/' || t.pickers
    from public.pick_tallies(array[pg_temp.u(301)]) t
   where t.person_id = pg_temp.p(n)
$$;

-- Fixtures (as postgres) --------------------------------------------------------
-- Users: 1 full admin, 2 read-only admin, 3 to 9 players. 6 to 9 sit at game 301.
delete from public.whitelist;
delete from public.people;
delete from public.seasons;

insert into auth.users (id, email)
select pg_temp.u(n), '9000000000000' || lpad(n::text, 5, '0') || '@dev.invalid'
  from generate_series(1, 9) n;

insert into public.whitelist (discord_id, label, is_admin, is_read_admin)
select '9000000000000' || lpad(n::text, 5, '0'), 'User ' || n, n = 1, n = 2
  from generate_series(1, 9) n;

insert into public.people (id, display_name, discord_id, auth_user_id)
select pg_temp.p(n), 'User ' || n, '9000000000000' || lpad(n::text, 5, '0'), pg_temp.u(n)
  from generate_series(1, 9) n;

insert into public.seasons (id, slug, name, is_current, lists_lock_at)
values (pg_temp.u(201), 'tally', 'Tally', false, '2020-01-01T00:00:00Z');

-- Game 301 is open for picks.
insert into public.games (id, season_id, game_no, map_index, void)
values (pg_temp.u(301), pg_temp.u(201), 1, 0, false);
insert into public.game_seats (game_id, seat, person_id, faction) values
  (pg_temp.u(301), 1, pg_temp.p(6), 'cats'),
  (pg_temp.u(301), 2, pg_temp.p(7), 'birds'),
  (pg_temp.u(301), 3, pg_temp.p(8), 'otters'),
  (pg_temp.u(301), 4, pg_temp.p(9), 'WA');

-- Three pickers: 6 is picked first twice and second once, 7 first once and
-- second once, 8 and 9 never.
insert into public.picks (game_id, person_id, first_pick, second_pick) values
  (pg_temp.u(301), pg_temp.p(3), pg_temp.p(6), pg_temp.p(7)),
  (pg_temp.u(301), pg_temp.p(4), pg_temp.p(6), null),
  (pg_temp.u(301), pg_temp.p(5), pg_temp.p(7), pg_temp.p(6));

-- 1. The shape never names a picker ---------------------------------------------
select is((select proargnames from pg_catalog.pg_proc where proname = 'pick_tallies'),
  array['p_game_ids', 'game_id', 'person_id', 'first_picks', 'second_picks', 'pickers'],
  'the result has no picker column');
select is(has_function_privilege('anon', 'public.pick_tallies(uuid[])', 'execute'), false, 'anon cannot call it');

-- 2. The read-only admin -----------------------------------------------------------
select pg_temp.as_user(2);
select is((select count(*) from public.pick_tallies(array[pg_temp.u(301)])), 4::bigint, 'read admin: one row per seat');
select is(pg_temp.tally(6), '2/1/3', 'read admin: counts first and second picks on an open game');
select is(pg_temp.tally(7), '1/1/3', 'read admin: a second seat counts too');
select is(pg_temp.tally(8), '0/0/3', 'read admin: an unpicked seat is zeros');
select is((select count(*) from public.picks where game_id = pg_temp.u(301)), 0::bigint,
  'read admin: the open pick rows themselves stay hidden');
select is((select count(*) from public.pick_tallies(array[]::uuid[])), 0::bigint, 'read admin: no games, no rows');

-- 3. The full admin, plain and previewing ------------------------------------------
select pg_temp.as_user(1);
select is(pg_temp.tally(6), '2/1/3', 'full admin: same tallies');
select pg_temp.hdr('read_admin');
select is(pg_temp.tally(6), '2/1/3', 'full admin viewing as read admin: same tallies');
select pg_temp.hdr('player');
select throws_ok($$ select * from public.pick_tallies(array[pg_temp.u(301)]) $$, '42501', null,
  'full admin viewing as player: refused');

-- 4. Players are refused -------------------------------------------------------------
select pg_temp.as_user(3);
select throws_ok($$ select * from public.pick_tallies(array[pg_temp.u(301)]) $$, '42501', null, 'player: refused');
select pg_temp.as_user(6);
select throws_ok($$ select * from public.pick_tallies(array[pg_temp.u(301)]) $$, '42501', null, 'seated player: refused');
select pg_temp.as_user(3);
select is((select count(*) from public.picks where game_id = pg_temp.u(301)), 1::bigint, 'player: still reads only their own open pick');

select * from finish();
rollback;

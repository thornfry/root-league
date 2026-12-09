-- Read-only admin (decision 60): a second whitelist flag that opens the admin
-- screens for reading and changes nothing. Covers what a read-only admin sees
-- (never less than a player, never a play secret a player cannot see), that every
-- admin write refuses them, and how a full admin grants and removes the role.
-- Every fixture ID is fake and in the 9000... range. The file runs in one
-- transaction that is rolled back.
begin;

select plan(78);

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
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  execute 'reset role';
end $$;

create temp table ctx (open_id uuid, locked_id uuid);
grant select on ctx to anon, authenticated;

-- Fixtures (as postgres) --------------------------------------------------------
-- Users: 1 full admin, 2 read-only admin, 3 and 4 players.
delete from public.whitelist;
delete from public.people;
delete from public.seasons;

create temp table baseline as select coalesce(max(id), 0) as last_id from public.edit_log;
grant select on baseline to anon, authenticated;

insert into auth.users (id, email)
select pg_temp.u(n), '9000000000000' || lpad(n::text, 5, '0') || '@dev.invalid'
  from unnest(array[1, 2, 3, 4]) n;

insert into public.whitelist (discord_id, label, is_admin, is_read_admin)
select '9000000000000' || lpad(n::text, 5, '0'),
       (array['Full Admin', 'Read Admin', 'Player Three', 'Player Four'])[n],
       n = 1, n = 2
  from unnest(array[1, 2, 3, 4]) n;

insert into public.people (id, display_name, discord_id, auth_user_id)
select pg_temp.p(n), (array['Full Admin', 'Read Admin', 'Player Three', 'Player Four'])[n],
       '9000000000000' || lpad(n::text, 5, '0'), pg_temp.u(n)
  from unnest(array[1, 2, 3, 4]) n;

-- One season with lists still open, one already locked. Neither is current.
insert into public.seasons (id, slug, name, is_current, lists_lock_at)
values (pg_temp.u(201), 'open', 'Open', false, now() + interval '30 days'),
       (pg_temp.u(202), 'locked', 'Locked', false, '2020-01-01T00:00:00Z');
insert into ctx values (pg_temp.u(201), pg_temp.u(202));

insert into public.roster (season_id, person_id, list, position, ranked_factions, list_submitted) values
  (pg_temp.u(201), pg_temp.p(2), 'league', 1, '{own}', true),
  (pg_temp.u(201), pg_temp.p(3), 'league', 2, '{a,b}', true),
  (pg_temp.u(201), pg_temp.p(4), 'waitlist', 1, '{c,d}', true),
  (pg_temp.u(202), pg_temp.p(3), 'league', 1, '{e,f}', true),
  (pg_temp.u(202), pg_temp.p(4), 'league', 2, '{g,h}', true);

-- Game 301 is open for picks and has no seats. Game 302 is void, so closed.
-- Game 303 has a submission.
insert into public.games (id, season_id, game_no, map_index, void) values
  (pg_temp.u(301), pg_temp.u(202), 1, 0, false),
  (pg_temp.u(302), pg_temp.u(202), 2, 0, true),
  (pg_temp.u(303), pg_temp.u(202), 3, 0, false);

insert into public.picks (game_id, person_id, first_pick) values
  (pg_temp.u(301), pg_temp.p(3), pg_temp.p(4)),
  (pg_temp.u(301), pg_temp.p(4), pg_temp.p(3)),
  (pg_temp.u(301), pg_temp.p(2), pg_temp.p(3)),
  (pg_temp.u(302), pg_temp.p(3), pg_temp.p(4));

insert into public.submissions (game_id, person_id, winners)
values (pg_temp.u(303), pg_temp.p(3), array[pg_temp.p(3)]);

-- 1. The helpers --------------------------------------------------------------------
select pg_temp.as_user(2);
select is(app.is_admin(), false, 'read admin: is_admin stays false');
select is(app.is_admin_reader(), true, 'read admin: is_admin_reader is true');
select pg_temp.as_user(1);
select is(app.is_admin_reader(), true, 'full admin: is_admin_reader is true');
select pg_temp.as_user(3);
select is(app.is_admin_reader(), false, 'player: is_admin_reader is false');

-- 2. What a player sees (the floor a read admin must not fall below) ----------------
select is((select count(*) from public.whitelist), 0::bigint, 'player: whitelist shows no rows');
select is((select count(*) from public.submissions), 1::bigint, 'player: submissions show only their own');
select is((select count(*) from public.picks where game_id = pg_temp.u(301)), 1::bigint, 'player: an open game shows only their own pick');
select is((select count(*) from public.roster_public where list is not null), 0::bigint, 'player: roster_public hides list');
select is((select count(*) from public.roster_public where ranked_factions is not null), 3::bigint,
  'player: roster_public shows their own open list and every locked list');

-- 3. The read admin ---------------------------------------------------------------
select pg_temp.as_user(2);

select is((select count(*) from public.whitelist), 4::bigint, 'read admin: reads the whole whitelist');
select is((select count(*) from public.submissions), 1::bigint, 'read admin: reads every submission');
select is((select count(*) from public.roster), 0::bigint, 'read admin: the raw roster table shows no rows');
select is((select count(*) from public.picks where game_id = pg_temp.u(301)), 1::bigint, 'read admin: an open game shows only their own pick');
select is((select count(*) from public.picks where game_id = pg_temp.u(302)), 1::bigint, 'read admin: a closed game shows everyone''s picks');
select is((select count(*) from public.picks where person_id in (pg_temp.p(3), pg_temp.p(4)) and game_id = pg_temp.u(301)), 0::bigint,
  'read admin: no open pick of another person');

select is((select count(*) from public.roster_public where list is not null), 5::bigint, 'read admin: roster_public shows list on every row');
select is((select count(*) from public.roster_public where "position" is not null and joined_at is not null), 5::bigint,
  'read admin: roster_public shows position and joined_at on every row');
select is((select count(*) from public.roster_public where list_flagged is not null), 5::bigint, 'read admin: roster_public shows list_flagged on every row');
select is((select count(*) from public.roster_public where season_id = pg_temp.u(201) and person_id in (pg_temp.p(3), pg_temp.p(4))
                                                   and ranked_factions is null), 2::bigint,
  'read admin: another person''s list is hidden while lists are open');
select is((select ranked_factions from public.roster_public where season_id = pg_temp.u(201) and person_id = pg_temp.p(2)), '{own}'::text[],
  'read admin: their own open list is visible');
select is((select count(*) from public.roster_public where season_id = pg_temp.u(202) and ranked_factions is not null), 2::bigint,
  'read admin: lists are visible once locked');

select is((select count(*) from public.edit_log where id > (select last_id from baseline) and table_name = 'games'), 3::bigint,
  'read admin: the log shows game rows');
select ok((select count(*) from public.edit_log where id > (select last_id from baseline) and table_name = 'whitelist') > 0,
  'read admin: the log shows whitelist rows');
select is((select count(*) from public.edit_log where id > (select last_id from baseline) and table_name = 'picks'), 2::bigint,
  'read admin: the log shows picks only for their own picks and closed games');
select is((select count(*) from public.edit_log where id > (select last_id from baseline) and table_name = 'roster'), 3::bigint,
  'read admin: the log shows roster rows only where the list is visible');

select is((select public.whoami() ->> 'is_read_admin'), 'true', 'read admin: whoami reports is_read_admin');
select is((select public.whoami() ->> 'is_admin'), 'false', 'read admin: whoami reports is_admin false');
select is((select public.whoami() -> 'roles'), '["viewer", "read_admin"]'::jsonb, 'read admin: whoami roles are viewer and read_admin');

select throws_ok($$select public.submit_result(pg_temp.u(301), array[pg_temp.p(3)])$$, '42501', null,
  'read admin: submit_result for a game they are not seated at is refused');
select is((select count(*) from public.settlements where game_id = pg_temp.u(301)), 0::bigint, 'read admin: the refused result left no settlement');

-- Every admin write refuses a read admin.
select throws_ok($$select public.whitelist_add('900000000000000050')$$, '42501', 'Only an admin can do this.', 'read admin: whitelist_add is refused');
select throws_ok($$select public.whitelist_add_many('[]'::jsonb)$$, '42501', 'Only an admin can do this.', 'read admin: whitelist_add_many is refused');
select throws_ok($$select public.whitelist_label('900000000000000003', 'x')$$, '42501', 'Only an admin can do this.', 'read admin: whitelist_label is refused');
select throws_ok($$select public.whitelist_remove('900000000000000003')$$, '42501', 'Only an admin can do this.', 'read admin: whitelist_remove is refused');
select throws_ok($$select public.whitelist_set_admin('900000000000000003', true)$$, '42501', 'Only an admin can do this.', 'read admin: whitelist_set_admin is refused');
select throws_ok($$select public.whitelist_set_read_admin('900000000000000003', true)$$, '42501', 'Only an admin can do this.', 'read admin: whitelist_set_read_admin is refused');
select throws_ok($$select public.season_create('Nope')$$, '42501', 'Only an admin can do this.', 'read admin: season_create is refused');
select throws_ok($$select public.season_save((select open_id from ctx), 'Nope')$$, '42501', 'Only an admin can do this.', 'read admin: season_save is refused');
select throws_ok($$select public.season_lock_lists((select open_id from ctx))$$, '42501', 'Only an admin can do this.', 'read admin: season_lock_lists is refused');
select throws_ok($$select public.season_unlock_lists((select locked_id from ctx))$$, '42501', 'Only an admin can do this.', 'read admin: season_unlock_lists is refused');
select throws_ok($$select public.roster_move((select open_id from ctx), pg_temp.p(3), 'waitlist')$$, '42501', 'Only an admin can do this.', 'read admin: roster_move is refused');
select throws_ok($$select public.roster_swap((select open_id from ctx), pg_temp.p(3), pg_temp.p(4))$$, '42501', 'Only an admin can do this.', 'read admin: roster_swap is refused');
select throws_ok($$select public.roster_add((select open_id from ctx), 'Nobody')$$, '42501', 'Only an admin can do this.', 'read admin: roster_add is refused');
select throws_ok($$select public.roster_remove((select open_id from ctx), pg_temp.p(3))$$, '42501', 'Only an admin can do this.', 'read admin: roster_remove is refused');
select throws_ok($$select public.roster_set_list((select open_id from ctx), pg_temp.p(3), '{a}'::text[])$$, '42501', 'Only an admin can do this.', 'read admin: roster_set_list is refused');
select throws_ok($$select public.publish_pairings((select open_id from ctx), 's', '{}'::uuid[], '[]'::jsonb)$$, '42501', 'Only an admin can do this.', 'read admin: publish_pairings is refused');
select throws_ok($$select public.settle_game(pg_temp.u(301), '{}'::uuid[])$$, '42501', 'Only an admin can do this.', 'read admin: settle_game is refused');
select throws_ok($$select public.reopen_game(pg_temp.u(301))$$, '42501', 'Only an admin can do this.', 'read admin: reopen_game is refused');
select throws_ok($$select public.void_game(pg_temp.u(301), true)$$, '42501', 'Only an admin can do this.', 'read admin: void_game is refused');
select throws_ok($$select public.fixit_update('people', '{}'::jsonb, '{}'::jsonb)$$, '42501', 'Only an admin can do this.', 'read admin: fixit_update is refused');
select throws_ok($$select public.fixit_insert('people', '{}'::jsonb)$$, '42501', 'Only an admin can do this.', 'read admin: fixit_insert is refused');
select throws_ok($$select public.fixit_delete('people', '{}'::jsonb)$$, '42501', 'Only an admin can do this.', 'read admin: fixit_delete is refused');
select throws_ok($$select public.fixit_delete_preview('people', '{}'::jsonb)$$, '42501', 'Only an admin can do this.', 'read admin: fixit_delete_preview is refused');
select throws_ok($$select public.fixit_warnings('people', '{}'::jsonb)$$, '42501', 'Only an admin can do this.', 'read admin: fixit_warnings is refused');
select throws_ok($$select public.link_person(pg_temp.p(3), pg_temp.p(4))$$, '42501', 'Only an admin can do this.', 'read admin: link_person is refused');
select throws_ok($$select public.replace_player((select open_id from ctx), pg_temp.p(3), pg_temp.p(4))$$, '42501', 'Only an admin can do this.', 'read admin: replace_player is refused');
select throws_ok($$select public.export_league_state((select open_id from ctx))$$, '42501', 'Only an admin can do this.', 'read admin: export_league_state is refused');
select throws_ok($$select public.import_league_state((select open_id from ctx), '{}'::jsonb)$$, '42501', 'Only an admin can do this.', 'read admin: import_league_state is refused');
select throws_ok($$select public.import_league_state((select open_id from ctx), '{}'::jsonb, true)$$, '42501', 'Only an admin can do this.', 'read admin: import_league_state (preview) is refused');

-- 4. A player ------------------------------------------------------------------------
select pg_temp.as_user(3);
select is((select public.whoami() ->> 'is_read_admin'), 'false', 'player: whoami reports is_read_admin false');
select is((select count(*) from public.edit_log), 0::bigint, 'player: the log shows no rows');
select throws_ok($$select public.whitelist_set_read_admin('900000000000000004', true)$$, '42501', 'Only an admin can do this.',
  'player: whitelist_set_read_admin is refused');

-- 5. The full admin -----------------------------------------------------------------
select pg_temp.as_user(1);
select ok((select count(*) from public.edit_log where id > (select last_id from baseline) and table_name = 'picks') = 4,
  'admin: the log shows every pick row');
select is((select count(*) from public.edit_log where id > (select last_id from baseline) and table_name = 'roster'), 5::bigint,
  'admin: the log shows every roster row');
select is((select count(*) from public.roster), 5::bigint, 'admin: the raw roster table shows every row');
select is((select is_read_admin from public.whitelist_set_read_admin('900000000000000003', true)), true,
  'admin: grants read-only admin');
select is((select public.whoami() ->> 'is_admin'), 'true', 'admin: whoami still reports admin');
select is((select count(*) from public.whitelist where is_read_admin), 2::bigint, 'admin: two people now hold read-only admin');
select is((select is_read_admin from public.whitelist_set_read_admin('900000000000000003', false)), false,
  'admin: removes read-only admin');
select throws_ok($$select public.whitelist_set_read_admin('900000000000000001', true)$$, '22023',
  'This person is already an admin. Remove admin first.', 'admin: a full admin cannot also be made read-only');
select throws_ok($$select public.whitelist_set_read_admin('900000000000000077', true)$$, 'P0002', null,
  'admin: an unknown ID is refused');
select throws_ok($$select public.whitelist_set_read_admin('900000000000000003', null)$$, '22023', null,
  'admin: a missing answer is refused');
select is((select count(*) from public.whitelist where is_read_admin and is_admin), 0::bigint, 'admin: nobody holds both flags');

select is((select is_admin from public.whitelist_set_admin('900000000000000002', true)), true, 'admin: promotes the read-only admin');
select is((select is_read_admin from public.whitelist where discord_id = '900000000000000002'), false,
  'admin: making someone a full admin clears the read-only flag');
select is((select is_admin from public.whitelist_set_admin('900000000000000002', false)), false, 'admin: demotes them again');
select is((select is_read_admin from public.whitelist where discord_id = '900000000000000002'), false,
  'admin: demoting does not bring the read-only flag back');

-- 6. The constraint -----------------------------------------------------------------
select pg_temp.as_owner();
select throws_ok($$update public.whitelist set is_admin = true, is_read_admin = true where discord_id = '900000000000000004'$$,
  '23514', null, 'constraint: both flags on one row are rejected');

select * from finish();
rollback;

-- View as (decision 61): the x-view-as request header lets a full admin preview
-- a read-only admin or a player. It can only lower rights: a full admin loses
-- admin powers, a read-only admin sending 'player' loses reader rights, and
-- nobody gains anything by sending it. Unknown values are ignored, and whoami
-- reports the previewed role. Every fixture ID is fake and in the 9000... range.
-- The file runs in one transaction that is rolled back.
begin;

select plan(39);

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

-- Sets the request headers the way the API gateway does. Null means no x-view-as.
create function pg_temp.hdr(v text) returns void language plpgsql as $$
begin
  perform set_config('request.headers',
    case when v is null then '{}' else json_build_object('x-view-as', v)::text end, true);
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

-- 1. A full admin, no header (the baseline) -----------------------------------------
select pg_temp.as_user(1);
select pg_temp.hdr(null);
select is(app.is_admin(), true, 'admin: is_admin is true without a header');
select is((select count(*) from public.picks where game_id = pg_temp.u(301) and person_id in (pg_temp.p(3), pg_temp.p(4))), 2::bigint,
  'admin: sees other people''s open picks without a header');

-- 2. A full admin previewing read_admin ------------------------------------------------
select pg_temp.hdr('read_admin');
select is(app.is_admin_reader(), true, 'preview read_admin: is_admin_reader is true');
select is(app.is_admin(), false, 'preview read_admin: is_admin is false');
select throws_ok($$select public.whitelist_add('900000000000000050')$$, '42501', 'Only an admin can do this.',
  'preview read_admin: an admin write is refused');
select is((select count(*) from public.whitelist), 4::bigint, 'preview read_admin: reads the whitelist');
select is((select count(*) from public.picks where game_id = pg_temp.u(301) and person_id in (pg_temp.p(3), pg_temp.p(4))), 0::bigint,
  'preview read_admin: no open pick of another person');
select is((select count(*) from public.roster_public where season_id = pg_temp.u(201) and person_id in (pg_temp.p(3), pg_temp.p(4))
                                                   and ranked_factions is null), 2::bigint,
  'preview read_admin: another person''s list is hidden while lists are open');

-- 3. A full admin previewing player ----------------------------------------------------
select pg_temp.hdr('player');
select is(app.is_admin_reader(), false, 'preview player: is_admin_reader is false');
select is(app.is_admin(), false, 'preview player: is_admin is false');
select is((select count(*) from public.whitelist), 0::bigint, 'preview player: the whitelist reads empty');
select throws_ok($$select public.whitelist_add('900000000000000050')$$, '42501', 'Only an admin can do this.',
  'preview player: an admin write is refused');

-- 4. A plain player gains nothing --------------------------------------------------------
select pg_temp.as_user(3);
select pg_temp.hdr('read_admin');
select is(app.is_admin(), false, 'player sending read_admin: is_admin is false');
select is(app.is_admin_reader(), false, 'player sending read_admin: is_admin_reader is false');
select is((select count(*) from public.whitelist), 0::bigint, 'player sending read_admin: the whitelist reads empty');
select pg_temp.hdr('player');
select is(app.is_admin(), false, 'player sending player: is_admin is false');
select is(app.is_admin_reader(), false, 'player sending player: is_admin_reader is false');
select is((select count(*) from public.whitelist), 0::bigint, 'player sending player: the whitelist reads empty');

-- 5. A read-only admin ----------------------------------------------------------------------
select pg_temp.as_user(2);
select pg_temp.hdr('read_admin');
select is(app.is_admin_reader(), true, 'read admin sending read_admin: keeps reader rights');
select is((select count(*) from public.whitelist), 4::bigint, 'read admin sending read_admin: reads the whitelist');
select pg_temp.hdr('player');
select is(app.is_admin_reader(), false, 'read admin sending player: loses reader rights');
select is((select count(*) from public.whitelist), 0::bigint, 'read admin sending player: the whitelist reads empty');

-- 6. Unknown values are ignored -----------------------------------------------------------
select pg_temp.as_user(1);
select pg_temp.hdr('admin');
select is(app.is_admin(), true, 'unknown value admin: a full admin stays a full admin');
select pg_temp.hdr('xyz');
select is(app.is_admin(), true, 'unknown value xyz: a full admin stays a full admin');
select is(app.view_as(), null, 'unknown value xyz: view_as is null');
select set_config('request.headers', '', true);
select is(app.view_as(), null, 'empty headers setting: view_as is null');

-- 7. whoami ----------------------------------------------------------------------------------
select pg_temp.hdr('read_admin');
select is((select public.whoami() ->> 'is_admin'), 'false', 'preview read_admin: whoami is_admin is false');
select is((select public.whoami() ->> 'is_read_admin'), 'true', 'preview read_admin: whoami is_read_admin is true');
select is((select public.whoami() -> 'roles'), '["viewer", "read_admin"]'::jsonb, 'preview read_admin: whoami roles have read_admin and not admin');
select is((select public.whoami() ->> 'viewing_as'), 'read_admin', 'preview read_admin: whoami viewing_as is read_admin');
select pg_temp.hdr('player');
select is((select public.whoami() ->> 'is_admin'), 'false', 'preview player: whoami is_admin is false');
select is((select public.whoami() ->> 'is_read_admin'), 'false', 'preview player: whoami is_read_admin is false');
select is((select public.whoami() -> 'roles'), '["viewer"]'::jsonb, 'preview player: whoami roles have no admin role');
select is((select public.whoami() ->> 'viewing_as'), 'player', 'preview player: whoami viewing_as is player');
select pg_temp.hdr(null);
select is((select public.whoami() ->> 'viewing_as'), null, 'no header: whoami viewing_as is null');
select is((select public.whoami() ->> 'is_admin'), 'true', 'no header: whoami is_admin is true');
select pg_temp.as_user(3);
select pg_temp.hdr('read_admin');
select is((select public.whoami() ->> 'viewing_as'), null, 'player sending read_admin: whoami viewing_as is null');
select is((select public.whoami() ->> 'is_read_admin'), 'false', 'player sending read_admin: whoami is_read_admin is false');
select pg_temp.as_user(2);
select pg_temp.hdr('player');
select is((select public.whoami() ->> 'viewing_as'), null, 'read admin sending player: whoami viewing_as is null');

select * from finish();
rollback;

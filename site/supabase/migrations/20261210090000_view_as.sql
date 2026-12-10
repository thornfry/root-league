-- Admins preview a role (decision 61; builds on 60). A full admin can ask the
-- database to treat them as a read-only admin or as a plain player. The browser
-- sends the request header `x-view-as` (read_admin or player). The header can only
-- LOWER what the caller may do, so anyone can send it and gain nothing.
--
-- The rule
--   * `app.view_as()` reads the header and returns 'read_admin' or 'player'. Any
--     other value, a missing header or an empty setting is null.
--   * `app.is_admin()` (full admin) additionally needs `app.view_as()` to be null.
--   * `app.is_admin_reader()` (full or read-only admin) additionally needs the
--     header not to be 'player'.
--   * Every write stays on `app.require_admin()`, which calls `app.is_admin()`, so
--     a preview refuses writes and every read rule applies as it would for that
--     role. It is still the caller: their own picks, list and seat.
--   * `whoami()` reports the previewed role, plus `viewing_as`, which is set only
--     when the caller really is a full admin. Anyone else sending the header sees
--     null, so no preview band appears for them.
--
-- A new privilege check must go through `app.is_admin()` or
-- `app.is_admin_reader()`, never the whitelist flags directly.

create function app.view_as()
returns text
language sql
stable
set search_path = ''
as $$
  select case v when 'read_admin' then 'read_admin' when 'player' then 'player' end
    from (select nullif(current_setting('request.headers', true), '')::json ->> 'x-view-as' as v) h
$$;
revoke all on function app.view_as() from public;
grant execute on function app.view_as() to authenticated;

create or replace function app.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.whitelist w
                  where w.discord_id = app.discord_id() and w.is_admin)
     and app.view_as() is null
$$;

create or replace function app.is_admin_reader()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.whitelist w
                  where w.discord_id = app.discord_id() and (w.is_admin or w.is_read_admin))
     and app.view_as() is distinct from 'player'
$$;

-- whoami: the previewed role and viewing_as -------------------------------------

create or replace function public.whoami()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  did text;
  meta jsonb;
  wl public.whitelist;
  p public.people;
  roles jsonb := '[]'::jsonb;
  on_list text;
  started timestamptz;
begin
  if uid is null then
    return jsonb_build_object('signed_in', false, 'whitelisted', false,
                              'is_admin', false, 'roles', roles, 'viewing_as', null);
  end if;

  did := app.discord_id();
  select u.raw_user_meta_data into meta from auth.users u where u.id = uid;
  select * into wl from public.whitelist w where w.discord_id = did;

  if found then
    roles := '["viewer"]'::jsonb;
    select * into p from public.people x where x.auth_user_id = uid;
    if p.id is not null then
      select r.list, s.started_at into on_list, started
        from public.roster r
        join public.seasons s on s.id = r.season_id and s.is_current
       where r.person_id = p.id;
      if found then
        roles := roles || jsonb_build_array(
          case when started is not null and on_list = 'league' then 'league_player' else 'prospect' end);
      end if;
    end if;
    if app.is_admin() then
      roles := roles || '["admin"]'::jsonb;
    elsif app.is_admin_reader() then
      roles := roles || '["read_admin"]'::jsonb;
    end if;
  end if;

  return jsonb_build_object(
    'signed_in', true,
    'discord_id', did,
    'discord_name', coalesce(meta #>> '{custom_claims,global_name}',
                             meta ->> 'full_name', meta ->> 'name', did),
    'whitelisted', wl.discord_id is not null,
    'is_admin', app.is_admin(),
    'is_read_admin', app.is_admin_reader() and not app.is_admin(),
    'person_id', p.id,
    'display_name', p.display_name,
    'roles', roles,
    'viewing_as', case when coalesce(wl.is_admin, false) then app.view_as() end
  );
end;
$$;

-- A read-only admin role (decision 60; amends 43, adds a role to 17). A read-only
-- admin can open the admin screens and change nothing.
--
-- The rule
--   * A read-only admin never sees less than a regular whitelisted player would,
--     and never sees a play secret a player could not see: open picks and other
--     people's ranked lists before lock stay hidden, exactly as for a player.
--   * Every write stays on `app.require_admin()`, which means a full admin only.
--     `app.is_admin()` keeps its meaning (full admin). The new
--     `app.is_admin_reader()` is true for a full or a read-only admin and is used
--     only where an admin screen reads.
--   * Fix it and the CSV export/import stay full-admin only. They read raw tables
--     and the whole log, which would show the secrets above. They are not changed
--     here, and the whitelist is not on their allowlists, so nothing is added.
--
-- Reads this file widens: whitelist, submissions, edit_log (with the same secret
-- filter for pick and roster rows) and the admin-only columns of roster_public.
-- Left alone: picks, pickem_scores, the raw roster table, app.can_see_list and
-- every write function except the two whitelist ones below.

-- The flag -------------------------------------------------------------------

alter table public.whitelist add column is_read_admin boolean not null default false;
alter table public.whitelist add constraint whitelist_one_admin_kind
  check (not (is_admin and is_read_admin));

create function app.is_admin_reader()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.whitelist w
                  where w.discord_id = app.discord_id() and (w.is_admin or w.is_read_admin))
$$;
revoke all on function app.is_admin_reader() from public;
grant execute on function app.is_admin_reader() to authenticated;

-- Reads ----------------------------------------------------------------------

select app.lock_down('public.whitelist', 'app.is_admin_reader()');

select app.lock_down('public.submissions',
  'app.is_whitelisted() and (person_id = app.person_id() or app.is_admin_reader())');

-- A full admin reads every log row. A read-only admin reads every row except the
-- ones that would show a play secret: another person's pick on an open game, and
-- a roster row whose ranked list the caller could not read on Players.
select app.lock_down('public.edit_log',
  $p$app.is_admin() or (app.is_admin_reader() and (
       table_name not in ('picks', 'roster')
    or (table_name = 'picks' and (
          coalesce(new, old) ->> 'person_id' = app.person_id()::text
          or app.picks_closed((coalesce(new, old) ->> 'game_id')::uuid)))
    or (table_name = 'roster'
        and app.can_see_list((coalesce(new, old) ->> 'season_id')::uuid,
                             (coalesce(new, old) ->> 'person_id')::uuid))))$p$);

-- Same columns, same order as before. ranked_factions keeps app.can_see_list, so
-- a read-only admin sees a list only when a player would.
create or replace view public.roster_public as
select r.season_id,
       r.person_id,
       p.display_name,
       (r.person_id = app.person_id()) as is_me,
       r.list_submitted as list_in,
       case when app.can_see_list(r.season_id, r.person_id) then r.ranked_factions end as ranked_factions,
       case when r.person_id = app.person_id() or app.is_admin_reader() then r.list_flagged end as list_flagged,
       case when app.is_admin_reader() then r.list end as list,
       case when app.is_admin_reader() then r.position end as "position",
       case when app.is_admin_reader() then r.joined_at end as joined_at
  from public.roster r
  join public.people p on p.id = r.person_id
 where app.is_whitelisted();
revoke all on public.roster_public from public, anon, authenticated;
grant select on public.roster_public to authenticated;

-- Granting -------------------------------------------------------------------

create function public.whitelist_set_read_admin(p_discord_id text, p_is_read_admin boolean)
returns public.whitelist
language plpgsql
security definer
set search_path = ''
as $$
declare
  id text := btrim(p_discord_id);
  w public.whitelist;
begin
  perform app.require_admin();
  if p_is_read_admin is null then
    raise exception 'Say whether the person is a read-only admin.' using errcode = '22023';
  end if;
  select * into w from public.whitelist x where x.discord_id = id;
  if not found then
    raise exception '% is not on the whitelist.', coalesce(p_discord_id, '') using errcode = 'P0002';
  end if;
  if p_is_read_admin and w.is_admin then
    raise exception 'This person is already an admin. Remove admin first.' using errcode = '22023';
  end if;
  update public.whitelist set is_read_admin = p_is_read_admin where discord_id = id returning * into w;
  return w;
end;
$$;
revoke all on function public.whitelist_set_read_admin(text, boolean) from public, anon;
grant execute on function public.whitelist_set_read_admin(text, boolean) to authenticated;

-- Making someone a full admin drops the read-only flag in the same update.
create or replace function public.whitelist_set_admin(p_discord_id text, p_is_admin boolean)
returns public.whitelist
language plpgsql
security definer
set search_path = ''
as $$
declare
  id text := btrim(p_discord_id);
  w public.whitelist;
begin
  perform app.require_admin();
  if p_is_admin is null then
    raise exception 'Say whether the person is an admin.' using errcode = '22023';
  end if;
  perform 1 from public.whitelist x where x.is_admin for update;
  select * into w from public.whitelist x where x.discord_id = id;
  if not found then
    raise exception '% is not on the whitelist.', coalesce(p_discord_id, '') using errcode = 'P0002';
  end if;
  if w.is_admin and not p_is_admin
     and (select count(*) from public.whitelist x where x.is_admin) = 1 then
    raise exception 'Cannot remove the last admin. Make someone else an admin first.';
  end if;
  update public.whitelist
     set is_admin = p_is_admin,
         is_read_admin = is_read_admin and not p_is_admin
   where discord_id = id returning * into w;
  return w;
end;
$$;

-- whoami: the flag and the read_admin role ---------------------------------------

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
                              'is_admin', false, 'roles', roles);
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
    if wl.is_admin then
      roles := roles || '["admin"]'::jsonb;
    elsif wl.is_read_admin then
      roles := roles || '["read_admin"]'::jsonb;
    end if;
  end if;

  return jsonb_build_object(
    'signed_in', true,
    'discord_id', did,
    'discord_name', coalesce(meta #>> '{custom_claims,global_name}',
                             meta ->> 'full_name', meta ->> 'name', did),
    'whitelisted', wl.discord_id is not null,
    'is_admin', coalesce(wl.is_admin, false),
    'is_read_admin', coalesce(wl.is_read_admin, false),
    'person_id', p.id,
    'display_name', p.display_name,
    'roles', roles
  );
end;
$$;

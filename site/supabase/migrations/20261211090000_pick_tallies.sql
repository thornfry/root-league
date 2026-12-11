-- Pick tallies for admins (decision 62, amends 60). A full or read-only admin
-- reads how often each seated player is picked, on open games too, without ever
-- seeing who picked whom.
--
-- The rule
--   * `pick_tallies(p_game_ids)` returns one row per seat of each listed game:
--     the seated player, how many pick rows name them first and second, and how
--     many pick rows the game has in all. Seats with no picks come back as zeros.
--   * It never returns the picker. `public.picks` keeps its read policy, so a
--     read-only admin still cannot read another person's open pick row.
--   * Only `app.is_admin_reader()` may call it. Everyone else, a full admin
--     previewing a player included, gets an error.

create function public.pick_tallies(p_game_ids uuid[])
returns table (game_id uuid, person_id uuid, first_picks integer, second_picks integer, pickers integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.is_admin_reader() then
    raise exception 'Only an admin can read pick tallies.' using errcode = '42501';
  end if;
  return query
    select s.game_id,
           s.person_id,
           (select count(*)::integer from public.picks p where p.game_id = s.game_id and p.first_pick = s.person_id),
           (select count(*)::integer from public.picks p where p.game_id = s.game_id and p.second_pick = s.person_id),
           (select count(*)::integer from public.picks p where p.game_id = s.game_id)
      from public.game_seats s
     where s.game_id = any(p_game_ids)
     order by s.game_id, s.seat;
end
$$;
revoke all on function public.pick_tallies(uuid[]) from public, anon;
grant execute on function public.pick_tallies(uuid[]) to authenticated;

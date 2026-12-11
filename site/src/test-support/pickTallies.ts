import type { PickTally } from '../db/pickReport'

/** What `pick_tallies` answers for these games, worked out from plain pick rows. Test-only. */
export function talliesFrom(
  games: { id: string; seats: { person_id: string }[] }[],
  picks: { game_id: string; first_pick: string; second_pick: string | null }[],
): PickTally[] {
  return games.flatMap(g => {
    const rows = picks.filter(p => p.game_id === g.id)
    return g.seats.map(s => ({
      game_id: g.id,
      person_id: s.person_id,
      first_picks: rows.filter(p => p.first_pick === s.person_id).length,
      second_picks: rows.filter(p => p.second_pick === s.person_id).length,
      pickers: rows.length,
    }))
  })
}

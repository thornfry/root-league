import type { Db } from './client'

/**
 * How often one seated player is picked on one game, from `pick_tallies` (decision 62). It never says who picked:
 * `person_id` is the seated player, and `pickers` is how many pick rows the game has.
 */
export interface PickTally { game_id: string; person_id: string; first_picks: number; second_picks: number; pickers: number }
export interface GameShares { gameId: string; hasPicks: boolean; shares: Record<string, number> }

/**
 * Per game, the share (0 to 1) of that game's pick rows that back each seated player, as first or
 * second pick alike. Seats of one table can sum past 1, since each row backs up to two players.
 */
export function pickShares(games: { id: string; seats: { person_id: string }[] }[], tallies: PickTally[]): GameShares[] {
  return games.map(g => {
    const rows = tallies.filter(t => t.game_id === g.id)
    const pickers = rows[0]?.pickers ?? 0
    const shares: Record<string, number> = {}
    for (const s of g.seats) {
      const t = rows.find(r => r.person_id === s.person_id)
      shares[s.person_id] = t && pickers ? (t.first_picks + t.second_picks) / pickers : 0
    }
    return { gameId: g.id, hasPicks: pickers > 0, shares }
  })
}

export interface BackedRow { personId: string; name: string; rank: number; first: number; second: number; total: number }

/**
 * Players ranked by how often they are picked across the given games: first and second picks added
 * together, first picks breaking ties, then name. Equal totals and firsts share a rank. Players never
 * picked are left out.
 */
export function mostBacked(games: { id: string; seats: { person_id: string; name: string }[] }[], tallies: PickTally[]): BackedRow[] {
  const names = new Map(games.flatMap(g => g.seats.map(s => [s.person_id, s.name] as const)))
  const ids = new Set(games.map(g => g.id))
  const sums = new Map<string, { first: number; second: number }>()
  for (const t of tallies) {
    if (!ids.has(t.game_id)) continue
    const sum = sums.get(t.person_id) ?? { first: 0, second: 0 }
    sum.first += t.first_picks
    sum.second += t.second_picks
    sums.set(t.person_id, sum)
  }
  const rows = [...sums]
    .map(([personId, s]) => ({ personId, name: names.get(personId) ?? 'Unknown', first: s.first, second: s.second, total: s.first + s.second }))
    .filter(r => r.total > 0)
    .sort((a, b) => b.total - a.total || b.first - a.first || a.name.localeCompare(b.name))
  const ranked: BackedRow[] = []
  rows.forEach((r, i) => {
    const prev = ranked[i - 1]
    const tied = prev && prev.total === r.total && prev.first === r.first
    ranked.push({ ...r, rank: tied ? prev.rank : i + 1 })
  })
  return ranked
}

/** The tallies for these games. Admins only; the database refuses anyone else. */
export async function fetchPickTallies(db: Db, gameIds: string[]): Promise<PickTally[]> {
  if (!gameIds.length) return []
  const { data, error } = await db.rpc('pick_tallies', { p_game_ids: gameIds })
  if (error) throw new Error(error.message)
  return data
}

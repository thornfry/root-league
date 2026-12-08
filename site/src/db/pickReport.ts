import type { Db } from './client'

/** A pick row as the report reads it. There is deliberately no person here. */
export interface ReportPick { game_id: string; first_pick: string; second_pick: string | null }
export interface GameShares { gameId: string; hasPicks: boolean; shares: Record<string, number> }

/**
 * Per game, the share (0 to 1) of that game's pick rows that back each seated player, as first or
 * second pick alike. Seats of one table can sum past 1, since each row backs up to two players.
 */
export function pickShares(games: { id: string; seats: { person_id: string }[] }[], picks: ReportPick[]): GameShares[] {
  return games.map(g => {
    const rows = picks.filter(p => p.game_id === g.id)
    const shares: Record<string, number> = {}
    for (const s of g.seats) {
      const backed = rows.filter(p => p.first_pick === s.person_id || p.second_pick === s.person_id).length
      shares[s.person_id] = rows.length ? backed / rows.length : 0
    }
    return { gameId: g.id, hasPicks: rows.length > 0, shares }
  })
}

/** Reads only the columns the report needs. Never select person_id: the report is deidentified. */
export async function fetchReportPicks(db: Db, gameIds: string[]): Promise<ReportPick[]> {
  if (!gameIds.length) return []
  const { data, error } = await db.from('picks').select('game_id, first_pick, second_pick').in('game_id', gameIds)
  if (error) throw new Error(error.message)
  return data
}

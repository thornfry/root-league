import '@testing-library/jest-dom/vitest'
import { configure, screen } from '@testing-library/react'
import { vi } from 'vitest'
import { makeFakeDb } from '../../test-support/fakeDb'
import { renderApp } from '../../test-support/renderApp'
import { filterGames, fetchPairings, fetchGameHistory } from '../../db/games'
import type { Db } from '../../db/client'

// Parallel build agents can delay otherwise immediate query microtasks.
configure({ asyncUtilTimeout: 10_000 })
vi.setConfig({ testTimeout: 30_000 })

const h = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('../../db/client', () => ({ getSupabase: () => h.db, isConfigured: () => true }))
const codes = ['cats', 'birds', 'otters', 'WA']
const names = ['An unusually long player name that must wrap across lines on a phone', 'Blair', 'Casey', 'Devon']
function fixture(stage = 'live') {
  const auth = makeFakeDb()
  const season = { id: 'season', name: 'Test season', capacity: 8, games_each: 2, maps: ['Autumn', 'Winter'], lists_lock_at: '2026-12-01T20:00:00Z' }
  const states = ['upcoming', 'recorded', 'settled', 'disputed', 'void']
  const games = states.map((state, i) => ({ id: `g${i}`, game_no: i + 1, season_id: 'season', map_index: 0, void: state === 'void',
    game_seats: codes.map((faction, j) => ({ faction, game_id: `g${i}`, seat: j + 1, person_id: i === 0 && j === 0 ? 'p-alex' : `p${j}`, people: { display_name: names[j] } })) }))
  const outcomes = states.map((state, i) => ({ game_id: `g${i}`, state, winners: ['p0'] })) // disputed/void must discard even a bad payload
  const rows: Record<string, unknown> = { seasons: season, season_stage: { stage }, games, game_outcome: outcomes, edit_log: [], people: [] }
  const from = vi.fn((table: string) => {
    const result = { data: rows[table], error: null }
    const chain: Record<string, unknown> = { then: (resolve: (r: unknown) => void) => Promise.resolve(result).then(resolve) }
    for (const method of ['select', 'eq', 'order', 'maybeSingle', 'single', 'or', 'in']) chain[method] = vi.fn(() => chain)
    return chain
  })
  h.db = { ...auth.db, from }
  return { db: h.db as Db, from, rows }
}

it('queries no games or player identities before the season starts', async () => {
  const f = fixture('open')
  const data = await fetchPairings(f.db)
  expect(data.games).toEqual([])
  expect(f.from.mock.calls.map(([table]) => table)).toEqual(['seasons', 'season_stage'])
})

it.each(['/pairings', '/pairings/game/3', '/game/2'])('redirects %s to Home', async path => {
  fixture('open')
  const { router } = renderApp(path)
  await screen.findByRole('heading', { name: 'Home' })
  expect(router.state.location.pathname).toBe('/')
  expect(screen.queryByRole('link', { name: 'Pairings' })).not.toBeInTheDocument()
})

it('never displays disputed or void winners', async () => {
  const f = fixture()
  const data = await fetchPairings(f.db)
  expect(data.games[3]?.winners).toEqual([])
  expect(data.games[4]?.winners).toEqual([])
  expect(filterGames(data.games, 'All', null)).toHaveLength(5)
})
it('shows a missing-game message for unpublished or unknown games', async () => {
  fixture('locked')
  renderApp('/game/999/result')
  expect(await screen.findByRole('heading', { name: 'No such game' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/')
})
it('formats history with actors and event text, never raw answers', async () => {
  const f = fixture()
  f.rows.edit_log = [{ id: 1, at: '2026-11-26T00:00:00Z', actor_person_id: 'p1', action: 'UPDATE', table_name: 'submissions', new: { winners: ['SECRET'] } }]
  f.rows.people = [{ id: 'p1', display_name: 'Blair' }]
  const history = await fetchGameHistory(f.db, 'g1')
  expect(history[0]).toMatchObject({ actor: 'Blair', text: 'Result submission updated.' })
  expect(JSON.stringify(history)).not.toContain('SECRET')
})

import '@testing-library/jest-dom/vitest'
import { configure, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { makeFakeDb, adminJson, readAdminJson, viewerJson } from '../../test-support/fakeDb'
import { renderApp } from '../../test-support/renderApp'
import { talliesFrom } from '../../test-support/pickTallies'

configure({ asyncUtilTimeout: 10_000 })
vi.setConfig({ testTimeout: 30_000 })

const h = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('../../db/client', () => ({ getSupabase: () => h.db, isConfigured: () => true }))

const names = ['Alex', 'Blair', 'Casey', 'Devon']
const seats = (prefix: string) => ['cats', 'birds', 'otters', 'WA'].map((faction, i) => ({ seat: i + 1, faction, person_id: `${prefix}${i}`, people: { display_name: names[i] } }))
function setup(persona = adminJson(), stage = 'live') {
  const auth = makeFakeDb({ whoami: persona })
  const games = [
    { id: 'g1', game_no: 1, season_id: 's', map_index: 0, void: false, game_seats: seats('a') },
    { id: 'g2', game_no: 2, season_id: 's', map_index: 1, void: false, game_seats: seats('b') },
  ]
  const picks = [
    { game_id: 'g1', first_pick: 'a0', second_pick: 'a1' },
    { game_id: 'g1', first_pick: 'a0', second_pick: null },
    { game_id: 'g1', first_pick: 'a2', second_pick: 'a0' },
    { game_id: 'g1', first_pick: 'a1', second_pick: null },
    { game_id: 'g1', first_pick: 'a0', second_pick: null },
    { game_id: 'g1', first_pick: 'a1', second_pick: null },
    { game_id: 'g1', first_pick: 'a0', second_pick: null },
  ]
  const rows: Record<string, unknown> = {
    seasons: { id: 's', maps: ['Autumn', 'Winter'], name: 'Season 1' }, season_stage: { stage },
    games,
    game_outcome: [{ game_id: 'g1', season_id: 's', state: 'recorded', winners: ['a0'] }],
  }
  const tallies = talliesFrom(games.map(g => ({ id: g.id, seats: g.game_seats })), picks)
  const selects: Record<string, unknown[]> = {}
  const from = vi.fn((table: string) => {
    const chain: Record<string, unknown> = { then: (resolve: (r: unknown) => void) => Promise.resolve({ data: rows[table], error: null }).then(resolve) }
    for (const method of ['select', 'eq', 'order', 'maybeSingle', 'single', 'in']) chain[method] = vi.fn((...args: unknown[]) => { if (method === 'select') (selects[table] ??= []).push(args[0]); return chain })
    return chain
  })
  const rpc = vi.fn(async (name: string, args?: { p_game_ids: string[] }) =>
    name === 'pick_tallies' ? { data: tallies.filter(t => args!.p_game_ids.includes(t.game_id)), error: null } : auth.db.rpc(name as 'whoami'))
  h.db = { ...auth.db, from, rpc }
  return { from, selects, rpc }
}
const cell = (name: string, table: number) => within(screen.getByRole('article', { name: `Table ${table}` })).getByText(name).closest('.pc') as HTMLElement

it('shows each seat share and a winner crown from the tallies, never reading pick rows', async () => {
  const f = setup()
  renderApp('/admin/pickems')
  await screen.findByText('Table 1')
  expect(screen.getByRole('heading', { name: "Pick'em report" })).toBeInTheDocument()
  expect(screen.getAllByText('Admin only').length).toBeGreaterThan(0)
  expect(cell('Alex', 1)).toHaveTextContent('71%')
  expect(cell('Alex', 1)).toHaveTextContent('Winner')
  expect(cell('Blair', 1)).toHaveTextContent('43%')
  expect(cell('Casey', 1)).toHaveTextContent('14%')
  expect(cell('Devon', 1)).toHaveTextContent('0%')
  expect(cell('Alex', 2)).toHaveTextContent('No picks')
  expect(within(screen.getByRole('article', { name: 'Table 2' })).getByText('No picks yet')).toBeInTheDocument()
  expect(screen.queryByText(/ of /)).toBeNull()
  expect(f.rpc).toHaveBeenCalledWith('pick_tallies', { p_game_ids: ['g1', 'g2'] })
  expect(f.selects.picks).toBeUndefined()
})
const picked = () => within(screen.getByRole('table', { name: 'Players by how often they are picked' })).getAllByRole('row').slice(1).map(r => r.textContent)
it('ranks the most picked players across the tables in view', async () => {
  setup()
  renderApp('/admin/pickems')
  await screen.findByText('Table 1')
  expect(picked()).toEqual(['1Alex415', '2Blair213', '3Casey101'])
  await userEvent.click(screen.getByRole('button', { name: /^Open/ }))
  expect(screen.getByText('No picks on these tables yet.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /^Done/ }))
  expect(picked()).toEqual(['1Alex415', '2Blair213', '3Casey101'])
})
it('filters tables into open and done', async () => {
  setup()
  renderApp('/admin/pickems')
  await screen.findByText('Table 1')
  await userEvent.click(screen.getByRole('button', { name: /^Open/ }))
  expect(screen.queryByText('Table 1')).toBeNull()
  expect(screen.getByText('Table 2')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /^Done/ }))
  expect(screen.getByText('Table 1')).toBeInTheDocument()
  expect(screen.queryByText('Table 2')).toBeNull()
})
it('waits for the season to start', async () => {
  const f = setup(adminJson(), 'open')
  renderApp('/admin/pickems')
  await screen.findByText('The report fills in once the season starts.')
  expect(f.rpc).not.toHaveBeenCalledWith('pick_tallies', expect.anything())
})
it('keeps a non-admin out', async () => {
  const f = setup(viewerJson())
  renderApp('/admin/pickems')
  await screen.findByRole('link', { name: 'Pairings' })
  expect(screen.queryByRole('heading', { name: "Pick'em report" })).toBeNull()
  expect(f.rpc).not.toHaveBeenCalledWith('pick_tallies', expect.anything())
})

it('shows a read-only admin the seat shares with the notice, but not the most picked table', async () => {
  setup(readAdminJson())
  renderApp('/admin/pickems')
  await screen.findByText('Table 1')
  expect(screen.getByText('Read-only admin. You can look but not change anything.')).toBeInTheDocument()
  expect(cell('Alex', 1)).toHaveTextContent('71%')
  expect(screen.queryByRole('heading', { name: 'Most picked' })).toBeNull()
  expect(screen.queryByRole('table', { name: 'Players by how often they are picked' })).toBeNull()
})

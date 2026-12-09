import '@testing-library/jest-dom/vitest'
import { configure, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { makeFakeDb, adminJson, readAdminJson, viewerJson } from '../../test-support/fakeDb'
import { renderApp } from '../../test-support/renderApp'

configure({ asyncUtilTimeout: 10_000 })
vi.setConfig({ testTimeout: 30_000 })

const h = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('../../db/client', () => ({ getSupabase: () => h.db, isConfigured: () => true }))

const names = ['Alex', 'Blair', 'Casey', 'Devon']
const seats = (prefix: string) => ['cats', 'birds', 'otters', 'WA'].map((faction, i) => ({ seat: i + 1, faction, person_id: `${prefix}${i}`, people: { display_name: names[i] } }))
function setup(persona = adminJson(), stage = 'live') {
  const auth = makeFakeDb({ whoami: persona })
  const rows: Record<string, unknown> = {
    seasons: { id: 's', maps: ['Autumn', 'Winter'], name: 'Season 1' }, season_stage: { stage },
    games: [
      { id: 'g1', game_no: 1, season_id: 's', map_index: 0, void: false, game_seats: seats('a') },
      { id: 'g2', game_no: 2, season_id: 's', map_index: 1, void: false, game_seats: seats('b') },
    ],
    game_outcome: [{ game_id: 'g1', season_id: 's', state: 'recorded', winners: ['a0'] }],
    picks: [
      { game_id: 'g1', first_pick: 'a0', second_pick: 'a1' },
      { game_id: 'g1', first_pick: 'a0', second_pick: null },
      { game_id: 'g1', first_pick: 'a2', second_pick: 'a0' },
      { game_id: 'g1', first_pick: 'a1', second_pick: null },
      { game_id: 'g1', first_pick: 'a0', second_pick: null },
      { game_id: 'g1', first_pick: 'a1', second_pick: null },
      { game_id: 'g1', first_pick: 'a0', second_pick: null },
    ],
  }
  const selects: Record<string, unknown[]> = {}
  const from = vi.fn((table: string) => {
    const chain: Record<string, unknown> = { then: (resolve: (r: unknown) => void) => Promise.resolve({ data: rows[table], error: null }).then(resolve) }
    for (const method of ['select', 'eq', 'order', 'maybeSingle', 'single', 'in']) chain[method] = vi.fn((...args: unknown[]) => { if (method === 'select') (selects[table] ??= []).push(args[0]); return chain })
    return chain
  })
  h.db = { ...auth.db, from }
  return { from, selects }
}
const cell = (name: string, table: number) => within(screen.getByRole('article', { name: `Table ${table}` })).getByText(name).closest('.pc') as HTMLElement

it('shows each seat share, a winner crown, no counts, and never selects person_id', async () => {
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
  expect(f.selects.picks).toEqual(['game_id, first_pick, second_pick'])
  expect(String(f.selects.picks![0])).not.toContain('person_id')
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
  expect(f.selects.picks).toBeUndefined()
})
it('keeps a non-admin out', async () => {
  const f = setup(viewerJson())
  renderApp('/admin/pickems')
  await screen.findByRole('link', { name: 'Pairings' })
  expect(screen.queryByRole('heading', { name: "Pick'em report" })).toBeNull()
  expect(f.selects.picks).toBeUndefined()
})

it('shows a read-only admin the report with the notice', async () => {
  setup(readAdminJson())
  renderApp('/admin/pickems')
  await screen.findByText('Table 1')
  expect(screen.getByText('Read-only admin. You can look but not change anything.')).toBeInTheDocument()
  expect(cell('Alex', 1)).toHaveTextContent('71%')
})

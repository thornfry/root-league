import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import { adminJson, makeFakeDb } from '../test-support/fakeDb'
import { useEffect } from 'react'
import { SessionProvider, useSession, type SessionValue } from './session'
import { getViewAs, setViewAsStore } from './viewAs'

const h = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('../db/client', () => ({ getSupabase: () => h.db, isConfigured: () => true }))

const box: { latest: SessionValue | null } = { latest: null }
function Probe() {
  const session = useSession()
  useEffect(() => {
    box.latest = session
  })
  return <p>{session.status === 'in' ? `in ${session.whoami.viewingAs ?? 'admin'}` : session.status}</p>
}

function setup(whoami = adminJson()) {
  const fake = makeFakeDb({ whoami })
  h.db = fake.db
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <SessionProvider>
        <Probe />
      </SessionProvider>
    </QueryClientProvider>,
  )
  return { fake, client }
}

const whoamiCalls = (rpc: { mock: { calls: unknown[][] } }) => rpc.mock.calls.filter(([name]) => name === 'whoami').length

afterEach(() => {
  setViewAsStore(null)
  box.latest = null
})

describe('setViewAs', () => {
  it('stores the role, clears the whole cache and asks whoami again', async () => {
    const { fake, client } = setup()
    await screen.findByText('in admin')
    client.setQueryData(['standings'], { secret: 'admin data' })
    const before = whoamiCalls(fake.rpc)
    fake.state.whoami = adminJson({ is_admin: false, is_read_admin: true, viewing_as: 'read_admin' })

    await act(() => box.latest!.setViewAs('read_admin'))

    expect(getViewAs()).toBe('read_admin')
    expect(client.getQueryData(['standings'])).toBeUndefined()
    expect(whoamiCalls(fake.rpc)).toBeGreaterThan(before)
    expect(await screen.findByText('in read_admin')).toBeInTheDocument()
  })

  it('stops previewing with null', async () => {
    setViewAsStore('player')
    const { fake } = setup(adminJson({ is_admin: false, viewing_as: 'player' }))
    await screen.findByText('in player')
    fake.state.whoami = adminJson()
    await act(() => box.latest!.setViewAs(null))
    expect(getViewAs()).toBeNull()
    expect(await screen.findByText('in admin')).toBeInTheDocument()
  })

  it('drops a stale preview once whoami says the person is not previewing', async () => {
    setViewAsStore('read_admin')
    const { client } = setup(adminJson({ is_admin: false, roles: ['viewer'] }))
    client.setQueryData(['standings'], { secret: 'old' })
    await waitFor(() => expect(getViewAs()).toBeNull())
    expect(client.getQueryData(['standings'])).toBeUndefined()
  })
})

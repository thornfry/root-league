import { setViewAsStore } from '../auth/viewAs'
import { viewAsFetch } from './client'

const seen = () => (fetchMock.mock.calls.at(-1)![1] as RequestInit).headers as Headers
const fetchMock = vi.fn<typeof fetch>(async () => new Response('{}'))

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockClear()
})
afterEach(() => {
  setViewAsStore(null)
  vi.unstubAllGlobals()
})

describe('viewAsFetch', () => {
  it('sends x-view-as while previewing and keeps the other headers', async () => {
    setViewAsStore('read_admin')
    await viewAsFetch('http://x/rest/v1/rpc/whoami', { headers: { apikey: 'k', 'Content-Type': 'application/json' } })
    expect(seen().get('x-view-as')).toBe('read_admin')
    expect(seen().get('apikey')).toBe('k')
    expect(seen().get('content-type')).toBe('application/json')
  })

  it('keeps the headers of a Headers object and of a Request', async () => {
    setViewAsStore('player')
    await viewAsFetch('http://x/rest/v1/rpc/whoami', { headers: new Headers({ apikey: 'k' }) })
    expect(seen().get('apikey')).toBe('k')
    expect(seen().get('x-view-as')).toBe('player')
    await viewAsFetch(new Request('http://x/rest/v1/rpc/whoami', { headers: { authorization: 'Bearer t' } }))
    expect(seen().get('authorization')).toBe('Bearer t')
    expect(seen().get('x-view-as')).toBe('player')
  })

  it('drops the header after stopping', async () => {
    setViewAsStore('player')
    await viewAsFetch('http://x/rest/v1/rpc/whoami', { headers: { apikey: 'k' } })
    setViewAsStore(null)
    await viewAsFetch('http://x/rest/v1/rpc/whoami', { headers: { apikey: 'k' } })
    expect(new Headers(fetchMock.mock.calls.at(-1)![1]?.headers).has('x-view-as')).toBe(false)
    expect(new Headers(fetchMock.mock.calls.at(-1)![1]?.headers).get('apikey')).toBe('k')
  })

  it('leaves auth calls alone', async () => {
    setViewAsStore('read_admin')
    await viewAsFetch('http://x/auth/v1/token', { headers: { apikey: 'k' } })
    expect(new Headers(fetchMock.mock.calls.at(-1)![1]?.headers).has('x-view-as')).toBe(false)
  })
})

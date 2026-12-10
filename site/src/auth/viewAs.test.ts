import { getViewAs, setViewAsStore } from './viewAs'

afterEach(() => {
  vi.restoreAllMocks()
  setViewAsStore(null)
  sessionStorage.clear()
})

describe('view as store', () => {
  it('reads nothing until set, then round-trips and clears', () => {
    expect(getViewAs()).toBeNull()
    setViewAsStore('read_admin')
    expect(getViewAs()).toBe('read_admin')
    setViewAsStore('player')
    expect(getViewAs()).toBe('player')
    setViewAsStore(null)
    expect(getViewAs()).toBeNull()
    expect(sessionStorage.getItem('rl.viewAs')).toBeNull()
  })

  it('reads an invalid stored value as null', () => {
    for (const bad of ['admin', '', 'PLAYER', '{}']) {
      sessionStorage.setItem('rl.viewAs', bad)
      expect(getViewAs()).toBeNull()
    }
  })

  it('still works when sessionStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(getViewAs()).toBeNull()
    expect(() => setViewAsStore('player')).not.toThrow()
    expect(getViewAs()).toBe('player')
    setViewAsStore(null)
    expect(getViewAs()).toBeNull()
  })
})

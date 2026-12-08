import { pickShares } from './pickReport'

const game = (id: string) => ({ id, seats: ['a', 'b', 'c', 'd'].map(person_id => ({ person_id })) })

describe('pickShares', () => {
  it('counts first and second picks equally, relative to the pick rows of that game', () => {
    const [r] = pickShares([game('g1')], [
      { game_id: 'g1', first_pick: 'a', second_pick: 'b' },
      { game_id: 'g1', first_pick: 'b', second_pick: 'a' },
      { game_id: 'g1', first_pick: 'a', second_pick: null },
      { game_id: 'g1', first_pick: 'c', second_pick: null },
      { game_id: 'g2', first_pick: 'd', second_pick: null },
    ])
    expect(r).toEqual({ gameId: 'g1', hasPicks: true, shares: { a: 0.75, b: 0.5, c: 0.25, d: 0 } })
  })
  it('can sum past 1 across a table', () => {
    const [r] = pickShares([game('g1')], [{ game_id: 'g1', first_pick: 'a', second_pick: 'b' }])
    expect(Object.values(r!.shares).reduce((x, y) => x + y, 0)).toBe(2)
  })
  it('flags a game with no picks and gives every seat zero', () => {
    const [r] = pickShares([game('g1')], [])
    expect(r).toEqual({ gameId: 'g1', hasPicks: false, shares: { a: 0, b: 0, c: 0, d: 0 } })
  })
  it('leaves rounding to the caller', () => {
    const [r] = pickShares([game('g1')], [0, 1, 2].map(i => ({ game_id: 'g1', first_pick: i === 0 ? 'a' : 'b', second_pick: null })))
    expect(r!.shares.a).toBeCloseTo(1 / 3)
    expect(Math.round(r!.shares.b! * 100)).toBe(67)
  })
})

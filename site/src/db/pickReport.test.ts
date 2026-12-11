import { talliesFrom } from '../test-support/pickTallies'
import { mostBacked, pickShares } from './pickReport'

const game = (id: string) => ({ id, seats: ['a', 'b', 'c', 'd'].map(person_id => ({ person_id, name: person_id.toUpperCase() })) })
const pick = (game_id: string, first_pick: string, second_pick: string | null = null) => ({ game_id, first_pick, second_pick })

describe('pickShares', () => {
  it('counts first and second picks equally, relative to the pick rows of that game', () => {
    const games = [game('g1'), game('g2')]
    const [r] = pickShares([game('g1')], talliesFrom(games, [pick('g1', 'a', 'b'), pick('g1', 'b', 'a'), pick('g1', 'a'), pick('g1', 'c'), pick('g2', 'd')]))
    expect(r).toEqual({ gameId: 'g1', hasPicks: true, shares: { a: 0.75, b: 0.5, c: 0.25, d: 0 } })
  })
  it('can sum past 1 across a table', () => {
    const [r] = pickShares([game('g1')], talliesFrom([game('g1')], [pick('g1', 'a', 'b')]))
    expect(Object.values(r!.shares).reduce((x, y) => x + y, 0)).toBe(2)
  })
  it('flags a game with no picks and gives every seat zero', () => {
    const [r] = pickShares([game('g1')], talliesFrom([game('g1')], []))
    expect(r).toEqual({ gameId: 'g1', hasPicks: false, shares: { a: 0, b: 0, c: 0, d: 0 } })
  })
  it('treats a game with no tallies at all as having no picks', () => {
    const [r] = pickShares([game('g1')], [])
    expect(r).toEqual({ gameId: 'g1', hasPicks: false, shares: { a: 0, b: 0, c: 0, d: 0 } })
  })
  it('leaves rounding to the caller', () => {
    const [r] = pickShares([game('g1')], talliesFrom([game('g1')], [pick('g1', 'a'), pick('g1', 'b'), pick('g1', 'b')]))
    expect(r!.shares.a).toBeCloseTo(1 / 3)
    expect(Math.round(r!.shares.b! * 100)).toBe(67)
  })
})

describe('mostBacked', () => {
  // Players a and b sit at both games, so their counts add up across games.
  const games = [game('g1'), { id: 'g2', seats: ['a', 'b', 'e', 'f'].map(person_id => ({ person_id, name: person_id.toUpperCase() })) }]
  it('adds first and second picks across games and ranks by total', () => {
    const rows = mostBacked(games, talliesFrom(games, [pick('g1', 'a', 'b'), pick('g1', 'c', 'a'), pick('g2', 'a'), pick('g2', 'e', 'b')]))
    expect(rows).toEqual([
      { personId: 'a', name: 'A', rank: 1, first: 2, second: 1, total: 3 },
      { personId: 'b', name: 'B', rank: 2, first: 0, second: 2, total: 2 },
      { personId: 'c', name: 'C', rank: 3, first: 1, second: 0, total: 1 },
      { personId: 'e', name: 'E', rank: 3, first: 1, second: 0, total: 1 },
    ])
  })
  it('breaks a tied total on first picks', () => {
    const rows = mostBacked(games, talliesFrom(games, [pick('g1', 'c', 'b')]))
    expect(rows.map(r => [r.personId, r.rank])).toEqual([['c', 1], ['b', 2]])
  })
  it('counts only the games given and leaves out players never picked', () => {
    const all = talliesFrom(games, [pick('g1', 'a'), pick('g2', 'b')])
    expect(mostBacked([games[1]!], all).map(r => r.personId)).toEqual(['b'])
    expect(mostBacked(games, talliesFrom(games, []))).toEqual([])
  })
})

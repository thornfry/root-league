import type { GameSeat, LeagueGame } from '../../db/games'
import { findFaction } from '../../data/factions'
import { FactionSeal, Tag, type FactionCode } from '../../ui'
import './pairings.css'

export function GameStatus({ game }: { game: LeagueGame }) {
  const labels = { upcoming: 'Upcoming', recorded: 'Recorded', disputed: 'Disputed', settled: 'Settled by admin', void: 'Void' }
  return <Tag tone={game.state === 'disputed' ? 'warn' : game.state === 'void' ? 'bad' : ['recorded', 'settled'].includes(game.state) ? 'ok' : 'neutral'}>{labels[game.state]}</Tag>
}
export function SeatFaction({ seat }: { seat: GameSeat }) {
  const faction = findFaction(seat.faction)
  return <span className="fchip"><FactionSeal code={seat.faction as FactionCode} /><span className="fn">{faction?.name ?? seat.faction}</span></span>
}
export function GameWinners({ game }: { game: LeagueGame }) {
  return game.winners.length ? <>Won by {game.seats.filter(s => game.winners.includes(s.person_id)).map(s => s.name).join(', ')}</> : null
}
export function localDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) + ' (' + Intl.DateTimeFormat().resolvedOptions().timeZone + ')'
}

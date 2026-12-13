import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getSupabase } from '../../db/client'
import { pairingsQuery, type LeagueGame } from '../../db/games'
import { fetchPickTallies, mostBacked, pickShares, type BackedRow } from '../../db/pickReport'
import { findFaction } from '../../data/factions'
import { Alert, Card, FactionSeal, Icon, Segmented, Tag, type FactionCode } from '../../ui'
import { ReadOnlyNotice } from './ReadOnlyNotice'
import { useCanEdit } from '../../auth/session'
import { GameStatus } from '../player/Pairings'
import '../player/pairings.css'
import '../player/pickems.css'
import './PickemReport.css'

type ReportFilter = 'All' | 'Open' | 'Done'
const isOpen = (g: LeagueGame) => g.state === 'upcoming'

export function PickemReport() {
  const db = getSupabase()
  const canEdit = useCanEdit()
  const [filter, setFilter] = useState<ReportFilter>('All')
  const query = useQuery(pairingsQuery(db))
  const ids = query.data?.stage === 'live' ? query.data.games.map(g => g.id) : []
  const picks = useQuery({ queryKey: ['pick-tallies', ids], queryFn: () => fetchPickTallies(db, ids), enabled: query.isSuccess && ids.length > 0, staleTime: 0 })
  const heading = <h1 className="disp h1s">Pick'em report</h1>
  if (query.isPending) return <div className="stack">{heading}<p role="status">Loading report…</p></div>
  if (query.isError) return <div className="stack">{heading}<Alert tone="bad">Could not load the report: {query.error.message}</Alert></div>
  const { season, stage, games } = query.data
  const title = <div className="pairings-title"><div className="stack8"><div className="kicker">{season?.name ?? 'Season'}</div>{heading}</div><Tag icon="lock">Admin only</Tag></div>
  if (!season || stage !== 'live') return <div className="stack18">{title}<p>The report fills in once the season starts.</p></div>
  if (picks.isError) return <div className="stack18">{title}<Alert tone="bad">Could not load the report: {picks.error.message}</Alert></div>
  if (picks.isPending && ids.length > 0) return <div className="stack18">{title}<p role="status">Loading report…</p></div>
  const shares = pickShares(games, picks.data ?? [])
  const visible = games.filter(g => filter === 'All' || (filter === 'Open') === isOpen(g))
  const count = (f: ReportFilter) => games.filter(g => f === 'All' || (f === 'Open') === isOpen(g)).length
  return <div className="stack18 pairings-view pickem-report">
    {title}
    <ReadOnlyNotice />
    <div className="report-controls">
      <Segmented label="Filter tables" fit options={(['All', 'Open', 'Done'] as const).map(f => ({ value: f, label: f, count: count(f) }))} value={filter} onChange={setFilter} />
      <p className="report-legend"><span className="swatch" aria-hidden="true" /> Backed to win <span className="legend-win"><Icon name="crown" size={16} /> Winner</span></p>
    </div>
    {canEdit ? <MostPicked rows={mostBacked(visible, picks.data ?? [])} /> : null}
    {!visible.length ? <Card pad={16}>No tables here.</Card> : <div>
      <div className="game-list-head" aria-hidden="true"><span>Table</span>{[1, 2, 3, 4].map(n => <span key={n}>Seat {n}</span>)}</div>
      <ul className="game-rows">{visible.map(g => {
        const row = shares.find(s => s.gameId === g.id)!
        return <li key={g.id}><article className="card game-row" aria-label={`Table ${g.game_no}`}>
          <div className="tcol">
            <h2 className="tno disp">Table {g.game_no}</h2>
            <span className="tmap">{g.mapName}</span>
            <span className="tact"><GameStatus game={g} /></span>
            {row.hasPicks ? null : <span className="tmap">No picks yet</span>}
          </div>
          <div className="seat-cells">{g.seats.map(s => {
            const pct = Math.round((row.shares[s.person_id] ?? 0) * 100)
            const winner = g.winners.includes(s.person_id)
            return <div key={s.seat} className="pc report-cell">
              {row.hasPicks ? <span className="pick-fill" aria-hidden="true" style={{ width: `${pct}%` }} /> : null}
              <span className="pn">
                <span className="seal-wrap" title={findFaction(s.faction)?.name ?? s.faction}><FactionSeal code={s.faction as FactionCode} name={findFaction(s.faction)?.name ?? s.faction} /></span>
                <span className="nm">{s.name}</span>
                {winner ? <span className="wn"><Icon name="crown" size={18} /><span className="sr-only">Winner</span></span> : null}
              </span>
              <span className="pct">{row.hasPicks ? `${pct}%` : 'No picks'}</span>
            </div>
          })}</div>
        </article></li>
      })}</ul>
    </div>}
  </div>
}

/** Players ranked by how often they are picked on the tables in view. Counts only, never who picked. */
function MostPicked({ rows }: { rows: BackedRow[] }) {
  return <section className="stack8" aria-labelledby="most-picked">
    <h2 id="most-picked" className="disp h2">Most picked</h2>
    {!rows.length ? <Card pad={16}>No picks on these tables yet.</Card> : <Card className="board">
      <table>
        <caption className="sr-only">Players by how often they are picked</caption>
        <thead><tr><th scope="col">#</th><th scope="col">Player</th><th scope="col" className="r">First</th><th scope="col" className="r">Second</th><th scope="col" className="r">Total</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.personId}>
          <td className="num">{r.rank}</td>
          <th scope="row">{r.name}</th>
          <td className="num r">{r.first}</td>
          <td className="num r">{r.second}</td>
          <td className="num r">{r.total}</td>
        </tr>)}</tbody>
      </table>
    </Card>}
  </section>
}

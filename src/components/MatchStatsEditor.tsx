import { useEffect, useRef, useState } from 'react'
import { reasonText, rpc } from '../lib/supabase'
import type { MatchStat, Player } from '../lib/types'
import PlayerName from './PlayerName'

type Row = { goals: number; assists: number; yellow_cards: number; red_card: boolean }
const EMPTY: Row = { goals: 0, assists: 0, yellow_cards: 0, red_card: false }

type Props = {
  eventId: string
  players: Player[] // actieve spelers + wie al statistieken heeft
  presentIds: Set<string> // spelers met ✓ (aanwezig) bij deze wedstrijd
  waitlistIds: Set<string> // spelers op de wachtlijst (speelden soms toch mee)
  onAttendanceChanged?: () => void // na "speler toevoegen" de aanwezigheid opnieuw laden
  stats: MatchStat[]
  scoreUs: number | null
  onSaved: (stats: MatchStat[]) => void
}

// Invoerscherm voor aanvoerders: doelpunten, assists en kaarten per speler.
// Slaat AUTOMATISCH op (kort na de laatste wijziging, en bij weggaan van de pagina)
// via de save_match_stats RPC. Eerder moest je op een knop drukken; dat werd vergeten.
export default function MatchStatsEditor({ eventId, players, presentIds, waitlistIds, stats, scoreUs, onSaved, onAttendanceChanged }: Props) {
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(stats.map((s) => [s.player_id, { ...s }])),
  )
  // idle = niets veranderd, pending = wacht even, saving = bezig, saved = gelukt
  const [status, setStatus] = useState<'idle' | 'pending' | 'saving' | 'saved'>('idle')
  const [error, setError] = useState<string | null>(null)
  const dirty = useRef(false) // nog niet opgeslagen wijzigingen?
  const rowsRef = useRef(rows) // laatste stand, voor opslaan bij weggaan
  // Spelers die de aanvoerder hier handmatig heeft toegevoegd (speelden mee zonder aanmelding)
  const [added, setAdded] = useState<Set<string>>(new Set())

  const get = (id: string) => rows[id] ?? EMPTY
  const update = (id: string, patch: Partial<Row>) => {
    dirty.current = true
    setStatus('pending')
    setRows((prev) => ({ ...prev, [id]: { ...get(id), ...patch } }))
  }
  rowsRef.current = rows

  // Automatisch opslaan, 0,8 s na de laatste wijziging
  useEffect(() => {
    if (!dirty.current) return
    const t = window.setTimeout(() => void save(rows), 800)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows])

  // Pagina verlaten met nog niet opgeslagen wijzigingen? Dan nu meteen opslaan
  useEffect(() => {
    return () => {
      if (dirty.current) {
        const payload = Object.entries(rowsRef.current).map(([player_id, r]) => ({ player_id, ...r }))
        void rpc('save_match_stats', { p_event_id: eventId, p_stats: payload })
      }
    }
  }, [eventId])

  // Zichtbaar: aanwezigen + wie al iets ingevuld heeft (zodat niets "verdwijnt")
  const hasData = (id: string) => {
    const r = rows[id]
    return !!r && (r.goals > 0 || r.assists > 0 || r.yellow_cards > 0 || r.red_card)
  }
  // Alleen wie er was: aanwezig, al iets ingevuld, of hier toegevoegd
  const visible = players.filter(
    (p) => presentIds.has(p.id) || waitlistIds.has(p.id) || hasData(p.id) || added.has(p.id),
  )
  const addable = players.filter((p) => !visible.includes(p))

  // Speler toevoegen = hij was er dus ook: meteen op aanwezig zetten
  async function addPlayer(id: string) {
    if (!id) return
    setAdded((prev) => new Set(prev).add(id))
    const res = await rpc('set_attendance', { p_event_id: eventId, p_status: 'aanwezig', p_player_id: id })
    if (!res.ok) setError(`Toegevoegd, maar aanwezigheid niet opgeslagen: ${reasonText(res.reason)}`)
    else onAttendanceChanged?.()
  }

  const totalGoals = Object.values(rows).reduce((sum, r) => sum + r.goals, 0)
  const totalAssists = Object.values(rows).reduce((sum, r) => sum + r.assists, 0)

  async function save(current: Record<string, Row>) {
    dirty.current = false
    setStatus('saving')
    setError(null)
    const payload = Object.entries(current).map(([player_id, r]) => ({ player_id, ...r }))
    const res = await rpc('save_match_stats', { p_event_id: eventId, p_stats: payload })
    if (!res.ok) {
      setStatus('idle')
      return setError(`Niet opgeslagen: ${reasonText(res.reason)}`)
    }
    // Wachtlijstspeler met statistieken heeft dus meegespeeld: op aanwezig zetten
    const played = payload.filter(
      (r) => waitlistIds.has(r.player_id) && (r.goals || r.assists || r.yellow_cards || r.red_card),
    )
    for (const r of played) {
      await rpc('set_attendance', { p_event_id: eventId, p_status: 'aanwezig', p_player_id: r.player_id })
    }
    if (played.length) onAttendanceChanged?.()
    // Tussendoor weer iets veranderd? Dan doet de volgende ronde dat
    setStatus(dirty.current ? 'pending' : 'saved')
    onSaved(
      payload
        .filter((r) => r.goals || r.assists || r.yellow_cards || r.red_card)
        .map((r) => ({ event_id: eventId, ...r })),
    )
  }

  const num = (id: string, field: 'goals' | 'assists', value: number) => (
    <input
      type="number"
      min={0}
      max={20}
      inputMode="numeric"
      className="input-num"
      value={value || ''}
      placeholder="0"
      onChange={(e) => update(id, { [field]: Math.max(0, Math.min(20, Number(e.target.value) || 0)) })}
      aria-label={field === 'goals' ? 'Doelpunten' : 'Assists'}
    />
  )

  return (
    <div className="card">
      <h2>Statistieken invullen</h2>
      <p className="muted small">
        Doelpunten {totalGoals}
        {scoreUs !== null && <> van {scoreUs}</>} · assists {totalAssists}
        {scoreUs !== null && totalGoals < scoreUs && <> · rest = eigen doelpunten tegenstander of onbekend</>}
      </p>
      <p className="muted small">
        Spelers die er waren of op de wachtlijst stonden ({visible.length}). Speelde iemand mee zonder aanmelding? Voeg
        hem hieronder toe, dan staat hij meteen ook als aanwezig. Een wachtlijstspeler met statistieken wordt bij
        opslaan ook op aanwezig gezet.
      </p>
      <div className="table-wrap">
        <table className="table stats-input">
          <thead>
            <tr>
              <th>Speler</th>
              <th title="Doelpunten">⚽</th>
              <th title="Assists">🅰️</th>
              <th title="Gele kaarten">🟨</th>
              <th title="Rode kaart">🟥</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((p) => {
              const r = get(p.id)
              return (
                <tr key={p.id}>
                  <td>
                    <PlayerName player={p} />
                    {waitlistIds.has(p.id) && <span className="badge badge-guest">wachtlijst</span>}
                  </td>
                  <td>{num(p.id, 'goals', r.goals)}</td>
                  <td>{num(p.id, 'assists', r.assists)}</td>
                  <td>
                    <select
                      value={r.yellow_cards}
                      onChange={(e) => update(p.id, { yellow_cards: Number(e.target.value) })}
                      aria-label="Gele kaarten"
                    >
                      <option value={0}>0</option>
                      <option value={1}>1</option>
                      <option value={2}>2</option>
                    </select>
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      checked={r.red_card}
                      onChange={(e) => update(p.id, { red_card: e.target.checked })}
                      aria-label="Rode kaart"
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {visible.length === 0 && <p className="muted small">Nog niemand toegevoegd.</p>}
      {addable.length > 0 && (
        <select
          className="add-player"
          value=""
          onChange={(e) => void addPlayer(e.target.value)}
          aria-label="Speler toevoegen"
        >
          <option value="">+ Speler toevoegen…</option>
          {addable.map((p) => (
            <option key={p.id} value={p.id}>
              {p.shirt_number ? `${p.shirt_number}. ` : ''}{p.name}{p.is_guest ? ' (leen)' : ''}
            </option>
          ))}
        </select>
      )}
      {error && (
        <p className="error">
          {error}{' '}
          <button type="button" className="btn-link-inline" onClick={() => void save(rowsRef.current)}>
            Opnieuw proberen
          </button>
        </p>
      )}
      <p className={`save-status ${status === 'saved' ? 'success' : 'muted'}`} aria-live="polite">
        {status === 'pending' && 'Wijzigingen worden zo opgeslagen…'}
        {status === 'saving' && 'Opslaan…'}
        {status === 'saved' && '✓ Opgeslagen'}
        {status === 'idle' && !error && 'Wordt automatisch opgeslagen.'}
      </p>
    </div>
  )
}

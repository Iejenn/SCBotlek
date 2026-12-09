import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { reasonText, rpc, supabase } from '../lib/supabase'
import { formatLongDay, formatTime } from '../lib/format'
import {
  isStaff, isTeam,
  type Attendance, type AttendanceStatus, type MatchStat, type Player, type TeamEvent,
} from '../lib/types'
import AttendanceButtons from '../components/AttendanceButtons'
import { EventTitle, Score } from '../components/EventBits'
import MatchStatsEditor from '../components/MatchStatsEditor'
import { signupOpensAt, useTeamSettings } from '../lib/teamSettings'
import PlayerName from '../components/PlayerName'
import { useResumeKey } from '../lib/useResume'

const COMPETITION_LABEL = { competitie: 'Competitie', beker: 'Beker', oefen: 'Oefenwedstrijd' } as const

export default function EventPage() {
  // Terug in de app na even weg? Dan opnieuw ophalen (verse uitslagen, aanmeldingen)
  const resumeKey = useResumeKey()
  const { id } = useParams()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [ev, setEv] = useState<TeamEvent | null>(null)
  // Alle spelers (ook inactieve), nodig om namen bij statistieken te tonen
  const [allPlayers, setAllPlayers] = useState<Player[]>([])
  const [stats, setStats] = useState<MatchStat[]>([])
  const [attendance, setAttendance] = useState<Attendance[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const team = isTeam(profile?.role)
  const staff = isStaff(profile?.role)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const [er, pr, sr] = await Promise.all([
        supabase.from('events').select('*').eq('id', id!).maybeSingle(),
        supabase.from('players').select('*').order('name'),
        supabase.from('match_stats').select('*').eq('event_id', id!),
      ])
      let a: Attendance[] = []
      // Aanwezigheid alleen voor het team (RLS laat supporters toch niets zien)
      if (team) {
        const { data } = await supabase.from('attendance').select('event_id, player_id, status, note, updated_at').eq('event_id', id!)
        a = (data as Attendance[] | null) ?? []
      }
      if (!cancelled) {
        setEv(er.data as TeamEvent | null)
        setAllPlayers((pr.data as Player[] | null) ?? [])
        setStats((sr.data as MatchStat[] | null) ?? [])
        setAttendance(a)
        setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [id, team, resumeKey])

  const { maxMatchPlayers: maxPlayers, signupOpenDays } = useTeamSettings()

  // Na een wijziging alles opnieuw ophalen: door de wachtlijst kunnen ook anderen verschoven zijn
  async function reloadAttendance() {
    const { data } = await supabase
      .from('attendance')
      .select('event_id, player_id, status, note, updated_at')
      .eq('event_id', id!)
    setAttendance((data as Attendance[] | null) ?? [])
  }

  async function handleDelete() {
    if (!ev || !confirm('Weet je zeker dat je deze activiteit wilt verwijderen?')) return
    const res = await rpc('delete_event', { p_id: ev.id })
    if (res.ok) navigate('/')
    else setError(reasonText(res.reason))
  }

  if (loading) return <p className="muted">Laden…</p>
  if (!ev) return <p>Activiteit niet gevonden. <Link to="/agenda">Terug naar agenda</Link></p>

  const upcoming = new Date(ev.starts_at) > new Date() && ev.status !== 'afgelast'
  const started = new Date(ev.starts_at) <= new Date()
  const players = allPlayers.filter((p) => p.active)
  const nameOf = (pid: string) => allPlayers.find((p) => p.id === pid)?.name ?? 'Onbekend'
  // In de editor: actieve spelers + oud-spelers die al statistieken in deze wedstrijd hebben
  const editorPlayers = allPlayers.filter((p) => p.active || stats.some((s) => s.player_id === p.id))
  const scorers = stats.filter((s) => s.goals > 0).sort((a, b) => b.goals - a.goals)
  const assisters = stats.filter((s) => s.assists > 0).sort((a, b) => b.assists - a.assists)
  const carded = stats.filter((s) => s.yellow_cards > 0 || s.red_card)
  const statusOf = (pid: string) => attendance.find((a) => a.player_id === pid)?.status
  const cap = ev.kind === 'wedstrijd' ? maxPlayers : null
  const comingCount = attendance.filter((a) => a.status === 'aanwezig').length
  // Wachtlijst op volgorde van aanmelden
  const waitOrder = attendance
    .filter((a) => a.status === 'wachtlijst')
    .sort((a, b) => (a.updated_at ?? '').localeCompare(b.updated_at ?? '') || a.player_id.localeCompare(b.player_id))
    .map((a) => a.player_id)
  const groups: { key: AttendanceStatus | 'onbekend' | 'leen'; title: string; list: Player[] }[] = [
    { key: 'aanwezig', title: cap !== null ? `Komt · ${comingCount}/${cap}${comingCount >= cap ? ' (vol)' : ''}` : 'Komt', list: players.filter((p) => statusOf(p.id) === 'aanwezig') },
    { key: 'wachtlijst', title: 'Wachtlijst', list: waitOrder.map((pid) => players.find((p) => p.id === pid)).filter((p): p is Player => Boolean(p)) },
    { key: 'misschien', title: 'Misschien', list: players.filter((p) => statusOf(p.id) === 'misschien') },
    { key: 'afwezig', title: 'Kan niet', list: players.filter((p) => statusOf(p.id) === 'afwezig') },
    // Leenspelers horen niet bij de vaste groep: alleen tonen als ze zelf gereageerd hebben
    { key: 'onbekend', title: 'Nog niet gereageerd', list: players.filter((p) => !statusOf(p.id) && !p.is_guest) },
    // Alleen voor staf: leenspelers die je kunt oproepen (nog geen reactie)
    ...(staff
      ? [{ key: 'leen' as const, title: 'Leenspelers (oproepen)', list: players.filter((p) => !statusOf(p.id) && p.is_guest) }]
      : []),
  ]

  return (
    <div>
      <Link to="/agenda" className="back">← Agenda</Link>

      <div className={`card event-hero kind-${ev.kind}`}>
        <div className="event-hero-top">
          <div>
            <h1><EventTitle ev={ev} /></h1>
            <p className="muted">
              {formatLongDay(ev.starts_at)} · {formatTime(ev.starts_at)}
              {ev.meet_at && <> · verzamelen {formatTime(ev.meet_at)}</>}
            </p>
          </div>
          {ev.score_us !== null && ev.score_them !== null && <Score ev={ev} />}
        </div>
        <div className="event-meta">
          {ev.status === 'afgelast' && <span className="badge badge-red">Afgelast</span>}
          {ev.kind === 'wedstrijd' && ev.is_home !== null && <span className="badge">{ev.is_home ? 'Thuis' : 'Uit'}</span>}
          {ev.competition && <span className="badge">{COMPETITION_LABEL[ev.competition]}</span>}
          {ev.location && <span>📍 {ev.location}</span>}
        </div>
        {ev.notes && <p className="notes">{ev.notes}</p>}

        {staff && (
          <div className="actions">
            <Link to={`/activiteit/${ev.id}/bewerken`} className="btn btn-small">Bewerken</Link>
            {/* Wedstrijden uit Sportlink komen bij de volgende sync terug, dus niet verwijderbaar */}
            {ev.source !== 'voetbalnl' && (
              <button className="btn btn-small btn-danger" onClick={handleDelete}>Verwijderen</button>
            )}
          </div>
        )}
        {error && <p className="error">{error}</p>}
      </div>

      {ev.kind === 'wedstrijd' && stats.length > 0 && (
        <div className="card">
          <h2>Wedstrijdverslag</h2>
          {scorers.length > 0 && (
            <p><span className="stat-label">⚽ Doelpunten</span> {scorers.map((s) => `${nameOf(s.player_id)}${s.goals > 1 ? ` (${s.goals})` : ''}`).join(', ')}</p>
          )}
          {assisters.length > 0 && (
            <p><span className="stat-label">🅰️ Assists</span> {assisters.map((s) => `${nameOf(s.player_id)}${s.assists > 1 ? ` (${s.assists})` : ''}`).join(', ')}</p>
          )}
          {carded.length > 0 && (
            <p>
              <span className="stat-label">Kaarten</span>{' '}
              {carded.map((s) => `${nameOf(s.player_id)} ${'🟨'.repeat(s.yellow_cards)}${s.red_card ? '🟥' : ''}`).join(', ')}
            </p>
          )}
        </div>
      )}

      {staff && ev.kind === 'wedstrijd' && started && ev.status !== 'afgelast' && (
        <MatchStatsEditor
          eventId={ev.id}
          players={editorPlayers}
          presentIds={new Set(attendance.filter((a) => a.status === 'aanwezig').map((a) => a.player_id))}
          waitlistIds={new Set(attendance.filter((a) => a.status === 'wachtlijst').map((a) => a.player_id))}
          onAttendanceChanged={() => void reloadAttendance()}
          stats={stats}
          scoreUs={ev.score_us}
          onSaved={setStats}
        />
      )}

      {team && profile?.player_id && upcoming && (
        <div className="card">
          <h2>Ben jij erbij?</h2>
          <AttendanceButtons
            opensAt={ev ? signupOpensAt(ev, signupOpenDays) : null}
            eventId={ev.id}
            current={statusOf(profile.player_id)}
            onChange={() => void reloadAttendance()}
          />
        </div>
      )}

      {team && (
        <div className="card">
          <h2>Aanwezigheid</h2>
          {players.length === 0 && <p className="muted">Nog geen spelers in de selectie.</p>}
          {groups.map((g) =>
            g.list.length === 0 ? null : (
              <div key={g.key} className="att-group">
                <h3>
                  {g.title}{' '}
                  {/* bij een limiet staat het aantal al in de titel (12/15) */}
                  {!(g.key === 'aanwezig' && cap !== null) && <span className="muted">({g.list.length})</span>}
                </h3>
                <ul className="att-list">
                  {g.list.map((p) => {
                    const note = attendance.find((a) => a.player_id === p.id)?.note
                    return (
                      <li key={p.id}>
                        <span>
                          {g.key === 'wachtlijst' && <span className="wait-pos">#{waitOrder.indexOf(p.id) + 1}</span>}
                          <PlayerName player={p} />
                          {note && <span className="muted small"> — {note}</span>}
                        </span>
                        {/* Staf kan voor iedereen invullen, ook achteraf */}
                        {staff && (
                          <AttendanceButtons
            opensAt={ev ? signupOpensAt(ev, signupOpenDays) : null}
                            eventId={ev.id}
                            playerId={p.id}
                            current={statusOf(p.id)}
                            compact
                            onChange={() => void reloadAttendance()}
                          />
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ),
          )}
        </div>
      )}
    </div>
  )
}

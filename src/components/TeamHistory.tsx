import { useEffect, useState } from 'react'
import { fetchPouleProgram, fetchPouleResults, prettyTeam, sportlinkDate, type PouleMatch } from '../lib/sportlink'
import { formatDay, formatTime } from '../lib/format'

type Props = {
  poulecode: number
  team: string // teamnaam zoals Sportlink hem schrijft, bijv. "SVV 6" of "Botlek, SC 7"
  logo?: string
  onClose: () => void
}

type Result = 'W' | 'G' | 'V'

// Uitslag "3 - 1" bekeken vanuit `team`: { voor, tegen, resultaat }
function fromPerspective(m: PouleMatch, team: string) {
  const sc = (m.uitslag ?? '').match(/(\d+)\s*-\s*(\d+)/)
  if (!sc) return null
  const home = Number(sc[1])
  const away = Number(sc[2])
  const isHome = m.thuisteam === team
  const voor = isHome ? home : away
  const tegen = isHome ? away : home
  const res: Result = voor > tegen ? 'W' : voor === tegen ? 'G' : 'V'
  return { voor, tegen, res }
}

// Venster met de speelhistorie van één team in de poule: vorm, uitslagen en programma.
// Alles live uit Sportlink; de hele poule wordt één keer opgehaald en daarna gefilterd.
export default function TeamHistory({ poulecode, team, logo, onClose }: Props) {
  const [results, setResults] = useState<PouleMatch[] | null>(null)
  const [program, setProgram] = useState<PouleMatch[]>([])
  const [error, setError] = useState(false)

  useEffect(() => {
    let alive = true
    Promise.all([fetchPouleResults(poulecode), fetchPouleProgram(poulecode)])
      .then(([r, p]) => {
        if (!alive) return
        const mine = (m: PouleMatch) => m.thuisteam === team || m.uitteam === team
        const byDate = (a: PouleMatch, b: PouleMatch) =>
          sportlinkDate(a.wedstrijddatum).getTime() - sportlinkDate(b.wedstrijddatum).getTime()
        setResults(r.filter(mine).sort(byDate).reverse()) // nieuwste eerst
        setProgram(p.filter(mine).sort(byDate).slice(0, 5)) // eerstvolgende 5
      })
      .catch(() => alive && setError(true))
    return () => {
      alive = false
    }
  }, [poulecode, team])

  // Sluiten met Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const scored = (results ?? []).map((m) => ({ m, r: fromPerspective(m, team) })).filter((x) => x.r)
  const form = scored.slice(0, 5).map((x) => x.r!.res) // laatste 5, nieuwste eerst
  const opponent = (m: PouleMatch) => prettyTeam(m.thuisteam === team ? m.uitteam : m.thuisteam)
  const where = (m: PouleMatch) => (m.thuisteam === team ? 'Thuis' : 'Uit')

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="team-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span className="team-cell">
            {logo && <img src={logo} alt="" className="club-logo club-logo-lg" />}
            <h2 id="team-title">{prettyTeam(team)}</h2>
          </span>
          <button className="btn-icon" onClick={onClose} aria-label="Sluiten">✕</button>
        </div>

        {error ? (
          <p className="error">De wedstrijden konden niet worden opgehaald bij Sportlink.</p>
        ) : results === null ? (
          <p className="muted">Laden…</p>
        ) : (
          <>
            {form.length > 0 && (
              <div className="form-row">
                <span className="muted small">Vorm (laatste {form.length}, nieuwste links)</span>
                <span className="form-dots">
                  {form.map((r, i) => (
                    <span key={i} className={`form-dot form-${r}`} title={r === 'W' ? 'Winst' : r === 'G' ? 'Gelijk' : 'Verlies'}>
                      {r}
                    </span>
                  ))}
                </span>
              </div>
            )}

            <h3>Uitslagen</h3>
            {scored.length === 0 && <p className="muted small">Nog geen gespeelde wedstrijden.</p>}
            <ul className="match-list">
              {(results ?? []).map((m) => {
                const r = fromPerspective(m, team)
                return (
                  <li key={m.wedstrijdcode} className={m.eigenteam === 'true' ? 'is-own' : ''}>
                    <span className="match-date">{formatDay(sportlinkDate(m.wedstrijddatum).toISOString())}</span>
                    <span className="match-opp">
                      <span className="badge">{where(m)}</span> {opponent(m)}
                    </span>
                    {r ? (
                      <span className={`score score-small score-${r.res === 'W' ? 'win' : r.res === 'G' ? 'draw' : 'loss'}`}>
                        {r.voor} – {r.tegen}
                      </span>
                    ) : (
                      <span className="muted small">{m.status ?? '–'}</span>
                    )}
                  </li>
                )
              })}
            </ul>

            {program.length > 0 && (
              <>
                <h3>Komende wedstrijden</h3>
                <ul className="match-list">
                  {program.map((m) => {
                    const d = sportlinkDate(m.wedstrijddatum).toISOString()
                    return (
                      <li key={m.wedstrijdcode} className={m.eigenteam === 'true' ? 'is-own' : ''}>
                        <span className="match-date">{formatDay(d)}</span>
                        <span className="match-opp">
                          <span className="badge">{where(m)}</span> {opponent(m)}
                        </span>
                        <span className="muted small">{formatTime(d)}</span>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
            <p className="muted small">Uitslagen bekeken vanuit {prettyTeam(team)}. Wedstrijden tegen SC Botlek zijn gemarkeerd.</p>
          </>
        )}
      </div>
    </div>
  )
}

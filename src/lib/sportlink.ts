// Live gegevens rechtstreeks uit de Sportlink Club.Dataservice (dezelfde bron als voetbal.nl).
// De client_id is de openbare sleutel van SC Botlek (staat ook op scbotlek.nl).
// Wordt die ooit vernieuwd: hier aanpassen én in supabase/002_sportlink_sync.sql.
const BASE = 'https://data.sportlink.com'
const CLIENT_ID = 'Uwi8A1u9lK'
export const TEAM_CODE = 119436 // SC Botlek 7

export type Poule = { poulecode: number; teamnaam: string }

export type StandingRow = {
  positie: number
  teamnaam: string
  clublogo?: string
  gespeeldewedstrijden: number
  gewonnen: number
  gelijk: number
  verloren: number
  doelpuntenvoor: number
  doelpuntentegen: number
  doelsaldo: number
  verliespunten: number
  punten: number
  eigenteam: string // "true" / "false" (als tekst, zo levert Sportlink het)
}

async function get<T>(path: string, params: Record<string, string | number>): Promise<T> {
  const qs = new URLSearchParams({ client_id: CLIENT_ID, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) })
  const res = await fetch(`${BASE}/${path}?${qs}`)
  if (!res.ok) throw new Error(`Sportlink gaf ${res.status}`)
  return res.json() as Promise<T>
}

// Poules van ons team dit seizoen (competitie + beker). Zo hoeven we de
// poulecode niet elk seizoen met de hand aan te passen.
export function fetchTeamPoules(): Promise<Poule[]> {
  return get<Poule[]>('teampoulelijst', { teamcode: TEAM_CODE, lokaleteamcode: -1 })
}

// Eén wedstrijd uit de poule (uitslag of programma)
export type PouleMatch = {
  wedstrijdcode: number
  wedstrijddatum: string // bijv. "2026-09-26T14:45:00+0200"
  thuisteam: string
  uitteam: string
  uitslag?: string | null // "1 - 1" (alleen bij uitslagen)
  status?: string // "Uitgespeeld", "Te spelen", "Gestaakt", ...
  accommodatie?: string
  eigenteam?: string // "true" als SC Botlek meedoet
}

// Weken sinds 1 juli: zo halen we altijd het hele seizoen op, ook in mei
function weeksSinceSeasonStart(): number {
  const now = new Date()
  const start = new Date(now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1, 6, 1)
  return Math.ceil((now.getTime() - start.getTime()) / (7 * 24 * 3600_000)) + 1
}

// Cache per poule, zodat wisselen tussen teams niet steeds opnieuw ophaalt
const resultsCache = new Map<number, Promise<PouleMatch[]>>()
const programCache = new Map<number, Promise<PouleMatch[]>>()

// Alle uitslagen van de hele poule dit seizoen (eigenwedstrijden=NEE = alle teams, niet alleen Botlek)
export function fetchPouleResults(poulecode: number): Promise<PouleMatch[]> {
  if (!resultsCache.has(poulecode)) {
    const weeks = weeksSinceSeasonStart()
    const p = get<PouleMatch[]>('pouleuitslagen', {
      poulecode,
      weekoffset: -weeks,
      aantaldagen: weeks * 7 + 7,
      eigenwedstrijden: 'NEE',
    })
    p.catch(() => resultsCache.delete(poulecode)) // bij een fout later opnieuw proberen
    resultsCache.set(poulecode, p)
  }
  return resultsCache.get(poulecode)!
}

// Alle komende wedstrijden van de hele poule
export function fetchPouleProgram(poulecode: number): Promise<PouleMatch[]> {
  if (!programCache.has(poulecode)) {
    const p = get<PouleMatch[]>('poule-programma', { poulecode, aantaldagen: 250, eigenwedstrijden: 'NEE' })
    p.catch(() => programCache.delete(poulecode))
    programCache.set(poulecode, p)
  }
  return programCache.get(poulecode)!
}

// "2026-09-26T14:45:00+0200" -> Date (tijdzone zonder dubbele punt veilig maken)
export function sportlinkDate(s: string): Date {
  return new Date(s.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
}

export function fetchStanding(poulecode: number): Promise<StandingRow[]> {
  return get<StandingRow[]>('poulestand', { poulecode })
}

// "Botlek, SC 7 (0214 Mannen Zaterdag reserve)" -> "Competitie" / "Beker"
export function pouleLabel(p: Poule): string {
  return /beker/i.test(p.teamnaam) ? 'Beker' : 'Competitie'
}

// "Botlek, SC 7" -> "SC Botlek 7" (leesbaarder)
export function prettyTeam(name: string): string {
  return name.replace(/^Botlek, SC\b/, 'SC Botlek')
}

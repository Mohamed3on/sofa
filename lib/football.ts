// Football data: which team a name is, and what a match between two is worth. The team keys come from ESPN's public
// team lists: one keyless call a league gives every team (21 leagues and cups, ~900 teams in seconds), kept on disk and read
// again weekly. The worth comes from Transfermarkt's squad values for the 100 richest clubs, every top-five-league club and
// the national teams, from SquadStat (/api/squad-values): form and points gaps move every matchday, so they are kept on
// disk and read again every 15 minutes, as often as the guide is built (SquadStat edge-caches it, so a read is cheap); a
// failed read keeps the last. [football] answers once both are there: squad values are keyed by ESPN's lists, so a first
// start never keys "Olympique Lyon" before ESPN has said Lyon is a team.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { writeAtomic } from './fs.js'
import { getJson } from './http.js'
import { ESPN_LEAGUES, teamNameKey } from './match.js'

const ESPN_MS = 7 * 864e5
const espnFile = () => process.env.CRESTS_ESPN_FILE ?? fileURLToPath(new URL('../.cache/crests-espn.json', import.meta.url))
export interface EspnTeam { displayName?: string; shortDisplayName?: string; name?: string; location?: string; logos?: { href?: string }[] }

/** An ESPN team: its small crest, short name ("Man Utd"), the one key every name of it maps to (its full name's), and every league of ours it plays in. */
export type EspnEntry = [crest: string, short: string, key: string, leagues: string[]]
/** Team key → its ESPN team, from ESPN's lists ([espnTeams] builds it); loaded from disk on first use, fetched again when a week old. */
let espn: { at: number; teams: Record<string, EspnEntry>; leagues?: string } | null = null
let espnLoading: Promise<void> | null = null

/** ESPN's key for a team: its full name's, which its scoreboard rows carry too ([espnKey] of their team). */
export const espnKey = (t: EspnTeam) => teamNameKey(t.displayName || t.name || t.location || '')

/** Every name an ESPN team goes by, as a key, to its crest (small, 64 px), names and leagues; the first league to name a key keeps it. */
export function espnTeams(lists: [league: string, teams: EspnTeam[]][]): Record<string, EspnEntry> {
  const out: Record<string, EspnEntry> = {}
  const byTeam = new Map<string, EspnEntry>()
  for (const [league, teams] of lists) for (const t of teams) {
    const href = t.logos?.[0]?.href
    if (!href) continue
    const key = espnKey(t)
    let entry = byTeam.get(key)
    if (entry) {
      if (!entry[3].includes(league)) entry[3].push(league)
    } else byTeam.set(key, (entry = [`https://a.espncdn.com/combiner/i?img=${new URL(href).pathname}&w=64&h=64`, t.shortDisplayName || t.displayName || '', key, [league]]))
    for (const n of [t.displayName, t.shortDisplayName, t.name, t.location]) {
      const k = n ? teamNameKey(n) : ''
      if (k && !(k in out)) out[k] = entry
    }
  }
  return out
}

/** The kept lists, read from disk on first use; fetched again when a week old. */
function lists(): Record<string, EspnEntry> {
  if (!espn) {
    try { espn = JSON.parse(readFileSync(espnFile(), 'utf8')) } catch { espn = { at: 0, teams: {} } }
    // Lists kept before they had names (crests only) are read again now, as on a first start.
    if (typeof Object.values(espn!.teams)[0] === 'string') espn = { at: 0, teams: {} }
    // Lists kept from another set of leagues are read again now too, rather than a week later; the kept ones serve meanwhile.
    if (espn!.leagues !== ESPN_LEAGUES.join() || !Array.isArray(Object.values(espn!.teams)[0]?.[3])) espn!.at = 0
  }
  if (Date.now() - espn!.at > ESPN_MS && !espnLoading && process.env.NODE_ENV !== 'test') espnLoading = loadEspn().finally(() => (espnLoading = null))
  return espn!.teams
}

async function loadEspn() {
  const lists: [string, EspnTeam[]][] = []
  for (const league of ESPN_LEAGUES) {
    try {
      const res = await getJson<{ sports?: { leagues?: { teams?: { team: EspnTeam }[] }[] }[] }>(`https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/teams`, { timeoutMs: 10_000, retries: 1 })
      lists.push([league, (res.sports?.[0]?.leagues?.[0]?.teams ?? []).map((t) => t.team)])
    } catch (e) {
      console.warn(`football: ESPN ${league}: ${e instanceof Error ? e.message : e}`)
    }
  }
  const teams = espnTeams(lists)
  console.log(`football: ESPN lists ${lists.length}/${ESPN_LEAGUES.length} leagues, ${Object.keys(teams).length} names`)
  // A failed run keeps the last lists and tries again in an hour, not a week.
  if (Object.keys(teams).length < 200) { espn = { at: Date.now() - ESPN_MS + 3_600_000, teams: { ...espn?.teams, ...teams } }; return }
  espn = { at: Date.now(), teams, leagues: ESPN_LEAGUES.join() }
  await writeAtomic(espnFile(), espn)
}

/** ESPN's lists, waiting for them when there are none on disk yet (a first start, a few seconds). */
async function espnLists() {
  lists()
  if (espn!.at === 0) await espnLoading
  return espn!.teams
}

/** Whether ESPN's lists are being fetched: a team missing from them may yet be in them. */
export const teamListsLoading = () => espnLoading !== null

// Broadcasters name a national team in their own language ("Spagna - Inghilterra", "Espanha x Inglaterra"), ESPN in
// English. Intl names every country in every language; England, Scotland, Wales and Northern Ireland are no country to
// it, so they are listed here, as are the countries ESPN or broadcasters name otherwise than Intl's English.
const LOCALES = ['en', 'de', 'es', 'it', 'pt', 'fr', 'nl', 'nb', 'sv', 'da', 'fi', 'cs', 'sk', 'pl', 'hr', 'sr-Latn', 'sl', 'hu', 'ro', 'el', 'tr', 'ar', 'ru']
const HOME_NATIONS: Record<string, string[]> = {
  england: ['Inghilterra', 'Inglaterra', 'Angleterre', 'Engeland', 'Englanti', 'Anglie', 'Anglia', 'Engleska', 'Anglija', 'Anglicko', 'İngiltere', 'Αγγλία', 'Англия', 'إنجلترا', 'إنكلترا'],
  scotland: ['Schottland', 'Escocia', 'Escócia', 'Scozia', 'Écosse', 'Schotland', 'Skottland', 'Skotland', 'Skotlanti', 'Skotsko', 'Szkocja', 'Škotska', 'Skócia', 'Scoția', 'İskoçya', 'Σκωτία', 'Шотландия', 'اسكتلندا', 'إسكتلندا'],
  wales: ['Gales', 'País de Gales', 'Galles', 'Pays de Galles', 'Walia', 'Velšsko', 'Wales', 'Γουαλία', 'Уэльс', 'ويلز'],
  'northern ireland': ['Nordirland', 'Irlanda del Norte', 'Irlanda do Norte', 'Irlanda del Nord', 'Irlande du Nord', 'Noord-Ierland', 'Nord-Irland', 'Pohjois-Irlanti',
    'Severní Irsko', 'Irlandia Północna', 'Sjeverna Irska', 'Kuzey İrlanda', 'Βόρεια Ιρλανδία', 'Северная Ирландия', 'أيرلندا الشمالية'],
}
/** Intl's English (or a broadcaster's) name of a country as ESPN's. */
const ESPN_NATION: Record<string, string> = {
  'bosnia and herzegovina': 'bosnia herzegovina', bosnia: 'bosnia herzegovina', 'congo kinshasa': 'congo dr', 'dr congo': 'congo dr', 'rd congo': 'congo dr',
  'congo brazzaville': 'congo', 'cote d ivoire': 'ivory coast', ireland: 'republic of ireland', 'czech republic': 'czechia', turkey: 'turkiye',
  holland: 'netherlands', 'cape verde islands': 'cape verde', usa: 'united states', 'korea republic': 'south korea',
  'republica checa': 'czechia', 'republica tcheca': 'czechia', 'repubblica ceca': 'czechia', 'tschechische republik': 'czechia', 'republique tcheque': 'czechia',
  holanda: 'netherlands', olanda: 'netherlands', hollande: 'netherlands', 'costa marfil': 'ivory coast', 'costa do marfim': 'ivory coast', 'costa d avorio': 'ivory coast', elfenbeinkuste: 'ivory coast',
  'd r congo': 'congo dr', 'r d congo': 'congo dr', 'republica del congo': 'congo', 'republic of congo': 'congo', 'republique du congo': 'congo',
  'democratic republic of the congo': 'congo dr', 'republic of the congo': 'congo',
  'macedonia norte': 'north macedonia', macedonia: 'north macedonia', 'fyr macedonia': 'north macedonia',
}
let nations: Map<string, string> | undefined

/**
 * The English key of a country named in any of [LOCALES] ("Spagna", "Tschechien", "إسبانيا" → spain, czechia), ESPN's
 * spelling where it has its own; null for no country's name, or for a name two languages give different countries.
 */
export function nationKey(team: string): string | null {
  if (!nations) {
    const found = new Map<string, Set<string>>()
    const add = (name: string, en: string) => { const k = teamNameKey(name); if (k) (found.get(k) ?? found.set(k, new Set()).get(k)!).add(en) }
    const en = new Intl.DisplayNames(['en'], { type: 'region' })
    const codes: string[] = []
    for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) {
      const c = String.fromCharCode(a, b)
      try { if (en.of(c) !== c) codes.push(c) } catch {}
    }
    for (const locale of LOCALES) {
      const names = new Intl.DisplayNames([locale], { type: 'region' })
      for (const c of codes) add(names.of(c)!, teamNameKey(en.of(c)!))
    }
    for (const [nation, names] of Object.entries(HOME_NATIONS)) for (const n of names) add(n, nation)
    nations = new Map([...found].filter(([, ens]) => ens.size === 1).map(([k, ens]) => { const e = [...ens][0]; return [k, ESPN_NATION[e] ?? e] }))
  }
  const key = teamNameKey(team)
  return ESPN_NATION[key] ?? nations.get(key) ?? null
}

/** ESPN's team for [team] in [teams] (the kept lists): by its own name, else a national team by its name in another language. */
export function espnTeam(team: string, teams = lists()): EspnEntry | null {
  const nation = teams[teamNameKey(team)] ? null : nationKey(team)
  return teams[nation ?? teamNameKey(team)] ?? null
}

/** ESPN's key for the team named [team] (its fixtures carry the same), null for a team ESPN doesn't list. */
export const espnTeamKey = (team: string): string | null => espnTeam(team)?.[2] ?? null

/** The leagues of ours (ESPN_LEAGUES) the team named [team] plays in, null for a team ESPN doesn't list. */
export const espnTeamLeagues = (team: string): string[] | null => espnTeam(team)?.[3] ?? null


const SQUADS_MS = 15 * 60_000
// A browser User-Agent over HTTP/1.1 (Bun's fetch) meets SquadStat's challenge for scraper farms; a plain client name passes.
const SQUADS_SOURCE = 'https://squadstat.com/api/squad-values'
const squadsFile = () => process.env.SQUAD_VALUES_FILE ?? fileURLToPath(new URL('../.cache/squad-values.json', import.meta.url))

/**
 * What SquadStat's /form says of a club, which the app shows as badges by its name: [form] "top" or "bottom" when /form
 * lists it, and [gap] the points it is above (or below) where its squad's value puts it in its [league]'s table.
 */
export interface TeamMark { form?: 'top' | 'bottom'; gap?: number; league?: string }
interface Squad extends TeamMark { name: string; value: number }
/** Club and national team names → squad value in € millions; [marks]: clubs' [TeamMark]s by name (none in a file from before them, which is then read again). */
export interface Squads { clubs: Record<string, number>; nations: Record<string, number>; marks?: Record<string, TeamMark> }
let kept: (Squads & { at: number }) | null = null
let loading: Promise<void> | null = null

/** The squad values, waiting for them when there are none on disk yet (a first start); read again when due. */
async function squadValues(): Promise<Squads> {
  if (!kept) try { kept = JSON.parse(readFileSync(squadsFile(), 'utf8')) } catch { kept = { at: 0, clubs: {}, nations: {} } }
  if ((Date.now() - kept!.at > SQUADS_MS || !kept!.marks) && !loading && process.env.NODE_ENV !== 'test') loading = loadSquads().finally(() => (loading = null))
  if (kept!.at === 0) await loading
  return kept!
}

async function loadSquads() {
  try {
    const { clubs, nations } = await getJson<{ clubs?: Squad[]; nations?: Squad[] }>(SQUADS_SOURCE, { timeoutMs: 30_000, retries: 1, headers: { 'User-Agent': 'sofa' } })
    const byName = (list: Squad[] = []) => Object.fromEntries(list.map((s) => [s.name, Math.round(s.value / 1e6)]))
    const marks = Object.fromEntries((clubs ?? []).filter((c) => c.form || c.gap).map(({ name, form, gap, league }) => [name, { form, gap, league }]))
    const fresh = { at: Date.now(), clubs: byName(clubs), nations: byName(nations), marks }
    if (Object.keys(fresh.clubs).length < 50) throw new Error(`only ${Object.keys(fresh.clubs).length} clubs`)
    kept = fresh
    await writeAtomic(squadsFile(), kept)
  } catch (e) {
    // Again in an hour.
    kept = { at: Date.now() - SQUADS_MS + 3_600_000, clubs: kept?.clubs ?? {}, nations: kept?.nations ?? {}, marks: kept?.marks ?? {} }
    console.warn(`squad values: ${e instanceof Error ? e.message : e}`)
  }
}

/**
 * Each club's and national team's name → its team key, each key taken by one name. Names ESPN knows as they are claim
 * their keys first, so a loose club match never takes a key from the team it names ("… Barcelona"). A club ESPN doesn't
 * know as named takes the key of its longest run of words ESPN knows, leftmost first, years and numbers dropped
 * ("Olympique Lyon" → lyon, "Real Betis Balompié" → real betis, "RCD Espanyol Barcelona" → espanyol). National teams
 * match by name only ([espnTeamKey] knows them in every language): "Papua New Guinea" is no Guinea.
 */
function squadKeys(squads: Squads, teamKey: (name: string) => string | null): Map<string, string> {
  const looseKey = (name: string) => {
    const words = teamNameKey(name).split(' ').filter((w) => w && !/^\d+$/.test(w))
    for (let n = words.length; n > 0; n--) for (let i = 0; i + n <= words.length; i++) {
      const key = teamKey(words.slice(i, i + n).join(' '))
      if (key) return key
    }
    return null
  }
  const out = new Map<string, string>()
  const taken = new Set<string>()
  const claim = (name: string, key: string | null) => { if (key && !taken.has(key)) { taken.add(key); out.set(name, key) } }
  const loose: string[] = []
  for (const name of [...Object.keys(squads.clubs), ...Object.keys(squads.nations)]) {
    const key = teamKey(name)
    if (key) claim(name, key)
    else loose.push(name)
  }
  for (const name of loose) claim(name, (name in squads.clubs ? looseKey(name) : null) ?? teamNameKey(name))
  return out
}

/** Each point of the two sides' points gaps together raises a match's worth this much; a side in top form [TOP_FORM], in bottom form [BOTTOM_FORM]. */
const GAP_BOOST = 0.02
const TOP_FORM = 0.2
const BOTTOM_FORM = 0.1
const MAX_BOOST = 0.5

/** The football data as of one reading of its sources. */
export interface Football {
  /** ESPN's key for the team named [name] (its fixtures and scores carry the same), null for a team ESPN doesn't list. */
  teamKey(name: string): string | null
  /** The leagues of ours (ESPN_LEAGUES) the team named [name] plays in, null for a team ESPN doesn't list. */
  teamLeagues(name: string): string[] | null
  /** Squad value (€ millions) by team key. */
  values: Record<string, number>
  /** Clubs' [TeamMark]s by team key. */
  marks: Record<string, TeamMark>
  /**
   * A match's worth, € millions, which ranks Live now: both squads' value, raised for sides off their squad's script by
   * [GAP_BOOST] a point of both gaps together (▲9 v ▼12 is 21 points, +42%) and by each side's form on /form (good form
   * most), at most [MAX_BOOST]. A share, never a sum: a small club's gap must not outweigh a big squad (a flat €150M made
   * Le Havre's €63M squad outrank Napoli's €425M).
   */
  worth(home: string, away: string): number
}

/** The football data from ESPN's [teams] and the [squads]' values. */
export function footballOf(teams: Record<string, EspnEntry>, squads: Squads): Football {
  const teamKey = (name: string) => espnTeam(name, teams)?.[2] ?? null
  const values: Record<string, number> = {}
  const marks: Record<string, TeamMark> = {}
  for (const [name, key] of squadKeys(squads, teamKey)) {
    values[key] = squads.clubs[name] ?? squads.nations[name]
    if (squads.marks?.[name]) marks[key] = squads.marks[name]
  }
  const form = (m?: TeamMark) => m?.form === 'top' ? TOP_FORM : m?.form === 'bottom' ? BOTTOM_FORM : 0
  const worth = (home: string, away: string) => {
    const off = [marks[home], marks[away]].reduce((sum, m) => sum + Math.abs(m?.gap ?? 0) * GAP_BOOST + form(m), 0)
    return ((values[home] ?? 0) + (values[away] ?? 0)) * (1 + Math.min(off, MAX_BOOST))
  }
  return { teamKey, teamLeagues: (name) => espnTeam(name, teams)?.[3] ?? null, values, marks, worth }
}

/** The football data from two sources, once both answer; built again only when one has changed. */
export function createFootball(teams: () => Promise<Record<string, EspnEntry>>, squads: () => Promise<Squads>): () => Promise<Football> {
  let last: { t: Record<string, EspnEntry>; s: Squads; fb: Football } | null = null
  return async () => {
    const [t, s] = await Promise.all([teams(), squads()])
    if (last?.t !== t || last.s !== s) last = { t, s, fb: footballOf(t, s) }
    return last.fb
  }
}

/** The football data from ESPN's lists and SquadStat, waiting for them on a first start. */
export const football = createFootball(espnLists, squadValues)

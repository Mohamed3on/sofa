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
import { COMPS, ESPN_LEAGUES, LEAGUE_COMP, OTHER, teamNameKey } from './match.js'

/**
 * Data kept on disk at [file]: read on first use, fetched again once [maxAgeMs] old (or at once when [stale] says the kept
 * copy is of another make, served meanwhile). [fetch] gives fresh data, or throws to keep the last and try again in an
 * hour. [get] answers what is kept, waiting for a fetch when there is nothing yet (a first start) or it is stale.
 */
function keptFile<T extends object>(o: { label: string; file: () => string; maxAgeMs: number; empty: T; fetch: () => Promise<T>; stale?: (k: T) => boolean }) {
  let kept: (T & { at: number }) | null = null
  let loading: Promise<void> | null = null
  const refresh = async () => {
    try {
      kept = { ...(await o.fetch()), at: Date.now() }
      await writeAtomic(o.file(), kept)
    } catch (e) {
      kept = { ...kept!, at: Date.now() - o.maxAgeMs + 3_600_000 }
      console.warn(`${o.label}: ${e instanceof Error ? e.message : e}`)
    }
  }
  return async (): Promise<T> => {
    if (!kept) {
      try { kept = JSON.parse(readFileSync(o.file(), 'utf8')) } catch { kept = { ...o.empty, at: 0 } }
      if (o.stale?.(kept!)) kept!.at = 0
    }
    if (Date.now() - kept!.at > o.maxAgeMs && !loading && process.env.NODE_ENV !== 'test') loading = refresh().finally(() => (loading = null))
    if (kept!.at === 0) await loading
    return kept!
  }
}

/** ESPN's crest image [href] at 64 px. */
const espnCrest = (href: string) => `https://a.espncdn.com/combiner/i?img=${new URL(href).pathname}&w=64&h=64`

const ESPN_MS = 7 * 864e5
export interface EspnTeam { id?: string; displayName?: string; shortDisplayName?: string; name?: string; location?: string; logos?: { href?: string }[] }

/** An ESPN team: its small crest, short name ("Man Utd"), the one key every name of it maps to (its full name's), every league of ours it plays in, and its ESPN id (a club's women's side has its own). */
export type EspnEntry = [crest: string, short: string, key: string, leagues: string[], id?: string]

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
    } else byTeam.set(key, (entry = [espnCrest(href), t.shortDisplayName || t.displayName || '', key, [league], t.id]))
    for (const n of [t.displayName, t.shortDisplayName, t.name, t.location]) {
      const k = n ? teamNameKey(n) : ''
      if (k && !(k in out)) out[k] = entry
    }
  }
  return out
}

/** Team key → its ESPN team ([espnTeams]), from ESPN's lists of every league of ours; read again weekly, and at once when kept from another set of leagues. */
const espnLists = keptFile<{ teams: Record<string, EspnEntry>; leagues?: string }>({
  label: 'football: ESPN lists',
  file: () => process.env.CRESTS_ESPN_FILE ?? fileURLToPath(new URL('../.cache/crests-espn.json', import.meta.url)),
  maxAgeMs: ESPN_MS,
  empty: { teams: {} },
  stale: (k) => k.leagues !== ESPN_LEAGUES.join() || !Object.values(k.teams)[0]?.[4],
  async fetch() {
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
    if (Object.keys(teams).length < 200) throw new Error(`only ${Object.keys(teams).length} names`)
    return { teams, leagues: ESPN_LEAGUES.join() }
  },
})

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
function espnTeam(team: string, teams: Record<string, EspnEntry>): EspnEntry | null {
  const nation = teams[teamNameKey(team)] ? null : nationKey(team)
  return teams[nation ?? teamNameKey(team)] ?? null
}


const SQUADS_MS = 15 * 60_000
// A browser User-Agent over HTTP/1.1 (Bun's fetch) meets SquadStat's challenge for scraper farms; a plain client name passes.
const SQUADS_SOURCE = 'https://squadstat.com/api/squad-values'

/**
 * What SquadStat's /form says of a club, which the app shows as badges by its name: [form] "top" or "bottom" when /form
 * lists it, [gap] the points it is above (or below) where its squad's value puts it in its [league]'s table, and
 * [cupGap] the same in its [cup]'s league phase (the Champions League or Europa League, as SquadStat's pages measure it).
 */
export interface TeamMark { form?: 'top' | 'bottom'; gap?: number; league?: string; cupGap?: number; cup?: string }
interface Squad extends TeamMark { name: string; value: number }
/** Club and national team names → squad value in € millions; [marks]: clubs' [TeamMark]s by name (none in a file from before them, which is then read again). */
export interface Squads { clubs: Record<string, number>; nations: Record<string, number>; marks?: Record<string, TeamMark> }
/** The squad values: read again every 15 minutes, and at once when kept from before the marks. */
const squadValues = keptFile<Squads>({
  label: 'squad values',
  file: () => process.env.SQUAD_VALUES_FILE ?? fileURLToPath(new URL('../.cache/squad-values.json', import.meta.url)),
  maxAgeMs: SQUADS_MS,
  empty: { clubs: {}, nations: {}, marks: {} },
  stale: (k) => !k.marks,
  async fetch() {
    const { clubs, nations } = await getJson<{ clubs?: Squad[]; nations?: Squad[] }>(SQUADS_SOURCE, { timeoutMs: 30_000, retries: 1, headers: { 'User-Agent': 'sofa' } })
    const byName = (list: Squad[] = []) => Object.fromEntries(list.map((s) => [s.name, Math.round(s.value / 1e6)]))
    const marks = Object.fromEntries((clubs ?? []).filter((c) => c.form || c.gap || c.cupGap).map(({ name, form, gap, league, cupGap, cup }) => [name, { form, gap, league, cupGap, cup }]))
    const fresh = { clubs: byName(clubs), nations: byName(nations), marks }
    if (Object.keys(fresh.clubs).length < 50) throw new Error(`only ${Object.keys(fresh.clubs).length} clubs`)
    return fresh
  },
})

/**
 * Each club's and national team's name → its team key, each key taken by one name. Names ESPN knows as they are claim
 * their keys first, so a loose club match never takes a key from the team it names ("… Barcelona"). A club ESPN doesn't
 * know as named takes the key of its longest run of words ESPN knows, leftmost first, years and numbers dropped
 * ("Olympique Lyon" → lyon, "Real Betis Balompié" → real betis, "RCD Espanyol Barcelona" → espanyol). National teams
 * match by name only (ESPN's lists know them in every language, [nationKey]): "Papua New Guinea" is no Guinea.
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
/** The cups SquadStat measures a club's own gap in ([TeamMark.cup], named as their 🏆 group): competition key → name. */
const GAP_CUPS = Object.fromEntries(COMPS.filter((c) => c.key === 'ucl' || c.key === 'uel').map((c) => [c.key, c.group.replace('🏆 ', '')]))

/** What reading which fixture a title or slot names needs. */
export type FixtureFacts = Pick<Football, 'fixtures' | 'teamKey' | 'teamLeagues'>

/** The football data as of one reading of its sources. */
export interface Football {
  /** ESPN's team named [name]: its small crest, short name ("Man Utd") and key; null for a team ESPN doesn't list. */
  team(name: string): { crest: string; short: string; key: string } | null
  /** ESPN's key for the team named [name] (its fixtures and scores carry the same), null for a team ESPN doesn't list. */
  teamKey(name: string): string | null
  /** The leagues of ours (ESPN_LEAGUES) the team named [name] plays in, null for a team ESPN doesn't list. */
  teamLeagues(name: string): string[] | null
  /** Squad value (€ millions) by team key. */
  values: Record<string, number>
  /** Clubs' [TeamMark]s by team key. */
  marks: Record<string, TeamMark>
  /** The real fixtures near a time ([Fixtures]). */
  fixtures: Fixtures
  /**
   * A match of competition [comp] (its key)'s worth, € millions, which ranks Live now: both squads' value, raised for
   * sides off their squad's script (in a [GAP_CUPS] cup its gap in that cup, elsewhere in its league) by [GAP_BOOST] a point of both gaps together (▲9 v ▼12 is 21 points, +42%) and by each side's form on /form (good form
   * most), at most [MAX_BOOST]. A share, never a sum: a small club's gap must not outweigh a big squad (a flat €150M made
   * Le Havre's €63M squad outrank Napoli's €425M).
   */
  worth(home: string, away: string, comp?: string): number
}

/** The football data from ESPN's [teams] and the [squads]' values. */
export function footballOf(teams: Record<string, EspnEntry>, squads: Squads): Omit<Football, 'fixtures'> {
  const teamKey = (name: string) => espnTeam(name, teams)?.[2] ?? null
  const values: Record<string, number> = {}
  const marks: Record<string, TeamMark> = {}
  for (const [name, key] of squadKeys(squads, teamKey)) {
    values[key] = squads.clubs[name] ?? squads.nations[name]
    if (squads.marks?.[name]) marks[key] = squads.marks[name]
  }
  const form = (m?: TeamMark) => m?.form === 'top' ? TOP_FORM : m?.form === 'bottom' ? BOTTOM_FORM : 0
  const gap = (m: TeamMark | undefined, comp?: string) => comp && comp in GAP_CUPS ? (m?.cup === GAP_CUPS[comp] ? m.cupGap : 0) : m?.gap
  const worth = (home: string, away: string, comp?: string) => {
    const off = [marks[home], marks[away]].reduce((sum, m) => sum + Math.abs(gap(m, comp) ?? 0) * GAP_BOOST + form(m), 0)
    return ((values[home] ?? 0) + (values[away] ?? 0)) * (1 + Math.min(off, MAX_BOOST))
  }
  const team = (name: string) => { const e = espnTeam(name, teams); return e && { crest: e[0], short: e[1], key: e[2] } }
  return { team, teamKey, teamLeagues: (name) => espnTeam(name, teams)?.[3] ?? null, values, marks, worth }
}

const NO_FIXTURES: Fixtures = { near: () => [], covered: () => false }

/** The football data from its sources, once they answer; the keys and values are built again only when a source has changed. */
export function createFootball(
  teams: () => Promise<Record<string, EspnEntry>>, squads: () => Promise<Squads>, fixtures: () => Promise<Fixtures> = async () => NO_FIXTURES,
): () => Promise<Football> {
  let last: { t: Record<string, EspnEntry>; s: Squads; fb: Omit<Football, 'fixtures'> } | null = null
  return async () => {
    const [t, s, fx] = await Promise.all([teams(), squads(), fixtures()])
    if (last?.t !== t || last.s !== s) last = { t, s, fb: footballOf(t, s) }
    return { ...last.fb, fixtures: fx }
  }
}

/** The football data from ESPN and SquadStat, waiting for them on a first start. */
export const football = createFootball(async () => (await espnLists()).teams, squadValues, () => readyFixtures())

// --- Scoreboards: fixtures and live state ---------------------------------------------------------------------------
// ESPN's keyless scoreboards, by league and ESPN's (US) day, are read once for both: the real fixtures (the ground truth
// Live now and the 🏆 groups go by) for the competitions COMPS has, yesterday to tomorrow (UTC), read again hourly and
// kept on disk; and today's scores (today in the US and in UTC), asked only while the app asks (it polls on live TV), at most every 30 s while a
// match is on or due, else every 10 minutes, kept in memory. A poll's read of today refreshes today's fixtures too, and
// an hourly refresh takes today's from the last poll. ESPN's board of every league at once ([ALL]) adds the matches of big
// teams in any other competition, so none needs listing first (the 2026 Supercoppa was missing for that). A competition-day ESPN couldn't be read for counts as uncovered.

export interface Side { key: string; crest: string | null; name: string }
export interface Fixture { id: string; comp: string; kickoff: number; home: Side; away: Side }
/** A match's score for the app: home and away score, ESPN's state (pre, in, post) and the clock it shows. */
/** A match's score and state; [comp] the competition key of the ESPN league it was read from (none for a teams-only league's). */
export interface Score { hs: number; as: number; state: 'pre' | 'in' | 'post'; clock: string; comp?: string }

export interface EspnEvent {
  id: string
  date: string
  status: { displayClock?: string; type: { state: string; name?: string; completed?: boolean; shortDetail?: string } }
  competitions: { competitors: { homeAway: string; score?: string; team: EspnTeam & { logo?: string } }[] }[]
}

const DAY_S = 86_400
/** ESPN's board of every league at once; read for the matches of big teams only ([ofBigTeams]). */
const ALL = 'all'
/** A team this valuable (€ millions) is big: about the 70 richest clubs and 30 nations. */
const BIG_TEAM = 200
/** Each board of ours with its competition key. */
const BOARD_COMP: Record<string, string> = { ...LEAGUE_COMP, [ALL]: OTHER }
const FIXTURES_MS = 3600_000
const LIVE_MS = 30_000
const IDLE_MS = 600_000
const DROPPED = new Set(['STATUS_POSTPONED', 'STATUS_CANCELED', 'STATUS_CANCELLED'])
const fixturesFile = () => process.env.FIXTURES_FILE ?? fileURLToPath(new URL('../.cache/fixtures.json', import.meta.url))
const ymd = (s: number) => new Date(s * 1000).toISOString().slice(0, 10).replace(/-/g, '')
/** ESPN's (US) day now. */
const espnDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' })

/** Each scoreboard as last read, by "league|YYYYMMDD", and the reads under way. */
const boards = new Map<string, { at: number; events: EspnEvent[] }>()
const reading = new Map<string, Promise<EspnEvent[] | null>>()

/** [league]'s scoreboard for [day], read again when older than [maxAgeMs]; null when ESPN couldn't be read. */
function scoreboard(league: string, day: string, maxAgeMs: number, http: { timeoutMs: number; retries: number }, from: string): Promise<EspnEvent[] | null> {
  const key = `${league}|${day}`
  const b = boards.get(key)
  if (b && Date.now() - b.at < maxAgeMs) return Promise.resolve(b.events)
  let job = reading.get(key)
  if (!job) {
    job = getJson<{ events?: EspnEvent[] }>(`https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/scoreboard?dates=${day}&limit=1000`, http)
      .then(async (res) => {
        const events = league === ALL ? await ofBigTeams(res.events ?? []) : res.events ?? []
        boards.set(key, { at: Date.now(), events })
        keepFixtures(league, day, events)
        return events
      })
      .catch((e) => (console.warn(`${from}: ESPN ${league} ${day}: ${e instanceof Error ? e.message : e}`), null))
      .finally(() => reading.delete(key))
    reading.set(key, job)
  }
  return job
}

/** The [events] with a side worth [BIG_TEAM] or more, by ESPN's id: women's sides and namesakes (Ecuador's Barcelona) share only the name. */
export function bigTeamEvents(events: EspnEvent[], teams: Record<string, EspnEntry>, values: Record<string, number>): EspnEvent[] {
  const big = new Set(Object.values(teams).filter((t) => t[4] && values[t[2]] >= BIG_TEAM).map((t) => t[4]))
  return events.filter((e) => Object.values(sidesOf(e)).some((s) => big.has(s?.team.id)))
}
const ofBigTeams = async (events: EspnEvent[]) => {
  const { teams } = await espnLists()
  return bigTeamEvents(events, teams, footballOf(teams, await squadValues()).values)
}

/** Each "league|YYYYMMDD" ESPN answered for: its fixtures and when. */
type KeptFixtures = Record<string, { at: number; fixtures: Fixture[] }>
let fixtures: KeptFixtures | null = null
let fixturesLoading: Promise<void> | null = null
let lastRun = 0
let fixturesChanged = 0
/** Whether the fixtures have been read whole: every board of ours kept on disk (a board added since isn't), or a refresh has run (a poll's today alone is not enough). */
let whole = false

function keptFixtureDays(): KeptFixtures {
  if (!fixtures) {
    try { fixtures = JSON.parse(readFileSync(fixturesFile(), 'utf8')) as KeptFixtures } catch { fixtures = {} }
    const kept = new Set(Object.keys(fixtures!).map((key) => key.split('|')[0]))
    whole = Object.keys(BOARD_COMP).every((league) => kept.has(league))
  }
  return fixtures!
}

/** Bumped whenever the kept fixtures change, so work cached per guide is redone. */
export const keptFixturesVersion = () => fixturesChanged

const side = (t: EspnTeam & { logo?: string }): Side => ({
  key: espnKey(t),
  crest: t.logo ? espnCrest(t.logo) : null,
  name: t.shortDisplayName || t.displayName || '',
})

/** An event's home and away competitors. */
function sidesOf(e: EspnEvent) {
  const teams = e.competitions?.[0]?.competitors ?? []
  return { home: teams.find((t) => t.homeAway === 'home'), away: teams.find((t) => t.homeAway === 'away') }
}

/** A scoreboard's fixtures for [comp]: postponed and called-off ones left out. */
export function fixturesOf(events: EspnEvent[], comp: string): Fixture[] {
  return events.flatMap((e) => {
    const { home, away } = sidesOf(e)
    if (!home || !away || DROPPED.has(e.status?.type?.name ?? '')) return []
    return [{ id: e.id, comp, kickoff: Date.parse(e.date) / 1000, home: side(home.team), away: side(away.team) }]
  })
}

/** A read of [league]'s scoreboard for [day]: its fixtures, when it is a competition of ours. */
function keepFixtures(league: string, day: string, events: EspnEvent[]) {
  const comp = BOARD_COMP[league]
  if (!comp) return
  const k = keptFixtureDays()
  const key = `${league}|${day}`
  const found = fixturesOf(events, comp)
  const changed = JSON.stringify(k[key]?.fixtures) !== JSON.stringify(found)
  k[key] = { at: Date.now(), fixtures: found }
  if (changed) {
    fixturesChanged++
    unsaved = true
  }
}

let unsaved = false
/** Writes the kept fixtures, after a refresh (their read times too), or a poll that changed them. */
async function saveFixtures(always = false) {
  if (!unsaved && !always) return
  unsaved = false
  await writeAtomic(fixturesFile(), keptFixtureDays())
}

async function refreshFixtures() {
  const k = keptFixtureDays()
  const today = Math.floor(Date.now() / 1000 / DAY_S) * DAY_S
  const days = [today - DAY_S, today, today + DAY_S].map(ymd)
  const jobs = Object.keys(BOARD_COMP).flatMap((league) => days.map((d) => ({ league, d })))
  for (let i = 0; i < jobs.length; i += 6) {
    await Promise.all(jobs.slice(i, i + 6).map(({ league, d }) => scoreboard(league, d, FIXTURES_MS, { timeoutMs: 10_000, retries: 1 }, 'fixtures')))
  }
  // Days gone from the window are dropped.
  for (const key of Object.keys(k)) if (!days.includes(key.split('|')[1])) { delete k[key]; fixturesChanged++ }
  for (const key of boards.keys()) if (!days.includes(key.split('|')[1])) boards.delete(key)
  whole = true
  await saveFixtures(true)
}

/** The kept fixtures, each once: a match of ours is on [ALL]'s board too, and keeps its own competition. */
function eachFixture(k: KeptFixtures): Fixture[] {
  const all = Object.values(k).flatMap((v) => v.fixtures)
  const ours = new Set(all.filter((f) => f.comp !== OTHER).map((f) => f.id))
  return all.filter((f) => f.comp !== OTHER || !ours.has(f.id))
}

/** The fixtures as kept, and which competition-days ESPN answered for within the last day. */
export interface Fixtures {
  /** Fixtures of [comp] (any when undefined) kicking off from [from] to [to], seconds. */
  near(from: number, to: number, comp?: string): Fixture[]
  /** Whether every league of [comp] (every league, when undefined) was read for the time [t] falls in. */
  covered(t: number, comp?: string): boolean
}

/** The fixtures as kept; starts a refresh when they are an hour old, never waiting for it. */
export function keptFixtures(k: KeptFixtures = keptFixtureDays()): Fixtures {
  if (Date.now() - lastRun >= FIXTURES_MS && !fixturesLoading && process.env.NODE_ENV !== 'test') {
    lastRun = Date.now()
    fixturesLoading = refreshFixtures().finally(() => (fixturesLoading = null))
  }
  const all = eachFixture(k)
  const fresh = new Set(Object.entries(k).filter(([, v]) => Date.now() - v.at < DAY_S * 1000).map(([key]) => key))
  // ESPN files a match under its US date, so an instant's UTC day and the day before must both have been read.
  const read = (league: string, t: number) => [t, t - DAY_S].every((s) => fresh.has(`${league}|${ymd(s)}`))
  return {
    near: (from, to, comp) => all.filter((f) => f.kickoff >= from && f.kickoff <= to && (!comp || f.comp === comp)),
    covered: (t, comp) => Object.entries(BOARD_COMP).every(([league, c]) => (comp && c !== comp) || read(league, t)),
  }
}

/** The fixtures, waiting for ESPN on a first start (nothing kept yet), a few seconds, so that guide build already has them. */
async function readyFixtures(): Promise<Fixtures> {
  keptFixtures() // starts a refresh when due
  if (!whole) await fixturesLoading
  return keptFixtures()
}

/** Matches further from now than these are some other day's, which a cup's scoreboard can show. */
const BEFORE_MS = 8 * 3600_000
const AHEAD_MS = 16 * 3600_000
/** A match is over this long after its kick-off, extra time and penalties in. */
const OVER_MS = 3 * 3600_000
const kickoff = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hour12: false })

/** An ESPN event as ["homeKey|awayKey", state]; null for one postponed, called off, or not today's. */
export function scoreOf(e: EspnEvent, now = Date.now()): [string, Score] | null {
  const { home, away } = sidesOf(e)
  const at = Date.parse(e.date)
  if (!home || !away || !(at > now - BEFORE_MS && at < now + AHEAD_MS)) return null
  const { type } = e.status
  const clock = type.state === 'pre' ? kickoff.format(at)
    : type.state === 'in' ? (type.name === 'STATUS_HALFTIME' ? 'HT' : e.status.displayClock || '')
      : type.state === 'post' && type.completed ? (type.shortDetail || 'FT') : ''
  if (!clock) return null
  return [`${espnKey(home.team)}|${espnKey(away.team)}`, { hs: Number(home.score) || 0, as: Number(away.score) || 0, state: type.state as Score['state'], clock }]
}

let live: { at: number; matches: Record<string, Score>; live: boolean } = { at: 0, matches: {}, live: false }
let liveLoading: Promise<void> | null = null

async function readLive() {
  const events: [league: string, e: EspnEvent][] = []
  let ok = 0
  // Today in the US and in UTC (they differ for the first hours of a UTC day, when Europe's and Asia's matches are already today's).
  const days = [...new Set([espnDay.format(new Date()).replaceAll('-', ''), ymd(Date.now() / 1000)])]
  const maxAge = live.live ? LIVE_MS : IDLE_MS
  for (const league of ESPN_LEAGUES) {
    for (const day of days) {
      const read = await scoreboard(league, day, maxAge, { timeoutMs: 8000, retries: 0 }, 'matches')
      if (read) { events.push(...read.map((e): [string, EspnEvent] => [league, e])); ok++ }
    }
  }
  const now = Date.now()
  // The other matches of big teams, from every league's board: read only on a day with one, and as often as the rest only while one is on.
  const others = eachFixture(keptFixtureDays()).filter((f) => f.comp === OTHER && f.kickoff * 1000 > now - BEFORE_MS && f.kickoff * 1000 < now + AHEAD_MS)
  const othersOn = others.some((f) => f.kickoff * 1000 <= now && f.kickoff * 1000 > now - OVER_MS)
  if (others.length) for (const day of days) {
    const read = await scoreboard(ALL, day, othersOn ? LIVE_MS : IDLE_MS, { timeoutMs: 8000, retries: 0 }, 'matches')
    events.push(...(read ?? []).filter((e) => others.some((f) => f.id === e.id)).map((e): [string, EspnEvent] => [ALL, e]))
  }
  const matches: Record<string, Score> = {}
  for (const [league, e] of events) {
    const m = scoreOf(e, now)
    if (m) matches[m[0]] = { ...m[1], comp: BOARD_COMP[league] }
  }
  // On while one is in play or past its kick-off; a run that reached no league keeps the last answer.
  const on = events.some(([, e]) => e.status.type.state === 'in' || (e.status.type.state === 'pre' && Date.parse(e.date) <= now))
  live = ok ? { at: now, matches, live: on } : { ...live, at: now }
  await saveFixtures()
}

/** Today's matches by "homeKey|awayKey"; waits for the first scoreboards, then answers at once while newer ones load. */
export async function liveMatches(): Promise<Record<string, Score>> {
  if (Date.now() - live.at > (live.live ? LIVE_MS : IDLE_MS) && !liveLoading) liveLoading = readLive().finally(() => (liveLoading = null))
  if (live.at === 0 && liveLoading) await liveLoading
  return live.matches
}

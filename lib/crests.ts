// Football crests for the app's match rows: a guide title's two teams ("Man United v Aston Villa") resolved to a crest.
// ESPN's team lists first (lib/football.ts). A team none of them lists (a cup tie's non-league side) falls back
// to TheSportsDB (free key 123, under ten calls a minute), kept found for 30 days, none for one. The guide build only
// reads what is kept and queues the rest, so a crest still missing shows from a later build.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { writeAtomic } from './fs.js'
import { getJson, HttpError } from './http.js'
import { espnTeam, teamListsLoading } from './football.js'
import { fixtureTeams, teamNameKey } from './match.js'

const FOUND_MS = 30 * 864e5
const NONE_MS = 864e5
/** Between two lookups: TheSportsDB's free key answers 429 for minutes after about ten quick ones. */
const GAP_MS = 6500
const BACKOFF_MS = 120_000
const file = () => process.env.CRESTS_FILE ?? fileURLToPath(new URL('../.cache/crests.json', import.meta.url))

type Kept = Record<string, { at: number; url: string | null }>

interface Team { strTeam: string; strTeamAlternate?: string | null; strSport?: string; strGender?: string; strBadge?: string | null }

/**
 * TheSportsDB's football team for [key]: one named that (or so by an alternate name), else the only one whose name
 * is [key] plus words ("grimsby" → Grimsby Town) or [key] less them; null when there is no such team or it's unclear.
 */
export function pickCrest(key: string, teams: Team[]): string | null {
  const names = (t: Team) => [t.strTeam, ...(t.strTeamAlternate ?? '').split(',')].map((n) => teamNameKey(n.trim())).filter(Boolean)
  const football = teams.filter((t) => t.strSport === 'Soccer' && t.strBadge && (/\bwomen\b/.test(key) || t.strGender !== 'Female'))
  const exact = football.find((t) => names(t).includes(key))
  if (exact) return exact.strBadge!
  const near = football.filter((t) => names(t).some((n) => n.startsWith(key + ' ') || key.startsWith(n + ' ')))
  return near.length === 1 ? near[0].strBadge! : null
}

let kept: Kept | null = null
const queue = new Set<string>()
let working = false

function load(): Kept {
  if (!kept) {
    try { kept = JSON.parse(readFileSync(file(), 'utf8')) as Kept } catch { kept = {} }
  }
  return kept
}

/** [team]'s crest as kept (a due one keeps showing while it's asked again), queueing a lookup when there is none yet or it is due; a match [onNow] goes to the front. */
export function crestOf(team: string, onNow = false): string | null {
  const key = teamNameKey(team)
  if (!key) return null
  const listed = espnTeam(team)
  if (listed) return listed[0]
  const k = load()[key]
  // While ESPN's lists are still loading, wait for them rather than spend TheSportsDB's slow calls on teams they have.
  if ((!k || Date.now() - k.at > (k.url ? FOUND_MS : NONE_MS)) && !teamListsLoading()) enqueue(key, onNow)
  return k?.url ?? null
}

/** A match title's two teams: crests as kept, the keys its live state is filed under, and short names. */
export interface TitleMatch { home: string | null; away: string | null; homeKey: string; awayKey: string; homeName: string; awayName: string }

/**
 * A match title's teams, home first: an ESPN team by its crest, key and short name ("Man Utd"), another by its crest
 * as kept and the name the title gives it. Null when neither has a crest. A match [onNow] is looked up before later ones.
 */
export function titleMatch(title: string, onNow = false): TitleMatch | null {
  const teams = fixtureTeams(title)
  if (!teams) return null
  const [h, a] = teams.map((t) => {
    const e = espnTeam(t)
    return e ? { crest: e[0], name: e[1], key: e[2] } : { crest: crestOf(t, onNow), name: t, key: teamNameKey(t) }
  })
  return h.crest || a.crest ? { home: h.crest, away: a.crest, homeKey: h.key, awayKey: a.key, homeName: h.name, awayName: a.name } : null
}

function enqueue(key: string, first: boolean) {
  if (process.env.NODE_ENV === 'test' || (queue.has(key) && !first)) return
  if (first) {
    // Matches on now jump the queue: the one being watched shows its crests a guide build later, not after every other team.
    const rest = [...queue].filter((k) => k !== key)
    queue.clear()
    queue.add(key)
    for (const k of rest) queue.add(k)
  } else queue.add(key)
  if (!working) void work()
}

async function work() {
  working = true
  try {
    while (queue.size) {
      const key = queue.values().next().value!
      const url = await lookup(key)
      queue.delete(key)
      if (url !== undefined) {
        load()[key] = { at: Date.now(), url }
        await writeAtomic(file(), kept)
      }
      await Bun.sleep(GAP_MS)
    }
  } finally {
    working = false
  }
}

/** The crest for [key], null when TheSportsDB has none, undefined when it couldn't be asked now (after backing off). */
async function lookup(key: string): Promise<string | null | undefined> {
  try {
    const res = await getJson<{ teams: Team[] | null }>(`https://www.thesportsdb.com/api/v1/json/123/searchteams.php?t=${encodeURIComponent(key)}`, { timeoutMs: 8000, retries: 0 })
    return pickCrest(key, res.teams ?? [])
  } catch (e) {
    console.warn(`crests: ${key}: ${e instanceof Error ? e.message : e}`)
    if (e instanceof HttpError && e.status === 429) await Bun.sleep(BACKOFF_MS)
    return undefined
  }
}

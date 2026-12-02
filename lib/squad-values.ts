// What each side of a match is worth: Transfermarkt's squad values for the 100 richest clubs and 211 national teams, from
// SquadStat's published data. The app ranks Live now by them. Kept on disk and read again daily; a failed read keeps the last.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { crestKey, espnTeamKey } from './crests.js'
import { writeAtomic } from './fs.js'
import { getJson } from './http.js'

const DAY_MS = 864e5
// A browser User-Agent over HTTP/1.1 (Bun's fetch) meets SquadStat's challenge for scraper farms; a plain client name passes.
const SOURCES = ['squad-values.json', 'national-team-values.json'].map((f) => `https://squadstat.com/_data/${f}`)
const file = () => process.env.SQUAD_VALUES_FILE ?? fileURLToPath(new URL('../.cache/squad-values.json', import.meta.url))

interface Squad { name: string; totalValue: number }
/** Club and national team names → squad value in € millions. */
let kept: { at: number; clubs: Record<string, number>; nations: Record<string, number> } | null = null
let loading: Promise<void> | null = null

/** SquadStat writes a value of a billion or more in billions ("1.5"), smaller ones in euros. */
export const millions = (v: number) => (v < 1000 ? v * 1000 : v / 1e6)

/**
 * ESPN's key for a Transfermarkt name that isn't ESPN's own: its longest run of words ESPN knows, leftmost first, years
 * and numbers dropped ("Olympique Lyon" → lyon, "Real Betis Balompié" → real betis, "RCD Espanyol Barcelona" → espanyol).
 */
export function looseKey(name: string): string | null {
  const words = crestKey(name).split(' ').filter((w) => w && !/^\d+$/.test(w))
  for (let n = words.length; n > 0; n--) for (let i = 0; i + n <= words.length; i++) {
    const key = espnTeamKey(words.slice(i, i + n).join(' '))
    if (key) return key
  }
  return null
}

/**
 * Squad values (€ millions) by the app's team key (ESPN's, as the guide's crests table has it). Names ESPN knows as
 * they are claim their keys first, so a loose club match never takes a key from the team it names ("… Barcelona").
 * National teams match by name only ([espnTeamKey] knows them in every language): "Papua New Guinea" is no Guinea.
 */
export function teamValues(): Record<string, number> {
  if (!kept) try { kept = JSON.parse(readFileSync(file(), 'utf8')) } catch { kept = { at: 0, clubs: {}, nations: {} } }
  if (Date.now() - kept!.at > DAY_MS && !loading && process.env.NODE_ENV !== 'test') loading = load().finally(() => (loading = null))
  const out: Record<string, number> = {}
  const loose: [string, number][] = []
  for (const [name, value] of [...Object.entries(kept!.clubs), ...Object.entries(kept!.nations)]) {
    const key = espnTeamKey(name)
    if (!key) loose.push([name, value])
    else if (!(key in out)) out[key] = value
  }
  for (const [name, value] of loose) {
    const key = (name in kept!.clubs ? looseKey(name) : null) ?? crestKey(name)
    if (key && !(key in out)) out[key] = value
  }
  return out
}

async function load() {
  try {
    const [clubs, nations] = await Promise.all(SOURCES.map((u) => getJson<{ clubs?: Squad[]; teams?: Squad[] }>(u, { timeoutMs: 10_000, retries: 1, headers: { 'User-Agent': 'sofa' } })))
    const byName = (list: Squad[] = []) => Object.fromEntries(list.map((s) => [s.name, Math.round(millions(s.totalValue))]))
    const fresh = { at: Date.now(), clubs: byName(clubs.clubs), nations: byName(nations.teams) }
    if (Object.keys(fresh.clubs).length < 50) throw new Error(`only ${Object.keys(fresh.clubs).length} clubs`)
    kept = fresh
    await writeAtomic(file(), kept)
  } catch (e) {
    // Again in an hour, not a day.
    kept = { at: Date.now() - DAY_MS + 3_600_000, clubs: kept?.clubs ?? {}, nations: kept?.nations ?? {} }
    console.warn(`squad values: ${e instanceof Error ? e.message : e}`)
  }
}

/** Before a guide build: the values once there are none on disk yet (a first start), so that build already ranks. */
export async function squadValuesReady() {
  teamValues()
  if (kept!.at === 0) await loading
}

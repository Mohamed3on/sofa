// What each side of a match is worth: Transfermarkt's squad values for the 100 richest clubs, every top-five-league club
// and the national teams, from SquadStat (/api/squad-values); a match is worth both, raised for sides off their squad's
// script ([matchWorth]). The app ranks Live now by them. Form and points gaps move every matchday: kept on disk and read again every 15 minutes, as often as the guide is built (SquadStat edge-caches it, so a read is cheap); a failed read keeps the last.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { espnTeamKey } from './crests.js'
import { teamNameKey } from './match.js'
import { writeAtomic } from './fs.js'
import { getJson } from './http.js'

const MAX_AGE_MS = 15 * 60_000
// A browser User-Agent over HTTP/1.1 (Bun's fetch) meets SquadStat's challenge for scraper farms; a plain client name passes.
const SOURCE = 'https://squadstat.com/api/squad-values'
const file = () => process.env.SQUAD_VALUES_FILE ?? fileURLToPath(new URL('../.cache/squad-values.json', import.meta.url))

/**
 * What SquadStat's /form says of a club, which the app shows as badges by its name: [form] "top" or "bottom" when /form
 * lists it, and [gap] the points it is above (or below) where its squad's value puts it in its [league]'s table.
 */
export interface TeamMark { form?: 'top' | 'bottom'; gap?: number; league?: string }
interface Squad extends TeamMark { name: string; value: number }
/** Club and national team names → squad value in € millions. */
/** [marks]: clubs' [TeamMark]s by name; none in a file from before them, which is then read again. */
let kept: { at: number; clubs: Record<string, number>; nations: Record<string, number>; marks?: Record<string, TeamMark> } | null = null
let loading: Promise<void> | null = null

/**
 * ESPN's key for a Transfermarkt name that isn't ESPN's own: its longest run of words ESPN knows, leftmost first, years
 * and numbers dropped ("Olympique Lyon" → lyon, "Real Betis Balompié" → real betis, "RCD Espanyol Barcelona" → espanyol).
 */
export function looseKey(name: string): string | null {
  const words = teamNameKey(name).split(' ').filter((w) => w && !/^\d+$/.test(w))
  for (let n = words.length; n > 0; n--) for (let i = 0; i + n <= words.length; i++) {
    const key = espnTeamKey(words.slice(i, i + n).join(' '))
    if (key) return key
  }
  return null
}

/**
 * Worth (€ millions) by the app's team key (ESPN's, as the guide's crests table has it). Names ESPN knows as
 * they are claim their keys first, so a loose club match never takes a key from the team it names ("… Barcelona").
 * National teams match by name only ([espnTeamKey] knows them in every language): "Papua New Guinea" is no Guinea.
 */
export function teamValues(): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [name, key] of keys()) out[key] = kept!.clubs[name] ?? kept!.nations[name]
  return out
}

/** Each point of the two sides' points gaps together raises a match's worth this much; a side in top form [TOP_FORM], in bottom form [BOTTOM_FORM]. */
const GAP_BOOST = 0.02
const TOP_FORM = 0.2
const BOTTOM_FORM = 0.1
const MAX_BOOST = 0.5

/**
 * A match's worth, € millions, which ranks Live now: both squads' value, raised for sides off their squad's script by
 * [GAP_BOOST] a point of both gaps together (▲9 v ▼12 is 21 points, +42%) and by each side's form on /form (good form
 * most), at most [MAX_BOOST]. A share, never a sum: a small club's gap must not outweigh a big squad (a flat €150M made
 * Le Havre's €63M squad outrank Napoli's €425M).
 */
export function matchWorth(home: string, away: string, values: Record<string, number>, marks: Record<string, TeamMark>): number {
  const form = (m?: TeamMark) => m?.form === 'top' ? TOP_FORM : m?.form === 'bottom' ? BOTTOM_FORM : 0
  const off = [marks[home], marks[away]].reduce((sum, m) => sum + Math.abs(m?.gap ?? 0) * GAP_BOOST + form(m), 0)
  return ((values[home] ?? 0) + (values[away] ?? 0)) * (1 + Math.min(off, MAX_BOOST))
}

/** Clubs' [TeamMark]s by the app's team key, as [teamValues] keys them. */
export function teamMarks(): Record<string, TeamMark> {
  const out: Record<string, TeamMark> = {}
  for (const [name, key] of keys()) if (kept!.marks?.[name]) out[key] = kept!.marks[name]
  return out
}

/** Each club's and national team's name → its team key, each key taken by one name. */
function keys(): Map<string, string> {
  if (!kept) try { kept = JSON.parse(readFileSync(file(), 'utf8')) } catch { kept = { at: 0, clubs: {}, nations: {} } }
  if ((Date.now() - kept!.at > MAX_AGE_MS || !kept!.marks) && !loading && process.env.NODE_ENV !== 'test') loading = load().finally(() => (loading = null))
  const out = new Map<string, string>()
  const taken = new Set<string>()
  const claim = (name: string, key: string | null) => { if (key && !taken.has(key)) { taken.add(key); out.set(name, key) } }
  const names = [...Object.keys(kept!.clubs), ...Object.keys(kept!.nations)]
  const loose: string[] = []
  for (const name of names) {
    const key = espnTeamKey(name)
    if (key) claim(name, key)
    else loose.push(name)
  }
  for (const name of loose) claim(name, (name in kept!.clubs ? looseKey(name) : null) ?? teamNameKey(name))
  return out
}

async function load() {
  try {
    const { clubs, nations } = await getJson<{ clubs?: Squad[]; nations?: Squad[] }>(SOURCE, { timeoutMs: 30_000, retries: 1, headers: { 'User-Agent': 'sofa' } })
    const byName = (list: Squad[] = []) => Object.fromEntries(list.map((s) => [s.name, Math.round(s.value / 1e6)]))
    const marks = Object.fromEntries((clubs ?? []).filter((c) => c.form || c.gap).map(({ name, form, gap, league }) => [name, { form, gap, league }]))
    const fresh = { at: Date.now(), clubs: byName(clubs), nations: byName(nations), marks }
    if (Object.keys(fresh.clubs).length < 50) throw new Error(`only ${Object.keys(fresh.clubs).length} clubs`)
    kept = fresh
    await writeAtomic(file(), kept)
  } catch (e) {
    // Again in an hour.
    kept = { at: Date.now() - MAX_AGE_MS + 3_600_000, clubs: kept?.clubs ?? {}, nations: kept?.nations ?? {}, marks: kept?.marks ?? {} }
    console.warn(`squad values: ${e instanceof Error ? e.message : e}`)
  }
}

/** Before a guide build: the values once there are none on disk yet (a first start), so that build already ranks. */
export async function squadValuesReady() {
  keys()
  if (kept!.at === 0) await loading
}

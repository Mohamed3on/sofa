// Which real fixture (lib/football.ts) a guide programme or event slot airs. A programme naming a fixture is a live match
// only when it airs that fixture from its kick-off ([fixtureVerdict]); a title the code can't read is asked of Jev once,
// after the build that met it (lib/jev-cache.ts). A competition-day ESPN couldn't be read for counts as uncovered, and its
// programmes go by the guide's own rules as before.
import { fileURLToPath } from 'node:url'
import type { TitleMatch } from './crests.js'
import { espnTeamKey, espnTeamLeagues, fixturesVersion as keptVersion, type Fixture, type Fixtures } from './football.js'
import { fixtureTeams, LEAGUE_COMP, namedCompetitions, YOUTH } from './match.js'
import { jevCache } from './jev-cache.js'

export type { Fixture, Fixtures } from './football.js'
const DAY_S = 86_400

// --- Which fixture a programme airs -----------------------------------------------------------------------

/** How long a match runs, extra time and the break in: a programme airs it live when it covers enough of this from kick-off. */
const MATCH_S = 115 * 60
/** A programme starting later than this after kick-off is a re-run (a feed joining a match late still counts). */
const LATE_S = 60 * 60
/** Kick-offs looked at for a programme: from 3 h before it starts, so a programme mid-match still finds its fixture. */
const BEFORE_S = 3 * 3600

/** Whether a programme from [start] to [stop] (s) shows [f] live: it covers half an hour of the match (or half of itself), starting by an hour in. */
export function airsLive(f: Fixture, start: number, stop: number): boolean {
  const overlap = Math.min(stop, f.kickoff + MATCH_S) - Math.max(start, f.kickoff)
  return start <= f.kickoff + LATE_S && overlap >= Math.min(30 * 60, (stop - start) / 2)
}

/**
 * What a programme is, by the fixtures: a live airing of [fixture] (several at once for a whip-around), or no live match of
 * ours — [rerun] when it names one of our fixtures but airs it at another time (a re-run or a preview); a match of a league
 * we don't follow is no match of ours but may well be live.
 */
export type Verdict = { live: true; comp: string; fixture?: Fixture } | { live: false; rerun: boolean }

const clock = (s: number) => new Date(s * 1000).toISOString().slice(11, 16)
/** Jev's answers by [title, candidate ids]: a fixture id, "several", "none", or "unsure" (only a sure choice places a title). */
const verdicts = jevCache<{ title: string; candidates: Fixture[] }, string>({
  name: 'fixture',
  file: () => process.env.FIXTURE_VERDICTS_FILE ?? fileURLToPath(new URL('../.cache/jev-fixtures.json', import.meta.url)),
  state: 'Football matches kicking off around the time a TV channel airs a programme, and the programme\'s title from the channel\'s guide.',
  question: ({ title, candidates }) => ({
    type: 'choice',
    instructions: `Which of these matches does the TV programme "${title}" show? Team names may be in another language or shortened.`,
    criteria: {
      ...Object.fromEntries(candidates.map((f) => [f.id, `${f.home.name} vs ${f.away.name}, kick-off ${clock(f.kickoff)} UTC`])),
      several: 'Several of these matches at once (a whip-around or conference)',
      none: 'None of them: another match, a show about football, or not football',
    },
  }),
  answer: (a) => a.choice ? ((a.probabilities?.[a.choice] ?? 0) >= 0.8 ? a.choice : 'unsure') : undefined,
  batch: 12,
})

/** Bumped whenever the kept fixtures or Jev's answers change, so work cached per guide is redone. */
export const fixturesVersion = () => keptVersion() + verdicts.version

/**
 * What a programme titled [title] from [start] to [stop] is, by [fx]; undefined when the fixtures can't tell (an uncovered
 * competition-day, or a title Jev hasn't been asked about yet), so the guide's own rules decide. [comp] is the competition
 * the title names, if any. Titles the code reads: both teams known means it is their fixture, or no match of ours; one known
 * team with one fixture near means that fixture. Else, when the title names our competition or one of its teams is known,
 * the fixtures near it are Jev's to choose from. A youth game is never ours.
 */
export function fixtureVerdict(
  fx: Fixtures, title: string, start: number, stop: number, comp: string | undefined, jev = verdicts.read(), teamKey = espnTeamKey,
): Verdict | undefined {
  if (YOUTH.test(title)) return { live: false, rerun: false }
  if (!fx.covered(start, comp)) return undefined
  const candidates = fx.near(start - BEFORE_S, stop, comp)
  // No fixture: a re-run when the title names our competition (none of its matches is on), else maybe another league's match.
  const of = (f: Fixture | undefined): Verdict =>
    !f ? { live: false, rerun: !!comp } : airsLive(f, start, stop) ? { live: true, comp: f.comp, fixture: f } : { live: false, rerun: true }
  const has = (f: Fixture, key: string) => f.home.key === key || f.away.key === key
  const teams = (fixtureTeams(title)?.map(teamKey) ?? []).filter((k): k is string => !!k)
  if (teams.length === 2) return of(fx.near(start - BEFORE_S, stop + BEFORE_S).find((f) => has(f, teams[0]) && has(f, teams[1])))
  // One team read: its one fixture near, or none of ours when it has none ("CSI: Miami - …", "GEO Reportage - Kroatien").
  const withTeam = teams.length ? fx.near(start - BEFORE_S, stop + BEFORE_S).filter((f) => has(f, teams[0])) : []
  if (withTeam.length === 1) return of(withTeam[0])
  if (teams.length && !withTeam.length) return of(undefined)
  if (!candidates.length || (!comp && !teams.length)) return comp ? of(undefined) : undefined
  const key = JSON.stringify([title, candidates.map((f) => f.id).sort()])
  const answer = jev[key]
  if (answer === undefined) {
    verdicts.note(key, { title, candidates })
    return undefined
  }
  if (answer === 'several') {
    const on = candidates.filter((f) => airsLive(f, start, stop))
    const comps = new Set(on.map((f) => f.comp))
    return comps.size === 1 ? { live: true, comp: on[0].comp } : { live: false, rerun: false }
  }
  if (answer === 'unsure') return undefined
  return of(candidates.find((f) => f.id === answer))
}

/**
 * The fixture an event slot's name announces, its nearest to [now] (s): "UEFA | 02 - Latvia vs Armenia 2:00pm",
 * "Live | Spanien - England | UEFA Nations League | 8K EXCLUSIVE | DE: DAZN PPV 14". "stale" when the name's match can't be
 * one of ours on now, undefined when the fixtures can't tell (the slot stays as it was). By the name's fixture:
 * - both teams known: their fixture; none from yesterday to tomorrow is stale when both play only in leagues we read
 *   (last weekend's "Live Football 09 : Manchester United vs Crystal Palace 12:45 pm");
 * - one known ("Lille v KÍ Klaksvík"): its one fixture then; none is stale when it plays only in leagues we read;
 * - neither, the name naming our competition ("Potters Tigers FC vs. Green City FC | Antigua Premier League"): stale, as
 *   ESPN lists every team of a league we read.
 * A name without a fixture that names our competition: a club's channel ("UK: LA LIGA - ALAVES") is no match slot at all
 * (stale; it stays in its 🏆 group, Live now doesn't list it); anything else ("La Dazoneta 24 Horas | LALIGA EA SPORTS")
 * is stale while the competition has no fixture from yesterday to tomorrow. A team name ESPN doesn't list never hides a slot.
 */
export function slotFixture(
  fx: Fixtures, name: string, now = Date.now() / 1000, teamKey = espnTeamKey, teamLeagues = espnTeamLeagues,
): Fixture | 'stale' | undefined {
  const near = fx.near(now - 2 * DAY_S, now + 2 * DAY_S)
  const nearest = (found: Fixture[]) => found.sort((a, b) => Math.abs(a.kickoff - now) - Math.abs(b.kickoff - now))[0]
  const onlyOurs = (team: string) => !!teamLeagues(team)?.every((l) => l in LEAGUE_COMP)
  const comp = namedCompetitions(name)[0]
  for (const part of name.split('|')) {
    const fixture = part.trim().replace(/^\d+\s*-\s*/, '').replace(/\s+\d{1,2}[:.]\d{2}\s*(?:[ap]m)?$/i, '')
    const teams = fixtureTeams(fixture)
    if (!teams) continue
    const keys = teams.map(teamKey)
    if (keys[0] && keys[1]) {
      if (keys[0] === keys[1]) continue
      const found = near.filter((f) => keys.includes(f.home.key) && keys.includes(f.away.key))
      if (found.length) return nearest(found)
      return teams.every(onlyOurs) && fx.covered(now) ? 'stale' : undefined
    }
    const i = keys.findIndex((k) => k)
    if (i >= 0) {
      const found = near.filter((f) => f.home.key === keys[i] || f.away.key === keys[i])
      if (found.length === 1) return found[0]
      return !found.length && onlyOurs(teams[i]) && fx.covered(now) ? 'stale' : undefined
    }
    return comp && fx.covered(now, comp) ? 'stale' : undefined
  }
  if (!comp) return undefined
  // A club's channel names one club after its competition: never a match slot.
  if (/\s[-–]\s[^-–|:]+$/.test(name) && /^[^|]*:/.test(name)) return 'stale'
  if (!fx.covered(now, comp)) return undefined
  return near.some((f) => f.comp === comp) ? undefined : 'stale'
}

/** A fixture's two teams as the app's crests table holds a match title's. */
export const fixtureCrests = (f: Fixture): TitleMatch =>
  ({ home: f.home.crest, away: f.away.crest, homeKey: f.home.key, awayKey: f.away.key, homeName: f.home.name, awayName: f.away.name })

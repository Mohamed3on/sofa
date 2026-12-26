// Builders for the Fire TV app's own feeds (/api/app/*). They read the same curated
// channels and guide as the TiviMate feeds, so both apps always show the same thing.
import { Database } from 'bun:sqlite'
import { chanKey, channelPicture, isAbroad, curatedGuide, replayAirings, saneFps, unxml, type Channel, type Picture } from './curation.js'
import { COMPS, couldBeLiveMatch, learnedCompetitions, sharedWords, sideWords } from './match.js'
import { VPN_HOST, type BackupConfig, type XtreamConfig } from './provider.js'
import type { TitleMatch } from './crests.js'
import { fixtureCrests, fixturesVersion, fixtureVerdict, slotFixture } from './fixtures.js'
import { medianMbps, qualityOf } from './quality.js'
import { flakyRank } from './flaky.js'
import { football as readFootball, type FixtureFacts, type Football } from './football.js'

export interface AppChannel {
  id: number
  name: string
  logo: string
  group: string
  tvgId: string
  slot: boolean
  /** The channel's own (non-🏆) group, when it is in the feed; 🏆-only channels have none. */
  home?: string
  /** Feeds of one channel share a family: home group + chanKey. */
  family: string
  /** Position in the family, best feed first (server quality order). */
  rank: number
  /** Probed video height, null when never measured (the app's step down to a lighter feed reads it). */
  h: number | null
  /** The effective picture (channelPicture), the order the server's groups use: the app ranks feeds by it instead of working one out. */
  pic: Picture
  /** Event slot whose current name reads as a fixture. */
  fixture?: true
  /** The kick-off (s) of the real fixture an event slot's name announces, and its 🏆 group: the app lists the slot as that match while it's on, and not at all otherwise. */
  kickoff?: number
  comp?: string
  badges: string[]
  /** The feed's bitrate in Mbps, measured while the app played it; absent when never measured. */
  mbps?: number
  /** The provider keeps letting this feed down (flakyRank); absent when it doesn't. */
  flaky?: true
  /** From outside the preferred regions (a hidden 🌍 bucket): Live now lists it only when its picture holds up. */
  abroad?: true
}

type ProviderRoute = { plain: string; vpn: string; user: string; pass: string }

export interface AppFeed {
  groups: string[]
  /** Each 🏆 group with a known logo ("🏆 Premier League") → its small logo for dark grounds; apps before it ignore it. */
  compLogos: Record<string, string>
  route: ProviderRoute
  /** Provider B's fronts and account, when configured; its feeds are the ids from BACKUP_ID up. */
  backup?: ProviderRoute
  /** The Real-Debrid API token (REAL_DEBRID_TOKEN), when set: the stick makes every Real-Debrid call itself. */
  realDebrid?: string
  /** The TorBox API token (TORBOX_TOKEN), when set: the stick uses TorBox instead, every call its own. */
  torbox?: string
  channels: AppChannel[]
}

const isComp = (group: string) => group.startsWith('🏆')
// The full-colour version (made for light grounds): the app sets each on the same light tile, so every logo has one weight and its own colours.
  const compLogos = Object.fromEntries(COMPS.filter((c) => c.logo).map((c) => [c.group, `https://a.espncdn.com/combiner/i?img=/i/leaguelogos/soccer/${c.logo!.replace('500-dark/', '500/')}.png&w=64&h=64`]))

function badges(streamId: number): string[] {
  const m = qualityOf(streamId)
  if (!m) return []
  const out: string[] = []
  if (m.h >= 2160) out.push('4K')
  else if (m.h >= 1080) out.push('FHD')
  const fps = saneFps(m.fps)
  if (fps >= 50) out.push(`${Math.round(fps)}fps`)
  if (m.atmos) out.push('Atmos')
  else if (m.surround) out.push('5.1')
  return out
}

export function buildAppFeed(cfg: XtreamConfig, channels: Channel[], backup?: BackupConfig, realDebrid?: string, torbox?: string, football?: FixtureFacts): AppFeed {
  const live = channels.filter((c) => !c.vodExt)
  const home = new Map<number, string>()
  for (const c of live) if (!isComp(c.group) && !home.has(c.streamId)) home.set(c.streamId, c.group)
  const familyOf = (c: Channel) => `${home.get(c.streamId) ?? c.home ?? c.group}|${chanKey(c.name)}`
  // Members in server order: home groups first (they are quality-sorted), then 🏆-only channels.
  // A 🏆 copy shares its original's streamId, so it is never counted as a backup.
  const members = new Map<string, number[]>()
  for (const c of [...live.filter((c) => !isComp(c.group)), ...live.filter((c) => isComp(c.group))]) {
    const f = familyOf(c)
    const list = members.get(f) ?? members.set(f, []).get(f)!
    if (!list.includes(c.streamId)) list.push(c.streamId)
  }
  // An event slot named for a real fixture: when it plays, and in which 🏆 group; one named for a match that can't be on
  // isn't a fixture slot at all. Once per name (🏆 copies repeat it).
  const slots = new Map<string, { fixture?: true; kickoff?: number; comp?: string }>()
  const slotMatch = (name: string) => {
    if (!slots.has(name)) {
      const f = football && slotFixture(football, name)
      slots.set(name, f === 'stale' ? {} : f ? { fixture: true, kickoff: f.kickoff, comp: compGroup.get(f.comp)! } : { fixture: true })
    }
    return slots.get(name)!
  }
  return {
    groups: [...new Set(live.map((c) => c.group))],
    compLogos,
    route: { plain: cfg.host, vpn: VPN_HOST, user: cfg.user, pass: cfg.pass },
    ...(backup && { backup: { plain: backup.host, vpn: backup.vpnHost, user: backup.user, pass: backup.pass } }),
    ...(realDebrid && { realDebrid }),
    ...(torbox && { torbox }),
    channels: live.map((c) => {
      const family = familyOf(c)
      return {
        id: c.streamId,
        name: c.name,
        logo: c.logo,
        group: c.group,
        tvgId: c.tvgId,
        slot: c.isEventSlot,
        home: home.get(c.streamId),
        family,
        rank: members.get(family)!.indexOf(c.streamId),
        h: qualityOf(c.streamId)?.h ?? null,
        pic: channelPicture(c),
        ...(c.isEventSlot && couldBeLiveMatch(c.name) ? slotMatch(c.name) : {}),
        badges: badges(c.streamId),
        mbps: medianMbps(qualityOf(c.streamId)),
        ...(flakyRank(c.streamId) && { flaky: true as const }),
        ...(isAbroad(c.home ?? c.group) && { abroad: true as const }),
      }
    }),
  }
}

/** XMLTV "20261101120000 +0200" → epoch seconds. */
const xmltvSeconds = (v: string) => {
  const m = v.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)\s*([+-]\d\d)(\d\d)/)
  return m ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${m[7]}:${m[8]}`) / 1000 : NaN
}
const ATTR = { start: /\bstart="([^"]*)"/, stop: /\bstop="([^"]*)"/, channel: /\bchannel="([^"]*)"/ }

/** Search form of a title: lowercased, accents stripped ("Bayern München" → "bayern munchen"). */
export const searchNorm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

const descrWords = (s: string) => searchNorm(s).match(/[\p{L}\p{N}]+/gu) ?? []
/**
 * A guide description as one paragraph. Some feeds send line breaks as the text "\r\n", and beIN's
 * match rows repeat the row ("Arsenal vs Hull City", "At 7-11-2026, MECCA 18:00, GMT 15:00",
 * "Premier League", "Season 2026/2027", "Emirates Stadium Stadium", "."): a line whose every word the
 * title already says, or that is the fixture or its kick-off time, is dropped, and a doubled last word made single.
 */
export function guideDescr(title: string, raw: string): string {
  const said = new Set([...descrWords(title), 'season', 'at'])
  return raw.replace(/\\[rn]/g, '\n').split(/\s*\n\s*/)
    .filter((l) => !/\bGMT \d|^[^.]+ vs [^.]+$/.test(l) && !descrWords(l).every((w) => said.has(w)))
    .map((l) => l.trim().replace(/(?<!\p{L})(\p{L}+) \1$/u, '$1'))
    .reduce((p, l) => (p ? `${p}${/[.!?:]$/.test(p) ? ' ' : ' · '}${l}` : l), '')
}

/**
 * The app's guide as a gzip SQLite file, parsed from the same XMLTV TiviMate gets so it
 * carries the same corrections. Rows flag name-as-title filler (synthetic) and titles
 * that could be a live match, and name the 🏆 group of the competition a live match
 * belongs to (comp, by the same rules as the 🏆 groups); programmes that ended over 2h
 * ago are dropped. With [crests], a crests table gives each such match title's two crests
 * (home, away, either null), for the app's match rows, and its teams' keys (/api/app/matches files
 * live scores under "home_key|away_key") and short names; an app before it never reads the table,
 * and one before the keys reads only the first three columns; its worth, the match's [Football.worth], ranks Live now.
 * [values] (team key → squad value, € millions) is the team_values table; an app before it never reads it. [marks] add each club's form and points
 * gaps (in its league, and in its Champions League or Europa League league phase) to its row, which the app shows as badges; an app before them reads only the first two columns.
 */
const compGroup = new Map(COMPS.map((c) => [c.key, c.group]))

/**
 * Every programme of [xmltv] with the competition key of the live 🏆 match it is (comps, aligned with
 * rows; undefined for anything else), by the rules the 🏆 groups and the app's guide share. Programmes
 * that ended over 2h before [now] are tagged only from their own title (they still tell re-runs apart).
 * With [football], the real fixtures decide whatever they can (verdicts, aligned with rows).
 */
export function guideCompetitions(channels: Channel[], xmltv: string, now = Date.now(), football?: FixtureFacts) {
  // Name-as-title filler: ours (slots, uncovered channels) and the provider's own 2-hour blocks
  // named for the channel ("IT: DAZN DIRETTA GOL EUROPA LEAGUE" all day), never a programme.
  const filler = new Set(channels.map((c) => `${c.tvgId}\n${c.name.toLowerCase()}`))
  const cutoff = now / 1000 - 2 * 3600
  // Every programme first, the ones already over too: a re-run is told by the airings before it.
  const rows = [...xmltv.matchAll(/<programme\b([^>]*)>([\s\S]*?)<\/programme>/g)].map((m) => {
    const attr = (k: keyof typeof ATTR) => unxml(m[1].match(ATTR[k])?.[1] ?? '')
    const tvgId = attr('channel')
    const title = unxml(m[2].match(/<title\b[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? '').trim()
    const descr = guideDescr(title, unxml(m[2].match(/<desc\b[^>]*>([\s\S]*?)<\/desc>/)?.[1] ?? ''))
    return { tvgId, title, descr, start: xmltvSeconds(attr('start')), stop: xmltvSeconds(attr('stop')), synthetic: filler.has(`${tvgId}\n${title.toLowerCase()}`) }
  })
  const replays = replayAirings(rows.map((r) => (r.synthetic ? { ...r, title: '' } : r)), new Date(now))
  // A re-run is no live match, and no 🏆 group's either (Live now lists those).
  const comps = rows.map((r, i) => (r.synthetic || replays.has(i) ? undefined : learnedCompetitions(r.title)[0]))
  // A match titled without its competition ("AEK Atene - Real Madrid") takes the one other channels
  // name for it: of the tagged airings starting within 90 min, those sharing the most team words, at
  // least two ("aek", "madrid"; a LaLiga re-run's lone "madrid" is not enough), if they agree. Words
  // compare in any spelling (sameWord: beIN France's "Barcelonne"), and only the fixture's own teams count
  // where the title names them (sideWords).
  const words = rows.map((r) => sideWords(r.title))
  // Tagged airings by each word's first three letters, the most any two spellings of a word share.
  const taggedByStem = new Map<string, Set<number>>()
  comps.forEach((c, j) => c && words[j].forEach((w) => { const s = w.slice(0, 3); (taggedByStem.get(s) ?? taggedByStem.set(s, new Set()).get(s)!).add(j) }))
  rows.forEach((r, i) => {
    if (comps[i] || r.synthetic || replays.has(i) || !(r.stop > cutoff) || !couldBeLiveMatch(r.title)) return
    const shared = new Map<number, number>()
    for (const w of words[i]) for (const j of taggedByStem.get(w.slice(0, 3)) ?? []) if (!shared.has(j) && Math.abs(rows[j].start - r.start) <= 5400) shared.set(j, sharedWords(words[i], words[j]))
    const most = Math.max(0, ...shared.values())
    const found = new Set([...shared].filter(([, n]) => n === most).map(([j]) => comps[j]))
    if (most >= 2 && found.size === 1) comps[i] = [...found][0]
  })
  // The fixtures decide where they can (lib/fixtures.ts): a programme is a live match of ours only when it airs a real
  // fixture from its kick-off, and one naming a fixture at another time is a re-run. What they can't tell (an uncovered
  // day, a title Jev hasn't placed yet) keeps the guide's own rules above.
  const verdicts = rows.map((r, i) =>
    football && !r.synthetic && r.stop > cutoff && couldBeLiveMatch(r.title) ? fixtureVerdict(football, r.title, r.start, r.stop, comps[i] ?? learnedCompetitions(r.title)[0]) : undefined)
  verdicts.forEach((v, i) => {
    if (!v) return
    comps[i] = v.live ? v.comp : undefined
    if (v.live) replays.delete(i)
    else if (v.rerun) replays.add(i)
  })
  return { rows, replays, comps, cutoff, verdicts }
}

/** Each channel's 🏆 competitions from [now] on (tvg-id -> competition key -> soonest start, s), from the guide. */
export function upcomingCompetitions(channels: Channel[], xmltv: string, now = Date.now(), football?: FixtureFacts): Map<string, Map<string, number>> {
  const { rows, comps } = guideCompetitions(channels, xmltv, now, football)
  const out = new Map<string, Map<string, number>>()
  rows.forEach((r, i) => {
    const k = comps[i]
    if (!k || !(r.stop > now / 1000)) return
    const m = out.get(r.tvgId) ?? out.set(r.tvgId, new Map()).get(r.tvgId)!
    m.set(k, Math.min(m.get(k) ?? Infinity, r.start))
  })
  return out
}

// Worked out once per built guide: the playlist and the app's channel list both want it, and each pass parses all ~18 MB.
let upcomingOf: { xml: string; fixtures: number; upcoming: Map<string, Map<string, number>> } | undefined

/** [upcomingCompetitions] of the current guide, for withCompetitionGroups; none (groups by name only) if it fails. */
export async function guideUpcoming(): Promise<Map<string, Map<string, number>>> {
  try {
    // The guide first: building one takes seconds, and fixtures read meanwhile must be in the football data it is worked out with.
    const { channels, xml } = await curatedGuide()
    const fb = await readFootball()
    if (upcomingOf?.xml !== xml || upcomingOf.fixtures !== fixturesVersion()) {
      upcomingOf = { xml, fixtures: fixturesVersion(), upcoming: upcomingCompetitions(channels, xml, Date.now(), fb) }
    }
    return upcomingOf.upcoming
  } catch {
    return new Map()
  }
}

export function buildAppGuide(channels: Channel[], xmltv: string, now = Date.now(), crests?: (title: string, onNow: boolean) => TitleMatch | null, football?: Football): Uint8Array {
  const db = new Database(':memory:')
  db.run(`CREATE TABLE programmes (tvg_id TEXT NOT NULL, start INTEGER NOT NULL, stop INTEGER NOT NULL,
    title TEXT NOT NULL, norm TEXT NOT NULL, descr TEXT NOT NULL, synthetic INTEGER NOT NULL, match INTEGER NOT NULL, comp TEXT)`)
  const insert = db.prepare('INSERT INTO programmes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const { rows, replays, comps, cutoff, verdicts } = guideCompetitions(channels, xmltv, now, football)
  db.run('CREATE TABLE crests (title TEXT PRIMARY KEY, home TEXT, away TEXT, home_key TEXT, away_key TEXT, home_name TEXT, away_name TEXT, worth REAL)')
  const crest = db.prepare('INSERT OR IGNORE INTO crests VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  const worth = (m: { homeKey?: string | null; awayKey?: string | null }, comp?: string) => football && m.homeKey && m.awayKey ? football.worth(m.homeKey, m.awayKey, comp) : null
  db.transaction(() => {
    rows.forEach((r, i) => {
      if (!(r.stop > cutoff) || r.stop <= r.start) return // gone, or a zero-length entry that never airs
      const rerun = replays.has(i)
      const comp = comps[i]
      const match = !rerun && couldBeLiveMatch(r.title)
      insert.run(r.tvgId, r.start, r.stop, r.title, searchNorm(r.title), r.descr,
        r.synthetic ? 1 : 0, match ? 1 : 0, comp ? compGroup.get(comp)! : null)
      // A programme placed on a fixture takes its teams (ESPN's keys, so every language's title of it is one match in the app).
      const v = verdicts[i]
      const fixture = v?.live ? v.fixture : undefined
      const found = comp && match ? (fixture ? fixtureCrests(fixture) : crests?.(r.title, r.start <= now && r.stop > now)) : null
      if (found) crest.run(r.title, found.home, found.away, found.homeKey, found.awayKey, found.homeName, found.awayName, worth(found, comp))
    })
  })()
  // An event slot named for a real fixture: its name's crests and team keys, so the app takes it for that match.
  if (football) for (const c of channels) {
    const f = c.isEventSlot && couldBeLiveMatch(c.name) ? slotFixture(football, c.name, now / 1000) : undefined
    if (f && f !== 'stale') { const m = fixtureCrests(f); crest.run(c.name, m.home, m.away, m.homeKey, m.awayKey, m.homeName, m.awayName, worth(m, f.comp)) }
  }
  db.run('CREATE TABLE team_values (key TEXT PRIMARY KEY, value REAL NOT NULL, form TEXT, gap REAL, league TEXT, cup_gap REAL, cup TEXT)')
  const value = db.prepare('INSERT INTO team_values VALUES (?, ?, ?, ?, ?, ?, ?)')
  db.transaction(() => {
    for (const [k, v] of Object.entries(football?.values ?? {})) { const m = football!.marks[k]; value.run(k, v, m?.form ?? null, m?.gap ?? null, m?.league ?? null, m?.cupGap ?? null, m?.cup ?? null) }
  })()
  db.run('CREATE INDEX programmes_channel ON programmes (tvg_id, start)')
  db.run('CREATE INDEX programmes_start ON programmes (start)')
  // The ~900 of 70,000 rows that name a 🏆 match: without it the app reads the whole 20 MB file for them each time it opens the guide.
  db.run('CREATE INDEX programmes_comp ON programmes (start, title, comp) WHERE comp IS NOT NULL')
  const file = db.serialize()
  db.close()
  return Bun.gzipSync(file)
}

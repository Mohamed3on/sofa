import { beforeEach, expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadHistory, type Kept } from './history.js'
import { pendingLogs } from './letterboxd-log.js'
import { watchMarks, type TraktWrites } from './watch-marks.js'

const none: Kept = { at: 0, trakt: 'on', letterboxd: 'on', lb: [], movies: [], eps: [], shows: {}, hidden: [], watchlist: [] }
let calls: unknown[][] = []
const trakt: TraktWrites = {
  mark: async (...a) => (calls.push(['mark', ...a]), 'ok'),
  logPlay: async (...a) => (calls.push(['play', ...a]), 'ok'),
  setWatchlist: async (...a) => (calls.push(['watchlist', ...a]), 'ok'),
}
// A show with a special and two seasons.
const marks = watchMarks({
  trakt,
  show: async () => ({ seasons: [0, 1, 2], episodes: [[0, 1], [1, 1], [1, 2], [2, 1]].map(([season, episode]) => ({ season, episode })) }),
  runtime: async () => 42,
})

beforeEach(() => {
  calls = []
  const dir = mkdtempSync(join(tmpdir(), 'marks-'))
  process.env.HISTORY_FILE = join(dir, 'history.json')
  process.env.LETTERBOXD_LOG_FILE = join(dir, 'letterboxd.json')
  writeFileSync(process.env.HISTORY_FILE, JSON.stringify({ ...none, eps: ['tv:7:s1e1'], movies: ['movie:2'] }))
})

test('a film marked watched and rated reaches Trakt, the kept history and the Letterboxd queue', async () => {
  expect(await marks.mark('movie:1', { watched: true, rating: 8 })).toBe('ok')
  expect(calls).toEqual([['mark', 'movie:1', { watched: true, rating: 8 }, undefined]])
  const h = (await loadHistory())!
  expect(h.movies).toEqual(['movie:1', 'movie:2'])
  expect(h.rated).toEqual({ 'movie:1': 8 })
  expect(pendingLogs()).toMatchObject([{ tmdb: 1, log: true, rating: 8 }])
})

test('a whole show covers its aired episodes but not its specials; one episode only itself', async () => {
  await marks.mark('tv:7', { watched: true })
  expect(calls).toEqual([['mark', 'tv:7', { watched: true }, [0, 1, 2]]])
  expect((await loadHistory())!.eps.sort()).toEqual(['tv:7:s1e1', 'tv:7:s1e2', 'tv:7:s2e1'])

  await marks.mark('tv:7:s1e2', { watched: false })
  expect((await loadHistory())!.eps.sort()).toEqual(['tv:7:s1e1', 'tv:7:s2e1'])
  expect(pendingLogs()).toEqual([]) // Letterboxd logs films only
})

test('an unmarked film leaves the history; a refused Trakt write changes nothing', async () => {
  expect(await marks.mark('movie:2', { watched: false })).toBe('ok')
  expect((await loadHistory())!.movies).toEqual([])

  const off = watchMarks({ trakt: { ...trakt, mark: async () => 'off' }, show: async () => null, runtime: async () => 0 })
  expect(await off.mark('movie:3', { watched: true })).toBe('off')
  expect((await loadHistory())!.movies).toEqual([])
  expect(pendingLogs()).toEqual([])
})

test('a finished play shows in the kept history straight away', async () => {
  const at = Date.now() - 60_000
  expect(await marks.played('tv:7:s2e1', at)).toBe('ok')
  expect(await marks.played('movie:5', at)).toBe('ok')
  expect(calls).toEqual([['play', 'tv:7:s2e1', at], ['play', 'movie:5', at]])
  const h = (await loadHistory())!
  expect(h.eps).toContain('tv:7:s2e1')
  expect(h.movies).toContain('movie:5')
  expect(pendingLogs()).toMatchObject([{ tmdb: 5, log: true, at }])
})

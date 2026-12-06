import { afterEach, beforeEach, describe, expect, setSystemTime, spyOn, test } from 'bun:test'
import { buildAppFeed, buildAppGuide, guideDescr } from './app-feed.js'
import { buildM3U, forgetBuiltGuide, type Channel } from './curation.js'
import { lineup } from './lineup.js'
import { BACKUP_ID, useProviderFetch, type BackupConfig } from './provider.js'
import { Database } from 'bun:sqlite'
import { rm } from 'node:fs/promises'
import { guide as guideRoute } from '../api/app.js'
import epg from '../api/epg.js'
import { handle } from '../server.js'

const cfg = { host: 'http://plain.example', user: 'u', pass: 'p' }
const UK = '🏴 Sky Sports & UK Sports'
const ch = (streamId: number, name: string, tvgId: string, extra: Partial<Channel> = {}): Channel =>
  ({ streamId, name, logo: '', tvgId, group: UK, isEventSlot: false, q: 4, ...extra })
const byId = (feed: ReturnType<typeof buildAppFeed>, id: number) => feed.channels.filter((c) => c.id === id)
/** The lineup of [curated] (and B's spares), its 🏆 groups by name and category. */
const listed = async (curated: Channel[], backup?: BackupConfig) =>
  (await lineup({ curated: async () => curated, backup, upcoming: async () => new Map() })).channels

describe('app channel feed', () => {
  test('a 🏆 copy shares its streamId and points home to the original group', async () => {
    const grouped = await listed([ch(900001, 'UK: SKY SPORTS PREMIER LEAGUE HD', 'test.home', { comps: ['pl'] })])
    const feed = buildAppFeed(cfg, grouped)
    const rows = byId(feed, 900001)
    expect(rows.map((r) => r.group)).toEqual(['🏆 Premier League', UK])
    expect(rows.every((r) => r.home === UK)).toBe(true)
    expect(rows[0].family).toBe(rows[1].family)
    expect(feed.groups).toEqual(['🏆 Premier League', UK])
  })

  test('a Premier League abroad channel appears only in its 🏆 group, with no home group', async () => {
    const abroad = ch(900002, 'NZ: SKY SPORT PREMIER LEAGUE', 'test.nz', { group: '🌍 Premier League abroad', comps: ['pl'] })
    const feed = buildAppFeed(cfg, await listed([abroad]))
    const rows = byId(feed, 900002)
    expect(rows.map((r) => r.group)).toEqual(['🏆 Premier League'])
    expect(rows[0].home).toBeUndefined()
  })

  test('channels named alike in two countries are two families, both abroad', async () => {
    const feed = buildAppFeed(cfg, await listed([
      ch(900003, 'PLAY+: CANAL+ SPORT ᴿᴬᵂ', 'test.pl', { group: '🌍 PL', comps: ['ucl'] }),
      ch(900004, 'SKY: CANAL+ SPORT ᴿᴬᵂ', 'test.cz', { group: '🌍 CZ', comps: ['ucl'] }),
    ]))
    const [pl, cz] = [byId(feed, 900003), byId(feed, 900004)]
    expect(feed.groups).toEqual(['🏆 Champions League'])
    expect(pl[0].family).not.toBe(cz[0].family)
    expect([pl[0].abroad, cz[0].abroad]).toEqual([true, true])
  })

  test('feeds of one channel share a family, ranked in server order; a mislabelled id stays out', () => {
    const feed = buildAppFeed(cfg, [
      ch(1, 'VIP: TNT SPORTS 1 RAW', 'TNTSport1.uk'),
      ch(2, 'NOW: TNT SPORT 1 HD', 'tntsports1.uk', { q: 3 }),
      ch(3, 'UK: SKY SPORTS NEWS HD', 'SkySportsNews.uk'),
      ch(4, 'UK: SKY SPORTS MAIN EVENT HD', 'SkySportsNews.uk'),
    ])
    const [tnt1, tnt2, news, mainEvent] = [1, 2, 3, 4].map((id) => byId(feed, id)[0])
    expect(tnt1.family).toBe(tnt2.family)
    expect([tnt1.rank, tnt2.rank]).toEqual([0, 1])
    expect(mainEvent.family).not.toBe(news.family)
    expect(tnt2.pic.q).toBe(3)
  })

  test("the backup provider's copy joins its channel's family last, on its own front and account", async () => {
    const backup = { host: 'http://b.example', vpnHost: 'http://bvpn.example', user: 'bu', pass: 'bp' }
    const restore = useProviderFetch(async (url) => {
      const action = new URL(url).searchParams.get('action')
      if (action === 'get_live_categories') return Response.json([{ category_id: '7', category_name: 'UK| SPORTS' }, { category_id: '8', category_name: 'UK| PPV EVENTS' }])
      return Response.json([
        { stream_id: 50, name: 'UK: TNT SPORTS 1 FHD', category_id: '7' },
        { stream_id: 51, name: 'UK: TNT SPORTS 1 HD', category_id: '7' }, // a lower tier of the same channel
        { stream_id: 52, name: 'UK: SKY SPORTS F1 HD', category_id: '7' }, // not in A's list
        { stream_id: 53, name: 'UK: TNT SPORTS 1', category_id: '8' }, // an event slot
      ])
    })
    try {
      const merged = await listed([ch(1, 'VIP: TNT SPORTS 1 RAW', 'TNTSport1.uk'), ch(2, 'NOW: TNT SPORT 1 HD', 'tntsports1.uk', { q: 3 }), ch(3, 'UK: SKY SPORTS NEWS HD', 'SkySportsNews.uk')], backup)
      expect(merged.map((c) => c.streamId)).toEqual([1, 2, BACKUP_ID + 50, 3])
      const feed = buildAppFeed(cfg, merged, backup)
      const b = byId(feed, BACKUP_ID + 50)[0]
      expect([b.family, b.rank, b.tvgId, b.group]).toEqual([byId(feed, 1)[0].family, 2, 'tntsports1.uk', UK])
      expect(feed.backup).toEqual({ plain: 'http://b.example', vpn: 'http://bvpn.example', user: 'bu', pass: 'bp' })
      expect(buildM3U(cfg, merged, [], backup).split('\n')[6]).toBe('http://b.example/live/bu/bp/50.ts')
    } finally {
      restore()
    }
  })

  test('the playlist lists each channel with its guide id, name, logo and group, streamed from the account\'s host', () => {
    const m3u = buildM3U(cfg, [ch(1, 'UK: A', 'a.uk')], ['http://e'])
    expect(m3u).toBe(
      '#EXTM3U url-tvg="http://e"\n#EXTINF:-1 tvg-id="a.uk" tvg-name="UK: A" tvg-logo="" group-title="🏴 Sky Sports & UK Sports",UK: A\n' +
        'http://plain.example/live/u/p/1.ts\n',
    )
  })
})

// A fixed provider: a PPV slot, a channel with real programmes, and an uncovered one.
const NOW = new Date('2026-11-01T12:30:00Z')
const stamp = (h: number) => {
  const d = new Date(NOW.getTime() + h * 3600_000)
  return d.toISOString().replace(/[-:T]/g, '').replace(/\.\d+Z$/, '') + ' +0000'
}
const prog = (id: string, from: number, to: number, title: string) =>
  `<programme start="${stamp(from)}" stop="${stamp(to)}" channel="${id}"><title>${title}</title><desc>d</desc></programme>`
const PROVIDER_XML = `<tv>${[
  prog('a.uk', -4, -3, 'Old News'),
  prog('a.uk', -2, -1, 'Recent News'),
  prog('a.uk', -0.5, 1.5, 'Bayern München v Arsenal'),
  prog('a.uk', 1.5, 2.5, 'Sky Sports News'),
].join('')}</tv>`
function stubProvider() {
  Object.assign(process.env, { XTREAM_HOST: 'http://plain.example', XTREAM_USER: 'u', XTREAM_PASS: 'p', PLAYLIST_TOKEN: 'tv', EPG_URLS: '' })
  // the TV listings sites have nothing to say
  const outside = spyOn(globalThis, 'fetch').mockImplementation((async () => new Response('', { status: 404 })) as unknown as typeof fetch)
  const restore = useProviderFetch(async (url) => {
    if (url.includes('xmltv.php')) return new Response(PROVIDER_XML)
    const action = new URL(url).searchParams.get('action')
    if (action === 'get_live_categories')
      return Response.json([{ category_id: '9001', category_name: 'UK| PREMIER LEAGUE' }, { category_id: '9002', category_name: 'UK| PREMIER LEAGUE PPV' }])
    if (action === 'get_live_streams')
      return Response.json([
        { stream_id: 1, name: 'UK: SKY SPORTS MAIN EVENT FHD', epg_channel_id: 'a.uk', category_id: '9001' },
        { stream_id: 2, name: 'UK: SKY SPORTS ACTION FHD', epg_channel_id: 'b.uk', category_id: '9001' },
        { stream_id: 3, name: 'UK PPV 1: Arsenal v Chelsea', epg_channel_id: null, category_id: '9002' },
      ])
    return Response.json([])
  })
  return () => { restore(); outside.mockRestore() }
}

describe('guide', () => {
  const env = { ...process.env }
  let unstub = () => {}
  beforeEach(() => {
    setSystemTime(NOW)
    unstub = stubProvider()
    forgetBuiltGuide()
  })
  afterEach(() => {
    unstub()
    setSystemTime()
    process.env = { ...env }
  })

  test('/api/epg XML for a fixed provider is unchanged', async () => {
    const res = await epg()
    expect(res.status).toBe(200)
    expect(await res.text()).toMatchSnapshot()
  })

  test("/api/app/guide is kept at the edge under its token, with no CORS", async () => {
    process.env.APP_TOKENS = "app"
    const res = await handle(new Request("http://localhost/api/app/guide?t=app"))
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=900")
    expect(res.headers.get("access-control-allow-origin")).toBeNull()
  })

  test("/api/app/guide is a gzip SQLite file of the same guide, flagged for the app", async () => {
    process.env.APP_TOKENS = "app"
    const res = await guideRoute()
    const db = Database.deserialize(Bun.gunzipSync(new Uint8Array(await res.arrayBuffer())))
    type Row = { tvg_id: string; start: number; stop: number; title: string; norm: string; descr: string; synthetic: number; match: number }
    const rows = db.query("SELECT * FROM programmes ORDER BY tvg_id, start").all() as Row[]
    const of = (id: string) => rows.filter((r) => r.tvg_id === id)
    const titled = (t: string) => rows.find((r) => r.title === t)
    // PPV slot: 25 hourly name-as-title rows
    expect(of("ppv.3").length).toBe(25)
    expect(of("ppv.3").every((r) => r.synthetic === 1 && r.match === 1)).toBe(true)
    // uncovered regular channel gets name-as-title rows, flagged synthetic
    expect(of("b.uk").length).toBeGreaterThan(0)
    expect(of("b.uk").every((r) => r.synthetic === 1)).toBe(true)
    // real programmes
    expect(of("a.uk").every((r) => r.synthetic === 0)).toBe(true)
    expect(titled("Bayern München v Arsenal")).toMatchObject({ norm: "bayern munchen v arsenal", match: 1, synthetic: 0 })
    expect(titled("Sky Sports News")?.match).toBe(0)
    expect(titled("Bayern München v Arsenal")!.start).toBe(NOW.getTime() / 1000 - 1800)
    // a live match names its competition's 🏆 group; other titles name none
    // …and a fixture titled without one takes it from another channel's airing of the same match
    const appGuide = Database.deserialize(Bun.gunzipSync(buildAppGuide([], `<programme start="${stamp(0)}" stop="${stamp(2)}" channel="x"><title>Live Serie A: Juventus v Napoli</title></programme>` +
      `<programme start="${stamp(0)}" stop="${stamp(2)}" channel="y"><title>Juventus - SSC Napoli</title></programme>` +
      `<programme start="${stamp(0)}" stop="${stamp(2)}" channel="z"><title>Ajax - Feyenoord</title></programme>` +
      `<programme start="${stamp(0)}" stop="${stamp(2)}" channel="v"><title>Atletico Madrid vs Barcelona - Spanish LaLiga</title></programme>` +
      `<programme start="${stamp(0)}" stop="${stamp(2)}" channel="w"><title>Atlético Madrid vs Barcelonne - Liga - FOOTBALL</title></programme>` +
      // Polish titles all wrap the fixture in "Piłka nożna: … - mecz:" (football … match): those words make no match the same.
      `<programme start="${stamp(0)}" stop="${stamp(2)}" channel="p1"><title>Piłka nożna: Bundesliga - mecz: Union Berlin - Bayern Monachium</title></programme>` +
      `<programme start="${stamp(0)}" stop="${stamp(2)}" channel="p2"><title>Piłka nożna: Mecz towarzyski - mecz: Polska - Holandia</title></programme>` +
      `<programme start="${stamp(3)}" stop="${stamp(5)}" channel="p3"><title>Piłka nożna: Liga Narodów - mecz: Francja - Turcja</title></programme>` + PROVIDER_XML)))
    expect(appGuide.query("SELECT title, comp FROM programmes WHERE comp IS NOT NULL ORDER BY tvg_id").all()).toEqual([
      { title: "Piłka nożna: Bundesliga - mecz: Union Berlin - Bayern Monachium", comp: "🏆 Bundesliga" },
      { title: "Piłka nożna: Liga Narodów - mecz: Francja - Turcja", comp: "🏆 Nations League" },
      { title: "Atletico Madrid vs Barcelona - Spanish LaLiga", comp: "🏆 La Liga" },
      // …in another language too
      { title: "Atlético Madrid vs Barcelonne - Liga - FOOTBALL", comp: "🏆 La Liga" },
      { title: "Live Serie A: Juventus v Napoli", comp: "🏆 Serie A" },
      { title: "Juventus - SSC Napoli", comp: "🏆 Serie A" },
    ])
    // ended 1h ago stays, ended 3h ago is dropped
    expect(titled("Recent News")).toBeDefined()
    expect(titled("Old News")).toBeUndefined()
  })

  test('a description reads as one paragraph without what the row already says', () => {
    expect(guideDescr('Arsenal vs Hull City - English Premier League 2026/2027 - Week 10',
      String.raw`Arsenal vs Hull City\r\nAt 7-11-2026, MECCA 18:00, GMT 15:00\r\nPremier League\r\nSeason 2026/2027\r\nEmirates Stadium Stadium\r\n.`)).toBe('Emirates Stadium')
    expect(guideDescr('NBA Action', String.raw`Weekly segments \r\n\r\nInside the League.\r\nCaptain Jon Jon sails`))
      .toBe('Weekly segments · Inside the League. Captain Jon Jon sails')
  })
})

describe('app distribution routes', () => {
  const env = { ...process.env }
  const dir = `${import.meta.dir}/../.cache/test-app-dir`
  beforeEach(async () => {
    process.env.APP_TOKENS = 'app'
    process.env.APP_DIR = dir
    await rm(dir, { recursive: true, force: true })
  })
  afterEach(async () => {
    process.env = { ...env }
    await rm(dir, { recursive: true, force: true })
  })
  const get = (path: string) => handle(new Request(`http://localhost${path}`))

  test('with the token and no files, both are 404', async () => {
    for (const p of ['/api/app/version?t=app', '/api/app/apk?t=app']) expect((await get(p)).status).toBe(404)
  })

  test('version.json and the APK are served verbatim, never cached', async () => {
    const manifest = '{"versionCode":42,"versionName":"1.42","sha256":"ab"}'
    await Bun.write(`${dir}/version.json`, manifest)
    await Bun.write(`${dir}/app.apk`, 'PK-apk-bytes')
    const v = await get('/api/app/version?t=app')
    expect([v.status, await v.text(), v.headers.get('cache-control')]).toEqual([200, manifest, 'no-store'])
    const apk = await get('/api/app/apk?t=app')
    expect([apk.status, await apk.text(), apk.headers.get('cache-control')]).toEqual([200, 'PK-apk-bytes', 'no-store'])
    expect(apk.headers.get('access-control-allow-origin')).toBeNull()
    // bypasses server.ts's cache: a new build is served at once
    await Bun.write(`${dir}/version.json`, '{"versionCode":43}')
    expect(await (await get('/api/app/version?t=app')).text()).toBe('{"versionCode":43}')
  })
})

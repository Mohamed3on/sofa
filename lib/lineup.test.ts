import { describe, expect, test } from 'bun:test'
import type { Channel } from './curation.js'
import { lineup } from './lineup.js'

const UK = '🏴 Sky Sports & UK Sports'
const ch = (streamId: number, name: string, tvgId: string, extra: Partial<Channel> = {}): Channel =>
  ({ streamId, name, logo: '', tvgId, group: UK, isEventSlot: false, q: 4, ...extra })

describe('the channel lineup', () => {
  test('🏆 groups lead, from names and from the guide\'s coming matches; abroad channels only there; built from the curated list', async () => {
    const tnt = ch(1, 'UK: TNT SPORTS 1 HD', 'tnt1.uk') // a 24/7 channel: its guide says what it carries
    const news = ch(2, 'UK: SKY SPORTS NEWS HD', 'news.uk')
    const nz = ch(3, 'NZ: SKY SPORT PREMIER LEAGUE', 'pl.nz', { group: '🌍 Premier League abroad', comps: ['pl'] })
    const { curated, channels } = await lineup({
      curated: async () => [tnt, news, nz],
      upcoming: async () => new Map([['tnt1.uk', new Map([['ucl', 0]])]]),
    })
    expect(curated).toEqual([tnt, news, nz])
    expect(channels.map((c) => [c.streamId, c.group])).toEqual([
      [3, '🏆 Premier League'], [1, '🏆 Champions League'], [1, UK], [2, UK],
    ])
  })
})

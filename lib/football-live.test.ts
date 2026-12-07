import { describe, expect, test } from 'bun:test'
import { scoreOf, type EspnEvent } from './football.js'

const now = Date.parse('2026-11-08T17:00:00Z')
const event = (state: string, extra: Partial<EspnEvent['status']['type']> = {}, clock = "67'", date = '2026-11-08T16:30Z'): EspnEvent => ({
  id: '1',
  date,
  status: { displayClock: clock, type: { state, ...extra } },
  competitions: [{ competitors: [
    { homeAway: 'away', score: '4', team: { displayName: 'Aston Villa', shortDisplayName: 'Aston Villa' } },
    { homeAway: 'home', score: '3', team: { displayName: 'Manchester United', shortDisplayName: 'Man Utd' } },
  ] }],
})

describe('scoreOf', () => {
  test('files a match under home|away keys, as the guide names its teams', () => {
    expect(scoreOf(event('in'), now)).toEqual(['manchester united|aston villa', { hs: 3, as: 4, state: 'in', clock: "67'" }])
  })
  test('half time, full time and kick-off in Berlin time', () => {
    expect(scoreOf(event('in', { name: 'STATUS_HALFTIME' }, "45'+3'"), now)?.[1].clock).toBe('HT')
    expect(scoreOf(event('post', { completed: true, shortDetail: 'FT' }, "90'+6'"), now)?.[1].clock).toBe('FT')
    expect(scoreOf(event('pre', {}, "0'", '2026-11-08T20:00Z'), now)?.[1]).toEqual({ hs: 3, as: 4, state: 'pre', clock: '21:00' })
  })
  test('postponed matches and other days are left out', () => {
    expect(scoreOf(event('post', { completed: false, shortDetail: 'Postponed' }), now)).toBeNull()
    expect(scoreOf(event('pre', {}, "0'", '2026-11-11T20:00Z'), now)).toBeNull()
  })
})

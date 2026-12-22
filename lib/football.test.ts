import { expect, test } from 'bun:test'
import { bigTeamEvents, createFootball, espnTeams, type EspnEvent, type EspnTeam, type Squads } from './football.js'

const team = (displayName: string, more: Partial<EspnTeam> = {}): EspnTeam => ({ displayName, logos: [{ href: `https://a.espncdn.com/i/teamlogos/soccer/500/${displayName.length}.png` }], ...more })
const LISTS = espnTeams([
  ['fra.1', [team('Lyon'), team('Marseille')]],
  ['esp.1', [team('Barcelona'), team('Espanyol'), team('Real Betis')]],
  ['fifa.world', [team('Guinea'), team('Spain')]],
])
const SQUADS: Squads = {
  clubs: { 'Olympique Lyon': 400, 'Olympique Marseille': 300, 'FC Barcelona': 900, 'RCD Espanyol Barcelona': 100, 'Real Betis Balompié': 250, 'Le Havre AC': 60 },
  nations: { Guinea: 150, 'Papua New Guinea': 5, Spain: 1200 },
  marks: { 'Olympique Lyon': { form: 'top', gap: 9, cupGap: -3, cup: 'Europa League' }, 'Le Havre AC': { form: 'bottom', gap: -12 } },
}

test('a cold start waits for the team lists before keying Transfermarkt names; names ESPN knows claim their keys first', async () => {
  // The squad values arrive first, the team lists later: keyed without them "Olympique Lyon" was its own team.
  const football = createFootball(() => Bun.sleep(20).then(() => LISTS), async () => SQUADS)
  const fb = await football()
  expect(fb.values).toEqual({
    lyon: 400, marseille: 300, barcelona: 900, espanyol: 100, 'real betis': 250, 'le havre': 60,
    guinea: 150, 'papua new guinea': 5, spain: 1200, // a nation by its name only: Papua New Guinea is no Guinea
  })
  expect(fb.marks).toEqual({ lyon: { form: 'top', gap: 9, cupGap: -3, cup: 'Europa League' }, 'le havre': { form: 'bottom', gap: -12 } })
  expect(fb.teamKey('Spagna')).toBe('spain')
  expect((await football()).values).toBe(fb.values) // the same sources answer the same keys, not built again
})

test('a match is worth both squads, raised by the sides\' points gaps and form, at most by half', async () => {
  const fb = await createFootball(async () => LISTS, async () => SQUADS)()
  expect(fb.worth('barcelona', 'espanyol')).toBe(1000)
  // ▲9 and top form: 9 × 2% + 20%
  expect(fb.worth('lyon', 'marseille')).toBeCloseTo(700 * 1.38)
  // ▲9 top v ▼12 bottom: 21 × 2% + 20% + 10% is past the cap
  expect(fb.worth('lyon', 'le havre')).toBe(460 * 1.5)
  expect(fb.worth('lyon', 'nobody')).toBeCloseTo(400 * 1.38)
})

test('in the Champions League or Europa League a side counts its gap in that cup, not its league\'s', async () => {
  const fb = await createFootball(async () => LISTS, async () => SQUADS)()
  expect(fb.worth('lyon', 'marseille', 'ligue1')).toBeCloseTo(700 * 1.38)
  // ▼3 in the Europa League and top form: 3 × 2% + 20%
  expect(fb.worth('lyon', 'marseille', 'uel')).toBeCloseTo(700 * 1.26)
  // no gap in a cup it doesn't play
  expect(fb.worth('lyon', 'marseille', 'ucl')).toBeCloseTo(700 * 1.2)
})

test('any competition\'s match with a big team is kept, by ESPN\'s id: not its women\'s side, a namesake, or two small teams', () => {
  const teams = espnTeams([['ita.1', [team('Lazio', { id: '112' }), team('Lecce', { id: '113' })]], ['esp.1', [team('Barcelona', { id: '83' })]]])
  const event = (id: string, home: [string, string], away: [string, string]): EspnEvent => ({
    id, date: '2026-12-22T20:00Z', status: { type: { state: 'pre' } },
    competitions: [{ competitors: [{ homeAway: 'home', team: { id: home[0], displayName: home[1] } }, { homeAway: 'away', team: { id: away[0], displayName: away[1] } }] }],
  })
  const kept = bigTeamEvents([
    event('friendly', ['9', 'Al Ahly'], ['83', 'Barcelona']),
    event('women', ['20093', 'Real Madrid'], ['20091', 'Barcelona']),
    event('ecuador', ['2686', 'Barcelona'], ['18439', 'Macará']),
    event('small', ['113', 'Lecce'], ['9', 'Al Ahly']),
    event('supercup', ['110', 'Internazionale'], ['112', 'Lazio']),
  ], teams, { lazio: 356, lecce: 82, barcelona: 1350 })
  expect(kept.map((e) => e.id)).toEqual(['friendly', 'supercup'])
})

import { expect, test } from 'bun:test'
import { pickCrest } from './crests.js'
import { nationKey } from './football.js'
import { fixtureTeams, teamNameKey } from './match.js'

test('a crest is taken only from a football team of that name, never a near miss', () => {
  const team = (strTeam: string, strBadge: string, more: object = {}) => ({ strTeam, strBadge, strSport: 'Soccer', strGender: 'Male', ...more })
  expect(pickCrest('manchester united', [team('Manchester United', 'mu.png')])).toBe('mu.png')
  // TheSportsDB's answer to "Man United" (why the short names are expanded first).
  expect(pickCrest(teamNameKey('Man United'), [team('Manly United', 'manly.png')])).toBeNull()
  expect(pickCrest('atletico madrid', [team('Atlético Madrid', 'atm.png')])).toBe('atm.png')
  expect(pickCrest('grimsby', [team('Grimsby Town', 'gt.png')])).toBe('gt.png')
  expect(pickCrest('arsenal', [team('Arsenal', 'w.png', { strGender: 'Female' }), team('Arsenal', 'a.png')])).toBe('a.png')
  expect(pickCrest('inter', [team('Intercity', 'ic.png')])).toBeNull()
})

// Tonight's guide (2026-11-15) titles the national teams in a dozen languages; ESPN lists them in English.
test('a national team named in any language is its ESPN name, and a name two countries share is none', () => {
  const nation = (t: string) => fixtureTeams(t)?.map(nationKey)
  expect(nation('Spagna - Inghilterra')).toEqual(['spain', 'england'])
  expect(nation('Futebol - UEFA Nations League  : Espanha x Inglaterra ᴸᶦᵛᵉ')).toEqual(['spain', 'england'])
  expect(nation('Football: Nations League - match: Croatia - Czech Republic')).toEqual(['croatia', 'czechia'])
  expect(nation('UEFA Nations League - Frankrijk - Turkije')).toEqual(['france', 'turkiye'])
  expect(nation('Alemania vs Holanda - UEFA Nations League')).toEqual(['germany', 'netherlands'])
  expect(nation('Hungría vs Irlanda del Norte - UEFA Nations League')).toEqual(['hungary', 'northern ireland'])
  expect(nation('Suíça vs Escócia - UEFA Nations League')).toEqual(['switzerland', 'scotland'])
  expect(nation('Sierra Leone vs D.R. Congo - Africa Cup of Nations')).toEqual(['sierra leone', 'congo dr'])
  expect(nation('Gambia vs Costa de Marfil - Copa Africana de Naciones')).toEqual(['gambia', 'ivory coast'])
  expect(nationKey('مصر')).toBe('egypt')
  expect(nationKey('Kongo')).toBeNull() // Polish for Congo, Norwegian for DR Congo
  expect(nationKey('Arsenal')).toBeNull()
})

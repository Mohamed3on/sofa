import { describe, expect, test } from 'bun:test'
import { couldBeLiveMatch, fixtureKey, fixtureTeams, learnedCompetitions, matchState, namedCompetitions, namesSides, teamNameKey, teamWords } from './match.js'

const NOW = new Date('2026-12-06T23:00:00Z')

// Titles from the box's guide of 2026-12-06, as broadcasters wrote them: [title, teams (as keys), fixture key, competitions, state].
const TABLE: [string, [string, string] | null, string | null, string[], ReturnType<typeof matchState>][] = [
  // Spurs–Arsenal, 2026-12-06, in English, German, Russian, and its highlights the same evening
  ['Live PL: Spurs v Arsenal', ['tottenham hotspur', 'arsenal'], 'arsenal|spurs', [], 'live'],
  ['Live: Premier League - Tottenham Hotspur v Arsenal', ['tottenham hotspur', 'arsenal'], 'arsenal|hotspur', ['pl'], 'live'],
  ['PL: Tottenham Hotspur - FC Arsenal. Match of the Week, 14. Spieltag', null, 'arsenal|hotspur', [], 'match'],
  ['⋗ Футбол. АПЛ, 14 тур, Тоттенхэм – Арсенал', ['тоттенхэм', 'арсенал'], 'арсенал|тоттенхэм', [], 'match'],
  ['MATCH HIGHLIGHTS 26/27 MW14 Tottenham Hotspur v Arsenal', ['match highlights 26 27 mw14 tottenham hotspur', 'arsenal'], 'arsenal|hotspur', [], 'after'],
  ['PL: Greatest Games: FC Arsenal - Tottenham Hotspur (2008)', ['arsenal', 'tottenham hotspur'], 'arsenal|tottenham', [], 'none'],
  // Atlético–Betis, the same evening
  ['Atletico de Madrid vs Real Betis - Spanish LaLiga 2026/2027 - Week 15', ['atletico madrid', 'real betis'], 'betis|madrid', ['laliga'], 'match'],
  ['LaLiga - Atlético Madrid - Real Betis ᴸᶦᵛᵉ', ['atletico madrid', 'real betis'], 'betis|madrid', ['laliga'], 'live'],
  ['LALIGA EA SPORTS 2026/2027 MD15 : Atlético de Madrid vs Real Betis ᴸᶦᵛᵉ', ['atletico madrid', 'real betis'], 'betis|madrid', ['laliga'], 'live'],
  ['ATLETICO MADRID - REAL BETIS (Z)', ['atletico madrid', 'real betis'], 'betis|madrid', [], 'match'],
  ['Live | Atletico Madrid - Real Betis | LALIGA | 8K EXCLUSIVE | DE: DAZN PPV 1', null, 'betis|madrid', ['laliga'], 'live'],
  ['LaLiga Hoogtepunten - Atlético Madrid - Real Betis', ['atletico madrid', 'real betis'], 'betis|madrid', ['laliga'], 'after'],
  // teams last behind a channel's own name; a competition after the away team; a colon closing the title
  ['LFC TV - 14. Spieltag, FC Chelsea - Liverpool FC', ['chelsea', 'liverpool'], 'chelsea|liverpool', [], 'match'],
  ['BL - Eintracht Frankfurt - SV Werder Bremen', ['eintracht frankfurt', 'werder bremen'], 'frankfurt|werder', [], 'match'],
  ['Fiorentina - Cagliari Serie A', ['fiorentina', 'cagliari'], 'cagliari|fiorentina', ['seriea'], 'match'],
  ['Chelsea v Liverpool: The Match', ['chelsea', 'liverpool'], 'chelsea|liverpool', [], 'match'],
  ['Piłka nożna: Liga hiszpańska - mecz: Athletic Club - Real Madryt CF', ['athletic bilbao', 'real madryt'], 'madryt|mecz', [], 'match'],
  ['NFL Commanders @ Cardinals', ['cardinals', 'nfl commanders'], 'cardinals|commanders', [], 'match'],
  // youth games, women's games, announcements, retro seasons, other sports
  ['Arsenal Academy vs Real Madrid Academy - UEFA Youth League', ['arsenal academy', 'real madrid academy'], 'academy|madrid', [], 'match'],
  ['Everton Women vs Arsenal Women - Women’s Super League', ['everton women', 'arsenal women'], 'arsenal|women', [], 'none'],
  ['Next | Bney Sakhnin vs. Beitar Tubruk | Liga Noar Leumit U19 | 2026-12-06 | 12:45 (GMT) | 8K EXCLUSIVE | IT: DAZN PPV 51', null, 'beitar|sakhnin', [], 'announced'],
  ['EFL Cup 25/26: Arsenal v Man City', ['arsenal', 'manchester city'], 'arsenal|man', ['eflcup'], 'match'],
  ['Arsenal v Juventus 2001/02', ['arsenal', 'juventus 2001 02'], 'arsenal|juventus', [], 'none'],
  ['Betis vs Como - Liga mistrů', ['betis', 'como'], 'betis|como', [], 'match'],
  // no two teams: keyed round the last dash, so another sport's repeats are re-runs too
  ['Futebol - UEFA Champions League (Recorded)', null, 'futebol|recorded', ['ucl'], 'match'],
  ['A venir : Tottenham Hotspur / Arsenal', null, null, [], 'none'],
]

describe('match reading', () => {
  test.each(TABLE)('%s', (title, teams, key, comps, state) => {
    expect(fixtureTeams(title)?.map(teamNameKey) ?? null).toEqual(teams)
    expect(fixtureKey(title)).toBe(key)
    expect(namedCompetitions(title)).toEqual(comps)
    expect(matchState(title, NOW)).toBe(state)
  })

  test('one match across spellings and languages, another match kept apart', () => {
    const sides = (t: string) => fixtureTeams(t)!.map(teamWords) as [string[], string[]]
    // beIN France's "Barcelonne", an abbreviated "Atl.", the six-letter stems
    expect(namesSides('Atlético Madrid - Barcelonne', sides('At. Madrid - FC Barcelona'))).toEqual([true, true])
    expect(namesSides('Atl. Madrid - Real Betis', sides('Atletico de Madrid vs Real Betis'))).toEqual([true, true])
    // only the fixture's own teams count: every Polish title says "Piłka nożna … mecz:"
    expect(namesSides('Piłka nożna: Liga Narodów - mecz: Francja - Turcja', sides('Piłka nożna: Bundesliga - mecz: Bayern - Dortmund'))).toEqual([false, false])
    expect(namesSides('Real Madrid v Real Betis', sides('Real Madrid v Real Sociedad'))).toEqual([true, false])
    expect(fixtureKey('Real Madrid v Real Betis')).not.toBe(fixtureKey('Real Madrid v Real Sociedad'))
  })

  test('a match title gives its two teams, home first, whatever the broadcaster wraps round them', () => {
    const teams = (title: string) => fixtureTeams(title)?.map(teamNameKey)
    expect(teams('Live PL: Man United v Aston Villa')).toEqual(['manchester united', 'aston villa'])
    expect(teams('Premier League - Jornada 10: Manchester Utd. - Aston Villa')).toEqual(['manchester united', 'aston villa'])
    expect(teams('Live PL: Manchester United - Aston Villa, Match of the Week, 10. Spieltag ᴸᶦᵛᵉ')).toEqual(['manchester united', 'aston villa'])
    expect(teams('PL - Manchester United - Aston Villa ᴸᶦᵛᵉ')).toEqual(['manchester united', 'aston villa'])
    expect(teams('Crystal Palace vs Liverpool (MW10) - Premier League 2026/27 - Premier League 2026/27')).toEqual(['crystal palace', 'liverpool'])
    expect(teams('Live PL: C. Palace v Liverpool')).toEqual(['crystal palace', 'liverpool'])
    expect(teams('LALIGA EA SPORTS 2026/2027 MD12 : Atlético de Madrid vs FC Barcelona ᴸᶦᵛᵉ')).toEqual(['atletico madrid', 'barcelona'])
    expect(teams('Serie A:Inter x Como')).toEqual(['inter milan', 'como'])
    expect(teams('Live Serie A Fiorentina v Juventus')).toEqual(['fiorentina', 'juventus'])
    expect(teams('Live: Bundesliga - SC Freiburg - 1. FC Union Berlin ᴸᶦᵛᵉ')).toEqual(['freiburg', 'union berlin'])
    expect(teams('Live PL: Ipswich Town - AFC Bournemouth, 10. Spieltag - Ipswich Town - Bournemouth')).toEqual(['ipswich town', 'bournemouth'])
    expect(teams('UEFA Champions League -- Atlético Madrid vs Bayern')).toEqual(['atletico madrid', 'bayern munich'])
    expect(teams('Bundesliga Clubs - SC Freiburg')).toBeUndefined()
    expect(teams('PREMIER LEAGUE LIVE')).toBeUndefined()
  })

  test('EPG titles count only when they are live matches', () => {
    expect(learnedCompetitions('Live Serie A: Juventus v Atalanta')).toEqual(['seriea'])
    expect(learnedCompetitions('Nottingham Forest vs  Coventry City - English Premier League 2026/2027')).toEqual(['pl'])
    expect(learnedCompetitions('Bundesliga - Bayer 04 Leverkusen - RB Leipzig ᴸᶦᵛᵉ')).toEqual(['bundes'])
    expect(learnedCompetitions('UEFA Europa League: Juventus - NEC')).toEqual(['uel'])
    expect(learnedCompetitions('Serie A Preview Show Magazine:Round 5')).toEqual([])
    expect(learnedCompetitions('Premier League Review')).toEqual([])
    expect(learnedCompetitions('Brasileiro Serie A: Santos v Cruzeiro')).toEqual([])
    expect(learnedCompetitions('Frauen-Bundesliga - FC Bayern München - 1. FC Köln')).toEqual([])
    expect(learnedCompetitions('Es folgt: Live 2. Bundesliga')).toEqual([])
    expect(learnedCompetitions('Bundesliga Highlights - 4. Spieltag')).toEqual([])
    expect(learnedCompetitions('EPL Netbusters - 2026/2027 EP 4')).toEqual([])
    expect(learnedCompetitions('Serie A - Full Impact')).toEqual([])
    // retro replays carry an old season tag
    expect(learnedCompetitions('EFL Cup 07/08: Chelsea v Spurs', new Date('2026-09-20'))).toEqual([])
    expect(learnedCompetitions('Goal Rush: Champions League 2017/18', new Date('2026-09-20'))).toEqual([])
    expect(learnedCompetitions('Manchester City vs Norwich - Carabao Cup 2026 / 2027 - Round 3', new Date('2026-09-20'))).toEqual(['eflcup'])
    // Arabic guides write fixtures as "X × Y"
    expect(learnedCompetitions('الدوري الإيطالي:روما × إنتر ميلان')).toEqual(['seriea'])
  })

  test('only match-like titles go to Jev', () => {
    expect(couldBeLiveMatch('Udinese - Cagliari')).toBe(true)
    expect(couldBeLiveMatch('BL: FC Bayern München - VfB Stuttgart, 1. Spieltag')).toBe(true)
    expect(couldBeLiveMatch('Premier League Review')).toBe(false)
    expect(couldBeLiveMatch('Premier League Icons - Yaya Toure')).toBe(false)
    // an event channel announcing a later match isn't airing it
    expect(couldBeLiveMatch('Next | Sunderland vs. Dinamo Zagreb | all | 05-11-2026 | 20:45 (GMT) | DE: SOCCER PPV 68')).toBe(false)
    expect(couldBeLiveMatch('EFL Cup 07/08: Chelsea v Spurs', new Date('2026-09-20'))).toBe(false)
  })
})

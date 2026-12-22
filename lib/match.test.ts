import { describe, expect, test } from 'bun:test'
import { couldBeLiveMatch, fixtureKey, fixtureTeams, learnedCompetitions, matchState, namedCompetitions, namesMatch, namesSides, teamNameKey, teamWords } from './match.js'

const NOW = new Date('2026-12-06T23:00:00Z')

// Titles from the box's guide of 2026-12-06, as broadcasters wrote them: [title, teams (as keys), fixture key, competitions, state].
const TABLE: [string, [string, string] | null, string | null, string[], ReturnType<typeof matchState>][] = [
  // Spurs–Arsenal, 2026-12-06, in English, German, Russian, and its highlights the same evening
  ['Live PL: Spurs v Arsenal', ['tottenham hotspur', 'arsenal'], 'arsenal|tottenham hotspur', [], 'live'],
  ['Live: Premier League - Tottenham Hotspur v Arsenal', ['tottenham hotspur', 'arsenal'], 'arsenal|tottenham hotspur', ['pl'], 'live'],
  ['PL: Tottenham Hotspur - FC Arsenal. Match of the Week, 14. Spieltag', null, 'arsenal|tottenham hotspur', [], 'match'],
  ['⋗ Футбол. АПЛ, 14 тур, Тоттенхэм – Арсенал', ['тоттенхэм', 'арсенал'], 'арсенал|тоттенхэм', [], 'match'],
  ['MATCH HIGHLIGHTS 26/27 MW14 Tottenham Hotspur v Arsenal', ['match highlights 26 27 mw14 tottenham hotspur', 'arsenal'], 'arsenal|tottenham hotspur', [], 'after'],
  ['PL: Greatest Games: FC Arsenal - Tottenham Hotspur (2008)', ['arsenal', 'tottenham hotspur'], 'arsenal|tottenham hotspur', [], 'none'],
  // Atlético–Betis, the same evening
  ['Atletico de Madrid vs Real Betis - Spanish LaLiga 2026/2027 - Week 15', ['atletico madrid', 'real betis'], 'atletico madrid|betis', ['laliga'], 'match'],
  ['LaLiga - Atlético Madrid - Real Betis ᴸᶦᵛᵉ', ['atletico madrid', 'real betis'], 'atletico madrid|betis', ['laliga'], 'live'],
  ['LALIGA EA SPORTS 2026/2027 MD15 : Atlético de Madrid vs Real Betis ᴸᶦᵛᵉ', ['atletico madrid', 'real betis'], 'atletico madrid|betis', ['laliga'], 'live'],
  ['ATLETICO MADRID - REAL BETIS (Z)', ['atletico madrid', 'real betis'], 'atletico madrid|betis', [], 'match'],
  ['Live | Atletico Madrid - Real Betis | LALIGA | 8K EXCLUSIVE | DE: DAZN PPV 1', null, 'atletico madrid|betis', ['laliga'], 'live'],
  ['LaLiga Hoogtepunten - Atlético Madrid - Real Betis', ['atletico madrid', 'real betis'], 'atletico madrid|betis', ['laliga'], 'after'],
  // teams last behind a channel's own name; a competition after the away team; a colon closing the title
  ['LFC TV - 14. Spieltag, FC Chelsea - Liverpool FC', ['chelsea', 'liverpool'], 'chelsea|liverpool', [], 'match'],
  ['BL - Eintracht Frankfurt - SV Werder Bremen', ['eintracht frankfurt', 'werder bremen'], 'eintracht frankfurt|werder bremen', [], 'match'],
  ['Fiorentina - Cagliari Serie A', ['fiorentina', 'cagliari'], 'cagliari|fiorentina', ['seriea'], 'match'],
  ['Chelsea v Liverpool: The Match', ['chelsea', 'liverpool'], 'chelsea|liverpool', [], 'match'],
  ['Piłka nożna: Liga hiszpańska - mecz: Athletic Club - Real Madryt CF', ['athletic bilbao', 'real madryt'], 'bilbao|madryt', [], 'match'],
  ['NFL Commanders @ Cardinals', ['cardinals', 'nfl commanders'], 'cardinals|nfl commanders', [], 'match'],
  // youth games, women's games, announcements, retro seasons, other sports
  ['Arsenal Academy vs Real Madrid Academy - UEFA Youth League', ['arsenal academy', 'real madrid academy'], 'arsenal academy|madrid academy', [], 'match'],
  ['Everton Women vs Arsenal Women - Women’s Super League', ['everton women', 'arsenal women'], 'arsenal women|everton women', [], 'none'],
  ['Next | Bney Sakhnin vs. Beitar Tubruk | Liga Noar Leumit U19 | 2026-12-06 | 12:45 (GMT) | 8K EXCLUSIVE | IT: DAZN PPV 51', null, 'beitar tubruk|bney sakhnin', [], 'announced'],
  ['EFL Cup 25/26: Arsenal v Man City', ['arsenal', 'manchester city'], 'arsenal|manchester city', ['eflcup'], 'match'],
  ['Arsenal v Juventus 2001/02', ['arsenal', 'juventus 2001 02'], 'arsenal|juventus', [], 'none'],
  ['Betis vs Como - Liga mistrů', ['betis', 'como'], 'betis|como', [], 'match'],
  // no two teams: keyed round the last dash, so another sport's repeats are re-runs too
  ['Futebol - UEFA Champions League (Recorded)', null, 'futebol|recorded', ['ucl'], 'match'],
  ['A venir : Tottenham Hotspur / Arsenal', null, null, [], 'none'],
  // the teams, home first, whatever the broadcaster wraps round them (guides of 2026-11)
  ['Live PL: Man United v Aston Villa', ['manchester united', 'aston villa'], 'aston villa|manchester united', [], 'live'],
  ['Premier League - Jornada 10: Manchester Utd. - Aston Villa', ['manchester united', 'aston villa'], 'aston villa|manchester united', ['pl'], 'match'],
  ['Live PL: Manchester United - Aston Villa, Match of the Week, 10. Spieltag ᴸᶦᵛᵉ', ['manchester united', 'aston villa'], 'aston villa|manchester united', [], 'live'],
  ['PL - Manchester United - Aston Villa ᴸᶦᵛᵉ', ['manchester united', 'aston villa'], 'aston villa|manchester united', [], 'live'],
  ['Crystal Palace vs Liverpool (MW10) - Premier League 2026/27 - Premier League 2026/27', ['crystal palace', 'liverpool'], 'crystal palace|liverpool', ['pl'], 'match'],
  ['Live PL: C. Palace v Liverpool', ['crystal palace', 'liverpool'], 'crystal palace|liverpool', [], 'live'],
  ['LALIGA EA SPORTS 2026/2027 MD12 : Atlético de Madrid vs FC Barcelona ᴸᶦᵛᵉ', ['atletico madrid', 'barcelona'], 'atletico madrid|barcelona', ['laliga'], 'live'],
  ['Serie A:Inter x Como', ['inter milan', 'como'], 'como|inter milan', ['seriea'], 'match'],
  ['Live Serie A Fiorentina v Juventus', ['fiorentina', 'juventus'], 'fiorentina|juventus', ['seriea'], 'live'],
  ['Live: Bundesliga - SC Freiburg - 1. FC Union Berlin ᴸᶦᵛᵉ', ['freiburg', 'union berlin'], 'freiburg|union berlin', ['bundes'], 'live'],
  ['Live PL: Ipswich Town - AFC Bournemouth, 10. Spieltag - Ipswich Town - Bournemouth', ['ipswich town', 'bournemouth'], 'bournemouth|ipswich town', [], 'live'],
  ['UEFA Champions League -- Atlético Madrid vs Bayern', ['atletico madrid', 'bayern munich'], 'atletico madrid|bayern munich', ['ucl'], 'match'],
  ['Bundesliga Clubs - SC Freiburg', null, 'clubs|freiburg', ['bundes'], 'match'],
  ['PREMIER LEAGUE LIVE', null, null, ['pl'], 'live'],
  // the Supercoppa final, 2026-12-22, missing from Live now
  ['Live: Supercoppa Italiana — Final: Internazionale v Lazio ᴸᴵⱽᴱ', ['inter milan', 'lazio'], 'inter milan|lazio', ['supercup'], 'live'],
  ['Supercopa de Italia — Inter - Lazio', ['inter milan', 'lazio'], 'inter milan|lazio', ['supercup'], 'match'],
  ['Inter vs Lazio - Super Cup', ['inter milan', 'lazio'], 'inter milan|lazio', ['supercup'], 'match'],
]

describe('match reading', () => {
  test.each(TABLE)('%s', (title, teams, key, comps, state) => {
    expect(fixtureTeams(title)?.map(teamNameKey) ?? null).toEqual(teams)
    expect(fixtureKey(title)).toBe(key)
    expect(namedCompetitions(title)).toEqual(comps)
    expect(matchState(title, NOW)).toBe(state)
  })

  test('one match across spellings and languages, another match kept apart', () => {
    const sides = (t: string) => fixtureTeams(t)!.map((s) => teamWords(teamNameKey(s))) as [string[], string[]]
    // beIN France's "Barcelonne", an abbreviated "Atl.", the six-letter stems
    expect(namesSides('Atlético Madrid - Barcelonne', sides('At. Madrid - FC Barcelona'))).toEqual([true, true])
    expect(namesSides('Atl. Madrid - Real Betis', sides('Atletico de Madrid vs Real Betis'))).toEqual([true, true])
    // only the fixture's own teams count: every Polish title says "Piłka nożna … mecz:"
    expect(namesSides('Piłka nożna: Liga Narodów - mecz: Francja - Turcja', sides('Piłka nożna: Bundesliga - mecz: Bayern - Dortmund'))).toEqual([false, false])
    expect(namesSides('Real Madrid v Real Betis', sides('Real Madrid v Real Sociedad'))).toEqual([true, false])
    expect(fixtureKey('Real Madrid v Real Betis')).not.toBe(fixtureKey('Real Madrid v Real Sociedad'))
    // one fixture however its teams are written; the Manchester and Milan clubs apart
    expect(new Set(['Live PL: Spurs v Arsenal', 'Tottenham v Arsenal', 'PL: Tottenham Hotspur - FC Arsenal. Match of the Week, 14. Spieltag'].map(fixtureKey))).toEqual(new Set(['arsenal|tottenham hotspur']))
    expect(fixtureKey('Arsenal v Man City')).not.toBe(fixtureKey('Arsenal v Man Utd'))
    expect(fixtureKey('Inter v Juventus')).not.toBe(fixtureKey('Milan v Juventus'))
    // the same match by its words: both sides named, one in another script for Jev to settle, another match
    const spursArsenal = sides('Tottenham Hotspur v Arsenal')
    expect(namesMatch('Live PL: Spurs v Arsenal', sides('Tottenham v Arsenal'))).toBe(true)
    expect(namesMatch('⋗ Футбол. АПЛ, 14 тур, Тоттенхэм – Арсенал', spursArsenal)).toBeUndefined()
    expect(namesMatch('Tottenham Hotspur v Chelsea', spursArsenal)).toBeUndefined()
    expect(namesMatch('Everton v Chelsea', spursArsenal)).toBe(false)
    expect(namesSides('Mansfield v Arsenal', sides('Man City v Arsenal'))).toEqual([false, true])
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

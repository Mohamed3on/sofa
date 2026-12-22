// Match reading: what a programme title says about a football match. Its two sides, the competitions it names, its
// state (live, a match, announced, after the match, or none) and its fixture key, and whether it names the same teams
// as another. Re-run detection (curation's replayAirings), the TV listings sites, the app guide's tagging, the crests and
// the fixtures lookup all ask here, so a fix to how titles are read lands once.

// --- Competitions ------------------------------------------------------------
/** [espn]: ESPN's leagues for it (their scoreboards are its fixtures, their teams its teams). [logo]: ESPN's league logo (a.espncdn.com/i/leaguelogos/soccer/<logo>.png), its dark-ground set's; Coppa Italia's has none, and its usual one is a white patch. */
/** [matchOnly]: a tournament that plays in windows; a channel joins only by a match of it (guide, or an event slot's current name), so its group exists only around its matches. */
export interface Competition { key: string; group: string; espn: string[]; logo?: string; re: RegExp; not?: RegExp; matchOnly?: true }
/** The key of every other match a big team plays (a friendly, a foreign league, a cup not listed here): no title names it, only the fixtures do (lib/football.ts, ALL). */
export const OTHER = 'other'
// Display order: the weekly competitions by region preference (UK, ES, DE, IT), then the secondary UEFA cups, then
// domestic cups. Groups that exist only while a round is near (FA Cup, EFL Cup, Coppa, Pokal) trail the block, so
// their coming and going never shifts the groups everyone uses.
export const COMPS: Competition[] = [
  { key: 'pl', group: '🏆 Premier League', espn: ['eng.1'], logo: '500-dark/23', re: /premier league|\bEPL\b|\bsky sports? pl\b|hub premier|now premier sports|الدوري الإنجليزي الممتاز/i, not: /scottish|welsh|irish|premier league 2\b|\bpl2\b|premier league\s*[-–—]\s*(?![^|]*\s(?:v|vs\.?)\s)[^|\d]+(?:\||$)/i },
  { key: 'ucl', group: '🏆 Champions League', espn: ['uefa.champions'], logo: '500-dark/2', re: /champions league|liga de campeones|ligue des champions|دوري أبطال أوروبا|دوري الأبطال|\bUCL\b/i, not: /afc champions|caf champions|concacaf|asian champions|global champions|gulf club champions/i },
  { key: 'laliga', group: '🏆 La Liga', espn: ['esp.1'], logo: '500-dark/15', re: /\bla ?liga\b|الدوري الإسباني/i, not: /hypermotion|smartbank|segunda|liga portugal|liga mx|liga f\b/i },
  { key: 'bundes', group: '🏆 Bundesliga', espn: ['ger.1'], logo: '500-dark/10', re: /bundesliga|الدوري الألماني/i, not: /2\.\s*bundesliga|zweite|regionalliga|3\. liga|austria|österreich|admiral/i },
  { key: 'seriea', group: '🏆 Serie A', espn: ['ita.1'], logo: '500-dark/12', re: /\bserie a\b|الدوري الإيطالي/i, not: /brasileir|betano|serie a2|serie [bc]\b|girone|lega pro|primavera/i },
  { key: 'ligue1', group: '🏆 Ligue 1', espn: ['fra.1'], logo: '500-dark/9', re: /ligue ?1\b|الدوري الفرنسي/i },
  { key: 'uel', group: '🏆 Europa League', espn: ['uefa.europa'], logo: '500-dark/2310', re: /europa league|liga europa|ligue europa|الدوري الأوروبي|\bUEL\b/i },
  { key: 'uecl', group: '🏆 Conference League', espn: ['uefa.europa.conf'], logo: '500-dark/20296', re: /conference league|دوري المؤتمر|\bUECL\b/i },
  { key: 'champ', group: '🏆 Championship', espn: ['eng.2'], logo: '500-dark/24', re: /^champ:|(?:efl|sky bet|english)\s+championship|championship ppv/i },
  { key: 'cdr', group: '🏆 Copa del Rey', espn: ['esp.copa_del_rey'], logo: '500-dark/80', re: /copa del rey|كأس ملك إسبانيا|كأس الملك الإسباني/i, not: /barcos|baloncesto/i },
  { key: 'facup', group: '🏆 FA Cup', espn: ['eng.fa'], logo: '500-dark/40', re: /\bFA Cup\b|كأس الاتحاد الإنجليزي/i, not: /youth|trophy|vase|scottish|welsh|irish/i },
  { key: 'eflcup', group: '🏆 EFL Cup', espn: ['eng.league_cup'], logo: '500-dark/41', re: /carabao|\bEFL Cup\b|\bleague cup\b|كأس الرابطة الإنجليزية|كأس كاراباو/i, not: /adib|\buae\b|scottish|welsh|irish|premier sports cup/i },
  { key: 'coppa', group: '🏆 Coppa Italia', espn: ['ita.coppa_italia'], logo: '500/2192', re: /\bcoppa italia|كأس إيطاليا/i, not: /serie c|primavera/i },
  { key: 'pokal', group: '🏆 DFB-Pokal', espn: ['ger.dfb_pokal'], logo: '500-dark/2061', re: /dfb[- ]?pokal|كأس ألمانيا/i },
  { key: 'supercup', group: '🏆 Super Cups', espn: ['uefa.super_cup', 'esp.super_cup', 'ita.super_cup', 'ger.super_cup', 'fra.super_cup'], matchOnly: true, re: /super[- ]?cup\b|super ?copp?a\b|superta[çc]a (?:de |da )?(?:it[áa]lia|espanha|alemanha|fran[çc]a|europeia|uefa)|superpuchar (?:w[łl]och|hiszpanii|niemiec|francji|europy|uefa)|troph[ée]e des champions|السوبر (?:الإيطالي|الإسباني|الألماني|الفرنسي|الأوروبي)/i, not: /porsche|saudi|egypt|turk|t[üu]rk|brasil|argentin|\bcaf\b|\bafc\b|endesa|\bacb\b|lega ?basket|serie c|primavera/i },
  { key: 'wc', group: '🏆 World Cup', espn: ['fifa.worldq.uefa', 'fifa.world'], logo: '500-dark/4', matchOnly: true, re: /fifa world cup|world cup qualif|\bWCQ\b|copa (?:mundial|del mundo) de la fifa|mundial de la fifa|(?:eliminatorias|clasificaci[oó]n) (?:al |para el |del )?mundial|eliminatorias sudamericanas|copa do mundo (?:da )?fifa|(?:eliminatórias|qualificação|apuramento) (?:para o |da copa do |do )?mundial|wm[- ]?quali|fu(?:ß|ss)ball[- ]wm|fifa[- ]wm\b|coupe du monde (?:de la )?fifa|(?:qualifications?|éliminatoires) (?:pour la |à la |de la )?coupe du monde|qualificazioni (?:ai )?mondiali|mondiali di calcio|coppa del mondo fifa|تصفيات كأس العالم|كأس العالم (?:لكرة القدم|فيفا|20\d\d)/i, not: /club|clubes|klub|للأندية|\bu-?\d{2}\b|sub-?\d{2}|futsal|beach|esport|fifae|للسيدات|للشباب|للناشئين/i },
  { key: 'euro', group: '🏆 Euro', espn: ['uefa.euroq', 'uefa.euro'], logo: '500-dark/74', matchOnly: true, re: /\buefa euro\b|\beuro 20\d\d\b|euro qualif|european qualifiers|european championship qualif|em[- ]?quali|fu(?:ß|ss)ball[- ]em\b|eurocopa|(?:clasificaci[oó]n|eliminatorias) (?:para la |de la )?euro\b|europei di calcio|qualificazioni (?:agli )?europei|championnat d'europe de football|(?:qualifications?|éliminatoires) (?:pour l'|à l'|de l')euro\b|(?:qualificação|apuramento) (?:para o )?euro\b|كأس أمم أوروبا|يورو 20\d\d|تصفيات (?:كأس )?أمم أوروبا|تصفيات يورو/i, not: /\bu-?\d{2}\b|sub-?\d{2}|futsal|beach|euro ?basket|eurovolley|euro ?hockey|floorball|euroleague|eurocup|darts/i },
  { key: 'unl', group: '🏆 Nations League', espn: ['uefa.nations'], logo: '500-dark/2395', matchOnly: true, re: /nations[- ]league|liga de naciones|liga das na[cç][õo]es|ligue des nations|liga narod[oó]w|liga n[aá]rod[uůo]v?|liga nacija|uluslar ligi|nemzetek lig|liga na[tţț]iunilor|лига наций|دوري الأمم الأوروبية/i, not: /concacaf|\bu-?\d{2}\b|sub-?\d{2}/i },
  { key: 'afcon', group: '🏆 Africa Cup of Nations', espn: ['caf.nations_qual', 'caf.nations'], logo: '500-dark/76', matchOnly: true, re: /africa cup of nations|\bAFCON\b|copa africana de naciones|coupe d'afrique des nations|كأس (?:ال)?أمم (?:ال)?[أا]فري[قي]ي?ا|كأس الأمم الأفريقية/i, not: /\bu-?\d{2}\b|wafcon/i },
  { key: OTHER, group: '🏆 More big matches', espn: [], matchOnly: true, re: /(?!)/ },
]

/** ESPN leagues read only for their teams (crests, team keys, live scores): no competition of ours, but their clubs play in ours. */
const TEAMS_ONLY = ['por.1', 'ned.1', 'sco.1', 'tur.1', 'ksa.1', 'usa.1', 'fra.coupe_de_france']
/** Every ESPN league we read teams from: our club competitions' (top leagues first, so a short name two teams share keeps
 *  theirs), the teams-only leagues, then the super cups and the national teams' tournaments ([matchOnly]) last. */
export const ESPN_LEAGUES = [...COMPS.filter((c) => !c.matchOnly), { espn: TEAMS_ONLY }, ...COMPS.filter((c) => c.matchOnly)].flatMap((c) => c.espn)
/** ESPN league → our competition key. */
export const LEAGUE_COMP: Record<string, string> = Object.fromEntries(COMPS.flatMap((c) => c.espn.map((l) => [l, c.key])))

/** The competitions [text] names, in COMPS order. */
export const namedCompetitions = (text: string): string[] => COMPS.filter((c) => c.re.test(text) && !c.not?.test(text)).map((c) => c.key)

// Shared vetoes: other sports and women's competitions that reuse league names, and
// non-match programming (a channel airing "Premier League Review" isn't showing it).
export const OTHER_SPORT = /basket|handball|\bEHF\b|pallamano|volley|superlega|hockey|rugby|darts|netball|cricket|snooker|golf|tennis|boxing|drone|horse|esport|virtual|vela\b/i
export const WOMEN = /women|femen|frauen|femminile|f[ée]minin|\bwsl\b|uwcl|سيدات|نساء/i
export const SHOW = /highlight|moments|bedste|h[øö]ydepunkt|h[øö]jdepunkt|h[öø]jdpunkt|oppsummering|sammendrag|hoogtepunten|summary|resumo|\b[ei]n 60\b|tonight|review|\bshow\b|magazin|stories|\bbest\b|top goals|top \d+|goals? of|legend|classic|rewind|preview|previa|pre-?match|vorbericht|anteprima|analys|resumen|resúmen|zusammenfassung|replay|re-live|wiederholung|special|especial|feature|weekly|daily|\bnews\b|press conference|conferenza|rueda de prensa|pressekonferenz|weigh|goal rush|greatest|documentar|\bfilm\b|pel[ií]cula|countdown|build-?up|warm-?up|inside|kompakt|\bpur\b|retro|netbusters|full impact|\bicons?\b|league 100\b|\bep\.? ?\d|episode|folge/i
/** Other sports, women's football and shows about football: never a match of ours. */
export const vetoed = (text: string) => OTHER_SPORT.test(text) || WOMEN.test(text) || SHOW.test(text)
// Youth sides play the same fixture the same day ("UEFA Youth League: AEK - Real Madrid" in the morning).
export const YOUTH = /youth league|\bU-?(?:17|19|21|23)\b|primavera|juvenil/i

// --- State -------------------------------------------------------------------
// A programme that is a live match: a "live" tag or a fixture ("X v Y", "X - Y", "X vs Y", Arabic "X × Y").
const LIVE = /\blive\b|ᴸᶦᵛᵉ|ᴸᴵⱽᴱ|\ben directo\b|\ben vivo\b|\bdiretta\b|\ben direct\b|مباشر|прямая трансляция/i
/** What parts two sides for sure: "v", "vs", "x", "×" or "@" (a dash may part anything, "Futebol - Liga Francesa"). */
const VS = String.raw`v|vs\.?|x|×|@`
/** A title that reads as a fixture: two sides round a [VS] or a dash. */
export const FIXTURE = new RegExp(String.raw`\S\s+(?:${VS}|-|–|—)\s+\S|\S×\S`, 'i')
/** Two sides round a [VS]: a fixture for sure. */
export const VERSUS = new RegExp(String.raw`\S\s+(?:${VS})\s+\S|\S×\S`, 'i')
// "Next | Deportivo vs. Osasuna | … 20:00 (GMT)": an event channel announcing a match, not airing it.
const ANNOUNCED = /^\s*next\b/i
// Words that only follow a played match.
const AFTER = /highlight|hoogtepunten|summary|resumen|resúmen|zusammenfassung|\breview\b|rewind|replay|re-live|wiederholung|shortcut|\bsintesi\b|\bresume\b|résumé|ملخص/i

// A season tag from before last season ("EFL Cup 07/08", "Goal Rush 2017/18") marks a retro replay.
const seasonYear = (title: string): number | null => {
  const m = title.match(/\b(\d{4}|\d{2})\/\d{2,4}\b/)
  return m ? (m[1].length === 4 ? Number(m[1]) : 2000 + Number(m[1])) : null
}

/**
 * What a title says a programme is: [live] a match tagged live, [match] a fixture (perhaps live, perhaps a re-run),
 * [announced] an event channel's notice of a later match, [after] a show after a played match (highlights, a
 * review), [none] anything else (other sports, shows, retro seasons, no fixture).
 */
export type MatchState = 'live' | 'match' | 'announced' | 'after' | 'none'

export function matchState(title: string, now = new Date()): MatchState {
  if (ANNOUNCED.test(title)) return 'announced'
  const season = seasonYear(title)
  if (!vetoed(title) && (LIVE.test(title) || FIXTURE.test(title)) && (season === null || season >= now.getFullYear() - 1)) return LIVE.test(title) ? 'live' : 'match'
  return AFTER.test(title) ? 'after' : 'none'
}

/** Whether a programme title could be a current live match: live-tagged or a fixture, no veto,
 *  no announcement of a later one, no retro season. Only these need their competition decided. */
export const couldBeLiveMatch = (title: string, now = new Date()): boolean => {
  const s = matchState(title, now)
  return s === 'live' || s === 'match'
}

/** Competitions a programme title proves a channel carries — live matches only. */
export const learnedCompetitions = (title: string, now = new Date()): string[] => (couldBeLiveMatch(title, now) ? namedCompetitions(title) : [])

// --- Sides ---------------------------------------------------------------------
const SUPERSCRIPT = /[ᴬ-ᶿⱽ⁰-₟²³¹]+/g
const LIVE_PREFIX = /^live\b\s*[:-]?\s*/i
/** Where a [VS] parts a title's two sides. */
const SPLIT_VERSUS = new RegExp(String.raw`\s(?:${VS})\s|\s*×\s*`, 'i')
const SPLIT_DASH = /\s+(?:--|[-–—])\s+/
/** A part of a title that names no team ("LaLiga", "Week 10", "PL"). */
const NOT_TEAM_PART = /^(?:live|bl|pl|epl|ucl|uel|uecl|premier league.*|serie a.*|bundesliga.*|ligue 1.*|fa cup.*|efl cup.*|copa .*|coppa .*|dfb.pokal.*|\d{2,4}|\d{2,4}\/\d{2,4}.*|\d{1,2}\.\d{1,2}\.\d{2,4}|.*\b(?:league|liga|la ?liga|week|matchday|jornada|giornata|round|spieltag|season|sezon|saison|temporada|stagione|mecz)\b.*)$/i
/** A competition named after the away team: "Fiorentina - Cagliari Serie A". */
const COMP_SUFFIX = /\s+(?:serie a|bundesliga|premier league|la ?liga|ligue 1)$/i
/** A competition named before the home team without a colon: "Live Serie A Fiorentina v Juventus". */
const COMP_PREFIX = /^(?:serie a|fa cup|premier league|pl|la ?liga|bundesliga|ligue 1|ucl|uel)\s+/i
/** Club-form words dropped from a key: "Getafe CF" and "Getafe" are one team; "1. FC Union Berlin" and "Union Berlin" too. */
const CLUB_WORDS = new Set(['fc', 'cf', 'sc', 'ac', 'afc', 'ssc', 'cd', 'ud', 'sd', 'rc', 'ogc', 'sco', 'sv', 'vfb', 'vfl', 'tsg', 'bc', 'ss', 'us', 'as', 'calcio', 'club', 'de', 'futbol', '1'])
/** Short or foreign names, as the full name the team lists use. */
const ALIASES: Record<string, string> = {
  'man united': 'manchester united', 'man utd': 'manchester united', 'manchester utd': 'manchester united', 'man city': 'manchester city',
  spurs: 'tottenham hotspur', tottenham: 'tottenham hotspur', wolves: 'wolverhampton wanderers', 'nottm forest': 'nottingham forest',
  newcastle: 'newcastle united', 'west ham': 'west ham united', brighton: 'brighton and hove albion', leeds: 'leeds united',
  'c palace': 'crystal palace', 'sheff wed': 'sheffield wednesday', 'sheffield wed': 'sheffield wednesday', 'sheff utd': 'sheffield united',
  inter: 'inter milan', internazionale: 'inter milan', milan: 'ac milan', barcellona: 'barcelona', nizza: 'nice', 'paris saint germain': 'paris sg', psg: 'paris sg',
  bayern: 'bayern munich', 'bayern munchen': 'bayern munich', 'bayern monaco': 'bayern munich', atletico: 'atletico madrid', 'atl madrid': 'atletico madrid', 'at madrid': 'atletico madrid',
  gladbach: 'borussia monchengladbach', monchengladbach: 'borussia monchengladbach', dortmund: 'borussia dortmund', 'bayer 04 leverkusen': 'bayer leverkusen',
  '1899 hoffenheim': 'hoffenheim', koln: 'cologne', hamburger: 'hamburg', athletic: 'athletic bilbao', celta: 'celta vigo', villareal: 'villarreal', havre: 'le havre', sporting: 'sporting cp', cray: 'cray wanderers',
}

/** "Man Utd FC" → "manchester united": accents and club-form words gone, lower case, known short names expanded. */
export function teamNameKey(team: string): string {
  const words = team.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ')
  const key = words.map((w) => (w === 'utd' ? 'united' : w)).filter((w) => w && !CLUB_WORDS.has(w)).join(' ')
  return ALIASES[key] ?? key
}

/**
 * The two teams of a match title, home first: "Premier League: Arsenal vs Hull City", "Athletic Bilbao vs Real Sociedad -
 * Spanish LaLiga - Week 11", "Live: LaLiga - Celta Vigo - Levante", "Liverpool v Arsenal: The Match". "Away @ Home" is
 * turned round. Null for a title that is no fixture or can't be read as two teams.
 */
export function fixtureTeams(title: string): [string, string] | null {
  const read = writtenSides(title)
  return read && (read.reversed ? [read.sides[1], read.sides[0]] : read.sides)
}

/** A title's two teams as it writes them, and whether that is away first ("Away @ Home"). */
function writtenSides(title: string): { sides: [string, string]; reversed: boolean } | null {
  let t = title.replace(SUPERSCRIPT, '').replace(LIVE_PREFIX, '').trim()
  const tail = t.slice(t.lastIndexOf(':') + 1).trim()
  if (t.includes(':') && (tail.includes(' - ') || SPLIT_VERSUS.test(tail))) t = tail
  // A part is its comma piece that names a team, the one next to the dash: "AFC Bournemouth, 10. Spieltag" at the end,
  // "14. Spieltag, FC Chelsea" before it.
  const split = t.split(SPLIT_DASH)
  const parts = split.map((p, i) => {
    const ps = p.split(',').map((s) => s.trim()).filter((s) => !NOT_TEAM_PART.test(s))
    return (i === split.length - 1 ? ps[0] : ps.at(-1)) ?? p.split(',')[0].trim()
  }).filter(Boolean)
  const versus = parts.find((p) => SPLIT_VERSUS.test(p))
  const vs = versus?.match(SPLIT_VERSUS)
  // Round a "v", the away team runs to a colon ending the title ("Liverpool v Arsenal: The Match"). Between dashes, the teams
  // are the last two parts naming no competition: templates put them last ("LFC TV - 14. Spieltag, FC Chelsea - Liverpool FC").
  const teams = vs ? [versus!.slice(0, vs.index), versus!.slice(vs.index! + vs[0].length).replace(/:\s[^|]*$/, '')]
    : parts.filter((p) => !NOT_TEAM_PART.test(p)).slice(-2)
  // One with a colon or a "|" left in is no team.
  if (teams.length !== 2 || teams.some((p) => /[:|]/.test(p))) return null
  // A bracketed note or a competition after a team goes: "Fiorentina - Cagliari Serie A".
  const [home, away] = teams.map((s) => s.replace(/\s*\([^)]*\)\s*$/, '').replace(COMP_SUFFIX, '').trim())
  if (COMP_PREFIX.test(home)) return writtenSides(home.replace(COMP_PREFIX, '') + (vs?.[0] ?? ' v ') + away)
  return home && away && teamNameKey(home) && teamNameKey(away) ? { sides: [home, away], reversed: vs?.[0].trim() === '@' } : null
}

// --- Words and same match ------------------------------------------------------
// Words round a team's name that never tell one team from another: club forms, competition and sport words.
const NOT_TEAM = new Set([...CLUB_WORDS, ...('rcd rb del la el le the of and real city united ' +
  'athletic atletico sporting borussia inter olympique stade calcio football fussball soccer futbol ' +
  'premier league liga laliga bundesliga serie ligue cup copa coppa pokal champions europa conference uefa efl fa ' +
  'live match matchday jornada spieltag giornata journee highlights full english tv hd uhd ea sports').split(' ')])

/** The words of [s] that can name a team, accents gone: "Real Madrid CF" is ["madrid"]. */
export const teamWords = (s: string): string[] =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 2 && !NOT_TEAM.has(w))

/** A title's team words: its two sides' where it names them, else the whole title's. Only the fixture's own teams
 *  count where the title names them: every Polish title says "Piłka nożna … mecz:" (football … match). */
export const sideWords = (title: string): string[] => {
  const sides = fixtureTeams(title)
  return [...new Set(teamWords(sides ? sides.map(teamNameKey).join(' ') : title.replace(SUPERSCRIPT, '')))]
}

/** One team's word in another spelling: "barcelonne" for "barcelona" (the first six letters), "monchen" for "monchengladbach"
 *  (a cut word of four letters or more; "man" is no "mansfield", and short forms like "Atl." are expanded first, [teamNameKey]). */
export const sameWord = (a: string, b: string) => {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  return short === long || (short.length >= 4 && long.startsWith(short)) || (short.length >= 6 && short.slice(0, 6) === long.slice(0, 6))
}

/** How many of [a]'s words [b] has, in any spelling ([sameWord]). */
export const sharedWords = (a: string[], b: string[]) => a.filter((w) => b.some((t) => sameWord(w, t))).length

/** Whether [title] names each of [sides] (each side's team words). */
export const namesSides = (title: string, sides: [string[], string[]]): [boolean, boolean] => {
  const w = sideWords(title)
  return sides.map((side) => sharedWords(side, w) > 0) as [boolean, boolean]
}

const OTHER_SCRIPT = /[\p{Script=Arabic}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Hebrew}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

/**
 * Whether [title] is the match between [sides] (each side's team words), in any spelling: true when it names both,
 * undefined when the words can't settle it (a fixture naming one side, the other spelled another way, or one in another
 * script, where no word can match: "بايرن ميونخ × دورتموند"), false otherwise.
 */
export function namesMatch(title: string, sides: [string[], string[]]): boolean | undefined {
  const named = namesSides(title, sides)
  if (named.every(Boolean)) return true
  return couldBeLiveMatch(title) && FIXTURE.test(title) && (OTHER_SCRIPT.test(title) || named.some(Boolean)) ? undefined : false
}

/** Words that name no team alone but tell two apart: Manchester City and United, Inter and AC Milan, Atlético and Real Madrid. */
const KEY_WORDS = new Set(['city', 'united', 'inter', 'atletico'])
/** A side as a fixture key holds it: its full name (short names expanded) in [teamWords], less words like "real" that tell no team apart. */
const sideKey = (side: string) => teamNameKey(side).split(/[^\p{L}]+/u).filter((w) => w.length > 2 && (KEY_WORDS.has(w) || !NOT_TEAM.has(w))).join(' ')

/** The fixture a title names, as its two teams in a fixed order: "arsenal|tottenham hotspur" for "Spurs v Arsenal" and
 *  "Tottenham Hotspur - FC Arsenal" alike, "arsenal|manchester city" apart from "arsenal|manchester united" (a name told
 *  short, "Frankfurt" for "Eintracht Frankfurt", keys apart: a re-run missed costs a row, a live match keyed as another
 *  hides it). A title whose two teams can't be read (an event slot's "Live | Atletico Madrid - Real Betis | LALIGA", another
 *  sport's "Futebol - UEFA Champions League (Recorded)") is keyed by the names either side of its "v" or last dash, so its
 *  repeats still read as re-runs; null when it has neither. */
export function fixtureKey(title: string): string | null {
  const sides = writtenSides(title)?.sides
  let home = sides && sideKey(sides[0])
  let away = sides && sideKey(sides[1])
  if (!home || !away) {
    const v = title.match(SPLIT_VERSUS)
    const at = v ? v.index! : [...title.matchAll(/\s[-–—]\s/g)].at(-1)?.index
    if (at === undefined) return null
    const before = title.slice(0, at), after = title.slice(at).replace(/^\s*\S+/, '')
    home = sideKey(before.split(/[|:]/).at(-1)!) || teamWords(before).at(-1)
    away = sideKey(after.split(/[|(.,]/)[0]) || teamWords(after).at(0)
  }
  return home && away ? [home, away].sort().join('|') : null
}

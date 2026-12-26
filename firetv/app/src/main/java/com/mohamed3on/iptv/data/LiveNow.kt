package com.mohamed3on.iptv.data

import com.mohamed3on.iptv.ui.feedFlag
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.abs

/** A Live now row: a confirmed match ([programme] set) or an unconfirmed event slot. [via] is the 🏆 row it was found on. */
data class LiveEntry(
    val title: String, val programme: Programme?, val via: Channel, val tune: Channel, val comp: String? = null,
    /** Other channels showing the same match, one per family, best first; listed under its row. */
    val alsoOn: List<Channel> = emptyList(),
) {
    val confirmed get() = programme != null
    /** Every channel showing it, the one it tunes first. */
    val channels get() = listOf(tune) + alsoOn
}

/**
 * What Up/Down walk after a tune: the channel's group, or from Live now its matches or one match's channels. [channels]
 * are Live now's as they were at the tune, for the banner's "2 of 5" (none for a group, which the feed lists); each step
 * reads Live now as it is ([LiveNow.zap]).
 */
sealed interface ZapContext {
    val channels: List<Channel>
    data object Group : ZapContext { override val channels = emptyList<Channel>() }
    data class Matches(override val channels: List<Channel>) : ZapContext
    data class Match(override val channels: List<Channel>) : ZapContext
}

/**
 * Live now (R22): confirmed matches, then unconfirmed event slots. It answers every step through it, for the full-screen
 * keys, the channel list's and launch alike.
 */
data class LiveNow(val matches: List<LiveEntry>, val slots: List<LiveEntry>) {
    val entries = matches + slots

    /** The match [channel] shows, as its row's channel or one listed under it. */
    fun matchOf(channel: Channel) = entries.firstOrNull { e -> e.channels.any { it.family == channel.family } }

    /** What Up/Down walk after tuning [channel]: the channels showing its match when there are several, else the matches. */
    fun contextFor(channel: Channel): ZapContext =
        matchOf(channel)?.channels?.takeIf { it.size > 1 }?.let(ZapContext::Match) ?: ZapContext.Matches(entries.map { it.tune }.distinctBy { it.family })

    /** Where launch starts: [last] when it shows a match on now, else the top match; null with nothing on. */
    fun startOn(last: Channel?): Channel? = last?.takeIf { matchOf(it) != null } ?: entries.firstOrNull()?.tune

    /** Where a step lands: the match, and the channel to tune. */
    data class Step(val match: LiveEntry, val channel: Channel)

    /** A full-screen step's answer: the channel to tune (none: stay) with what Up/Down walk after it, and a [note] to show. */
    data class Zap(val to: Channel?, val context: ZapContext, val note: String? = null)

    /**
     * The full-screen step from [from] ([step], wrapping round). With nowhere to go in Live now, [orElse] (the channel's
     * neighbour in its group, which Up/Down then follow) for a step through a match's channels, or once nothing is on.
     */
    fun zap(from: Channel?, match: Boolean, down: Boolean, orElse: Channel? = null): Zap {
        val note = if (entries.isEmpty()) "No matches on right now" else null
        step(from, match, down)?.let { return Zap(it.channel, contextFor(it.channel), note) }
        return Zap(orElse?.takeIf { !match || entries.isEmpty() }, ZapContext.Group, note)
    }

    /**
     * One step [down] (or up) from [from], a channel of [at] (its match, unless the list says which row): to the next
     * match's first channel when [match], else to its match's next channel, or on through the matches when it shows on
     * one. From outside Live now, the first (or last) match. Wraps round at the ends when [wrap]; null with nowhere to go.
     */
    fun step(from: Channel?, match: Boolean, down: Boolean, wrap: Boolean = true, at: LiveEntry? = from?.let(::matchOf)): Step? {
        val i = entries.indexOf(at)
        if (at == null || i < 0) return (if (down) entries.firstOrNull() else entries.lastOrNull())?.let { Step(it, it.tune) }
        if (!match && at.channels.size > 1) return at.channels.next(at.channels.indexOfFirst { it.family == from?.family }, down, wrap)?.let { Step(at, it) }
        return entries.next(i, down, wrap)?.let { Step(it, it.tune) }
    }
}

/** The item after (or before) the [i]th, wrapping round when [wrap]; null when there is none. */
private fun <T> List<T>.next(i: Int, down: Boolean, wrap: Boolean): T? {
    val j = i + if (down) 1 else -1
    return if (size < 2 || (!wrap && j !in indices)) null else this[j.mod(size)]
}

/**
 * Live now at [nowSec] from [guide], off the main thread; null when the guide was swapped (and the old file closed)
 * mid-read after a download. The one way launch, the player and the channel list work it out.
 */
suspend fun Feed.liveNow(guide: GuideDb?, scores: Map<String, MatchState>, nowSec: Long = System.currentTimeMillis() / 1000): LiveNow? =
    read(guide, scores, nowSec) { it.airingMatches(nowSec) }

/** The channel list's Today: every match airing from [nowSec] until [until], as [liveNow] lists them. */
suspend fun Feed.todayMatches(guide: GuideDb?, scores: Map<String, MatchState>, nowSec: Long, until: Long): List<LiveEntry>? =
    read(guide, scores, nowSec) { it.dayMatches(nowSec, until) }?.matches

private suspend fun Feed.read(guide: GuideDb?, scores: Map<String, MatchState>, nowSec: Long, airing: (GuideDb) -> List<Airing>): LiveNow? =
    withContext(Dispatchers.IO) {
        runCatching { liveNow(guide?.let(airing).orEmpty(), guide?.crests.orEmpty(), nowSec, scores) }.getOrNull()
    }

/**
 * Live now from the guide's [airing] matches: one row per (normalized title, start) on a channel in a
 * 🏆 group, by kick-off, each with its channels best first ([BEST_FIRST]), every one on its family's
 * top-ranked feed, abroad ones only when their picture holds up ([withinBar]). Then 🏆 event slots whose
 * name reads as a fixture, one per name. [crests] (the guide's, by title) tell titles in other languages apart. An event
 * slot the server placed on a real fixture ([Channel.kickoff]) is that match while it's on, at [nowSec], and isn't listed otherwise.
 * Matches come biggest first ([importance], with the live [scores]), then by kick-off; one the [scores] say has finished goes last, and [FINISHED_FOR] later out.
 */
fun Feed.liveNow(
    airing: List<Airing>, crests: Map<String, Crests> = emptyMap(), nowSec: Long = System.currentTimeMillis() / 1000,
    scores: Map<String, MatchState> = emptyMap(),
): LiveNow {
    val byTvgId = airing.groupBy { it.tvgId }
    val trophy = channels.filter { it.group.startsWith(TROPHY) }
    // Once per channel: its 🏆 copies share the listing. Other channels with the same title join it in sameMatchOnce.
    val seen = HashSet<Triple<String, String, Long>>()
    val matches = buildList {
        for (c in trophy) {
            if (c.tvgId.isEmpty()) continue
            for (a in byTvgId[c.tvgId].orEmpty()) {
                if (seen.add(Triple(c.family, a.norm, a.programme.start))) add(LiveEntry(a.programme.title, a.programme, c, bestOf(c), a.comp))
            }
        }
        // Its programme is the match's span; the guide's crests table holds its name's teams, so it joins the guide's rows of the match.
        for (c in channels.filter { it.slot && it.kickoff?.let { k -> nowSec in k - SLOT_BEFORE..k + SLOT_AFTER } == true }.distinctBy { it.family }) {
            add(LiveEntry(c.name, Programme(c.kickoff!!, c.kickoff + SLOT_AFTER, c.name, "", false, true), c, bestOf(c), c.comp))
        }
    }
    // An event channel named for a confirmed match, in any group ("Live | Atlético Madrid vs. Barcelona | … | DE: SOCCER PPV
    // 104"), is listed under it: a team word from each side, so the club channel "LA LIGA - ATLETICO MADRID" is not. The
    // sides are as any of the match's titles names them, or in English as its crests do ("UEFA | 06 - Croatia vs Czechia"
    // when the titles say "Czech Republic" and "Chéquia").
    val named = channels.filter { it.slot && it.fixture }.associateWith { teamWords(it.name) }
    val folded = HashSet<String>()
    val confirmed = sameMatchOnce(matches, crests).map { (m, titles) ->
        val english = crests[m.programme!!.title]?.let { c -> teamWords(c.homeName.orEmpty()) to teamWords(c.awayName.orEmpty()) }
        val sides = titles.mapNotNull { sidesOf(fixtureOf(it)) } + listOfNotNull(english?.takeIf { it.first.isNotEmpty() && it.second.isNotEmpty() })
        if (sides.isEmpty()) return@map m
        val more = named.filter { (_, w) -> sides.any { (home, away) -> w.any { it in home } && w.any { it in away } } }.keys
        folded += more.map { it.family }
        val alsoOn = (m.alsoOn + more.map { bestOf(it) }).distinctBy { it.family }.filter { it.family != m.tune.family }
        m.copy(alsoOn = alsoOn)
    }.filter { m ->
        // Full time by the scoreboards: gone [FINISHED_FOR] after, though its channels' guide slot runs on into the coverage.
        val key = crests[m.programme!!.title]?.key ?: return@filter true
        if (scores[key]?.state != "post") return@filter true
        nowSec - finishedAt.getOrPut(key) { nowSec } < FINISHED_FOR
    }.map { m ->
        val all = withinBar((listOf(m.tune) + m.alsoOn).sortedWith(BEST_FIRST))
        m.copy(tune = all.first(), alsoOn = all.drop(1))
    }.sortedWith(compareByDescending<LiveEntry> { importance(it, crests, scores) }.thenBy { it.programme!!.start })
    val listed = confirmed.flatMapTo(HashSet()) { m -> (listOf(m.tune) + m.alsoOn).map { it.family } }
    val slots = trophy.filter { it.slot && it.fixture && it.kickoff == null && it.family !in folded && it.family !in listed }
        .distinctBy { it.name }.map { LiveEntry(it.name, null, it, bestOf(it)) }
    return LiveNow(confirmed, slots)
}

/**
 * How much a match is worth watching: its two squads' value ([Crests.worth]), half as much again while it looks exciting
 * by its live score: close late on (60' or later, a goal or less between the sides) or four goals or more. A finished
 * match, in its last [FINISHED_FOR], is worth nothing.
 */
private fun importance(m: LiveEntry, crests: Map<String, Crests>, scores: Map<String, MatchState>): Double {
    val guide = crests[m.programme!!.title] ?: return 0.0
    val state = guide.key?.let(scores::get)
    val c = guide.live(state)
    if (state?.state == "post") return 0.0
    val s = state?.takeIf { it.state == "in" }
    val minute = s?.clock?.takeWhile(Char::isDigit)?.toIntOrNull() ?: 0 // "HT" is no minute
    val exciting = s != null && ((minute >= 60 && abs(s.hs - s.away) <= 1) || s.hs + s.away >= 4)
    return c.worth * if (exciting) 1.5 else 1.0
}

/**
 * Where Today ends: 04:00 local, as a TV day does, so a late kick-off abroad is still tonight's. Before 04:00 it is
 * that morning's 04:00, the end of the night still running.
 */
fun dayEnd(nowSec: Long): Long {
    val now = java.time.Instant.ofEpochSecond(nowSec).atZone(java.time.ZoneId.systemDefault())
    val four = now.toLocalDate().atTime(DAY_ENDS_AT, 0).atZone(now.zone)
    return (if (now.isBefore(four)) four else four.plusDays(1)).toEpochSecond()
}
private const val DAY_ENDS_AT = 4

/** How long a finished match stays in Live now (last), from when the app first saw its full time; then [finishedAt] by its key. */
private const val FINISHED_FOR = 15 * 60L
private val finishedAt = java.util.concurrent.ConcurrentHashMap<String, Long>()

/** A slot placed on a fixture is that match from a quarter-hour before kick-off to the end of its extra time. */
private const val SLOT_BEFORE = 15 * 60L
private const val SLOT_AFTER = 135 * 60L

/**
 * A match's channels as its 🏆 group orders them: always-on channels before event slots (an idle slot's marker
 * can't be verified), steady before ones the provider keeps letting down, then the server's effective picture
 * ([Picture]), then language.
 */
private val PICTURE = compareBy(BETTER_PICTURE) { c: Channel -> c.pic }
private val BEST_FIRST = compareBy<Channel>({ it.slot }, { it.flaky }).then(PICTURE).thenBy { languageRank(it) }

/**
 * A match's channels from outside the preferred regions only when 1080p or better and at least as good a
 * picture as its worst in-region channel; all of them when no in-region channel shows it. Order is kept.
 */
internal fun withinBar(channels: List<Channel>): List<Channel> {
    val worst = channels.filter { !it.abroad }.maxWithOrNull(PICTURE) ?: return channels
    return channels.filter { !it.abroad || (it.pic.h >= 1080 && PICTURE.compare(it, worst) <= 0) }
}

/** English (UK and Ireland before the US), then Arabic, then German and Spanish, then the rest. */
private fun languageRank(c: Channel) = when (feedFlag(c)) {
    "🇬🇧", "🇮🇪" -> 0
    "🇺🇸", "🇨🇦", "🇦🇺", "🇳🇿" -> 1
    "🇪🇬" -> 2
    "🇩🇪", "🇪🇸" -> 3
    else -> 4
}

/** A fixture's two sides as team words ("Atletico Madrid vs Barcelona" → atletico madrid, barcelona), or null. */
private fun sidesOf(fixture: String): Pair<Set<String>, Set<String>>? {
    val parts = VERSUS.find(fixture)?.let { listOf(fixture.take(it.range.first), fixture.drop(it.range.last + 1)) }
        ?: fixture.split(" - ").filter { teamWords(it).isNotEmpty() }.takeIf { it.size == 2 } ?: return null
    return (teamWords(parts[0]) to teamWords(parts[1])).takeIf { it.first.isNotEmpty() && it.second.isNotEmpty() }
}

/**
 * Broadcasters title one match differently ("Live: LaLiga - Athletic Bilbao - Real Sociedad",
 * "Athletic Bilbao vs Real Sociedad - Spanish La Liga", "Spagna - Inghilterra"), so rows are one match when they share
 * the competition, overlap in time and either name two of the same teams' words or, by the server's [crests], the same
 * two teams in any language and order. The first row (best channel) is kept; it shows the clearest title of the group
 * (a "v"/"vs" one, then the shortest) and the programme of the first row whose teams the server knows, so the match
 * gets its crests and score. Each comes with every title of its group.
 */
private fun sameMatchOnce(matches: List<LiveEntry>, crests: Map<String, Crests>): List<Pair<LiveEntry, List<String>>> {
    // By index, worked out once each: an entry's hash walks its programme and channels, and the TV takes seconds over it.
    val teams = matches.map { m -> crests[m.programme!!.title]?.key?.split('|')?.filter { it.isNotEmpty() }?.toSet()?.takeIf { it.size == 2 } }
    val words = matches.map { fixtureWords(it.title) }
    val groups = mutableListOf<MutableList<Int>>()
    for ((i, m) in matches.withIndex()) {
        val same = teams[i]
        val group = groups.firstOrNull { g ->
            val first = matches[g.first()]
            first.comp == m.comp && first.programme!!.start < m.programme!!.stop && m.programme.start < first.programme.stop &&
                ((words[g.first()] intersect words[i]).size >= 2 || (same != null && g.any { teams[it] == same }))
        }
        if (group != null) group += i else groups += mutableListOf(i)
    }
    return groups.map { ids ->
        val g = ids.map(matches::get)
        // A guide title before an event slot's name ("UEFA | 08 - Spain vs England 7:45pm").
        val title = g.sortedWith(compareBy({ it.via.slot }, { !VERSUS.containsMatchIn(it.title) }, { it.title.length })).first().title
        val programme = ids.firstOrNull { teams[it] != null }?.let { matches[it].programme } ?: g.first().programme
        g.first().copy(title = fixtureOf(title), programme = programme, alsoOn = g.drop(1).map { it.tune }.distinctBy { it.family }.filter { it.family != g.first().tune.family }) to
            g.map { it.programme!!.title }
    }
}

private val VERSUS = Regex("\\s(v|vs\\.?)\\s", RegexOption.IGNORE_CASE)
private val LIVE_PREFIX = Regex("^live\\b\\s*[:\\-]?\\s*", RegexOption.IGNORE_CASE)
private val SUPERSCRIPT = Regex("[\\u1D2C-\\u1DBF\\u2C7D\\u2070-\\u209F\\u00B2\\u00B3\\u00B9]+")

/** A guide title without the broadcaster's superscript markers ("Eagles @ Commanders ᴸᶦᵛᵉ"). */
internal fun cleanTitle(title: String): String = title.replace(SUPERSCRIPT, "").trim()

/**
 * A programme's title as the banner and rows show it: a live match by its fixture, and a re-run titled
 * fixture first ("Leeds United vs Tottenham Hotspur - English Premier League 2026/2027 - Week 10") by
 * the fixture too; a highlights or coverage title ("LALIGA Match Highlights: Real Betis v Malaga") stays whole.
 */
internal fun shownTitle(p: Programme): String {
    if (p.match) return fixtureOf(p.title)
    val head = p.title.substringBefore(" - ")
    return cleanTitle(if (VERSUS.containsMatchIn(head) && ':' !in head) head else p.title)
}

/**
 * Just the fixture from a broadcaster's title: "LALIGA EA SPORTS 2026/2027 MD11 : Getafe CF vs
 * Sevilla FC" → "Getafe CF vs Sevilla FC", "Athletic Bilbao vs Real Sociedad - Spanish LaLiga
 * 2026/2027 - Week 11" → "Athletic Bilbao vs Real Sociedad". Other titles are cleaned like channel names.
 */
internal fun fixtureOf(title: String): String {
    var t = title.replace(SUPERSCRIPT, "").replace(LIVE_PREFIX, "").trim()
    t.substringAfterLast(":", "").trim().let { if (it.contains(" - ") || VERSUS.containsMatchIn(it)) t = it }
    if (VERSUS.containsMatchIn(t)) return t.split(" - ").firstOrNull { VERSUS.containsMatchIn(it) }?.trim() ?: t
    // No fixture: a coverage title, often shouted with a feed prefix ("IT: DAZN DIRETTA GOL SERIE A HD").
    return if (t.contains(" - ")) t else displayName(t)
}
/** Words that name a competition, the sport or the coverage, never a team ("Fotball: UEFA Nations League - …"). */
private val NOT_TEAM = setOf(
    "live", "liga", "laliga", "league", "premier", "spanish", "english", "italian", "german", "french", "serie",
    "bundesliga", "ligue", "champions", "europa", "conference", "football", "sports", "sport", "primera", "primeira",
    "matchday", "round", "final", "copa", "coppa", "cup", "pokal", "championship",
    "uefa", "fifa", "nations", "world", "euro", "qualifiers", "qualifier", "qualifying", "qualification", "friendly", "international",
    "soccer", "fotball", "futebol", "fussball", "futbol", "calcio", "voetbal", "fodbold", "fotboll", "piłka", "pilka", "nozna", "mecz",
    "narodow", "naciones", "nacoes", "kick",
)
/** A match title's team words: its fixture's two sides where it names them, else every word but [NOT_TEAM]'s. */
private fun fixtureWords(title: String): Set<String> = sidesOf(fixtureOf(title))?.let { (home, away) -> home + away } ?: teamWords(title)
private val WORD = Regex("\\p{L}{4,}")
/** Worked out once a title: Live now asks for every event slot's each time it is worked out. */
private val teamWordsOf = java.util.concurrent.ConcurrentHashMap<String, Set<String>>()
private fun teamWords(title: String): Set<String> = teamWordsOf.getOrPut(title) {
    WORD.findAll(searchNorm(title))
        .map { it.value }.filterNot { it in NOT_TEAM }.toSet()
}

private fun Feed.bestOf(channel: Channel) = familyMembers(channel.family).firstOrNull() ?: channel

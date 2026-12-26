package com.mohamed3on.iptv.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

private fun nowSec() = System.currentTimeMillis() / 1000

/** The time now (epoch s), then on each minute. Collect it only while on screen: its wait doesn't count standby, so one kept through it stays on yesterday's minute. */
fun minutes(): Flow<Long> = flow {
    while (true) {
        emit(nowSec())
        delay(60_000 - System.currentTimeMillis() % 60_000)
    }
}

/**
 * What live TV shows, worked out off the main thread, once for everyone who shows it, and kept while the app's process
 * lives: the channels as arranged, Live now and Today. A wake from standby shares a starved TV with every other app's, and
 * there the same work in the first frame blocked it for seconds.
 */
class LiveBoard(private val sync: LiveSync, private val lineup: Lineup, private val scores: LiveScores) {
    private val _feed = MutableStateFlow<Feed?>(null)
    /** The channels in the owner's order, idle event-only ones hidden; null until a channel list is loaded. */
    val feed: StateFlow<Feed?> = _feed
    private val _live = MutableStateFlow<LiveNow?>(null)
    /** Live now as last worked out ([update]); null until it first is. */
    val live: StateFlow<LiveNow?> = _live
    private val _today = MutableStateFlow<List<LiveEntry>?>(null)
    /** Every match of the day still on or to come, as [follow] last worked it out. */
    val today: StateFlow<List<LiveEntry>?> = _today

    private val lock = Mutex()
    private val arranging = Mutex()
    /** [source] in the owner's order as of the lineup's [version], with its event-only families; kept between visits. */
    private class Arranged(val source: Feed, val version: Int, val feed: Feed, val events: Map<String, List<String>>)
    private var arranged: Arranged? = null
    /** What [live] was worked out from. */
    private var from: List<Any?>? = null

    /** Back on screen: Live now and Today as they were left, without what has ended since; null when nothing is left of them. */
    fun reopen() {
        val on = { e: LiveEntry -> e.programme!!.stop > nowSec() }
        _live.value = _live.value?.let { it.copy(matches = it.matches.filter(on)) }?.takeIf { it.matches.isNotEmpty() }
        _today.value = _today.value?.filter(on)?.takeIf { it.isNotEmpty() }
    }

    /** Keeps [feed] current while live TV is on screen. */
    suspend fun run() = combine(sync.state, lineup.version, sync.guide, minutes()) { _, _, _, _ -> }.conflate().collect { arrange() }

    /** [feed] and Live now as of this minute, before live TV is on screen. */
    suspend fun warm() {
        arrange()
        update()
    }

    private suspend fun arrange() = withContext(Dispatchers.Default) {
        arranging.withLock {
            val feed = (sync.state.value as? FeedState.Ready)?.feed ?: return@withLock
            val v = lineup.version.value
            val same = arranged?.takeIf { it.source === feed && it.version == v }
            val a = same ?: Arranged(feed, v, lineup.applyTo(feed), eventOnlyFamilies(feed)).also { arranged = it }
            val hidden = idleEvents(a.events, sync.guide.value, nowSec())
            if (same == null || hidden != _feed.value?.hidden) _feed.value = a.feed.copy(hidden = hidden).also(Feed::warm)
        }
    }

    /** Live now for this minute, the guide and the scores as they are; worked out only when one of them changed. */
    suspend fun update(): LiveNow? = withContext(Dispatchers.Default) {
        lock.withLock {
            val feed = _feed.value ?: return@withLock null
            val now = nowSec()
            val guide = sync.guide.value
            val scores = scores.scores.value
            val inputs = listOf(feed.channels, guide, scores, now / 60)
            // A guide swapped mid-read (null) keeps what is shown.
            if (inputs != from) feed.liveNow(guide, scores, now)?.let {
                _live.value = it
                from = inputs
            }
            _live.value
        }
    }

    /** Keeps Live now and Today current while the channel list is open: each minute, and as the scores, guide or channels change. */
    suspend fun follow() = combine(_feed, sync.guide, scores.scores, minutes()) { feed, _, _, now -> feed to now }.conflate().collect { (feed, now) ->
        update()
        feed?.todayMatches(sync.guide.value, scores.scores.value, now, dayEnd(now))?.let { _today.value = it }
    }
}

/** Each family whose every feed is event-only, with the guide ids its feeds carry. */
private fun eventOnlyFamilies(feed: Feed): Map<String, List<String>> =
    feed.channels.groupBy { it.family }
        .filterValues { feeds -> feeds.all(::isEventOnly) }
        .mapValues { (_, feeds) -> feeds.map { it.tvgId }.filter(String::isNotEmpty).distinct() }

/** The event-only families with nothing on in the guide at [nowSec]; none while there is no guide. */
private fun idleEvents(events: Map<String, List<String>>, guide: GuideDb?, nowSec: Long): Set<String> {
    if (events.isEmpty() || guide == null) return emptySet()
    // The guide can be swapped (and the old file closed) mid-read after a download.
    val on = runCatching { guide.nowNextFor(events.values.flatten(), nowSec) }.getOrNull() ?: return emptySet()
    return events.filterValues { ids -> ids.none { on[it]?.now?.let { p -> !p.synthetic } == true } }.keys
}

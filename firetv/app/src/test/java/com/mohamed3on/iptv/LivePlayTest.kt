package com.mohamed3on.iptv

import com.mohamed3on.iptv.data.Channel
import com.mohamed3on.iptv.data.Feed
import com.mohamed3on.iptv.data.ProviderRoute
import com.mohamed3on.iptv.data.Route
import com.mohamed3on.iptv.data.RouteKind
import com.mohamed3on.iptv.player.Cushion
import com.mohamed3on.iptv.player.LivePlay
import com.mohamed3on.iptv.player.LivePlayer
import com.mohamed3on.iptv.player.LiveQuality
import com.mohamed3on.iptv.player.LiveReports
import com.mohamed3on.iptv.player.Phase
import com.mohamed3on.iptv.player.Shift
import com.mohamed3on.iptv.player.StreamPlayer
import com.mohamed3on.iptv.player.StreamSession
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A player whose readings the test sets: what arrives each second, and when it plays. */
private class FakeLive : LivePlayer {
    private var listener: StreamPlayer.Listener? = null
    override var buffering = false
    override var buffered = 2_000L
    override var position = 0L
    override var bytesLoaded = 0L
    override val cushion = Cushion()

    override fun open(url: String) {
        position = 0
        buffered = 2_000
    }

    override fun stop() {}

    override fun setListener(listener: StreamPlayer.Listener?) {
        this.listener = listener
    }

    fun play() = listener!!.onPlaying()
}

/** A live stream's play wired to a real session (#36): downshift and back, its labels, the first-minute rule. */
@OptIn(ExperimentalCoroutinesApi::class)
class LivePlayTest {
    private val provider = ProviderRoute("http://plain.test", "http://vpn.test", "u", "p")
    private fun ch(id: Int, family: String, rank: Int, mbps: Float? = null) =
        Channel(id = id, name = "C$id", group = "G", home = "G", family = family, rank = rank, mbps = mbps)

    private class Rig(val play: LivePlay, val session: StreamSession, val player: FakeLive, val events: MutableList<String>)

    private fun TestScope.rig(): Rig {
        val route = Route(MapStore(), MutableStateFlow(false), backgroundScope)
        runCurrent()
        val player = FakeLive()
        val session = StreamSession(player, route, backgroundScope) { testScheduler.currentTime }
        val events = mutableListOf<String>()
        val reports = object : LiveReports {
            override fun rebuffer(feed: Channel, network: Float?, stream: Float?, route: RouteKind, cushionMs: Long) { events += "rebuffer ${feed.id}" }
            override fun shift(from: Channel, move: Shift) { events += "${if (move is Shift.Down) "down" else "up"} ${from.id}>${move.to.id}" }
            override fun reportBitrate(feed: Channel, mbps: Float) { events += "bitrate ${feed.id} at ${testScheduler.currentTime / 1000}" }
            override fun reportQuality(feed: Channel, q: LiveQuality, onStored: () -> Unit) {}
        }
        return Rig(LivePlay(session, player, reports, { RouteKind.Plain }, { testScheduler.currentTime }), session, player, events)
    }

    /** A second of playing: [media] ms of picture arrives (1000 keeps up), [bytes] of stream; then a reading. */
    private fun TestScope.second(r: Rig, media: Long = 1_000, bytes: Long = 500_000) {
        r.player.position += 1_000
        r.player.buffered += media - 1_000
        r.player.bytesLoaded += bytes
        advanceTimeBy(1_000)
        runCurrent()
        r.play.read()
    }

    @Test fun `a line too slow for the feed steps down to a lighter one, then back up once it has held`() = runTest {
        val r = rig()
        val heavy = ch(1, "f", 0, mbps = 8f)
        val light = ch(2, "f", 1, mbps = 3f)
        r.session.zap(heavy, Feed(listOf("G"), provider, listOf(heavy, light)))
        runCurrent()
        r.player.play()
        r.player.buffered = 7_000
        // 4 Mbps of line for an 8 Mbps feed: 0.7 s of picture a second, the buffer draining
        repeat(20) { if ("down 1>2" !in r.events) second(r, media = 700) }
        assertEquals(listOf("down 1>2"), r.events)
        assertEquals(light, r.session.state.value.feed)
        r.player.play()
        second(r, bytes = 375_000)
        assertEquals("Lighter feed · network 4.0 of 8.0 Mbps", r.play.health.value?.reason)
        // 15 minutes on the lighter feed without falling behind: the original again
        repeat(15 * 60 + 5) { if ("up 2>1" !in r.events) second(r, bytes = 375_000) }
        assertEquals(listOf("down 1>2", "up 2>1"), r.events.filterNot { it.startsWith("bitrate") })
        assertEquals(heavy, r.session.state.value.feed)
    }

    @Test fun `a channel that played and reopens is Reconnecting, a new tune is Tuning, which says nothing`() = runTest {
        val r = rig()
        val a = ch(1, "f", 0)
        val other = ch(3, "g", 0)
        val feed = Feed(listOf("G"), provider, listOf(a, other))
        r.session.zap(a, feed)
        runCurrent()
        r.play.read()
        assertNull("tuning: the banner says so", r.play.health.value)
        r.player.play()
        second(r)
        assertNotNull(r.play.health.value)
        // Data stops: the session's watchdog reopens the feed
        repeat(30) {
            if (r.session.state.value.phase == Phase.Playing) {
                advanceTimeBy(1_000)
                runCurrent()
                r.play.read()
            }
        }
        assertEquals(Phase.Connecting, r.session.state.value.phase)
        assertEquals("Reconnecting", r.play.health.value?.reason)
        r.session.zap(other, feed)
        advanceTimeBy(1_000)
        runCurrent()
        r.play.read()
        assertNull(r.play.health.value)
    }

    @Test fun `a feed's bitrate is reported once it has played a minute`() = runTest {
        val r = rig()
        val a = ch(1, "f", 0)
        r.session.zap(a, Feed(listOf("G"), provider, listOf(a)))
        runCurrent()
        r.player.play()
        val from = testScheduler.currentTime / 1000
        repeat(70) { second(r) }
        val first = r.events.first { it.startsWith("bitrate") }
        assertEquals("bitrate 1 at ${from + 61}", first)
        assertTrue(r.events.none { it.startsWith("down") || it.startsWith("rebuffer") })
    }
}

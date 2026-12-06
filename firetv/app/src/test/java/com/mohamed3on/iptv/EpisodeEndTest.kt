package com.mohamed3on.iptv

import com.mohamed3on.iptv.data.Episode
import com.mohamed3on.iptv.player.EpisodeEnd
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The end of an episode (#33): the next one's card over the credits, OK and Back over it, the end of the file, the show moving on once. */
class EpisodeEndTest {
    private val sec = 1_000L
    private val dur = 2_400 * sec
    private val second = Episode(id = 4, titleId = "tv:1:s1e2", season = 1, episode = 2)
    private val moved = mutableListOf<String>()
    private var autoplay = true
    private fun end(next: Episode? = second) = EpisodeEnd(next, { autoplay }) { moved += it.titleId }

    @Test fun `known credits bring the card at their start, and its fill runs out at the end of the file`() {
        val end = end()
        val credits = 2_200 * sec
        assertNull(end.card(credits - sec, dur, credits))
        assertEquals(0f, end.card(credits, dur, credits))
        assertEquals(0.5f, end.card(2_300 * sec, dur, credits))
        assertNull("the file has ended", end.card(dur, dur, credits))
    }

    @Test fun `without credits, or ones outside the file's last 30 percent, the card comes 20 s before the end`() {
        val end = end()
        for (credits in listOf(null, 600 * sec)) {
            assertNull(end.card(dur - 21 * sec, dur, credits))
            assertEquals(0f, end.card(dur - 20 * sec, dur, credits))
            assertEquals(0.5f, end.card(dur - 10 * sec, dur, credits))
        }
        assertNull("no duration yet", end.card(0, 0, null))
    }

    @Test fun `Back over the credits keeps them without the card, OK plays the next episode once`() {
        val back = end()
        back.dismiss()
        assertNull(back.card(dur - 5 * sec, dur, null))
        assertFalse(back.accept())

        val ok = end()
        assertTrue(ok.accept())
        assertNull("the card goes", ok.card(dur - 5 * sec, dur, null))
        assertFalse("a second OK does nothing", ok.accept())
    }

    @Test fun `the end of the file plays the next episode with Autoplay on, and moves the show on exactly once either way`() {
        val on = end()
        on.moveOn() // finished over the credits first
        assertTrue(on.ended())
        assertEquals(listOf(second.titleId), moved)

        moved.clear()
        autoplay = false
        val off = end()
        assertFalse(off.ended())
        off.moveOn()
        assertEquals(listOf(second.titleId), moved)
    }

    @Test fun `a film or a last episode has no card and nothing to move on to`() {
        val last = end(next = null)
        assertNull(last.card(dur - 5 * sec, dur, null))
        assertFalse(last.accept())
        assertFalse(last.ended())
        last.moveOn()
        assertTrue(moved.isEmpty())
    }
}

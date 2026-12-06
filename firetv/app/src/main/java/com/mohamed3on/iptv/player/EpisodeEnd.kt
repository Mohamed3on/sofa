package com.mohamed3on.iptv.player

import com.mohamed3on.iptv.data.Episode

/** Set when the owner turned Autoplay next episode off (Options); shared by their devices. */
const val NO_AUTOPLAY = "movies.noAutoplay"

/** Without known credits, the card comes this long before the end. */
private const val CREDITS_FALLBACK_MS = 20_000L

/**
 * The end of an episode with [next] after it (none for a film or a last episode), #33: the next one's card over the end
 * credits and how far its countdown has run, OK and Back over it, what the end of the file does ([autoplay]), and the
 * show moving on to [next] ([moveShowOn]) exactly once. The player screen polls [card] with the position and draws it.
 */
class EpisodeEnd(private val next: Episode?, private val autoplay: () -> Boolean, private val moveShowOn: (Episode) -> Unit) {
    private var dismissed = false
    private var moved = false

    /**
     * The card at [position] of [duration]: its countdown so far (0 → 1, at the file's end), or null while it doesn't show.
     * It shows from the end [credits], trusted only in the file's last 30% (the box's times are for the episode, and a
     * different cut can move them), else from [CREDITS_FALLBACK_MS] before the end.
     */
    fun card(position: Long, duration: Long, credits: Long?): Float? {
        if (next == null || dismissed || duration <= 0) return null
        val from = credits?.takeIf { it in (duration * 7 / 10) until duration } ?: (duration - CREDITS_FALLBACK_MS)
        if (position !in from until duration) return null
        return ((position - from).toFloat() / (duration - from)).coerceIn(0f, 1f)
    }

    /** OK over the card: whether the next episode plays now; the card goes, and a second OK does nothing. */
    fun accept(): Boolean {
        if (next == null || dismissed) return false
        dismissed = true
        return true
    }

    /** Back over the card: the credits play on without it. */
    fun dismiss() {
        dismissed = true
    }

    /** The episode is done with (finished, or skipped for the next): the show continues from [next], once. */
    fun moveOn() {
        if (next == null || moved) return
        moved = true
        moveShowOn(next)
    }

    /** The end of the file: the show moves on, and whether [next] plays now (Autoplay on) rather than back to the titles. */
    fun ended(): Boolean {
        moveOn()
        return next != null && autoplay()
    }
}

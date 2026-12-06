package com.mohamed3on.iptv.player

import com.mohamed3on.iptv.data.Channel
import com.mohamed3on.iptv.data.ChannelIdentity
import com.mohamed3on.iptv.data.RouteKind
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine

/** The main live player as a [LivePlay] reads it: what its session drives, and the buffer it keeps. */
interface LivePlayer : StreamPlayer {
    /** Playing but out of picture to show. */
    val buffering: Boolean
    /** Picture buffered ahead, in ms. */
    val buffered: Long
    /** The picture a rebuffer waits for, grown by each one. */
    val cushion: Cushion
}

/** Where a live play's events and measurements go ([Telemetry] in the app). */
interface LiveReports {
    fun rebuffer(feed: Channel, network: Float?, stream: Float?, route: RouteKind, cushionMs: Long)
    fun shift(from: Channel, move: Shift)
    fun reportBitrate(feed: Channel, mbps: Float)
    fun reportQuality(feed: Channel, q: LiveQuality, onStored: () -> Unit)
}

/**
 * A live stream's play (#36), the live counterpart to [FilmPlay]: [session]'s stream read off [player] each second
 * into [health] (Tuning on a fresh tune, Reconnecting when a channel that played reopens), each rebuffer growing the
 * cushion and reported with the line's speed, a step to a lighter feed of the channel when the line can't carry it
 * and back once it has held ([Downshift], which channel stepped down and why), a feed's bitrate reported once it has
 * played a minute (so it is settled), and its measured quality ([quality], reported once per feed). [now] is
 * elapsedRealtime in the app.
 */
class LivePlay(
    private val session: StreamSession,
    private val player: LivePlayer,
    private val reports: LiveReports,
    private val route: () -> RouteKind,
    private val now: () -> Long,
) {
    private val _health = MutableStateFlow<Health?>(null)
    /** How the stream is doing (health dot, info view); null when there is nothing to say. */
    val health: StateFlow<Health?> = _health.asStateFlow()
    private val _quality = MutableStateFlow<Pair<Int, LiveQuality>?>(null)
    /** The playing feed's measured quality (feed id to reading), for the banner's live badges. */
    val quality: StateFlow<Pair<Int, LiveQuality>?> = _quality.asStateFlow()

    /** The channel last seen playing: reopening it is reconnecting, anything else is tuning. */
    private var played: ChannelIdentity? = null
    /** The feed playing, and since when. */
    private var playingSince: Pair<Int, Long>? = null
    private val downshift = Downshift(now)
    /** The channel stepped down to a lighter feed, and why. */
    private var lighter: Pair<ChannelIdentity?, String>? = null
    private val model = HealthModel(onRebuffer = { network, stream ->
        val cushion = player.cushion.onRebuffer(now())
        session.state.value.feed?.let {
            reports.rebuffer(it, network, stream, route(), cushion)
            shift(it, downshift.rebuffered(it, session.family, network, stream, session::usable))
        }
    })

    /** Reads the player each second until cancelled. */
    suspend fun run(): Nothing {
        while (true) {
            read()
            delay(READ_MS)
        }
    }

    /** One reading of the player. */
    fun read() {
        val st = session.state.value
        val feed = st.feed
        val requested = st.requested
        if (st.phase == Phase.Playing) played = requested?.identity
        val phase = when (st.phase) {
            Phase.Playing -> StreamPhase.Playing
            Phase.Connecting -> if (requested != null && requested.identity == played) StreamPhase.Reconnecting else StreamPhase.Tuning
            else -> null // the problem card says what is wrong
        }
        val t = now()
        playingSince = if (st.phase != Phase.Playing || feed == null) null else playingSince?.takeIf { it.first == feed.id } ?: (feed.id to t)
        val h = if (phase == null || feed == null) null else model.next(
            HealthSample(
                at = t,
                phase = phase,
                feedId = feed.id,
                buffering = player.buffering,
                position = player.position,
                buffered = player.buffered,
                bytes = player.bytesLoaded,
                spare = feed.id != requested?.id,
                plainRoute = route() == RouteKind.Plain,
                cushionMs = player.cushion.resumeMs(t).takeIf { it > Cushion.BASE_MS },
                lighter = lighter?.takeIf { it.first == requested?.identity }?.second,
            ),
        )
        _health.value = h
        if (h != null && feed != null && st.phase == Phase.Playing) shift(feed, downshift.next(feed, session.family, h, session::usable))
        val stream = h?.stream
        if (stream != null && feed != null && playingSince?.let { t - it.second >= SETTLED_MS } == true) reports.reportBitrate(feed, stream)
    }

    /**
     * The playing feed's quality once its frame rate is known ([fps]), as [measure] reads it off the decoders; reported
     * once per feed, [onStored] when the server kept it (the feed order may then have changed).
     */
    suspend fun watchQuality(fps: Flow<Float?>, measure: (Float?) -> LiveQuality?, onStored: () -> Unit) {
        combine(fps, session.state) { f, st -> f to st }.collect { (f, st) ->
            val playing = st.feed?.takeIf { st.phase == Phase.Playing }
            val q = playing?.let { measure(f) }
            _quality.value = if (playing != null && q != null && f != null) playing.id to q else null
            if (playing != null && q != null) reports.reportQuality(playing, q, onStored)
        }
    }

    private fun shift(from: Channel, move: Shift?) {
        move ?: return
        session.switchFeed(move.to)
        reports.shift(from, move)
        lighter = (move as? Shift.Down)?.let { session.state.value.requested?.identity to it.reason }
    }

    private companion object {
        const val READ_MS = 1_000L
        /** A feed's bitrate is reported once it has played this long. */
        const val SETTLED_MS = 60_000L
    }
}

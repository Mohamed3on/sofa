package com.mohamed3on.iptv.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * A football match as ESPN's scoreboard has it (/api/app/matches): home and away score, [state] "pre", "in" or "post",
 * and the [clock] shown for it: the minute in play ("67'", "90'+6'"), "HT", "FT", or the kick-off time ("21:00").
 * [worth], [homeMark] and [awayMark] are SquadStat's as they are now, ahead of the guide's copy ([Crests.live]); null
 * from a box before them.
 */
@Serializable
data class MatchState(
    val hs: Int, @SerialName("as") val away: Int, val state: String, val clock: String,
    val worth: Double? = null, val homeMark: SideMark? = null, val awayMark: SideMark? = null,
)

/**
 * A side's SquadStat badges as the box sends them: form "top" or "bottom", the points [gap] in the [league] it is in, and
 * [cupGap] in the [cup] (Champions League or Europa League) it plays.
 */
@Serializable
data class SideMark(val form: String? = null, val gap: Double? = null, val league: String? = null, val cupGap: Double? = null, val cup: String? = null)

/** Today's scores by "homeKey|awayKey" (the guide's crests table), from the box every 30 s while [poll] runs. */
class LiveScores(private val server: SofaServer) {
    private val _scores = MutableStateFlow<Map<String, MatchState>>(emptyMap())
    val scores: StateFlow<Map<String, MatchState>> = _scores.asStateFlow()

    /** Asks the box once; a failed ask (false) keeps the last scores. */
    suspend fun ask(): Boolean = withContext(Dispatchers.IO) { server.get("matches") { json.decodeFromString<Map<String, MatchState>>(it.string()) } }
        .onSuccess { _scores.value = it }.isSuccess

    /** Asks the box now and every 30 s after, until cancelled; sooner after a failed ask, as on a wake the network comes back after the app. */
    suspend fun poll(): Nothing {
        while (true) delay(if (ask()) POLL_MS else RETRY_MS)
    }

    private companion object {
        const val POLL_MS = 30_000L
        const val RETRY_MS = 3_000L
        val json = Json { ignoreUnknownKeys = true }
    }
}

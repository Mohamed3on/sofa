package com.mohamed3on.iptv.system

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.mohamed3on.iptv.graph
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/**
 * The TV's screen came on ([Unmute], which runs from boot, sends it): the app's process starts, or is read back from swap,
 * and works out Live now for this minute, so opening Sofa a moment later finds it ready.
 */
class Warm : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val graph = context.graph
        val done = goAsync()
        graph.scope.launch {
            // Android gives a receiver 10 s.
            withTimeoutOrNull(9_000) {
                launch { graph.scores.ask() }
                graph.sync.loadCached()
                graph.board.warm()
            }
            done.finish()
        }
    }
}

package com.mohamed3on.iptv.system

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat
import kotlin.concurrent.thread

/**
 * Volume up on a soundbar muted from elsewhere (Alexa on a Sonos) only steps its volume over HDMI-CEC and leaves it
 * muted. The TV takes the volume keys itself, so what an app sees is the bar reporting a higher volume while the music
 * stream mirrors its mute: then this unmutes the bar (a Sonos over the network, else as the remote's Mute does), once the bar has settled. A Beam sent
 * Mute right behind the volume step unmutes, then mutes again as it finishes the step (CEC 7A:14 then 7A:94).
 * It runs in its own small process from boot, so it works over SmartTube and the launcher too, not only over Sofa.
 * Every volume or mute change also shows the [VolumeHud], and the screen coming on readies the app ([Warm]).
 */
class Unmute : Service() {
    private val audio by lazy { getSystemService(AudioManager::class.java) }
    private val main = Handler(Looper.getMainLooper())
    private val hud by lazy { VolumeHud(this) }
    // When the last Mute went out. A Beam idle for hours takes ~5 s to answer it, and a second Mute sent in that time
    // (more presses while it still reads muted) undoes the first, so the bar gets one Mute per wait.
    private var sentAt = -WAIT
    // A Sonos bar is unmuted over the network first: a Beam muted for a while can leave CEC keys unanswered for ~20 s.
    // Only without one does the CEC Mute go out (a late CEC Mute on top of the network unmute would mute it again).
    private val toggle = Runnable {
        if (!audio.isStreamMute(AudioManager.STREAM_MUSIC)) return@Runnable
        sentAt = SystemClock.uptimeMillis()
        thread {
            val sonos = Sonos.unmute(this@Unmute)
            Log.i("Unmute", if (sonos) "unmuted the Sonos over the network" else "no Sonos answered: CEC Mute")
            if (sonos) return@thread
            main.post {
                if (audio.isStreamMute(AudioManager.STREAM_MUSIC))
                    audio.adjustSuggestedStreamVolume(AudioManager.ADJUST_TOGGLE_MUTE, AudioManager.USE_DEFAULT_STREAM_TYPE, AudioManager.FLAG_SHOW_UI)
            }
        }
    }
    // The bar's last reported volume (0 if muted now): muting sends a broadcast whose own previous value is lower, so that reads as a rise.
    private var heard = 0
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.getIntExtra("android.media.EXTRA_VOLUME_STREAM_TYPE", -1) != AudioManager.STREAM_MUSIC) return
            hud.show(audio.getStreamVolume(AudioManager.STREAM_MUSIC), audio.isStreamMute(AudioManager.STREAM_MUSIC))
            if (intent.action == MUTE_CHANGED) return
            val volume = intent.getIntExtra("android.media.EXTRA_VOLUME_STREAM_VALUE", 0)
            val up = volume > heard
            heard = volume
            if (!up || !audio.isStreamMute(AudioManager.STREAM_MUSIC) || SystemClock.uptimeMillis() - sentAt < WAIT) return
            // From the last of a run of presses, so a held key toggles once.
            main.removeCallbacks(toggle)
            main.postDelayed(toggle, 500)
        }
    }

    private val screenOn = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = sendBroadcast(Intent(this@Unmute, Warm::class.java))
    }

    override fun onCreate() {
        super.onCreate()
        heard = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
        val filter = IntentFilter("android.media.VOLUME_CHANGED_ACTION").apply { addAction(MUTE_CHANGED) }
        ContextCompat.registerReceiver(this, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
        registerReceiver(screenOn, IntentFilter(Intent.ACTION_SCREEN_ON))
        thread { Sonos.find(this) }
    }

    override fun onDestroy() {
        unregisterReceiver(receiver)
        unregisterReceiver(screenOn)
        hud.remove()
        main.removeCallbacks(toggle)
        super.onDestroy()
    }

    // Every startForegroundService needs its own startForeground, not just the first: the app and the update broadcast
    // both start it, and the second, unanswered, made Android kill the process ~10 s later.
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val channel = NotificationChannel("unmute", "Volume up unmutes", NotificationManager.IMPORTANCE_MIN)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        val note = Notification.Builder(this, channel.id).setSmallIcon(android.R.drawable.ic_lock_silent_mode_off).build()
        startForeground(1, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        return START_STICKY
    }
    override fun onBind(intent: Intent?) = null

    /** Starts it at boot and after an update (which stops it); the app starts it too, so a fresh install needs no reboot. */
    class Boot : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = start(context)
    }

    companion object {
        private const val WAIT = 10_000L
        private const val MUTE_CHANGED = "android.media.STREAM_MUTE_CHANGED_ACTION"

        fun start(context: Context) {
            context.startForegroundService(Intent(context, Unmute::class.java))
        }
    }
}

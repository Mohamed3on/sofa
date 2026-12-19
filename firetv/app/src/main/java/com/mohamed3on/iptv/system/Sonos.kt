package com.mohamed3on.iptv.system

import android.content.Context
import android.util.Log
import java.net.DatagramPacket
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.MulticastSocket
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.net.URL

/**
 * Unmutes a Sonos soundbar over the network. A Beam muted for a while can leave HDMI-CEC keys unanswered for ~20 s,
 * while its own UPnP control answers at once (and it then tells the TV over CEC itself). Alexa's mute is the player's
 * RenderingControl mute, so SetMute 0 clears it.
 */
object Sonos {
    // Home-theatre players (Beam, Arc, Ray, Playbar) carry this service; other speakers in the house are left alone.
    private const val HT = "urn:schemas-upnp-org:service:HTControl:1"

    // The bars' addresses are kept on disk and looked up ahead of a press: a Beam idle and muted for long leaves an
    // SSDP search unanswered just when the press comes, while a request to its own address still reaches it.
    private fun prefs(context: Context) = context.getSharedPreferences("sonos", Context.MODE_PRIVATE)

    /** Looks for the soundbars and remembers them. Blocking: call off the main thread. */
    fun find(context: Context): Set<String> =
        discover().toSet().also { if (it.isNotEmpty()) prefs(context).edit().putStringSet("bars", it).apply() }

    /** True if a soundbar took the unmute. Blocking: call off the main thread. */
    fun unmute(context: Context): Boolean {
        val known = prefs(context).getStringSet("bars", emptySet())!!
        if (known.isNotEmpty() && known.all(::setUnmuted)) return true
        val bars = find(context)
        return bars.isNotEmpty() && bars.all(::setUnmuted)
    }

    private fun discover(): List<String> = runCatching {
        MulticastSocket().use { socket ->
            // Out on the home network's own interface: a VPN covering Sofa (NordVPN on the TV) leaves the LAN's
            // addresses out of its tunnel but takes multicast in, where the search reaches no one.
            NetworkInterface.getNetworkInterfaces().asSequence().firstOrNull {
                it.isUp && !it.isLoopback && !it.isPointToPoint && it.supportsMulticast() &&
                    it.inetAddresses.asSequence().any { a -> a is Inet4Address }
            }?.let { socket.networkInterface = it }
            val search = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 1\r\n" +
                "ST: urn:schemas-upnp-org:device:ZonePlayer:1\r\n\r\n"
            val bytes = search.toByteArray()
            socket.send(DatagramPacket(bytes, bytes.size, InetAddress.getByName("239.255.255.250"), 1900))
            socket.soTimeout = 1500
            val hosts = mutableSetOf<String>()
            val buf = ByteArray(2048)
            try {
                while (true) {
                    val reply = DatagramPacket(buf, buf.size)
                    socket.receive(reply)
                    hosts += reply.address.hostAddress ?: continue
                }
            } catch (_: SocketTimeoutException) {}
            // Each host on its own: other devices answer the search too (one at .21 answers every search), and their
            // failing :1400 must not throw away the Beam with them.
            hosts.filter { host ->
                runCatching { HT in http(host, "/xml/device_description.xml") }
                    .onFailure { Log.w("Unmute", "$host: $it") }.getOrDefault(false)
            }
                .also { Log.i("Unmute", "search: $hosts answered, bars $it") }
        }
    }.onFailure { Log.w("Unmute", "search failed", it) }.getOrDefault(emptyList())

    private fun setUnmuted(host: String) = runCatching {
        http(host, "/MediaRenderer/RenderingControl/Control", "SetMute",
            "<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredMute>0</DesiredMute>")
        true
    }.onFailure { Log.w("Unmute", "SetMute to $host failed", it) }.getOrDefault(false)

    private fun http(host: String, path: String, action: String? = null, args: String = ""): String {
        val c = URL("http://$host:1400$path").openConnection() as HttpURLConnection
        c.connectTimeout = 1500
        c.readTimeout = 1500
        if (action != null) {
            c.requestMethod = "POST"
            c.doOutput = true
            c.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"")
            c.setRequestProperty("SOAPACTION", "\"urn:schemas-upnp-org:service:RenderingControl:1#$action\"")
            c.outputStream.use {
                it.write(("<?xml version=\"1.0\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" " +
                    "s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body><u:$action " +
                    "xmlns:u=\"urn:schemas-upnp-org:service:RenderingControl:1\">$args</u:$action></s:Body></s:Envelope>").toByteArray())
            }
        }
        try {
            if (c.responseCode != 200) error("HTTP ${c.responseCode}")
            return c.inputStream.bufferedReader().readText()
        } finally {
            c.disconnect()
        }
    }
}

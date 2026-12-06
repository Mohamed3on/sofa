package com.mohamed3on.iptv.system

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import androidx.core.content.res.ResourcesCompat
import com.mohamed3on.iptv.R

/**
 * The TV's own volume bar runs 0–100 and is a hairline, so at the 5–15 a room uses a step hardly moves it. This sits
 * beside it, over every app: the level as a number, and a bar that fills at [FULL]. Drawn by hand so the small
 * process it lives in stays free of Compose.
 */
class VolumeHud(private val context: Context) : View(context) {
    private val dp = resources.displayMetrics.density
    private var volume = 0
    private var muted = false
    private val hide = Runnable { animate().alpha(0f).setDuration(300).start() }
    private var added = false

    private val ground = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xEB121820.toInt() }
    private val edge = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x1FFFFFFF; style = Paint.Style.STROKE; strokeWidth = dp }
    private val track = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x33FFFFFF }
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val number = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textSize = 26 * dp
        textAlign = Paint.Align.CENTER
        typeface = ResourcesCompat.getFont(context, R.font.inter_semibold)
        fontFeatureSettings = "tnum"
    }
    private val icon = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeWidth = 1.75f * dp; strokeCap = Paint.Cap.ROUND }
    private val rect = RectF()
    private val path = Path()

    fun show(volume: Int, muted: Boolean) {
        if (!added) {
            if (!android.provider.Settings.canDrawOverlays(context)) return
            alpha = 0f
            context.getSystemService(WindowManager::class.java).addView(this, WindowManager.LayoutParams(
                (64 * dp).toInt(), (220 * dp).toInt(),
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                // Not FLAG_NOT_TOUCHABLE: Android draws such overlays at 80% at most, too faint over a bright picture, and a TV has no touch.
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                PixelFormat.TRANSLUCENT,
            ).apply {
                gravity = Gravity.END or Gravity.CENTER_VERTICAL
                x = (97 * dp).toInt() // just left of the TV's own bar, which ends 41 dp from the edge and is 44 dp wide
            })
            added = true
        }
        this.volume = volume
        this.muted = muted
        invalidate()
        removeCallbacks(hide)
        animate().alpha(1f).setDuration(120).start()
        postDelayed(hide, 2500)
    }

    fun remove() {
        removeCallbacks(hide)
        if (added) context.getSystemService(WindowManager::class.java).removeView(this)
        added = false
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        rect.set(dp / 2, dp / 2, w - dp / 2, h - dp / 2)
        canvas.drawRoundRect(rect, w / 2, w / 2, ground)
        canvas.drawRoundRect(rect, w / 2, w / 2, edge)

        val ink = if (muted) 0xFF8790A0.toInt() else 0xFFF4F6F8.toInt()
        number.color = ink
        canvas.drawText(volume.toString(), w / 2, 46 * dp, number)

        val top = 64 * dp
        val bottom = h - 56 * dp
        rect.set(w / 2 - 4 * dp, top, w / 2 + 4 * dp, bottom)
        canvas.drawRoundRect(rect, 4 * dp, 4 * dp, track)
        val level = volume.coerceIn(0, FULL) / FULL.toFloat()
        if (level > 0) {
            fill.color = if (muted) 0xFF8790A0.toInt() else 0xFF3D9BFF.toInt()
            rect.top = bottom - (bottom - top) * level
            canvas.drawRoundRect(rect, 4 * dp, 4 * dp, fill)
        }

        // A speaker, with sound waves, or a cross when muted.
        val cx = w / 2 - 4 * dp
        val cy = h - 30 * dp
        icon.color = ink
        icon.style = Paint.Style.FILL
        path.reset()
        path.moveTo(cx - 8 * dp, cy - 4 * dp)
        path.lineTo(cx - 4 * dp, cy - 4 * dp)
        path.lineTo(cx + 2 * dp, cy - 9 * dp)
        path.lineTo(cx + 2 * dp, cy + 9 * dp)
        path.lineTo(cx - 4 * dp, cy + 4 * dp)
        path.lineTo(cx - 8 * dp, cy + 4 * dp)
        path.close()
        canvas.drawPath(path, icon)
        icon.style = Paint.Style.STROKE
        if (muted) {
            canvas.drawLine(cx + 6 * dp, cy - 4 * dp, cx + 13 * dp, cy + 4 * dp, icon)
            canvas.drawLine(cx + 6 * dp, cy + 4 * dp, cx + 13 * dp, cy - 4 * dp, icon)
        } else {
            for (r in listOf(5f, 10f)) {
                rect.set(cx + 2 * dp - r * dp, cy - r * dp, cx + 2 * dp + r * dp, cy + r * dp)
                canvas.drawArc(rect, -45f, 90f, false, icon)
            }
        }
    }

    private companion object {
        /** The bar is full here: a room sits far below the TV's 100, so 0–100 would leave the bar nearly empty. */
        const val FULL = 30
    }
}

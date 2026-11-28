package com.kerans.systemeq

import android.content.Context
import android.media.audiofx.DynamicsProcessing

class Curve(val cutoffsHz: FloatArray, val leftDb: FloatArray, val rightDb: FloatArray) {
  init {
    require(cutoffsHz.isNotEmpty() && leftDb.size == cutoffsHz.size && rightDb.size == cutoffsHz.size) {
      "Each ear needs one gain per band."
    }
  }
}

/** Owns the equalizer on the phone's output mix. One instance serves the whole process. */
object SystemEqEngine {
  private const val PREFERENCES = "system-eq"
  private const val GLOBAL_OUTPUT_SESSION = 0
  private var effect: DynamicsProcessing? = null
  private var bandCount = 0

  val isActive: Boolean
    @Synchronized get() = effect != null

  @Synchronized
  fun apply(curve: Curve) {
    val bands = curve.cutoffsHz.size
    if (effect == null || bandCount != bands) {
      release()
      val config = DynamicsProcessing.Config.Builder(
        DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
        2, // Left and right.
        true, bands, // Pre-equalizer.
        false, 0, // Multi-band compressor.
        false, 0, // Post-equalizer.
        false, // Limiter. The curve never boosts, so it cannot clip.
      ).build()
      effect = DynamicsProcessing(0, GLOBAL_OUTPUT_SESSION, config)
      bandCount = bands
    }

    val active = effect!!
    try {
      for ((channel, gains) in listOf(curve.leftDb, curve.rightDb).withIndex()) {
        val equalizer = DynamicsProcessing.Eq(true, true, bands)
        for (band in 0 until bands) {
          equalizer.setBand(band, DynamicsProcessing.EqBand(true, curve.cutoffsHz[band], gains[band]))
        }
        active.setPreEqByChannelIndex(channel, equalizer)
      }
      active.enabled = true
    } catch (failure: RuntimeException) {
      release()
      throw failure
    }
  }

  @Synchronized
  fun release() {
    effect?.release()
    effect = null
    bandCount = 0
  }

  fun save(context: Context, curve: Curve?) {
    val editor = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).edit()
    if (curve == null) {
      editor.clear()
    } else {
      editor.putString("cutoffsHz", curve.cutoffsHz.joinToString(","))
        .putString("leftDb", curve.leftDb.joinToString(","))
        .putString("rightDb", curve.rightDb.joinToString(","))
    }
    editor.apply()
  }

  fun saved(context: Context): Curve? {
    val preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
    fun values(key: String) = preferences.getString(key, null)?.split(",")?.map { it.toFloat() }?.toFloatArray()
    return try {
      Curve(values("cutoffsHz") ?: return null, values("leftDb") ?: return null, values("rightDb") ?: return null)
    } catch (_: IllegalArgumentException) {
      null
    }
  }
}

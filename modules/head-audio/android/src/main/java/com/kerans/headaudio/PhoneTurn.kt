package com.kerans.headaudio

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import kotlin.math.atan2

/**
 * How far the phone has turned, seen from above, since it was last anchored. Sounds placed at
 * the phone use it to stay with the phone when the listener turns while holding it.
 *
 * The earbuds cannot measure where the phone is, so this only follows the phone's own turning:
 * it assumes the phone swings around the listener, as it does in a hand or a pocket.
 */
object PhoneTurn : SensorEventListener {
  private var following = false
  @Volatile private var anchor: FloatArray? = null
  @Volatile private var latest: FloatArray? = null

  /** Radians the phone has turned clockwise since [anchor] was taken. Zero when not following. */
  val radians: Double
    get() {
      val from = anchor ?: return 0.0
      val now = latest ?: return 0.0
      return turnBetween(from, now)
    }

  /** Starts or stops following the phone. Starting takes its current direction as the anchor. */
  fun follow(context: Context, on: Boolean) {
    val manager = context.getSystemService(SensorManager::class.java)
    if (on && !following) {
      // The game rotation vector ignores the compass, so magnets and steel do not swing it.
      val sensor = manager.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR) ?: return
      following = manager.registerListener(this, sensor, SensorManager.SENSOR_DELAY_GAME)
    } else if (!on && following) {
      manager.unregisterListener(this)
      following = false
      latest = null
    }
    anchor = if (on) latest else null
  }

  /** Takes the phone's current direction as the one the sound was placed for. */
  fun recenter() {
    if (following) anchor = latest
  }

  override fun onSensorChanged(event: SensorEvent) {
    val matrix = FloatArray(9)
    SensorManager.getRotationMatrixFromVector(matrix, event.values)
    latest = matrix
    // The first reading after following starts becomes the anchor.
    if (anchor == null) anchor = matrix
  }

  override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit

  /**
   * Radians turned clockwise, seen from above, between two phone orientations. Each is a
   * row-major 3x3 matrix from phone axes to level axes (two level ones, then up), as Android's
   * rotation vector sensors give it. Tilting the phone without turning it gives zero.
   */
  fun turnBetween(from: FloatArray, now: FloatArray): Double {
    // The level part of the rotation from then to now. Using both level axes keeps the answer
    // steady when the phone is lifted from lying flat to upright, where one axis alone says nothing.
    var across = 0f
    var along = 0f
    for (k in 0..2) {
      across += now[k] * from[3 + k] - now[3 + k] * from[k]
      along += now[k] * from[k] + now[3 + k] * from[3 + k]
    }
    return atan2(across, along).toDouble()
  }
}

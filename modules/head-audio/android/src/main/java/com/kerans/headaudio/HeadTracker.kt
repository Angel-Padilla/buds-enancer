package com.kerans.headaudio

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.AudioManager
import android.os.Build
import android.os.SystemClock
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/** Reads the head's orientation from the head tracker in the connected earbuds. */
object HeadTracker : SensorEventListener {
  private var sensor: Sensor? = null
  // Rotation from head axes (right, forward, up) to the tracker's own upright frame.
  @Volatile private var rotation = floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 1f)
  @Volatile private var referenceYaw = 0.0
  @Volatile private var lastEventMs = 0L
  private var registeredMs = 0L

  /**
   * The head's rotation since the last [recenter], as a row-major 3x3 matrix from head axes
   * to room axes. Only the turn is taken out: level stays level, so up is always up.
   * While sounds follow the phone, the room turns with the phone.
   */
  val relativeRotation: FloatArray
    get() {
      val r = rotation
      val reference = referenceYaw + PhoneTurn.radians
      val c = cos(reference).toFloat()
      val s = sin(reference).toFloat()
      return floatArrayOf(
        c * r[0] - s * r[3], c * r[1] - s * r[4], c * r[2] - s * r[5],
        s * r[0] + c * r[3], s * r[1] + c * r[4], s * r[2] + c * r[5],
        r[6], r[7], r[8],
      )
    }

  /** Degrees the nose points clockwise of where it pointed at the last [recenter]. */
  val yawDegrees: Float
    get() = relativeRotation.let { Math.toDegrees(atan2(it[1], it[4]).toDouble()).toFloat() }

  /** Degrees the nose points above level. */
  val pitchDegrees: Float
    get() = Math.toDegrees(asin(rotation[7].coerceIn(-1f, 1f)).toDouble()).toFloat()

  fun recenter() {
    val r = rotation
    referenceYaw = atan2(r[1], r[4]).toDouble()
    PhoneTurn.recenter()
  }

  /**
   * "on" while readings arrive. "waiting" when the earbuds are connected but have stopped
   * sending. "restricted" when the phone has a head tracker that Android keeps for its own
   * spatial audio. "none" when no head tracker is connected.
   */
  fun state(context: Context): String {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return "none"

    val manager = context.getSystemService(SensorManager::class.java)
    val found = manager.getDynamicSensorList(Sensor.TYPE_HEAD_TRACKER).firstOrNull()
    val now = SystemClock.elapsedRealtime()
    // Earbuds stop reporting after a few idle seconds and do not start again by themselves.
    // Registering again makes the phone switch their reporting back on.
    val stalled = sensor != null && now - maxOf(lastEventMs, registeredMs) > STALL_MS
    if (found !== sensor || stalled) {
      manager.unregisterListener(this)
      sensor = found?.takeIf { manager.registerListener(this, it, SensorManager.SENSOR_DELAY_GAME) }
      registeredMs = now
    }
    if (sensor != null) return if (now - lastEventMs < STALL_MS) "on" else "waiting"

    val systemHasTracker = context.getSystemService(AudioManager::class.java).spatializer.isHeadTrackerAvailable
    return if (systemHasTracker) "restricted" else "none"
  }

  fun close(context: Context) {
    context.getSystemService(SensorManager::class.java).unregisterListener(this)
    sensor = null
  }

  override fun onSensorChanged(event: SensorEvent) {
    lastEventMs = SystemClock.elapsedRealtime()
    // The first three values are a rotation vector: its direction is the axis and its length
    // the angle in radians. Turn it into a rotation matrix.
    val (x, y, z) = event.values
    val angle = sqrt(x * x + y * y + z * z)
    if (angle < 1e-6f) {
      rotation = floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 1f)
      return
    }
    val kx = x / angle
    val ky = y / angle
    val kz = z / angle
    val c = cos(angle)
    val s = sin(angle)
    val t = 1 - c
    rotation = floatArrayOf(
      c + kx * kx * t, kx * ky * t - kz * s, kx * kz * t + ky * s,
      ky * kx * t + kz * s, c + ky * ky * t, ky * kz * t - kx * s,
      kz * kx * t - ky * s, kz * ky * t + kx * s, c + kz * kz * t,
    )
  }

  override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit

  private const val STALL_MS = 1500L
}

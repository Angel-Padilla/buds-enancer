package com.kerans.headaudio

import org.junit.Assert.assertEquals
import org.junit.Test
import kotlin.math.cos
import kotlin.math.sin

class PhoneTurnTest {
  private val flat = BinauralRenderer.turned(0f)

  // The phone lifted by [degrees] around its own short axis, then turned like [turned].
  private fun lifted(degrees: Double, turned: FloatArray): FloatArray {
    val c = cos(Math.toRadians(degrees)).toFloat()
    val s = sin(Math.toRadians(degrees)).toFloat()
    val lift = floatArrayOf(1f, 0f, 0f, 0f, c, -s, 0f, s, c)
    return FloatArray(9) { (0..2).map { k -> turned[it / 3 * 3 + k] * lift[k * 3 + it % 3] }.sum() }
  }

  private fun degrees(from: FloatArray, now: FloatArray) = Math.toDegrees(PhoneTurn.turnBetween(from, now))

  @Test
  fun aTurnIsMeasuredClockwise() {
    assertEquals(30.0, degrees(flat, BinauralRenderer.turned(30f)), 1e-3)
    assertEquals(-100.0, degrees(BinauralRenderer.turned(40f), BinauralRenderer.turned(-60f)), 1e-3)
  }

  @Test
  fun liftingThePhoneIsNotATurn() {
    assertEquals(0.0, degrees(flat, lifted(90.0, flat)), 1e-3)
    assertEquals(25.0, degrees(flat, lifted(90.0, BinauralRenderer.turned(25f))), 1e-3)
    assertEquals(25.0, degrees(lifted(60.0, flat), lifted(60.0, BinauralRenderer.turned(25f))), 1e-3)
  }
}

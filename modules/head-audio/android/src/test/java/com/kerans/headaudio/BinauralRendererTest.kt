package com.kerans.headaudio

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class BinauralRendererTest {
  private val taps = 2
  // At ear height (ring 4), azimuth step d answers with d in the left ear and 100 + d in the
  // right, on the first tap only. Every ring above or below adds or takes 1000.
  private fun table(base: Float) = FloatArray(14 * 72 * taps) {
    if (it % taps == 0) base + it / taps % 72 + (it / taps / 72 - 4) * 1000f else 0f
  }
  private val left = table(0f)
  private val right = table(100f)
  private val click = FloatArray(8).also { it[0] = 1f }
  private val silence = FloatArray(8)

  private fun renderer(frames: Int, vararg sources: Source, stimulus: FloatArray = click) =
    BinauralRenderer(LoopFeed(stimulus, silence, silence), sources.toList(), left, right, 0.001f, frames)

  private fun BinauralRenderer.block(frames: Int, yaw: Float) =
    FloatArray(frames * 2).also { render(it, BinauralRenderer.turned(yaw)) }

  @Test
  fun aSourceIsHeardFromItsDirectionRelativeToTheHead() {
    // 10° is direction 2. Turning the head 7.5° toward it leaves it halfway between 0 and 1.
    assertEquals(0.002f, renderer(1, Source(0, 10f, 0f, 0, 1f, taps)).block(1, 0f)[0], 1e-6f)
    val turned = renderer(1, Source(0, 10f, 0f, 0, 1f, taps)).block(1, 7.5f)
    assertEquals(0.0005f, turned[0], 1e-6f)
    assertEquals(0.1005f, turned[1], 1e-6f)
    // Turning past it wraps around to the directions on the other side.
    assertEquals(0.071f, renderer(1, Source(0, 10f, 0f, 0, 1f, taps)).block(1, 15f)[0], 1e-6f)
  }

  @Test
  fun aReflectionArrivesLaterAndQuieterAndTheLoopRepeats() {
    val output = renderer(12, Source(0, 0f, 0f, 0, 1f, taps), Source(0, 50f, 0f, 3, 0.5f, 1)).block(12, 0f)
    assertEquals(0f, output[0], 1e-6f)
    assertEquals(0.1f, output[1], 1e-6f)
    assertEquals(0.005f, output[2 * 3], 1e-6f)
    assertEquals(0.055f, output[2 * 3 + 1], 1e-6f)
    assertEquals(0.1f, output[2 * 8 + 1], 1e-6f)
    assertEquals(0.005f, output[2 * 11], 1e-6f)
  }

  @Test
  fun aHeadTurnFadesToTheNewDirectionAcrossTheBlock() {
    val renderer = renderer(4, Source(0, 10f, 0f, 0, 1f, 1), stimulus = FloatArray(8) { 1f })
    renderer.block(4, 0f)
    val output = renderer.block(4, 5f)
    // From direction 2 to direction 1 in four equal steps.
    assertEquals(0.00175f, output[0], 1e-6f)
    assertEquals(0.001f, output[6], 1e-6f)
    assertEquals(0.001f, renderer.block(4, 5f)[0], 1e-6f)
  }

  @Test
  fun eachSourcePlaysItsOwnChannelAndTheEchoIsAddedUnturned() {
    val feed = object : Feed {
      override val channels = 2
      private var calls = 0
      override fun read(inputs: Array<FloatArray>, offset: Int, bed: FloatArray, frames: Int): Boolean {
        inputs[0][offset] = 1f
        inputs[1][offset] = 2f
        bed[0] = 10f
        bed[1] = 20f
        return ++calls < 2
      }
    }
    val renderer = BinauralRenderer(feed, listOf(Source(0, 10f, 0f, 0, 1f, 1), Source(1, 20f, 0f, 0, 1f, 1)), left, right, 0.001f, 1)
    val output = FloatArray(2)
    // Left ear: 1 x direction 2 + 2 x direction 4 + echo 10.
    assert(renderer.render(output, BinauralRenderer.turned(0f)))
    assertEquals(0.02f, output[0], 1e-6f)
    assertEquals(0.33f, output[1], 1e-6f)
    assertFalse(renderer.render(output, BinauralRenderer.turned(0f)))
  }

  @Test
  fun aSourceAboveUsesTheRingsAboveAndFollowsANod() {
    // 5° up is halfway between ear height and the ring above it: 2 and 1002 average to 502.
    assertEquals(0.502f, renderer(1, Source(0, 10f, 5f, 0, 1f, taps)).block(1, 0f)[0], 1e-4f)
    // Nodding up 15° brings it level with the nose: head axes forward and up tilt back.
    val tilt = Math.toRadians(15.0)
    val c = Math.cos(tilt).toFloat()
    val s = Math.sin(tilt).toFloat()
    val nodded = floatArrayOf(1f, 0f, 0f, 0f, c, -s, 0f, s, c)
    val output = FloatArray(2).also { renderer(1, Source(0, 0f, 15f, 0, 1f, taps)).render(it, nodded) }
    assertEquals(0f, output[0], 1e-3f)
    assertEquals(0.1f, output[1], 1e-3f)
  }

  @Test
  fun tablesAreResampledForOtherPlaybackRates() {
    val flat = FloatArray(14 * 72 * 4).also { for (direction in 0 until 14 * 72) it[direction * 4 + 1] = 1f }
    val result = BinauralRenderer.resampled(flat, 88_200)
    assertEquals(14 * 72 * 8, result.size)
    // A click one sample in lands two samples in at twice the rate, at half the height.
    assertEquals(0.5f, result[2], 1e-3f)
    assertEquals(1f, result.take(8).sum(), 0.12f)
    assert(BinauralRenderer.resampled(flat, 44_100) === flat)
  }

  @Test
  fun movedSourcesFadeInOverOneBlock() {
    val renderer = renderer(4, Source(0, 10f, 0f, 0, 1f, 1), stimulus = FloatArray(8) { 1f })
    renderer.block(4, 0f)
    renderer.setSources(listOf(Source(0, 30f, 0f, 0, 1f, 1)))
    val output = renderer.block(4, 0f)
    // From direction 2 to direction 6 in four equal steps, then steady.
    assertEquals(0.003f, output[0], 1e-6f)
    assertEquals(0.006f, output[6], 1e-6f)
    assertEquals(0.006f, renderer.block(4, 0f)[0], 1e-6f)
  }
}

package com.kerans.headaudio

import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.sin

/** One sound arriving at the listener: the direct path or a wall reflection of an input channel. */
class Source(
  val channel: Int, val azimuthDegrees: Float, val elevationDegrees: Float, val delay: Int, val gain: Float, val taps: Int,
)

/** Where the sound comes from: a test loop or a music file. */
interface Feed {
  val channels: Int

  /**
   * Writes the next frames of each input channel at [offset] and the room's diffuse echo, which
   * does not turn with the head, as interleaved stereo into [bed]. Returns false at the end.
   */
  fun read(inputs: Array<FloatArray>, offset: Int, bed: FloatArray, frames: Int): Boolean
}

/**
 * Renders the feed as a set of sources that stay fixed in the room while the head moves.
 * The impulse tables hold one response per direction: rings of height every 10° from 40° below
 * to straight above, each with a response every 5° clockwise from straight ahead.
 */
class BinauralRenderer(
  private val feed: Feed,
  sources: List<Source>,
  private val impulseLeft: FloatArray,
  private val impulseRight: FloatArray,
  private val gain: Float,
  private val blockFrames: Int,
  // The longest delay a source may be given later with [setSources].
  reserveDelay: Int = 0,
) {
  private val taps = impulseLeft.size / (RINGS * AZIMUTHS)
  private val longestDelay = maxOf(sources.maxOf { it.delay }, reserveDelay)
  // Past input each filter looks back over, kept in front of the block being rendered.
  private val history = longestDelay + taps
  private val inputs = Array(feed.channels) { FloatArray(history + blockFrames) }
  private val bed = FloatArray(blockFrames * 2)
  private var filters = sources.map { Filter(it) }
  @Volatile private var arriving: List<Source>? = null

  /** Moves the sources to new places. The change is faded in over the next block. */
  fun setSources(sources: List<Source>) {
    arriving = sources.map {
      Source(it.channel, it.azimuthDegrees, it.elevationDegrees, it.delay.coerceAtMost(longestDelay), it.gain, it.taps.coerceAtMost(taps))
    }
  }

  /**
   * Writes one block of interleaved stereo. [head] is the head's rotation since the sound was
   * placed, as a row-major 3x3 matrix from head axes (right, forward, up) to room axes.
   * Returns false at the end.
   */
  fun render(output: FloatArray, head: FloatArray): Boolean {
    for (input in inputs) System.arraycopy(input, blockFrames, input, 0, history)
    val more = feed.read(inputs, history, bed, blockFrames)
    // Sources that were just moved replace the old ones, which fade out across this block.
    var leaving = emptyList<Filter>()
    arriving?.let { moved ->
      arriving = null
      leaving = filters
      leaving.forEach { it.moved = false }
      filters = moved.map { Filter(it) }
    }
    filters.forEach { it.aim(head) }
    for (frame in 0 until blockFrames) {
      val fade = (frame + 1f) / blockFrames
      val incoming = if (leaving.isEmpty()) 1f else fade
      var left = bed[2 * frame]
      var right = bed[2 * frame + 1]
      for (filter in filters) {
        filter.sample(frame, fade)
        left += filter.toLeft * incoming
        right += filter.toRight * incoming
      }
      for (filter in leaving) {
        filter.sample(frame, fade)
        left += filter.toLeft * (1 - fade)
        right += filter.toRight * (1 - fade)
      }
      output[2 * frame] = (left * gain).coerceIn(-1f, 1f)
      output[2 * frame + 1] = (right * gain).coerceIn(-1f, 1f)
    }
    return more
  }

  private inner class Filter(val source: Source) {
    var left = FloatArray(source.taps)
    var right = FloatArray(source.taps)
    var previousLeft = FloatArray(source.taps)
    var previousRight = FloatArray(source.taps)
    var moved = false
    // This source's share of the frame last passed to [sample].
    var toLeft = 0f
    var toRight = 0f
    private var around = Float.NaN
    private var up = 0f
    // Where the source is in the room, as a unit vector (right, forward, up).
    private val roomX: Float
    private val roomY: Float
    private val roomZ: Float

    init {
      val turn = Math.toRadians(source.azimuthDegrees.toDouble())
      val rise = Math.toRadians(source.elevationDegrees.toDouble())
      roomX = (cos(rise) * sin(turn)).toFloat()
      roomY = (cos(rise) * cos(turn)).toFloat()
      roomZ = sin(rise).toFloat()
    }

    fun sample(frame: Int, fade: Float) {
      val input = inputs[source.channel]
      val newest = history + frame - source.delay
      val count = source.taps
      val filterLeft = left
      val filterRight = right
      var sumLeft = 0f
      var sumRight = 0f
      for (tap in 0 until count) {
        val sample = input[newest - tap]
        sumLeft += filterLeft[tap] * sample
        sumRight += filterRight[tap] * sample
      }
      if (moved) {
        // Fade from the previous direction's filter across the block to avoid clicks.
        val fromFilterLeft = previousLeft
        val fromFilterRight = previousRight
        var fromLeft = 0f
        var fromRight = 0f
        for (tap in 0 until count) {
          val sample = input[newest - tap]
          fromLeft += fromFilterLeft[tap] * sample
          fromRight += fromFilterRight[tap] * sample
        }
        sumLeft = fromLeft + fade * (sumLeft - fromLeft)
        sumRight = fromRight + fade * (sumRight - fromRight)
      }
      toLeft = sumLeft
      toRight = sumRight
    }

    fun aim(head: FloatArray) {
      // The source as seen from the head: the room vector along each head axis.
      val x = head[0] * roomX + head[3] * roomY + head[6] * roomZ
      val y = head[1] * roomX + head[4] * roomY + head[7] * roomZ
      val z = head[2] * roomX + head[5] * roomY + head[8] * roomZ
      val nextAround = (Math.toDegrees(atan2(x, y).toDouble()).toFloat() / AZIMUTH_STEP).mod(AZIMUTHS.toFloat())
      val height = Math.toDegrees(asin(z.coerceIn(-1f, 1f)).toDouble()).toFloat()
      val nextUp = ((height - LOWEST_RING) / RING_STEP).coerceIn(0f, RINGS - 1f)
      val first = around.isNaN()
      moved = !first && (abs(nextAround - around) > 0.01f || abs(nextUp - up) > 0.005f)
      if (!first && !moved) return

      around = nextAround
      up = nextUp
      previousLeft = left.also { left = previousLeft }
      previousRight = right.also { right = previousRight }
      left.fill(0f)
      right.fill(0f)
      // Mix the four measured directions around the source.
      val ring = floor(up).toInt()
      val step = floor(around).toInt()
      mix(ring, step, (1 - (up - ring)) * (1 - (around - step)))
      mix(ring, step + 1, (1 - (up - ring)) * (around - step))
      mix(ring + 1, step, (up - ring) * (1 - (around - step)))
      mix(ring + 1, step + 1, (up - ring) * (around - step))
    }

    private fun mix(ring: Int, step: Int, weight: Float) {
      if (weight == 0f) return
      val from = (ring.coerceAtMost(RINGS - 1) * AZIMUTHS + step % AZIMUTHS) * taps
      val scaled = weight * source.gain
      for (tap in 0 until source.taps) {
        left[tap] += scaled * impulseLeft[from + tap]
        right[tap] += scaled * impulseRight[from + tap]
      }
    }
  }

  companion object {
    const val AZIMUTHS = 72
    const val RINGS = 14
    const val AZIMUTH_STEP = 5f
    const val RING_STEP = 10f
    const val LOWEST_RING = -40f
    const val TABLE_SAMPLE_RATE = 44_100

    /** The head turned [yawDegrees] clockwise, seen from above, with no tilt. */
    fun turned(yawDegrees: Float): FloatArray {
      val turn = Math.toRadians(yawDegrees.toDouble())
      val c = cos(turn).toFloat()
      val s = sin(turn).toFloat()
      return floatArrayOf(c, s, 0f, -s, c, 0f, 0f, 0f, 1f)
    }

    /** A table measured at 44.1 kHz, resampled for playback at another rate. */
    fun resampled(table: FloatArray, sampleRate: Int): FloatArray {
      if (sampleRate == TABLE_SAMPLE_RATE) return table
      val directions = RINGS * AZIMUTHS
      val taps = table.size / directions
      val ratio = sampleRate.toDouble() / TABLE_SAMPLE_RATE
      val newTaps = Math.ceil(taps * ratio).toInt()
      val cutoff = minOf(1.0, ratio)
      val radius = Math.ceil(12 / cutoff).toInt()
      val result = FloatArray(directions * newTaps)
      for (direction in 0 until directions) {
        for (index in 0 until newTaps) {
          val source = index / ratio
          val start = maxOf(0, Math.ceil(source - radius).toInt())
          val end = minOf(taps - 1, floor(source + radius).toInt())
          var sum = 0.0
          for (tap in start..end) {
            val distance = source - tap
            val angle = Math.PI * distance * cutoff
            val sinc = if (angle == 0.0) 1.0 else sin(angle) / angle
            val window = 0.5 + 0.5 * cos(Math.PI * distance / radius)
            sum += table[direction * taps + tap] * sinc * window * cutoff / ratio
          }
          result[direction * newTaps + index] = sum.toFloat()
        }
      }
      return result
    }
  }
}

/** A short mono sound and its pre-rendered echo, repeated without end. */
class LoopFeed(
  private val stimulus: FloatArray,
  private val bedLeft: FloatArray,
  private val bedRight: FloatArray,
) : Feed {
  override val channels = 1
  private var position = 0

  override fun read(inputs: Array<FloatArray>, offset: Int, bed: FloatArray, frames: Int): Boolean {
    for (frame in 0 until frames) {
      inputs[0][offset + frame] = stimulus[position]
      bed[2 * frame] = bedLeft[position]
      bed[2 * frame + 1] = bedRight[position]
      position = (position + 1) % stimulus.size
    }
    return true
  }
}

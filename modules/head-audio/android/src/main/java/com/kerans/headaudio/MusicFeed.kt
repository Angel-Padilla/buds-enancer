package com.kerans.headaudio

import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import java.nio.ByteOrder

/** Decodes an audio file into left and right channels and adds a light room echo. */
class MusicFeed(context: Context, uri: String, roomGain: Float) : Feed {
  /** Level of the room's diffuse echo. May change while playing. */
  var roomGain: Float
    get() = echo.gain
    set(value) {
      echo.gain = value
    }

  override val channels = 2
  val sampleRate: Int
  val durationSeconds: Double

  private val extractor = MediaExtractor()
  private val codec: MediaCodec
  private val info = MediaCodec.BufferInfo()
  private var fileChannels: Int
  private var decoded = ShortArray(0)
  private var next = 0
  private var inputDone = false
  private var outputDone = false
  private val echo: Reverb

  init {
    extractor.setDataSource(context, Uri.parse(uri), null)
    val track = (0 until extractor.trackCount).firstOrNull {
      extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
    } ?: throw IllegalArgumentException("The file has no audio.")
    val format = extractor.getTrackFormat(track)
    extractor.selectTrack(track)
    sampleRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
    fileChannels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
    durationSeconds = if (format.containsKey(MediaFormat.KEY_DURATION)) format.getLong(MediaFormat.KEY_DURATION) / 1e6 else 0.0
    codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
    codec.configure(format, null, null, 0)
    codec.start()
    echo = Reverb(sampleRate, roomGain)
  }

  override fun read(inputs: Array<FloatArray>, offset: Int, bed: FloatArray, frames: Int): Boolean {
    for (frame in 0 until frames) {
      if (next >= decoded.size && !outputDone) decodeMore()
      var left = 0f
      var right = 0f
      if (next < decoded.size) {
        left = decoded[next] / 32768f
        right = if (fileChannels > 1) decoded[next + 1] / 32768f else left
        next += fileChannels
      }
      inputs[0][offset + frame] = left
      inputs[1][offset + frame] = right
      echo.next((left + right) / 2, bed, 2 * frame)
    }
    return !(outputDone && next >= decoded.size)
  }

  fun release() {
    codec.stop()
    codec.release()
    extractor.release()
  }

  /** Runs the decoder until it hands over at least one buffer of samples, or the file ends. */
  private fun decodeMore() {
    while (true) {
      if (!inputDone) {
        val index = codec.dequeueInputBuffer(TIMEOUT_US)
        if (index >= 0) {
          val size = extractor.readSampleData(codec.getInputBuffer(index)!!, 0)
          if (size < 0) {
            codec.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
            inputDone = true
          } else {
            codec.queueInputBuffer(index, 0, size, extractor.sampleTime, 0)
            extractor.advance()
          }
        }
      }
      val index = codec.dequeueOutputBuffer(info, TIMEOUT_US)
      if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
        fileChannels = codec.outputFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
      } else if (index >= 0) {
        val samples = codec.getOutputBuffer(index)!!.order(ByteOrder.nativeOrder()).asShortBuffer()
        val buffer = ShortArray(samples.remaining())
        samples.get(buffer)
        codec.releaseOutputBuffer(index, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outputDone = true
        if (buffer.isNotEmpty() || outputDone) {
          decoded = buffer
          next = 0
          return
        }
      }
    }
  }

  private companion object {
    const val TIMEOUT_US = 10_000L
  }
}

/**
 * A small diffuse echo: four feedback delays per ear, of different lengths on each side so the
 * two ears hear unrelated echoes, with the highs fading first.
 */
private class Reverb(sampleRate: Int, @Volatile var gain: Float) {
  private class Comb(size: Int, private val feedback: Float) {
    private val line = FloatArray(size)
    private var position = 0
    private var damped = 0f

    fun next(input: Float): Float {
      val output = line[position]
      damped += 0.4f * (output - damped)
      line[position] = input + damped * feedback
      position = (position + 1) % line.size
      return output
    }
  }

  private fun combs(milliseconds: List<Float>, sampleRate: Int) = milliseconds.map {
    // Feedback that makes every delay fade by 60 dB in the same DECAY_SECONDS.
    Comb((it / 1000 * sampleRate).toInt(), Math.pow(10.0, -3.0 * it / 1000 / DECAY_SECONDS).toFloat())
  }

  private val left = combs(listOf(29.7f, 37.1f, 41.1f, 43.7f), sampleRate)
  private val right = combs(listOf(31.3f, 35.9f, 39.7f, 45.3f), sampleRate)

  fun next(input: Float, bed: FloatArray, at: Int) {
    var toLeft = 0f
    var toRight = 0f
    for (comb in left) toLeft += comb.next(input)
    for (comb in right) toRight += comb.next(input)
    bed[at] = toLeft * gain
    bed[at + 1] = toRight * gain
  }

  private companion object {
    const val DECAY_SECONDS = 0.4
  }
}

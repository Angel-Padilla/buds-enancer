package com.kerans.headaudio

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import kotlin.concurrent.thread

/** Plays a renderer until it ends or is stopped, following the head tracker block by block. */
class SpatialPlayer(private val sampleRate: Int, private val renderer: BinauralRenderer, private val onEnd: () -> Unit = {}) {
  @Volatile private var running = true
  @Volatile private var frames = 0L
  private val track: AudioTrack
  private val worker: Thread

  /** False once the sound has ended by itself. */
  @Volatile var playing = true
    private set

  val positionSeconds: Double
    get() = frames.toDouble() / sampleRate

  init {
    val format = AudioFormat.Builder()
      .setSampleRate(sampleRate)
      .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
      .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
      .build()
    val minimumBytes = AudioTrack.getMinBufferSize(
      sampleRate, AudioFormat.CHANNEL_OUT_STEREO, AudioFormat.ENCODING_PCM_FLOAT,
    )
    track = AudioTrack.Builder()
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
          .apply {
            // Already rendered for two ears: the phone must not spatialize it again.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S_V2) setIsContentSpatialized(true)
          }
          .build(),
      )
      .setAudioFormat(format)
      .setBufferSizeInBytes(maxOf(minimumBytes, BLOCK_FRAMES * 2 * Float.SIZE_BYTES * 2))
      .setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
      .setTransferMode(AudioTrack.MODE_STREAM)
      .build()
    track.play()
    worker = thread(name = "spatial-player") {
      val block = FloatArray(BLOCK_FRAMES * 2)
      val head = HeadTracker.relativeRotation
      try {
        while (running) {
          // Earbuds report about 25 times a second. Glide between readings instead of jumping.
          val latest = HeadTracker.relativeRotation
          for (index in head.indices) head[index] += (latest[index] - head[index]) * HEAD_GLIDE
          val more = renderer.render(block, head)
          if (track.write(block, 0, block.size, AudioTrack.WRITE_BLOCKING) < 0 || !more) break
          frames += BLOCK_FRAMES
        }
      } finally {
        playing = false
        onEnd()
      }
    }
  }

  /** Moves the sources while playing. */
  fun move(sources: List<Source>) = renderer.setSources(sources)

  fun stop() {
    running = false
    track.pause()
    track.flush()
    worker.join()
    track.release()
  }

  companion object {
    // About 6 ms at 44.1 kHz: short enough that the sound follows the head closely.
    const val BLOCK_FRAMES = 256
    // Share of the remaining turn covered per block: settles in roughly 30 ms.
    private const val HEAD_GLIDE = 0.2f
  }
}

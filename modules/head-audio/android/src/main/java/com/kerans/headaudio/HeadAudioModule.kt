package com.kerans.headaudio

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.typedarray.Float32Array
import java.nio.ByteOrder

class HeadAudioModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()
  private var player: SpatialPlayer? = null
  private var durationSeconds = 0.0
  private var music: MusicFeed? = null

  override fun definition() = ModuleDefinition {
    Name("HeadAudio")

    // Head tracker state ("on", "waiting", "restricted" or "none"), how far the nose has turned
    // clockwise since the last recenter and how far it points above level.
    Function("tracker") {
      mapOf(
        "state" to HeadTracker.state(context),
        "yawDegrees" to HeadTracker.yawDegrees.toDouble(),
        "pitchDegrees" to HeadTracker.pitchDegrees.toDouble(),
      )
    }

    // Takes the current head direction as straight ahead.
    Function("recenter") { HeadTracker.recenter() }

    // Makes placed sounds turn with the phone, for speakers that stand for the phone itself.
    Function("followPhone") { on: Boolean -> PhoneTurn.follow(context, on) }

    // The signal test: how strongly the phone receives the earbuds.
    Function("startSignal") { BudsSignal.start(context) }
    Function("signal") { BudsSignal.read() }
    Function("stopSignal") { BudsSignal.stop() }

    // Loops a test sound with its sources fixed in the room.
    // Each source is six numbers: input channel, azimuth, elevation, delay, gain and taps.
    Function("play") {
        sampleRate: Int, gain: Double, sources: List<Double>, stimulus: Float32Array,
        bedLeft: Float32Array, bedRight: Float32Array, impulseLeft: Float32Array, impulseRight: Float32Array ->
      stopPlayer()
      val feed = LoopFeed(stimulus.toFloats(), bedLeft.toFloats(), bedRight.toFloats())
      player = SpatialPlayer(sampleRate, renderer(feed, sources, impulseLeft.toFloats(), impulseRight.toFloats(), gain))
    }

    // Sample rate and length of an audio file, needed to prepare the filters for playFile.
    Function("fileInfo") { uri: String ->
      val feed = MusicFeed(context, uri, 0f)
      feed.release()
      mapOf("sampleRate" to feed.sampleRate, "durationSeconds" to feed.durationSeconds)
    }

    // Plays an audio file once through sources fixed in the room: its left channel is input 0
    // and its right channel input 1. Source delays and taps are counted at the file's sample
    // rate, which fileInfo reports.
    Function("playFile") {
        uri: String, gain: Double, roomGain: Double, sources: List<Double>,
        impulseLeft: Float32Array, impulseRight: Float32Array ->
      stopPlayer()
      val feed = MusicFeed(context, uri, roomGain.toFloat())
      durationSeconds = feed.durationSeconds
      music = feed
      val left = BinauralRenderer.resampled(impulseLeft.toFloats(), feed.sampleRate)
      val right = BinauralRenderer.resampled(impulseRight.toFloats(), feed.sampleRate)
      // Leave room for speakers to be moved farther away while playing.
      val reserve = (feed.sampleRate * LONGEST_REFLECTION_SECONDS).toInt()
      player = SpatialPlayer(feed.sampleRate, renderer(feed, sources, left, right, gain, reserve), feed::release)
    }

    // Moves the sources of the file that is playing, and sets the level of its room echo.
    Function("moveSources") { sources: List<Double>, roomGain: Double ->
      player?.move(sources.toSources())
      music?.roomGain = roomGain.toFloat()
    }

    Function("playback") {
      mapOf(
        "playing" to (player?.playing == true),
        "positionSeconds" to (player?.positionSeconds ?: 0.0),
        "durationSeconds" to durationSeconds,
      )
    }

    Function("stop") { stopPlayer() }

    Function("close") {
      stopPlayer()
      HeadTracker.close(context)
      PhoneTurn.follow(context, false)
    }

    OnDestroy {
      BudsSignal.stop()
      stopPlayer()
      HeadTracker.close(context)
      PhoneTurn.follow(context, false)
    }
  }

  private fun renderer(
    feed: Feed, sources: List<Double>, impulseLeft: FloatArray, impulseRight: FloatArray, gain: Double, reserveDelay: Int = 0,
  ) = BinauralRenderer(feed, sources.toSources(), impulseLeft, impulseRight, gain.toFloat(), SpatialPlayer.BLOCK_FRAMES, reserveDelay)

  private fun List<Double>.toSources() = chunked(6).map { (channel, azimuth, elevation, delay, sourceGain, taps) ->
    Source(channel.toInt(), azimuth.toFloat(), elevation.toFloat(), delay.toInt(), sourceGain.toFloat(), taps.toInt())
  }

  private fun stopPlayer() {
    player?.stop()
    player = null
    music = null
  }

  private companion object {
    const val LONGEST_REFLECTION_SECONDS = 0.05
  }

  private fun Float32Array.toFloats() = FloatArray(length).also {
    toDirectBuffer().order(ByteOrder.nativeOrder()).asFloatBuffer().get(it)
  }

  private operator fun <T> List<T>.component6() = this[5]
}

import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { makeTonePair } from './tonePair';

const STATUS_CHECK_MS = 125;
const START_TIMEOUT_MS = 10_000;
const STALL_TIMEOUT_MS = 5_000;
const START_RETRY_MS = 1_500;

export function useTonePlayback(makePair = makeTonePair) {
  const active = useRef(null);

  const stop = useCallback(() => {
    const session = active.current;
    if (!session) return;

    active.current = null;
    clearInterval(session.statusCheck);
    session.listener?.remove();
    session.player?.release();
    try {
      if (session.file?.exists) session.file.delete();
    } catch {
      // A cache cleanup failure should not block the next sound.
    }
  }, []);

  const play = useCallback(async (comparison, gainDb, testFirst, onFinished, onError) => {
    if (active.current) return;

    const session = { onError };
    active.current = session;
    const fail = (message) => {
      if (active.current !== session) return;
      stop();
      onError(message);
    };

    try {
      await setAudioModeAsync({
        interruptionMode: 'doNotMix',
        shouldPlayInBackground: false,
        playsInSilentMode: true,
      });
      if (active.current !== session) return;

      const name = `tone-pair-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`;
      session.file = new File(Paths.cache, name);
      session.file.create();
      session.file.writeSync(makePair(comparison, gainDb, testFirst));

      session.player = createAudioPlayer(session.file.uri, { updateInterval: 100 });
      const loadingSince = performance.now();
      let playRequestedAt = null;
      let lastAdvanceAt = null;
      let lastPosition = 0;
      let retriedStart = false;

      function checkStatus(status) {
        if (active.current !== session) return;
        if (status.error) {
          fail('The audio player could not play this sound. Try again.');
          return;
        }

        const now = performance.now();
        if (playRequestedAt !== null && (status.didJustFinish || status.playbackState === 'ended'
          || (!status.playing && status.duration > 0 && status.currentTime >= status.duration))) {
          stop();
          onFinished();
          return;
        }

        if (status.currentTime > lastPosition) {
          lastPosition = status.currentTime;
          lastAdvanceAt = now;
        }
        if (lastAdvanceAt !== null) {
          if (now - lastAdvanceAt >= STALL_TIMEOUT_MS) {
            fail('Playback stopped before the sound finished. Replay it to answer.');
          }
        } else if (now - loadingSince >= START_TIMEOUT_MS) {
          fail('Audio could not start. Check the media output and try again.');
        } else if (status.isLoaded && playRequestedAt === null) {
          playRequestedAt = now;
          session.player.play();
        } else if (status.isLoaded && !status.playing && playRequestedAt !== null
          && !retriedStart && now - playRequestedAt >= START_RETRY_MS) {
          // Retry only while the position is still zero. A partial trial must be replayed in full.
          retriedStart = true;
          session.player.play();
        }
      }

      function pollStatus(status) {
        if (active.current !== session) return;
        try {
          checkStatus(status ?? session.player.currentStatus);
        } catch {
          fail('Could not play the sound. Try again.');
        }
      }

      session.listener = session.player.addListener('playbackStatusUpdate', pollStatus);
      // The completion event is transient. The native status retains the ended state.
      session.statusCheck = setInterval(pollStatus, STATUS_CHECK_MS);
      pollStatus();
    } catch {
      fail('Could not play the sound. Try again.');
    }
  }, [makePair, stop]);

  useEffect(() => {
    const interrupt = () => {
      const session = active.current;
      if (!session) return;

      stop();
      session.onError('Playback was interrupted. Replay the pair.');
    };
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') interrupt();
    });
    return () => {
      listener.remove();
      interrupt();
    };
  }, [stop]);

  return { play, stop };
}

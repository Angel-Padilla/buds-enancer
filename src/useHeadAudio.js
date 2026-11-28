import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { impulseTable, makeSpatialScene, placedGain, speakerScene } from './spatialAudio';

// Present only in the development build. Expo Go cannot read the earbuds' head tracker.
const native = requireOptionalNativeModule('HeadAudio');
const POLL_MS = 200;
const IDLE = { playing: false, positionSeconds: 0, durationSeconds: 0 };

export const headAudioAvailable = native !== null;

const flatSources = (sources) => sources.flatMap(
  ({ channel = 0, azimuth, elevation = 0, delay, gain, taps }) => [channel, azimuth, elevation, delay, gain, taps],
);

// Head tracker state and a player whose sound stays fixed in the room while the head turns.
// The state is "on", "restricted" (Android keeps the tracker to itself), "none" or "unavailable".
export function useHeadAudio() {
  const [tracker, setTracker] = useState({ state: native ? 'none' : 'unavailable', yawDegrees: 0 });
  const [playback, setPlayback] = useState(IDLE);
  const fileRate = useRef(null);

  useEffect(() => {
    if (!native) return undefined;
    const read = () => {
      const { state, yawDegrees } = native.tracker();
      const rounded = Math.round(yawDegrees);
      setTracker((last) => (last.state === state && last.yawDegrees === rounded ? last : { state, yawDegrees: rounded }));
      const { playing, positionSeconds, durationSeconds } = native.playback();
      const second = Math.floor(positionSeconds);
      setPlayback((last) => (last.playing === playing && last.positionSeconds === second && last.durationSeconds === durationSeconds
        ? last : { playing, positionSeconds: second, durationSeconds }));
    };
    read();
    const timer = setInterval(read, POLL_MS);
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') native.stop();
    });
    return () => {
      clearInterval(timer);
      listener.remove();
      native.close();
    };
  }, []);

  // Takes where the head points now as straight ahead.
  const recenter = useCallback(() => native?.recenter(), []);

  // Makes the sound turn with the phone instead of staying fixed in the room.
  const followPhone = useCallback((on) => native?.followPhone(on), []);

  // Where the nose points: degrees clockwise since the last recenter and degrees above level.
  const readDirection = useCallback(() => {
    const { yawDegrees, pitchDegrees } = native.tracker();
    return { azimuth: yawDegrees, elevation: pitchDegrees };
  }, []);

  // Loops a test sound until stopped.
  const play = useCallback(({ model, seed, ...place }, levelDbfs) => {
    const scene = makeSpatialScene(place, seed, model.roomDb);
    const gain = placedGain(place, seed, model, levelDbfs);
    const table = impulseTable(model);
    const sources = scene.sources.map((source) => ({ ...source, taps: Math.min(source.taps, table.taps) }));
    native.play(scene.sampleRate, gain, flatSources(sources), scene.stimulus, scene.bed.left, scene.bed.right, table.left, table.right);
  }, []);

  // Plays an audio file once through two virtual speakers in front of the listener.
  const playFile = useCallback((uri, model, layout) => {
    const { sampleRate } = native.fileInfo(uri);
    const { sources, table, gain, roomGain } = speakerScene(model, sampleRate, layout);
    native.playFile(uri, gain, roomGain, flatSources(sources), table.left, table.right);
    fileRate.current = sampleRate;
  }, []);

  // Moves the speakers of the file that is playing, without restarting it.
  const moveSpeakers = useCallback((model, layout) => {
    if (fileRate.current === null) return;
    const { sources, roomGain } = speakerScene(model, fileRate.current, layout);
    native.moveSources(flatSources(sources), roomGain);
  }, []);

  const stop = useCallback(() => native?.stop(), []);

  return { tracker, playback, recenter, followPhone, readDirection, play, playFile, moveSpeakers, stop };
}

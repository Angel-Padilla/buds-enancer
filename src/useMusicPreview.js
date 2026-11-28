import { useEffect, useRef, useState } from 'react';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { renderMusicPreview } from './musicEq';
import { readWaveExcerpt } from './wav';

export const PREVIEW_SECONDS = 20;

export function useMusicPreview(profile, settings) {
  const player = useAudioPlayer();
  const status = useAudioPlayerStatus(player);
  const cache = useRef(null);
  const pending = useRef(null);
  const statusWhenPlayRequested = useRef(null);
  const [track, setTrack] = useState(null);
  const [busy, setBusy] = useState(false);
  const [variant, setVariant] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    setTrack(null);
    setBusy(false);
    setVariant(null);
    setError(null);
    return () => {
      pending.current = null;
      removeTemporary(cache.current?.directory);
      cache.current = null;
    };
  }, []);

  function stop() {
    player.pause();
    setVariant(null);
    setError(null);
  }

  async function chooseTrack() {
    if (pending.current) return;
    stop();
    const request = {};
    pending.current = request;
    setBusy(true);

    try {
      const selection = await File.pickFileAsync({});
      if (selection.canceled || pending.current !== request) return;
      const source = selection.result;

      const handle = source.open(FileMode.ReadOnly);
      let audio;
      try {
        audio = await readWaveExcerpt(handle, PREVIEW_SECONDS);
      } finally {
        handle.close();
      }
      if (pending.current !== request) return;

      removeTemporary(cache.current?.directory);
      cache.current = null;
      const name = source.name;
      setTrack({
        id: Date.now(),
        name: /\.wav$/i.test(name) ? name : 'Selected WAV',
        seconds: audio.left.length / audio.sampleRate,
        audio,
      });
    } catch (cause) {
      if (pending.current === request) {
        setError(cause instanceof Error ? cause.message : 'Could not read the selected WAV.');
      }
    } finally {
      finishRequest(request);
    }
  }

  async function play(version) {
    if (!track || pending.current) return;
    stop();
    const request = {};
    pending.current = request;
    const settingsKey = `${settings.strength},${settings.bassDb},${settings.trebleDb},${settings.spatial}`;
    let directory;
    try {
      if (cache.current?.settingsKey !== settingsKey) {
        setBusy(true);
        await setAudioModeAsync({ interruptionMode: 'doNotMix', shouldPlayInBackground: false });
        if (pending.current !== request) return;
        const preview = renderMusicPreview(track.audio, profile, settings);
        const name = `music-preview-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        directory = new Directory(Paths.cache, name);
        directory.create();
        const original = new File(directory, 'original.wav');
        const corrected = new File(directory, 'corrected.wav');
        original.writeSync(preview.original);
        corrected.writeSync(preview.corrected);
        removeTemporary(cache.current?.directory);
        cache.current = { directory, settingsKey, original: original.uri, corrected: corrected.uri };
      }
      statusWhenPlayRequested.current = status;
      player.replace(cache.current[version]);
      player.play();
      setVariant(version);
    } catch (cause) {
      if (pending.current === request) {
        setError(cause instanceof Error ? cause.message : 'Could not play the excerpt. Try again.');
      }
    } finally {
      if (directory !== cache.current?.directory) removeTemporary(directory);
      finishRequest(request);
    }
  }

  function finishRequest(request) {
    if (pending.current === request) {
      pending.current = null;
      setBusy(false);
    }
  }

  return {
    track,
    busy,
    playing: status.playing ? variant : null,
    audibleVariant: status !== statusWhenPlayRequested.current
      && (status.didJustFinish || (status.playing && !status.isBuffering && status.currentTime > 0))
      ? variant : null,
    error: error ?? (variant && status.error ? 'Could not play the excerpt. Try again.' : null),
    chooseTrack,
    play,
    stop,
  };
}

function removeTemporary(entry) {
  try {
    if (entry?.exists) entry.delete();
  } catch {
    // The OS can reclaim cached files if immediate cleanup fails.
  }
}

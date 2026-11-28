import { useEffect, useState } from 'react';
import { BackHandler, ScrollView, Text, View } from 'react-native';
import { File } from 'expo-file-system';
import { DEFAULT_MODEL } from './spatialAudio';
import { fitSummary } from './spatialFit';
import { Action, styles } from './ui';
import { headAudioAvailable, useHeadAudio } from './useHeadAudio';

const DISTANCES = [{ label: 'Near', distance: 0.8 }, { label: 'Medium', distance: 1.4 }, { label: 'Far', distance: 2.5 }];

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

// Plays a music file through two virtual speakers that stay in front of the listener.
export function Listen({ fit, correcting, onBack }) {
  const { tracker, playback, recenter, playFile, stop } = useHeadAudio();
  const [track, setTrack] = useState(null);
  const [error, setError] = useState(null);
  const [distance, setDistance] = useState(1.4);
  const tracked = tracker.state === 'on';

  function leave() {
    stop();
    onBack();
  }

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => listener.remove();
  });

  function start(file, speakerDistance = distance) {
    try {
      recenter();
      playFile(file.uri, fit ?? DEFAULT_MODEL, speakerDistance);
      setError(null);
    } catch {
      setError('This file could not be played. Try an MP3, M4A, FLAC, OGG or WAV file.');
    }
  }

  async function choose() {
    try {
      const selection = await File.pickFileAsync({});
      if (selection.canceled) return;
      stop();
      setTrack(selection.result);
      start(selection.result);
    } catch {
      setError('The file could not be opened.');
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>Listen</Text>
      {headAudioAvailable ? (
        <>
          <Text style={styles.instructions}>
            Plays a music file through two virtual speakers in front of you.
            {tracked
              ? ' They stay in place when you turn, nod or tilt your head.'
              : ' Without head tracking they turn with your head.'}
            {' '}Turn off Sony’s spatial sound modes.
          </Text>
          <Text style={styles.detail}>
            {fit ? `Your fit: ${fitSummary(fit)}` : 'No spatial fit yet: using Ears A. Run the fit from the spatial check.'}
          </Text>
          <Text style={styles.detail}>
            {correcting
              ? 'Your per-ear correction is applied.'
              : 'Your per-ear correction is not applied. Turn on “Correct all audio” on the results screen to add it.'}
          </Text>
          <View style={styles.panel}>
            <Text accessibilityRole="header" style={styles.progress}>{track ? track.name : 'No file chosen'}</Text>
            {track && (
              <Text style={styles.message}>
                {playback.playing ? `Playing · ${clock(playback.positionSeconds)} of ${clock(playback.durationSeconds)}` : 'Stopped'}
              </Text>
            )}
            {error && <Text accessibilityLiveRegion="polite" style={styles.message}>{error}</Text>}
            <Action label={track ? 'Choose another file' : 'Choose a music file'} onPress={choose} primary={!track} />
            {track && (playback.playing
              ? <Action label="Stop" onPress={stop} primary />
              : <Action label="Play from the start" onPress={() => start(track)} primary />)}
            {tracked && <Action label="Put the speakers in front of me" onPress={recenter} />}
            <Text accessibilityRole="header" style={[styles.progress, styles.settingsHeading]}>Speaker distance</Text>
            <Text style={styles.detail}>Farther speakers sound more of the room, at the same loudness. Changing it restarts the track.</Text>
            <View style={styles.actionRow}>
              {DISTANCES.map((option) => (
                <Action
                  key={option.label}
                  label={option.label}
                  onPress={() => { setDistance(option.distance); if (track && playback.playing) start(track, option.distance); }}
                  primary={distance === option.distance}
                  compact
                />
              ))}
            </View>
          </View>
          <Text style={styles.detail}>
            {tracked
              ? 'Head tracking on. Playback stops when you leave the app.'
              : 'Head tracking off. Playback stops when you leave the app.'}
          </Text>
        </>
      ) : (
        <Text style={styles.detail}>Not available in Expo Go. Install the app with “npm run android:build”.</Text>
      )}
      <Action label="Back" onPress={leave} secondary />
    </ScrollView>
  );
}

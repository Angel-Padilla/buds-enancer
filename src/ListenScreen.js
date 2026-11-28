import { useEffect, useState } from 'react';
import { BackHandler, ScrollView, Text, View } from 'react-native';
import { File } from 'expo-file-system';
import { DEFAULT_MODEL } from './spatialAudio';
import { DEFAULT_SPEAKERS, describeSpeaker, moveSpeaker, speakersAtPhone } from './speakerLayout';
import { SignalTest } from './SignalTestScreen';
import { SpeakerSphere } from './SpeakerSphere';
import { fitSummary } from './spatialFit';
import { Action, styles } from './ui';
import { headAudioAvailable, useHeadAudio } from './useHeadAudio';

const DISTANCES = [{ label: 'In hand', distance: 0.5 }, { label: 'Near', distance: 0.8 }, { label: 'Medium', distance: 1.4 }, { label: 'Far', distance: 2.5 }];

// Where a phone held in front of the chest is, in degrees above ear level.
const HAND_ELEVATION = -30;

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

// Plays a music file through two virtual speakers that stay in front of the listener.
export function Listen({ fit, speakers, onSaveSpeakers, correcting, onBack }) {
  const { tracker, playback, recenter, followPhone, readDirection, playFile, moveSpeakers, stop } = useHeadAudio();
  const [track, setTrack] = useState(null);
  const [error, setError] = useState(null);
  const [layout, setLayout] = useState(speakers ?? DEFAULT_SPEAKERS);
  const [dragging, setDragging] = useState(false);
  const [testingSignal, setTestingSignal] = useState(false);
  const model = fit ?? DEFAULT_MODEL;
  const tracked = tracker.state === 'on';

  function leave() {
    stop();
    onBack();
  }

  useEffect(() => {
    // The signal test handles the back button itself while it is open.
    if (testingSignal) return undefined;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => listener.remove();
  });

  function start(file) {
    try {
      recenter();
      followPhone(tracked && Boolean(layout.atPhone));
      playFile(file.uri, model, layout);
      setError(null);
    } catch {
      setError('This file could not be played. Try an MP3, M4A, FLAC, OGG or WAV file.');
    }
  }

  // Applies a new layout to the sound at once. It is saved when a drag ends or a button is used.
  function arrange(next, save) {
    setLayout(next);
    followPhone(tracked && Boolean(next.atPhone));
    try {
      if (playback.playing) moveSpeakers(model, next);
    } catch {
      setError('The speakers could not be moved.');
    }
    if (save) onSaveSpeakers(next);
  }

  // The listener is looking at the phone: that direction becomes straight ahead, and the
  // speakers go where the nose points.
  function placeAtPhone() {
    recenter();
    arrange(speakersAtPhone(readDirection().elevation), true);
  }

  // Without looking: the phone starts in front and a little down, to be dragged into place.
  function placeByHand() {
    arrange(speakersAtPhone(HAND_ELEVATION), true);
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

  // Music keeps playing behind the test, so the readings are taken as they would be in use.
  if (testingSignal) return <SignalTest onBack={() => setTestingSignal(false)} />;

  return (
    <ScrollView contentContainerStyle={styles.content} scrollEnabled={!dragging}>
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
            {tracked && <Action label="Look at your phone, then tap: sound from the phone" onPress={placeAtPhone} />}
            {!layout.atPhone && <Action label="Place the phone by hand" onPress={placeByHand} />}
            {layout.atPhone && (
              <Text style={styles.detail}>
                The sound is placed at your phone{tracked ? ' and turns with it' : ''}. The earbuds cannot
                measure where the phone is: drag it below to where the phone is, and set how far it is
                under Speaker distance.
              </Text>
            )}
          </View>
          <View style={styles.panel}>
            <Text accessibilityRole="header" style={styles.progress}>Speaker positions</Text>
            <Text style={styles.detail}>
              You are in the middle, seen from above, facing the top. {layout.atPhone
                ? 'Drag L or R to where the phone is: both move together.'
                : 'Drag L and R to where each speaker should be.'} The ring is ear level: toward the middle is higher, up to straight above, and
              toward the edge is lower.
            </Text>
            <SpeakerSphere
              layout={layout}
              onMove={(side, direction, done) => arrange(moveSpeaker(layout, side, direction), done)}
              onDragging={setDragging}
            />
            <Text accessibilityLiveRegion="polite" style={styles.message}>Left · {describeSpeaker(layout.left)}</Text>
            <Text accessibilityLiveRegion="polite" style={styles.message}>Right · {describeSpeaker(layout.right)}</Text>
            {!layout.atPhone && (
              <Action
                label={layout.mirrored ? 'Move each speaker separately' : 'Keep the speakers mirrored'}
                onPress={() => arrange(layout.mirrored ? { ...layout, mirrored: false } : moveSpeaker({ ...layout, mirrored: true }, 'right', layout.right), true)}
              />
            )}
            <Action label="Back to standard stereo" onPress={() => arrange({ ...DEFAULT_SPEAKERS, distance: layout.distance }, true)} secondary />
            <Text accessibilityRole="header" style={[styles.progress, styles.settingsHeading]}>Speaker distance</Text>
            <Text style={styles.detail}>
              {layout.atPhone
                ? 'A phone farther away sounds quieter and more of the room.'
                : 'Farther speakers sound more of the room, at the same loudness.'}
            </Text>
            <View style={styles.actionRow}>
              {DISTANCES.map((option) => (
                <Action
                  key={option.label}
                  label={option.label}
                  onPress={() => arrange({ ...layout, distance: option.distance }, true)}
                  primary={layout.distance === option.distance}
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
          <Action label="Test the earbuds’ signal strength" onPress={() => setTestingSignal(true)} secondary />
        </>
      ) : (
        <Text style={styles.detail}>Not available in Expo Go. Install the app with “npm run android:build”.</Text>
      )}
      <Action label="Back" onPress={leave} secondary />
    </ScrollView>
  );
}

import { useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, Text, View } from 'react-native';
import { ROOM_LEVELS } from './spatialAudio';
import { answerFit, FIT_TRIALS, fitSummary, HEAD_SIZES, startFit } from './spatialFit';
import { Action, styles } from './ui';
import { useAutoAdvance } from './useAutoAdvance';

const LEVEL_DBFS = -34;
const DEMO_ANGLE = 30;
const HEIGHTS = [{ label: 'Below', elevation: -30 }, { label: 'Level', elevation: 0 }, { label: 'Above', elevation: 40 }];
const DISTANCES = [{ label: 'Near', distance: 0.6 }, { label: 'Medium', distance: 1.4 }, { label: 'Far', distance: 2.5 }];

// Finds the measured ears the listener locates sounds best with. Each sound keeps playing from
// a fixed place in the room until the listener has turned to face it and confirms. Head size
// and room level are then chosen by ear.
export function SpatialFit({ head, saved, onSave, onBack }) {
  const [fit, setFit] = useState(null);
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState(null);
  const [demo, setDemo] = useState(false);
  // Where the demo sound is. Trying heights and distances changes nothing in the fit.
  const [place, setPlace] = useState({ elevation: 0, distance: 1.4 });
  // After a pause the sound returns to where it was in the room instead of being placed again.
  const resuming = useRef(false);
  const trial = fit?.queue[0];
  // The fit to hear and adjust: the one just found, or the saved one before a new run.
  const mine = fit ? fit.result : saved;
  const [running, setRunning] = useAutoAdvance(Boolean(trial) && !playing, playSound);

  function leave() {
    head.stop();
    onBack();
  }

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => listener.remove();
  });

  function begin() {
    head.stop();
    setFit(startFit());
    resuming.current = false;
    setPlaying(false);
    setMessage(null);
    setDemo(false);
    setRunning(true);
  }

  // The sound is placed relative to where the head points at this moment.
  function playSound() {
    try {
      if (!resuming.current) head.recenter();
      resuming.current = false;
      head.play({ model: { ears: trial.ears }, angle: trial.angle, elevation: trial.elevation, seed }, LEVEL_DBFS);
      setPlaying(true);
      setMessage(null);
    } catch {
      setRunning(false);
      setMessage('Could not play the sound. Try again.');
    }
  }

  function answer(response) {
    head.stop();
    resuming.current = false;
    setPlaying(false);
    const next = answerFit(fit, response);
    setFit(next);
    // Kept as soon as it is found, so leaving the screen does not lose it.
    if (next.result) onSave(next.result);
  }

  function pause() {
    head.stop();
    setPlaying(false);
    setRunning(false);
    setMessage('Paused. This sound returns to the same place when you resume.');
    resuming.current = true;
  }

  // Loops a sound that stays in place, with the fit and any change to it. Changes are kept.
  function playDemo(change, at = place) {
    const next = { ...mine, ...change };
    try {
      if (!demo) head.recenter();
      head.play({ model: next, angle: DEMO_ANGLE, ...at, seed }, LEVEL_DBFS);
      setPlace(at);
      setDemo(true);
      setMessage(null);
      if (change) {
        onSave(next);
        if (fit) setFit({ ...fit, result: next });
      }
    } catch {
      setMessage('Could not play the sound. Try again.');
    }
  }

  function stopDemo() {
    head.stop();
    setDemo(false);
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>Fit spatial sound</Text>
      {!fit && (
        <>
          <Text style={styles.instructions}>
            {FIT_TRIALS} sounds, a few minutes. Stand, or sit on a chair that turns, so you can face any
            direction, including behind you. Each sound keeps playing from one place in the room, some of
            them above or below you: turn and tilt your head until it is straight in front of your nose, then
            confirm. Hold the phone where you can see it without looking down. The next sound starts by itself.
          </Text>
          <Action label={saved ? 'Run the fit again' : 'Start fit'} onPress={begin} primary={!saved} />
        </>
      )}
      {trial && (
        <View style={styles.panel}>
          <Text accessibilityLiveRegion="polite" style={styles.progress}>
            Sound {fit.answers.length + 1} of {FIT_TRIALS}
          </Text>
          <Text accessibilityLiveRegion="polite" style={styles.message}>
            {message ?? 'Turn and tilt your head until the sound is straight in front of your nose, then confirm.'}
          </Text>
          <Action label="It is in front of me" onPress={() => answer(head.readDirection())} disabled={!playing} primary />
          <Action label="Couldn’t place it" onPress={() => answer(null)} disabled={!playing} secondary />
          {running
            ? <Action label="Pause" onPress={pause} />
            : <Action label="Resume" onPress={() => setRunning(true)} primary />}
        </View>
      )}
      {mine && (
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={styles.progress}>{fit ? 'Your best match' : 'Your fit'}</Text>
          <Text accessibilityLiveRegion="polite" style={styles.message}>{fitSummary(mine)}</Text>
          <Text style={styles.detail}>
            Guessing blindly would be off by 90° on average. The buttons below play a sound that should stay
            in one place while you turn your head slowly from side to side. Changes are saved as you make them.
          </Text>
          {message && <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>}
          {demo
            ? <Action label="Stop the sound" onPress={stopDemo} />
            : <Action label="Hear my fit" onPress={() => playDemo(null)} primary />}
          <Text accessibilityRole="header" style={[styles.progress, styles.settingsHeading]}>Head size</Text>
          <Text style={styles.detail}>
            Pick the one where the sound stays most still. If it swings against your head movement the head
            is set too wide. If it follows your head, too narrow.
          </Text>
          <View style={styles.actionRow}>
            {HEAD_SIZES.map(({ label, scale }) => (
              <Action key={scale} label={label} onPress={() => playDemo({ headScale: scale })} primary={mine.headScale === scale} compact />
            ))}
          </View>
          <Text accessibilityRole="header" style={[styles.progress, styles.settingsHeading]}>Room</Text>
          <Text style={styles.detail}>Pick the one that sounds most outside your head without sounding echoey.</Text>
          <View style={styles.actionRow}>
            {ROOM_LEVELS.map(({ label, db }) => (
              <Action key={db} label={label} onPress={() => playDemo({ roomDb: db })} primary={mine.roomDb === db} compact />
            ))}
          </View>
          <Text accessibilityRole="header" style={[styles.progress, styles.settingsHeading]}>Try a height and distance</Text>
          <Text style={styles.detail}>Only moves this demo sound. Height is the hardest to hear with ears that are not your own.</Text>
          <View style={styles.actionRow}>
            {HEIGHTS.map(({ label, elevation }) => (
              <Action key={label} label={label} onPress={() => playDemo(null, { ...place, elevation })} primary={demo && place.elevation === elevation} compact />
            ))}
          </View>
          <View style={styles.actionRow}>
            {DISTANCES.map(({ label, distance }) => (
              <Action key={label} label={label} onPress={() => playDemo(null, { ...place, distance })} primary={demo && place.distance === distance} compact />
            ))}
          </View>
          {fit && <Action label="Run the fit again" onPress={begin} />}
        </View>
      )}
      <Action label="Back to spatial check" onPress={leave} secondary />
    </ScrollView>
  );
}

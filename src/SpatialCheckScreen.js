import { useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, Text, View } from 'react-native';
import { makeSpatialSound, SPATIAL_CREDIT } from './spatialAudio';
import { fitSummary } from './spatialFit';
import { DistanceCheck } from './DistanceCheckScreen';
import { SpatialFit } from './SpatialFitScreen';
import { DIRECTIONS, makeSpatialTrials, PROFILES, scoreDirection, spatialResultText } from './spatialCheck';
import { Action, styles } from './ui';
import { useAutoAdvance } from './useAutoAdvance';
import { headAudioAvailable, useHeadAudio } from './useHeadAudio';
import { useTonePlayback } from './useTonePlayback';

const LEVEL_DBFS = -34;
const UNLOCK_COMMAND = 'adb shell cmd sensorservice unrestrict-ht';
const TRACKER_HELP = {
  restricted: `Your earbuds report head movement, but Android keeps it for its own spatial audio. To let this app use it, connect the phone to a computer and run “${UNLOCK_COMMAND}”. It lasts until the phone restarts.`,
  waiting: 'Waiting for the earbuds to report head movement. Keep both in your ears.',
  none: `No head tracker found. Turn on spatial audio with head tracking for the earbuds in the phone’s Bluetooth settings, then run “${UNLOCK_COMMAND}” from a computer.`,
  unavailable: 'Head tracking is not available in Expo Go. Install the app with “npm run android:build”.',
};

const emptyScores = () => ({ A: 0, B: 0, unclear: { A: 0, B: 0 } });

export function SpatialCheck({ saved, onSave, fit, onSaveFit, onBack }) {
  const { play, stop: stopFile } = useTonePlayback(makeSpatialSound);
  const head = useHeadAudio();
  const { tracker, play: playTracked, stop: stopTracked } = head;
  const [fitting, setFitting] = useState(false);
  const [checkingDistance, setCheckingDistance] = useState(false);
  // After a pause the sound returns to where it was in the room instead of being placed again.
  const resuming = useRef(false);
  const tracked = tracker.state === 'on';
  const [trials, setTrials] = useState([]);
  const [index, setIndex] = useState(0);
  const [scores, setScores] = useState(emptyScores);
  const [phase, setPhase] = useState('ready');
  const [error, setError] = useState(null);
  const trial = trials[index];
  const finished = trials.length > 0 && !trial;
  const [running, setRunning] = useAutoAdvance(Boolean(trial) && phase === 'ready', playSound);

  function stop() {
    stopFile();
    stopTracked();
  }

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      stop();
      onBack();
      return true;
    });
    return () => listener.remove();
  }, [onBack, stopFile, stopTracked]);

  function begin() {
    stop();
    setTrials(makeSpatialTrials());
    resuming.current = false;
    setIndex(0);
    setScores({ ...emptyScores(), headTracked: tracked });
    setPhase('ready');
    setError(null);
    setRunning(true);
  }

  function pause() {
    stop();
    setPhase('ready');
    setRunning(false);
    resuming.current = true;
  }

  function playSound() {
    setError(null);
    if (headAudioAvailable) {
      // The sound loops until it is answered, placed relative to where the head points now.
      try {
        stopFile();
        if (!resuming.current) head.recenter();
        resuming.current = false;
        playTracked({ model: trial.profile, angle: trial.angle, seed: trial.seed }, LEVEL_DBFS);
        setPhase('answering');
      } catch {
        setError('Could not play the sound. Try again.');
        setPhase('ready');
        setRunning(false);
      }
      return;
    }
    setPhase('playing');
    void play(trial, LEVEL_DBFS, trial.seed, () => setPhase('answering'), (failure) => {
      setError(failure);
      setPhase('ready');
      setRunning(false);
    });
  }

  function answer(angle) {
    stop();
    resuming.current = false;
    const nextScores = scoreDirection(scores, trial, angle);
    setScores(nextScores);
    setIndex(index + 1);
    setPhase('ready');
    if (index + 1 === trials.length) onSave(nextScores);
  }

  if (checkingDistance) {
    return <DistanceCheck fit={fit} onBack={() => setCheckingDistance(false)} />;
  }

  if (fitting) {
    return <SpatialFit head={head} saved={fit} onSave={onSaveFit} onBack={() => setFitting(false)} />;
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>Spatial check</Text>
      <Text style={styles.instructions}>
        Use both earbuds with mono off and Sony’s spatial sound modes off.
        {tracked
          ? ' Each sound is placed relative to where you face when it starts. Slowly turn your head a little to each side while you listen: the sound stays where it is in the room.'
          : ' Keep your head facing forward.'}
        {' '}Choose where each sound seemed to come from. The next one starts by itself.
      </Text>
      <Text style={styles.detail}>
        {tracked ? `Head tracking on · ${headText(tracker.yawDegrees)}` : TRACKER_HELP[tracker.state]}
      </Text>
      <View style={styles.panel}>
        {trial ? (
          <>
            <Text accessibilityLiveRegion="polite" style={styles.progress}>Sound {index + 1} of {trials.length}</Text>
            {error && <Text accessibilityLiveRegion="polite" style={styles.message}>{error}</Text>}
            {DIRECTIONS.map(({ angle, label }) => (
              <Action key={angle} label={label} onPress={() => answer(angle)} disabled={phase === 'ready'} />
            ))}
            <Action label="Couldn’t place it" onPress={() => answer(null)} disabled={phase === 'ready'} secondary />
            {!headAudioAvailable && phase === 'answering' && <Action label="Replay sound" onPress={playSound} />}
            {running
              ? <Action label="Pause" onPress={pause} />
              : <Action label="Resume" onPress={() => setRunning(true)} primary />}
          </>
        ) : (
          <>
            <Text accessibilityRole="header" style={styles.progress}>
              {finished ? 'Spatial results' : saved ? 'Last spatial check' : 'Compare two spatial profiles'}
            </Text>
            {finished || saved ? (
              <SpatialScores scores={finished ? scores : saved} />
            ) : (
              <Text style={styles.detail}>Sixteen sounds compare two measured profiles in four directions.</Text>
            )}
            <Action label={finished ? 'Run again' : 'Start spatial check'} onPress={begin} primary />
          </>
        )}
      </View>
      {!trial && (
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={styles.progress}>Fit spatial sound to you</Text>
          <Text style={styles.detail}>
            {fit ? `Current fit: ${fitSummary(fit)}` : 'Chooses among six measured ears and adjusts head size and room by having you turn to face each sound.'}
            {tracked ? '' : ' Needs head tracking.'}
          </Text>
          <Action label={fit ? 'Fit again' : 'Start the fit'} onPress={() => { stop(); setFitting(true); }} disabled={!tracked} />
        </View>
      )}
      {!trial && (
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={styles.progress}>Distance check</Text>
          <Text style={styles.detail}>Eight pairs: which of two equally loud sounds is nearer.</Text>
          <Action label="Open distance check" onPress={() => { stop(); setCheckingDistance(true); }} />
        </View>
      )}
      <Text style={styles.detail}>{SPATIAL_CREDIT}.</Text>
      <Action label="Back to calibration" onPress={() => { stop(); onBack(); }} secondary />
    </ScrollView>
  );
}

function SpatialScores({ scores }) {
  const better = scores.A === scores.B ? null : scores.A > scores.B ? 'A' : 'B';
  return (
    <View accessibilityLiveRegion="polite">
      {PROFILES.map(({ id, label }) => (
        <View key={id}>
          <Text style={styles.message}>{label} · {spatialResultText(scores[id])}</Text>
          {scores.unclear && <Text style={styles.detail}>{scores.unclear[id]} unclear</Text>}
        </View>
      ))}
      {scores.headTracked && <Text style={styles.detail}>Taken with head tracking.</Text>}
      <Text style={styles.difference}>
        {better ? `You identified more directions with Profile ${better}.` : 'Both profiles had the same score.'}
      </Text>
    </View>
  );
}

function headText(yawDegrees) {
  if (yawDegrees === 0) return 'head facing forward';
  return `head turned ${Math.abs(yawDegrees)}° ${yawDegrees < 0 ? 'left' : 'right'}`;
}

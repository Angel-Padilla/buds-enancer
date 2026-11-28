import { useEffect, useState } from 'react';
import { BackHandler, ScrollView, Text, View } from 'react-native';
import { DEFAULT_MODEL, makeDistancePair } from './spatialAudio';
import { Action, styles } from './ui';
import { useAutoAdvance } from './useAutoAdvance';
import { useTonePlayback } from './useTonePlayback';

const LEVEL_DBFS = -34;
const NEAR = 0.6;
const FAR = 2.5;
const ANGLES = [45, 135, 225, 315];
const TRIALS = 8;

// Two sounds from one direction at the same loudness, one near and one far. Telling which is
// nearer then depends on hearing the room, which is what gives a sense of distance.
export function DistanceCheck({ fit, onBack }) {
  const { play, stop } = useTonePlayback(makeDistancePair);
  const [trials, setTrials] = useState(null);
  const [index, setIndex] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [phase, setPhase] = useState('ready');
  const [error, setError] = useState(null);
  const trial = trials?.[index];
  const [running, setRunning] = useAutoAdvance(Boolean(trial) && phase === 'ready', playPair);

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

  function begin() {
    stop();
    const seed = Math.floor(Math.random() * 2 ** 32);
    setTrials(Array.from({ length: TRIALS }, (_, trialIndex) => (
      { angle: ANGLES[trialIndex % ANGLES.length], nearFirst: Math.random() < 0.5, seed }
    )));
    setIndex(0);
    setCorrect(0);
    setPhase('ready');
    setError(null);
    setRunning(true);
  }

  function playPair() {
    setPhase('playing');
    setError(null);
    const distances = trial.nearFirst ? [NEAR, FAR] : [FAR, NEAR];
    void play({ model: fit ?? DEFAULT_MODEL, angle: trial.angle, distances }, LEVEL_DBFS, trial.seed, () => setPhase('answering'), (failure) => {
      setError(failure);
      setPhase('ready');
      setRunning(false);
    });
  }

  function answer(firstWasNearer) {
    stop();
    setCorrect(correct + Number(firstWasNearer === trial.nearFirst));
    setIndex(index + 1);
    setPhase('ready');
  }

  function pause() {
    stop();
    setPhase('ready');
    setRunning(false);
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>Distance check</Text>
      <Text style={styles.instructions}>
        Each pair plays the same sound twice from one direction, once near and once far, at the same
        loudness. Choose which one sounded nearer. Keep your head facing forward.
      </Text>
      <View style={styles.panel}>
        {trial ? (
          <>
            <Text accessibilityLiveRegion="polite" style={styles.progress}>Pair {index + 1} of {TRIALS}</Text>
            {error && <Text accessibilityLiveRegion="polite" style={styles.message}>{error}</Text>}
            <Action label="First was nearer" onPress={() => answer(true)} disabled={phase !== 'answering'} />
            <Action label="Second was nearer" onPress={() => answer(false)} disabled={phase !== 'answering'} />
            {phase === 'answering' && <Action label="Replay pair" onPress={playPair} />}
            {running
              ? <Action label="Pause" onPress={pause} />
              : <Action label="Resume" onPress={() => setRunning(true)} primary />}
          </>
        ) : (
          <>
            {trials && (
              <Text accessibilityLiveRegion="polite" style={styles.message}>
                {correct} of {TRIALS} correct. Guessing gives about {TRIALS / 2}.
              </Text>
            )}
            <Action label={trials ? 'Run again' : 'Start distance check'} onPress={begin} primary />
          </>
        )}
      </View>
      <Action label="Back to spatial check" onPress={leave} secondary />
    </ScrollView>
  );
}

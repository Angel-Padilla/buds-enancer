import { useEffect, useState } from 'react';
import { BackHandler, ScrollView, Text, View } from 'react-native';
import { answerDetection, beginDetection, EAR_CHECK_FREQUENCIES, LOUDEST_LEVEL, QUIETEST_LEVEL } from './earCheck';
import { makeDetectionPair } from './tonePair';
import { Action, styles } from './ui';
import { useAutoAdvance } from './useAutoAdvance';
import { useTonePlayback } from './useTonePlayback';

const PLAY_MESSAGE = 'Play two intervals and listen for the faint tone.';

export function EarCheck({ saved, earlier, onSave, onBack }) {
  const { play, stop } = useTonePlayback(makeDetectionPair);
  const [frequency, setFrequency] = useState(null);
  const [trial, setTrial] = useState(null);
  const [results, setResults] = useState([]);
  const [phase, setPhase] = useState('ready');
  const [message, setMessage] = useState(PLAY_MESSAGE);
  const [running, setRunning] = useAutoAdvance(Boolean(frequency) && results.length < 2 && phase === 'ready', playPair);

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      stop();
      onBack();
      return true;
    });
    return () => listener.remove();
  }, [onBack, stop]);

  function begin(checkFrequency) {
    stop();
    setFrequency(checkFrequency);
    setTrial(beginDetection());
    setResults([]);
    setPhase('ready');
    setMessage(PLAY_MESSAGE);
    setRunning(false);
  }

  function pause() {
    stop();
    setPhase('ready');
    setMessage('Paused. These intervals play again when you resume.');
    setRunning(false);
  }

  function playPair() {
    const channel = results.length === 0 ? 'left' : 'right';
    setPhase('playing');
    setMessage(PLAY_MESSAGE);
    void play({ frequencyHz: frequency.frequencyHz, channel }, trial.levelDbfs, trial.testFirst, () => {
      setPhase('answering');
      setMessage('Which marker was followed by the faint tone?');
    }, (error) => {
      setPhase('ready');
      setMessage(error);
      setRunning(false);
    });
  }

  function finishEar(result) {
    const nextResults = [...results, result];
    setResults(nextResults);
    setPhase('ready');
    if (nextResults.length === 2) {
      onSave(frequency.frequencyHz, nextResults);
    } else {
      setTrial(beginDetection());
      setMessage('Right ear next. Keep the same media volume.');
    }
  }

  function answer(firstInterval) {
    const nextTrial = answerDetection(trial, firstInterval);
    if (nextTrial.result) {
      finishEar(nextTrial.result);
    } else {
      setTrial(nextTrial);
      setPhase('ready');
      setMessage('Next intervals.');
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>Ear check</Text>
      <Text style={styles.instructions}>
        Wear both earbuds in a quiet room. Turn off mono audio and keep media volume low and fixed.
        Each pair has two short markers. Only one is followed by a faint test tone.
      </Text>
      <Text style={styles.detail}>Results show digital playback levels for this setup, in dBFS.</Text>

      {!frequency && EAR_CHECK_FREQUENCIES.map((option) => (
        <View style={styles.panel} key={option.frequencyHz}>
          <Text accessibilityRole="header" style={styles.progress}>{option.label}</Text>
          {saved[option.frequencyHz] && (
            <>
              <Text style={styles.detail}>Check with “couldn’t tell”</Text>
              <EarResults results={saved[option.frequencyHz]} />
            </>
          )}
          {earlier[option.frequencyHz] && (
            <>
              <Text style={styles.detail}>Earlier two-choice check</Text>
              <EarResults results={earlier[option.frequencyHz]} />
            </>
          )}
          <Action
            label={`Check ${option.label}`}
            onPress={() => begin(option)}
            primary={option.frequencyHz === 1_000}
          />
        </View>
      ))}

      {frequency && (
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={styles.progress}>
            {frequency.label}{results.length === 2
              ? ' · Result' : ` · ${results.length === 0 ? 'Left ear' : 'Right ear'} · Pair ${trial.trials + 1}`}
          </Text>
          {results.length === 2 ? (
            <>
              <EarResults results={results} />
              <Action label="Choose another frequency" onPress={() => setFrequency(null)} primary />
            </>
          ) : (
            <>
              <Text accessibilityLiveRegion="polite" style={[styles.message, styles.prompt]}>{message}</Text>
              <Action
                label={phase === 'playing' ? 'Playing…' : phase === 'answering' ? 'Replay intervals' : running ? 'Next intervals…' : 'Play intervals'}
                onPress={() => { setRunning(true); playPair(); }}
                disabled={phase === 'playing' || (running && phase === 'ready')}
                primary
              />
              {running && <Action label="Pause" onPress={pause} />}
              <Action label="First marker" onPress={() => answer(true)} disabled={phase !== 'answering'} />
              <Action label="Second marker" onPress={() => answer(false)} disabled={phase !== 'answering'} />
              <Action
                label="Heard both markers, couldn’t tell"
                onPress={() => answer(null)}
                disabled={phase !== 'answering'}
                secondary
              />
              <Action
                label="Skip this ear"
                onPress={() => { stop(); finishEar({ type: 'skipped' }); }}
                secondary
              />
            </>
          )}
        </View>
      )}

      <Action label="Back to calibration" onPress={() => { stop(); onBack(); }} secondary />
    </ScrollView>
  );
}

function EarResults({ results }) {
  const [left, right] = results;
  return (
    <View accessibilityLiveRegion="polite">
      <Text style={styles.message}>Left ear · {formatResult(left)}</Text>
      <Text style={styles.message}>Right ear · {formatResult(right)}</Text>
      {left.type === 'estimate' && right.type === 'estimate' && (
        <Text style={styles.difference}>Left/right difference · {Math.abs(left.levelDbfs - right.levelDbfs)} dB</Text>
      )}
    </View>
  );
}

function formatResult(result) {
  switch (result.type) {
    case 'estimate': return `${result.levelDbfs} dBFS estimated`;
    case 'at-floor': return `Detected at ${QUIETEST_LEVEL} dBFS, the lowest level tested`;
    case 'at-ceiling': return `No consistent detection up to ${LOUDEST_LEVEL} dBFS`;
    case 'skipped': return 'Skipped';
    default: return 'No stable estimate';
  }
}

import { useEffect, useRef, useState } from 'react';
import { BackHandler, PermissionsAndroid, Platform, ScrollView, Share, Text, View } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { describeSummary, METHODS, methodSeparation, RECORD_SECONDS, signalReport, WAIT_SECONDS, SPOTS, summarize } from './signalTest';
import { Action, styles } from './ui';

const native = requireOptionalNativeModule('HeadAudio');
const POLL_MS = 400;
const IDLE = { state: 'idle', name: null, scanning: false, sonySenders: 0, pairSenders: 0 };
const NOTHING = Object.fromEntries(METHODS.map(({ key }) => [key, 0]));

const STATES = {
  idle: 'Starting…',
  searching: 'Looking for your earbuds…',
  none: 'No connected earbuds found. Connect them and open this test again.',
  connecting: 'Asking the earbuds for a link…',
  connected: 'Link open.',
  failed: 'The earbuds refused the link. The scan may still give readings.',
  denied: 'Allow “Nearby devices” for this app, then open this test again.',
  unsupported: 'This needs Android 12 or later.',
};

const VERDICTS = {
  incomplete: 'record all three places',
  clear: 'the three places are clearly apart',
  overlap: 'the places overlap: too noisy to tell them apart',
};

async function allowed() {
  if (Platform.OS !== 'android' || Platform.Version < 31) return true;
  const wanted = ['android.permission.BLUETOOTH_CONNECT', 'android.permission.BLUETOOTH_SCAN'];
  const answers = await PermissionsAndroid.requestMultiple(wanted);
  return wanted.every((permission) => answers[permission] === PermissionsAndroid.RESULTS.GRANTED);
}

// Shows how strongly the phone receives the earbuds, and records it at three distances, to
// find out whether signal strength could tell the app how far away the phone is.
export function SignalTest({ onBack }) {
  const [signal, setSignal] = useState(IDLE);
  const [refused, setRefused] = useState(false);
  const [recorded, setRecorded] = useState({});
  const [recording, setRecording] = useState(null);
  const [waiting, setWaiting] = useState(false);
  // The recording in progress: its place, when it ends and the readings so far.
  const run = useRef(null);
  const seen = useRef(NOTHING);

  useEffect(() => {
    let timer;
    let left = false;
    allowed().then((granted) => {
      if (left) return;
      if (!granted) {
        setRefused(true);
        return;
      }
      native.startSignal();
      timer = setInterval(() => {
        const next = native.signal();
        setSignal(next);
        const current = run.current;
        if (current && Date.now() < current.from) {
          // Still getting into place: these readings are not kept.
        } else if (current) {
          setWaiting(false);
          for (const { key } of METHODS) {
            if (next[`${key}Count`] !== seen.current[key]) current.readings[key].push(next[`${key}Dbm`]);
          }
          if (Date.now() >= current.until) {
            run.current = null;
            setRecording(null);
            setRecorded((last) => ({ ...last, [current.key]: current.readings }));
          }
        }
        seen.current = Object.fromEntries(METHODS.map(({ key }) => [key, next[`${key}Count`]]));
      }, POLL_MS);
    }).catch(() => setRefused(true));
    return () => {
      left = true;
      clearInterval(timer);
      native.stopSignal();
    };
  }, []);

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => listener.remove();
  });

  function record(key) {
    const from = Date.now() + WAIT_SECONDS * 1000;
    run.current = { key, from, until: from + RECORD_SECONDS * 1000, readings: Object.fromEntries(METHODS.map((method) => [method.key, []])) };
    setRecording(key);
    setWaiting(true);
  }

  const state = refused ? 'denied' : signal.state;

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>Signal test</Text>
      <Text style={styles.instructions}>
        Shows how strongly your phone receives the earbuds, in dBm: closer to zero is stronger. Keep
        the earbuds in your ears and record at each place below. Recording starts {WAIT_SECONDS} seconds
        after you tap, to give you time to get into place. If the three places come out clearly
        apart, the app could use this to set how far away the phone sounds.
      </Text>
      <View style={styles.panel}>
        <Text accessibilityRole="header" style={styles.progress}>{signal.name ?? 'Earbuds'}</Text>
        <Text accessibilityLiveRegion="polite" style={styles.message}>{STATES[state] ?? state}</Text>
        {METHODS.map(({ key, label }) => (
          <Text key={key} style={styles.estimate}>
            {label} · {signal[`${key}Count`] > 0 ? `${signal[`${key}Dbm`]} dBm` : 'no reading'}
          </Text>
        ))}
        <Text style={styles.detail}>
          Four ways of reading are tried. The link asks the earbuds directly. The others listen for
          announcements: under the earbuds’ name, with Sony’s mark, or with the mark of Google’s
          pairing service. The last two can also come from other devices nearby: {signal.sonySenders} with
          Sony’s mark and {signal.pairSenders} with the pairing mark have been heard. Readings are
          taken from the one heard most often.
        </Text>
      </View>
      {SPOTS.map(({ key, label, hint }) => (
        <View key={key} style={styles.panel}>
          <Text accessibilityRole="header" style={styles.progress}>{label}</Text>
          <Text style={styles.detail}>{hint}</Text>
          {recorded[key] && (
            <>
              {METHODS.map((method) => (
                <Text key={method.key} style={styles.message}>
                  {method.label} · {describeSummary(summarize(recorded[key][method.key]))}
                </Text>
              ))}
            </>
          )}
          <Action
            label={recording === key ? (waiting ? `Starting in ${WAIT_SECONDS} seconds…` : `Recording for ${RECORD_SECONDS} seconds…`) : recorded[key] ? 'Record again' : 'Record here'}
            onPress={() => record(key)}
            disabled={recording !== null || refused}
            primary={!recorded[key]}
          />
        </View>
      ))}
      <View style={styles.panel}>
        <Text accessibilityRole="header" style={styles.progress}>Result</Text>
        {METHODS.map(({ key, label }) => (
          <Text key={key} accessibilityLiveRegion="polite" style={styles.message}>
            {label}: {VERDICTS[methodSeparation(recorded, key)]}.
          </Text>
        ))}
        <Action
          label="Share the readings"
          onPress={() => { void Share.share({ message: signalReport(signal.name, state, recorded, { sony: signal.sonySenders, pair: signal.pairSenders }) }).catch(() => {}); }}
          disabled={Object.keys(recorded).length === 0}
        />
      </View>
      <Action label="Back" onPress={onBack} secondary />
    </ScrollView>
  );
}

import { useEffect, useRef, useState } from 'react';
import { BackHandler, PermissionsAndroid, Platform, ScrollView, Share, Text, View } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { describeSummary, RECORD_SECONDS, separation, signalReport, SPOTS, summarize } from './signalTest';
import { Action, styles } from './ui';

const native = requireOptionalNativeModule('HeadAudio');
const POLL_MS = 400;
const IDLE = { state: 'idle', name: null, scanning: false, linkDbm: 0, linkCount: 0, scanDbm: 0, scanCount: 0 };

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
  // The recording in progress: its place, when it ends and the readings so far.
  const run = useRef(null);
  const seen = useRef({ link: 0, scan: 0 });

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
        if (current) {
          if (next.linkCount !== seen.current.link) current.link.push(next.linkDbm);
          if (next.scanCount !== seen.current.scan) current.scan.push(next.scanDbm);
          if (Date.now() >= current.until) {
            run.current = null;
            setRecording(null);
            setRecorded((last) => ({ ...last, [current.key]: { link: current.link, scan: current.scan } }));
          }
        }
        seen.current = { link: next.linkCount, scan: next.scanCount };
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
    run.current = { key, until: Date.now() + RECORD_SECONDS * 1000, link: [], scan: [] };
    setRecording(key);
  }

  const verdict = (method) => VERDICTS[separation(SPOTS.map(({ key }) => (recorded[key] ? summarize(recorded[key][method]) : null)))];
  const state = refused ? 'denied' : signal.state;

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>Signal test</Text>
      <Text style={styles.instructions}>
        Shows how strongly your phone receives the earbuds, in dBm: closer to zero is stronger. Keep
        the earbuds in your ears and record at each place below. If the three places come out clearly
        apart, the app could use this to set how far away the phone sounds.
      </Text>
      <View style={styles.panel}>
        <Text accessibilityRole="header" style={styles.progress}>{signal.name ?? 'Earbuds'}</Text>
        <Text accessibilityLiveRegion="polite" style={styles.message}>{STATES[state] ?? state}</Text>
        <Text style={styles.estimate}>Link · {signal.linkCount > 0 ? `${signal.linkDbm} dBm` : 'no reading'}</Text>
        <Text style={styles.estimate}>Scan · {signal.scanCount > 0 ? `${signal.scanDbm} dBm` : 'no reading'}</Text>
        <Text style={styles.detail}>
          Two ways of reading are tried. The link asks the earbuds directly. The scan listens for
          their announcements, which some earbuds stop sending while connected.
        </Text>
      </View>
      {SPOTS.map(({ key, label, hint }) => (
        <View key={key} style={styles.panel}>
          <Text accessibilityRole="header" style={styles.progress}>{label}</Text>
          <Text style={styles.detail}>{hint}</Text>
          {recorded[key] && (
            <>
              <Text style={styles.message}>Link · {describeSummary(summarize(recorded[key].link))}</Text>
              <Text style={styles.message}>Scan · {describeSummary(summarize(recorded[key].scan))}</Text>
            </>
          )}
          <Action
            label={recording === key ? `Recording for ${RECORD_SECONDS} seconds…` : recorded[key] ? 'Record again' : 'Record here'}
            onPress={() => record(key)}
            disabled={recording !== null || refused}
            primary={!recorded[key]}
          />
        </View>
      ))}
      <View style={styles.panel}>
        <Text accessibilityRole="header" style={styles.progress}>Result</Text>
        <Text accessibilityLiveRegion="polite" style={styles.message}>Link: {verdict('link')}.</Text>
        <Text accessibilityLiveRegion="polite" style={styles.message}>Scan: {verdict('scan')}.</Text>
        <Action
          label="Share the readings"
          onPress={() => { void Share.share({ message: signalReport(signal.name, state, recorded) }).catch(() => {}); }}
          disabled={Object.keys(recorded).length === 0}
        />
      </View>
      <Action label="Back" onPress={onBack} secondary />
    </ScrollView>
  );
}

import { useEffect, useState } from 'react';
import { Alert, BackHandler, ScrollView, Share, StatusBar, Text, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { additionalBands, comparisons, getCalibrationSteps, summarizePasses } from './src/calibration';
import { EarCheck } from './src/EarCheckScreen';
import { Listen } from './src/ListenScreen';
import { formatCurve } from './src/exportCurve';
import { SpatialCheck } from './src/SpatialCheckScreen';
import { answerPair, beginPass } from './src/loudnessMatch';
import { DEFAULT_LISTENING_SETTINGS, TONE_LIMIT_DB, TONE_PRESETS } from './src/listeningSettings';
import { makePreviewProfile, makeSystemCurve } from './src/musicEq';
import { emptyProfile, loadProfile, saveProfile } from './src/profileStorage';
import { PROFILES } from './src/spatialCheck';
import { TrackComparison } from './src/TrackComparison';
import { accent, Action, styles } from './src/ui';
import { PREVIEW_SECONDS, useMusicPreview } from './src/useMusicPreview';
import { useAutoAdvance } from './src/useAutoAdvance';
import { systemEqAvailable, useSystemEq } from './src/useSystemEq';
import { useTonePlayback } from './src/useTonePlayback';

const START_MESSAGE = 'Play the pair, then choose which tone sounded louder.';

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <SafeAreaView style={styles.screen}>
        <Calibration />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function Calibration() {
  const [stored, setStored] = useState(loadProfile);

  function save(profile) {
    try {
      const revision = saveProfile(profile, stored.revision);
      setStored({ profile, revision, warning: null });
    } catch {
      setStored({
        profile,
        revision: stored.revision,
        warning: 'Recent changes could not be saved on this device.',
        canRetry: true,
      });
    }
  }

  return (
    <>
      {stored.warning && (
        <View style={styles.notice}>
          <Text accessibilityLiveRegion="polite" style={styles.message}>{stored.warning}</Text>
          {stored.canRetry && <Action label="Retry save" onPress={() => save(stored.profile)} />}
        </View>
      )}
      <CalibrationFlow profile={stored.profile} onSave={save} />
    </>
  );
}

function CalibrationFlow({ profile, onSave }) {
  const { selectedFrequencies, results, retestIndex, draft } = profile;
  const [tool, setTool] = useState(null);
  const steps = getCalibrationSteps(selectedFrequencies);
  const activeIndex = retestIndex ?? results.length;
  const comparison = steps[activeIndex];
  const retesting = retestIndex !== null;
  const correction = comparison ? null : makePreviewProfile(steps, results);
  const listening = { ...DEFAULT_LISTENING_SETTINGS, ...profile.listening };
  // Only on the results and listening screens. Test sounds and the track comparison must play uncorrected.
  const systemEqError = useSystemEq(
    listening.systemEq && correction && (tool === null || tool === 'listen') ? makeSystemCurve(correction, listening) : null,
  );

  function restart() {
    Alert.alert(
      'Start a new calibration?',
      'This will replace the calibration saved on this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Start new', style: 'destructive', onPress: () => onSave({ ...profile, ...emptyProfile() }) },
      ],
    );
  }

  function finish(estimates) {
    const nextResults = retesting
      ? results.map((saved, index) => index === retestIndex ? estimates : saved)
      : [...results, estimates];
    onSave({ ...profile, results: nextResults, retestIndex: null, draft: null });
  }

  if (tool === 'ear check') {
    return (
      <EarCheck
        saved={profile.earChecksWithUnsure ?? {}}
        earlier={profile.earChecks ?? {}}
        onSave={(frequency, pair) => onSave({
          ...profile, earChecksWithUnsure: { ...profile.earChecksWithUnsure, [frequency]: pair },
        })}
        onBack={() => setTool(null)}
      />
    );
  }

  if (tool === 'spatial check') {
    return (
      <SpatialCheck
        saved={profile.spatialScores}
        onSave={(spatialScores) => onSave({ ...profile, spatialScores })}
        fit={profile.spatialFit}
        onSaveFit={(spatialFit) => onSave({ ...profile, spatialFit })}
        onBack={() => setTool(null)}
      />
    );
  }

  if (tool === 'listen') {
    return (
      <Listen
        fit={profile.spatialFit}
        speakers={profile.speakers}
        onSaveSpeakers={(speakers) => onSave({ ...profile, speakers })}
        correcting={Boolean(listening.systemEq && correction && systemEqAvailable && !systemEqError)}
        onBack={() => setTool(null)}
      />
    );
  }

  if (!comparison) {
    if (tool === 'music preview' && correction) {
      return (
        <MusicPreview
          profile={correction}
          settings={listening}
          spatialScores={profile.spatialScores}
          onSettingsChange={(listening) => onSave({ ...profile, listening })}
          onBack={() => setTool(null)}
        />
      );
    }
    return (
      <Summary
        steps={steps}
        results={results}
        availableBands={additionalBands.filter((band) => !selectedFrequencies.includes(band.frequencyHz))}
        onAddBand={(band) => onSave({ ...profile, selectedFrequencies: [...selectedFrequencies, band.frequencyHz] })}
        onRetest={(index) => onSave({ ...profile, retestIndex: index })}
        onOpenPreview={correction ? () => setTool('music preview') : null}
        onOpenListen={() => setTool('listen')}
        onShare={correction ? () => { void Share.share({ message: formatCurve(correction) }).catch(() => {}); } : null}
        systemEq={correction ? {
          on: Boolean(listening.systemEq),
          error: systemEqError,
          onToggle: () => onSave({ ...profile, listening: { ...listening, systemEq: !listening.systemEq } }),
        } : null}
        onOpenEarCheck={() => setTool('ear check')}
        onOpenSpatialCheck={() => setTool('spatial check')}
        onRestart={restart}
      />
    );
  }

  return (
    <LoudnessTest
      key={activeIndex}
      comparison={comparison}
      step={activeIndex + 1}
      totalSteps={steps.length}
      nextComparison={retesting ? null : steps[activeIndex + 1]}
      draft={draft}
      onDraftChange={(nextDraft) => onSave({ ...profile, draft: nextDraft })}
      onContinue={finish}
      onCancelRetest={retesting ? () => onSave({ ...profile, retestIndex: null, draft: null }) : null}
      onOpenEarCheck={retesting ? null : () => setTool('ear check')}
      onOpenSpatialCheck={retesting ? null : () => setTool('spatial check')}
      onOpenListen={retesting ? null : () => setTool('listen')}
      onRestart={restart}
    />
  );
}

function createDraft() {
  return { pass: beginPass(-6), estimates: [], lastAnswer: null };
}

function LoudnessTest({
  comparison, step, totalSteps, nextComparison, draft, onDraftChange, onContinue, onCancelRetest, onOpenEarCheck, onOpenSpatialCheck, onOpenListen, onRestart,
}) {
  const { play, stop } = useTonePlayback();
  const [initialDraft] = useState(createDraft);
  const { pass, estimates, lastAnswer } = draft ?? initialDraft;
  const [phase, setPhase] = useState('waiting');
  const [message, setMessage] = useState(START_MESSAGE);
  const finished = estimates.length === 2;
  const canAnswer = phase === 'answering';
  const [running, setRunning] = useAutoAdvance(phase === 'waiting' && !finished, playPair);
  const retestHasMatch = finished && onCancelRetest && summarizePasses(estimates) !== null;

  useEffect(() => {
    if (!onCancelRetest) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      stop();
      onCancelRetest();
      return true;
    });
    return () => listener.remove();
  }, [onCancelRetest, stop]);

  function reset() {
    stop();
    onDraftChange(createDraft());
    setPhase('waiting');
    setMessage(START_MESSAGE);
    setRunning(false);
  }

  function pause() {
    stop();
    setPhase('waiting');
    setMessage('Paused. This pair plays again when you resume.');
    setRunning(false);
  }

  function playPair() {
    setPhase('playing');
    setMessage('Listen to both tones.');
    void play(comparison, pass.gainDb, pass.testFirst, () => {
      setPhase('answering');
      setMessage('How did the two tones compare?');
    }, (error) => {
      setPhase('waiting');
      setMessage(error);
      setRunning(false);
    });
  }

  function answer(testWasLouder) {
    const nextPass = answerPair(pass, testWasLouder);
    const startsSecondPass = nextPass.finished && estimates.length === 0;
    onDraftChange({
      pass: startsSecondPass ? beginPass(6) : nextPass,
      estimates: nextPass.finished ? [...estimates, nextPass.estimateDb] : estimates,
      lastAnswer: { pass, estimates },
    });
    setPhase('waiting');
    if (startsSecondPass) {
      setMessage('Second pass. Compare each pair the same way.');
    } else {
      setMessage(nextPass.equalCandidate ? 'The next pair checks the match.' : 'Next pair.');
    }
  }

  function undoAnswer() {
    stop();
    onDraftChange({ ...lastAnswer, lastAnswer: null });
    setPhase('waiting');
    setMessage('Last answer undone. The same pair plays again.');
  }

  function skipComparison() {
    stop();
    onDraftChange({ pass, estimates: [estimates[0] ?? null, null], lastAnswer: null });
    setPhase('waiting');
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>{comparison.title}</Text>
      <Text style={styles.subtitle}>
        {onCancelRetest ? 'Retest' : `Step ${step} of ${totalSteps}`}  ·  {comparison.detail}
      </Text>
      <Text style={styles.instructions}>
        {comparison.instruction} Wear both earbuds and turn off mono audio.
        Set a comfortable listening volume and keep it fixed for the whole calibration.
      </Text>

      <View style={styles.panel}>
        <Text style={styles.progress}>
          {finished ? 'Result' : `Pass ${estimates.length + 1} of 2  ·  Pair ${pass.trials + 1}`}
        </Text>
        {finished ? (
          <>
            <Result estimates={estimates} expectedDb={comparison.expectedDb} />
            {onCancelRetest ? (
              <Action
                label={retestHasMatch ? 'Save retest' : 'Keep saved result'}
                onPress={retestHasMatch ? () => onContinue(estimates) : onCancelRetest}
                primary
              />
            ) : (
              <Action
                label={nextComparison ? `Continue to ${nextComparison.title.toLowerCase()}` : 'See all results'}
                onPress={() => onContinue(estimates)}
                primary
              />
            )}
          </>
        ) : (
          <>
            <Text accessibilityLiveRegion="polite" style={[styles.message, styles.prompt]}>
              {message}
            </Text>
            <Action
              label={phase === 'playing' ? 'Playing…' : phase === 'answering' ? 'Replay pair' : running ? 'Next pair…' : 'Play pair'}
              onPress={() => { setRunning(true); playPair(); }}
              disabled={phase === 'playing' || (running && phase === 'waiting')}
              primary
            />
            {running && <Action label="Pause" onPress={pause} />}
            {comparison.answers.map(({ label, isTest }) => (
              <Action
                key={label}
                label={louderLabel(label, canAnswer, isTest === pass.testFirst)}
                onPress={() => answer(isTest)}
                disabled={!canAnswer}
              />
            ))}
            <Action
              label="About the same loudness"
              onPress={() => answer(null)}
              disabled={!canAnswer}
              secondary
            />
          </>
        )}
      </View>

      <Action label="Undo last answer" onPress={undoAnswer} disabled={!lastAnswer} secondary />
      {!onCancelRetest && !finished && step > comparisons.length && (
        <Action label="Skip this ear" onPress={skipComparison} secondary />
      )}
      <Action label={finished ? 'Retest this step' : 'Restart this step'} onPress={reset} secondary />
      {onCancelRetest ? (
        <Action label="Cancel retest" onPress={() => { stop(); onCancelRetest(); }} secondary />
      ) : step > 1 && <Action label="Start over" onPress={onRestart} secondary />}
      {onOpenEarCheck && <Action label="Ear check" onPress={() => { stop(); onOpenEarCheck(); }} secondary />}
      {onOpenSpatialCheck && <Action label="Spatial check" onPress={() => { stop(); onOpenSpatialCheck(); }} secondary />}
      {onOpenListen && <Action label="Listen with virtual speakers" onPress={() => { stop(); onOpenListen(); }} secondary />}
    </ScrollView>
  );
}

function louderLabel(label, revealOrder, playsFirst) {
  if (!revealOrder) return `${label} louder`;
  return `${label} (${playsFirst ? 'first' : 'second'}) louder`;
}

function Summary({
  steps, results, availableBands, onAddBand, onRetest, onOpenPreview, onOpenListen, onShare, systemEq, onOpenEarCheck, onOpenSpatialCheck, onRestart,
}) {
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>Calibration results</Text>
      <Text style={styles.detail}>
        Pitch results show how far each ear is from typical hearing. 0 dB means typical.
      </Text>
      <Action label="Compare on a track" onPress={onOpenPreview} disabled={!onOpenPreview} primary />
      {!onOpenPreview && <Text style={styles.detail}>A comparison with two stable passes is needed for the preview.</Text>}
      <Action label="Listen with virtual speakers" onPress={onOpenListen} />
      <Action label="Share correction curve" onPress={onShare} disabled={!onShare} />
      {systemEq && (
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={styles.progress}>All audio on this phone</Text>
          {systemEqAvailable ? (
            <>
              <Text style={styles.detail}>
                Applies your correction, strength and tone settings to every app. Volume drops by the
                largest boost so nothing clips. It pauses during tests and the track comparison.
                Virtual speakers are only in “Listen with virtual speakers”.
              </Text>
              {systemEq.error && <Text accessibilityLiveRegion="polite" style={styles.message}>{systemEq.error}</Text>}
              <Action
                label={systemEq.on ? 'Turn off correction for all audio' : 'Correct all audio'}
                onPress={systemEq.onToggle}
                primary={systemEq.on && !systemEq.error}
              />
            </>
          ) : (
            <Text style={styles.detail}>Not available in Expo Go. Install the app with “npm run android:build”.</Text>
          )}
        </View>
      )}
      <Action label="Ear check" onPress={onOpenEarCheck} secondary />
      <Action label="Spatial check" onPress={onOpenSpatialCheck} secondary />
      {availableBands.length > 0 && (
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={styles.progress}>Add a frequency</Text>
          <Text style={styles.detail}>Each frequency is tested in both ears. Keep the same media volume.</Text>
          {availableBands.map((band) => (
            <Action key={band.frequencyHz} label={`Add ${band.label}`} onPress={() => onAddBand(band)} />
          ))}
        </View>
      )}
      {steps.map((comparison, index) => (
        <View key={`${comparison.title} · ${comparison.detail}`} style={styles.panel}>
          <Text accessibilityRole="header" style={styles.progress}>{comparison.title}</Text>
          <Text style={styles.detail}>{comparison.detail}</Text>
          <Result estimates={results[index]} expectedDb={comparison.expectedDb} />
          <Action
            label="Retest this comparison"
            accessibilityLabel={`Retest ${comparison.title}, ${comparison.detail}`}
            onPress={() => onRetest(index)}
            secondary
          />
        </View>
      ))}
      <Action label="Run calibration again" onPress={onRestart} secondary />
    </ScrollView>
  );
}

function MusicPreview({ profile, settings, spatialScores, onSettingsChange, onBack }) {
  const { track, busy, playing, audibleVariant, error, chooseTrack, play, stop } = useMusicPreview(profile, settings);

  function changeSettings(changes) {
    stop();
    onSettingsChange({ ...settings, ...changes });
  }

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => listener.remove();
  }, [onBack]);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>Compare on a track</Text>
      <Text style={styles.instructions}>
        Choose a mono or stereo PCM WAV (16-bit or 24-bit, 16–96 kHz).
        Both versions start from the same point and use up to the first {PREVIEW_SECONDS} seconds.
      </Text>
      <Action
        label={busy ? 'Preparing preview…' : track ? 'Choose another WAV' : 'Choose WAV'}
        onPress={chooseTrack}
        disabled={busy}
        primary={!track}
      />
      {error && <Text accessibilityLiveRegion="polite" style={styles.message}>{error}</Text>}
      {track && (
        <TrackComparison
          key={`${track.id}:${settings.strength}:${settings.bassDb}:${settings.trebleDb}:${settings.spatial}`}
          track={track}
          busy={busy}
          playing={playing}
          audibleVariant={audibleVariant}
          play={play}
          stop={stop}
        />
      )}
      <View style={styles.panel}>
        <SettingSlider
          label="Correction strength"
          value={settings.strength}
          min={0}
          max={100}
          format={(value) => `${value}%`}
          onChange={(strength) => changeSettings({ strength })}
          disabled={busy}
        />
        <View style={styles.actionRow}>
          {[0, 50, 100].map((strength) => (
            <Action
              key={strength}
              label={`${strength}%`}
              onPress={() => changeSettings({ strength })}
              primary={strength === settings.strength}
              disabled={busy}
              compact
            />
          ))}
        </View>
        <Text accessibilityRole="header" style={[styles.progress, styles.settingsHeading]}>Tone preset</Text>
        <View style={styles.actionRow}>
          {TONE_PRESETS.map(({ label, bassDb, trebleDb }) => (
            <Action
              key={label}
              label={label}
              onPress={() => changeSettings({ bassDb, trebleDb })}
              primary={bassDb === settings.bassDb && trebleDb === settings.trebleDb}
              disabled={busy}
              compact
            />
          ))}
        </View>
        <SettingSlider
          label="Bass"
          value={settings.bassDb}
          min={-TONE_LIMIT_DB}
          max={TONE_LIMIT_DB}
          format={formatGain}
          onChange={(bassDb) => changeSettings({ bassDb })}
          disabled={busy}
        />
        <SettingSlider
          label="Treble"
          value={settings.trebleDb}
          min={-TONE_LIMIT_DB}
          max={TONE_LIMIT_DB}
          format={formatGain}
          onChange={(trebleDb) => changeSettings({ trebleDb })}
          disabled={busy}
        />
        <Text accessibilityRole="header" style={[styles.progress, styles.settingsHeading]}>Virtual speakers</Text>
        {spatialScores && spatialScores.A !== spatialScores.B && (
          <Text style={styles.detail}>
            Your spatial check favored Profile {spatialScores.A > spatialScores.B ? 'A' : 'B'}.
          </Text>
        )}
        <View style={styles.actionRow}>
          {[{ id: 'off', label: 'Off' }, ...PROFILES].map(({ id, label }) => (
            <Action
              key={id}
              label={label}
              onPress={() => changeSettings({ spatial: id })}
              primary={settings.spatial === id}
              disabled={busy}
              compact
            />
          ))}
        </View>
      </View>
      <Action label="Back to results" onPress={onBack} secondary />
    </ScrollView>
  );
}

function SettingSlider({ label, value, min, max, format, onChange, disabled }) {
  const [displayed, setDisplayed] = useState(value);
  useEffect(() => setDisplayed(value), [value]);

  return (
    <View style={styles.sliderGroup}>
      <Text style={styles.sliderLabel}>{label} · {format(displayed)}</Text>
      <Slider
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: displayed, text: format(displayed) }}
        minimumValue={min}
        maximumValue={max}
        step={1}
        value={value}
        minimumTrackTintColor={accent}
        maximumTrackTintColor="#617369"
        thumbTintColor={accent}
        disabled={disabled}
        onValueChange={setDisplayed}
        onSlidingComplete={(next) => onChange(Math.round(next))}
        style={styles.slider}
      />
    </View>
  );
}

function Result({ estimates, expectedDb }) {
  const summary = summarizePasses(estimates);
  return (
    <View accessibilityLiveRegion="polite">
      {summary && <Text style={styles.estimate}>Midpoint   {formatGain(summary.midpointDb)}</Text>}
      {estimates.map((estimate, index) => (
        <Text key={index} style={styles.message}>
          Pass {index + 1}   {estimate === null ? 'No stable match in range' : formatGain(estimate)}
        </Text>
      ))}
      {summary && <Text style={styles.difference}>Difference   {summary.differenceDb.toFixed(1)} dB</Text>}
      {summary && expectedDb !== undefined && (
        <Text style={styles.detail}>
          Raw match {formatGain(summary.midpointDb + expectedDb)} against 1 kHz. Typical hearing is {formatGain(expectedDb)}.
        </Text>
      )}
    </View>
  );
}

function formatGain(gainDb) {
  return `${gainDb > 0 ? '+' : ''}${gainDb.toFixed(1)} dB`;
}

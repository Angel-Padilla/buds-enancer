import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Action, styles } from './ui';

const ORIGINAL = { label: 'original', version: 'original' };
const CORRECTED = { label: 'corrected', version: 'corrected' };

export function TrackComparison({ track, busy, playing, audibleVariant, play, stop }) {
  const [round, setRound] = useState(null);

  useEffect(() => {
    if (!audibleVariant) return;
    setRound((current) => {
      if (!current || current.preference || current.heard.includes(audibleVariant)) return current;
      return { ...current, heard: [...current.heard, audibleVariant] };
    });
  }, [audibleVariant]);

  function begin() {
    stop();
    const aVersion = Math.random() < 0.5 ? 'original' : 'corrected';
    const bVersion = aVersion === 'original' ? 'corrected' : 'original';
    setRound({
      options: [{ label: 'A', version: aVersion }, { label: 'B', version: bVersion }],
      heard: [],
      preference: null,
    });
  }

  function vote(preference) {
    stop();
    setRound({ ...round, preference });
  }

  const options = round?.options ?? [ORIGINAL, CORRECTED];

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.progress}>{track.name}</Text>
      <Text style={styles.detail}>{track.seconds.toFixed(1)} s · matched average signal level</Text>
      {options.map(({ label, version }) => (
        <Action
          key={label}
          label={playing === version ? `Playing ${label}` : `Play ${label}`}
          onPress={() => play(version)}
          disabled={busy}
          primary={playing === version}
        />
      ))}
      <Action label="Stop" onPress={stop} disabled={!playing} secondary />
      {round ? (
        <>
          {round.preference ? (
            <View accessibilityLiveRegion="polite">
              <Text style={styles.estimate}>
                {round.preference === 'none' ? 'No preference recorded' : `You preferred ${round.preference}`}
              </Text>
              <Text style={styles.detail}>
                {options.map(({ label, version }) => `${label} was ${version}`).join(' · ')}
              </Text>
              <Action label="New blind round" onPress={begin} disabled={busy} />
            </View>
          ) : (
            <>
              {round.heard.length < 2 && <Text style={styles.detail}>Play A and B to record a preference.</Text>}
              <View style={styles.actionRow}>
                {[
                  { id: 'A', label: 'Prefer A' },
                  { id: 'B', label: 'Prefer B' },
                  { id: 'none', label: 'No preference' },
                ].map(({ id, label }) => (
                  <Action
                    key={id}
                    label={label}
                    onPress={() => vote(id)}
                    disabled={busy || round.heard.length < 2}
                    compact
                  />
                ))}
              </View>
            </>
          )}
          <Action label="Exit blind comparison" onPress={() => { stop(); setRound(null); }} disabled={busy} secondary />
        </>
      ) : (
        <Action label="Blind A/B" onPress={begin} disabled={busy} secondary />
      )}
    </View>
  );
}

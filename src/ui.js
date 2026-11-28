import { Pressable, StyleSheet, Text } from 'react-native';

export function Action({
  label, accessibilityLabel, onPress, disabled = false, primary = false, secondary = false, compact = false,
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      android_ripple={{ color: '#55778f81' }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, compact && styles.compactButton, primary && styles.primaryButton, disabled && styles.disabled]}
    >
      <Text style={[styles.buttonText, primary && styles.primaryText, secondary && styles.secondaryText]}>
        {label}
      </Text>
    </Pressable>
  );
}

const background = '#101916';
const ink = '#f1f7f2';
const muted = '#b1c6bc';
export const accent = '#bcf2b4';

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: background },
  content: { paddingHorizontal: 24, paddingTop: 34, paddingBottom: 20 },
  title: { color: ink, fontSize: 36, fontWeight: '700' },
  subtitle: { color: accent, fontSize: 16, fontWeight: '700', marginTop: 6 },
  instructions: { color: muted, fontSize: 15, marginTop: 18, lineHeight: 23 },
  panel: { backgroundColor: '#1b2a24', borderRadius: 22, marginTop: 24, padding: 18 },
  notice: { backgroundColor: '#1b2a24', paddingHorizontal: 24, paddingBottom: 10 },
  progress: { color: accent, fontSize: 14, fontWeight: '700' },
  detail: { color: muted, fontSize: 15, marginTop: 4 },
  estimate: { color: ink, fontSize: 20, fontWeight: '700', marginTop: 12 },
  message: { color: ink, fontSize: 17, lineHeight: 24, marginTop: 8 },
  prompt: { minHeight: 48 },
  difference: { color: muted, fontSize: 16, marginTop: 14 },
  button: {
    backgroundColor: background, borderRadius: 12, overflow: 'hidden',
    minHeight: 48, marginTop: 10, padding: 10, justifyContent: 'center', alignItems: 'center',
  },
  buttonText: { color: ink, fontSize: 16, fontWeight: '600', textAlign: 'center' },
  primaryButton: { backgroundColor: accent },
  primaryText: { color: background },
  secondaryText: { color: muted },
  disabled: { opacity: 0.5 },
  actionRow: { flexDirection: 'row', gap: 8 },
  compactButton: { flex: 1, paddingHorizontal: 4 },
  settingsHeading: { marginTop: 20 },
  sliderGroup: { marginTop: 10 },
  sliderLabel: { color: ink, fontSize: 16 },
  slider: { height: 44 },
});

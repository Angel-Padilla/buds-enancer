// The places the phone is held at during the signal test, nearest first.
export const SPOTS = [
  { key: 'hand', label: 'In my hand', hint: 'Hold the phone as you would to look at it.' },
  { key: 'desk', label: 'On the desk', hint: 'Put it down about an arm’s length away.' },
  { key: 'room', label: 'Across the room', hint: 'Leave it and walk a few steps away.' },
];

export const RECORD_SECONDS = 8;
// Fewer readings than this in one recording say too little about how much they vary.
const ENOUGH = 5;

// Signal strength readings in dBm summed up: how many, their average and how much they vary.
export function summarize(readings) {
  if (readings.length === 0) return null;
  const mean = readings.reduce((sum, value) => sum + value, 0) / readings.length;
  const spread = Math.sqrt(readings.reduce((sum, value) => sum + (value - mean) ** 2, 0) / readings.length);
  return { count: readings.length, mean, spread };
}

// Whether the recorded places can be told apart by signal strength: "clear" when each farther
// place is weaker than the one before by more than the two vary together, "overlap" when not,
// and "incomplete" until every place has enough readings.
export function separation(summaries) {
  if (summaries.some((summary) => !summary || summary.count < ENOUGH)) return 'incomplete';
  for (let index = 1; index < summaries.length; index++) {
    const nearer = summaries[index - 1];
    const farther = summaries[index];
    if (nearer.mean - farther.mean <= nearer.spread + farther.spread) return 'overlap';
  }
  return 'clear';
}

const line = (summary) => (summary
  ? `${summary.mean.toFixed(1)} dBm, varies ±${summary.spread.toFixed(1)} (${summary.count} readings)`
  : 'no readings');

export function describeSummary(summary) {
  return line(summary);
}

// The whole test as text, for sharing. `recorded` maps a place to its readings per method.
export function signalReport(name, state, recorded) {
  const rows = SPOTS.flatMap(({ key, label }) => (recorded[key] ? [
    `${label}`,
    `  link: ${line(summarize(recorded[key].link))}`,
    `  scan: ${line(summarize(recorded[key].scan))}`,
  ] : [`${label}`, '  not recorded']));
  const verdict = (method) => separation(SPOTS.map(({ key }) => (recorded[key] ? summarize(recorded[key][method]) : null)));
  return [
    `Earbud signal test: ${name ?? 'no earbuds found'} (link ${state})`,
    ...rows,
    `Link: ${verdict('link')}. Scan: ${verdict('scan')}.`,
  ].join('\n');
}

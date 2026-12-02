// The places the phone is held at during the signal test, nearest first.
export const SPOTS = [
  { key: 'hand', label: 'In my hand', hint: 'Hold the phone as you would to look at it.' },
  { key: 'desk', label: 'On the desk', hint: 'Tap, then put it down about an arm’s length away and sit still.' },
  { key: 'room', label: 'Across the room', hint: 'Tap, then walk a few steps away and stand still.' },
];

// The ways of reading that are tried side by side. The link asks the earbuds directly. The
// others listen for announcements: under the earbuds' own name, carrying Sony's maker code, or
// carrying the mark of Google's pairing service.
export const METHODS = [
  { key: 'link', label: 'Link' },
  { key: 'scan', label: 'By name' },
  { key: 'sony', label: 'Sony' },
  { key: 'pair', label: 'Pairing' },
];

export const RECORD_SECONDS = 8;
// Time to put the phone down or walk away after tapping, so that getting there is not recorded.
export const WAIT_SECONDS = 5;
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

// Whether the recorded places come out apart for one way of reading.
export function methodSeparation(recorded, method) {
  return separation(SPOTS.map(({ key }) => (recorded[key] ? summarize(recorded[key][method]) : null)));
}

// The whole test as text, for sharing. `recorded` maps a place to its readings per method, and
// `senders` says how many devices the two kinds of marked announcements came from.
export function signalReport(name, state, recorded, senders) {
  const rows = SPOTS.flatMap(({ key, label }) => (recorded[key]
    ? [label, ...METHODS.map((method) => `  ${method.label}: ${line(summarize(recorded[key][method.key]))}`)]
    : [label, '  not recorded']));
  return [
    `Earbud signal test: ${name ?? 'no earbuds found'} (link ${state})`,
    `Devices heard: Sony ${senders.sony}, Pairing ${senders.pair}`,
    ...rows,
    METHODS.map((method) => `${method.label}: ${methodSeparation(recorded, method.key)}`).join('. ') + '.',
  ].join('\n');
}

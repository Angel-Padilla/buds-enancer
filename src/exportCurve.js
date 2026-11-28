const BAND_Q = 1.4;

// Plain-text summary of a correction profile for use outside the app: a table
// for single-curve equalizers and per-ear filters in Equalizer APO syntax.
export function formatCurve({ left, right, balanceDb }) {
  const frequencies = [...new Set([...left, ...right].map((point) => point.frequencyHz))].sort((a, b) => a - b);
  const gainAt = (points, frequencyHz) => points.find((point) => point.frequencyHz === frequencyHz)?.gainDb;
  const lines = [
    'Earbud correction curve',
    'Gains are relative to 1 kHz and to typical hearing (ISO 226, 60 phon).',
    '',
    `Balance: ${balanceDb === null ? 'not measured' : `right ear ${signed(balanceDb)} dB relative to left`}`,
    '',
    ['Hz', 'Left', 'Right', 'Both'].map(cell).join(''),
  ];
  for (const frequencyHz of frequencies) {
    const gains = [gainAt(left, frequencyHz), gainAt(right, frequencyHz)];
    const measured = gains.filter((gain) => gain !== undefined);
    const both = measured.reduce((sum, gain) => sum + gain, 0) / measured.length;
    lines.push([String(frequencyHz), ...gains.map((gain) => gain === undefined ? '-' : signed(gain)), signed(both)]
      .map(cell).join('').trimEnd());
  }
  lines.push('', 'Use the Both column in an equalizer with one curve for both ears.', '', 'Per-ear filters (Equalizer APO syntax):');
  for (const [channel, points, offsetDb] of [['L', left, 0], ['R', right, balanceDb ?? 0]]) {
    // Leave headroom for the largest boost so the filters cannot clip.
    const headroomDb = Math.max(0, ...points.map((point) => point.gainDb));
    lines.push(`Channel: ${channel}`, `Preamp: ${signed(offsetDb - headroomDb)} dB`);
    [...points].sort((a, b) => a.frequencyHz - b.frequencyHz).forEach((point, index) => {
      lines.push(`Filter ${index + 1}: ON PK Fc ${point.frequencyHz} Hz Gain ${signed(point.gainDb)} dB Q ${BAND_Q}`);
    });
  }
  return lines.join('\n');
}

function signed(gainDb) {
  return `${gainDb > 0 ? '+' : ''}${gainDb.toFixed(1)}`;
}

function cell(text) {
  return text.padEnd(8);
}

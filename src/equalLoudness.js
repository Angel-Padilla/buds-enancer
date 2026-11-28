// Level a pure tone needs, relative to 1 kHz, to sound equally loud to a
// listener with typical hearing: the ISO 226:2003 contour at 60 phon, rounded
// to whole decibels. Calibration measures the deviation from this contour, so
// a result of 0 dB means "typical", not "needs no bass boost to match 1 kHz".
// The standard ends at 12.5 kHz; 16 kHz reuses that value and is a rough guide.
const CONTOUR_DB = {
  63: 26, 125: 16, 250: 8, 500: 2, 1_000: 0, 2_000: 0, 4_000: -2, 8_000: 12, 16_000: 9,
};

export function expectedMatchDb(frequencyHz) {
  return CONTOUR_DB[frequencyHz] ?? 0;
}

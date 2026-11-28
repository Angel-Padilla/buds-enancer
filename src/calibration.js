import { expectedMatchDb } from './equalLoudness';

const leftReference = { frequencyHz: 1_000, channel: 'left' };
const rightReference = { frequencyHz: 1_000, channel: 'right' };

export const comparisons = [
  pitchComparison('left', 500),
  pitchComparison('right', 500),
  {
    title: 'Left/right balance',
    detail: 'Right ear relative to left at 1 kHz',
    instruction: 'You’ll hear the same pitch in one ear, then the other. Either ear can play first.',
    answers: [
      { label: 'Left', isTest: false },
      { label: 'Right', isTest: true },
    ],
    reference: leftReference,
    test: rightReference,
  },
];

export const additionalBands = [63, 125, 250, 2_000, 4_000, 8_000, 16_000].map((frequencyHz) => ({
  frequencyHz,
  label: formatFrequency(frequencyHz),
  comparisons: [pitchComparison('left', frequencyHz), pitchComparison('right', frequencyHz)],
}));

export function getCalibrationSteps(selectedFrequencies) {
  return [
    ...comparisons,
    ...selectedFrequencies.flatMap((frequency) =>
      additionalBands.find((band) => band.frequencyHz === frequency).comparisons),
  ];
}

function pitchComparison(channel, frequencyHz) {
  const reference = channel === 'left' ? leftReference : rightReference;
  const testIsHigher = frequencyHz > reference.frequencyHz;
  return {
    title: channel === 'left' ? 'Left ear' : 'Right ear',
    detail: `${formatFrequency(frequencyHz)} relative to 1 kHz`,
    instruction: `Both tones should play through the ${channel} earbud.`,
    answers: [
      { label: 'High pitch', isTest: testIsHigher },
      { label: 'Low pitch', isTest: !testIsHigher },
    ],
    reference,
    test: { frequencyHz, channel },
    // The staircase gain is added to this typical-hearing offset.
    expectedDb: expectedMatchDb(frequencyHz),
  };
}

function formatFrequency(frequencyHz) {
  return frequencyHz < 1_000 ? `${frequencyHz} Hz` : `${frequencyHz / 1_000} kHz`;
}

export function summarizePasses([first, second]) {
  if (first === null || second === null) return null;

  return {
    midpointDb: (first + second) / 2,
    differenceDb: Math.abs(first - second),
  };
}

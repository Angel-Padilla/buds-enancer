export const EAR_CHECK_FREQUENCIES = [
  { frequencyHz: 500, label: '500 Hz' },
  { frequencyHz: 1000, label: '1 kHz' },
  { frequencyHz: 4000, label: '4 kHz' },
];

export const QUIETEST_LEVEL = -72;
export const LOUDEST_LEVEL = -30;
const MAX_PAIRS = 24;

export function validEarChecks(checks) {
  if (!checks || typeof checks !== 'object' || Array.isArray(checks)) return false;
  const frequencies = new Set(EAR_CHECK_FREQUENCIES.map(({ frequencyHz }) => String(frequencyHz)));
  return Object.entries(checks).every(([frequency, pair]) =>
    frequencies.has(frequency) && Array.isArray(pair) && pair.length === 2 && pair.every(validResult));
}

function validResult(result) {
  return result?.type === 'estimate'
    ? Number.isInteger(result.levelDbfs) && result.levelDbfs >= QUIETEST_LEVEL && result.levelDbfs <= LOUDEST_LEVEL
    : ['at-floor', 'at-ceiling', 'uncertain', 'skipped'].includes(result?.type);
}

export function beginDetection() {
  return {
    levelDbfs: -48,
    testFirst: Math.random() < 0.5,
    trials: 0,
    correctStreak: 0,
    edgeStreak: 0,
    lastDirection: 0,
    reversals: 0,
    fineReversals: [],
    result: null,
  };
}

export function answerDetection(trial, firstInterval) {
  const correct = firstInterval !== null && firstInterval === trial.testFirst;
  const correctStreak = correct ? trial.correctStreak + 1 : 0;
  // Lower the level after two correct answers and raise it after one miss.
  const direction = correct ? (correctStreak === 2 ? -1 : 0) : 1;
  const atFloor = trial.levelDbfs === QUIETEST_LEVEL && correct;
  const atCeiling = trial.levelDbfs === LOUDEST_LEVEL && !correct;
  const edgeStreak = atFloor || atCeiling ? trial.edgeStreak + 1 : 0;
  const step = trial.reversals < 2 ? 6 : 3;
  const levelDbfs = Math.max(QUIETEST_LEVEL, Math.min(LOUDEST_LEVEL, trial.levelDbfs + direction * step));
  const moved = levelDbfs !== trial.levelDbfs;
  const reversal = moved && trial.lastDirection !== 0 && trial.lastDirection !== direction;
  const fineReversals = reversal && step === 3
    ? [...trial.fineReversals, (levelDbfs + trial.levelDbfs) / 2]
    : trial.fineReversals;
  const trials = trial.trials + 1;

  let result = null;
  if (fineReversals.length === 4) {
    const average = fineReversals.reduce((sum, value) => sum + value, 0) / fineReversals.length;
    result = { type: 'estimate', levelDbfs: Math.round(average) };
  } else if (atFloor && edgeStreak >= 5) {
    result = { type: 'at-floor' };
  } else if (atCeiling && edgeStreak >= 3) {
    result = { type: 'at-ceiling' };
  } else if (trials >= MAX_PAIRS) {
    result = { type: 'uncertain' };
  }

  return {
    levelDbfs,
    testFirst: Math.random() < 0.5,
    trials,
    correctStreak: direction === -1 ? 0 : correctStreak,
    edgeStreak,
    lastDirection: moved ? direction : trial.lastDirection,
    reversals: trial.reversals + Number(reversal),
    fineReversals,
    result,
  };
}

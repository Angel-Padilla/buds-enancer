export const DIRECTIONS = [
  { label: 'Front left', angle: 315 },
  { label: 'Front right', angle: 45 },
  { label: 'Back left', angle: 225 },
  { label: 'Back right', angle: 135 },
];

export const PROFILES = [
  { id: 'A', label: 'Profile A' },
  { id: 'B', label: 'Profile B' },
];

const REPEATS = 2;
const PAIRS_PER_PROFILE = DIRECTIONS.length * REPEATS;

export function makeSpatialTrials() {
  // One noise for the whole run: only the direction and profile change between sounds.
  const seed = Math.floor(Math.random() * 2 ** 32);
  const trials = PROFILES.flatMap(({ id }) => DIRECTIONS.flatMap(({ angle }) =>
    Array.from({ length: REPEATS }, () => ({ profile: id, angle, seed })),
  ));
  for (let index = trials.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1));
    [trials[index], trials[swap]] = [trials[swap], trials[index]];
  }
  return trials;
}

export function validSpatialScores(scores) {
  return scores && PROFILES.every(({ id }) => {
    const unclear = scores.unclear === undefined ? 0 : scores.unclear?.[id];
    return Number.isInteger(scores[id]) && scores[id] >= 0
      && Number.isInteger(unclear) && unclear >= 0 && scores[id] + unclear <= PAIRS_PER_PROFILE;
  });
}

export function scoreDirection(scores, trial, angle) {
  const { profile } = trial;
  if (angle === null) {
    return { ...scores, unclear: { ...scores.unclear, [profile]: scores.unclear[profile] + 1 } };
  }
  return { ...scores, [profile]: scores[profile] + Number(angle === trial.angle) };
}

export function spatialResultText(score) {
  return `${score} of ${PAIRS_PER_PROFILE} directions identified`;
}

import { EAR_SETS, HEAD_SCALE_RANGE, ROOM_LEVELS } from './spatialAudio';

// Each side angle (30° and 60° off the midline) appears once in front and once behind.
const QUADRANTS = [[30, 60], [120, 150], [210, 240], [300, 330]];
const UNPLACED_ERROR = 90;
// Heights in degrees above level given to the four sounds of each round, in random order.
const ELEVATIONS = [-20, 0, 0, 30];
const FINALISTS = 3;
// A front/back mix-up still lands near the correct angle to the side.
const MIX_UP_SIDE_ERROR = 40;

const wrap = (degrees) => ((degrees + 540) % 360 + 360) % 360 - 180;
const radians = (degrees) => degrees * Math.PI / 180;

// Head widths to choose from by ear, relative to the measured head.
export const HEAD_SIZES = [{ label: '−10%', scale: 0.9 }, { label: 'Same', scale: 1 }, { label: '+10%', scale: 1.1 }, { label: '+20%', scale: 1.2 }];

// The angle between where the listener ended up facing and the source, in degrees.
// An unplaced sound counts as a blind guess.
export function trialError({ angle, elevation = 0, response }) {
  if (response === null) return UNPLACED_ERROR;
  const along = Math.sin(radians(elevation)) * Math.sin(radians(response.elevation))
    + Math.cos(radians(elevation)) * Math.cos(radians(response.elevation)) * Math.cos(radians(response.azimuth - angle));
  return Math.acos(Math.min(1, Math.max(-1, along))) * 180 / Math.PI;
}

// Heard in front what was behind, or the reverse, at the correct side angle.
export function isFrontBackMixUp({ angle, response }) {
  if (response === null || Math.cos(radians(response.azimuth)) * Math.cos(radians(angle)) >= 0) return false;
  return Math.abs(wrap(180 - response.azimuth - angle)) < MIX_UP_SIDE_ERROR;
}

function meanError(trials) {
  return trials.reduce((sum, trial) => sum + trialError(trial), 0) / trials.length;
}

function shuffled(items, random) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

const answersFor = (state, ears) => state.answers.filter((answer) => answer.ears === ears);

// Round 1: every ear set, one sound per quarter of the circle.
export function startFit(random = Math.random) {
  const queue = EAR_SETS.flatMap(({ id }) => {
    const elevations = shuffled(ELEVATIONS, random);
    return QUADRANTS.map((pair, index) => ({ ears: id, angle: pair[Math.floor(random() * 2)], elevation: elevations[index] }));
  });
  return { round: 1, queue: shuffled(queue, random), answers: [], result: null };
}

export const FIT_TRIALS = EAR_SETS.length * 4 + FINALISTS * 4;

// Records where the listener ended up facing ({ azimuth, elevation } in degrees, clockwise
// from where they faced when the sound started and above level, or null) and moves on.
export function answerFit(state, response, random = Math.random) {
  const [trial, ...queue] = state.queue;
  const answered = { ...state, queue, answers: [...state.answers, { ...trial, response }] };
  if (queue.length > 0) return answered;

  const ranked = (ears) => [...ears].sort((a, b) => meanError(answersFor(answered, a)) - meanError(answersFor(answered, b)));
  if (state.round === 1) {
    // Round 2: the best three ear sets get the four directions they have not had yet.
    const best = ranked(EAR_SETS.map(({ id }) => id)).slice(0, FINALISTS);
    const rest = best.flatMap((ears) => {
      const heard = answersFor(answered, ears).map(({ angle }) => angle);
      const elevations = shuffled(ELEVATIONS, random);
      return QUADRANTS.flat().filter((angle) => !heard.includes(angle)).map((angle, index) => ({ ears, angle, elevation: elevations[index] }));
    });
    return { ...answered, round: 2, finalists: best, queue: shuffled(rest, random) };
  }
  return { ...answered, result: fitResult(answered, ranked(state.finalists)[0]) };
}

function fitResult(state, ears) {
  const trials = answersFor(state, ears);
  return {
    ears,
    headScale: 1,
    roomDb: 0,
    errorDegrees: Math.round(meanError(trials)),
    mixUps: trials.filter(isFrontBackMixUp).length,
    trials: trials.length,
  };
}

export function validSpatialFit(fit) {
  return Boolean(fit) && EAR_SETS.some(({ id }) => id === fit.ears)
    && Number.isFinite(fit.headScale) && fit.headScale >= HEAD_SCALE_RANGE[0] && fit.headScale <= HEAD_SCALE_RANGE[1]
    && ROOM_LEVELS.some(({ db }) => db === fit.roomDb)
    && Number.isInteger(fit.errorDegrees) && fit.errorDegrees >= 0 && fit.errorDegrees <= 180
    && Number.isInteger(fit.mixUps) && Number.isInteger(fit.trials) && fit.mixUps >= 0 && fit.mixUps <= fit.trials;
}

export function fitSummary(fit) {
  const ears = EAR_SETS.find(({ id }) => id === fit.ears).label;
  const head = Math.round((fit.headScale - 1) * 100);
  const size = head === 0 ? 'unchanged' : `${head > 0 ? '+' : ''}${head}%`;
  return `${ears} · head size ${size} · off by ${fit.errorDegrees}° on average · `
    + `${fit.mixUps} of ${fit.trials} front/back mix-ups`;
}

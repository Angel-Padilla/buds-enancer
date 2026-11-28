import { summarizePasses } from './calibration';
import { DEFAULT_LISTENING_SETTINGS } from './listeningSettings';
import { renderVirtualSpeakers } from './spatialAudio';
import { createStereoPcm16Wave } from './wav';

const REFERENCE_HZ = 1_000;
const PREVIEW_PEAK = 10 ** (-3 / 20);
const BAND_Q = 1.4;
const CURVE_SAMPLE_RATE = 48_000;
const CURVE_BANDS = 30;
const CURVE_LOW_HZ = 20;
const CURVE_HIGH_HZ = 20_000;

export function makePreviewProfile(steps, results) {
  const left = [];
  const right = [];
  let balanceDb = null;
  for (const [index, step] of steps.entries()) {
    const summary = summarizePasses(results[index]);
    if (!summary) continue;

    if (step.reference.channel !== step.test.channel) {
      balanceDb = summary.midpointDb;
    } else {
      const points = step.test.channel === 'left' ? left : right;
      points.push({ frequencyHz: step.test.frequencyHz, gainDb: summary.midpointDb });
    }
  }
  if (left.length + right.length === 0 && balanceDb === null) return null;
  return { left, right, balanceDb };
}

export function renderMusicPreview({ sampleRate, left, right }, profile, settings = DEFAULT_LISTENING_SETTINGS) {
  const strength = settings.strength / 100;
  const leftPoints = profile.left.filter((point) => point.frequencyHz < sampleRate / 2);
  const rightPoints = profile.right.filter((point) => point.frequencyHz < sampleRate / 2);
  if (strength > 0 && leftPoints.length + rightPoints.length === 0 && profile.balanceDb === null) {
    throw new Error('Choose a WAV with a higher sample rate for these calibrated frequencies.');
  }
  const shelves = [];
  if (settings.bassDb) shelves.push(shelfFilter(220, sampleRate, settings.bassDb, false));
  if (settings.trebleDb) shelves.push(shelfFilter(3000, sampleRate, settings.trebleDb, true));
  const spatial = settings.spatial === 'A' || settings.spatial === 'B'
    ? renderVirtualSpeakers(left, right, sampleRate, settings.spatial) : { left, right };
  const correctedLeft = correctChannel(spatial.left, sampleRate, leftPoints, 0, strength, shelves);
  const correctedRight = correctChannel(
    spatial.right, sampleRate, rightPoints, (profile.balanceDb ?? 0) * strength, strength, shelves,
  );
  const fadeFrames = Math.min(Math.round(sampleRate * 0.015), Math.floor(left.length / 2));
  const original = measure(left, right, fadeFrames);
  const corrected = measure(correctedLeft, correctedRight, fadeFrames);
  if (original.energy === 0 || corrected.energy === 0) {
    throw new Error('The excerpt is silent.');
  }

  // Match RMS by attenuating the louder version. Apply common headroom afterward.
  let originalGain = Math.min(1, Math.sqrt(corrected.energy / original.energy));
  let correctedGain = Math.min(1, Math.sqrt(original.energy / corrected.energy));
  const peak = Math.max(original.peak * originalGain, corrected.peak * correctedGain);
  const headroom = Math.min(1, PREVIEW_PEAK / peak);
  originalGain *= headroom;
  correctedGain *= headroom;

  return {
    original: encode(left, right, sampleRate, originalGain, fadeFrames),
    corrected: encode(correctedLeft, correctedRight, sampleRate, correctedGain, fadeFrames),
    seconds: left.length / sampleRate,
  };
}

// The correction as gains for a bank of adjacent bands, for an equalizer that
// runs outside the app. Both ears share one headroom shift so no band boosts.
export function makeSystemCurve(profile, settings = DEFAULT_LISTENING_SETTINGS) {
  const strength = settings.strength / 100;
  const shelves = [];
  if (settings.bassDb) shelves.push({ filter: shelfFilter(220, CURVE_SAMPLE_RATE, settings.bassDb, false) });
  if (settings.trebleDb) shelves.push({ filter: shelfFilter(3000, CURVE_SAMPLE_RATE, settings.trebleDb, true) });

  const ratio = (CURVE_HIGH_HZ / CURVE_LOW_HZ) ** (1 / CURVE_BANDS);
  const cutoffsHz = Array.from({ length: CURVE_BANDS }, (_, band) => CURVE_LOW_HZ * ratio ** (band + 1));
  const response = (points, offsetDb) => {
    const { bands, referenceDb } = designBands(CURVE_SAMPLE_RATE, points, strength);
    return cutoffsHz.map((cutoffHz) => {
      const centerHz = cutoffHz / Math.sqrt(ratio);
      return gainAt([...bands, ...shelves], 2 * Math.PI * centerHz / CURVE_SAMPLE_RATE) - referenceDb + offsetDb;
    });
  };
  const left = response(profile.left, 0);
  const right = response(profile.right, (profile.balanceDb ?? 0) * strength);
  const headroomDb = Math.max(0, ...left, ...right);
  const finish = (gains) => gains.map((gainDb) => Math.round((gainDb - headroomDb) * 10) / 10);
  return {
    cutoffsHz: cutoffsHz.map((cutoffHz) => Math.round(cutoffHz * 10) / 10),
    leftDb: finish(left),
    rightDb: finish(right),
    headroomDb,
  };
}

function designBands(sampleRate, points, strength) {
  const bands = [...(strength ? points : []), { frequencyHz: REFERENCE_HZ, gainDb: 0 }].map((point) => ({
    gainDb: point.gainDb * strength,
    radians: 2 * Math.PI * point.frequencyHz / sampleRate,
    filterGainDb: 0,
    filter: peakingFilter(0, 0),
  }));

  // Adjust for overlap so each peak approaches its measured gain after cascading.
  for (let iteration = 0; iteration < 4; iteration++) {
    for (const band of bands) {
      const actualDb = gainAt(bands, band.radians);
      band.filterGainDb += band.gainDb - actualDb;
      band.filter = peakingFilter(band.radians, band.filterGainDb);
    }
  }

  return { bands, referenceDb: gainAt(bands, 2 * Math.PI * REFERENCE_HZ / sampleRate) };
}

function correctChannel(input, sampleRate, points, offsetDb, strength, shelves) {
  const { bands, referenceDb } = designBands(sampleRate, points, strength);
  const level = 10 ** ((offsetDb - referenceDb) / 20);
  const output = input.slice();
  for (const { filterGainDb, filter } of bands) {
    if (Math.abs(filterGainDb) >= 0.001) applyFilter(output, filter);
  }
  for (const filter of shelves) applyFilter(output, filter);
  for (let i = 0; i < output.length; i++) output[i] *= level;
  return output;
}

function applyFilter(samples, { a1, a2, b0, b1, b2 }) {
  let delay1 = 0;
  let delay2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = b0 * x + delay1;
    delay1 = b1 * x - a1 * y + delay2;
    delay2 = b2 * x - a2 * y;
    samples[i] = y;
  }
}

// Unity-slope shelving biquads from the W3C Audio EQ Cookbook.
function shelfFilter(frequencyHz, sampleRate, gainDb, high) {
  const radians = 2 * Math.PI * frequencyHz / sampleRate;
  const amplitude = 10 ** (gainDb / 40);
  const cosine = Math.cos(radians);
  const slope = Math.sin(radians) * Math.sqrt(2 * amplitude);
  const sum = amplitude + 1;
  const difference = amplitude - 1;
  const sign = high ? 1 : -1;
  const numerator = sum + sign * difference * cosine;
  const denominator = sum - sign * difference * cosine;
  const a0 = denominator + slope;
  return {
    a1: 2 * sign * (difference - sign * sum * cosine) / a0,
    a2: (denominator - slope) / a0,
    b0: amplitude * (numerator + slope) / a0,
    b1: -2 * sign * amplitude * (difference + sign * sum * cosine) / a0,
    b2: amplitude * (numerator - slope) / a0,
  };
}

function peakingFilter(radians, gainDb) {
  const amplitude = 10 ** (gainDb / 40);
  const alpha = Math.sin(radians) / (2 * BAND_Q);
  const a0 = 1 + alpha / amplitude;
  const middle = -2 * Math.cos(radians) / a0;
  return {
    a1: middle,
    a2: (1 - alpha / amplitude) / a0,
    b0: (1 + alpha * amplitude) / a0,
    b1: middle,
    b2: (1 - alpha * amplitude) / a0,
  };
}

function gainAt(bands, radians) {
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const cosine2 = Math.cos(2 * radians);
  const sine2 = Math.sin(2 * radians);
  let gainDb = 0;
  for (const { filter: { a1, a2, b0, b1, b2 } } of bands) {
    const numerator = (b0 + b1 * cosine + b2 * cosine2) ** 2 + (b1 * sine + b2 * sine2) ** 2;
    const denominator = (1 + a1 * cosine + a2 * cosine2) ** 2 + (a1 * sine + a2 * sine2) ** 2;
    gainDb += 10 * Math.log10(numerator / denominator);
  }
  return gainDb;
}

function measure(left, right, fadeFrames) {
  let energy = 0;
  let peak = 0;
  for (let frame = 0; frame < left.length; frame++) {
    const fade = edgeFade(frame, left.length, fadeFrames);
    const l = left[frame] * fade;
    const r = right[frame] * fade;
    energy += l * l + r * r;
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
  }
  return { energy, peak };
}

function encode(left, right, sampleRate, gain, fadeFrames) {
  const { bytes, samples } = createStereoPcm16Wave(sampleRate, left.length);
  for (let frame = 0; frame < left.length; frame++) {
    const scale = gain * edgeFade(frame, left.length, fadeFrames) * 32_767;
    samples.setInt16(frame * 4, Math.round(left[frame] * scale), true);
    samples.setInt16(frame * 4 + 2, Math.round(right[frame] * scale), true);
  }
  return bytes;
}

function edgeFade(frame, count, fadeFrames) {
  return fadeFrames === 0 ? 1 : Math.min(1, frame / fadeFrames, (count - 1 - frame) / fadeFrames);
}

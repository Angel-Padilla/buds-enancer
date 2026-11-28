import ears from '../assets/ears.json';
import { createStereoPcm16Wave } from './wav';

export const SPATIAL_CREDIT = ears.credit;

// Measured ears to choose from: two dummy-head ears and four people.
export const EAR_SETS = Object.keys(ears.sets).map((id, index) => (
  { id, label: `Ears ${String.fromCharCode(65 + index)}` }
));
export const ROOM_LEVELS = [{ label: 'Less room', db: -8 }, { label: 'Medium', db: 0 }, { label: 'More room', db: 5 }];
// Which ears, how much wider or narrower the head is than the measured one, and how much room.
export const DEFAULT_MODEL = { ears: 'A', headScale: 1, roomDb: 0 };
export const HEAD_SCALE_RANGE = [0.85, 1.2];
// Metres from the listener. Sounds are levelled at the reference distance.
export const REFERENCE_DISTANCE = 1.4;
export const DISTANCE_RANGE = [0.5, 2.5];

// One loop of the test sound. A power of two lets a circular FFT convolution loop seamlessly.
const LOOP_FRAMES = 32_768;
const BURSTS = 2;
// Directions are stored as rings of height, every 10° from 40° below to straight above, each
// with a response every 5° clockwise from straight ahead.
const AZIMUTHS = 72;
const AZIMUTH_STEP = 360 / AZIMUTHS;
const RINGS = ears.rings.length;
const RING_STEP = 10;
const LEVEL_RING = ears.rings.indexOf(0);
const REFLECTION_TAPS = 256;
const SPEED_OF_SOUND = 343;
// A furnished room in metres. The listener sits off-centre so the reflections differ per side.
const ROOM = { width: 6.4, depth: 6, height: 2.6, listenerX: 0.4, listenerY: -0.3, earHeight: 1.2, wallGain: 0.65 };
const TAIL = { startSeconds: 0.015, seconds: 0.45, decaySeconds: 0.4, levelDb: -9 };
const MAX_TABLES = 8;

const asModel = (model) => (typeof model === 'string' ? { ...DEFAULT_MODEL, ears: model } : { ...DEFAULT_MODEL, ...model });

// Index of a direction's first sample in a table.
export const tableOffset = (ring, azimuth, taps) => (ring * AZIMUTHS + azimuth) * taps;

// Every direction for both ears as flat arrays of `taps` samples per direction, ordered by
// ring and then azimuth. Level is set so a sound from the front keeps its loudness.
export function impulseTable(model) {
  const { ears: id, headScale } = asModel(model);
  const key = `${id}:${headScale}`;
  if (tables.has(key)) return tables.get(key);

  const measured = measuredEars(id);
  const { taps, counts } = measured;
  const front = measured.starts[LEVEL_RING];
  const level = Math.sqrt(2 / (measured.energy('left', front) + measured.energy('right', front)));
  const table = { key, taps, left: new Float32Array(RINGS * AZIMUTHS * taps), right: new Float32Array(RINGS * AZIMUTHS * taps) };
  for (let ring = 0; ring < RINGS; ring++) {
    for (let azimuth = 0; azimuth < AZIMUTHS; azimuth++) {
      // A ring measured at fewer angles is filled in from the two nearest measurements.
      const position = azimuth * counts[ring] / AZIMUTHS;
      const from = measured.starts[ring] + Math.floor(position);
      const to = measured.starts[ring] + (Math.floor(position) + 1) % counts[ring];
      const weight = position - Math.floor(position);
      // Line the two up in time before mixing, at the arrival time expected in between.
      const align = (ear) => Math.round(weight * (measured.onset(ear, to) - measured.onset(ear, from)));
      const arrival = (ear) => measured.onset(ear, from) + align(ear);
      // A wider head means sound reaches the far ear later. Stretch the gap between the ears.
      const stretch = Math.round((headScale - 1) * (arrival('right') - arrival('left')) / 2);
      for (const [ear, shift] of [['left', -stretch], ['right', stretch]]) {
        const start = tableOffset(ring, azimuth, taps);
        measured.add(table[ear], start, ear, from, align(ear) + shift, level * (1 - weight));
        if (weight > 0) measured.add(table[ear], start, ear, to, arrival(ear) - measured.onset(ear, to) + shift, level * weight);
      }
    }
  }
  tables.set(key, table);
  if (tables.size > MAX_TABLES) tables.delete(tables.keys().next().value);
  return table;
}

const tables = new Map();
const decoded = new Map();

// The measured responses of one ear set, with where each starts in time.
function measuredEars(id) {
  if (decoded.has(id)) return decoded.get(id);

  const set = ears.sets[id];
  const { taps, counts } = set;
  const starts = counts.map((_, ring) => counts.slice(0, ring).reduce((sum, count) => sum + count, 0));
  const samples = (text) => {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return new Int16Array(bytes.buffer);
  };
  const data = set.data ? samples(set.data) : null;
  const sides = data ? { left: data, right: data } : { left: samples(set.left), right: samples(set.right) };
  // The dummy head has a different ear on each side. Those sets reflect one of them to the
  // other side, where it hears the mirrored direction.
  const row = (ear, index) => {
    if (!set.measuredEar || set.measuredEar === ear) return index;
    let ring = 0;
    while (ring + 1 < starts.length && starts[ring + 1] <= index) ring++;
    return starts[ring] + (counts[ring] - (index - starts[ring])) % counts[ring];
  };
  const onsets = { left: new Map(), right: new Map() };
  const measured = {
    taps,
    counts,
    starts,
    energy(ear, index) {
      const at = row(ear, index) * taps;
      let sum = 0;
      for (let tap = 0; tap < taps; tap++) sum += sides[ear][at + tap] ** 2;
      return sum;
    },
    // Where the response starts, in samples: the first crossing of a fifth of its peak.
    onset(ear, index) {
      if (onsets[ear].has(index)) return onsets[ear].get(index);
      const at = row(ear, index) * taps;
      let peak = 0;
      for (let tap = 0; tap < taps; tap++) peak = Math.max(peak, Math.abs(sides[ear][at + tap]));
      let first = 0;
      while (Math.abs(sides[ear][at + first]) < 0.2 * peak) first++;
      onsets[ear].set(index, first);
      return first;
    },
    // Adds a response to the table, delayed by a whole number of samples.
    add(target, start, ear, index, delay, gain) {
      const at = row(ear, index) * taps;
      for (let tap = Math.max(0, -delay); tap < Math.min(taps, taps - delay); tap++) {
        target[start + tap + delay] += sides[ear][at + tap] * gain;
      }
    },
  };
  decoded.set(id, measured);
  return measured;
}

const energy = (samples) => samples.reduce((sum, sample) => sum + sample ** 2, 0);

// Everything needed to render one virtual source in a room, for any head direction.
// `place` is an angle clockwise from straight ahead, or { angle, elevation, distance }.
export function makeSpatialScene(place, seed, roomDb = 0) {
  const sampleRate = ears.sampleRate;
  // The noise and its echo are the slow part and do not depend on the direction.
  if (lastSound?.seed !== seed) {
    const stimulus = makeStimulus(sampleRate, seed);
    const spectrum = complexArray(LOOP_FRAMES);
    spectrum.real.set(stimulus);
    fft(spectrum);
    lastSound = { seed, stimulus, spectrum, bed: reverbBed(stimulus, spectrum, sampleRate, seed) };
  }
  const room = 10 ** (roomDb / 20);
  const { stimulus, spectrum, bed } = lastSound;
  return {
    sampleRate,
    stimulus,
    spectrum,
    bed: { left: bed.left.map((sample) => sample * room), right: bed.right.map((sample) => sample * room) },
    sources: roomSources(typeof place === 'number' ? { angle: place } : place, sampleRate, room),
  };
}

const fft = makeFft(LOOP_FRAMES);
let lastSound = null;

// The loop as heard with the head turned yawDegrees clockwise from where it faced at the start.
export function renderScene({ spectrum, sources, bed }, model, yawDegrees = 0) {
  const table = impulseTable(model);
  const leftImpulse = new Float64Array(LOOP_FRAMES);
  const rightImpulse = new Float64Array(LOOP_FRAMES);
  for (const { azimuth, elevation, delay, gain, taps } of sources) {
    const around = (((azimuth - yawDegrees) % 360) + 360) % 360 / AZIMUTH_STEP;
    const up = Math.min(RINGS - 1, Math.max(0, (elevation - ears.rings[0]) / RING_STEP));
    // Mix the four measured directions around the source.
    for (const [ring, ringWeight] of [[Math.floor(up), 1 - (up - Math.floor(up))], [Math.min(RINGS - 1, Math.floor(up) + 1), up - Math.floor(up)]]) {
      for (const [step, stepWeight] of [[Math.floor(around), 1 - (around - Math.floor(around))], [Math.floor(around) + 1, around - Math.floor(around)]]) {
        const weight = gain * ringWeight * stepWeight;
        if (weight === 0) continue;
        const from = tableOffset(ring, step % AZIMUTHS, table.taps);
        for (let tap = 0; tap < Math.min(taps, table.taps); tap++) {
          leftImpulse[delay + tap] += weight * table.left[from + tap];
          rightImpulse[delay + tap] += weight * table.right[from + tap];
        }
      }
    }
  }
  const [left, right] = circularConvolve(spectrum, [leftImpulse, rightImpulse]);
  for (let frame = 0; frame < LOOP_FRAMES; frame++) {
    left[frame] += bed.left[frame];
    right[frame] += bed.right[frame];
  }
  return { left, right };
}

// Linear gain that brings a rendered loop to the wanted level without clipping.
export function sceneGain({ left, right }, levelDbfs) {
  let energy = 0;
  let peak = 0;
  for (let frame = 0; frame < left.length; frame++) {
    energy += left[frame] ** 2 + right[frame] ** 2;
    peak = Math.max(peak, Math.abs(left[frame]), Math.abs(right[frame]));
  }
  const rms = Math.sqrt(energy / (2 * left.length));
  return Math.min(10 ** (levelDbfs / 20) / rms, 10 ** (-6 / 20) / peak);
}

// The gain that plays a sound at the wanted level when it is at the reference distance, so
// that moving it nearer or farther changes its loudness as it would in a room.
export function placedGain(place, seed, model, levelDbfs) {
  const reference = typeof place === 'number' ? { angle: place } : { ...place, distance: REFERENCE_DISTANCE };
  return sceneGain(renderScene(makeSpatialScene(reference, seed, asModel(model).roomDb), model), levelDbfs);
}

// A sound file of the scene with the head facing forward. A trial names its ears as `model`
// (or `profile` for a plain ear set), may give an elevation and distance, and a number of loops.
export function makeSpatialSound({ model, profile, loops = 2, ...place }, levelDbfs, seed) {
  const fitted = model ?? profile;
  const { left, right } = renderScene(makeSpatialScene(place, seed, asModel(fitted).roomDb), fitted);
  const gain = placedGain(place, seed, fitted, levelDbfs);
  const { bytes, samples } = createStereoPcm16Wave(44_100, LOOP_FRAMES * loops);
  for (let frame = 0; frame < LOOP_FRAMES * loops; frame++) {
    samples.setInt16(frame * 4, Math.round(left[frame % LOOP_FRAMES] * gain * 32_767), true);
    samples.setInt16(frame * 4 + 2, Math.round(right[frame % LOOP_FRAMES] * gain * 32_767), true);
  }
  return bytes;
}

// Two sounds from the same direction, one nearer than the other, levelled to the same
// loudness so that only the room tells them apart.
export function makeDistancePair({ model, angle, distances }, levelDbfs, seed) {
  const gap = Math.round(44_100 * 0.3);
  const { bytes, samples } = createStereoPcm16Wave(44_100, LOOP_FRAMES * 2 + gap);
  distances.forEach((distance, index) => {
    const rendered = renderScene(makeSpatialScene({ angle, distance }, seed, asModel(model).roomDb), model);
    const gain = sceneGain(rendered, levelDbfs);
    const start = index * (LOOP_FRAMES + gap);
    for (let frame = 0; frame < LOOP_FRAMES; frame++) {
      samples.setInt16((start + frame) * 4, Math.round(rendered.left[frame] * gain * 32_767), true);
      samples.setInt16((start + frame) * 4 + 2, Math.round(rendered.right[frame] * gain * 32_767), true);
    }
  });
  return bytes;
}

// Bursts of pink noise. Broadband sound with repeated onsets is the easiest to locate,
// and the gaps let the room's echo be heard, which is what gives a sense of distance.
function makeStimulus(sampleRate, seed) {
  const samples = new Float32Array(LOOP_FRAMES);
  const period = LOOP_FRAMES / BURSTS;
  const burstFrames = Math.round(sampleRate * 0.15);
  const fadeFrames = Math.round(sampleRate * 0.01);
  const white = noise(seed);
  // Paul Kellet's economy pinking filter.
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let frame = 0; frame < LOOP_FRAMES; frame++) {
    const input = white();
    b0 = 0.99765 * b0 + input * 0.0990460;
    b1 = 0.96300 * b1 + input * 0.2965164;
    b2 = 0.57000 * b2 + input * 1.0526913;
    const inBurst = frame % period;
    const fade = Math.max(0, Math.min(1, inBurst / fadeFrames, (burstFrames - inBurst) / fadeFrames));
    samples[frame] = (b0 + b1 + b2 + input * 0.1848) * fade;
  }
  return samples;
}

// The direct sound plus its first reflection off each wall, the floor and the ceiling, as
// sources around the listener. Gains are relative to the direct sound at the reference distance.
function roomSources({ angle, elevation = 0, distance = REFERENCE_DISTANCE }, sampleRate, room) {
  const { width, depth, height, listenerX, listenerY, earHeight, wallGain } = ROOM;
  const turn = angle * Math.PI / 180;
  const rise = elevation * Math.PI / 180;
  const x = listenerX + distance * Math.cos(rise) * Math.sin(turn);
  const y = listenerY + distance * Math.cos(rise) * Math.cos(turn);
  const z = Math.min(height - 0.1, Math.max(0.1, earHeight + distance * Math.sin(rise)));
  const direct = Math.hypot(x - listenerX, y - listenerY, z - earHeight);
  const images = [[width - x, y, z], [-width - x, y, z], [x, depth - y, z], [x, -depth - y, z], [x, y, -z], [x, y, 2 * height - z]];
  const reflections = images.map(([imageX, imageY, imageZ]) => {
    const offsetX = imageX - listenerX;
    const offsetY = imageY - listenerY;
    const offsetZ = imageZ - earHeight;
    const length = Math.hypot(offsetX, offsetY, offsetZ);
    return {
      azimuth: (Math.atan2(offsetX, offsetY) * 180 / Math.PI + 360) % 360,
      elevation: Math.asin(offsetZ / length) * 180 / Math.PI,
      delay: Math.round((length - direct) / SPEED_OF_SOUND * sampleRate),
      gain: room * wallGain * REFERENCE_DISTANCE / length,
      taps: REFLECTION_TAPS,
    };
  });
  return [{ azimuth: angle, elevation, delay: 0, gain: REFERENCE_DISTANCE / direct, taps: 512 }, ...reflections];
}

// The diffuse echo of the room. It arrives from everywhere, so it does not turn with the head.
function reverbBed(stimulus, spectrum, sampleRate, seed) {
  const start = Math.round(TAIL.startSeconds * sampleRate);
  const frames = Math.round(TAIL.seconds * sampleRate);
  const tail = (tailSeed) => {
    const impulse = new Float64Array(LOOP_FRAMES);
    const white = noise(tailSeed);
    let smooth = 0;
    for (let frame = 0; frame < frames; frame++) {
      // A one-pole low-pass: walls and furniture absorb the highs first.
      smooth += 0.45 * (white() - smooth);
      impulse[start + frame] = smooth * Math.exp(-6.91 * frame / (TAIL.decaySeconds * sampleRate));
    }
    return impulse;
  };
  // Independent tails per ear make the echo sound wide instead of inside the head.
  const [left, right] = circularConvolve(spectrum, [tail(seed ^ 0x5bd1e995), tail(seed ^ 0x27d4eb2f)]);
  // Set the echo level against the sound itself, which is how loud it arrives from the front.
  const scale = Math.sqrt(energy(stimulus) * 10 ** (TAIL.levelDb / 10) * 2 / (energy(left) + energy(right)));
  return { left: Float32Array.from(left, (sample) => sample * scale), right: Float32Array.from(right, (sample) => sample * scale) };
}

function noise(seed) {
  let random = seed >>> 0;
  return () => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    return random / 2 ** 31 - 1;
  };
}

function circularConvolve(source, impulses) {
  return impulses.map((impulse) => {
    const block = complexArray(LOOP_FRAMES);
    block.real.set(impulse);
    fft(block);
    for (let bin = 0; bin < LOOP_FRAMES; bin++) {
      const real = block.real[bin] * source.real[bin] - block.imag[bin] * source.imag[bin];
      block.imag[bin] = block.real[bin] * source.imag[bin] + block.imag[bin] * source.real[bin];
      block.real[bin] = real;
    }
    fft(block, true);
    return block.real;
  });
}

const SPEAKER_REFLECTIONS = 2;
const SPEAKER_REFLECTION_TAPS = 128;
// Two speakers add up, so leave room for both at full level. The echo sits well below them.
const SPEAKER_GAIN = 10 ** (-8 / 20);
const SPEAKER_ECHO_DB = -24;

// Two virtual speakers in the room for stereo music at the file's sample rate. `layout`
// gives the direction of the left and right speaker and their distance. Their loudness
// stays the same at any distance; farther speakers only sound more of the room.
export function speakerScene(model, sampleRate, layout) {
  const { distance } = layout;
  const fitted = asModel(model);
  const table = impulseTable(fitted);
  // The player resamples the table to the file's rate. Filter lengths are counted at that rate.
  const taps = Math.ceil(table.taps * sampleRate / ears.sampleRate);
  const room = 10 ** (fitted.roomDb / 20);
  // A speaker that stands for the phone gets quieter with distance, as a real one would: full
  // level in the hand, half for every doubling. The echo is counted against the direct sound,
  // so it gets the same factor and the room itself stays as loud wherever the phone is.
  const level = layout.atPhone ? DISTANCE_RANGE[0] / distance : 1;
  const sources = [layout.left, layout.right].flatMap(({ azimuth, elevation }, channel) => {
    const [direct, ...reflections] = roomSources({ angle: azimuth, elevation, distance }, sampleRate, room);
    const strongest = reflections.sort((a, b) => b.gain - a.gain).slice(0, SPEAKER_REFLECTIONS);
    return [{ ...direct, taps }, ...strongest.map((source) => ({ ...source, taps: Math.min(taps, SPEAKER_REFLECTION_TAPS) }))]
      .map((source) => ({ ...source, gain: level * source.gain / direct.gain, channel }));
  });
  return { sources, table, gain: SPEAKER_GAIN, roomGain: level * room * 10 ** (SPEAKER_ECHO_DB / 20) * distance / REFERENCE_DISTANCE };
}

export function renderVirtualSpeakers(left, right, sampleRate, profile) {
  // Virtual loudspeakers at 45° to either side share mirrored filter pairs.
  const table = impulseTable(profile);
  const frontLeft = tableOffset(LEVEL_RING, 315 / AZIMUTH_STEP, table.taps);
  const near = resampleImpulse(table.left.subarray(frontLeft, frontLeft + table.taps), sampleRate);
  const far = resampleImpulse(table.right.subarray(frontLeft, frontLeft + table.taps), sampleRate);
  const size = 2 ** Math.ceil(Math.log2(near.length * 3));
  const blockSize = size - near.length + 1;
  const transform = makeFft(size);
  const nearSpectrum = spectrum(near);
  const farSpectrum = spectrum(far);
  const leftBlock = complexArray(size);
  const rightBlock = complexArray(size);
  const leftOutput = new Float32Array(left.length);
  const rightOutput = new Float32Array(right.length);

  for (let start = 0; start < left.length; start += blockSize) {
    const end = Math.min(left.length, start + blockSize);
    resetBlock(leftBlock, left.subarray(start, end));
    resetBlock(rightBlock, right.subarray(start, end));
    transform(leftBlock);
    transform(rightBlock);
    mixSpeakers(leftBlock, rightBlock, nearSpectrum, farSpectrum);
    transform(leftBlock, true);
    transform(rightBlock, true);

    // Adjacent linear-convolution blocks overlap by the length of the impulse tail.
    const frames = Math.min(end - start + near.length - 1, left.length - start);
    for (let frame = 0; frame < frames; frame++) {
      leftOutput[start + frame] += leftBlock.real[frame];
      rightOutput[start + frame] += rightBlock.real[frame];
    }
  }
  return { left: leftOutput, right: rightOutput };

  function spectrum(impulse) {
    const block = complexArray(size);
    block.real.set(impulse);
    transform(block);
    return block;
  }
}

function resampleImpulse(input, sampleRate) {
  const ratio = sampleRate / ears.sampleRate;
  if (ratio === 1) return Float64Array.from(input);

  const impulse = new Float64Array(Math.ceil(input.length * ratio));
  const cutoff = Math.min(1, ratio);
  const radius = Math.ceil(12 / cutoff);
  for (let index = 0; index < impulse.length; index++) {
    const source = index / ratio;
    const start = Math.max(0, Math.ceil(source - radius));
    const end = Math.min(input.length - 1, Math.floor(source + radius));
    for (let tap = start; tap <= end; tap++) {
      const distance = source - tap;
      const angle = Math.PI * distance * cutoff;
      const sinc = angle === 0 ? 1 : Math.sin(angle) / angle;
      const window = 0.5 + 0.5 * Math.cos(Math.PI * distance / radius);
      impulse[index] += input[tap] * sinc * window * cutoff / ratio;
    }
  }
  return impulse;
}

function complexArray(size) {
  return { real: new Float64Array(size), imag: new Float64Array(size) };
}

function resetBlock({ real, imag }, input) {
  real.set(input);
  real.fill(0, input.length);
  imag.fill(0);
}

function mixSpeakers(left, right, near, far) {
  for (let bin = 0; bin < left.real.length; bin++) {
    const lr = left.real[bin];
    const li = left.imag[bin];
    const rr = right.real[bin];
    const ri = right.imag[bin];
    const nr = near.real[bin];
    const ni = near.imag[bin];
    const fr = far.real[bin];
    const fi = far.imag[bin];
    left.real[bin] = lr * nr - li * ni + rr * fr - ri * fi;
    left.imag[bin] = lr * ni + li * nr + rr * fi + ri * fr;
    right.real[bin] = rr * nr - ri * ni + lr * fr - li * fi;
    right.imag[bin] = rr * ni + ri * nr + lr * fi + li * fr;
  }
}

function makeFft(size) {
  const reversed = new Uint32Array(size);
  for (let i = 1; i < size; i++) {
    reversed[i] = (reversed[i >>> 1] >>> 1) | ((i & 1) ? size >>> 1 : 0);
  }
  const cosines = Float64Array.from({ length: size / 2 }, (_, bin) => Math.cos(2 * Math.PI * bin / size));
  const sines = Float64Array.from({ length: size / 2 }, (_, bin) => Math.sin(2 * Math.PI * bin / size));

  return ({ real, imag }, inverse = false) => {
    for (let i = 0; i < size; i++) {
      const j = reversed[i];
      if (j <= i) continue;
      const r = real[i];
      const m = imag[i];
      real[i] = real[j];
      imag[i] = imag[j];
      real[j] = r;
      imag[j] = m;
    }
    const sign = inverse ? 1 : -1;
    for (let width = 2; width <= size; width *= 2) {
      const half = width / 2;
      const stride = size / width;
      for (let start = 0; start < size; start += width) {
        for (let offset = 0; offset < half; offset++) {
          const first = start + offset;
          const second = first + half;
          const cosine = cosines[offset * stride];
          const sine = sign * sines[offset * stride];
          const r = real[second] * cosine - imag[second] * sine;
          const m = real[second] * sine + imag[second] * cosine;
          real[second] = real[first] - r;
          imag[second] = imag[first] - m;
          real[first] += r;
          imag[first] += m;
        }
      }
    }
    if (!inverse) return;
    for (let i = 0; i < size; i++) {
      real[i] /= size;
      imag[i] /= size;
    }
  };
}

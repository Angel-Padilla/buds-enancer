const assert = require('node:assert/strict');
const { test } = require('node:test');
const { makeLoader } = require('./load.cjs');

const {
  EAR_SETS, impulseTable, makeDistancePair, makeSpatialScene, makeSpatialSound, placedGain, renderScene, sceneGain, speakerScene, tableOffset,
} = makeLoader()('src/spatialAudio.js');

const levelDb = (samples) => 10 * Math.log10(samples.reduce((sum, sample) => sum + sample ** 2, 0) / samples.length);

const LEVEL = 4; // The ring at ear height.
const silent = { left: new Float32Array(32_768), right: new Float32Array(32_768) };
// Energy of one direction's response.
const heard = ({ taps, ...table }, ear, azimuth, ring = LEVEL) => {
  const from = tableOffset(ring, azimuth, taps);
  return table[ear].subarray(from, from + taps).reduce((sum, v) => sum + v * v, 0);
};

test('a source on the right is louder in the right ear until the head turns to face it', () => {
  const scene = makeSpatialScene(45, 7);
  const ahead = renderScene(scene, 'A');
  assert.ok(levelDb(ahead.right) - levelDb(ahead.left) > 3);

  // Facing the source leaves only the room's asymmetry between the ears.
  const facing = renderScene(scene, 'A', 45);
  assert.ok(Math.abs(levelDb(facing.right) - levelDb(facing.left)) < 1.5);

  // Turning past it puts it on the left.
  const past = renderScene(scene, 'A', 92.5);
  assert.ok(levelDb(past.left) - levelDb(past.right) > 3);
});

test('the scene has a direct sound, six later and quieter reflections, and a quieter echo', () => {
  const scene = makeSpatialScene(315, 7);
  const { sources, bed, stimulus } = scene;
  assert.equal(sources.length, 7);
  assert.deepEqual({ ...sources[0], gain: Math.round(sources[0].gain * 1e6) / 1e6 }, { azimuth: 315, elevation: 0, delay: 0, gain: 1, taps: 512 });
  for (const reflection of sources.slice(1)) {
    assert.ok(reflection.delay > 44 && reflection.delay < 1_500);
    assert.ok(reflection.gain > 0.05 && reflection.gain < 0.5);
  }
  // The floor reflection comes from below and the ceiling reflection from above.
  assert.ok(sources[5].elevation < -40 && sources[6].elevation > 40);
  assert.equal(stimulus.length, 32_768);
  const direct = renderScene({ ...scene, sources: sources.slice(0, 1), bed: silent }, 'A');
  assert.ok(levelDb(bed.left) < levelDb(direct.left) - 4);
  assert.ok(levelDb(bed.left) > levelDb(direct.left) - 20);
});

test('the sound file is two loops at the requested level', () => {
  const bytes = makeSpatialSound({ profile: 'B', angle: 135 }, -34, 99);
  const samples = new DataView(bytes.buffer, 44);
  assert.equal(samples.byteLength, 65_536 * 4);
  let energy = 0;
  for (let offset = 0; offset < samples.byteLength; offset += 2) energy += (samples.getInt16(offset, true) / 32_767) ** 2;
  assert.ok(Math.abs(10 * Math.log10(energy / (samples.byteLength / 2)) - -34) < 0.2);
});

test('every ear set puts a source on the correct side, at every height', () => {
  assert.equal(EAR_SETS.length, 6);
  for (const { id } of EAR_SETS) {
    const table = impulseTable(id);
    assert.equal(table.left.length, 14 * 72 * table.taps);
    // Rings measured at fewer angles are filled in: 85° and 95° are measured for no ring of
    // the people's sets, and the ring 40° up has no measurement at 90° for any set.
    for (const ring of [0, LEVEL, 8, 10]) {
      for (const azimuth of [17, 18, 19]) {
        assert.ok(heard(table, 'right', azimuth, ring) > 2 * heard(table, 'left', azimuth, ring), `${id} ${ring} ${azimuth}`);
        assert.ok(heard(table, 'left', 72 - azimuth, ring) > 2 * heard(table, 'right', 72 - azimuth, ring), `${id} ${ring} ${72 - azimuth}`);
      }
    }
    // From the front both ears together carry unit energy each.
    assert.ok(Math.abs(heard(table, 'left', 0) + heard(table, 'right', 0) - 2) < 1e-3);
    // A filled-in direction is as loud as its neighbours, not cancelled by the mixing.
    const near = (heard(table, 'right', 16, 8) + heard(table, 'right', 20, 8)) / 2;
    assert.ok(Math.abs(10 * Math.log10(heard(table, 'right', 18, 8) / near)) < 2, `${id} level`);
    // Straight above is one measurement, the same at every azimuth.
    assert.ok(Math.abs(heard(table, 'left', 0, 13) / heard(table, 'left', 40, 13) - 1) < 1e-6);
  }
  assert.equal(sceneGain({ left: [0.5, -0.5], right: [0.5, -0.5] }, -12).toFixed(3), (10 ** (-12 / 20) / 0.5).toFixed(3));
});

test('a wider head stretches the delay between the ears', () => {
  const normal = impulseTable({ ears: 'A', headScale: 1 });
  const wide = impulseTable({ ears: 'A', headScale: 1.2 });
  // Samples by which the wide-head response lags the normal one, by cross-correlation.
  const lag = (ear, azimuth) => {
    const slice = (table) => table[ear].subarray(tableOffset(LEVEL, azimuth, table.taps), tableOffset(LEVEL, azimuth + 1, table.taps));
    const [from, to] = [slice(normal), slice(wide)];
    let best = { lag: 0, match: -Infinity };
    for (let shift = -12; shift <= 12; shift++) {
      let match = 0;
      for (let tap = 12; tap < from.length - 12; tap++) match += from[tap] * to[tap + shift];
      if (match > best.match) best = { lag: shift, match };
    }
    return best.lag;
  };
  // At 90° the ears are 30 to 40 samples apart: a fifth more is 6 to 8, split between the ears.
  assert.ok([3, 4].includes(lag('left', 18)));
  assert.ok([-3, -4].includes(lag('right', 18)));
  assert.equal(lag('left', 0), 0);
  assert.equal(lag('right', 0), 0);
});

test('more room raises the reflections and echo but not the direct sound', () => {
  const dry = makeSpatialScene(45, 7, -8);
  const wet = makeSpatialScene(45, 7, 5);
  assert.ok(Math.abs(dry.sources[0].gain - 1) < 1e-9);
  assert.ok(Math.abs(20 * Math.log10(wet.sources[1].gain / dry.sources[1].gain) - 13) < 1e-6);
  assert.ok(Math.abs(levelDb(wet.bed.left) - levelDb(dry.bed.left) - 13) < 1e-3);
});

test('a nearer source is louder and has less room in it', () => {
  const direct = (distance) => makeSpatialScene({ angle: 45, distance }, 7).sources[0].gain;
  assert.ok(Math.abs(20 * Math.log10(direct(0.7) / direct(2.8 / 2)) - 6.02) < 0.01);
  // The same gain is used at every distance, so the loudness difference survives.
  assert.equal(placedGain({ angle: 45, distance: 0.7 }, 7, 'A', -34), placedGain(45, 7, 'A', -34));
  const near = renderScene(makeSpatialScene({ angle: 45, distance: 0.7 }, 7), 'A');
  const far = renderScene(makeSpatialScene({ angle: 45, distance: 2.5 }, 7), 'A');
  assert.ok(levelDb(near.right) - levelDb(far.right) > 5);

  // The pair for the distance check hides that loudness difference.
  const samples = new DataView(makeDistancePair({ model: 'A', angle: 45, distances: [0.7, 2.5] }, -34, 7).buffer, 44);
  const level = (startFrame) => {
    let sum = 0;
    for (let frame = startFrame; frame < startFrame + 32_768; frame++) {
      sum += (samples.getInt16(frame * 4, true) / 32_767) ** 2 + (samples.getInt16(frame * 4 + 2, true) / 32_767) ** 2;
    }
    return 10 * Math.log10(sum / 65_536);
  };
  assert.ok(Math.abs(level(0) - -34) < 0.2);
  assert.ok(Math.abs(level(32_768 + 13_230) - -34) < 0.2);
});

test('a source overhead uses the responses measured up there', () => {
  const scene = makeSpatialScene({ angle: 0, elevation: 60 }, 7);
  assert.equal(scene.sources[0].elevation, 60);
  const only = (source) => renderScene({ ...scene, sources: [source], bed: silent }, 'pp9');
  const above = only(scene.sources[0]);
  const level = only({ ...scene.sources[0], elevation: 0 });
  // Same sound, same distance, different height: the result must differ, but not in loudness.
  let difference = 0;
  for (let frame = 0; frame < 32_768; frame++) difference += (above.left[frame] - level.left[frame]) ** 2;
  assert.ok(difference > 0.05 * level.left.reduce((sum, v) => sum + v * v, 0));
  assert.ok(Math.abs(levelDb(above.left) - levelDb(level.left)) < 6);
});

test('music plays from two speakers in front, each on its own channel, at the file sample rate', () => {
  const { DEFAULT_SPEAKERS } = makeLoader()('src/speakerLayout.js');
  const { sources, table, gain, roomGain } = speakerScene({ ears: 'pp9', headScale: 1.1, roomDb: 0 }, 48_000, DEFAULT_SPEAKERS);
  assert.deepEqual(sources.filter((source) => source.delay === 0).map(({ channel, azimuth, gain: direct }) => [channel, azimuth, direct]), [[0, 330, 1], [1, 30, 1]]);
  assert.equal(sources.length, 6);
  // The table stays at 44.1 kHz for the player to resample: 256 taps become 279 at 48 kHz.
  assert.equal(table.taps, 256);
  assert.equal(sources[0].taps, 279);
  assert.ok(sources.every((source) => source.taps <= 279 && source.delay >= 0));
  assert.ok(heard(table, 'left', 66) > 1.5 * heard(table, 'right', 66));
  assert.ok(gain < 1 && roomGain < 0.1);
  // Farther speakers keep their loudness and gain room.
  const far = speakerScene('A', 44_100, { ...DEFAULT_SPEAKERS, distance: 2.5 });
  assert.equal(far.sources[0].gain, 1);
  assert.ok(far.roomGain > speakerScene('A', 44_100, DEFAULT_SPEAKERS).roomGain);
  // Speakers that stand for the phone get quieter with distance, and the room does not.
  const phone = (distance) => speakerScene('A', 44_100, { ...DEFAULT_SPEAKERS, atPhone: true, distance });
  assert.equal(phone(0.5).sources[0].gain, 1);
  assert.ok(Math.abs(phone(1).sources[0].gain - 0.5) < 1e-9);
  assert.ok(Math.abs(phone(2).roomGain - phone(0.5).roomGain) < 1e-12);
  // A speaker placed overhead keeps its height and its reflections.
  const raised = speakerScene('A', 44_100, { ...DEFAULT_SPEAKERS, left: { azimuth: 300, elevation: 45 } });
  assert.deepEqual([raised.sources[0].azimuth, raised.sources[0].elevation], [300, 45]);
  assert.equal(raised.sources.length, 6);
});

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { makeLoader } = require('./load.cjs');

function tonePeaks(bytes) {
  // Peak of each tone in a pair: 0.4 s tone, 0.35 s gap, 0.4 s tone at 48 kHz.
  const samples = new DataView(bytes.buffer, 44);
  const peak = (startFrame) => {
    let max = 0;
    for (let frame = startFrame; frame < startFrame + 19_200; frame++) {
      max = Math.max(max, Math.abs(samples.getInt16(frame * 4, true)));
    }
    return 20 * Math.log10(max / 32_767);
  };
  return [peak(0), peak(36_000)];
}

test('the test tone starts on the typical equal-loudness contour', () => {
  const load = makeLoader();
  const { getCalibrationSteps } = load('src/calibration.js');
  const { makeTonePair } = load('src/tonePair.js');
  const steps = getCalibrationSteps([63, 8_000]);
  const left63 = steps.find((step) => step.test.frequencyHz === 63 && step.test.channel === 'left');

  const [reference, tone] = tonePeaks(makeTonePair(left63, 0, false));
  assert.ok(Math.abs(reference - -40) < 0.1);
  assert.ok(Math.abs(tone - -14) < 0.1);

  // The largest offset plus the top of the staircase range still fits below full scale.
  const [loudest] = tonePeaks(makeTonePair(left63, 12, true));
  assert.ok(loudest < -1.5 && loudest > -2.5);

  const balance = steps.find((step) => step.reference.channel !== step.test.channel);
  assert.equal(balance.expectedDb, undefined);
});

test('a version 1 profile is converted to deviations from typical hearing', () => {
  const files = new Map();
  class File {
    constructor(_, name) { this.name = name; }
    get exists() { return files.has(this.name); }
    textSync() { return files.get(this.name); }
    writeSync(contents) { files.set(this.name, contents); }
  }
  const load = makeLoader({ 'expo-file-system': { File, Paths: { document: '/document' } } });
  const { loadProfile, saveProfile } = load('src/profileStorage.js');

  files.set('earbud-calibration-1.json', JSON.stringify({
    version: 1,
    revision: 1,
    profile: {
      selectedFrequencies: [8_000],
      // 500 Hz left, 500 Hz right, balance, then 8 kHz left in progress.
      results: [[4, 5], [-11, -11], [1.5, 1.5]],
      retestIndex: null,
      draft: {
        pass: {
          gainDb: 6, lastGainDb: null, lastDirection: 0, reversals: 0, reversalCenters: [], trials: 0,
          atLimit: 0, finished: false, estimateDb: null, testFirst: true,
        },
        estimates: [],
        lastAnswer: null,
      },
    },
  }));

  const stored = loadProfile();
  assert.equal(stored.warning, null);
  // 500 Hz has a typical offset of +2 dB. A deviation beyond the range is dropped.
  assert.deepEqual(stored.profile.results, [[2, 3], [null, null], [1.5, 1.5]]);
  assert.equal(stored.profile.draft, null);

  saveProfile(stored.profile, stored.revision);
  const reopened = loadProfile();
  assert.equal(reopened.revision, 2);
  assert.deepEqual(reopened.profile.results, stored.profile.results);
});

test('the shared curve lists each ear, their average and per-ear filters', () => {
  const { formatCurve } = makeLoader()('src/exportCurve.js');
  const text = formatCurve({
    left: [{ frequencyHz: 4_000, gainDb: -1 }, { frequencyHz: 500, gainDb: 3 }],
    right: [{ frequencyHz: 500, gainDb: 1 }],
    balanceDb: 1.5,
  });
  const lines = text.split('\n');
  assert.ok(lines.includes('Balance: right ear +1.5 dB relative to left'));
  assert.ok(lines.includes('500     +3.0    +1.0    +2.0'));
  assert.ok(lines.includes('4000    -1.0    -       -1.0'));
  assert.deepEqual(lines.slice(lines.indexOf('Channel: L')), [
    'Channel: L',
    'Preamp: -3.0 dB',
    'Filter 1: ON PK Fc 500 Hz Gain +3.0 dB Q 1.4',
    'Filter 2: ON PK Fc 4000 Hz Gain -1.0 dB Q 1.4',
    'Channel: R',
    'Preamp: +0.5 dB',
    'Filter 1: ON PK Fc 500 Hz Gain +1.0 dB Q 1.4',
  ]);
});

test('the system curve follows each ear and never boosts', () => {
  const { makeSystemCurve } = makeLoader()('src/musicEq.js');
  const curve = makeSystemCurve(
    { left: [{ frequencyHz: 500, gainDb: 4 }], right: [{ frequencyHz: 4_000, gainDb: -6 }], balanceDb: 2 },
    { strength: 50, bassDb: 0, trebleDb: 0, spatial: 'off' },
  );
  const bandNear = (frequencyHz) => curve.cutoffsHz.findIndex((cutoffHz) => cutoffHz >= frequencyHz);

  assert.equal(curve.cutoffsHz.length, 30);
  assert.equal(curve.cutoffsHz.at(-1), 20_000);
  assert.equal(Math.max(...curve.leftDb, ...curve.rightDb), 0);
  // Half strength: +2 dB at 500 Hz on the left, +1 dB balance and -3 dB at 4 kHz on the right.
  const shift = curve.headroomDb;
  assert.ok(Math.abs(shift - 2) < 0.3);
  assert.ok(Math.abs(curve.leftDb[bandNear(500)] - (2 - shift)) < 0.3);
  assert.ok(Math.abs(curve.leftDb[bandNear(1_000)] - -shift) < 0.3);
  assert.ok(Math.abs(curve.rightDb[bandNear(1_000)] - (1 - shift)) < 0.3);
  assert.ok(Math.abs(curve.rightDb[bandNear(4_000)] - (1 - 3 - shift)) < 0.4);
  assert.ok(Math.abs(curve.rightDb[bandNear(63)] - (1 - shift)) < 0.1);
});

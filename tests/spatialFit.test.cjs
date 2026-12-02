const assert = require('node:assert/strict');
const { test } = require('node:test');
const { makeLoader } = require('./load.cjs');

const {
  answerFit, fitSummary, FIT_TRIALS, HEAD_SIZES, isFrontBackMixUp, startFit, trialError, validSpatialFit,
} = makeLoader()('src/spatialFit.js');

// A repeatable stand-in for Math.random.
function seeded(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const facing = (azimuth, elevation = 0) => ({ azimuth, elevation });

test('errors are angles between directions and mix-ups are told apart from side errors', () => {
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} vs ${expected}`);
  close(trialError({ angle: 330, response: facing(-20) }), 10);
  close(trialError({ angle: 150, response: facing(-170) }), 40);
  close(trialError({ angle: 30, elevation: 30, response: facing(30, 10) }), 20);
  // Near the top, a large difference in azimuth is a small angle.
  assert.ok(trialError({ angle: 0, elevation: 80, response: facing(90, 80) }) < 15);
  assert.equal(trialError({ angle: 30, response: null }), 90);
  assert.equal(isFrontBackMixUp({ angle: 150, response: facing(35) }), true);
  assert.equal(isFrontBackMixUp({ angle: 30, response: facing(140, 20) }), true);
  assert.equal(isFrontBackMixUp({ angle: 30, response: facing(70) }), false);
  // Behind instead of in front, but also on the wrong side: not a simple mix-up.
  assert.equal(isFrontBackMixUp({ angle: 60, response: facing(-150) }), false);
});

test('the fit keeps the ears the listener points most accurately with', () => {
  const random = seeded(3);
  let state = startFit(random);
  assert.equal(state.queue.length, 24);
  let count = 0;
  while (!state.result) {
    const { ears, angle, elevation } = state.queue[0];
    assert.ok([-20, 0, 30].includes(elevation));
    // This listener ends up facing away from the sound with every ear set but pp15.
    state = answerFit(state, ears === 'pp15' ? facing(angle, elevation + 4) : facing(angle + 180, 0), random);
    count++;
  }
  assert.equal(count, FIT_TRIALS);
  assert.equal(count, 36);
  assert.deepEqual(state.result, { ears: 'pp15', headScale: 1, roomDb: 0, errorDegrees: 4, mixUps: 0, trials: 8 });
  assert.equal(validSpatialFit({ ...state.result, headScale: HEAD_SIZES[3].scale, roomDb: 5 }), true);
  assert.equal(fitSummary(state.result), 'Ears D · head size unchanged · off by 4° on average · 0 of 8 front/back mix-ups');
  assert.equal(fitSummary({ ...state.result, headScale: 1.1 }).includes('head size +10%'), true);
  assert.equal(validSpatialFit({ ...state.result, ears: 'nobody' }), false);
});

test('speakers are placed on a top view of the sphere and mirrored on request', () => {
  const { DEFAULT_SPEAKERS, describeSpeaker, fromPad, moveSpeaker, toPad, validSpeakers } = makeLoader()('src/speakerLayout.js');
  // Ear level is 90/130 of the way out; straight above is the centre; the rim is 40° down.
  const front = toPad({ azimuth: 0, elevation: 0 }, 130);
  assert.ok(Math.abs(front.x) < 1e-9 && Math.abs(front.y - -90) < 1e-9);
  assert.deepEqual(fromPad(90, 0, 130), { azimuth: 90, elevation: 0 });
  assert.deepEqual(fromPad(0, 0, 130), { azimuth: 0, elevation: 90 });
  assert.deepEqual(fromPad(-500, 0, 130), { azimuth: 270, elevation: -40 });
  const back = toPad({ azimuth: 135, elevation: 30 }, 130);
  assert.deepEqual(fromPad(back.x, back.y, 130), { azimuth: 135, elevation: 30 });

  const moved = moveSpeaker(DEFAULT_SPEAKERS, 'left', { azimuth: 300, elevation: 20 });
  assert.deepEqual(moved.right, { azimuth: 60, elevation: 20 });
  const apart = moveSpeaker({ ...DEFAULT_SPEAKERS, mirrored: false }, 'left', { azimuth: 300, elevation: 20 });
  assert.deepEqual(apart.right, DEFAULT_SPEAKERS.right);
  assert.equal(describeSpeaker(moved.left), '60° left, 20° up');
  assert.equal(describeSpeaker({ azimuth: 0, elevation: -10 }), 'straight ahead, 10° down');
  assert.equal(validSpeakers(moved), true);
  assert.equal(validSpeakers({ ...moved, distance: 9 }), false);
});

test('speakers placed at the phone sit straight ahead where the nose points', () => {
  const { moveSpeaker, speakersAtPhone, validSpeakers } = makeLoader()('src/speakerLayout.js');
  const placed = speakersAtPhone(-23.4);
  assert.deepEqual(placed.left, { azimuth: 350, elevation: -25 });
  assert.deepEqual(placed.right, { azimuth: 10, elevation: -25 });
  assert.equal(placed.atPhone, true);
  assert.equal(validSpeakers(placed), true);
  // Looking further down than the ear data reaches stops at its lowest ring.
  assert.equal(speakersAtPhone(-70).left.elevation, -40);
  assert.equal(validSpeakers({ ...placed, atPhone: 'yes' }), false);
  // Dragging either speaker takes the other along, 20° beside it.
  const dragged = moveSpeaker(placed, 'left', { azimuth: 355, elevation: -10 });
  assert.deepEqual(dragged.left, { azimuth: 355, elevation: -10 });
  assert.deepEqual(dragged.right, { azimuth: 15, elevation: -10 });
  assert.deepEqual(moveSpeaker(dragged, 'right', dragged.right), dragged);
  assert.equal(dragged.atPhone, true);
});

test('signal readings are summed up and judged for whether places can be told apart', () => {
  const { separation, signalReport, summarize } = makeLoader()('src/signalTest.js');
  assert.equal(summarize([]), null);
  assert.deepEqual(summarize([-50, -54]), { count: 2, mean: -52, spread: 2 });
  const steady = (mean) => summarize([mean - 1, mean + 1, mean - 1, mean + 1, mean]);
  assert.equal(separation([steady(-45), steady(-55), null]), 'incomplete');
  assert.equal(separation([steady(-45), steady(-55), summarize([-70, -70])]), 'incomplete');
  assert.equal(separation([steady(-45), steady(-55), steady(-70)]), 'clear');
  // A farther place that is not weaker by more than the readings vary cannot be told apart.
  assert.equal(separation([steady(-45), steady(-46), steady(-70)]), 'overlap');
  assert.equal(separation([steady(-55), steady(-45), steady(-70)]), 'overlap');
  const report = signalReport('WF-1000XM6', 'connected', { hand: { link: [-50, -54], scan: [], sony: [-60], pair: [] } }, { sony: 2, pair: 0 });
  assert.match(report, /Devices heard: Sony 2, Pairing 0/);
  assert.match(report, /In my hand\n  Link: -52\.0 dBm, varies ±2\.0 \(2 readings\)\n  By name: no readings\n  Sony: -60\.0 dBm/);
  assert.match(report, /Link: incomplete\. By name: incomplete\. Sony: incomplete\. Pairing: incomplete\.$/);
  assert.match(report, /Across the room\n  not recorded/);
});

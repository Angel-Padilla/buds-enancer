const MAX_GAIN_DB = 12;
const MAX_TRIALS = 24;
const FINE_REVERSALS = 4;
const STEP_SIZES_DB = [4, 2, 1];
const CONFIRMATION_STEP_DB = 2;

export function beginPass(startingGainDb) {
  return {
    gainDb: startingGainDb,
    lastGainDb: null,
    lastDirection: 0,
    reversals: 0,
    reversalCenters: [],
    trials: 0,
    atLimit: 0,
    finished: false,
    estimateDb: null,
    testFirst: Math.random() < 0.5,
  };
}

export function answerPair(pass, testWasLouder) {
  if (pass.equalCandidate) return confirmEqualMatch(pass, testWasLouder);
  if (testWasLouder === null) return startEqualCheck(pass);

  const direction = testWasLouder ? -1 : 1;
  const reversed = pass.lastDirection !== 0 && direction !== pass.lastDirection;
  const reversalCenters = reversed && pass.reversals >= 2
    ? [...pass.reversalCenters, (pass.gainDb + pass.lastGainDb) / 2]
    : pass.reversalCenters;
  const reversals = pass.reversals + Number(reversed);
  const stepDb = STEP_SIZES_DB[Math.min(reversals, STEP_SIZES_DB.length - 1)];
  const gainDb = Math.max(-MAX_GAIN_DB, Math.min(MAX_GAIN_DB, pass.gainDb + direction * stepDb));
  const atLimit = gainDb === pass.gainDb ? pass.atLimit + 1 : 0;
  const trials = pass.trials + 1;
  const matched = reversalCenters.length === FINE_REVERSALS;

  return {
    gainDb,
    lastGainDb: pass.gainDb,
    lastDirection: direction,
    reversals,
    reversalCenters,
    trials,
    atLimit,
    finished: matched || trials === MAX_TRIALS || atLimit === 2,
    estimateDb: matched
      ? reversalCenters.reduce((sum, center) => sum + center, 0) / FINE_REVERSALS
      : null,
    testFirst: Math.random() < 0.5,
  };
}

function startEqualCheck(pass) {
  const centerDb = pass.gainDb;
  const remainingGains = [
    Math.max(-MAX_GAIN_DB, centerDb - CONFIRMATION_STEP_DB),
    Math.min(MAX_GAIN_DB, centerDb + CONFIRMATION_STEP_DB),
  ].filter((gain) => gain !== centerDb);
  if (Math.random() < 0.5) remainingGains.reverse();
  const trials = pass.trials + 1;

  if (trials + 1 + remainingGains.length > MAX_TRIALS) {
    return { ...pass, trials, finished: true, estimateDb: null };
  }

  return {
    ...pass,
    trials,
    testFirst: !pass.testFirst,
    equalCandidate: { centerDb, remainingGains },
  };
}

function confirmEqualMatch(pass, testWasLouder) {
  const { centerDb, remainingGains } = pass.equalCandidate;
  // At the center, both playback orders must sound equal. The nearby trials
  // can sound equal or trend in the expected direction.
  if (testWasLouder !== null && (pass.gainDb === centerDb || testWasLouder !== (pass.gainDb > centerDb))) {
    return answerPair({ ...pass, gainDb: centerDb, equalCandidate: null }, testWasLouder);
  }
  const trials = pass.trials + 1;
  if (remainingGains.length === 0) {
    return { ...pass, gainDb: centerDb, trials, equalCandidate: null, finished: true, estimateDb: centerDb };
  }
  const [gainDb, ...nextGains] = remainingGains;
  return {
    ...pass,
    gainDb,
    trials,
    testFirst: Math.random() < 0.5,
    equalCandidate: { centerDb, remainingGains: nextGains },
  };
}

import { File, Paths } from 'expo-file-system';
import { additionalBands, getCalibrationSteps } from './calibration';
import { validEarChecks } from './earCheck';
import { validListeningSettings } from './listeningSettings';
import { validSpatialScores } from './spatialCheck';
import { validSpatialFit } from './spatialFit';
import { validSpeakers } from './speakerLayout';

// Version 1 stored raw matches against 1 kHz. Version 2 stores the deviation
// from the typical equal-loudness contour.
const VERSION = 2;
const STORAGE_SLOTS = 2;
const MAX_GAIN_DB = 12;
const AVAILABLE_FREQUENCIES = new Set(additionalBands.map((band) => band.frequencyHz));

export function emptyProfile() {
  return { selectedFrequencies: [], results: [], retestIndex: null, draft: null };
}

export function loadProfile() {
  let latest = null;
  let unreadable = false;
  for (let slot = 0; slot < STORAGE_SLOTS; slot++) {
    try {
      const file = profileFile(slot);
      if (!file.exists) continue;

      const snapshot = JSON.parse(file.textSync());
      if (!isSnapshot(snapshot) || snapshot.revision % STORAGE_SLOTS !== slot) {
        unreadable = true;
        continue;
      }
      if (!latest || snapshot.revision > latest.revision) latest = snapshot;
    } catch {
      unreadable = true;
    }
  }

  return {
    profile: latest ? currentProfile(latest) : emptyProfile(),
    revision: latest?.revision ?? 0,
    warning: unreadable
      ? (latest ? 'Opened the last readable calibration.' : 'The saved calibration could not be read.')
      : null,
  };
}

export function saveProfile(profile, previousRevision) {
  const revision = previousRevision + 1;
  // Write into the older slot so an interrupted write leaves the latest save intact.
  profileFile(revision % STORAGE_SLOTS).writeSync(JSON.stringify({ version: VERSION, revision, profile }));
  return revision;
}

function currentProfile({ version, profile }) {
  if (version === VERSION) return profile;

  const steps = getCalibrationSteps(profile.selectedFrequencies);
  const results = profile.results.map((estimates, index) => estimates.map((estimate) => {
    if (estimate === null) return null;
    const deviation = estimate - (steps[index].expectedDb ?? 0);
    return Math.abs(deviation) <= MAX_GAIN_DB ? deviation : null;
  }));
  // A pass in progress was running at raw gains, so it restarts.
  return { ...profile, results, draft: null };
}

function profileFile(slot) {
  return new File(Paths.document, `earbud-calibration-${slot}.json`);
}

function isSnapshot(snapshot) {
  if (![1, VERSION].includes(snapshot?.version) || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 1) {
    return false;
  }

  const profile = snapshot.profile;
  if (!profile) return false;
  if (profile.listening !== undefined && !validListeningSettings(profile.listening)) return false;
  if (profile.earChecks !== undefined && !validEarChecks(profile.earChecks)) return false;
  if (profile.earChecksWithUnsure !== undefined && !validEarChecks(profile.earChecksWithUnsure)) return false;
  if (profile.spatialScores !== undefined && !validSpatialScores(profile.spatialScores)) return false;
  if (profile.spatialFit !== undefined && !validSpatialFit(profile.spatialFit)) return false;
  if (profile.speakers !== undefined && !validSpeakers(profile.speakers)) return false;
  const { selectedFrequencies, results, retestIndex, draft } = profile;
  if (!Array.isArray(selectedFrequencies) || new Set(selectedFrequencies).size !== selectedFrequencies.length
    || !selectedFrequencies.every((frequency) => AVAILABLE_FREQUENCIES.has(frequency))) return false;

  const stepCount = getCalibrationSteps(selectedFrequencies).length;
  if (!Array.isArray(results) || results.length > stepCount || !results.every((estimates) => isEstimates(estimates, 2, 2))) {
    return false;
  }
  if (retestIndex !== null && (!Number.isInteger(retestIndex) || retestIndex < 0 || retestIndex >= results.length
    || results.length !== stepCount)) return false;

  if (draft === null) return true;
  if (results.length === stepCount && retestIndex === null) return false;
  return isTrial(draft, 2) && (draft.lastAnswer === null || isTrial(draft.lastAnswer, 1));
}

function isTrial(trial, maxEstimates) {
  if (!trial || !isEstimates(trial.estimates, 0, maxEstimates)) return false;
  const { pass } = trial;
  return Boolean(pass && Number.isInteger(pass.gainDb) && isEstimate(pass.gainDb)
    && isEstimate(pass.lastGainDb) && [-1, 0, 1].includes(pass.lastDirection)
    && isIntegerInRange(pass.reversals, 0, 24) && isIntegerInRange(pass.trials, 0, 24)
    && isIntegerInRange(pass.atLimit, 0, 2)
    && Array.isArray(pass.reversalCenters) && pass.reversalCenters.length <= 4
    && pass.reversalCenters.every((center) => center !== null && isEstimate(center))
    && typeof pass.finished === 'boolean' && isEstimate(pass.estimateDb)
    && typeof pass.testFirst === 'boolean' && validEqualCandidate(pass.equalCandidate));
}

function validEqualCandidate(candidate) {
  if (candidate == null) return true;
  return Number.isInteger(candidate.centerDb) && isEstimate(candidate.centerDb)
    && Array.isArray(candidate.remainingGains) && candidate.remainingGains.length <= 2
    && candidate.remainingGains.every((gain) => Number.isInteger(gain) && isEstimate(gain));
}

function isEstimates(estimates, min, max) {
  return Array.isArray(estimates) && isIntegerInRange(estimates.length, min, max) && estimates.every(isEstimate);
}

function isEstimate(value) {
  return value === null || (Number.isFinite(value) && Math.abs(value) <= MAX_GAIN_DB);
}

function isIntegerInRange(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

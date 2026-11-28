import { createStereoPcm16Wave } from './wav';

const SAMPLE_RATE = 48_000;
// Leaves room for the largest equal-loudness offset plus the full staircase range.
const REFERENCE_DBFS = -40;
const TONE_FRAMES = SAMPLE_RATE * 0.4;
const GAP_FRAMES = SAMPLE_RATE * 0.35;
const FADE_FRAMES = SAMPLE_RATE * 0.025;
const FRAME_BYTES = 4;

export function makeTonePair({ reference, test, expectedDb = 0 }, gainDb, testFirst) {
  const { bytes, samples } = createStereoPcm16Wave(SAMPLE_RATE, 2 * TONE_FRAMES + GAP_FRAMES);
  const secondStart = TONE_FRAMES + GAP_FRAMES;
  writeTone(samples, testFirst ? 0 : secondStart, test, REFERENCE_DBFS + expectedDb + gainDb);
  writeTone(samples, testFirst ? secondStart : 0, reference, REFERENCE_DBFS);
  return bytes;
}

export function makeDetectionPair(test, levelDbfs, testFirst) {
  const intervalFrames = SAMPLE_RATE * 0.85;
  const onsetFrames = SAMPLE_RATE * 0.35;
  const cue = { frequencyHz: 1_500, channel: test.channel };
  const { bytes, samples } = createStereoPcm16Wave(SAMPLE_RATE, intervalFrames * 2);
  for (const start of [0, intervalFrames]) {
    writeTone(samples, start, cue, -26, SAMPLE_RATE * 0.07, SAMPLE_RATE * 0.015);
  }
  writeTone(samples, (testFirst ? 0 : intervalFrames) + onsetFrames, test, levelDbfs, SAMPLE_RATE * 0.3);
  return bytes;
}

function writeTone(wave, start, { frequencyHz, channel }, peakDbfs, frames = TONE_FRAMES, fadeFrames = FADE_FRAMES) {
  const peak = 32_767 * 10 ** (peakDbfs / 20);
  const phaseStep = 2 * Math.PI * frequencyHz / SAMPLE_RATE;
  const channelOffset = channel === 'right' ? 2 : 0;
  for (let frame = 0; frame < frames; frame++) {
    const distanceFromEdge = Math.min(frame, frames - 1 - frame);
    const fade = distanceFromEdge >= fadeFrames
      ? 1
      : 0.5 - 0.5 * Math.cos(Math.PI * distanceFromEdge / fadeFrames);
    const sample = Math.round(peak * fade * Math.sin(phaseStep * frame));
    wave.setInt16((start + frame) * FRAME_BYTES + channelOffset, sample, true);
  }
}

package com.kerans.earbudcalibration;

final class TonePair {
    static final int SAMPLE_RATE = 48_000;
    static final int REFERENCE_HZ = 1_000;
    static final int TEST_HZ = 500;
    private static final double REFERENCE_DBFS = -30;
    private static final int TONE_FRAMES = SAMPLE_RATE * 400 / 1_000;
    private static final int GAP_FRAMES = SAMPLE_RATE * 350 / 1_000;
    private static final int FADE_FRAMES = SAMPLE_RATE * 25 / 1_000;
    private static final int CHANNELS = 2;

    static short[] create(int testGainDb, boolean testFirst) {
        short[] samples = new short[(2 * TONE_FRAMES + GAP_FRAMES) * CHANNELS];
        int secondStart = TONE_FRAMES + GAP_FRAMES;
        writeLeftTone(samples, testFirst ? 0 : secondStart, TEST_HZ, REFERENCE_DBFS + testGainDb);
        writeLeftTone(samples, testFirst ? secondStart : 0, REFERENCE_HZ, REFERENCE_DBFS);
        return samples;
    }

    private static void writeLeftTone(short[] samples, int start, int frequency, double peakDbfs) {
        double peak = Short.MAX_VALUE * Math.pow(10, peakDbfs / 20);
        double phaseStep = 2 * Math.PI * frequency / SAMPLE_RATE;
        for (int frame = 0; frame < TONE_FRAMES; frame++) {
            int distanceFromEdge = Math.min(frame, TONE_FRAMES - 1 - frame);
            double fade = distanceFromEdge >= FADE_FRAMES
                    ? 1
                    : 0.5 - 0.5 * Math.cos(Math.PI * distanceFromEdge / FADE_FRAMES);
            samples[(start + frame) * CHANNELS] =
                    (short) Math.round(peak * fade * Math.sin(phaseStep * frame));
        }
    }
}

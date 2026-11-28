package com.kerans.earbudcalibration;

final class LoudnessMatch {
    static final int MAX_TRIALS = 24;
    private static final int LIMIT_DB = 12;
    private static final int FINE_REVERSALS = 4;

    private final int[] fineReversalCentersTwiceDb = new int[FINE_REVERSALS];
    private int gainDb;
    private int lastGainDb;
    private int lastDirection;
    private int reversals;
    private int fineReversals;
    private int trials;
    private int atLimit;
    private boolean finished;

    LoudnessMatch(int startingGainDb) {
        gainDb = startingGainDb;
    }

    int gainDb() {
        return gainDb;
    }

    int trial() {
        return trials + 1;
    }

    void answer(boolean testWasLouder) {
        int direction = testWasLouder ? -1 : 1;
        boolean reversed = lastDirection != 0 && direction != lastDirection;
        if (reversed) {
            if (reversals >= 2) {
                // The two trials around a reversal bracket the match.
                fineReversalCentersTwiceDb[fineReversals++] = gainDb + lastGainDb;
            }
            reversals++;
        }

        int stepDb = switch (reversals) {
            case 0 -> 4;
            case 1 -> 2;
            default -> 1;
        };
        int nextGainDb = Math.max(-LIMIT_DB, Math.min(LIMIT_DB, gainDb + direction * stepDb));
        atLimit = nextGainDb == gainDb ? atLimit + 1 : 0;
        lastDirection = direction;
        lastGainDb = gainDb;
        gainDb = nextGainDb;
        trials++;
        finished = fineReversals == FINE_REVERSALS || trials == MAX_TRIALS || atLimit == 2;
    }

    boolean isFinished() {
        return finished;
    }

    Double estimateDb() {
        if (fineReversals < FINE_REVERSALS) {
            return null;
        }
        int sum = 0;
        for (int centerTwiceDb : fineReversalCentersTwiceDb) {
            sum += centerTwiceDb;
        }
        return sum / (2.0 * FINE_REVERSALS);
    }
}

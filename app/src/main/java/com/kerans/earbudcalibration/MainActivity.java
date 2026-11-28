package com.kerans.earbudcalibration;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.Locale;
import java.util.Random;

public final class MainActivity extends Activity {
    private static final int BACKGROUND = 0xFF101916;
    private static final int SURFACE = 0xFF1B2A24;
    private static final int INK = 0xFFF1F7F2;
    private static final int MUTED = 0xFFB1C6BC;
    private static final int ACCENT = 0xFFBCF2B4;

    private final Random random = new Random();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final AudioAttributes audioAttributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build();

    private TextView progress;
    private TextView status;
    private Button play;
    private Button first;
    private Button second;
    private Button restart;

    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private AudioTrack track;
    private final Runnable playbackTimeout = () -> interruptPlayback("Playback timed out. Replay the pair.");

    private LoudnessMatch match;
    private boolean testFirst;
    private boolean readyToAnswer;
    private int pass;
    private int startingVolume;
    private Double firstEstimate;
    private String message;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        audioManager = getSystemService(AudioManager.class);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        buildScreen();
        resetTest();
    }

    private void buildScreen() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
        } else {
            getWindow().setStatusBarColor(BACKGROUND);
            getWindow().setNavigationBarColor(BACKGROUND);
        }

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(BACKGROUND);
        if (Build.VERSION.SDK_INT >= 30) {
            scroll.setOnApplyWindowInsetsListener((view, insets) -> {
                var bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            });
        }

        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setPadding(dp(24), dp(34), dp(24), dp(20));
        scroll.addView(column);

        add(column, label("Loudness match", 36, INK, true), 0);
        add(column, label("Left ear  ·  500 Hz and 1 kHz", 16, ACCENT, true), 6);
        add(column, label("Wear both earbuds and turn off mono audio in Android. "
                + "Start at a low media volume. If you need to adjust it, restart the test.", 15, MUTED, false), 18);

        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(18), dp(18), dp(18), dp(18));
        panel.setBackground(shape(SURFACE, 22));
        add(column, panel, 24);

        progress = label("", 14, ACCENT, true);
        add(panel, progress, 0);
        status = label("", 17, INK, false);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        add(panel, status, 8);

        play = action(ACCENT, BACKGROUND);
        play.setOnClickListener(view -> playPair());
        add(panel, play, 18);

        first = action(BACKGROUND, INK);
        first.setText(R.string.first_louder);
        first.setOnClickListener(view -> answer(true));
        add(panel, first, 10);

        second = action(BACKGROUND, INK);
        second.setText(R.string.second_louder);
        second.setOnClickListener(view -> answer(false));
        add(panel, second, 8);

        restart = action(BACKGROUND, MUTED);
        restart.setOnClickListener(view -> resetTest());
        add(column, restart, 12);
        setContentView(scroll);
    }

    private void resetTest() {
        stopPlayback();
        startingVolume = -1;
        firstEstimate = null;
        pass = 1;
        beginPass(-6, "Play the pair, then choose which tone sounded louder.");
    }

    private void beginPass(int startingGainDb, String instruction) {
        match = new LoudnessMatch(startingGainDb);
        testFirst = random.nextBoolean();
        readyToAnswer = false;
        message = instruction;
        render();
    }

    private boolean checkVolume() {
        int volume = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
        if (startingVolume != -1 && volume != startingVolume) {
            finish("Media volume changed. Restart to compare both passes at the same volume.");
            return false;
        }
        if (volume <= audioManager.getStreamMinVolume(AudioManager.STREAM_MUSIC)) {
            message = "Raise media volume slightly, then play the pair.";
            render();
            return false;
        }
        startingVolume = volume;
        return true;
    }

    private void playPair() {
        if (match == null || track != null || !checkVolume()) {
            return;
        }
        readyToAnswer = false;
        focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(audioAttributes)
                .setOnAudioFocusChangeListener(change -> {
                    if (change < 0 && track != null) {
                        interruptPlayback("Playback was interrupted. Replay the pair when you're ready.");
                    }
                }, handler)
                .build();

        try {
            if (audioManager.requestAudioFocus(focusRequest) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                interruptPlayback("Audio is busy. Try playing the pair again.");
                return;
            }

            short[] samples = TonePair.create(match.gainDb(), testFirst);
            track = new AudioTrack.Builder()
                    .setAudioAttributes(audioAttributes)
                    .setAudioFormat(new AudioFormat.Builder()
                            .setSampleRate(TonePair.SAMPLE_RATE)
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
                            .build())
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .setBufferSizeInBytes(samples.length * Short.BYTES)
                    .build();

            if (track.write(samples, 0, samples.length) != samples.length) {
                interruptPlayback("Could not load the tones. Try playing the pair again.");
                return;
            }
            track.setPlaybackPositionUpdateListener(new AudioTrack.OnPlaybackPositionUpdateListener() {
                @Override
                public void onMarkerReached(AudioTrack completedTrack) {
                    if (completedTrack == track) {
                        stopPlayback();
                        readyToAnswer = true;
                        message = "Which tone sounded louder?";
                        render();
                    }
                }

                @Override
                public void onPeriodicNotification(AudioTrack ignored) {
                }
            }, handler);
            if (track.setNotificationMarkerPosition(samples.length / 2 - 1) != AudioTrack.SUCCESS) {
                interruptPlayback("Could not start the tones. Try playing the pair again.");
                return;
            }
            track.play();
            handler.postDelayed(playbackTimeout, 5_000);
            message = "Listen to both tones.";
            render();
        } catch (IllegalStateException | IllegalArgumentException exception) {
            interruptPlayback("Audio playback failed. Try playing the pair again.");
        }
    }

    private void answer(boolean firstWasLouder) {
        if (!readyToAnswer || !checkVolume()) {
            return;
        }
        readyToAnswer = false;
        match.answer(firstWasLouder == testFirst);
        if (!match.isFinished()) {
            testFirst = random.nextBoolean();
            message = "Play the next pair.";
            render();
            return;
        }

        Double estimate = match.estimateDb();
        if (pass == 1) {
            firstEstimate = estimate;
            pass = 2;
            beginPass(6, "Second pass. Compare each pair the same way.");
            return;
        }

        String result = "Pass 1   " + formatEstimate(firstEstimate)
                + "\nPass 2   " + formatEstimate(estimate);
        if (firstEstimate != null && estimate != null) {
            double difference = Math.abs(firstEstimate - estimate);
            result += String.format(Locale.getDefault(), "\n\nThe estimates differ by %.1f dB.", difference);
        }
        finish(result);
    }

    private String formatEstimate(Double estimate) {
        return estimate == null
                ? "No stable match in range"
                : String.format(Locale.getDefault(), "%+.1f dB at 500 Hz", estimate);
    }

    private void finish(String result) {
        match = null;
        readyToAnswer = false;
        message = result;
        render();
    }

    private void render() {
        progress.setText(match == null ? "Result" : "Pass " + pass + " of 2  ·  Pair " + match.trial());
        boolean testing = match != null;
        status.setMinLines(testing ? 2 : 1);
        status.setText(message);
        play.setVisibility(testing ? View.VISIBLE : View.GONE);
        first.setVisibility(testing ? View.VISIBLE : View.GONE);
        second.setVisibility(testing ? View.VISIBLE : View.GONE);
        play.setText(track != null ? "Playing…" : readyToAnswer ? "Replay pair" : "Play pair");
        setEnabled(play, track == null);
        setEnabled(first, readyToAnswer);
        setEnabled(second, readyToAnswer);
        restart.setText(testing ? "Restart test" : "Run again");
    }

    private void interruptPlayback(String reason) {
        stopPlayback();
        readyToAnswer = false;
        message = reason;
        render();
    }

    private void stopPlayback() {
        handler.removeCallbacks(playbackTimeout);
        if (track != null) {
            track.setPlaybackPositionUpdateListener(null);
            track.release();
            track = null;
        }
        if (focusRequest != null) {
            audioManager.abandonAudioFocusRequest(focusRequest);
            focusRequest = null;
        }
    }

    @Override
    protected void onPause() {
        if (track != null || readyToAnswer) {
            interruptPlayback("Replay the pair when you're ready.");
        }
        super.onPause();
    }

    private TextView label(String text, int sizeSp, int color, boolean bold) {
        TextView label = new TextView(this);
        label.setText(text);
        label.setTextSize(sizeSp);
        label.setTextColor(color);
        label.setLineSpacing(dp(3), 1);
        if (bold) {
            label.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        }
        return label;
    }

    private Button action(int fill, int ink) {
        Button button = new Button(this);
        button.setAllCaps(false);
        button.setTextSize(16);
        button.setTextColor(ink);
        button.setStateListAnimator(null);
        button.setMinHeight(dp(48));
        button.setBackground(new RippleDrawable(ColorStateList.valueOf(0x55778F81), shape(fill, 12), null));
        return button;
    }

    private GradientDrawable shape(int color, int radiusDp) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(radiusDp));
        return shape;
    }

    private void add(LinearLayout parent, View child, int marginTopDp) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = dp(marginTopDp);
        parent.addView(child, params);
    }

    private void setEnabled(Button button, boolean enabled) {
        button.setEnabled(enabled);
        button.setAlpha(enabled ? 1 : 0.55f);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}

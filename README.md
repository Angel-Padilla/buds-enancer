# Buds Enhancer

An Android app that fits wireless earbuds to the person wearing them. It was built around a pair of Sony WF-1000XM6, but nothing in it is Sony-specific except the head tracking notes below.

It does three things:

1. **Per-ear equalizer finder.** Finds, for each ear separately, how far your hearing of each frequency band is from typical, and turns that into a correction curve. An equalizer applied on top of it then starts from *your* flat, not the earbuds' flat.
2. **Ear check.** An informative test of the quietest tone each ear detects at a few frequencies.
3. **Spatial sound.** Chooses the measured ear shape, head size and room that let you locate sounds best, and uses them to play music through virtual speakers that stay in place when you move your head.

## What is in the app

| Screen | What it does |
|---|---|
| Calibration | Loudness matching against 1 kHz, per ear and per band, in two passes. Results are stored as the deviation from the ISO 226 equal-loudness contour, so 0 dB means typical hearing. |
| Results | Per-band results, sharing the curve as text (including Equalizer APO filter lines), and "Correct all audio": a per-ear equalizer applied to every app on the phone. |
| Compare on a track | A 20-second A/B of a WAV file with and without the correction. |
| Ear check | Detection thresholds per ear with a two-interval test. |
| Spatial check | Sixteen sounds from four directions with two ear sets; choose where each came from. |
| Fit spatial sound | 36 sounds placed around, above and below you. You turn and tilt your head to face each one. Picks the best of six measured ear sets, then you choose head size and room by ear. Needs head tracking. |
| Distance check | Eight pairs of equally loud sounds, one near and one far; choose the nearer. |
| Listen | Plays a music file through two virtual speakers in a simulated room, using your fit. The speakers are placed by dragging them on a top view of the sphere around you, and can be moved while the music plays. With head tracking they stay put when you turn, nod or tilt. Looking at the phone and tapping puts the sound at the phone, where it then turns with the phone and gets quieter the farther away it is set. A signal test shows how strongly the phone receives the earbuds. |

Every test continues to the next sound by itself after each answer and has a pause button.

## How the spatial sound works

- **Ears.** Sound is filtered with head-related impulse responses measured on a dummy head and on real people, covering every direction from 40° below to straight above.
- **Room.** A source is placed in a simulated room with a reflection off each wall, the floor and the ceiling, plus a diffuse echo. Without a room, headphone sound stays inside the head.
- **Distance.** Nearer sources are louder with less room in them; farther ones are quieter and more reverberant.
- **Head tracking.** The earbuds report head orientation. The player re-aims every source and reflection about 170 times a second, so they stay fixed in the room.

## Running it

Requirements: Node 20+, Android SDK, and a phone with USB debugging (Android 13+ for head tracking).

```bash
npm install
npm test
npm run android:build -- --device
```

`npm start` runs in Expo Go, where calibration, the ear check and the fixed-head spatial check work. The system-wide equalizer, head tracking and Listen need the installed build, because they use native code in `modules/`.

### Head tracking

Android only lets its own spatial audio read a head tracker. A test switch in the sensor service lifts that until the phone restarts:

```bash
adb -d shell cmd sensorservice unrestrict-ht
```

Also turn on spatial audio with head tracking for the earbuds in the phone's Bluetooth settings. Checked on a Pixel 8 Pro with Android 17, where the WF-1000XM6 appear as a `head_tracker` sensor at 25 Hz.

## Limits

- **Other apps' audio.** The per-ear correction can apply to every app. Virtual speakers and head tracking only work for files played in Listen; Android does not let one app reprocess another app's audio.
- **The phone's place is not measured.** The earbuds have no way to find the phone. Sound from the phone is placed where you are looking when you tap, at a distance you choose; tap again after moving the phone.
- **Listen is basic.** Play and stop, no pause or seek, and playback stops when the app is left.
- **Height.** It depends more than anything else on your own ear shape, so it is the weakest of the three dimensions with someone else's ears.
- **Earbud microphones.** The original idea of measuring your ears with the earbuds' ambient microphones is not possible: over Bluetooth the phone only gets one processed mono voice stream, and Sony publishes no API for the microphones.
- **Sony's own equalizer** runs inside the earbuds, after this app's correction. Calibrate with it off, or leave it unchanged afterwards.

## Planned

- Pause, seek and background playback in Listen.
- Using the fitted ears in "Compare on a track".

## Data and credits

- KEMAR dummy-head impulse responses by Bill Gardner and Keith Martin, MIT Media Laboratory, 1994. <https://sound.media.mit.edu/resources/KEMAR.html>
- HUTUBS HRTF database, Fabian Brinkmann and others, TU Berlin, 2019, CC BY 4.0. Four subjects are included, converted to the app's grid. <https://sofacoustics.org/data/database/hutubs/>

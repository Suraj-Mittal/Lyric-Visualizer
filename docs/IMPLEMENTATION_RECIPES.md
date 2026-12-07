# Lyric Visualizer - Implementation Recipes

This guide is the practical companion to DEVELOPMENT_HANDOVER.md.
Use it when you want to change behavior quickly and safely.

## How To Use This Document

1. Pick the feature area you want to modify.
2. Apply the minimal change in the listed file(s).
3. Run the validation checklist under that section.
4. If visual timing is involved, test with at least one slow and one fast song.

---

## 1) Add A New Mood End To End

Goal:
Add a new mood label and make it flow from Python classification into frontend visuals.

Files to edit:
- src/mood/MoodMapper.js
- python/services/mood_classifier.py
- src/scene/MoodBackground.js
- src/typography/TypographyManager.js

Steps:
1. Add the mood profile in python/services/mood_classifier.py.
- Add an entry in MOOD_PROFILES with ranges for energy, bpm, brightness, contrast, and optional key preference.

2. Add frontend mood mapping in src/mood/MoodMapper.js.
- Add config for fontWeight, entryAnimation, exitAnimation, particleBehavior, textScale, animationSpeed.

3. Add Three.js background behavior in src/scene/MoodBackground.js.
- Add mood config for count, spread, radiusMin/radiusMax, drift, pulse.

4. Add camera/layout tone in src/typography/TypographyManager.js.
- Add mood layout in LINE_LAYOUTS.
- Add camera preset in CAMERA_PRESETS.
- Add mood mapping to template in MOOD_TEMPLATE.

Validation:
1. Confirm analyzer output includes new mood in mood_timeline.
2. Confirm mood badge updates to new mood.
3. Confirm background motion differs from existing moods.
4. Confirm typography entry/exit and camera movement feel distinct.

Risk to avoid:
- Introducing a mood in frontend only without classifier support can leave it unreachable.

---

## 2) Improve Lyric Timing Accuracy

Goal:
Make displayed lyric lines align better with music phrasing.

Files to edit:
- python/services/lyrics_extractor.py
- python/analyzer.py
- src/audio/SyncEngine.js

Steps:
1. Improve timestamp extraction in python/services/lyrics_extractor.py.
- Prioritize synced formats (SYLT or LRC) when available.
- Keep plain-text fallback only when no timing source exists.

2. Refine fallback timestamp generation in python/analyzer.py.
- Update _generate_lyric_timestamps so unsynced lines are distributed with better pacing.
- Optional strategy: use segment-level energy transitions to bias line boundaries.

3. Ensure sync reset remains correct in src/audio/SyncEngine.js and main flow.
- Keep reset on seek and new track.

Validation:
1. Seek to mid-song and verify lyric jump is correct immediately.
2. Confirm no repeated flicker around line boundaries.
3. Compare at least one LRC-tagged and one plain-tagged file.

Risk to avoid:
- Changing only fallback logic while ignoring synced parsers can regress files with good embedded timing.

---

## 3) Tune Camera Movement In 3D Typography

Goal:
Change cinematic feel without breaking readability.

Files to edit:
- src/typography/TypographyManager.js

Primary knobs:
- CAMERA_FOLLOW_STRENGTH
- FOCUS_FOLLOW_STRENGTH
- MIN_SENTENCE_SPACING
- CAMERA_PRESETS
- LINE_LAYOUTS
- PATH_DIRECTIONS

Recommended workflow:
1. Start with CAMERA_FOLLOW_STRENGTH and FOCUS_FOLLOW_STRENGTH.
- Lower values give smoother, slower chase.
- Higher values make camera more reactive and snappy.

2. Adjust MIN_SENTENCE_SPACING.
- Increase if sentences feel crowded in space.
- Decrease if transitions feel too jumpy.

3. Tune per-mood camera presets in CAMERA_PRESETS.
- Keep z value conservative first, then tune x/y tilt.

4. Tune path diversity in PATH_DIRECTIONS.
- Add or adjust vectors to change traversal style.

Validation:
1. Confirm text remains legible throughout line lifetime.
2. Confirm camera does not clip through line meshes.
3. Confirm no sudden whip movement on short lines.

Risk to avoid:
- Aggressive camera z movement combined with long text can reduce readability.

---

## 4) Modify Three.js Background Reactivity

Goal:
Change how visuals react to beat and mood intensity.

Files to edit:
- src/scene/MoodBackground.js
- src/main.js

Steps:
1. Adjust beat trigger threshold in src/main.js.
- Bass average threshold currently triggers pulse.
- Lower threshold increases sensitivity.

2. Adjust mood pulse and drift ranges in src/scene/MoodBackground.js.
- pulse affects size/intensity reaction.
- drift affects motion speed and liveliness.

3. Adjust smoothing rate in update blend logic.
- Faster blend gives quick mood adaptation.
- Slower blend gives gradual atmospheric transitions.

Validation:
1. Test with low-bass and high-bass songs.
2. Ensure no strobing or unstable flicker.
3. Confirm CPU/GPU usage remains stable.

Risk to avoid:
- Over-reactive thresholds can produce visual noise and fatigue.

---

## 5) Add Or Replace Lyric Animation Templates

Goal:
Create a new visual motion language for lyric entry/exit.

Files to edit:
- src/typography/AnimationPresets.js
- src/mood/MoodMapper.js
- src/typography/TypographyManager.js

Steps:
1. Add a new template function group in src/typography/AnimationPresets.js.
- Define enter + exit behavior.
- If needed, define word-stagger variant.

2. Map moods to template in src/typography/TypographyManager.js or mood config layer.

3. Verify timing compatibility with visible line duration.
- Entry should finish early enough for readable hold period.

Validation:
1. Confirm enter and exit are both visible and complete.
2. Confirm no orphan elements remain after exit.
3. Confirm long and short lyric lines both animate cleanly.

Risk to avoid:
- Long entry animations can consume most of lyric visibility window.

---

## 6) Queue And Prefetch Behavior Changes

Goal:
Improve responsiveness when skipping tracks or loading large queues.

Files to edit:
- src/main.js

Important functions:
- prepareTrackInternal
- scheduleQueuePrefetch
- runQueuePrefetch
- trimPreparedTrackCache
- playTrackAt

Common modifications:
1. Increase prefetch depth.
- Update PREFETCH_AHEAD_LIMIT.
- Useful on fast systems and local files.

2. Reduce memory pressure.
- Keep cache trimming aggressive for older tracks.

3. Improve failure resilience.
- Keep per-track prefetch errors non-fatal.

Validation:
1. Load queue of at least 10 tracks.
2. Skip rapidly next/previous.
3. Confirm no stale metadata or wrong track index display.

Risk to avoid:
- Too-large prefetch depth can increase memory and IO pressure.

---

## 7) Audio Playback Compatibility (Especially M4A/ALAC)

Goal:
Keep playback reliable across codecs on Windows.

Files to edit:
- src-tauri/src/lib.rs
- src/audio/AudioPlayer.js

Current strategy:
- Rust transcodes m4a to wav via FFmpeg command prepare_audio.
- Frontend loads resulting file through convertFileSrc and fetch blob path in AudioPlayer.

Safe changes:
1. Extend FFmpeg discovery paths in src-tauri/src/lib.rs if environment changes.
2. Keep deterministic temp wav naming to avoid duplicate transcodes.
3. Preserve blob URL lifecycle cleanup in AudioPlayer to avoid memory leaks.

Validation:
1. Test mp3, wav, flac, m4a.
2. Verify metadata still extracted from original file.
3. Verify m4a works even when reopened from queue.

Risk to avoid:
- Using analysis audio path for metadata can lose embedded tags in some formats.

---

## 8) Improve Metadata (Title, Artist, Cover) Reliability

Goal:
Increase hit rate for queue display fields.

Files to edit:
- python/analyzer.py
- src/main.js

Steps:
1. Expand candidate tag keys in _extract_track_metadata.
2. Keep fallback behavior stable in getTrackMeta and mergeTrackMeta.
3. Keep metadata extraction non-blocking for queue UX.

Validation:
1. Test mixed files from different taggers.
2. Confirm cover images display and do not crash if missing.
3. Confirm fallback title remains filename stem when tags absent.

Risk to avoid:
- Large cover payloads can bloat IPC messages; keep size cap.

---

## 9) Improve Mood Classification Quality

Goal:
Make mood decisions align better with your music domain.

Files to edit:
- python/services/mood_classifier.py
- python/services/audio_analyzer.py

Steps:
1. Adjust scoring weights in classify_segment.
- Energy and BPM are currently strong drivers.

2. Refine feature ranges in MOOD_PROFILES.
- Use your own dataset observations per mood.

3. Improve feature extraction granularity in audio_analyzer fast_mode or segmented mode.
- Use segmented mode when dynamic mood shifts matter more than speed.

Validation:
1. Build a small playlist with known target moods.
2. Inspect returned scores object in mood_timeline.
3. Verify no single feature dominates all songs unintentionally.

Risk to avoid:
- Extreme range narrowing can force misclassification.

---

## 10) UI And Styling Changes Without Breaking Layout

Goal:
Change look and controls while preserving behavior.

Files to edit:
- src/index.html
- src/styles.css
- src/main.js

Guidelines:
1. Keep existing element ids unless updating matching selectors and listeners.
2. If control bar height changes, keep updateLyricSafeArea active.
3. Preserve z-index ordering:
- canvas background
- mood layer
- lyric stage
- controls

Validation:
1. Desktop and mobile-width test.
2. Queue drawer open/close while playback active.
3. Lyric stage should never overlap controls unexpectedly.

Risk to avoid:
- Renaming ids in markup without updating JS handlers can silently disable controls.

---

## 11) Tauri Command Contract Changes

Goal:
Add fields or commands safely between Rust and JS.

Files to edit:
- src-tauri/src/lib.rs
- src/main.js
- python/analyzer.py

Workflow:
1. Add command or payload field in Rust.
2. Ensure Python returns compatible JSON.
3. Parse in main.js with backward-safe fallback.

Validation:
1. Verify command call succeeds in dev and packaged build.
2. Verify missing-field fallback logic still works.

Risk to avoid:
- Renaming JSON keys without fallback will break runtime parsing.

---

## 12) Performance Tuning Playbook

Goal:
Reduce frame drops and startup latency.

Files to inspect:
- src/scene/MoodBackground.js
- src/typography/TypographyManager.js
- src/main.js

High-impact tactics:
1. Keep InstancedMesh counts reasonable per mood.
2. Avoid new object allocations in hot update loops where possible.
3. Trim prepared track cache aggressively for long sessions.
4. Keep texture creation only on lyric changes, not per frame.

Validation:
1. Run long queue session and monitor responsiveness.
2. Confirm memory does not grow continuously.

---

## 13) Regression Checklist Before Merge

Functional:
1. Upload via dialog works.
2. Drag/drop works.
3. Queue add and select works.
4. Play, pause, next, previous, seek, volume all work.
5. Back resets state correctly.

Analysis pipeline:
1. Metadata extraction works.
2. Audio analysis returns non-empty JSON.
3. Mood timeline exists.
4. Lyrics exist or graceful empty fallback appears.

Visual:
1. Three.js render loop runs continuously.
2. Lyric transitions do not leak resources.
3. Mood background responds to beat.

Format coverage:
1. mp3
2. flac
3. wav
4. m4a

---

## 14) Suggested Ownership Model For Full Takeover

1. Treat src/main.js as orchestration boundary.
- Keep it focused on app flow and wiring.

2. Treat Python services as pure data producers.
- Keep output JSON contracts stable.

3. Treat Three.js modules as rendering engines.
- Keep visual parameters centralized in constants.

4. Maintain a small local golden test audio set.
- One file per important format and mood style.

---

## 15) Fast Troubleshooting Map

Symptom: M4A loads but no sound
- Check prepare_audio command path and FFmpeg discovery in src-tauri/src/lib.rs.

Symptom: Lyrics never change
- Check SyncEngine update calls and lyric start/end values.

Symptom: Wrong song metadata in queue
- Check mergeTrackMeta ordering and file path keys in main.js.

Symptom: Janky camera movement
- Check CAMERA_FOLLOW_STRENGTH and MIN_SENTENCE_SPACING in TypographyManager.js.

Symptom: Visual overreaction to beat
- Raise bass trigger threshold in main.js and lower pulse in MoodBackground.js.

---

If you want next, I can generate a third document that is contributor-focused:
- branch naming convention
- commit template
- PR checklist
- issue triage labels
- release checklist for Tauri desktop builds

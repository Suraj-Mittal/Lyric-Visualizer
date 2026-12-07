# Lyric Visualizer - Full Development Handover

## Direct Answers To Your Questions

1. Are we using plain CSS and JavaScript here?
- Yes. The frontend is plain HTML + CSS + JavaScript (ES modules).
- Styling is written in plain CSS in `src/styles.css`.
- App orchestration and UI behavior are in plain JS files under `src/`.

2. Does Tauri use React?
- Not in this project.
- Tauri supports React (or any frontend framework), but this app uses framework-free vanilla JS.

3. Does Tauri use WebAssembly?
- Not by default in this project.
- The Tauri backend is native Rust (compiled to native binaries), not WebAssembly.
- The frontend runs in the system WebView (Chromium/WebView2 on Windows).
- You can choose to add WASM in a Tauri app, but this codebase currently does not.

---

## High-Level Architecture

The app is a desktop application with four cooperating layers:

1. Frontend (HTML/CSS/JS)
- Handles screens, controls, queue, playback UI, and render loop orchestration.
- Uses Three.js for 3D scene rendering and GSAP for motion.

2. Audio + Sync logic (JS)
- Wraps Web Audio API and HTML audio playback.
- Syncs lyric changes and mood events to current playback time.

3. Tauri bridge (Rust)
- Exposes command endpoints to frontend via `invoke`.
- Finds Python interpreter/script and runs sidecar analysis.
- Handles ALAC/M4A transcoding through FFmpeg for compatibility.

4. Python analyzer services
- Reads metadata/lyrics from tags (Mutagen).
- Extracts audio features (librosa).
- Classifies mood timeline (rule-based classifier).
- Returns JSON payload used by frontend visualizer.

---

## End-to-End Runtime Flow

### A. Startup
1. Browser context loads `src/index.html`.
2. `src/main.js` runs on `DOMContentLoaded`.
3. Upload screen is shown.
4. UI listeners are attached (browse, drag/drop, queue drawer, transport controls, seek, volume, keyboard).

### B. User selects files
1. Selection happens either from native dialog (`window.__TAURI__.dialog.open`) or browser fallback input.
2. Paths are normalized into an array.
3. Queue state is reset or appended.
4. Queue metadata extraction starts in background (`extract_track_metadata` command) for title/artist/cover.

### C. Preparing first track
1. Loading screen appears.
2. `prepareTrack` checks caches.
3. If file is `.m4a`, Rust `prepare_audio` transcodes to temp WAV via FFmpeg.
4. Rust `analyze_audio` command runs Python sidecar with:
   - original file path for metadata/lyrics
   - analysis audio path (possibly transcoded WAV)
5. Python returns JSON with metadata, lyrics, mood timeline.

### D. Initializing visualizer
1. Three.js stack is created once:
   - `SceneManager`
   - `MoodBackground`
   - `TypographyManager`
   - `AudioPlayer`
2. `SyncEngine` is built from analysis data.
3. Audio file is loaded into `AudioPlayer` (via blob URL).
4. Per-frame callback is registered in scene loop.
5. Visualizer screen is shown.
6. Playback starts (if autoplay).

### E. Render/update loop
Each animation frame:
1. Get current playback time.
2. Run `syncEngine.update(time)`.
3. Update progress/time UI.
4. Pull frequency data from analyser.
5. Trigger beat pulse when bass threshold is high.
6. Update `MoodBackground` using `dt + frequencyData`.
7. Update `TypographyManager` camera and lyric scene motion.
8. Three.js renderer draws scene.

### F. Track transitions and queue
1. On audio end:
   - if next track exists -> auto-play next
   - else stop and show play icon
2. Queue prefetch runs in background to prepare next few tracks.
3. Completed past-track cache entries are trimmed.
4. User can jump to any queue item from drawer.

---

## Frontend Files and Every Function Purpose

## 1) `src/main.js`

### State and constants
- Global state variables store current analysis payload, instantiated managers, queue structures, and prefetch bookkeeping.
- `PREFETCH_AHEAD_LIMIT`: number of upcoming tracks to precompute in background.

### Utility functions
- `resolveSongMood(result)`
  - Gets a stable mood from metadata first, then timeline fallback, then default `romantic`.

- `showScreen(screenId)`
  - Switches active screen by toggling `.active` class.

- `setLoadingDetail(text)`
  - Writes detailed loading step text.

- `updateLyricSafeArea()`
  - Computes safe bottom inset from control bar height and sets CSS var `--lyrics-safe-bottom`.

- `normalizeSelectedPaths(selection)`
  - Converts dialog return shape (single string or array) into normalized array.

- `getFileLabel(filePath)`
  - Returns file basename for display.

- `getFileStem(filePath)`
  - Returns file basename without extension.

- `getTrackMeta(filePath)`
  - Returns cached title/artist/cover metadata; initializes fallback metadata if missing.

- `mergeTrackMeta(filePath, metadata)`
  - Merges extracted metadata into cache while preserving previous fallback values.

- `hydrateTrackMetadata(filePaths)`
  - Asynchronously fetches metadata for queue items via Rust command `extract_track_metadata`.

- `escapeHtml(text)`
  - Escapes unsafe characters before injecting queue markup.

- `renderQueueDrawer()`
  - Rebuilds queue drawer HTML from queue + metadata cache.

- `setQueueDrawerOpen(open)`
  - Opens/closes drawer + overlay and updates ARIA state.

- `updateQueueIndicator()`
  - Updates text "Track X of Y" and refreshes queue list.

- `setPlayIcon(isPlaying)`
  - Swaps play/pause icon visibility.

- `pushToQueue(filePaths)`
  - Appends non-duplicate tracks and ensures metadata placeholders exist.

### Track preparation and caching
- `prepareTrack(filePath)`
  - Wrapper for `prepareTrackInternal` with foreground mode.

- `prepareTrackInternal(filePath, { background })`
  - Central preparation pipeline with de-duplication:
    - Reuse prepared cache
    - Reuse in-flight promise if already running
    - M4A transcoding when needed
    - Python analysis call through Tauri
    - Error propagation
    - Metadata merge + cache store

- `trimPreparedTrackCache()`
  - Removes prepared entries for tracks earlier than current index.

- `scheduleQueuePrefetch()`
  - Advances generation token and starts background prefetch runner.

- `runQueuePrefetch(token)`
  - Background loop preparing up to N upcoming tracks; resilient to generation changes.

### Visualizer startup and playback control
- `initializeVisualizer(filePath, audioPath, autoplay)`
  - Creates core managers once, wires event handlers, configures sync callbacks, loads audio, attaches per-frame update callback, starts render loop, and optionally starts playback.

- `playTrackAt(index, autoplay)`
  - Entry point to load and play queue track by index (with loading screen + error handling).

- `startQueue(filePaths)`
  - Replaces queue with selected files and starts first track.

- `addToQueueFromSelection(filePaths)`
  - Adds files to existing queue and auto-starts if queue was empty.

### UI rendering helpers
- `formatTime(seconds)`
  - Formats seconds to `m:ss`.

- `updateTimeDisplay()`
  - Writes total duration text.

- `updateProgressBar(currentTime, duration)`
  - Updates bar fill and current time text.

- `togglePlayPause()`
  - Toggles playback and icon state.

- `pickAudioFiles({ multiple })`
  - Uses Tauri native dialog when available; otherwise uses browser file input fallback.

### Event wiring (`DOMContentLoaded` block)
Behavior setup includes:
- Initial screen + safe area + resize handling
- Browse select flow
- Queue drawer open/close/select/add flows
- Play/pause/prev/next buttons
- Volume slider updates
- Back button reset path
- Progress click seek logic + sync reset
- Keyboard space toggle
- Drag-over/drop queue loading
- Initial queue rendering

### Sample data
- `getSampleData()`
  - Browser-only mock payload used when Tauri APIs are not available.

---

## 2) `src/audio/AudioPlayer.js`

`AudioPlayer` is a Web Audio + HTMLAudio wrapper.

### Constructor + fields
- Initializes context/audio/analyser/gain/media source references.
- Tracks blob URL lifecycle, callbacks, RAF time loop, and volume state.

### Properties
- `isPlaying`: current play state.
- `duration`: loaded media duration.
- `volume` getter/setter: normalized range [0..1], updates element volume.

### Core methods
- `loadFile(url)`
  - Ensures context, stops current playback, fetches file, creates blob URL, creates fresh `<audio>` element, wires to Web Audio graph, waits metadata.

- `play()`
  - Resumes context and starts element playback + per-frame time loop.

- `pause()`
  - Pauses element and time loop.

- `stop()`
  - Pauses, seeks to 0, stops time loop.

- `seek(time)`
  - Clamped seek by seconds.

- `getCurrentTime()`
  - Current playback position.

- `getDuration()`
  - Convenience duration accessor.

- `getFrequencyData()`
  - Returns analyser FFT bins (`Uint8Array`) for visual reactivity.

- `onTimeUpdate(callback)`
  - Registers frame-level time callback.

- `onEnded(callback)`
  - Registers playback-ended callback.

- `dispose()`
  - Tears down resources: stop loop, disconnect, revoke blob URL, close audio context.

### Private methods
- `_ensureContext()`
  - Creates/resumes AudioContext and constructs analyser/gain graph once.

- `_stopSource()`
  - Backward-compat no-op (kept for older architecture).

- `_handleEnded()`
  - Internal ended handler; updates state and forwards callback.

- `_startTimeLoop()`
  - RAF loop invoking registered time callback.

- `_stopTimeLoop()`
  - Cancels RAF.

---

## 3) `src/audio/SyncEngine.js`

Time-domain coordinator for lyrics and mood timeline.

### Constructor
- Accepts `lyricsData` and `moodTimeline`.
- Initializes index state and callback arrays.

### Public methods
- `update(currentTime)`
  - Runs lyric and mood checks for current timestamp.

- `getCurrentMood(currentTime)`
  - Returns matching mood segment or fallback default mood object.

- `getCurrentLyric(currentTime)`
  - Returns matching lyric entry or `null`.

- `onLyricChange(callback)`
  - Registers lyric change listener.

- `onMoodChange(callback)`
  - Registers mood change listener.

- `setLyrics(lyricsData)`
  - Replaces lyric list and resets lyric index.

- `setMoodTimeline(moodTimeline)`
  - Replaces mood timeline and resets mood index.

- `reset()`
  - Resets both indices (important after seek/stop/new track).

### Private methods
- `_checkLyric(t)`
  - Finds active lyric index; triggers callbacks only on index change.

- `_checkMood(t)`
  - Finds active mood index; triggers callbacks only on index change.

---

## 4) `src/mood/MoodMapper.js`

Mood-to-visual config resolver.

### Constants
- `MOOD_CONFIGS`: per-mood typography/animation/particle parameters.
- `DEFAULT_CONFIG`: fallback configuration (`romantic`).

### Exported functions
- `getMoodConfig(moodName)`
  - Returns mood config or default.

- `getMoodNames()`
  - Returns supported mood keys.

- `lerpMoodConfig(fromMood, toMood, t)`
  - Interpolates numeric style values for smooth transitions.

---

## 5) `src/typography/AnimationPresets.js`

GSAP template animation primitives for DOM-based typography animations.

### Template A helpers
- `templateA_enter(el, duration)`
- `templateA_exit(el, duration, onComplete)`

### Template B helpers
- `templateB_enter(el, duration)`
- `templateB_exit(el, duration, onComplete)`

### Template C helpers
- `templateC_enter(el, duration)`
- `templateC_exit(el, duration, onComplete)`

### Word-by-word helper
- `animateWordsByTemplate(wordElements, template, totalDuration, perWordDuration)`
  - Creates staggered word reveal timeline with template-specific motion.

### Public dispatch
- `enter(el, template, duration)`
  - Template switch for entrance animation.

- `exit(el, template, onComplete)`
  - Template switch for exit animation.

- `enterWordsStaggered(wordElements, template, totalDuration, perWordDuration)`
  - Public wrapper for staggered word entry.

### Legacy exports
- `fadeFloat`, `slowMaterialize`, `snapSlam`, `heavyDescend`, `fadeOut`, `scatterApart`, `flyOff`, `dissolveUp`
  - No-op stubs retained to avoid stale import breakage.

---

## 6) `src/scene/SceneManager.js`

Three.js shell manager.

### Constructor
- Creates scene, white background, fog, perspective camera, renderer, ambient + directional lights, clock, resize listener, update callback array.

### Public methods
- `mount(container)`
  - Appends renderer canvas and performs initial resize.

- `onUpdate(fn)`
  - Registers per-frame update callback.

- `offUpdate(fn)`
  - Removes update callback.

- `start()`
  - Starts RAF render loop.

- `stop()`
  - Stops RAF render loop.

- `dispose()`
  - Cleans renderer/listeners/canvas.

### Private methods
- `_loop()`
  - Internal frame loop: computes `delta`, runs callbacks, renders scene.

- `_handleResize()`
  - Recomputes camera aspect/projection and renderer size.

---

## 7) `src/scene/MoodBackground.js`

Primary Three.js background visual system using instanced 3D spheres.

### Constants
- `MOOD_CONFIG`: per-mood particle count, spatial spread, scale range, drift, pulse.

### Constructor
- Initializes mood state, beat state, transition state, typed buffers/arrays, helper objects, and calls `_build()`.

### Public methods
- `setMood(mood)`
  - Sets target mood config for smooth interpolation.

- `triggerBeat()`
  - Sets beat impulse used in next updates.

- `update(dt, frequencyData)`
  - Core simulation:
    - smooth-lerp toward target mood config
    - compute bass intensity
    - update each instance position/velocity bounce
    - compute scale wave + visibility by active count
    - update per-instance grayscale color
    - mark GPU instance buffers dirty

- `dispose()`
  - Removes and disposes mesh/material/geometry.

### Private methods
- `_build()`
  - Allocates max-size instanced mesh pool and random initial particle state.

- `_clear()`
  - Removes mesh and disposes GPU resources; clears references.

---

## 8) `src/scene/ParticleSystem.js`

Secondary particle style module (currently not wired from `main.js`, but available in codebase).

### Constants
- `PARTICLE_COUNT`, `PARTICLE_COLOR` per mood.

### Constructor
- Creates scene group, mood state, data arrays, and initial build.

### Public methods
- `setMood(mood)`
  - Rebuilds particle pool for new mood.

- `triggerBeat()`
  - Emits burst in energetic mood.

- `update(dt)`
  - Routes to mood-specific updater.

- `dispose()`
  - Clears particles and removes group from scene.

### Private builders
- `_clear()`
  - Disposes current particle meshes/materials.

- `_build(mood)`
  - Chooses mood-specific geometry build path.

- `_buildDots(count, color, size)`
  - Creates circle dot particles.

- `_buildRainLines(count, color)`
  - Creates vertical rain-like line particles.

### Private updaters
- `_updateRomantic(dt)`
- `_updateMelancholic(dt)`
- `_updateEnergetic(dt)`
- `_updateDramatic(dt)`
  - Each defines distinct movement and lifecycle behavior.

### Burst helper
- `_spawnBurst()`
  - Spawns directional energetic burst particles with decay.

---

## 9) `src/typography/TypographyManager.js`

Main Three.js lyric rendering and cinematic camera choreography system.

### Constants
- `MOOD_TEMPLATE`, `LINE_LAYOUTS`, `CAMERA_PRESETS`
- Stage/camera tuning constants (`STAGE_SCALE`, follow strengths, spacing, path directions)

### Constructor
- Stores scene/camera references, creates lyric group, initializes line state, camera/target vectors, motion config, and reusable text canvas/context.

### Public methods
- `showLine(text, mood, duration)`
  - Main lyric entry API:
    - resolve template
    - close existing line
    - compute sentence distance offset
    - create new 3D line group
    - animate in
    - configure camera target + hold motion
    - schedule auto-hide/exit

- `showPreviousLine(_text)`
  - No-op by design; 3D layout itself carries temporal depth.

- `clear()`
  - Removes all lyric meshes, resets timers and camera traversal state.

- `update(dt)`
  - Per-frame camera-follow logic:
    - lerps focus toward latest target
    - computes travel side vector
    - applies cinematic crawl/sweep/vertical drift
    - updates look-at breathing motion

### Private methods
- `_setCameraTarget(mood, anchor, template)`
  - Calculates new camera target using travel direction, side offset, and mood preset bias.

- `_configureHoldMotion(anchor, template)`
  - Sets lateral and optional vertical sweep for cinematic hold.

- `_enterLine(line, template, duration)`
  - GSAP-driven entrance for group/chunks.

- `_exitLine(line, template)`
  - GSAP-driven exit and delayed resource disposal.

- `_createLine(text, mood, template)`
  - Creates group at next layout position and fills it with chunk meshes.

- `_nextLayout(mood)`
  - Computes next sentence anchor using path stepping, visibility forcing, clamping, and minimum spacing preservation.

- `_isOutOfView(position)`
  - Checks whether projected point is outside viewport.

- `_buildChunks(text)`
  - Normalizes text and returns chunk array (currently single sentence block).

- `_sanitizeDisplayText(text)`
  - Strips commas and normalizes spaces for cleaner spatial typography.

- `_computeSentenceDistanceOffset(text)`
  - Pushes longer lines further away for readability.

- `_createTextMesh(text, template, kind)`
  - Draws text to canvas, creates canvas texture, and returns plane mesh with measured dimensions.

- `_disposeGroup(group)`
  - Disposes textures/materials/geometries and detaches group.

- `_easeInOutCubic(t)`
  - Easing utility used in camera sweep interpolation.

---

## 10) `src/index.html`

Purpose:
- Declares all three screens (upload/loading/visualizer).
- Provides controls markup (queue drawer, playback bar, mood badge).
- Defines import map for Three.js and GSAP ESM CDN usage.
- Loads `main.js` as module entry.

No custom JS functions are defined here; this file is structural markup only.

---

## 11) `src/styles.css`

Purpose:
- Global reset, theme variables, screen transitions.
- Upload/loading/visualizer/queue/player styling.
- Responsive breakpoints.
- Lyric stage and template CSS classes.

No JavaScript functions exist here; styles are plain CSS and class-driven.

---

## Tauri Backend (Rust) and Every Function Purpose

## 12) `src-tauri/src/lib.rs`

### Utility functions
- `find_analyzer_script() -> Result<PathBuf, String>`
  - Searches multiple likely project-relative locations for `python/analyzer.py`.

- `find_python_interpreter() -> Result<String, String>`
  - Prefers virtual environment Python executable, with fallback signal.

- `get_temp_wav_path(file_path: &str) -> PathBuf`
  - Deterministic temp WAV path based on hashed source path.

- `find_ffmpeg() -> Option<String>`
  - Detects FFmpeg via PATH, WinGet locations, and common install paths.

### Tauri commands
- `prepare_audio(file_path: String) -> Result<String, String>`
  - If input is `.m4a`, transcodes to PCM WAV via FFmpeg and returns WAV path; otherwise returns original path.

- `analyze_audio(file_path: String, audio_path: Option<String>) -> Result<String, String>`
  - Runs Python sidecar analyzer and returns stdout JSON string.

- `extract_track_metadata(file_path: String) -> Result<String, String>`
  - Runs Python sidecar in metadata-only mode and returns stdout JSON string.

### App bootstrap
- `run()`
  - Builds Tauri app, registers plugins (`opener`, `dialog`, `shell`), wires command handlers, and starts event loop.

## 13) `src-tauri/src/main.rs`
- `main()`
  - Thin entry point forwarding to library `run()`.

---

## Python Sidecar and Every Function Purpose

## 14) `python/analyzer.py`

### I/O helpers
- `_configure_stdio_utf8()`
  - Ensures UTF-8 stdout/stderr behavior on Windows.

- `_emit_json(payload, flush=True)`
  - Emits JSON safely with UTF-8 fallback for encoding edge cases.

### Lyrics timing and metadata helpers
- `_generate_lyric_timestamps(lyrics, duration)`
  - Fills missing lyric start/end timestamps by distributing lines across duration.

- `_stringify_tag_value(value)`
  - Normalizes tag value structures into clean display strings.

- `_extract_cover_data_url(audio)`
  - Extracts embedded cover art to data URL (size-capped).

- `_extract_track_metadata(file_path)`
  - Builds metadata object (`title`, `artist`, `cover_data_url`).

### Main analysis API
- `analyze_file(file_path, audio_path=None)`
  - Executes full analysis pipeline:
    - lyrics extraction
    - audio feature extraction
    - mood timeline classification
    - timestamp generation
    - metadata extraction
    - response assembly

### CLI/server entry
- `main()`
  - Supports:
    - metadata mode (`--metadata <path>`)
    - direct analyze mode (`<file> [audio_path]`)
    - stdin JSON command loop (`analyze`, `ping`)

---

## 15) `python/services/audio_analyzer.py`

- `analyze_audio(file_path, segment_duration=10.0, fast_mode=True)`
  - Loads waveform with librosa.
  - Computes duration, BPM, beat times, key, mode, energy, brightness, spectral contrast, percussiveness.
  - In fast mode: single whole-track segment.
  - In compatibility mode: segment-by-segment feature vectors.
  - Returns normalized feature payload for mood classifier.

---

## 16) `python/services/lyrics_extractor.py`

- `_is_devanagari(text)`
  - Checks if lyric text contains Devanagari characters.

- `_parse_sylt(audio)`
  - Parses ID3 synchronized lyrics (SYLT) into sentence-level timed lines.

- `_parse_uslt(audio)`
  - Parses ID3 unsynchronized lyrics (USLT) into untimed lines.

- `_parse_vorbis_lyrics(audio)`
  - Parses Vorbis comments lyrics and attempts LRC decoding first.

- `_parse_mp4_lyrics(audio)`
  - Parses M4A/MP4 `©lyr` atom; prefers LRC parsing when present.

- `_parse_lrc_timestamps(text)`
  - Parses `[mm:ss.xx]` style LRC lines into timed lyric objects.

- `extract_lyrics(file_path)`
  - File-extension-based dispatcher across extractors; returns unified lyric result object.

---

## 17) `python/services/mood_classifier.py`

### Constants
- `MOOD_PROFILES`
  - Rule profile ranges for romantic, melancholic, energetic, dramatic.

### Functions
- `_score_range(value, range_tuple)`
  - Converts a feature value into fit score (0..1) for given target range.

- `classify_segment(segment)`
  - Weighted scoring across features and key mode preference; returns winning mood and score map.

- `classify_mood_timeline(audio_features)`
  - Applies `classify_segment` to each feature segment and returns timed mood timeline entries.

---

## Three.js Logic: How It Works In Practice

This section explains exactly what is 3D, what is not, and how frame updates interact.

## A) Core Three.js scene lifecycle
1. `SceneManager` creates:
- `THREE.Scene`
- `PerspectiveCamera`
- `WebGLRenderer`
- Lights and fog

2. `sceneManager.mount(container)` inserts renderer canvas into DOM.

3. `sceneManager.start()` begins RAF loop:
- computes `deltaTime`
- runs registered update callbacks
- renders scene with camera

This loop is the heartbeat of all visuals.

## B) 3D background implementation
`MoodBackground` is the active visual background engine:
- Uses one `THREE.InstancedMesh` of sphere geometry.
- Each instance has unique position, velocity, phase, base luminance, and scale.
- Per-frame update mutates instance transforms and colors directly.

Why InstancedMesh?
- Efficient GPU draw calls for many spheres.
- Real 3D depth and parallax without heavy CPU object count.

Beat response path:
1. Audio FFT bins are read from `AudioPlayer` analyser.
2. Bass average is computed in `main.js`.
3. If threshold passes, `moodBackground.triggerBeat()` sets impulse.
4. `MoodBackground.update()` blends beat impulse with bass value to amplify drift/pulse/scale/luma.

Mood transition path:
- `setMood()` sets a target config.
- `update()` uses exponential smoothing (`blend`) to converge current config toward target.
- Particle count, spread, drift, pulse, and size range animate smoothly instead of hard-cut switching.

## C) 3D lyric rendering implementation
`TypographyManager` does not use DOM text for the active lyric view.
- It draws text into an offscreen canvas.
- Converts canvas to `THREE.CanvasTexture`.
- Applies texture to `PlaneGeometry` meshes.
- Places meshes inside a lyric group in 3D world coordinates.

Camera choreography:
- Every new sentence chooses a new anchor from mood-dependent path logic.
- Camera follows the evolving focus point with smoothing.
- A lateral and optional vertical sweep creates cinematic traversal.
- The camera always `lookAt`s an animated focus point (with subtle breathing).

Result:
- You get COTODAMA-style spatial typography movement, not flat overlay text.

## D) GSAP role vs Three.js role
- Three.js: world objects, transforms, camera, rendering.
- GSAP: smooth parameter tweens for line enter/exit and group/mesh transitions.

They are complementary:
- GSAP changes object properties.
- Three.js render loop visualizes those properties frame-by-frame.

## E) Optional particle module
`ParticleSystem` is a second mood particle design in repository.
- It is not currently instantiated in `main.js`.
- `MoodBackground` is the active one used at runtime.

---

## Data Contracts Between Layers

## Frontend <- Rust `analyze_audio`
Expected JSON shape:
- `metadata`: includes duration, bpm, overall mood, title/artist/cover
- `lyrics`: list with `text`, `start`, `end`, etc.
- `lyrics_source`: origin marker
- `mood_timeline`: list of mood segments

## Frontend <- Rust `extract_track_metadata`
Expected JSON shape:
- `metadata`: `title`, `artist`, `cover_data_url`

## Frontend <- Rust `prepare_audio`
Expected return:
- File path string (original path for non-M4A, temp WAV path for M4A)

---

## What Is Currently Active Vs Present In Repo

Active runtime paths:
- Upload/loading/visualizer screen flow in `main.js`
- `SceneManager` + `MoodBackground` + `TypographyManager` + `AudioPlayer` + `SyncEngine`
- Rust commands `prepare_audio`, `analyze_audio`, `extract_track_metadata`
- Python pipeline `analyzer.py` + all services

Present but currently not wired:
- `ParticleSystem` class is available but not used by `main.js`.
- Some animation preset exports are kept only as no-op compatibility stubs.

---

## Development Takeover Notes

1. Where to add features fastest
- UI behavior: `src/main.js`
- Visual style: `src/styles.css`
- 3D behavior: `src/scene/MoodBackground.js`, `src/typography/TypographyManager.js`
- Audio decoding/transcoding behavior: `src-tauri/src/lib.rs`
- Analysis quality: `python/services/*.py`

2. Key coupling to remember
- Lyric timing quality from Python directly affects visual sync quality.
- `SyncEngine.reset()` must happen after seek to avoid stale lyric/mood indices.
- M4A playback reliability on Windows depends on FFmpeg path detection and successful transcoding.

3. Safe extension strategy
- Add new mood in both classifier and frontend mappings.
- Keep JSON field names backward compatible.
- Avoid heavy allocations inside frame loop.
- Dispose textures/geometries when removing meshes.

---

## Quick Verification Checklist (After Any Major Change)

1. Upload and play at least one MP3 and one M4A.
2. Verify metadata appears in queue (title/artist/cover).
3. Verify seeking updates lyric correctly (no stale line).
4. Verify next-track auto-play works.
5. Verify queue prefetch keeps transitions fast.
6. Verify visualizer works at both desktop and small window widths.

---

If you want, I can also generate a second companion doc that is implementation-first ("how to modify X feature") with change recipes for each subsystem (queue, camera, lyrics, mood classifier, FFmpeg pipeline).

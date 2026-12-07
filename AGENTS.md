# Lyric Visualizer — AI Agent Instructions

## Project Overview

**Lyric Visualizer** is a Tauri desktop application that creates real-time kinetic typography visualizations synchronized with music mood analysis. The app analyzes audio files, extracts lyrics and mood data, and renders animated text overlaid on mood-driven background visuals.

- **Tech Stack**: Tauri (Rust), Vanilla JavaScript (ES6 modules), Three.js, Python (librosa, mutagen)
- **Platform**: Windows/macOS/Linux desktop via Tauri
- **Core Feature**: Mood-based visual synchronization with lyrics animation

---

## Development Commands

### Quick Start
```bash
npm run tauri dev          # Start dev server with Tauri backend
npm run tauri build        # Build production binary
```

### Prerequisites
- **Node.js** (v18+) — For npm and Tauri CLI
- **Rust** (latest stable) — Tauri requires Rust toolchain
- **Python** (3.10+) — For audio analysis sidecar services
  - Install dependencies: `cd python && pip install -r requirements.txt`

---

## Architecture Overview

### Layered Structure

```
┌─────────────────────────────────────────┐
│  User Interface (Vanilla JS/HTML/CSS)   │
│  • Three screens: Upload, Loading, Viz  │
│  • Main orchestration: src/main.js      │
├─────────────────────────────────────────┤
│  Application Services (JavaScript)      │
│  • SceneManager     (Three.js scene)    │
│  • TypographyManager (text animation)   │
│  • AudioPlayer      (playback control)  │
│  • SyncEngine       (lyric-audio sync)  │
│  • MoodMapper       (mood→style config) │
├─────────────────────────────────────────┤
│  Tauri Bridge (Rust)                    │
│  • IPC between JS frontend & services   │
├─────────────────────────────────────────┤
│  Analysis Services (Python Sidecar)     │
│  • audio_analyzer.py    (librosa)       │
│  • lyrics_extractor.py  (text parsing)  │
│  • mood_classifier.py   (ML inference)  │
└─────────────────────────────────────────┘
```

### Key Data Flow
1. **Upload Screen** → User selects audio file (native dialog or drag-drop)
2. **Loading Screen** → Tauri sends file to Python sidecar for analysis
3. **Analysis** → Python extracts lyrics, analyzes mood, returns JSON metadata
4. **Visualizer** → Frontend initializes Three.js scene, starts audio playback, syncs text animation

---

## Directory Structure & Conventions

### Frontend (`src/`)
- **`main.js`** — Application entry point; orchestrates three screens and state
- **`index.html`** — Single-page UI; three `.screen` divs for upload/loading/visualizer
- **`styles.css`** — Global styling; mood-specific CSS classes injected at runtime
- **`audio/`** — Audio playback and sync logic
  - `AudioPlayer.js` — Wraps Web Audio API, emits time events
  - `SyncEngine.js` — Maintains audio↔lyric synchronization
- **`scene/`** — Three.js visualization layer
  - `SceneManager.js` — Canvas setup, render loop, camera control
  - `MoodBackground.js` — Geometry & material changes per mood
  - `ParticleSystem.js` — Optional particle effects
- **`typography/`** — Text animation and styling
  - `TypographyManager.js` — Text DOM management, animation timing
  - `AnimationPresets.js` — Keyframe definitions for mood-specific effects
- **`mood/`** — Mood-to-visual configuration
  - `MoodMapper.js` — `getMoodConfig(mood)` returns colors, particles, animations

### Backend (`src-tauri/`)
- **`Cargo.toml`** — Rust dependencies; key: `tauri`, `tauri-plugin-opener`, `tauri-plugin-shell`
- **`src/main.rs`** — Tauri app entry point; minimal—delegates to lib.rs
- **`src/lib.rs`** — Tauri command handlers; IPC endpoints for file handling, Python invocation
- **`tauri.conf.json`** — Window config, security policies, CSP (allows CORS to CDNs for Three.js, fonts)
- **`capabilities/`** — Tauri v2 security manifests
- **`icons/`** — App icons (Windows .ico, macOS .icns, Linux .png)

### Python Services (`python/`)
- **`requirements.txt`** — librosa, numpy, mutagen, soundfile
- **`services/audio_analyzer.py`** — `analyze_audio(filepath)` → spectral features
- **`services/lyrics_extractor.py`** — Parses lyrics from file metadata or .lrc files
- **`services/mood_classifier.py`** — Classifies mood from audio features → "romantic", "energetic", etc.
- **`.venv/`** — Virtual environment (gitignored)

---

## Important Conventions

### Mood System
- Valid moods: `romantic`, `energetic`, `calm`, `dark`, etc. (defined in `MoodMapper.js`)
- Each mood maps to:
  - Background color scheme
  - Particle effect type
  - Text animation preset
  - Audio visualization intensity
- **Rule**: Always pass mood string through `getMoodConfig()` before applying styles

### JavaScript Module Structure
- **ES6 modules** only (no CommonJS)
- Each class/service has one file with a default export
- Example: `export default class AudioPlayer { ... }`
- Import with relative paths: `import AudioPlayer from '../audio/AudioPlayer.js'`

### File I/O Pattern
1. **Frontend** calls `tauri.invoke('open_file_dialog')` → native dialog
2. User selects file → filepath returned to JS
3. **Frontend** calls `tauri.invoke('analyze_audio', { path: filepath })`
4. **Tauri bridge** spawns Python sidecar, passes filepath
5. **Python** analyzes → returns JSON
6. **Frontend** stores result in `analysisData` global state

### CSS Class Naming
- Mood styles injected via `document.body.className = mood`
- Scoped rules: `.mood-romantic { ... }`, `.mood-energetic { ... }`
- Global resets use logical properties (e.g., `font-size`, not `width` where possible)

### Error Handling
- **File selection canceled** → User remains on Upload screen
- **Python analysis timeout** → Show error on Loading screen, allow retry
- **Audio playback unsupported** → Fallback UI message
- **Missing audio metadata** → Use defaults (e.g., neutral mood, generic lyrics)

---

## Critical Pitfalls & Common Issues

### Tauri Bridge Communication
- ⚠️ **Async timing**: `tauri.invoke()` is always async—must `await` or `.then()`
- ⚠️ **Data serialization**: Only JSON-serializable types cross IPC boundary; avoid Functions/Symbols
- ✅ **Fix**: Always structure responses as plain objects/arrays

### Python Sidecar Lifecycle
- ⚠️ **No persistent subprocess**: Python process spawned per analysis, then exits
- ⚠️ **CWD varies**: Ensure absolute paths in Python; don't assume cwd
- ✅ **Fix**: Use `os.path.abspath()` for all file operations

### Three.js Initialization
- ⚠️ **Canvas not ready**: Scene renders before DOM fully painted → black screen
- ⚠️ **Resize handling**: WebGL canvas must explicitly respond to window resize events
- ✅ **Fix**: Call `SceneManager.init()` only after `DOMContentLoaded`; listen to `resize` with throttle

### Audio Sync
- ⚠️ **Browser audio context clock drift**: Web Audio time may drift from wall time
- ⚠️ **Lyric boundaries**: If lyrics don't align with beat, sync will appear off
- ✅ **Fix**: `SyncEngine` uses `audioContext.currentTime` as source of truth; reset sync on seek

### CSP Violations
- ⚠️ **Inline scripts**: Tauri CSP in `tauri.conf.json` blocks `<script>` tags (unsafe-inline not sufficient for modules)
- ⚠️ **External libraries**: Three.js CDN links must be whitelisted in CSP `script-src`
- ✅ **Fix**: Load Three.js via importmap or bundler, not `<script>` tag

---

## Key Files to Review

When implementing features, these files define current behavior:

| File | Purpose |
|------|---------|
| [src/main.js](src/main.js#L1) | App orchestration; study screen transitions |
| [src/mood/MoodMapper.js](src/mood/MoodMapper.js#L1) | Add new moods here; lookup existing configs |
| [src-tauri/src/lib.rs](src-tauri/src/lib.rs#L1) | IPC command handlers; add new Tauri commands |
| [python/services/audio_analyzer.py](python/services/audio_analyzer.py#L1) | Librosa feature extraction |
| [python/services/mood_classifier.py](python/services/mood_classifier.py#L1) | Mood inference logic |
| [src/scene/SceneManager.js](src/scene/SceneManager.js#L1) | Three.js render loop |
| [src/typography/TypographyManager.js](src/typography/TypographyManager.js#L1) | Text DOM updates & animation timing |

---

## Quick Recipes

### Add a New Mood
1. Update `MoodMapper.js`: add config object with colors, particles, animations
2. Update `styles.css`: add `.mood-<name>` selector with visual rules
3. Test: select audio, confirm mood classification includes new mood
4. If needed: update `mood_classifier.py` to recognize audio patterns for new mood

### Modify Lyric Animation
1. Edit `AnimationPresets.js` to update keyframes
2. Or directly edit `TypographyManager.js` method that applies animation
3. Test via dev build: `npm run tauri dev` → select audio → observe animation timing

### Fix Sync Drift
1. Check `SyncEngine.js`: verify it reads `AudioPlayer.currentTime()`
2. Check `TypographyManager.js`: confirm animation updates triggered by sync events (not wall-clock timeout)
3. Increase frequency of sync checks if needed (but beware performance)

### Extend Python Analysis
1. Add function to relevant service (`audio_analyzer.py`, etc.)
2. Expose via `tauri.invoke()` call from frontend
3. Update Tauri handler in `src-tauri/src/lib.rs` if needed
4. Return JSON to frontend

---

## Testing & Debugging

- **Frontend Logs**: `npm run tauri dev` shows browser console in terminal; also check DevTools (F12)
- **Python Logs**: Print statements go to terminal during analysis
- **Tauri Logs**: Check terminal output for IPC errors
- **Audio Context**: Web Audio API state visible via `audioContext.state` in DevTools

---

## Links to External Docs
- [Tauri v2 Docs](https://tauri.app/)
- [Three.js Docs](https://threejs.org/docs/)
- [Librosa Docs](https://librosa.org/)
- [Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API)

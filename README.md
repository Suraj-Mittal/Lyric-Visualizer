# Lyric Visualizer

A Tauri desktop application that creates real-time kinetic typography visualizations synchronized with music mood and audio frequency analysis. Drop in an audio track (or build a queue), and the app extracts embedded lyrics, classifies the musical mood, and renders animated typography over a beat-reactive 3D particle scene.

---

## Features

- **Real-Time Kinetic Typography**: Synchronizes lyrics to audio playback with mood-specific font weights, scales, and GSAP animation presets.
- **Mood-Driven 3D Visuals**: Three.js instanced 3D particle field (`MoodBackground`) that adapts density, drift, and beat pulses across four moods: `romantic`, `melancholic`, `energetic`, and `dramatic`.
- **Audio & Mood Analysis**: Python sidecar powered by `librosa` and `mutagen` extracts acoustic features, metadata, album artwork, and a mood timeline.
- **Embedded Lyrics Support**: Reads synchronized (`SYLT`) and unsynchronized (`USLT`) ID3 lyrics, FLAC/OGG Vorbis `LYRICS` tags, and MP4/M4A `©lyr` atoms, with automatic timestamp distribution for unsynchronized lyrics and UTF-8 / Devanagari script support.
- **Queue & Playback Controls**: Supports multi-file selection, drag-and-drop, a slide-out queue drawer with background prefetching, progress seeking, volume control, and track navigation.
- **M4A / ALAC Transcoding**: Automatically transcodes `.m4a` files to cached temporary WAV files via FFmpeg for smooth WebView playback.

---

## Tech Stack

- **Desktop Shell & Backend**: [Tauri v2](https://tauri.app/) (Rust)
- **Frontend**: Vanilla HTML, CSS, and JavaScript (ES Modules)
- **Graphics & Motion**: [Three.js](https://threejs.org/) and [GSAP](https://gsap.com/) (loaded via import map)
- **Audio Analysis Sidecar**: Python (`librosa`, `mutagen`, `numpy`, `soundfile`)
- **Audio Playback**: Web Audio API + HTML5 Audio

---

## Prerequisites

- **Node.js** (v18+)
- **Rust** (latest stable toolchain — required by Tauri)
- **Python** (3.10+)
- **FFmpeg** *(optional, required for `.m4a` / ALAC files)* — ensure `ffmpeg` is available on your `PATH`

---

## Getting Started

### 1. Clone the repository
```bash
git clone https://github.com/Suraj-Mittal/Lyric-Visualizer.git
cd Lyric-Visualizer
```

### 2. Set up the Python environment
The Tauri backend automatically checks for a virtual environment at `python/.venv` before falling back to system `python`.

**Windows (PowerShell):**
```powershell
cd python
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cd ..
```

**macOS / Linux:**
```bash
cd python
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cd ..
```

### 3. Install Node dependencies
```bash
npm install
```

### 4. Run in development mode
```bash
npm run tauri dev
```

### 5. Build for production
```bash
npm run tauri build
```

---

## Supported Audio Formats

`MP3` · `FLAC` · `WAV` · `M4A` *(requires FFmpeg)* · `OGG` · `WMA`

---

## Project Structure

```text
Lyric-Visualizer/
├── src/                        # Vanilla JS/HTML/CSS frontend
│   ├── index.html              # Upload, loading, and visualizer screens
│   ├── main.js                 # App orchestration, queue, and render loop
│   ├── styles.css              # UI and visualizer styles
│   ├── audio/                  # Web Audio playback & lyric sync engine
│   ├── mood/                   # Mood-to-visual parameter mapping
│   ├── scene/                  # Three.js scene, particles, and mood background
│   └── typography/             # Kinetic typography manager & GSAP presets
├── src-tauri/                  # Tauri v2 Rust backend
│   ├── src/lib.rs              # IPC commands (analyze_audio, prepare_audio, metadata)
│   ├── tauri.conf.json         # Window, CSP, and app configuration
│   └── capabilities/           # Tauri v2 security capabilities
├── python/                     # Python audio analysis sidecar
│   ├── analyzer.py             # Entry point spawned by Tauri
│   ├── requirements.txt        # Python dependencies
│   └── services/               # Audio feature, lyrics, and mood services
└── docs/                       # Architecture handover & implementation recipes
```

---

## Further Documentation

- [Development Handover](docs/DEVELOPMENT_HANDOVER.md) — End-to-end architecture and module breakdown
- [Implementation Recipes](docs/IMPLEMENTATION_RECIPES.md) — Step-by-step guides for extending moods, animations, and analysis

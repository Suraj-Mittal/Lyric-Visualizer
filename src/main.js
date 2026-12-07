/**
 * Lyric Visualizer — Main Application Entry Point
 *
 * Orchestrates the three screens:
 * 1. Upload: file selection via native dialog or drag-and-drop
 * 2. Loading: sends file to Python sidecar for analysis
 * 3. Visualizer: Three.js scene with synced kinetic typography
 */

import SceneManager from './scene/SceneManager.js';
import MoodBackground from './scene/MoodBackground.js';
import TypographyManager from './typography/TypographyManager.js';
import AudioPlayer from './audio/AudioPlayer.js';
import SyncEngine from './audio/SyncEngine.js';

// ============================================
// State
// ============================================
let analysisData = null;
let sceneManager = null;
let moodBackground = null;
let typographyManager = null;
let audioPlayer = null;
let syncEngine = null;
let isVisualizerInitialized = false;
let currentMood = 'romantic';
let updateLoopRegistered = false;

const trackQueue = [];
const preparedTrackCache = new Map();
const inFlightPreparation = new Map();
const trackMetaCache = new Map();
let currentTrackIndex = -1;
let isQueueDrawerOpen = false;
let prefetchGeneration = 0;
let isPrefetchRunning = false;

// How many upcoming tracks should be processed in background.
const PREFETCH_AHEAD_LIMIT = 3;

function resolveSongMood(result) {
  const metadataMood = result?.metadata?.overall_mood;
  if (metadataMood) return metadataMood;

  const timeline = result?.mood_timeline || [];
  if (timeline.length > 0 && timeline[0]?.mood) {
    return timeline[0].mood;
  }

  return 'romantic';
}

// ============================================
// Screen Management
// ============================================
function showScreen(screenId) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  const screen = document.getElementById(screenId);
  if (screen) screen.classList.add('active');
}

function setLoadingDetail(text) {
  const el = document.getElementById('loading-detail');
  if (el) el.textContent = text;
}

function updateLyricSafeArea() {
  const controls = document.getElementById('player-controls');
  const root = document.documentElement;
  if (!controls || !root) return;

  // Include a small visual buffer so lyric descenders never clip into controls.
  const safeBottom = Math.ceil(controls.offsetHeight + 12);
  root.style.setProperty('--lyrics-safe-bottom', `${safeBottom}px`);
}

function normalizeSelectedPaths(selection) {
  if (!selection) return [];
  if (Array.isArray(selection)) return selection.filter(Boolean);
  return [selection];
}

function getFileLabel(filePath) {
  const normalized = String(filePath || '').replace(/\\/g, '/');
  const parts = normalized.split('/');
  return parts[parts.length - 1] || 'Track';
}

function getFileStem(filePath) {
  const label = getFileLabel(filePath);
  const dot = label.lastIndexOf('.');
  return dot > 0 ? label.slice(0, dot) : label;
}

function getTrackMeta(filePath) {
  if (!trackMetaCache.has(filePath)) {
    trackMetaCache.set(filePath, {
      title: getFileStem(filePath),
      artist: 'Unknown Artist',
      cover_data_url: null,
    });
  }
  return trackMetaCache.get(filePath);
}

function mergeTrackMeta(filePath, metadata) {
  const prev = getTrackMeta(filePath);
  trackMetaCache.set(filePath, {
    title: metadata?.title || prev.title || getFileStem(filePath),
    artist: metadata?.artist || prev.artist || 'Unknown Artist',
    cover_data_url: metadata?.cover_data_url || prev.cover_data_url || null,
  });
}

async function hydrateTrackMetadata(filePaths) {
  if (!window.__TAURI__) return;
  const { invoke } = window.__TAURI__.core;

  await Promise.all(filePaths.map(async (filePath) => {
    if (!filePath || String(filePath).startsWith('blob:')) return;
    try {
      const jsonStr = await invoke('extract_track_metadata', { filePath });
      const parsed = JSON.parse(jsonStr || '{}');
      const meta = parsed?.metadata || parsed;
      mergeTrackMeta(filePath, meta);
    } catch (err) {
      // Metadata is optional; keep fallback title/artist.
      console.warn('Track metadata extraction failed for queue item:', filePath, err);
    }
  }));

  renderQueueDrawer();
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function renderQueueDrawer() {
  const list = document.getElementById('queue-list');
  if (!list) return;

  if (trackQueue.length === 0) {
    list.innerHTML = '<div class="queue-empty">No tracks in queue</div>';
    return;
  }

  const html = trackQueue.map((filePath, index) => {
    const meta = getTrackMeta(filePath);
    const title = escapeHtml(meta.title || getFileStem(filePath));
    const artist = escapeHtml(meta.artist || 'Unknown Artist');
    const isActive = index === currentTrackIndex;
    const cover = meta.cover_data_url
      ? `<img class="queue-cover" src="${meta.cover_data_url}" alt="cover" />`
      : '<div class="queue-cover"></div>';

    return `
      <div class="queue-item${isActive ? ' active' : ''}" data-queue-index="${index}">
        ${cover}
        <div class="queue-meta">
          <div class="queue-title">${title}</div>
          <div class="queue-artist">${artist}</div>
        </div>
      </div>
    `;
  }).join('');

  list.innerHTML = html;
}

function setQueueDrawerOpen(open) {
  const drawer = document.getElementById('queue-drawer');
  const overlay = document.getElementById('queue-drawer-overlay');
  if (!drawer || !overlay) return;

  isQueueDrawerOpen = open;
  drawer.classList.toggle('open', open);
  overlay.classList.toggle('open', open);
  drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
  overlay.setAttribute('aria-hidden', open ? 'false' : 'true');

  if (open) {
    renderQueueDrawer();
  }
}

function updateQueueIndicator() {
  const el = document.getElementById('queue-indicator');
  if (!el) return;
  if (trackQueue.length === 0 || currentTrackIndex < 0) {
    el.textContent = 'Track 0 of 0';
    renderQueueDrawer();
    return;
  }
  el.textContent = `Track ${currentTrackIndex + 1} of ${trackQueue.length}`;
  renderQueueDrawer();
}

function setPlayIcon(isPlaying) {
  document.getElementById('play-icon').style.display = isPlaying ? 'none' : '';
  document.getElementById('pause-icon').style.display = isPlaying ? '' : 'none';
}

function pushToQueue(filePaths) {
  for (const filePath of filePaths) {
    if (!trackQueue.includes(filePath)) {
      trackQueue.push(filePath);
      getTrackMeta(filePath);
    }
  }
  updateQueueIndicator();
}

async function prepareTrack(filePath) {
  return await prepareTrackInternal(filePath, { background: false });
}

async function prepareTrackInternal(filePath, { background = false } = {}) {
  if (preparedTrackCache.has(filePath)) {
    return preparedTrackCache.get(filePath);
  }

  if (inFlightPreparation.has(filePath)) {
    return await inFlightPreparation.get(filePath);
  }

  const prepPromise = (async () => {
    let audioPath = filePath;
    let result;

    if (window.__TAURI__) {
      if (/\.m4a$/i.test(filePath)) {
        if (!background) {
          setLoadingDetail('Transcoding ALAC audio via FFmpeg...');
        }
        const { invoke } = window.__TAURI__.core;
        audioPath = await invoke('prepare_audio', { filePath });
      }

      if (!background) {
        setLoadingDetail('Extracting lyrics and analyzing mood...');
      }
      const { invoke } = window.__TAURI__.core;
      const jsonStr = await invoke('analyze_audio', {
        filePath,
        audioPath: audioPath !== filePath ? audioPath : undefined,
      });
      result = JSON.parse(jsonStr);
    } else {
      result = getSampleData();
    }

    if (result.error) {
      throw new Error(result.error);
    }

    const prepared = { filePath, audioPath, analysis: result };
    mergeTrackMeta(filePath, result?.metadata);
    preparedTrackCache.set(filePath, prepared);
    renderQueueDrawer();
    return prepared;
  })();

  inFlightPreparation.set(filePath, prepPromise);
  try {
    return await prepPromise;
  } finally {
    inFlightPreparation.delete(filePath);
  }
}

function trimPreparedTrackCache() {
  if (currentTrackIndex < 0) return;

  for (const path of Array.from(preparedTrackCache.keys())) {
    const idx = trackQueue.indexOf(path);
    if (idx >= 0 && idx < currentTrackIndex) {
      preparedTrackCache.delete(path);
    }
  }
}

function scheduleQueuePrefetch() {
  prefetchGeneration += 1;
  trimPreparedTrackCache();

  if (!isPrefetchRunning) {
    const token = prefetchGeneration;
    void runQueuePrefetch(token);
  }
}

async function runQueuePrefetch(token) {
  isPrefetchRunning = true;
  try {
    while (token === prefetchGeneration) {
      if (currentTrackIndex < 0) break;

      const start = currentTrackIndex + 1;
      const end = Math.min(trackQueue.length - 1, start + PREFETCH_AHEAD_LIMIT - 1);

      let nextPath = null;
      for (let i = start; i <= end; i += 1) {
        const candidate = trackQueue[i];
        if (!candidate) continue;
        if (!preparedTrackCache.has(candidate) && !inFlightPreparation.has(candidate)) {
          nextPath = candidate;
          break;
        }
      }

      if (!nextPath) {
        break;
      }

      try {
        await prepareTrackInternal(nextPath, { background: true });
        trimPreparedTrackCache();
      } catch (err) {
        console.warn('Background prefetch failed for track:', nextPath, err);
      }
    }
  } finally {
    isPrefetchRunning = false;
    if (token !== prefetchGeneration) {
      const newToken = prefetchGeneration;
      void runQueuePrefetch(newToken);
    }
  }
}

// ============================================
// Visualizer Initialization
// ============================================
// audioPath: pre-transcoded WAV (or same as filePath for non-M4A files)
async function initializeVisualizer(filePath, audioPath = filePath, autoplay = true) {
  const container = document.getElementById('canvas-container');

  // Initialize Three.js scene (only once)
  if (!isVisualizerInitialized) {
    sceneManager = new SceneManager();
    sceneManager.mount(container);

    moodBackground = new MoodBackground(sceneManager.scene);
    typographyManager = new TypographyManager(sceneManager.scene, sceneManager.camera);
    audioPlayer = new AudioPlayer();
    audioPlayer.onEnded(async () => {
      if (currentTrackIndex >= 0 && currentTrackIndex < trackQueue.length - 1) {
        await playTrackAt(currentTrackIndex + 1, true);
      } else {
        setPlayIcon(false);
      }
    });

    const volumeSlider = document.getElementById('volume-slider');
    if (volumeSlider) {
      audioPlayer.volume = Number(volumeSlider.value || 100) / 100;
    }

    isVisualizerInitialized = true;
  } else {
    // Reset for new song
    typographyManager.clear();
    moodBackground.setMood('romantic');
  }

  // Set up sync engine with analysis data
  const lyrics = analysisData.lyrics || [];
  const moodTimeline = analysisData.mood_timeline || [];
  const songMood = resolveSongMood(analysisData);
  currentMood = songMood;

  syncEngine = new SyncEngine(lyrics, moodTimeline);

  // Handle lyric changes
  syncEngine.onLyricChange((lyricEntry, index, previousEntry) => {
    if (lyricEntry) {
      const duration = (lyricEntry.end || lyricEntry.start + 3) - lyricEntry.start;
      typographyManager.showLine(lyricEntry.text, currentMood, duration);

      if (previousEntry) {
        typographyManager.showPreviousLine(previousEntry.text);
      }
    }
  });

  // Song mood is intentionally fixed for the full track.
  moodBackground.setMood(currentMood);
  const moodIndicator = document.getElementById('mood-indicator');
  if (moodIndicator) moodIndicator.textContent = currentMood;

  // Load audio — audioPath is already the transcoded WAV for M4A files
  let audioUrl = audioPath;
  if (window.__TAURI__) {
    try {
      const { convertFileSrc } = window.__TAURI__.core;
      audioUrl = convertFileSrc(audioPath);
    } catch (e) {
      console.warn('convertFileSrc failed, using raw path:', e);
    }
  }

  try {
    await audioPlayer.loadFile(audioUrl);
  } catch (err) {
    console.warn('Failed to load audio (will continue without audio):', err);
  }

  // Update total time display
  updateTimeDisplay();

  // Register update callbacks on the scene manager's loop
  if (!updateLoopRegistered) {
    sceneManager.onUpdate((dt) => {
      // Update sync engine with current audio time
      if (audioPlayer && audioPlayer.isPlaying && syncEngine) {
        const currentTime = audioPlayer.getCurrentTime();
        syncEngine.update(currentTime);
        updateProgressBar(currentTime, audioPlayer.getDuration());
      }

      // Get real-time audio data for reactive visuals
      let frequencyData = null;
      if (audioPlayer && audioPlayer.isPlaying) {
        frequencyData = audioPlayer.getFrequencyData();

        // Detect beat from bass frequencies
        if (frequencyData && frequencyData.length > 0) {
          const bassAvg = (frequencyData[0] + frequencyData[1] + frequencyData[2] + frequencyData[3]) / 4;
          if (bassAvg > 200) {
            moodBackground.triggerBeat();
          }
        }
      }

      // Update mood background
      if (moodBackground) {
        moodBackground.update(dt, frequencyData);
      }

      // Update typography
      if (typographyManager) {
        typographyManager.update(dt);
      }
    });
    updateLoopRegistered = true;
  }

  // Start the render loop
  sceneManager.start();

  // Show visualizer screen
  showScreen('visualizer-screen');

  if (autoplay) {
    await audioPlayer.play();
    setPlayIcon(true);
  } else {
    setPlayIcon(false);
  }
}

async function playTrackAt(index, autoplay = true) {
  if (index < 0 || index >= trackQueue.length) return;

  showScreen('loading-screen');
  setLoadingDetail(`Preparing ${index + 1}/${trackQueue.length}: ${getFileLabel(trackQueue[index])}`);

  try {
    const prepared = await prepareTrack(trackQueue[index]);
    currentTrackIndex = index;
    analysisData = prepared.analysis;
    await initializeVisualizer(prepared.filePath, prepared.audioPath, autoplay);
    updateQueueIndicator();
    scheduleQueuePrefetch();
  } catch (err) {
    console.error('Track load error:', err);
    alert(`Error: ${err.message || err}`);
    showScreen('upload-screen');
  }
}

async function startQueue(filePaths) {
  const normalized = filePaths.filter(Boolean);
  if (normalized.length === 0) return;

  trackQueue.length = 0;
  preparedTrackCache.clear();
  inFlightPreparation.clear();
  trackMetaCache.clear();
  normalized.forEach((p) => trackQueue.push(p));
  normalized.forEach((p) => getTrackMeta(p));
  hydrateTrackMetadata(normalized).catch((err) => {
    console.warn('Queue metadata hydration failed:', err);
  });
  currentTrackIndex = 0;
  updateQueueIndicator();
  await playTrackAt(0, true);
  scheduleQueuePrefetch();
}

async function addToQueueFromSelection(filePaths) {
  const normalized = filePaths.filter(Boolean);
  if (normalized.length === 0) return;

  const hadTracks = trackQueue.length > 0;
  pushToQueue(normalized);
  hydrateTrackMetadata(normalized).catch((err) => {
    console.warn('Added queue metadata hydration failed:', err);
  });

  if (!hadTracks) {
    currentTrackIndex = 0;
    await playTrackAt(0, true);
  }

  scheduleQueuePrefetch();
}

// ============================================
// UI Updates
// ============================================
function formatTime(seconds) {
  if (!seconds || isNaN(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function updateTimeDisplay() {
  const duration = audioPlayer ? audioPlayer.getDuration() : 0;
  document.getElementById('total-time').textContent = formatTime(duration);
}

function updateProgressBar(currentTime, duration) {
  if (!duration) return;
  const pct = (currentTime / duration) * 100;
  document.getElementById('progress-fill').style.width = `${pct}%`;
  document.getElementById('current-time').textContent = formatTime(currentTime);
}

function togglePlayPause() {
  if (!audioPlayer) return;

  if (audioPlayer.isPlaying) {
    audioPlayer.pause();
    setPlayIcon(false);
  } else {
    audioPlayer.play().catch(err => {
      console.error('Failed to play audio:', err);
    });
    setPlayIcon(true);
  }
}

async function pickAudioFiles({ multiple = true } = {}) {
  if (window.__TAURI__) {
    const { open } = window.__TAURI__.dialog;
    const selected = await open({
      multiple,
      filters: [{
        name: 'Audio Files',
        extensions: ['mp3', 'flac', 'wav', 'm4a', 'ogg', 'wma', 'aac', 'opus']
      }]
    });
    return normalizeSelectedPaths(selected);
  }

  return await new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multiple;
    input.accept = '.mp3,.flac,.wav,.m4a,.ogg,.wma,.aac,.opus';
    input.onchange = (e) => {
      const files = Array.from(e.target.files || []);
      const paths = files.map((file) => URL.createObjectURL(file));
      resolve(paths);
    };
    input.click();
  });
}

// ============================================
// Event Listeners
// ============================================
document.addEventListener('DOMContentLoaded', () => {
  showScreen('upload-screen');
  updateLyricSafeArea();
  window.addEventListener('resize', updateLyricSafeArea);

  // Browse button
  const browseBtn = document.getElementById('browse-btn');
  browseBtn.addEventListener('click', async () => {
    try {
      const files = await pickAudioFiles({ multiple: true });
      await startQueue(files);
    } catch (err) {
      console.error('File dialog error:', err);
    }
  });

  const queueDrawerBtn = document.getElementById('queue-drawer-btn');
  const drawerAddBtn = document.getElementById('drawer-add-btn');
  const queueOverlay = document.getElementById('queue-drawer-overlay');
  const queueList = document.getElementById('queue-list');

  queueDrawerBtn.addEventListener('click', () => {
    setQueueDrawerOpen(!isQueueDrawerOpen);
  });

  queueOverlay.addEventListener('click', () => {
    setQueueDrawerOpen(false);
  });

  queueList.addEventListener('click', async (e) => {
    const item = e.target.closest('[data-queue-index]');
    if (!item) return;
    const idx = Number(item.getAttribute('data-queue-index'));
    if (Number.isNaN(idx)) return;
    setQueueDrawerOpen(false);
    await playTrackAt(idx, true);
  });

  drawerAddBtn.addEventListener('click', async () => {
    try {
      const files = await pickAudioFiles({ multiple: true });
      await addToQueueFromSelection(files);
      setQueueDrawerOpen(true);
    } catch (err) {
      console.error('Add queue dialog error:', err);
    }
  });

  // Play/Pause button
  document.getElementById('play-pause-btn').addEventListener('click', togglePlayPause);

  document.getElementById('prev-track-btn').addEventListener('click', async () => {
    await playTrackAt(Math.max(0, currentTrackIndex - 1), true);
  });

  document.getElementById('next-track-btn').addEventListener('click', async () => {
    await playTrackAt(Math.min(trackQueue.length - 1, currentTrackIndex + 1), true);
  });

  const volumeSlider = document.getElementById('volume-slider');
  const syncVolumeTrack = () => {
    volumeSlider.style.setProperty('--volume-pct', `${volumeSlider.value}%`);
  };
  syncVolumeTrack();
  volumeSlider.addEventListener('input', () => {
    syncVolumeTrack();
    if (audioPlayer) {
      audioPlayer.volume = Number(volumeSlider.value || 100) / 100;
    }
  });

  // Back button
  document.getElementById('back-btn').addEventListener('click', () => {
    if (audioPlayer) audioPlayer.stop();
    if (sceneManager) sceneManager.stop();
    if (typographyManager) typographyManager.clear();
    setPlayIcon(false);
    document.getElementById('progress-fill').style.width = '0%';
    document.getElementById('current-time').textContent = '0:00';
    document.getElementById('total-time').textContent = '0:00';

    trackQueue.length = 0;
    preparedTrackCache.clear();
    inFlightPreparation.clear();
    trackMetaCache.clear();
    currentTrackIndex = -1;
    updateQueueIndicator();
    setQueueDrawerOpen(false);

    showScreen('upload-screen');
    updateLyricSafeArea();
  });

  // Progress bar seeking
  const progressContainer = document.getElementById('progress-container');
  progressContainer.addEventListener('click', (e) => {
    if (!audioPlayer || !audioPlayer.getDuration()) return;
    const rect = progressContainer.getBoundingClientRect();
    const pct = (e.clientX - rect.left) / rect.width;
    const seekTime = pct * audioPlayer.getDuration();
    audioPlayer.seek(seekTime);
    if (syncEngine) {
      syncEngine.reset();
      syncEngine.update(seekTime);
    }
    updateProgressBar(seekTime, audioPlayer.getDuration());
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlayPause();
    }
  });

  // Drag and drop
  document.body.addEventListener('dragover', (e) => {
    e.preventDefault();
    document.body.classList.add('drag-over');
  });

  document.body.addEventListener('dragleave', () => {
    document.body.classList.remove('drag-over');
  });

  document.body.addEventListener('drop', (e) => {
    e.preventDefault();
    document.body.classList.remove('drag-over');

    const files = Array.from(e.dataTransfer.files || []);
    const paths = files
      .map((file) => file.path || URL.createObjectURL(file))
      .filter(Boolean);

    startQueue(paths).catch((err) => {
      console.error('Drop queue error:', err);
    });
  });

  updateQueueIndicator();
  renderQueueDrawer();
});

// ============================================
// Sample Data (for browser testing without Tauri)
// ============================================
function getSampleData() {
  return {
    metadata: {
      duration_seconds: 30,
      bpm: 90,
      overall_mood: 'romantic'
    },
    lyrics: [
      { text: "Tum hi ho", start: 2.0, end: 5.0, type: "sentence", line_index: 0 },
      { text: "Ab tum hi ho", start: 5.5, end: 8.5, type: "sentence", line_index: 1 },
      { text: "Zindagi ab tum hi ho", start: 9.0, end: 13.0, type: "sentence", line_index: 2 },
      { text: "Chain bhi mera dard bhi", start: 14.0, end: 17.5, type: "sentence", line_index: 3 },
      { text: "Meri aashiqui ab tum hi ho", start: 18.0, end: 22.0, type: "sentence", line_index: 4 },
      { text: "Tum hi ho tum hi ho", start: 23.0, end: 27.0, type: "sentence", line_index: 5 },
    ],
    lyrics_source: "sample",
    mood_timeline: [
      { start: 0, end: 10, mood: "romantic", energy: 0.3, intensity: 0.3 },
      { start: 10, end: 20, mood: "melancholic", energy: 0.5, intensity: 0.5 },
      { start: 20, end: 30, mood: "dramatic", energy: 0.7, intensity: 0.7 },
    ]
  };
}

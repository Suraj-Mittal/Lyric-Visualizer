/**
 * AudioPlayer — Web Audio API wrapper for the Lyric Visualizer.
 *
 * Uses HTMLAudioElement + createMediaElementSource so playback goes through
 * the OS media pipeline (Windows Media Foundation on Windows), which supports
 * ALAC, AAC, MP3, FLAC, WAV, and more — unlike decodeAudioData which lacks
 * ALAC support.
 *
 * Audio is fetched as a Blob first to create a same-origin blob URL, which
 * avoids CORS issues when connecting to the Web Audio API analyser node.
 */
class AudioPlayer {
  constructor() {
    /** @type {AudioContext|null} */
    this._ctx = null;
    /** @type {HTMLAudioElement|null} */
    this._audioElement = null;
    /** @type {MediaElementAudioSourceNode|null} */
    this._mediaSource = null;
    /** @type {GainNode|null} */
    this._gainNode = null;
    /** @type {AnalyserNode|null} */
    this._analyser = null;

    /** Blob URL created from the fetched audio file — revoked on next load */
    this._blobUrl = null;

    this._isPlaying = false;

    // Callbacks
    this._onTimeUpdateCb = null;
    this._onEndedCb = null;
    this._rafId = null;

    // Volume
    this._volume = 1;
  }

  // ── Public properties ──────────────────────────────────

  get isPlaying() {
    return this._isPlaying;
  }

  get duration() {
    return this._audioElement ? (this._audioElement.duration || 0) : 0;
  }

  get volume() {
    return this._volume;
  }

  set volume(v) {
    this._volume = Math.max(0, Math.min(1, v));
    if (this._audioElement) {
      this._audioElement.volume = this._volume;
    }
  }

  // ── Core methods ───────────────────────────────────────

  /**
   * Load an audio file from a URL (supports Tauri asset:// URLs).
   *
   * The file is fetched as a Blob and a same-origin blob URL is created so
   * that createMediaElementSource works without CORS issues. Playback is
   * handled by the <audio> element, which uses the OS media pipeline and
   * therefore supports ALAC/M4A files on Windows.
   *
   * @param {string} url
   */
  async loadFile(url) {
    await this._ensureContext();
    this.stop();

    // Fetch the audio file as raw bytes
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: Failed to fetch audio file`);
    }
    const blob = await response.blob();

    // Revoke the previous blob URL to free memory
    if (this._blobUrl) {
      URL.revokeObjectURL(this._blobUrl);
      this._blobUrl = null;
    }

    // Disconnect the previous media source node
    if (this._mediaSource) {
      this._mediaSource.disconnect();
      this._mediaSource = null;
    }

    // Create a same-origin blob URL — avoids CORS issues with
    // createMediaElementSource and lets the <audio> element decode ALAC
    // via the OS media pipeline instead of the Web Audio decoder
    this._blobUrl = URL.createObjectURL(blob);

    // Create a fresh <audio> element each load (createMediaElementSource can
    // only be called once per element and cannot be reused)
    this._audioElement = new Audio();
    this._audioElement.src = this._blobUrl;
    this._audioElement.preload = 'metadata';
    this._audioElement.volume = this._volume;
    this._audioElement.onended = () => this._handleEnded();

    // Wire the element into the Web Audio graph
    this._mediaSource = this._ctx.createMediaElementSource(this._audioElement);
    this._mediaSource.connect(this._analyser);

    // Wait for the browser to read duration and confirm the codec is supported
    await new Promise((resolve, reject) => {
      this._audioElement.addEventListener('loadedmetadata', resolve, { once: true });
      this._audioElement.addEventListener('error', () => {
        const err = this._audioElement.error;
        const code = err ? err.code : '?';
        const msg = err ? err.message : 'unknown error';
        reject(new Error(`Audio element error (code ${code}): ${msg}`));
      }, { once: true });
    });
  }

  /** Start or resume playback. */
  async play() {
    if (!this._audioElement || this._isPlaying) return;
    await this._ensureContext();
    await this._audioElement.play();
    this._isPlaying = true;
    this._startTimeLoop();
  }

  /** Pause playback (resumable). */
  pause() {
    if (!this._isPlaying) return;
    this._audioElement.pause();
    this._isPlaying = false;
    this._stopTimeLoop();
  }

  /** Stop playback and reset to beginning. */
  stop() {
    if (this._audioElement) {
      this._audioElement.pause();
      this._audioElement.currentTime = 0;
    }
    this._isPlaying = false;
    this._stopTimeLoop();
  }

  /**
   * Seek to a position in seconds.
   * @param {number} time
   */
  seek(time) {
    if (this._audioElement) {
      this._audioElement.currentTime = Math.max(0, Math.min(time, this.duration));
    }
  }

  /**
   * Current playback position in seconds.
   * @returns {number}
   */
  getCurrentTime() {
    return this._audioElement ? this._audioElement.currentTime : 0;
  }

  /**
   * Get the duration of the loaded audio.
   * @returns {number}
   */
  getDuration() {
    return this.duration;
  }

  /**
   * Returns the current frequency data as a Uint8Array (0–255).
   * @returns {Uint8Array}
   */
  getFrequencyData() {
    if (!this._analyser) return new Uint8Array(0);
    const data = new Uint8Array(this._analyser.frequencyBinCount);
    this._analyser.getByteFrequencyData(data);
    return data;
  }

  /**
   * Register a per-frame time update callback.
   * @param {(currentTime: number) => void} callback
   */
  onTimeUpdate(callback) {
    this._onTimeUpdateCb = callback;
  }

  /**
   * Register a callback for when playback ends.
   * @param {() => void} callback
   */
  onEnded(callback) {
    this._onEndedCb = callback;
  }

  /** Clean up all resources. */
  dispose() {
    this.stop();
    if (this._mediaSource) {
      this._mediaSource.disconnect();
      this._mediaSource = null;
    }
    if (this._blobUrl) {
      URL.revokeObjectURL(this._blobUrl);
      this._blobUrl = null;
    }
    if (this._ctx) {
      this._ctx.close();
      this._ctx = null;
    }
  }

  // ── Private ────────────────────────────────────────────

  async _ensureContext() {
    if (!this._ctx) {
      this._ctx = new AudioContext();
    }
    if (this._ctx.state === 'suspended') {
      await this._ctx.resume();
    }
    if (!this._analyser) {
      this._analyser = this._ctx.createAnalyser();
      this._analyser.fftSize = 256;

      this._gainNode = this._ctx.createGain();
      this._gainNode.gain.setValueAtTime(this._volume, this._ctx.currentTime);

      this._analyser.connect(this._gainNode);
      this._gainNode.connect(this._ctx.destination);
    }
  }

  _stopSource() {
    // No-op: kept for backward compatibility — playback is now managed by
    // the HTMLAudioElement rather than an AudioBufferSourceNode.
  }

  _handleEnded() {
    // Only fire if we weren't manually stopped / seeked
    if (!this._isPlaying) return;
    this._isPlaying = false;
    this._stopTimeLoop();
    if (this._onEndedCb) this._onEndedCb();
  }

  _startTimeLoop() {
    this._stopTimeLoop();
    const tick = () => {
      if (!this._isPlaying) return;
      if (this._onTimeUpdateCb) {
        this._onTimeUpdateCb(this.getCurrentTime());
      }
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  _stopTimeLoop() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }
}

export default AudioPlayer;

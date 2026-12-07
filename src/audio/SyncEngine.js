/**
 * SyncEngine — Synchronizes lyrics display and mood transitions with audio time.
 *
 * @param {Array<{text: string, start: number, end: number}>} lyricsData
 * @param {Array<{start: number, end: number, mood: string, energy: number}>} moodTimeline
 */
class SyncEngine {
  /**
   * @param {Array<{text: string, start: number, end: number}>} lyricsData
   * @param {Array<{start: number, end: number, mood: string, energy: number}>} moodTimeline
   */
  constructor(lyricsData = [], moodTimeline = []) {
    /** @type {Array<{text: string, start: number, end: number}>} */
    this.lyricsData = lyricsData;

    /** @type {Array<{start: number, end: number, mood: string, energy: number}>} */
    this.moodTimeline = moodTimeline;

    // Current indices
    this._currentLyricIndex = -1;
    this._currentMoodIndex = -1;

    // Callbacks
    this._onLyricChangeCbs = [];
    this._onMoodChangeCbs = [];
  }

  // ── Public API ─────────────────────────────────────────

  /**
   * Call every frame with the current playback time.
   * @param {number} currentTime — seconds
   */
  update(currentTime) {
    this._checkLyric(currentTime);
    this._checkMood(currentTime);
  }

  /**
   * Returns the mood object for the given time, or a neutral default.
   * @param {number} currentTime
   * @returns {{start: number, end: number, mood: string, energy: number}}
   */
  getCurrentMood(currentTime) {
    for (const entry of this.moodTimeline) {
      if (currentTime >= entry.start && currentTime < entry.end) {
        return entry;
      }
    }
    return { start: 0, end: Infinity, mood: 'romantic', energy: 0.3 };
  }

  /**
   * Returns the current lyric for the given time, or null.
   * @param {number} currentTime
   * @returns {{text: string, start: number, end: number}|null}
   */
  getCurrentLyric(currentTime) {
    for (const line of this.lyricsData) {
      if (currentTime >= line.start && currentTime < line.end) {
        return line;
      }
    }
    return null;
  }

  /**
   * Register a callback that fires when a new lyric line should appear.
   * @param {(lyric: {text: string, start: number, end: number}, index: number, previousLyric: {text: string, start: number, end: number}|null) => void} callback
   */
  onLyricChange(callback) {
    this._onLyricChangeCbs.push(callback);
  }

  /**
   * Register a callback that fires when the mood changes.
   * @param {(mood: {start: number, end: number, mood: string, energy: number}) => void} callback
   */
  onMoodChange(callback) {
    this._onMoodChangeCbs.push(callback);
  }

  /**
   * Replace lyrics data (e.g. when loading a new song).
   * @param {Array<{text: string, start: number, end: number}>} lyricsData
   */
  setLyrics(lyricsData) {
    this.lyricsData = lyricsData;
    this._currentLyricIndex = -1;
  }

  /**
   * Replace mood timeline.
   * @param {Array<{start: number, end: number, mood: string, energy: number}>} moodTimeline
   */
  setMoodTimeline(moodTimeline) {
    this.moodTimeline = moodTimeline;
    this._currentMoodIndex = -1;
  }

  /**
   * Reset state (e.g. on seek or stop).
   */
  reset() {
    this._currentLyricIndex = -1;
    this._currentMoodIndex = -1;
  }

  // ── Private ────────────────────────────────────────────

  _checkLyric(t) {
    let foundIndex = -1;
    for (let i = 0; i < this.lyricsData.length; i++) {
      const line = this.lyricsData[i];
      if (t >= line.start && t < line.end) {
        foundIndex = i;
        break;
      }
    }

    if (foundIndex !== this._currentLyricIndex) {
      const prevIndex = this._currentLyricIndex;
      this._currentLyricIndex = foundIndex;

      if (foundIndex >= 0) {
        const lyric = this.lyricsData[foundIndex];
        const prevLyric = prevIndex >= 0 ? this.lyricsData[prevIndex] : null;
        for (const cb of this._onLyricChangeCbs) {
          cb(lyric, foundIndex, prevLyric);
        }
      }
    }
  }

  _checkMood(t) {
    let foundIndex = -1;
    for (let i = 0; i < this.moodTimeline.length; i++) {
      const entry = this.moodTimeline[i];
      if (t >= entry.start && t < entry.end) {
        foundIndex = i;
        break;
      }
    }

    if (foundIndex !== this._currentMoodIndex) {
      this._currentMoodIndex = foundIndex;
      if (foundIndex >= 0) {
        const mood = this.moodTimeline[foundIndex];
        for (const cb of this._onMoodChangeCbs) {
          cb(mood);
        }
      }
    }
  }
}

export default SyncEngine;

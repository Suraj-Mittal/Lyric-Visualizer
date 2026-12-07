/**
 * MoodMapper — Maps mood names to visual parameter configurations.
 *
 * Each mood config drives typography, animation presets, particle behavior,
 * and timing multipliers for a cohesive visual feel.
 *
 * Moods: romantic, melancholic, energetic, dramatic
 */

const MOOD_CONFIGS = {
  romantic: {
    fontWeight: 300,
    entryAnimation: 'fadeFloat',
    exitAnimation: 'dissolveUp',
    particleBehavior: 'romantic',
    textScale: 1.0,
    animationSpeed: 0.8,
  },
  melancholic: {
    fontWeight: 200,
    entryAnimation: 'slowMaterialize',
    exitAnimation: 'fadeOut',
    particleBehavior: 'melancholic',
    textScale: 0.9,
    animationSpeed: 0.6,
  },
  energetic: {
    fontWeight: 800,
    entryAnimation: 'snapSlam',
    exitAnimation: 'flyOff',
    particleBehavior: 'energetic',
    textScale: 1.2,
    animationSpeed: 1.5,
  },
  dramatic: {
    fontWeight: 700,
    entryAnimation: 'heavyDescend',
    exitAnimation: 'scatterApart',
    particleBehavior: 'dramatic',
    textScale: 1.1,
    animationSpeed: 1.0,
  },
};

/** Default fallback config (romantic feel). */
const DEFAULT_CONFIG = MOOD_CONFIGS.romantic;

/**
 * Get the visual configuration for a mood.
 *
 * @param {string} moodName — one of: romantic, melancholic, energetic, dramatic
 * @returns {{
 *   fontWeight: number,
 *   entryAnimation: string,
 *   exitAnimation: string,
 *   particleBehavior: string,
 *   textScale: number,
 *   animationSpeed: number,
 * }}
 */
export function getMoodConfig(moodName) {
  return MOOD_CONFIGS[moodName] || DEFAULT_CONFIG;
}

/**
 * Get all available mood names.
 * @returns {string[]}
 */
export function getMoodNames() {
  return Object.keys(MOOD_CONFIGS);
}

/**
 * Interpolate between two mood configs by a factor (0..1).
 * Useful for smooth mood transitions.
 *
 * @param {string} fromMood
 * @param {string} toMood
 * @param {number} t — 0 = fully `from`, 1 = fully `to`
 * @returns {object}
 */
export function lerpMoodConfig(fromMood, toMood, t) {
  const a = getMoodConfig(fromMood);
  const b = getMoodConfig(toMood);
  const lerp = (x, y, f) => x + (y - x) * f;

  return {
    fontWeight: Math.round(lerp(a.fontWeight, b.fontWeight, t)),
    entryAnimation: t < 0.5 ? a.entryAnimation : b.entryAnimation,
    exitAnimation: t < 0.5 ? a.exitAnimation : b.exitAnimation,
    particleBehavior: t < 0.5 ? a.particleBehavior : b.particleBehavior,
    textScale: lerp(a.textScale, b.textScale, t),
    animationSpeed: lerp(a.animationSpeed, b.animationSpeed, t),
  };
}

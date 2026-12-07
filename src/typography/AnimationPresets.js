import gsap from 'gsap';

/**
 * AnimationPresets � Three motion templates for the Kinetic Typography Engine.
 *
 * All functions operate on DOM elements (not Three.js meshes).
 * GSAP drives every animation; CSS handles static layout.
 *
 * Template A  (Ambient / Ballad)   ? romantic, melancholic
 *   Soft blur resolves to crisp. Letter-spacing contracts on entry,
 *   gently expands again as the line ages. Exit: blur out + drift up.
 *
 * Template B  (Groove / Mid-tempo) ? dramatic
 *   Vertical clip-path curtain: text is revealed top-to-bottom in one
 *   clean stroke. Exit: curtain sweeps back up.
 *
 * Template C  (Dynamic / Energetic) ? energetic
 *   Hard snap from left: text slides in fast and locks with a brief
 *   elastic settle. Exit: instant wipe to the right.
 *
 * Public surface:
 *   enter(el, template, duration) ? gsap.core.Timeline
 *   exit(el, template, onComplete) ? void  (removes el when done)
 */

// -- Template A ----------------------------------------------------------------

function templateA_enter(el, duration = 1.4) {
  gsap.set(el, {
    opacity: 0,
    filter: 'blur(18px)',
    letterSpacing: '0.22em',
    y: 14,
  });

  return gsap.timeline()
    .to(el, {
      opacity: 1,
      filter: 'blur(0px)',
      letterSpacing: '-0.01em',
      y: 0,
      duration: duration * 0.7,
      ease: 'power2.out',
    })
    // Gentle living drift � letter-spacing slowly opens again while active
    .to(el, {
      letterSpacing: '0.04em',
      duration: duration * 0.3,
      ease: 'sine.inOut',
    });
}

function templateA_exit(el, duration = 0.9, onComplete) {
  return gsap.timeline({ onComplete })
    .to(el, {
      opacity: 0,
      filter: 'blur(14px)',
      y: -22,
      letterSpacing: '0.08em',
      duration,
      ease: 'power2.inOut',
    });
}

// -- Template B ----------------------------------------------------------------

function templateB_enter(el, duration = 0.85) {
  // Reveal top ? bottom: clip bottom edge from 100% ? 0%
  gsap.set(el, {
    clipPath: 'inset(0% 0% 100% 0%)',
    opacity: 1,
    filter: 'none',
    y: 0,
  });

  return gsap.to(el, {
    clipPath: 'inset(0% 0% 0% 0%)',
    duration,
    ease: 'power3.out',
  });
}

function templateB_exit(el, duration = 0.55, onComplete) {
  // Wipe top ? bottom: clip from top
  return gsap.timeline({ onComplete })
    .to(el, {
      clipPath: 'inset(100% 0% 0% 0%)',
      duration,
      ease: 'power3.in',
    });
}

// -- Template C ----------------------------------------------------------------

function templateC_enter(el, duration = 0.5) {
  gsap.set(el, {
    opacity: 0,
    x: -70,
    skewX: -4,
  });

  return gsap.timeline()
    .to(el, {
      opacity: 1,
      x: 0,
      skewX: 0,
      duration: duration * 0.45,
      ease: 'power4.out',
    })
    // Micro elastic settle
    .to(el, {
      x: 0,
      duration: duration * 0.55,
      ease: 'elastic.out(1.1, 0.5)',
    });
}

function templateC_exit(el, duration = 0.25, onComplete) {
  return gsap.timeline({ onComplete })
    .to(el, {
      x: 80,
      opacity: 0,
      skewX: 3,
      duration,
      ease: 'power3.in',
    });
}

// -- Word-by-word staggered animation ----------------------------------------

/**
 * Animates individual word elements in staggered sequence.
 * Spreads words across the full duration for natural speech-like reveal.
 * @param {HTMLElement[]} wordElements - Array of .lyric-word spans
 * @param {'A'|'B'|'C'} template
 * @param {number} totalDuration - Total time for all words to appear
 * @param {number} perWordDuration - Animation duration for each individual word
 * @returns {gsap.core.Timeline}
 */
function animateWordsByTemplate(wordElements, template, totalDuration, perWordDuration = 0.08) {
  if (!wordElements || wordElements.length === 0) return gsap.timeline();
  
  const tl = gsap.timeline();
  const wordCount = wordElements.length;
  
  // Calculate stagger so words are evenly distributed across totalDuration
  // This makes the last word start near the end, so all words finish by totalDuration
  const staggerDelay = totalDuration / Math.max(wordCount, 1);
  
  // Ensure individual word animation isn't too fast
  const wordAnimDuration = Math.min(perWordDuration, staggerDelay * 0.9);
  
  // Set initial state for all words
  gsap.set(wordElements, {
    opacity: 0,
  });
  
  // Template-specific word animation
  if (template === 'A') {
    // Subtle scale + fade (romantic template)
    gsap.set(wordElements, { scale: 0.85, y: 8 });
    tl.to(wordElements, {
      opacity: 1,
      scale: 1,
      y: 0,
      duration: wordAnimDuration,
      ease: 'back.out(1.4)',
      stagger: staggerDelay,
    });
  } else if (template === 'B') {
    // Top-to-bottom clip for each word (dramatic template)
    gsap.set(wordElements, { clipPath: 'inset(100% 0% 0% 0%)' });
    tl.to(wordElements, {
      opacity: 1,
      clipPath: 'inset(0% 0% 0% 0%)',
      duration: wordAnimDuration,
      ease: 'power2.out',
      stagger: staggerDelay,
    });
  } else if (template === 'C') {
    // Left slide + snap (energetic template)
    gsap.set(wordElements, { x: -30, scaleX: 0.8 });
    tl.to(wordElements, {
      opacity: 1,
      x: 0,
      scaleX: 1,
      duration: wordAnimDuration,
      ease: 'elastic.out(1.2, 0.4)',
      stagger: staggerDelay,
    });
  }
  
  return tl;
}

// -- Public dispatch -----------------------------------------------------------

/**
 * Run the entrance animation for the given template.
 * @param {HTMLElement} el
 * @param {'A'|'B'|'C'} template
 * @param {number} duration
 * @returns {gsap.core.Timeline}
 */
export function enter(el, template, duration) {
  switch (template) {
    case 'B': return templateB_enter(el, duration);
    case 'C': return templateC_enter(el, duration);
    default:  return templateA_enter(el, duration);
  }
}

/**
 * Run the exit animation for the given template, then call onComplete.
 * @param {HTMLElement} el
 * @param {'A'|'B'|'C'} template
 * @param {() => void} onComplete
 */
export function exit(el, template, onComplete) {
  switch (template) {
    case 'B': templateB_exit(el, 0.55, onComplete); break;
    case 'C': templateC_exit(el, 0.25, onComplete); break;
    default:  templateA_exit(el, 0.85, onComplete); break;
  }
}

/**
 * Animate words appearing one-by-one with stagger effect.
 * @param {HTMLElement[]} wordElements - Array of word span elements
 * @param {'A'|'B'|'C'} template
 * @param {number} totalDuration - Total time for all words to appear
 * @param {number} perWordDuration - Individual word animation duration (default 0.08s)
 * @returns {gsap.core.Timeline}
 */
export function enterWordsStaggered(wordElements, template, totalDuration = 0.15, perWordDuration = 0.08) {
  return animateWordsByTemplate(wordElements, template, totalDuration, perWordDuration);
}

// -- Legacy Three.js exports (kept so any stale imports don't crash) ----------
// These are no-ops / stubs. TypographyManager no longer calls them.
export const fadeFloat       = () => {};
export const slowMaterialize = () => {};
export const snapSlam        = () => {};
export const heavyDescend    = () => {};
export const fadeOut         = () => {};
export const scatterApart    = () => {};
export const flyOff          = () => {};
export const dissolveUp      = () => {};

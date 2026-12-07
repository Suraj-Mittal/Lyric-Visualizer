"""
Mood Classifier — Rule-based mood classification for Hindi music.

Maps audio features to 4 mood categories:
  - romantic  🌹  (warm, gentle, moderate tempo)
  - melancholic 🌧️ (slow, minor key, low energy)
  - energetic ⚡ (fast, high energy, bright)
  - dramatic  🔥 (powerful, high contrast, intense)

Uses a scoring system rather than hard thresholds
for smoother classification.
"""


# Mood scoring weights
MOOD_PROFILES = {
    "romantic": {
        "energy_range": (0.2, 0.55),
        "bpm_range": (60, 110),
        "brightness_range": (0.15, 0.45),
        "key_mode_preference": None,  # No strong preference
        "contrast_range": (0.0, 30.0),
    },
    "melancholic": {
        "energy_range": (0.05, 0.4),
        "bpm_range": (50, 95),
        "brightness_range": (0.05, 0.35),
        "key_mode_preference": "minor",
        "contrast_range": (0.0, 25.0),
    },
    "energetic": {
        "energy_range": (0.5, 1.0),
        "bpm_range": (110, 200),
        "brightness_range": (0.35, 1.0),
        "key_mode_preference": "major",
        "contrast_range": (20.0, 100.0),
    },
    "dramatic": {
        "energy_range": (0.45, 0.9),
        "bpm_range": (70, 140),
        "brightness_range": (0.2, 0.55),
        "key_mode_preference": "minor",
        "contrast_range": (25.0, 100.0),
    },
}


def _score_range(value: float, range_tuple: tuple) -> float:
    """Score how well a value fits within a range. Returns 0-1."""
    low, high = range_tuple
    if low <= value <= high:
        # Peak score at center of range
        center = (low + high) / 2
        half_width = (high - low) / 2
        if half_width == 0:
            return 1.0
        distance = abs(value - center) / half_width
        return 1.0 - (distance * 0.5)  # 0.5 to 1.0 within range
    else:
        # Penalty for being outside range
        if value < low:
            distance = (low - value) / max(low, 0.01)
        else:
            distance = (value - high) / max(high, 0.01)
        return max(0.0, 0.5 - distance)


def classify_segment(segment: dict) -> dict:
    """
    Classify a single audio segment into a mood category.

    Returns mood label and confidence scores for all moods.
    """
    energy = segment.get("energy_normalized", segment.get("energy", 0.3))
    bpm = segment.get("local_bpm", 100)
    brightness = segment.get("brightness", 0.3)
    contrast = segment.get("contrast", 20)
    key_mode = segment.get("key_mode", "major")

    scores = {}

    for mood, profile in MOOD_PROFILES.items():
        score = 0.0

        # Energy fit (weight: 0.3)
        score += 0.3 * _score_range(energy, profile["energy_range"])

        # BPM fit (weight: 0.25)
        score += 0.25 * _score_range(bpm, profile["bpm_range"])

        # Brightness fit (weight: 0.2)
        score += 0.2 * _score_range(brightness, profile["brightness_range"])

        # Contrast fit (weight: 0.15)
        score += 0.15 * _score_range(contrast, profile["contrast_range"])

        # Key mode preference (weight: 0.1)
        if profile["key_mode_preference"] is not None:
            if key_mode == profile["key_mode_preference"]:
                score += 0.1
            else:
                score += 0.03

        scores[mood] = round(score, 4)

    # Winner takes all
    best_mood = max(scores, key=scores.get)

    return {
        "mood": best_mood,
        "confidence": scores[best_mood],
        "scores": scores,
    }


def classify_mood_timeline(audio_features: dict) -> list:
    """
    Classify mood for each segment in the audio analysis.

    Returns a list of mood entries with timestamps.
    """
    segments = audio_features.get("segments", [])

    if not segments:
        return [{
            "start": 0.0,
            "end": audio_features.get("duration", 0),
            "mood": "romantic",
            "energy": 0.3,
            "intensity": 0.3,
        }]

    mood_timeline = []

    for segment in segments:
        classification = classify_segment(segment)

        mood_timeline.append({
            "start": segment["start"],
            "end": segment["end"],
            "mood": classification["mood"],
            "energy": segment.get("energy_normalized", segment.get("energy", 0.3)),
            "intensity": segment.get("energy_normalized", segment.get("energy", 0.3)),
            "local_bpm": segment.get("local_bpm", 100),
            "scores": classification["scores"],
        })

    return mood_timeline

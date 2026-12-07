"""
Audio Analyzer — Extracts musical features using librosa.

Provides: BPM, energy, spectral brightness, chroma/key detection,
and per-segment feature vectors for mood classification.
"""

import numpy as np
import librosa


def analyze_audio(file_path: str, segment_duration: float = 10.0, fast_mode: bool = True) -> dict:
    """
    Analyze an audio file and extract musical features.

    Args:
        file_path: Path to the audio file
        segment_duration: Duration of each analysis segment in seconds

    Returns:
        Dict with global features and per-segment feature vectors
    """
    # Load audio (librosa handles MP3, FLAC, WAV, OGG, M4A via soundfile/ffmpeg)
    try:
        y, sr = librosa.load(file_path, sr=22050, mono=True)
    except Exception as e:
        return {"error": f"Failed to load audio: {e}", "duration": 0}

    duration = librosa.get_duration(y=y, sr=sr)

    # --- Global features ---

    # Tempo / BPM
    tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
    bpm = float(np.atleast_1d(tempo)[0])

    # Beat times (for frontend beat sync)
    beat_times = librosa.frames_to_time(beat_frames, sr=sr).tolist()

    # Key detection via chroma
    chroma = librosa.feature.chroma_stft(y=y, sr=sr)
    chroma_mean = np.mean(chroma, axis=1)
    key_index = int(np.argmax(chroma_mean))
    key_names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
    detected_key = key_names[key_index]

    # --- Song-level features (fast path) ---
    rms = librosa.feature.rms(y=y)[0]
    energy = float(np.mean(rms))

    spectral_centroid = librosa.feature.spectral_centroid(y=y, sr=sr)[0]
    brightness = float(np.mean(spectral_centroid)) / (sr / 2)

    spectral_contrast = librosa.feature.spectral_contrast(y=y, sr=sr)
    contrast = float(np.mean(spectral_contrast))

    zcr = librosa.feature.zero_crossing_rate(y=y)[0]
    percussiveness = float(np.mean(zcr))

    major_third = chroma_mean[(key_index + 4) % 12]
    minor_third = chroma_mean[(key_index + 3) % 12]
    key_mode = "major" if major_third > minor_third else "minor"

    if fast_mode:
        segments = [{
            "start": 0.0,
            "end": round(duration, 2),
            "energy": round(energy, 4),
            "brightness": round(brightness, 4),
            "contrast": round(contrast, 4),
            "percussiveness": round(percussiveness, 4),
            "local_bpm": round(bpm, 1),
            "key_mode": key_mode,
            "energy_normalized": 1.0,
        }]
    else:
        # Compatibility mode: retain previous segmented analysis behavior
        segment_samples = int(segment_duration * sr)
        num_segments = max(1, int(np.ceil(len(y) / segment_samples)))
        segments = []

        for i in range(num_segments):
            start_sample = i * segment_samples
            end_sample = min((i + 1) * segment_samples, len(y))
            y_segment = y[start_sample:end_sample]

            if len(y_segment) < sr:
                continue

            start_time = start_sample / sr
            end_time = end_sample / sr
            seg_rms = librosa.feature.rms(y=y_segment)[0]
            seg_energy = float(np.mean(seg_rms))

            seg_centroid = librosa.feature.spectral_centroid(y=y_segment, sr=sr)[0]
            seg_brightness = float(np.mean(seg_centroid)) / (sr / 2)

            seg_contrast = float(np.mean(librosa.feature.spectral_contrast(y=y_segment, sr=sr)))
            seg_zcr = float(np.mean(librosa.feature.zero_crossing_rate(y=y_segment)[0]))

            segments.append({
                "start": round(start_time, 2),
                "end": round(end_time, 2),
                "energy": round(seg_energy, 4),
                "brightness": round(seg_brightness, 4),
                "contrast": round(seg_contrast, 4),
                "percussiveness": round(seg_zcr, 4),
                "local_bpm": round(bpm, 1),
                "key_mode": key_mode,
            })

        if segments:
            max_energy = max(s["energy"] for s in segments) or 1.0
            for s in segments:
                s["energy_normalized"] = round(s["energy"] / max_energy, 4)

    return {
        "duration": round(duration, 2),
        "bpm": round(bpm, 1),
        "key": detected_key,
        "beat_times": beat_times,
        "segments": segments,
    }

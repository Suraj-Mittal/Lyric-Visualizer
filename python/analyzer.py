#!/usr/bin/env python3
"""
Lyric Visualizer — Audio Analysis Sidecar

This script is spawned by the Tauri app as a sidecar process.
Communication protocol: JSON over stdin/stdout.

Input:  { "command": "analyze", "file_path": "/path/to/audio.mp3" }
Output: { "metadata": {...}, "lyrics": [...], "mood_timeline": [...], "sections": [...] }
"""

import sys
import json
import os
import base64

from mutagen import File as MutagenFile

from services.lyrics_extractor import extract_lyrics
from services.audio_analyzer import analyze_audio
from services.mood_classifier import classify_mood_timeline


def _configure_stdio_utf8() -> None:
    """Force UTF-8 stdio on Windows so Devanagari output never fails."""
    try:
        if hasattr(sys.stdout, "reconfigure"):
            sys.stdout.reconfigure(encoding="utf-8")
        if hasattr(sys.stderr, "reconfigure"):
            sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        # Not fatal; _emit_json has a byte-level UTF-8 fallback.
        pass


def _emit_json(payload: dict, flush: bool = True) -> None:
    """Emit JSON in UTF-8 regardless of the console code page."""
    text = json.dumps(payload, ensure_ascii=False)
    try:
        sys.stdout.write(text + "\n")
        if flush:
            sys.stdout.flush()
    except UnicodeEncodeError:
        # Fallback for legacy cp1252/ANSI stdout encodings.
        sys.stdout.buffer.write((text + "\n").encode("utf-8"))
        if flush:
            sys.stdout.buffer.flush()


def _generate_lyric_timestamps(lyrics: list, duration: float) -> list:
    """
    Generate timestamps for lyrics that don't have them.
    Distributes unsynced lyrics evenly across the song duration.
    """
    # Count lyrics with no start times
    unsynced_count = sum(1 for l in lyrics if l.get("start") is None)
    
    if unsynced_count == 0:
        # All lyrics are already synced
        return lyrics
    
    if unsynced_count == len(lyrics):
        # All lyrics are unsynced, distribute evenly
        if not lyrics:
            return lyrics
        
        segment_duration = duration / len(lyrics) if lyrics else 3.0
        result = []
        for i, lyric in enumerate(lyrics):
            lyric_copy = lyric.copy()
            lyric_copy["start"] = i * segment_duration
            lyric_copy["end"] = (i + 1) * segment_duration
            result.append(lyric_copy)
        return result
    
    # Mixed: some synced, some unsynced
    # Distribute unsynced ones proportionally in the gaps
    result = []
    unsynced_buffer = []
    
    for lyric in lyrics:
        if lyric.get("start") is None:
            unsynced_buffer.append(lyric)
        else:
            result.append(lyric)
    
    # If there are unsynced lyrics at the beginning, place them in the first quarter
    if unsynced_buffer:
        segment_duration = result[0]["start"] / len(unsynced_buffer) if result else duration / (len(unsynced_buffer) + 1)
        for i, lyric in enumerate(unsynced_buffer):
            lyric_copy = lyric.copy()
            lyric_copy["start"] = i * segment_duration
            lyric_copy["end"] = (i + 1) * segment_duration
            result.insert(i, lyric_copy)
    
    return result


def _stringify_tag_value(value) -> str | None:
    """Convert mutagen tag values into a clean display string."""
    if value is None:
        return None
    if isinstance(value, (list, tuple)):
        for item in value:
            s = _stringify_tag_value(item)
            if s:
                return s
        return None

    # ID3 text frame objects typically expose .text
    if hasattr(value, "text"):
        return _stringify_tag_value(value.text)

    s = str(value).strip()
    return s or None


def _extract_cover_data_url(audio) -> str | None:
    """Extract embedded artwork as a compact data URL when available."""
    try:
        tags = audio.tags
        if tags is None:
            return None

        raw = None
        mime = None

        # MP3/ID3 APIC
        if hasattr(tags, "keys"):
            for key in tags.keys():
                if str(key).startswith("APIC"):
                    frame = tags[key]
                    raw = getattr(frame, "data", None)
                    mime = getattr(frame, "mime", None) or "image/jpeg"
                    if raw:
                        break

        # MP4/M4A covr
        if raw is None and "covr" in tags:
            covr = tags.get("covr")
            if isinstance(covr, list) and covr:
                raw = bytes(covr[0])
            elif covr:
                raw = bytes(covr)

            if raw:
                if raw.startswith(b"\x89PNG"):
                    mime = "image/png"
                else:
                    mime = "image/jpeg"

        # FLAC pictures
        if raw is None and hasattr(audio, "pictures") and audio.pictures:
            pic = audio.pictures[0]
            raw = getattr(pic, "data", None)
            mime = getattr(pic, "mime", None) or "image/jpeg"

        if not raw:
            return None

        # Keep payload reasonable for IPC/JSON transfer.
        if len(raw) > 2_000_000:
            return None

        encoded = base64.b64encode(raw).decode("ascii")
        return f"data:{mime};base64,{encoded}"

    except Exception:
        return None


def _extract_track_metadata(file_path: str) -> dict:
    """Extract basic track metadata for UI queue display."""
    title = os.path.splitext(os.path.basename(file_path))[0]
    artist = "Unknown Artist"
    cover_data_url = None

    try:
        audio = MutagenFile(file_path)
        if audio is None:
            return {
                "title": title,
                "artist": artist,
                "cover_data_url": cover_data_url,
            }

        tags = audio.tags or {}

        candidates_title = [
            tags.get("TIT2"), tags.get("title"), tags.get("TITLE"), tags.get("\u00a9nam")
        ]
        candidates_artist = [
            tags.get("TPE1"), tags.get("artist"), tags.get("ARTIST"), tags.get("\u00a9ART")
        ]

        for candidate in candidates_title:
            value = _stringify_tag_value(candidate)
            if value:
                title = value
                break

        for candidate in candidates_artist:
            value = _stringify_tag_value(candidate)
            if value:
                artist = value
                break

        cover_data_url = _extract_cover_data_url(audio)

    except Exception:
        pass

    return {
        "title": title,
        "artist": artist,
        "cover_data_url": cover_data_url,
    }


def analyze_file(file_path: str, audio_path: str = None) -> dict:
    """
    Main analysis pipeline: audio file -> structured JSON.

    file_path  — original file; mutagen reads embedded lyrics tags from here.
    audio_path — file used for librosa audio analysis (may be a pre-transcoded
                 WAV when the original is ALAC/M4A which librosa cannot decode
                 without FFmpeg).  Defaults to file_path when not provided.
    """
    if audio_path is None:
        audio_path = file_path

    if not os.path.exists(file_path):
        return {"error": f"File not found: {file_path}"}

    # Step 1: Extract embedded lyrics from ORIGINAL file (mutagen reads M4A tags)
    lyrics_result = extract_lyrics(file_path)

    # Step 2: Analyze audio features from the (possibly transcoded) audio file
    audio_features = analyze_audio(audio_path)

    # Step 3: Classify mood per segment
    mood_timeline = classify_mood_timeline(audio_features)

    # Step 4: Generate timestamps for unsynchronized lyrics
    lyrics = lyrics_result.get("lyrics", [])
    duration = audio_features.get("duration", 0)
    lyrics_with_times = _generate_lyric_timestamps(lyrics, duration)
    track_meta = _extract_track_metadata(file_path)

    # Build response
    response = {
        "metadata": {
            "file_path": file_path,
            "duration_seconds": audio_features.get("duration", 0),
            "bpm": audio_features.get("bpm", 0),
            "overall_mood": mood_timeline[0]["mood"] if mood_timeline else "romantic",
            "title": track_meta.get("title"),
            "artist": track_meta.get("artist"),
            "cover_data_url": track_meta.get("cover_data_url"),
        },
        "lyrics": lyrics_with_times,
        "lyrics_source": lyrics_result.get("source", "none"),
        "mood_timeline": mood_timeline,
    }

    return response


def main():
    """Main loop: read JSON commands from stdin, write results to stdout."""
    _configure_stdio_utf8()

    # Fast metadata-only mode:
    #   analyzer.py --metadata <file_path>
    if len(sys.argv) > 2 and sys.argv[1] == "--metadata":
        file_path = sys.argv[2]
        if not os.path.exists(file_path):
            _emit_json({"error": f"File not found: {file_path}"}, flush=True)
            return

        _emit_json({"metadata": _extract_track_metadata(file_path)}, flush=True)
        return

    # If called with a file path argument, analyze it directly.
    # argv[1] = original file path (for lyrics)
    # argv[2] = audio path for librosa (optional; defaults to argv[1])
    if len(sys.argv) > 1:
        file_path = sys.argv[1]
        audio_path = sys.argv[2] if len(sys.argv) > 2 else file_path
        result = analyze_file(file_path, audio_path)
        _emit_json(result, flush=True)
        return

    # Otherwise, run as a stdin/stdout JSON server
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue

        try:
            request = json.loads(line)
        except json.JSONDecodeError as e:
            response = {"error": f"Invalid JSON: {e}"}
            _emit_json(response, flush=True)
            continue

        command = request.get("command", "")

        if command == "analyze":
            file_path = request.get("file_path", "")
            result = analyze_file(file_path)
        elif command == "ping":
            result = {"status": "ok"}
        else:
            result = {"error": f"Unknown command: {command}"}

        _emit_json(result, flush=True)


if __name__ == "__main__":
    main()

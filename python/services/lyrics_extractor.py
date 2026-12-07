"""
Lyrics Extractor — Reads embedded lyrics from audio files using Mutagen.

Supports:
- SYLT (Synchronized Lyrics) — sentence-level timestamps
- USLT (Unsynchronized Lyrics) — plain text lyrics
- Vorbis Comments (FLAC/OGG) — LYRICS tag
- MP4/M4A — ©lyr atom
"""

import os
import re
from mutagen import File as MutagenFile
from mutagen.mp3 import MP3
from mutagen.id3 import ID3


def _is_devanagari(text: str) -> bool:
    """Check if text contains Devanagari script characters."""
    for char in text:
        # Unicode Devanagari block: U+0900 to U+097F
        if '\u0900' <= char <= '\u097F':
            return True
    return False


def _parse_sylt(audio) -> dict | None:
    """Extract synchronized lyrics (SYLT frame) from ID3 tags."""
    try:
        tags = audio.tags
        if tags is None:
            return None

        for key in tags:
            if key.startswith("SYLT"):
                sylt_frame = tags[key]
                lyrics = []
                current_line_index = 0

                for text, timestamp_ms in sylt_frame.text:
                    if not text or text.strip() == '':
                        continue

                    timestamp_sec = timestamp_ms / 1000.0
                    words = text.strip().split()

                    if len(words) > 0:
                        # For sentence-level SYLT, treat the whole sentence
                        # as a unit with the sentence timestamp
                        lyrics.append({
                            "text": text.strip(),
                            "start": timestamp_sec,
                            "end": None,  # Will be filled with next entry's start
                            "type": "sentence",
                            "line_index": current_line_index,
                            "is_devanagari": _is_devanagari(text),
                        })
                        current_line_index += 1

                # Fill in end times (each sentence ends when the next begins)
                for i in range(len(lyrics) - 1):
                    lyrics[i]["end"] = lyrics[i + 1]["start"]
                if lyrics:
                    # Last sentence: estimate 3 seconds or use as-is
                    lyrics[-1]["end"] = lyrics[-1]["start"] + 3.0

                return {
                    "lyrics": lyrics,
                    "source": "embedded_sylt",
                    "sync_level": "sentence",
                }

    except Exception:
        pass

    return None


def _parse_uslt(audio) -> dict | None:
    """Extract unsynchronized lyrics (USLT frame) from ID3 tags."""
    try:
        tags = audio.tags
        if tags is None:
            return None

        for key in tags:
            if key.startswith("USLT"):
                uslt_frame = tags[key]
                text = str(uslt_frame)

                if not text or text.strip() == '':
                    continue

                # Split into lines
                lines = [line.strip() for line in text.split('\n') if line.strip()]
                lyrics = []

                for i, line in enumerate(lines):
                    lyrics.append({
                        "text": line,
                        "start": None,  # No timestamps available
                        "end": None,
                        "type": "sentence",
                        "line_index": i,
                        "is_devanagari": _is_devanagari(line),
                    })

                return {
                    "lyrics": lyrics,
                    "source": "embedded_uslt",
                    "sync_level": "none",
                }

    except Exception:
        pass

    return None


def _parse_vorbis_lyrics(audio) -> dict | None:
    """Extract lyrics from Vorbis Comments (FLAC, OGG)."""
    try:
        tags = audio.tags
        if tags is None:
            return None

        # Try common tag names
        for tag_name in [
            "lyrics", "LYRICS",
            "unsyncedlyrics", "UNSYNCEDLYRICS",
            "syncedlyrics", "SYNCEDLYRICS",
        ]:
            if tag_name in tags:
                text = tags[tag_name][0] if isinstance(tags[tag_name], list) else str(tags[tag_name])

                if not text or text.strip() == '':
                    continue

                # Many FLAC/Vorbis files store LRC directly in LYRICS/SYNCEDLYRICS.
                lrc_result = _parse_lrc_timestamps(text)
                if lrc_result:
                    lrc_result["source"] = "embedded_vorbis_lrc"
                    return lrc_result

                # Plain text fallback — remove any stray inline timestamps.
                cleaned_lines = []
                for raw in text.split('\n'):
                    clean = re.sub(r'\[\d{1,2}:\d{2}(?:\.\d{2,3})?\]', '', raw).strip()
                    if clean:
                        cleaned_lines.append(clean)

                lyrics = []

                for i, line in enumerate(cleaned_lines):
                    lyrics.append({
                        "text": line,
                        "start": None,
                        "end": None,
                        "type": "sentence",
                        "line_index": i,
                        "is_devanagari": _is_devanagari(line),
                    })

                return {
                    "lyrics": lyrics,
                    "source": "embedded_vorbis",
                    "sync_level": "none",
                }

    except Exception:
        pass

    return None


def _parse_mp4_lyrics(audio) -> dict | None:
    """Extract lyrics from MP4/M4A files (©lyr atom)."""
    import re as _re
    try:
        tags = audio.tags
        if tags is None:
            return None

        if "©lyr" in tags:
            text = tags["©lyr"][0]

            if not text or text.strip() == '':
                return None

            # Most tagging apps (MusicBrainz Picard, Mp3tag, iTunes) embed
            # lyrics in LRC format inside the ©lyr atom.  Try that first so
            # we get proper timestamps and clean text.
            lrc_result = _parse_lrc_timestamps(text)
            if lrc_result:
                return lrc_result

            # Plain text fallback — strip any stray [mm:ss.xx] patterns that
            # slipped through without a matching LRC structure.
            lines = []
            for raw in text.split('\n'):
                clean = _re.sub(r'\[\d{1,2}:\d{2}\.\d{2,3}\]', '', raw).strip()
                if clean:
                    lines.append(clean)

            if not lines:
                return None

            lyrics = []
            for i, line in enumerate(lines):
                lyrics.append({
                    "text": line,
                    "start": None,
                    "end": None,
                    "type": "sentence",
                    "line_index": i,
                    "is_devanagari": _is_devanagari(line),
                })

            return {
                "lyrics": lyrics,
                "source": "embedded_mp4",
                "sync_level": "none",
            }

    except Exception:
        pass

    return None


def _parse_lrc_timestamps(text: str) -> dict | None:
    """Parse LRC format timestamps from lyrics text.

    LRC format: [mm:ss.xx] Lyric line
    """
    lines = text.strip().split('\n')
    lyrics = []
    line_index = 0

    for line in lines:
        line = line.strip()
        if not line:
            continue

        # Match LRC timestamp pattern [mm:ss.xx]
        import re
        match = re.match(r'\[(\d{1,2}):(\d{2})\.(\d{2,3})\](.*)', line)
        if match:
            minutes = int(match.group(1))
            seconds = int(match.group(2))
            centiseconds = match.group(3)
            # Handle both .xx and .xxx formats
            if len(centiseconds) == 2:
                ms = int(centiseconds) * 10
            else:
                ms = int(centiseconds)

            timestamp_sec = minutes * 60 + seconds + ms / 1000.0
            lyric_text = match.group(4).strip()

            if lyric_text:
                lyrics.append({
                    "text": lyric_text,
                    "start": timestamp_sec,
                    "end": None,
                    "type": "sentence",
                    "line_index": line_index,
                    "is_devanagari": _is_devanagari(lyric_text),
                })
                line_index += 1

    if not lyrics:
        return None

    # Fill in end times
    for i in range(len(lyrics) - 1):
        lyrics[i]["end"] = lyrics[i + 1]["start"]
    if lyrics:
        lyrics[-1]["end"] = lyrics[-1]["start"] + 3.0

    return {
        "lyrics": lyrics,
        "source": "embedded_lrc",
        "sync_level": "sentence",
    }


def extract_lyrics(file_path: str) -> dict:
    """
    Extract lyrics from an audio file.

    Returns a dict with:
    - lyrics: list of lyric entries
    - source: where lyrics came from
    - sync_level: 'sentence', 'word', or 'none'
    """
    try:
        audio = MutagenFile(file_path)
    except Exception as e:
        return {"lyrics": [], "source": "none", "sync_level": "none", "error": str(e)}

    if audio is None:
        return {"lyrics": [], "source": "none", "sync_level": "none"}

    # Determine file type and try appropriate extractors
    ext = os.path.splitext(file_path)[1].lower()

    result = None

    if ext in ('.mp3',):
        # Try SYLT first (synced), then USLT (unsynced)
        result = _parse_sylt(audio)
        if result is None:
            result = _parse_uslt(audio)
            # Check if USLT contains LRC format
            if result and result["lyrics"]:
                # Re-read raw text to check for LRC format
                try:
                    tags = audio.tags
                    for key in tags:
                        if key.startswith("USLT"):
                            raw_text = str(tags[key])
                            lrc_result = _parse_lrc_timestamps(raw_text)
                            if lrc_result:
                                result = lrc_result
                                break
                except Exception:
                    pass

    elif ext in ('.flac', '.ogg', '.opus'):
        result = _parse_vorbis_lyrics(audio)

    elif ext in ('.m4a', '.mp4', '.aac'):
        result = _parse_mp4_lyrics(audio)

    elif ext in ('.wma',):
        # WMA uses ASF tags
        try:
            if audio.tags and "WM/Lyrics" in audio.tags:
                text = str(audio.tags["WM/Lyrics"][0])
                # LRC in WMA lyrics is also common; parse it first.
                lrc_result = _parse_lrc_timestamps(text)
                if lrc_result:
                    lrc_result["source"] = "embedded_wma_lrc"
                    result = lrc_result
                else:
                    lines = []
                    for raw in text.split('\n'):
                        clean = re.sub(r'\[\d{1,2}:\d{2}(?:\.\d{2,3})?\]', '', raw).strip()
                        if clean:
                            lines.append(clean)
                    result = {
                        "lyrics": [
                            {
                                "text": line,
                                "start": None,
                                "end": None,
                                "type": "sentence",
                                "line_index": i,
                                "is_devanagari": _is_devanagari(line),
                            }
                            for i, line in enumerate(lines)
                        ],
                        "source": "embedded_wma",
                        "sync_level": "none",
                    }
        except Exception:
            pass

    if result is None:
        result = {"lyrics": [], "source": "none", "sync_level": "none"}

    return result

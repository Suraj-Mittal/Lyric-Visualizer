use std::path::PathBuf;
use std::process::Command;
use std::env;

/// Find the Python analyzer script in multiple possible locations
fn find_analyzer_script() -> Result<PathBuf, String> {
    let possible_paths = vec![
        // Development: current directory
        PathBuf::from("python/analyzer.py"),
        // Development: from target/debug or target/release
        PathBuf::from("../../python/analyzer.py"),
        PathBuf::from("../../../python/analyzer.py"),
        // Absolute: using env::current_dir
        {
            let mut p = env::current_dir().unwrap_or_default();
            p.push("python/analyzer.py");
            p
        },
        // Check parent directories
        {
            let mut p = env::current_dir().unwrap_or_default();
            p.pop(); // go up one level
            p.push("python/analyzer.py");
            p
        },
        {
            let mut p = env::current_dir().unwrap_or_default();
            p.pop();
            p.pop();
            p.push("python/analyzer.py");
            p
        },
    ];

    for path in &possible_paths {
        if path.exists() {
            return Ok(path.clone());
        }
    }

    // Return a helpful error message with attempted paths
    let mut msg = "Could not find python/analyzer.py. Tried:\n".to_string();
    for path in &possible_paths {
        msg.push_str(&format!("  - {}\n", path.display()));
    }
    msg.push_str(&format!("Current directory: {}\n", env::current_dir().unwrap_or_default().display()));
    
    Err(msg)
}

/// Find Python interpreter in virtual environment or system
fn find_python_interpreter() -> Result<String, String> {
    let venv_paths = vec![
        PathBuf::from("python/.venv/Scripts/python.exe"),
        PathBuf::from(".venv/Scripts/python.exe"),
        {
            let mut p = env::current_dir().unwrap_or_default();
            p.push("python/.venv/Scripts/python.exe");
            p
        },
        {
            let mut p = env::current_dir().unwrap_or_default();
            p.pop();
            p.pop();
            p.push("python/.venv/Scripts/python.exe");
            p
        },
    ];

    for path in venv_paths {
        if path.exists() {
            return Ok(path.to_str().unwrap_or("python").to_string());
        }
    }

    Err("venv not found".to_string())
}

// ── ALAC → WAV transcoding via FFmpeg ────────────────────────────────────────
//
// WebView2 (Chromium) cannot decode ALAC. FFmpeg converts M4A/ALAC to a
// 16-bit PCM WAV that every browser can play. The WAV is cached in the system
// temp directory so the same file is only converted once.

/// Returns a stable temp-dir path for the transcoded WAV.
fn get_temp_wav_path(file_path: &str) -> std::path::PathBuf {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};

    let mut hasher = DefaultHasher::new();
    file_path.hash(&mut hasher);
    let hash = hasher.finish();

    let stem = std::path::Path::new(file_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("audio");

    std::env::temp_dir().join(format!("lyricvis_{}_{:016x}.wav", stem, hash))
}

/// Locate the FFmpeg binary: first try PATH, then common Windows install paths.
fn find_ffmpeg() -> Option<String> {
    // Fastest check: is it directly invocable from the inherited PATH?
    if Command::new("ffmpeg").arg("-version").output().is_ok() {
        return Some("ffmpeg".to_string());
    }

    // winget (Gyan.FFmpeg) installs under the user's WinGet packages folder.
    // Walk the directory if it exists so we don't need to hardcode the version.
    if let Ok(home) = std::env::var("USERPROFILE") {
        let winget_base = std::path::PathBuf::from(&home)
            .join("AppData\\Local\\Microsoft\\WinGet\\Packages");
        if let Ok(entries) = std::fs::read_dir(&winget_base) {
            for entry in entries.flatten() {
                let name = entry.file_name();
                let name_str = name.to_string_lossy();
                if name_str.starts_with("Gyan.FFmpeg") {
                    // e.g. ffmpeg-8.x.y-full_build\bin\ffmpeg.exe
                    let candidate = entry.path().join("bin").join("ffmpeg.exe");
                    if candidate.exists() {
                        return Some(candidate.to_string_lossy().into_owned());
                    }
                    // Some builds nest one level deeper
                    if let Ok(inner) = std::fs::read_dir(entry.path()) {
                        for sub in inner.flatten() {
                            let bin = sub.path().join("bin").join("ffmpeg.exe");
                            if bin.exists() {
                                return Some(bin.to_string_lossy().into_owned());
                            }
                        }
                    }
                }
            }
        }
    }

    // Common manual / Chocolatey / Scoop installation paths
    let candidates = [
        r"C:\ffmpeg\bin\ffmpeg.exe",
        r"C:\Program Files\ffmpeg\bin\ffmpeg.exe",
        r"C:\Program Files (x86)\ffmpeg\bin\ffmpeg.exe",
        r"C:\ProgramData\chocolatey\bin\ffmpeg.exe",
        r"C:\tools\ffmpeg\bin\ffmpeg.exe",
        r"C:\Scoop\apps\ffmpeg\current\bin\ffmpeg.exe",
    ];
    for p in &candidates {
        if std::path::Path::new(p).exists() {
            return Some(p.to_string());
        }
    }

    None
}

/// Tauri command: transcode an M4A/ALAC file to 16-bit PCM WAV via FFmpeg.
///
/// Returns the path to the WAV file on success.  For non-M4A files the
/// original path is returned unchanged.  The result is cached so re-selecting
/// the same song skips re-encoding.
///
/// If FFmpeg is not found or transcoding fails, returns an Err so the caller
/// can surface a clear message to the user.
#[tauri::command]
async fn prepare_audio(file_path: String) -> Result<String, String> {
    let path = std::path::Path::new(&file_path);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    if ext != "m4a" {
        return Ok(file_path);
    }

    let temp_wav = get_temp_wav_path(&file_path);

    // Reuse the cached file if it already exists
    if temp_wav.exists() {
        return Ok(temp_wav.to_string_lossy().into_owned());
    }

    let ffmpeg = find_ffmpeg().ok_or_else(|| {
        "FFmpeg not found. Install FFmpeg and add it to your PATH, \
         then restart the app."
            .to_string()
    })?;

    let temp_wav_str = temp_wav
        .to_str()
        .ok_or_else(|| "Temp path contains invalid characters".to_string())?
        .to_string();

    let output = Command::new(&ffmpeg)
        .args([
            "-y",           // overwrite output without prompting
            "-i", &file_path,
            "-vn",          // drop any video stream
            "-acodec", "pcm_s16le",
            "-ar", "44100",
            &temp_wav_str,
        ])
        .output()
        .map_err(|e| format!("Failed to launch FFmpeg: {}", e))?;

    if !output.status.success() {
        let _ = std::fs::remove_file(&temp_wav);
        return Err(format!(
            "FFmpeg transcoding failed:\n{}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }

    Ok(temp_wav.to_string_lossy().into_owned())
}

/// Run the Python audio analyzer sidecar.
///
/// `file_path`  — original file (used for embedded-lyrics extraction via mutagen).
/// `audio_path` — optional pre-transcoded file for librosa audio analysis.
///               When omitted, `file_path` is used for both.
#[tauri::command]
async fn analyze_audio(file_path: String, audio_path: Option<String>) -> Result<String, String> {
    let audio_path = audio_path.unwrap_or_else(|| file_path.clone());
    let script_path = find_analyzer_script()?;

    // Find Python interpreter
    let python_cmd = if let Ok(venv_python) = find_python_interpreter() {
        venv_python
    } else {
        "python".to_string()
    };

    let result = Command::new(&python_cmd)
        .arg(script_path.to_str().unwrap_or("python/analyzer.py"))
        .arg(&file_path)   // argv[1]: original path — mutagen reads lyrics tags
        .arg(&audio_path)  // argv[2]: transcoded WAV — librosa reads audio data
        .current_dir(env::current_dir().unwrap_or_default())
        .output();

    match result {
        Ok(output) => {
            if !output.status.success() {
                let stderr = String::from_utf8_lossy(&output.stderr);
                return Err(format!("Python analyzer failed: {}", stderr));
            }

            let stdout = String::from_utf8_lossy(&output.stdout).to_string();

            if stdout.trim().is_empty() {
                return Err("Python analyzer returned empty output".to_string());
            }

            Ok(stdout.trim().to_string())
        }
        Err(e) => Err(format!("Failed to run Python ({}): {}", python_cmd, e)),
    }
}

/// Run the Python analyzer in metadata-only mode.
///
/// Returns a JSON string with: { metadata: { title, artist, cover_data_url } }
#[tauri::command]
async fn extract_track_metadata(file_path: String) -> Result<String, String> {
    let script_path = find_analyzer_script()?;

    let python_cmd = if let Ok(venv_python) = find_python_interpreter() {
        venv_python
    } else {
        "python".to_string()
    };

    let result = Command::new(&python_cmd)
        .arg(script_path.to_str().unwrap_or("python/analyzer.py"))
        .arg("--metadata")
        .arg(&file_path)
        .current_dir(env::current_dir().unwrap_or_default())
        .output();

    match result {
        Ok(output) => {
            if !output.status.success() {
                let stderr = String::from_utf8_lossy(&output.stderr);
                return Err(format!("Python metadata extraction failed: {}", stderr));
            }

            let stdout = String::from_utf8_lossy(&output.stdout).to_string();
            if stdout.trim().is_empty() {
                return Err("Python metadata extraction returned empty output".to_string());
            }

            Ok(stdout.trim().to_string())
        }
        Err(e) => Err(format!("Failed to run Python ({}): {}", python_cmd, e)),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![analyze_audio, prepare_audio, extract_track_metadata])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

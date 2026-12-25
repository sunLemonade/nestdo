use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

const STATE_FILE_NAME: &str = "jw-todo.json";

fn state_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    Ok(dir.join(STATE_FILE_NAME))
}

/// Reads the persisted `AppState` JSON from the app data directory.
/// Returns `None` when the file does not exist yet (first launch).
#[tauri::command]
fn load_state(app: AppHandle) -> Result<Option<String>, String> {
    let path = state_file_path(&app)?;
    match fs::read_to_string(&path) {
        Ok(contents) => Ok(Some(contents)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

/// Atomically writes the whole `AppState` JSON: write a temp file in the same
/// directory, flush it, then replace the target file with a rename.
#[tauri::command]
fn save_state(app: AppHandle, json: String) -> Result<(), String> {
    let path = state_file_path(&app)?;
    write_state_atomically(&path, json.as_bytes())
}

fn write_state_atomically(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "状态文件缺少所在目录".to_string())?;
    fs::create_dir_all(parent).map_err(|err| err.to_string())?;

    let temp_path = path.with_extension("json.tmp");
    let write_result = (|| -> std::io::Result<()> {
        let mut file = File::create(&temp_path)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp_path, path)
    })();

    if write_result.is_err() {
        let _ = fs::remove_file(&temp_path);
    }

    write_result.map_err(|err| err.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![load_state, save_state])
        .run(tauri::generate_context!())
        .expect("error while running jw-todo");
}

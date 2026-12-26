use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

const STATE_FILE_NAME: &str = "nestdo.json";
const CORRUPT_BACKUP_SUFFIX: &str = ".corrupt";

fn state_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    Ok(dir.join(STATE_FILE_NAME))
}

/// Appends a suffix to the full file name, e.g. `nestdo.json` + `.corrupt`.
fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_os_string();
    name.push(suffix);
    PathBuf::from(name)
}

fn corrupt_backup_path(path: &Path) -> PathBuf {
    with_suffix(path, CORRUPT_BACKUP_SUFFIX)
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
    write_file_atomically(&path, json.as_bytes())
}

/// Saves an unreadable state file as `<state file>.corrupt`, then removes the
/// original so the next launch starts from an empty state.
#[tauri::command]
fn backup_corrupt_state(app: AppHandle, raw: String) -> Result<(), String> {
    let path = state_file_path(&app)?;
    backup_corrupt_state_at(&path, &raw)
}

fn backup_corrupt_state_at(path: &Path, raw: &str) -> Result<(), String> {
    let backup_path = corrupt_backup_path(path);
    write_file_atomically(&backup_path, raw.as_bytes())?;
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(err.to_string()),
    }
}

fn write_file_atomically(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "State file has no parent directory".to_string())?;
    fs::create_dir_all(parent).map_err(|err| err.to_string())?;

    let temp_path = with_suffix(path, ".tmp");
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

/// Brings the main window back to the front (tray click / "Show Nestdo" menu item).
fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Creates the system tray icon with Show / Quit menu items.
/// Left-clicking the tray icon also brings the main window back.
fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "show", "Show Nestdo", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Nestdo")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            setup_tray(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_state,
            save_state,
            backup_corrupt_state
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nestdo");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "nestdo-{name}-{}-{unique}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn corrupt_backup_path_appends_dot_corrupt_suffix() {
        let path = Path::new("nestdo.json");

        assert_eq!(
            corrupt_backup_path(path),
            PathBuf::from("nestdo.json.corrupt")
        );
    }

    #[test]
    fn backup_corrupt_state_at_writes_corrupt_backup_and_removes_state_file() {
        let dir = temp_dir("backup");
        let state = dir.join(STATE_FILE_NAME);
        fs::write(&state, "not json").unwrap();

        backup_corrupt_state_at(&state, "not json").unwrap();

        assert!(!state.exists());
        assert_eq!(
            fs::read_to_string(dir.join("nestdo.json.corrupt")).unwrap(),
            "not json"
        );
        assert!(!dir.join("nestdo.json.corrupt.tmp").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn backup_corrupt_state_at_writes_backup_even_when_state_file_is_missing() {
        let dir = temp_dir("missing");
        let state = dir.join(STATE_FILE_NAME);

        backup_corrupt_state_at(&state, "broken").unwrap();

        assert_eq!(
            fs::read_to_string(dir.join("nestdo.json.corrupt")).unwrap(),
            "broken"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn write_file_atomically_replaces_existing_file_without_leaving_temp_file() {
        let dir = temp_dir("atomic");
        let path = dir.join(STATE_FILE_NAME);

        write_file_atomically(&path, b"first").unwrap();
        write_file_atomically(&path, b"second").unwrap();

        assert_eq!(fs::read_to_string(&path).unwrap(), "second");
        assert!(!dir.join("nestdo.json.tmp").exists());
        let _ = fs::remove_dir_all(&dir);
    }
}

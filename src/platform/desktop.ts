import { isTauri } from '@tauri-apps/api/core';
import { APP_VERSION } from '../version';

export const GLOBAL_SHORTCUT = 'CommandOrControl+Shift+N';
export const MIN_WINDOW_WIDTH = 720;
export const MIN_WINDOW_HEIGHT = 520;

const WINDOW_STATE_KEY = 'nestdo:window-state';

export interface SavedWindowState {
  width: number;
  height: number;
}

/** Restores the saved logical window size and persists changes while resizing. */
export async function setupWindowStatePersistence(): Promise<() => void> {
  if (!isTauri()) {
    return () => undefined;
  }
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const { LogicalSize } = await import('@tauri-apps/api/dpi');
    const win = getCurrentWindow();
    const saved = window.localStorage.getItem(WINDOW_STATE_KEY);
    if (saved !== null) {
      try {
        const parsed = JSON.parse(saved) as Partial<SavedWindowState>;
        if (
          typeof parsed.width === 'number' &&
          typeof parsed.height === 'number' &&
          parsed.width >= MIN_WINDOW_WIDTH &&
          parsed.height >= MIN_WINDOW_HEIGHT
        ) {
          await win.setSize(
            new LogicalSize(Math.round(parsed.width), Math.round(parsed.height)),
          );
        }
      } catch {
        // Ignore a malformed saved size and keep the default.
      }
    }
    let timer: number | undefined;
    const unlisten = await win.onResized(({ payload }) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void (async () => {
          try {
            const scale = await win.scaleFactor();
            const logical = payload.toLogical(scale);
            const state: SavedWindowState = {
              width: Math.round(logical.width),
              height: Math.round(logical.height),
            };
            window.localStorage.setItem(WINDOW_STATE_KEY, JSON.stringify(state));
          } catch {
            // Resizing persistence is best-effort.
          }
        })();
      }, 250);
    });
    return () => {
      window.clearTimeout(timer);
      unlisten();
    };
  } catch (error) {
    console.error('Failed to set up window state persistence', error);
    return () => undefined;
  }
}

/** Brings the main window to the front. */
export async function showMainWindow(): Promise<void> {
  if (!isTauri()) {
    window.focus();
    return;
  }
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    await win.unminimize().catch(() => undefined);
    await win.show().catch(() => undefined);
    await win.setFocus().catch(() => undefined);
  } catch (error) {
    console.error('Failed to show the main window', error);
  }
}

/** Registers the global quick-add shortcut; returns a cleanup function. */
export async function setupGlobalShortcut(onTrigger: () => void): Promise<() => void> {
  if (!isTauri()) {
    return () => undefined;
  }
  try {
    const { register, unregister } = await import('@tauri-apps/plugin-global-shortcut');
    await register(GLOBAL_SHORTCUT, () => {
      void showMainWindow().then(() => onTrigger());
    });
    return () => {
      void unregister(GLOBAL_SHORTCUT).catch(() => undefined);
    };
  } catch (error) {
    console.error('Failed to register the global shortcut', error);
    return () => undefined;
  }
}

/** Hides the window on close instead of quitting when `shouldMinimizeToTray` returns true. */
export async function setupCloseBehavior(
  shouldMinimizeToTray: () => boolean,
): Promise<() => void> {
  if (!isTauri()) {
    return () => undefined;
  }
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    const unlisten = await win.onCloseRequested((event) => {
      if (shouldMinimizeToTray()) {
        event.preventDefault();
        void win.hide().catch((error: unknown) => {
          console.error('Failed to hide the window to the tray', error);
        });
      }
    });
    return unlisten;
  } catch (error) {
    console.error('Failed to set up close-to-tray behavior', error);
    return () => undefined;
  }
}

export type UpdateCheckOutcome =
  | { status: 'unsupported' }
  | { status: 'up-to-date' }
  | { status: 'available'; version: string }
  | { status: 'error' };

/** Checks GitHub Releases for an update, downloads and installs it, to be applied on restart. */
export async function checkForAppUpdate(): Promise<UpdateCheckOutcome> {
  if (!isTauri()) {
    return { status: 'unsupported' };
  }
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (update === null) {
      return { status: 'up-to-date' };
    }
    await update.downloadAndInstall();
    return { status: 'available', version: update.version };
  } catch (error) {
    console.error('Failed to check for updates', error);
    return { status: 'error' };
  }
}

export async function getAppVersion(): Promise<string> {
  if (!isTauri()) {
    return APP_VERSION;
  }
  try {
    const { getVersion } = await import('@tauri-apps/api/app');
    return await getVersion();
  } catch {
    return APP_VERSION;
  }
}

export type FileSaveOutcome = 'saved' | 'cancelled' | 'failed';

/** Saves `content` to a user-chosen JSON file (browser: triggers a download). */
export async function saveTextFile(
  defaultName: string,
  content: string,
): Promise<FileSaveOutcome> {
  if (!isTauri()) {
    try {
      const blob = new Blob([content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = defaultName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return 'saved';
    } catch (error) {
      console.error('Failed to export data in the browser', error);
      return 'failed';
    }
  }
  try {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeTextFile } = await import('@tauri-apps/plugin-fs');
    const path = await save({
      defaultPath: defaultName,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (path === null) {
      return 'cancelled';
    }
    await writeTextFile(path, content);
    return 'saved';
  } catch (error) {
    console.error('Failed to export data', error);
    return 'failed';
  }
}

export type FilePickOutcome =
  | { status: 'picked'; content: string }
  | { status: 'cancelled' }
  | { status: 'failed' };

/** Lets the user pick a JSON file and returns its text (browser: temporary file input). */
export async function pickTextFile(): Promise<FilePickOutcome> {
  if (!isTauri()) {
    return new Promise<FilePickOutcome>((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/json,.json';
      input.style.display = 'none';
      document.body.appendChild(input);
      let settled = false;
      const finish = (outcome: FilePickOutcome) => {
        if (settled) {
          return;
        }
        settled = true;
        input.remove();
        resolve(outcome);
      };
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (file === undefined) {
          finish({ status: 'cancelled' });
          return;
        }
        file
          .text()
          .then((content) => finish({ status: 'picked', content }))
          .catch(() => finish({ status: 'failed' }));
      });
      input.addEventListener('cancel', () => finish({ status: 'cancelled' }));
      input.click();
    });
  }
  try {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const { readTextFile } = await import('@tauri-apps/plugin-fs');
    const selected = await open({
      multiple: false,
      directory: false,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (typeof selected !== 'string') {
      return { status: 'cancelled' };
    }
    const content = await readTextFile(selected);
    return { status: 'picked', content };
  } catch (error) {
    console.error('Failed to read the import file', error);
    return { status: 'failed' };
  }
}

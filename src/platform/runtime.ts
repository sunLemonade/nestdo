import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Clock, Storage } from '../core/ports';

export const systemClock: Clock = {
  now: () => Date.now(),
};

/** Reads and writes the state JSON in the Tauri app data directory via Rust commands. */
class TauriStorage implements Storage {
  async load(): Promise<string | null> {
    return invoke<string | null>('load_state');
  }

  async save(json: string): Promise<void> {
    await invoke('save_state', { json });
  }

  async backupCorrupt(raw: string): Promise<void> {
    await invoke('backup_corrupt_state', { raw });
  }
}

/** Browser-only fallback so the UI can be previewed with `pnpm dev` outside Tauri. */
class BrowserPreviewStorage implements Storage {
  private static readonly KEY = 'jw-todo:state';
  private static readonly CORRUPT_KEY = 'jw-todo:state.corrupt';

  async load(): Promise<string | null> {
    return window.localStorage.getItem(BrowserPreviewStorage.KEY);
  }

  async save(json: string): Promise<void> {
    window.localStorage.setItem(BrowserPreviewStorage.KEY, json);
  }

  async backupCorrupt(raw: string): Promise<void> {
    window.localStorage.setItem(BrowserPreviewStorage.CORRUPT_KEY, raw);
    window.localStorage.removeItem(BrowserPreviewStorage.KEY);
  }
}

export function createStorage(): Storage {
  return isTauri() ? new TauriStorage() : new BrowserPreviewStorage();
}

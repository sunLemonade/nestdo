# Nestdo

**Local-first todos & focus — nested tasks, projects, tags, reminders, recurring tasks, statistics and a built-in focus timer. No account. No cloud. No subscriptions.**

[![CI](https://github.com/sunLemonade/nestdo/actions/workflows/ci.yml/badge.svg)](https://github.com/sunLemonade/nestdo/actions/workflows/ci.yml)
[![Release](https://github.com/sunLemonade/nestdo/actions/workflows/release.yml/badge.svg)](https://github.com/sunLemonade/nestdo/actions/workflows/release.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-555)

**English** · [简体中文](README.zh-CN.md)

![Nestdo — Today view](docs/screenshots/app-light.png)

**[Download for Windows / macOS / Linux](https://github.com/sunLemonade/nestdo/releases/latest)** · **[Try the web demo](https://sunlemonade.github.io/nestdo/demo/)** · **[Website](https://sunlemonade.github.io/nestdo/)**

---

## Why Nestdo

Most todo apps want an account, a subscription, or your data on their servers. Nestdo is a fast native desktop app (Tauri 2 + React) that keeps everything in a single JSON file on your machine. It is simple enough to open every morning and complete enough to run your week: a 7-level task tree, smart lists, a calendar, recurring tasks, reminders, focus sessions and statistics.

## Features

- **Nested tasks, up to 7 levels** — indent with `Tab`, outdent with `Shift+Tab`, drag and drop to reorder siblings, double-click to open the inline editor.
- **Smart lists** — Inbox, Today, Upcoming, Calendar, All tasks, Statistics, plus user-defined Projects (with color) and Tags.
- **Task details** — priority (none / low / medium / high), due date and optional time, one-shot reminder, recurrence (daily, weekdays, weekly, monthly, every N days), note, multiple tags.
- **Recurring tasks** — completing a recurring task advances its due date and keeps it open; completions are recorded in history.
- **Focus timer on every task** — scroll over a task's time button to set 0–120 minutes, start a countdown or count-up session, pause, and enter a calm full-screen focus view. Switching to another task offers a replace dialog.
- **Reminders** — in-app toast, optional chime and a system notification when a reminder is due.
- **Statistics** — completed tasks and focus time for today, the last 7 days and all time, a 12-week heatmap and your active-day streak.
- **Search** — filter tasks across all lists by text.
- **Local-first storage** — atomic writes to a single JSON file, automatic backup of unreadable files, JSON export/import, no network calls, no telemetry.
- **Desktop-native** — system tray icon with Show / Quit, close-to-tray (on by default, can be turned off), global quick-add shortcut, remembered window size, auto-update from GitHub Releases.
- **Bilingual & themed** — English and 简体中文; light, dark or follow-system theme.
- **Web demo** — the same UI runs in a browser with `localStorage` for trying it out.

## Screenshots

| Calendar | Statistics |
| --- | --- |
| ![Calendar view](docs/screenshots/calendar.png) | ![Statistics view](docs/screenshots/stats.png) |

| Dark theme | Inline editor |
| --- | --- |
| ![Dark theme](docs/screenshots/app-dark.png) | ![Inline task editor](docs/screenshots/editor.png) |

## Download & install

Grab the installer for your platform from the [latest release](https://github.com/sunLemonade/nestdo/releases/latest):

| Platform | Files | Notes |
| --- | --- | --- |
| Windows 10 / 11 (x64) | `.exe` (NSIS installer), `.msi` | Needs WebView2 (preinstalled on Windows 11). |
| macOS (Apple Silicon & Intel) | `.dmg` | Separate builds: `aarch64` (Apple Silicon) and `x64` (Intel). |
| Linux (x64) | `.AppImage`, `.deb`, `.rpm` | Needs WebKitGTK 4.1 and an appindicator for the tray icon. |

### Unsigned builds

v1.0.0 is **not code-signed** yet, so the operating system may warn you on first launch:

- **Windows**: SmartScreen may show "Windows protected your PC". Click **More info → Run anyway**. With the `.msi`, you can also run `msiexec /i Nestdo_1.0.0_x64_en-US.msi` from a terminal.
- **macOS**: Gatekeeper may say the app "cannot be opened because the developer cannot be verified". Right-click (or Control-click) the app → **Open** → **Open**, or run `xattr -dr com.apple.quarantine /Applications/Nestdo.app`.
- **Linux**: make the AppImage executable (`chmod +x Nestdo_*.AppImage`) and run it. The `.deb` and `.rpm` packages can be installed with your package manager.

Every release ships signed update artifacts and the desktop app checks GitHub Releases for updates (`Settings → Updates`). Future releases are installed in place; no re-download needed.

## Web demo

Try the app without installing anything: **https://sunlemonade.github.io/nestdo/demo/**

The web demo is built from the same source. It stores data in the browser's `localStorage` (key `nestdo:state`), supports JSON export/import, and does not include desktop-only features (tray, global shortcut, reminders as system notifications, auto-update).

## Keyboard shortcuts

`mod` is `⌘` on macOS and `Ctrl` on Windows / Linux.

| Shortcut | Action |
| --- | --- |
| `mod` + `N` | Focus the quick-add input (from Calendar or Statistics it switches back to Inbox first) |
| `mod` + `F` | Focus the search box |
| `Tab` / `Shift` + `Tab` | Indent / outdent the focused task row |
| `mod` + `Shift` + `N` | Global shortcut: show the window and focus quick add (desktop only) |
| `?` | Open the shortcut list (when not typing in a field) |
| `Esc` | Close dialogs or cancel editing |

Tasks can also be reordered by dragging them onto a sibling (drop above or below), and the focus minutes on a task or the quick-add bar can be changed by scrolling over them.

## Your data & privacy

- **No account, no cloud, no telemetry.** Nestdo makes no network requests except the update check when you click *Check for updates*.
- **One file.** Everything (tasks, projects, tags, completion history, focus sessions, settings) is stored in `nestdo.json`:

  | OS | Location |
  | --- | --- |
  | Windows | `%APPDATA%\com.nestdo.app\nestdo.json` |
  | macOS | `~/Library/Application Support/com.nestdo.app/nestdo.json` |
  | Linux | `~/.local/share/com.nestdo.app/nestdo.json` |

- **Safe writes.** Each save writes a temporary file, flushes it, then atomically renames it over the previous state. If the state file is ever unreadable, its contents are saved as `nestdo.json.corrupt` before starting fresh.
- **Portable.** *Settings → Export JSON* writes a backup you own; *Import JSON* restores it (replacing all current data after confirmation).
- **Schema migration.** Old v1 data files are migrated automatically on load; the file format is versioned (`schemaVersion: 2`).

## Development

Prerequisites: [Node.js](https://nodejs.org/) 22+, [pnpm](https://pnpm.io/) 8+, [Rust](https://www.rust-lang.org/tools/install) stable, and the [Tauri 2 system dependencies](https://v2.tauri.app/start/prerequisites/) for your OS (on Linux: `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf`, `libxdo-dev`).

```bash
pnpm install
pnpm dev          # browser preview at http://localhost:1420 (localStorage)
pnpm tauri dev    # full desktop app
```

Checks and builds:

```bash
pnpm typecheck    # TypeScript
pnpm test         # Vitest unit tests
pnpm build        # production web bundle -> dist/
pnpm build:demo   # web demo bundle -> dist-demo/ (relative base)
pnpm tauri build  # desktop installers (requires the updater signing key, see below)
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

### Project structure

```
src/                  React + TypeScript frontend
  core/               Pure domain logic: types, codec/migrations, TodoCore, views, stats, dates, focus clock
  components/         TaskList, TaskEditor, CalendarView, StatsView, SettingsDialog, ShortcutsDialog
  i18n/               English & 简体中文 dictionaries, provider and formatters
  platform/           Runtime adapters: Tauri desktop APIs, browser preview storage, focus alerts
  App.tsx             Application shell and state wiring
src-tauri/            Tauri 2 (Rust) shell: atomic JSON storage, tray, plugins, capabilities, icons
site/                 Static landing page (published to GitHub Pages together with the web demo)
docs/                 ADRs, screenshots, agent docs
GLOSSARY.md           Ubiquitous language for the domain
```

### Releasing

1. Generate an updater key pair once: `pnpm tauri signer generate -w ~/.tauri/nestdo.key` and put the public key into `src-tauri/tauri.conf.json` → `plugins.updater.pubkey`.
2. Store the private key as the repository secret `TAURI_SIGNING_PRIVATE_KEY` (and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if the key has a password).
3. Update the version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` and `src/version.ts`, commit, then push a tag:

   ```bash
   git tag v1.0.1 && git push origin v1.0.1
   ```

The [Release workflow](.github/workflows/release.yml) builds the Windows, macOS and Linux bundles with `tauri-action`, publishes them as a GitHub Release together with `latest.json` for the updater. The [Pages workflow](.github/workflows/pages.yml) publishes `site/` plus the web demo to GitHub Pages.

## Contributing

Contributions are welcome — bug reports, feature ideas, translations and pull requests. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first. See also [GLOSSARY.md](GLOSSARY.md) for domain vocabulary, [docs/adr/](docs/adr/) for design decisions, and [SECURITY.md](SECURITY.md) for reporting vulnerabilities. This project follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE) © 2026 sunLemonade

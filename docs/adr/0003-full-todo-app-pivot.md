# 0003 — Pivot from a minimal nested list to a full todo app (schema v2)

## Status

Accepted — 2026-12-27

## Context

The MVP (ADR 0001, ADR 0002) was a single nested list with per-task focus timers, built for the author's own use on Windows. To ship Nestdo publicly as a v1.0.0 open-source release that can compete with mainstream todo apps (Todoist / TickTick class), the product scope moved from "restrained" to a complete, local-first todo application. That meant projects, tags, priorities, due dates, reminders, recurring tasks, notes, search, multiple views, statistics, themes, two languages, desktop integrations and auto-update.

The existing state format (schema v1) was already live in local installs, so the change had to be backward compatible.

## Decisions

1. **Schema v2 is additive and migrates v1 on load.** Every new field has a deterministic default (`projectId: null` → Inbox, `priority: 'none'`, empty tags/notes, no due date or recurrence, default settings). `parseState` still accepts `schemaVersion: 1` and upgrades it in memory, so upgrading the app never loses data.
2. **Still one local JSON file.** Schema v2 adds projects, tags, completion log, focus session log and settings, but the document remains small (a few hundred KB at most for personal use) and is still written atomically with corrupt-file backup. SQLite and a remote backend remain rejected for v1. No accounts, no cloud sync, no telemetry.
3. **Completion keeps history.** Completion and focus sessions are append-only logs (`completions`, `focusSessions`) separate from the tasks. Unchecking a task, deleting it, or advancing a recurring task never removes history; statistics and streak are derived from the logs.
4. **Recurring tasks roll forward instead of completing.** Completing a repeating task writes a completion record, advances `dueDate` with the recurrence rule, resets `reminderFired`, and leaves the task open. `toggleComplete` returns `recurred: true` so callers know.
5. **Close-to-tray by default.** Closing the window hides it to the system tray (configurable in Settings). This supersedes the original MVP story "closing the window quits the app", because reminders and running focus timers need the app to stay alive. The tray menu (Show / Quit) and the global shortcut (`Ctrl/Cmd+Shift+N` to show the window and focus quick-add) are implemented in the Rust shell.
6. **Unsigned builds + in-app updates for v1.0.** Code signing certificates are not purchased yet; Windows/macOS unsigned builds are documented, and Tauri's updater plugin checks GitHub Releases' `latest.json`. Updater artifacts are signed with a Tauri signing key stored only in CI secrets.
7. **Branding.** The app is renamed **Nestdo** (`com.nestdo.app`), with a new gradient check-mark icon. The state file for new installs is `nestdo.json`.

## Consequences

- Schema v1 data loads transparently; older builds cannot read v2 files, which is acceptable for a single-user local app.
- The notification, global-shortcut, updater, dialog and fs plugins plus the tray icon feature are now part of the Rust shell and capabilities.
- Product vocabulary expanded; see `GLOSSARY.md`.

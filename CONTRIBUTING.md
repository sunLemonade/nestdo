# Contributing to Nestdo

Thanks for your interest in improving Nestdo! Bug reports, feature ideas, documentation fixes and pull requests are all welcome.

## Ground rules

- Be kind and constructive — see [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- Keep Nestdo **local-first**: no accounts, no telemetry, no network requirement for core features. Data must remain usable offline.
- Security issues go through [SECURITY.md](SECURITY.md), not public issues.
- Check existing issues before opening a new one. The issue templates ask for version, platform and reproduction steps.

## Development setup

Prerequisites:

- Node.js 20+ and pnpm 8
- Rust (stable)
- Platform toolchain for Tauri 2:
  - **Windows**: MSVC Build Tools + WebView2 Runtime
  - **macOS**: Xcode Command Line Tools
  - **Linux**: `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf`, `libxdo-dev`

```bash
pnpm install
pnpm tauri dev        # desktop app (compiles the Rust shell on first run)
pnpm dev              # browser-only preview on http://localhost:1420 (data in localStorage)
```

## Checks

Run these before opening a pull request:

```bash
pnpm typecheck
pnpm test
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

CI runs the same checks plus `cargo test` on Linux, Windows and macOS.

## Project layout

| Path | What lives there |
| --- | --- |
| `src/core/` | Pure TypeScript domain: types, schema codec + migration, `TodoCore` (the only writer of state), hierarchy, dates, views, stats, clock math. Covered by Vitest. |
| `src/components/`, `src/*.tsx` | React UI. Components read state from `TodoCore` and call its methods; no business rules in components. |
| `src/i18n/` | `zh` and `en` message dictionaries plus localized formatting helpers. |
| `src/platform/` | Storage/clock ports, notifications + chimes, desktop integrations (tray behaviour, global shortcut, updater, file dialogs). |
| `src-tauri/` | Rust shell: atomic JSON persistence, corrupt-file backup, tray icon, plugins and capabilities. |
| `docs/adr/`, `GLOSSARY.md` | Architecture decisions and the domain vocabulary. |
| `site/` | Landing page deployed to GitHub Pages together with the web demo. |

## Conventions

- **Domain vocabulary matters.** Read `GLOSSARY.md` before naming concepts, and record hard-to-reverse decisions as a new ADR in `docs/adr/`.
- **State changes go through `TodoCore`.** Every mutation is validated, serialized through the mutation queue, persisted first and only then adopted in memory. Components never mutate state objects.
- **Schema changes must be backward compatible.** `parseState` accepts older schema versions and migrates them in memory. Add round-trip and migration tests.
- **Translations**: every user-facing string lives in `src/i18n/messages.ts` with both `zh` and `en` values. Avoid hard-coded UI text.
- **Tests**: add tests for domain logic in `src/core/*.test.ts`. UI-only fixes should at least state how they were verified manually.
- **Style**: TypeScript strict mode, no unused locals, React function components with hooks. Comments explain intent, not mechanics.
- **Commits / PRs**: short imperative titles (`fix: ...`, `feat: ...`, `docs: ...`); keep PRs focused and fill in the template.

## Release process (maintainers)

1. Bump the version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` and `src/version.ts`.
2. Update `CHANGELOG` notes in the release body if needed.
3. Push a tag: `git tag vX.Y.Z && git push origin vX.Y.Z`.
4. The `Release` workflow builds Windows/macOS/Linux bundles, signs updater artifacts and publishes the GitHub release with `latest.json`.

Updater signing keys are never committed; CI reads them from the `TAURI_SIGNING_PRIVATE_KEY` (and optional `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) repository secrets.

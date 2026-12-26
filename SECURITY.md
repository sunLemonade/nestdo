# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 1.x | ✅ |
| < 1.0 | ❌ |

## Reporting a vulnerability

Please **do not** report security vulnerabilities in public issues, discussions or pull requests.

Use GitHub's private vulnerability reporting:

1. Open the repository's **Security** tab.
2. Click **Report a vulnerability**.
3. Describe the issue, affected version/platform, and steps to reproduce.

You can expect an initial response within a few days. Once a fix is released, we are happy to credit you in the release notes unless you prefer to stay anonymous.

## Scope and design notes

- Nestdo is a local-first desktop application. It has no accounts, no telemetry and no server component; task data is stored in a local JSON file under the OS application data directory.
- The web demo stores data only in the browser's `localStorage` for the current origin.
- The desktop app loads remote content only to check for updates from the project's GitHub Releases (Tauri updater). Update artifacts are verified against a public key embedded in the app.
- Release builds are currently **unsigned** (no OS code-signing certificate). Verify that downloads come from the official GitHub Releases page of `sunLemonade/nestdo`.
- Never include personal task data, exported JSON files or secrets in reports.

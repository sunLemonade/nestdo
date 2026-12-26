# Use Tauri 2 with React and TypeScript

jw-todo is built as a Tauri 2 desktop app: Rust backend, system WebView frontend, React + TypeScript + Vite. The MVP targets Windows 10/11 but stays cross-platform. Tauri was chosen over Electron for a much smaller bundle and faster startup with the same web UI stack; .NET WPF was rejected to avoid a separate UI ecosystem.

**Considered Options**: Electron (larger bundle and memory footprint), .NET WPF (Windows-only, heavier UI iteration).

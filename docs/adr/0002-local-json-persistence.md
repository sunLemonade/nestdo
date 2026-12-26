# Persist state in a local JSON file

All 待办 (text, hierarchy, completion state, 专注时长) and the single in-progress 专注计时 are stored in one JSON file under the OS application data directory, written atomically. On restart the 待办 list is restored and a running 专注计时 resumes from its saved start time; a 倒计时 that elapsed while the app was closed is treated as ended (the due reminder fires) without marking its 待办 as 已完成. SQLite and remote sync were rejected because this is a single-user, offline, no-account app whose data fits comfortably in one small document.

**Considered Options**: SQLite (schema and migration overhead not justified yet), remote backend (requires accounts and network, out of scope).

# jw-todo

电脑端待办清单与专注计时应用（Windows 10/11 桌面端）：在底部输入框快速记录可嵌套的待办，并为每条待办启动自己的专注计时。数据仅保存在本机，无需账号与联网。

技术栈：Tauri 2 + React + TypeScript + Vite。领域词汇见 [GLOSSARY.md](GLOSSARY.md)，架构与持久化决策见 `docs/adr/`。

## 环境要求

- Node.js 20+ 与 pnpm
- Rust（stable）与 MSVC 工具链（Visual Studio Build Tools 的「使用 C++ 的桌面开发」及 Windows SDK）
- Windows 10/11 自带的 WebView2 Runtime

## 安装依赖

```bash
pnpm install
```

## 开发与测试

```bash
pnpm tauri dev     # 启动桌面应用（首次会编译 Rust）
pnpm dev           # 仅启动 Vite 浏览器预览（数据写入 localStorage）
pnpm test          # Vitest 自动化测试（TodoCore）
pnpm typecheck     # TypeScript 类型检查
cargo test --manifest-path src-tauri/Cargo.toml --lib   # Rust 壳层单元测试
```

## 构建 Windows 交付物

```bash
pnpm tauri build
```

构建完成后产物位于 `src-tauri/target/release/`：

- 可执行文件：`src-tauri/target/release/jw-todo.exe`
- NSIS 安装包：`src-tauri/target/release/bundle/nsis/jw-todo_<version>_x64-setup.exe`
- MSI 安装包：`src-tauri/target/release/bundle/msi/jw-todo_<version>_x64_en-US.msi`

只生成可执行文件、跳过安装包：

```bash
pnpm tauri build --no-bundle
```

首次执行 `pnpm tauri build` 时 Tauri 会自动下载 NSIS 与 WiX 打包工具，需要网络连接。

## 运行与数据

- 直接双击 `jw-todo.exe`，或运行任一安装包安装后启动。
- 应用状态保存在 `%APPDATA%\com.jwtodo.app\jw-todo.json`（原子写入）；文件损坏时会另存为 `jw-todo.json.corrupt` 并以空列表启动。
- 关闭窗口即退出应用，不驻留系统托盘。

## 快速上手

- 底部输入框回车或点击发送按钮添加顶层待办；新待办从输入框向上展开出现。
- 鼠标悬浮在输入框或输入框右侧的时长上滚动滚轮，调整下一条待办的专注时长（0–120 分钟，步长 5，默认 5；0 表示正计时）。
- 悬浮在待办右侧时间按钮上滚动滚轮调整该待办的专注时长；点击时间按钮开始专注计时并进入专注界面。
- 专注界面支持暂停/继续、结束与最小化；最小化后主列表顶部显示进行中的计时条。倒计时归零时发送系统通知并播放提示音，不会自动完成待办。
- 在待办行上按 Tab / Shift+Tab 或点击按钮缩进/反缩进（最多 7 级）；勾选完成后划线并在同级置顶；双击文字或点「编辑」修改，删除父待办会一并删除其子待办。

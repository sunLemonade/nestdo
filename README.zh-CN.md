# Nestdo

**本地优先的待办与专注应用 —— 嵌套任务、项目、标签、提醒、重复任务、统计与内置专注计时器。无账号、无云端、无订阅。**

[![CI](https://github.com/sunLemonade/nestdo/actions/workflows/ci.yml/badge.svg)](https://github.com/sunLemonade/nestdo/actions/workflows/ci.yml)
[![Release](https://github.com/sunLemonade/nestdo/actions/workflows/release.yml/badge.svg)](https://github.com/sunLemonade/nestdo/actions/workflows/release.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-555)

[English](README.md) · **简体中文**

![Nestdo — 今天视图](docs/screenshots/app-light.png)

**[下载 Windows / macOS / Linux 版](https://github.com/sunLemonade/nestdo/releases/latest)** · **[在线网页演示](https://sunlemonade.github.io/nestdo/demo/)** · **[项目主页](https://sunlemonade.github.io/nestdo/)**

---

## 为什么是 Nestdo

多数待办应用要求你注册账号、订阅付费，或者把数据存在它们的服务器上。Nestdo 是一个快速的原生桌面应用（Tauri 2 + React），全部数据只保存在你电脑上的一个 JSON 文件里。它足够简单，每天早上打开就能用；也足够完整，可以管理你的一周：7 级任务树、智能列表、日历、重复任务、提醒、专注时段与统计。

## 功能

- **最多 7 级嵌套任务** —— `Tab` 缩进、`Shift+Tab` 反缩进，拖拽调整同级顺序，双击文字打开行内编辑器。
- **智能列表** —— 收集箱、今天、即将到来、日历、所有任务、统计，以及自定义项目（带颜色）和标签。
- **任务详情** —— 优先级（无 / 低 / 中 / 高）、截止日期与可选时间、一次性提醒、重复规则（每天、工作日、每周、每月、每 N 天）、备注、多标签。
- **重复任务** —— 完成重复任务会推进其截止日期并保持未完成状态，完成记录保存在历史里。
- **每个任务都有专注计时器** —— 在任务的时间按钮上滚动滚轮设置 0–120 分钟，开始正计时或倒计时、暂停，并进入沉浸式全屏专注视图。切换到其他任务时会询问是否替换当前专注。
- **提醒** —— 到点弹出应用内提示，可选提示音与系统通知。
- **统计** —— 今日、近 7 天和累计的完成任务数与专注时长，12 周热力图，以及连续活跃天数。
- **搜索** —— 按文字过滤所有列表中的任务。
- **本地优先存储** —— 原子写入单个 JSON 文件，损坏文件自动备份，支持 JSON 导出/导入，无网络请求、无遥测。
- **桌面原生体验** —— 系统托盘（显示 / 退出）、关闭时最小化到托盘（默认开启，可关闭）、全局快速新建快捷键、记忆窗口大小、从 GitHub Releases 自动更新。
- **双语与主题** —— 英文与简体中文；浅色、深色或跟随系统。
- **网页演示** —— 同一套界面可以在浏览器中用 `localStorage` 试用。

## 截图

| 日历 | 统计 |
| --- | --- |
| ![日历视图](docs/screenshots/calendar.png) | ![统计视图](docs/screenshots/stats.png) |

| 深色主题 | 行内编辑器 |
| --- | --- |
| ![深色主题](docs/screenshots/app-dark.png) | ![行内任务编辑器](docs/screenshots/editor.png) |

## 下载与安装

从 [最新 Release](https://github.com/sunLemonade/nestdo/releases/latest) 下载对应平台的安装包：

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| Windows 10 / 11 (x64) | `.exe`（NSIS 安装程序）、`.msi` | 需要 WebView2（Windows 11 已自带）。 |
| macOS（Apple Silicon 与 Intel） | `.dmg` | 分别提供 `aarch64`（Apple Silicon）和 `x64`（Intel）构建。 |
| Linux (x64) | `.AppImage`、`.deb`、`.rpm` | 需要 WebKitGTK 4.1；托盘图标需要 appindicator。 |

### 未签名构建说明

v1.0.0 目前**未做代码签名**，首次启动时系统可能会提示：

- **Windows**：SmartScreen 可能显示“Windows 已保护你的电脑”。点击**更多信息 → 仍要运行**。`.msi` 也可以在终端运行 `msiexec /i Nestdo_1.0.0_x64_en-US.msi` 安装。
- **macOS**：Gatekeeper 可能提示“无法打开，因为无法验证开发者”。右键（或按住 Control 点击）应用 → **打开** → **打开**，或执行 `xattr -dr com.apple.quarantine /Applications/Nestdo.app`。
- **Linux**：先给 AppImage 加执行权限（`chmod +x Nestdo_*.AppImage`）再运行；`.deb` / `.rpm` 用系统包管理器安装即可。

每个 Release 都附带签名的更新产物，桌面版会在“设置 → 更新”中检查 GitHub Releases 并自动安装新版本，无需重新下载。

## 网页演示

不想安装可以先在线试用：**https://sunlemonade.github.io/nestdo/demo/**

网页演示由同一份源码构建，数据保存在浏览器的 `localStorage`（键名 `nestdo:state`），支持 JSON 导出/导入；不包含仅桌面端可用的功能（托盘、全局快捷键、系统通知提醒、自动更新）。

## 快捷键

`mod` 在 macOS 上是 `⌘`，在 Windows / Linux 上是 `Ctrl`。

| 快捷键 | 作用 |
| --- | --- |
| `mod` + `N` | 聚焦新建待办输入框（在日历或统计视图会先切回收集箱） |
| `mod` + `F` | 聚焦搜索框 |
| `Tab` / `Shift` + `Tab` | 缩进 / 反缩进当前获得焦点的任务行 |
| `mod` + `Shift` + `N` | 全局快捷键：唤起窗口并聚焦输入框（仅桌面版） |
| `?` | 打开快捷键列表（输入框内不触发） |
| `Esc` | 关闭弹窗或取消编辑 |

任务可以直接拖到同级任务上（放在上方或下方）调整顺序；在任务上的时间按钮或快速新建栏的分钟数上滚动滚轮可以调整专注时长。

## 数据与隐私

- **无账号、无云端、无遥测。** 除了你在“设置”里点击“检查更新”时访问 GitHub Releases，Nestdo 不发起任何网络请求。
- **只有一个文件。** 所有内容（任务、项目、标签、完成历史、专注记录、设置）保存在 `nestdo.json`：

  | 系统 | 位置 |
  | --- | --- |
  | Windows | `%APPDATA%\com.nestdo.app\nestdo.json` |
  | macOS | `~/Library/Application Support/com.nestdo.app/nestdo.json` |
  | Linux | `~/.local/share/com.nestdo.app/nestdo.json` |

- **安全写入。** 每次保存先写临时文件并刷盘，再原子重命名覆盖旧文件。若数据文件损坏无法读取，会先将原内容保存为 `nestdo.json.corrupt` 再以空状态启动。
- **可迁移。** “设置 → 导出 JSON”生成归你所有的备份；“导入 JSON”在确认后恢复并替换当前全部数据。
- **版本迁移。** 旧版 v1 数据会在加载时自动迁移，文件格式带版本号（`schemaVersion: 2`）。

## 开发

环境要求：[Node.js](https://nodejs.org/) 22+、[pnpm](https://pnpm.io/) 8+、[Rust](https://www.rust-lang.org/tools/install) 稳定版，以及你的系统所需的 [Tauri 2 依赖](https://v2.tauri.app/start/prerequisites/)（Linux 需要 `libwebkit2gtk-4.1-dev`、`libayatana-appindicator3-dev`、`librsvg2-dev`、`patchelf`、`libxdo-dev`）。

```bash
pnpm install
pnpm dev          # 浏览器预览 http://localhost:1420（localStorage）
pnpm tauri dev    # 完整桌面应用
```

检查与构建：

```bash
pnpm typecheck    # TypeScript 类型检查
pnpm test         # Vitest 单元测试
pnpm build        # 生产网页包 -> dist/
pnpm build:demo   # 网页演示包 -> dist-demo/（相对路径 base）
pnpm tauri build  # 桌面安装包（需要更新签名私钥，见下文）
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

### 项目结构

```
src/                  React + TypeScript 前端
  core/               纯领域逻辑：types、codec/迁移、TodoCore、views、stats、dates、focusClock
  components/         TaskList、TaskEditor、CalendarView、StatsView、SettingsDialog、ShortcutsDialog
  i18n/               中英文词典、Provider 与格式化工具
  platform/           运行时适配：Tauri 桌面 API、浏览器预览存储、专注提示音
  App.tsx             应用外壳与状态编排
src-tauri/            Tauri 2（Rust）壳层：原子 JSON 存储、托盘、插件、权限、图标
site/                 静态落地页（与网页演示一起发布到 GitHub Pages）
docs/                 ADR、截图、agent 文档
GLOSSARY.md           领域统一语言
```

### 发布

1. 生成一次更新密钥对：`pnpm tauri signer generate -w ~/.tauri/nestdo.key`，把公钥填入 `src-tauri/tauri.conf.json` 的 `plugins.updater.pubkey`。
2. 把私钥存为仓库 secret `TAURI_SIGNING_PRIVATE_KEY`（若私钥设置了密码，再设置 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`）。
3. 同步更新 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json` 与 `src/version.ts` 的版本号，提交后打标签：

   ```bash
   git tag v1.0.1 && git push origin v1.0.1
   ```

[Release workflow](.github/workflows/release.yml) 会用 `tauri-action` 构建 Windows、macOS、Linux 安装包，发布为 GitHub Release 并附带更新用的 `latest.json`。[Pages workflow](.github/workflows/pages.yml) 会把 `site/` 和网页演示发布到 GitHub Pages。

## 参与贡献

欢迎提交 bug、功能建议、翻译和 Pull Request。请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)；领域词汇见 [GLOSSARY.md](GLOSSARY.md)，设计决策见 [docs/adr/](docs/adr/)，安全问题请按 [SECURITY.md](SECURITY.md) 报告。本项目遵循[行为准则](CODE_OF_CONDUCT.md)。

## 许可

[MIT](LICENSE) © 2026 sunLemonade

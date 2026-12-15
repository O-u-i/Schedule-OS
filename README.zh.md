# Schedule OS

<p align="center"><strong>简体中文</strong> · <a href="README.en.md"><kbd>English</kbd></a></p>

## Dot × ScheduleOS

<p align="center"><img src="dot/dot-logo.png" alt="Dot：带两只眼睛的浅色云朵" width="120" /></p>

第一次在 Dot 对话里，把 [ScheduleOS 参考资料](dot/knowledge/scheduleos.md)和[这条短提示词](dot/setup-prompt.md)一起发给 Dot。以后在同一对话里直接说，例如：

> 周五我去新加坡旅游，周日晚上回来，帮我在 OS 里安排临时日程。

**发资料不会接通本机 OS。** Dot 能使用已授权的本机读写工具时，才可以查日历并添加；没有连接时就给出可手动录入的清单。详见 [Dot 使用指南](dot/README.md)。

<p align="center"><img src="public/logo-160.svg" srcset="public/logo-320.svg 2x" alt="" width="128" height="128" /></p>

Schedule OS 是一款 Windows 本地计划应用，供个人使用。你可以把长期项目拆成几步，在日历上安排下一步，再记录实际做到了哪里。无需注册账号，项目和记录保存在本机。

## 下载与安装

打开 [GitHub Releases](https://github.com/O-u-i/Schedule-OS/releases/latest)，在 `Assets` 中下载以 `_x64-setup.exe` 结尾的 Windows 安装包。

本指南适用于 **2.7.1**。应用默认使用简体中文，可在设置中切换为英文。

## 从一个项目开始

以「整理照片」为例：

1. 在「项目与画布」新建项目，再添加「挑选照片」「整理相册」「备份」几个节点。拖动节点的连接点，标出哪些步骤要先完成。
2. 到「日历与打卡」，把项目拖到要安排的日期。只发生一次的事可以单独添加为临时日程，不必创建项目。还没定日期的事项可以先放在待排区。
3. 根据实际完成情况更新节点或提交进度。周期项目可以逐次打卡；桌面缩略窗可查看和提交当日安排。

![项目库和工作树画布](docs/screenshots/workspace-zh.png)

*合成数据的开发版浏览器截图，界面布局可能与当前源码不同。*

## 周参考与目标大纲

「每周作息参考」把固定时段和可调整的作息示例分开显示。调整示例不会生成周期安排或替你打卡。日历和周参考显示同一份一次性日程；如果还不知道开始时间，可以留空。

已有 Markdown 笔记时，到「目标大纲」选择本机的 `index.md`。应用只读取入口显式列出的主题文件，按主题、项目和阶段展示内容。「近期重点」和「时间线」读取单独生成的 `reference-schedule.json`。如果大纲改过而排期还没更新，应用会保留排期对应的旧大纲并提示版本不一致。这些参考视图不会改动实际进度。文件格式和生成步骤见 [Markdown 参考大纲](docs/reference-outline.md)。

## 数据、备份与计划交换

已采用的计划、日程和实际记录由本机 SQLite 保存。应用没有云同步、多人协作或内置规划模型。

- 在「设置 → 数据迁移与恢复」导出或恢复 ZIP。数据包包含项目和工作树画布、日历和实际记录、每周作息模板，以及参考大纲、排期快照和审阅标记。恢复后可直接查看参考快照。换机后若需继续实时刷新，请另行带上原始 Markdown 文件和排期文件，然后重新选择大纲入口。
- 新导出的 ZIP 不携带本机目录绑定和 Dot 授权，恢复后需按需重新配置。备份未加密，请妥善保管；旧备份不会自动更新。
- 交换计划：在「设置 → 与 Athena 交换」选择 Git 工作树之外的本机目录，导出 `snapshot.json`。外部工具可据此准备 `*.plan.json`；在应用里核对差异并确认后才会写入主本。如果主本已变化，重新导出快照并预览新包。详见 [计划交换协议](docs/planning-bridge.md)。

真实计划、健康资料、数据库、交换文件和备份请放在 Git 工作树之外，不要作为问题附件上传。

## 从源码运行

在 Windows 上准备 Node.js 22（至少 22.12）、Rust stable（MSVC 工具链）和 [Tauri 的 Windows 开发环境](https://v2.tauri.app/start/prerequisites/#windows)，包括 Visual Studio C++ Build Tools、Windows SDK 和 WebView2。

```powershell
git clone https://github.com/O-u-i/Schedule-OS.git
cd Schedule-OS
npm.cmd ci
npm.cmd run tauri:dev
```

开发版使用独立的应用标识和数据库目录，首次启动时数据为空；如需在开发版复现现有数据，请从正式版通过“设置 → 数据迁移与恢复”导出备份，再在开发版导入。

提交改动前可运行这些检查：

```powershell
node scripts/verify-brand.mjs
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
cargo test --manifest-path src-tauri/Cargo.toml
```

运行 `npm.cmd run tauri:installer` 可生成 Windows 单用户安装包，并复制到项目根目录的 `installers/`。平时查看修复运行开发版即可；只有验收正式安装、升级流程时才需要安装该 EXE。`installers/` 已由 Git 忽略。

界面使用 React 和 TypeScript，桌面端使用 Tauri 2 与 Rust。更多细节见 [工作树设计](docs/worktree-architecture.md) 和 [变更记录](CHANGELOG.md)。

## 反馈与许可

欢迎通过 [GitHub Issues](https://github.com/O-u-i/Schedule-OS/issues) 报告问题。附上应用版本、复现步骤和脱敏后的日志即可；示例请用虚构数据。

源码采用 [MIT 许可](LICENSE)。第三方依赖的许可见[第三方说明](THIRD_PARTY_NOTICES.md)。标志图稿不适用 MIT；Sorenst 博客的公开展示和随站点分发另有[专项许可](THIRD_PARTY_NOTICES.md#sorenst)。

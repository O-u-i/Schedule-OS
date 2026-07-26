# Personal Schedule OS

Personal Schedule OS 是一个仅供个人使用的 Windows 本地桌面日程应用。它在登录 Windows 后自动启动，集中展示今日、逾期和本周任务，并跟踪个人项目进度。

## 功能

- 今日待办、逾期任务和今日已完成分组
- 任务创建、编辑、完成、进度调整和删除
- 项目创建、编辑、删除、任务关联及总体进度
- 周视图
- SQLite 本地持久化
- 可关闭的 Windows 开机自动启动
- 手动数据库备份和完整性校验恢复
- NSIS 单用户安装包

## 开发

前置条件：Node.js 22、Rust stable MSVC、Visual Studio C++ Build Tools、Windows SDK 和 WebView2。

```powershell
npm.cmd install
npm.cmd run test
npm.cmd run build
npm.cmd run tauri dev
```

生产安装包：

```powershell
npm.cmd run tauri build -- --bundles nsis
```

数据位于 Tauri AppConfig 目录的 `personal-schedule-os.sqlite3`。恢复前请保留有效备份。

## 文档

产品、路线、架构、数据模型、验收标准与决策记录见 `docs/`。


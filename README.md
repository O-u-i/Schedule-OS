# Personal Schedule OS

Personal Schedule OS 是一款仅供个人使用的 Windows 本地桌面应用。它以长期项目为核心：把项目安排到日历中的某一天，设置起始进度和阶段目标，之后提交实际进度，项目卡片会同步显示最新真实状态。

## v1.0.0 功能

- 长期项目创建、编辑、状态、颜色和归档
- 月历、选中日期详情和原生拖放安排
- 同项目同日唯一安排，重复拖放直接打开已有安排
- 起始、目标和实际进度管理
- 下一次计划、下一目标和最新实际进度
- 进度提交历史
- 可关闭的轻量进度动画
- 桌面缩略窗口、始终置顶、位置记忆和快速提交
- 系统托盘与 Windows 开机自启动
- SQLite 本地持久化、手动备份和安全恢复
- NSIS 单用户安装包

本项目不包含账户、云同步、团队协作、手机端、AI 规划、在线服务或复杂通知系统。

## 开发

需要 Node.js 22、Rust stable MSVC、Visual Studio C++ Build Tools、Windows SDK 和 WebView2。

```powershell
npm.cmd install
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run tauri dev
```

生成生产安装包：

```powershell
npm.cmd run tauri build -- --bundles nsis
```

## 数据

业务数据库位于 Tauri AppConfig 目录下的 `personal-schedule-os.sqlite3`。任务旧模型只在 `legacy_tasks` 中保留用于迁移审计，新应用不会读取或写入它。恢复备份前请关闭其它可能访问数据库的旧版本程序。

产品、架构、数据模型、路线图、验收标准与决策记录位于 `docs/`。

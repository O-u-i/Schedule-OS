# 架构

v2 工作树的完整模块、数据流与迁移设计见 [worktree-architecture.md](worktree-architecture.md)。

应用使用单 Tauri 进程、两个 Webview 窗口和一个 SQLite 数据库。

```text
Main / Widget React UI
        ↓
feature hooks + application services
        ↓
repository / event bus / platform services
        ↓
Tauri SQL + window/autostart/dialog/process APIs
        ↓
SQLite / Windows
```

## 前端

- `app`：窗口入口、主路由、应用壳和错误边界。
- `features/projects`：长期项目领域规则、卡片、表单和历史。
- `features/schedule`：安排领域规则、月历、拖放、日期详情和编辑器。
- `features/settings`：动画、自启动、备份与窗口入口。
- `features/widget`：桌面缩略窗。
- `infrastructure/database`：唯一允许包含 SQL 的前端层。
- `infrastructure/platform`：Tauri 平台能力适配器。
- `infrastructure/events`：窗口间失效通知；事件只携带实体类型和 id，SQLite 仍是真实数据源。

主窗口和缩略窗共享同一 Vite 入口，`WindowRoot` 根据 Tauri window label 渲染不同页面。写入后发送 `schedule-data-changed`，两个窗口重新读取 SQLite，不复制业务状态。

## Rust / Tauri

Rust 端注册 migration、托盘、单实例、自启动参数和备份恢复文件操作。主窗口关闭时隐藏到托盘；托盘“退出”才终止进程。`--autostart` 启动时隐藏主窗口并显示缩略窗。

## 数据一致性

`project_schedules.actual_progress` 及 `actual_submitted_at` 是进度事实。SQLite trigger 在同一事务中重算 `projects.current_progress` 并追加历史，避免前端双写。窗口位置由 `window_states` 持久化并在缩略窗启动时恢复。

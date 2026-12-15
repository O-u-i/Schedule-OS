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
- `features/routine`：临时事项、日期编辑与独立作息打卡。持久化在 `infrastructure/database/agendaRepository.ts`，不修改项目进度。
- `features/reference`：近期重点（默认入口）、目标大纲和参考时间线。排期使用包内大纲，不拿新版正文替换旧排期；审阅标记按来源隔离。
- `features/planning`：主本时间线、每周参考、候选包预览和采用。`usePlanWorkspace` 协调读取，`planningProjection` 计算可见范围和路径。每周参考不请求文件夹；主本时间线只读目录；日历和工作树保留画布顺序。
- `features/settings`：动画、自启动、备份与窗口入口。
- `features/widget`：桌面缩略窗。
- `infrastructure/database`：唯一允许包含 SQL 的前端层。
- `infrastructure/platform`：Tauri 平台能力适配器。
- `infrastructure/events`：窗口间失效通知；事件只携带实体类型和 id，SQLite 仍是真实数据源。

主窗口和缩略窗共享 Vite 入口，`WindowRoot` 按窗口加载各自模块。主窗口按路由加载日历、每周参考与主本时间线、设置和画布。折叠的近期重点与时间线不预先解析 Markdown。

写入后，当前窗口同步发送 DOM 事件，`schedule-data-changed` 只发给另一个窗口。订阅方按需重读 SQLite，不复制业务状态。CLI 写入不发 Webview 事件，临时日程与主本视图仍需核对主本身份和修订。

## Rust / Tauri

Rust 端注册 migration、托盘、单实例、自启动参数和备份恢复文件操作。关闭主窗口会退出应用，关闭缩略窗只隐藏该窗口。`--autostart` 启动时隐藏主窗口并显示缩略窗。

- `planning.rs` 负责[预览、事务采用与反馈快照](planning-bridge.md)。`planning/dot` 负责授权的本地命令，不是云连接。
- `reference.rs` 的 `handle_reference_request/read_workspace` 在同一把锁下读取大纲和排期，合并缓存写入。来源不可读时保留上次成功值并提示；确认排期已删除时清空旧值。这个显示回退不适用于 Dot 实时读取。
- `backup.rs` 管理升级前的一致性副本与便携包脱敏。升级检查点不覆盖已存在的副本，暂存和发布需同目录支持硬链接。恢复先迁移暂存库、核对主本与外键，再切换连接池。

## 数据一致性

已采用计划与实际记录以 SQLite 为准；目标、参考日期与容器不产生实际进度。节点、周期打卡和历史安排按各自规则投影到 `projects.current_progress`，前端不双写。窗口位置由 `window_states` 持久化并在缩略窗启动时恢复。

便携 ZIP 保留业务记录、每周模板、参考快照与审阅标记，但不传递本机交换目录、参考入口路径、Dot 绑定、权限和本机回执。**ZIP 与 SQLite 均不是加密格式**，仍须私密保存；旧导出不会自动更新。

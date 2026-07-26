# 决策记录

## 2026-07-27 · v1 产品模型

- 应用名称为 Personal Schedule OS，bundle identifier 为 `com.soren.personal-schedule-os`。
- 使用 Tauri 2、React、TypeScript、SQLite 和官方插件；不引入全局状态框架或 ORM。
- 核心模型从 Task 调整为长期 `Project` 与按日 `ProjectSchedule`。
- v0.3 首先实现月视图；同项目同日唯一。
- 项目状态手动选择 `active` / `paused` / `completed`，进度 100% 不自动改变状态。
- 新项目从 0% 开始，项目当前进度不可直接编辑。
- actual 可回退；编辑旧安排后重新提交，以新的提交时间作为最新事实。
- 未来安排的 start 是快照，不随项目当前进度自动重写，只提示用户校正。
- 项目使用归档、安排使用取消；旧 Task 只迁移到 `legacy_tasks`。
- 所有进度使用 0–100 整数，精度为 1%。
- 项目颜色使用受控 token，禁止任意 CSS 色值进入数据库。
- 动画可关闭，并服从操作系统 `prefers-reduced-motion`。
- 使用 Tauri 多窗口但共享单一前端入口；SQLite 为窗口间唯一事实来源。
- 自启动只显示约 340×280 的桌面缩略窗，默认置顶。
- 主窗口关闭隐藏到托盘；托盘“退出”才结束进程。
- 使用 single-instance plugin 防止重复进程。
- 使用 NSIS 当前用户安装模式，v1.0.0 暂不签名且不建设在线更新渠道。

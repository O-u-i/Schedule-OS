# Changelog

## 1.0.0 - 2026-07-27

### Added

- 长期项目、状态、受控颜色和归档
- 月历、项目拖放、日期详情和阶段目标编辑
- 起始、目标、实际进度以及单一事实来源
- 项目下一安排、下一目标和实际进度历史
- 可关闭且尊重系统设置的轻量动画
- 桌面缩略窗、始终置顶、位置记忆和快速进度提交
- 系统托盘、单实例和开机启动缩略模式
- SQLite v2 migration、备份校验、安全恢复和 NSIS 构建

### Changed

- 主导航合并为“安排”和“设置”
- 核心业务从普通 Task 列表改为 ProjectSchedule
- 原 `tasks` 表迁移为只读保留的 `legacy_tasks`

### Removed

- 今日、周视图和独立项目页
- Task UI、业务 service 和 repository

### Fixed

- 补充 Tauri SQL execute 权限，修复项目、安排和设置无法写入 SQLite 的问题
- 使用 Pointer Events 重写项目拖放，修复 WebView2 中日期无法接收放置的问题
- 增加拖动浮层、日期悬浮抬升、放置提示和释放脉冲动画

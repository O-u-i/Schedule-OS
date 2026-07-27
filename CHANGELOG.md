# Changelog

## 2.0.0-alpha.1 - 2026-07-27

### Added

- Project 一对一默认 WorkTree、WorkNode、WorkEdge SQLite v3 schema
- 旧项目默认工作树初始化、旧进度保留与迁移前安全副本
- 基于 `@xyflow/react` 的动态工作树编辑器
- 节点创建、编辑、拖动、复制、删除、多选、连接和右键菜单
- 六种连线语义、循环校验、连线编辑和自动进度
- Undo/Redo、自动布局、视口与位置自动保存
- 节点日历关联、Widget 节点摘要、ESLint 和图/migration 测试
- Windows migration 换行校验兼容，以及 Project/WorkTree 数据库原子初始化
- 修复节点拖动时画布瞬移、保存竞争、归档回跳和工作树重复加载
- schema v5 将节点删除、图恢复和批量位置保存改为 SQLite 原子操作
- schema v6 增加可持久化节点尺寸、自由项目颜色、周期项目配置与周期安排生成
- 安排会继承上一安排日的实际进度，并提供日均实际增量和目标平均差统计
- schema v7 将安排进度改为工作树节点集合里程碑，并增加周期终止日期/次数
- 工作树增加可靠的 Shift 左键平移、画布锁定、归位点和文字随节点缩放

### Known limitations

- alpha 暂不提供模板导入、跨会话版本历史和高级分支聚合规则
- 自动布局为轻量分层布局，不做关键路径分析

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

# Changelog

## 2.7.1 - 2026-12-15

### Fixed
- Load navigation, theme and accessibility styles at startup, independent of the first page opened. Load the canvas stylesheet for both project and folder views.
- Keep the last available reference schedule when its source directory is temporarily unavailable. Clear a confirmed removal on both refresh and export.
- Reject invalid restored workspaces before switching away from the current database. Include committed WAL data in pre-migration backups without overwriting existing checkpoints.

### Changed
- Load secondary views and expanded Markdown notes on demand. Reduce duplicate calendar refreshes and repeated lookups on long timelines.
- Exclude local exchange paths, reference bindings, Dot permissions and local write receipts from new portable backups. Backups remain unencrypted and existing exports are unchanged.

## 2.7.0 - 2026-12-10

- Add opt-in live Dot reads of the calendar, one-time events, goal outline and workspace plans; keep top-level source selection separate from nested actions.
- Allow authorized one-time additions through a revision-bound local command; fill only an empty day with a matching dated plan and never replace an existing calendar item.
- Keep elapsed entries at their original dates on the timeline. Project archiving is a manual action.
- Restore reliable Project Overview navigation and make weekly reference blocks editable by weekday without dragging. Preserve existing templates and agenda history.
- Preserve the existing IELTS profile for already-bound users. Restoring a backup clears Dot authorization and write receipts.
- Include weekly routine templates, reference snapshots and review marks in data packages. Restore compatible backups and reload the desktop views in the same process.

## 2.6.1 - 2026-10-29

### Changed
- Clarify reference outline hierarchy with a colored topic header, project sections and expandable stages.
- Distinguish missing schedules, empty timelines and unmarked upcoming focus, with a link back to the outline.

### Fixed
- Clear the internal schedule cache when its source file is missing so stale content cannot reappear after a later read error.
- Keep undated schedule items undated instead of displaying an outline date as a schedule date.

## 2.6.0 - 2026-10-29

### Added
- Read-only Markdown outline with theme cards, project details and expandable stages.
- Independent, version-bound reference schedule for the timeline and upcoming priorities.
- Local outline compiler, safe Markdown rendering and last-successful-content fallback.

### Changed
- Reference pages no longer modify actual check-ins, project archives or reference dates; execution remains in the calendar and project workspace.
- Reference review marks are isolated by source and remain separate from actual progress.

### Fixed
- Planning view tests no longer depend on a fixed current date.

## 2.5.0 - 2026-10-25

### Fixed
- Moving temporary agenda items no longer regenerates unrelated weekly routine examples; overlaps stay visible.
- Adopted and obsolete plan packages move into collapsed history without deleting files or replaying adoption.
- Date-only temporary events keep their start unknown instead of displaying midnight.
- Shared GlideSelect menus escape short-dialog clipping, hit actual option bounds and keep Escape local to the open menu.
- Calendar and weekly reference keep temporary agenda panels compact on the right; reference views count visible actions instead of reporting zero execution items.

### Changed
- One shared one-time-event editor supports optional start times and half-hour duration increments; schema v14 preserves existing events.
- Reference timeline cards use one editable reference date, valid date-zone drops, a two-field double-click editor and an accessible plan-path hint.
- Reference status stays separate from actual progress; reference plans can be viewed together across all horizons.
- Settings displays the actual build version.

## 2.4.0 - 2026-10-21

### Added

- 每周作息参考支持按星期自定义起床、用餐和运动时间，并保护至少 9 小时睡眠及 30 分钟入睡缓冲
- 日历与每周参考共享一次性临时日程，可从待排事项一次排入具体日期，结束时间未知时保持为空
- 日历增加仅限当天的手动作息打卡，不创建项目或行动进度
- 今日、目标大纲与时间线增加独立参考状态；项目库导航可收窄为紧凑栏

### Changed

- 目标大纲优先按判断依据、下一步与计划区间呈现；保留旧数据元字段兼容读取
- 日历和每周作息参考移到主导航日常安排区
- 修复兼容旧导入元数据，保留原始内容并继续拒绝未知格式

## 2.3.0 - 2026-08-11

### Added

- 周期项目新增创建后锁定的节点模式与打卡模式
- 打卡安排支持按节点记录未记录、已完成和未完成三态结果
- 打卡项目按所有到期项目计算累计打卡率，并保留节点标题历史快照

### Changed

- 打卡工作树节点仅使用未开始和进行中两种生命周期状态
- 打卡安排与普通节点进度分离，首次记录后节点自动进入进行中
- 周期安排会补齐至今天，未打开过的历史月份同样计入累计打卡率

### Fixed

- 删除打卡节点时保留历史结果，并移除尚未发生的未记录项目
- 取消的打卡安排不再计入累计打卡率，恢复后重新参与统计

## 2.2.1 - 2026-08-06

### Added

- 安排区项目搜索、与工作树单向同步的文件夹分组及折叠状态记忆
- 项目工作树与文件夹工作树共用的拓扑蛇形自动布局
- 可跨电脑迁移的 ZIP 数据压缩包导出、清单、界面状态与校验恢复

### Changed

- 工作树项目管理区、顶部栏和详情栏整体紧凑化，为画布释放更多空间
- 工作树项目区块缩小字号与高度，并增加独立描边
- 蛇形布局按节点尺寸增加横向和纵向安全间隔

### Fixed

- 数据恢复前执行 WAL checkpoint，并保留恢复前安全副本
- ZIP 恢复同时校验包格式、SQLite 完整性、schema 版本和必要数据表
- 跨电脑恢复改为清理旧 WAL/SHM、原子替换并执行真实写事务探测，失败时自动回滚

## 2.1.0 - 2026-07-27

### Added

- schema v8 扁平项目文件夹、单一文件夹归属和文件夹项目先后连线
- 文件夹独立工作树、拖放归类、项目节点缩放、自动布局、锁定和归位
- 文件夹折叠状态记忆和默认向右下方展开的斜向自动布局
- 文件夹内稳定拓扑排序与未归档成员项目等权平均进度
- 18 种项目颜色预设，继续支持任意颜色取色器

### Fixed

- 月历同日由 3 条扩展到 6 条紧凑项目条，第 7 条起显示数量摘要
- 项目卡片详情仅在点击或键盘 Enter/Space 后展开，不再悬停展开
- 文件夹项目拖放改用 Pointer Events，修复 WebView2 中项目无法放入文件夹的问题
- schema v9 修正起始节点快照算法，并实现安排节点状态与工作树双向同步
- 安排区增加项目进度一键清零，原子重置工作树节点和未来安排起点

## 2.0.0 - 2026-07-27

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

### Current limitations

- 当前版本暂不提供模板导入、跨会话版本历史和高级分支聚合规则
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

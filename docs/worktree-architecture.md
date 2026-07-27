# v2 工作树架构

## 领域关系

`Project` 是全应用唯一项目实体。安排区和工作树创建项目都调用同一 `projectService`，repository 在一个事务内写入 Project 和默认 WorkTree。

- Project 1 → N WorkTree：v2 只使用 `view_key = default`，唯一约束保证一个默认视图，同时允许未来新增视图。
- WorkTree 1 → N WorkNode / WorkEdge。
- Project 1 → N ProjectSchedule。
- ProjectSchedule 可通过 `work_node_id` 关联一个 WorkNode；数据库 trigger 验证节点属于同一 Project。
- Widget 联表查询 Project、ProjectSchedule 与 WorkNode，不维护第二份状态。

React 组件只调用 feature service；SQL 集中在 `src/infrastructure/database`，Tauri 平台能力集中在 `src/infrastructure/platform`。

## 进度计算

有效节点需满足 `include_in_progress = 1` 且状态不是 `skipped`。

- average：完成有效节点数 / 有效节点总数。
- weighted：完成有效节点权重和 / 有效节点权重和。
- `completed` 计入完成；`blocked`、`not_started`、`in_progress` 保留在分母。
- 空树或全部排除返回 0，结果四舍五入并限制为 0–100。
- 节点按 ID 只计算一次，与连线数量无关；reference 边不参与计算。

节点状态、权重和是否计入是事实数据，`projects.current_progress` 是 SQLite trigger 维护的投影。旧项目在未创建节点前继续显示 `legacy_progress`；首个节点写入时切换到 `work_tree`。之后提交旧式实际进度不会覆盖工作树进度。

## 图约束

WorkEdge 支持 dependency、sequence、parallel、optional、merge 和 reference。数据库禁止自连和同类型重复边，并验证两端属于同一工作树。service 通过迭代遍历检测依赖循环；reference 可以形成参考回路，因为进度算法不遍历边。

节点删除在事务内先解除安排关联，再删除节点；外键级联清理相关边。项目正常流程只归档，工作树可单独重置。

## 自动保存与同步

- 新建、删除、状态、连线：立即保存。
- 标题和详情：提交面板时保存。
- 拖动：拖动结束保存，避免每次 pointer move 写库。
- 视口：React Flow `onMoveEnd` 保存。
- UI 显示“已保存 / 正在保存 / 保存失败”，错误转换为中文用户消息。
- DOM/Tauri 事件总线通知安排区、项目列表与 Widget 重新查询 SQLite。

## Undo / Redo

v2 保存当前编辑会话的图快照，不撤销项目创建或 migration。撤销/重做在事务内恢复节点和边，并恢复仍存在的日历关联；跨应用重启不保留历史。后续可改为命令日志而不改变组件接口。

## Migration 与恢复

`0003_work_trees.sql` 是只追加 migration：

1. 扩展 Project 进度字段，并复制 `current_progress` 到 `legacy_progress`。
2. 建立 WorkTree、WorkNode、WorkEdge 与索引/约束。
3. 用稳定的 `tree-<projectId>` 为每个旧项目 `INSERT OR IGNORE` 默认工作树。
4. 扩展 ProjectSchedule 节点关联。
5. 重建 schedule progress triggers，避免实际进度覆盖工作树进度。
6. 设置 `PRAGMA user_version = 3`。

schema v4 增加 Project `AFTER INSERT` trigger，使 Project 与默认 WorkTree 在同一个 SQLite 语句中原子创建，避免前端连接池跨连接事务问题。

schema v5 把节点删除、Undo/Redo 图恢复和自动布局批量位置更新收敛为单次写入触发器，避免连接池并发写入和跨连接事务。节点拖动使用本地乐观更新；普通保存不再显示整页 loading 或触发 Fit View。

schema v8 新增扁平 `project_folders`、`project_folder_members` 与
`project_folder_edges`。成员表以 `UNIQUE(project_id)` 保证一个项目最多属于一个
文件夹；连线复合外键保证两端属于同一文件夹，循环检查触发器保证文件夹项目关系为
DAG。删除文件夹只级联删除成员关系和文件夹连线，不删除 Project、ProjectSchedule
或项目自身 WorkTree。文件夹进度由未归档成员项目实时等权计算，不落库。

schema v9 为安排增加完整节点状态快照。安排提交通过单条请求原子更新
ProjectSchedule 和 WorkNode；WorkNode 状态变化会回写最近一次已提交安排。后续计划的
起始节点只取日期之前最近一次实际完成快照，不再把历史起始集合重复累加。进度清零也
通过单条请求把项目节点重置为未开始，并清空未来计划的起始快照。

Tauri migration runner 按版本只执行一次；重复启动不会重复建树。内嵌 SQL 会统一规范化为 LF，确保 Windows CRLF 不改变已发布 migration 的校验值。迁移前 Rust 复制数据库为 `personal-schedule-os.pre-v3.sqlite3`，且不覆盖已有安全副本。手动恢复会校验完整性和版本。

旧记录没有 ID 的问题由 v1 迁移负责；项目重名不影响稳定 UUID。SQLite schema 约束拒绝无效状态、权重和跨项目节点关联。应用中途关闭时 migration 事务与版本记录负责回滚/重试。

## 快捷键与可访问性

- 双击空白画布或“＋ 节点”：新建节点。
- 拖动节点：移动；拖动连接点：创建顺序边。
- Ctrl/Command 多选；右键节点提供复制和删除。
- `Ctrl+Z` 撤销，`Ctrl+Shift+Z` 重做，`Ctrl+D` 复制，`Delete/Backspace` 删除。
- 工具栏提供自动布局和 Fit View；React Flow Controls 提供缩放和平移。
- 状态同时显示中文文字和符号/边框，不只依赖颜色；关键按钮有 label 或 tooltip，并尊重 reduced motion。

## 扩展点

新节点类型只需扩充 `node_type` 约定与 Node renderer；数据表不限制固定枚举。高级分支规则可写入 WorkTree settings 或节点 metadata，并在独立 progress strategy 中实现。Widget 通过统一查询扩展，不嵌入完整画布。

## 当前限制

- v2.0 仅实现平均/权重策略；“任一分支”“至少 N 分支”、父节点聚合和关键路径留待后续。
- 自动布局是无递归的轻量分层算法；复杂大图不做交叉最小化。
- Undo/Redo 仅当前会话。
- 模板、导入、项目恢复入口和跨项目复制尚未实现。
- 产品仍坚持本地单用户范围，不计划云同步、协作、AI 规划或外部日历。

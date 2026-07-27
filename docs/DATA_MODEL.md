# 数据模型

schema v3 新增工作树表，schema v4 原子初始化新项目的默认工作树，schema v5 原子处理图恢复、节点删除关联清理和批量位置保存，schema v6 新增节点尺寸、自由项目颜色、周期项目和安排统计所需字段，schema v7 新增节点集合里程碑与周期终止条件。详见 [worktree-architecture.md](worktree-architecture.md)。

## projects

- `id`：UUID 文本主键
- `name`、`description`
- `current_progress`：0–100 整数，只由数据库 trigger 维护
- `status`：`active` / `paused` / `completed`
- `color`：受控颜色 token
- `created_at`、`updated_at`：UTC RFC 3339
- `archived_at`：可空；非空表示归档

项目状态由用户手动维护，100% 不自动改变状态。

## project_schedules

- `id`、`project_id`
- `scheduled_date`：本地日历日期 `YYYY-MM-DD`
- `start_progress`、`target_progress`
- `actual_progress`：可空，0–100 整数
- `actual_submitted_at`：实际进度的提交时间
- `note`
- `status`：`planned` / `submitted` / `cancelled`
- `created_at`、`updated_at`

约束：

- `(project_id, scheduled_date)` 唯一。
- `target_progress >= start_progress`。
- `submitted` 必须同时拥有 actual 值和提交时间；其它状态必须同时为空。
- actual 可以低于、等于或高于 target。
- 编辑旧安排并重新提交 actual 时，新的提交时间决定它是否成为最新事实。

## 项目当前进度

单一事实来源是状态为 `submitted` 的安排，按：

```text
actual_submitted_at DESC, updated_at DESC, id DESC
```

排序后的第一条 `actual_progress`。`projects.current_progress` 只是该事实的物化投影。未来 target、计划快照和项目状态都不能改写当前进度。

## 其它表

- `project_progress_history`：每次实际进度提交的不可变历史记录。
- `app_settings`：动画、自启动初始化等键值设置。
- `window_states`：窗口位置、大小和置顶状态。
- `legacy_tasks`：从 v1 schema 迁移的旧任务归档，新业务不读写。

所有 migration 使用连续整数版本，只能追加，已发布 migration 不得修改。

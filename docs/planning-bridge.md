# Planning bridge protocol v1
JSON snake_case. One Tauri command: handle_plan_request({request:{action,...}}), returns JSON or Chinese error. Main window alone may mutate/configure.

Actions:
- read_workspace -> Snapshot; pure SELECT, no recurring generation.
- list_packages -> {exchange_directory,packages:[{name,valid,error,package_id,summary}],snapshot_stale}. Discover startup/focus/manual refresh.
- preview_package {name} (top-level *.plan.json) OR {package:PlanPackage} (UI). -> Preview.
- apply_package {preview_token,confirm_risks:boolean} -> {package_id,already_applied,revision,snapshot_stale,export_error}. Token binds exact content, file reread, transactional revision recheck. confirm_risks only supplied by main-window user confirmation UI, never by package.
- export_snapshot -> {path,revision,snapshot_stale:false}; writes the fixed snapshot.json atomically, outside Git worktrees only.
- configure_exchange {directory}; existing canonical local directory without links, outside Git worktrees; empty resets AppConfig/exchange. -> {exchange_directory}.

Snapshots and plan packages can contain private plans and actuals. Keep them, SQLite backups and ZIP data packages outside Git worktrees. If an older installation already points at a worktree, the plan master remains readable and an adopted package remains adopted even when its feedback export is blocked (`export_error`). Choose a private exchange directory; existing exports are not moved or deleted automatically.

Snapshot={protocol_version:1,master_id,revision,exported_at,exchange_directory,snapshot_stale,goals,projects,nodes,commitments,budgets,constraints,evidence}. Rows are DB snake_case, nullable remains null; DB booleans 0/1.
Goal: id,parent_id,title,description,success_criteria,planned_start,planned_end,hard_deadline,priority,status,created_at,updated_at. status draft|active|achieved|paused|archived, priority low|normal|high.
Project: existing projects columns plus goal_id nullable; progress never directly changed.
WorkNode: existing work_nodes plus project_id,parent_id,planned_start,planned_end,estimate_minutes,acceptance_criteria,appointment_start_minute. node_type container excluded from progress AND schedule targets. Existing task/milestone supported. deadline=hard deadline.
Read-only legacy diagnostic: a node with unreadable metadata or an invalid fixed-start value also includes `metadata_warning`. Its original `metadata` string remains unchanged and `appointment_start_minute` is null to represent an unknown value, not a confirmed absence of a fixed start. This response-only diagnostic is not a permitted operation field.
Commitment: id,node_id,week_start,planned_minutes,status,created_at,updated_at. Monday YYYY-MM-DD; status proposed|adopted|released. One node/week.
Budget: week_start,capacity_minutes,note,updated_at; nullable gross capacity before fixed constraints, not adopted workload. UI subtracts the union of active fixed intervals once; do not enter an already-net discretionary budget as gross capacity. Unknown remains null.
Constraint: id,title,day_of_week,start_minute,end_minute,start_date,end_date,status,created_at,updated_at. day 1..7 Monday; minute 0..1440; dates nullable; active|inactive. No full time calendar.
Evidence: id,node_id,schedule_id,locator,note,source,verification,recorded_at. pending|accepted|rejected. Append-only, no inferred verified completion.

PlanPackage={protocol_version:1,package_id,master_id,base_revision,source:'codex'|'manual',summary,operations}. Operation={entity,action,id,data}. Unknown fields/keys reject; max 1000 ops, 2MiB; IDs 1..128 nonblank no path separators/control. Source informational only.
- goal/upsert keys parent_id,title,description,success_criteria,planned_start,planned_end,hard_deadline,priority,status. New title required. Defaults '',normal,draft.
- project/upsert keys goal_id,name,description,status,color,custom_color,project_type,recurrence_kind,recurrence_value,recurrence_start_date,recurrence_end_date,recurrence_count,recurrence_tracking_mode. New name required; defaults active,ocean,#2563EB,long_term,node. No progress writes; recurring mode immutable.
- node/upsert keys project_id(required new; immutable existing),parent_id,title,description,status,node_type,planned_start,planned_end,deadline,estimate_minutes,appointment_start_minute,acceptance_criteria,weight,include_in_progress,is_optional. New title/project_id required; defaults task,not_started,1,1,0,null. Same-tree acyclic parents; container excluded; positions preserved.
- commitment/upsert keys node_id,week_start,planned_minutes,status. New node_id/week_start required; defaults 0,proposed.
- budget/upsert id=Monday week_start; keys capacity_minutes,note. New capacity_minutes required.
- constraint/upsert keys title,day_of_week,start_minute,end_minute,start_date,end_date,status. New title/day/start/end required; default active.
- evidence/append keys node_id,schedule_id,locator,note,source,verification. New node_id required; defaults '', '',manual,pending. locator OR note nonblank. New ID for revised verdict, no updating history.
No delete. Archive goal/project, release commitment, deactivate constraint, skip node via fields.

## Preview response and transaction semantics

Preview={preview_token,package_id,summary,master_id,base_revision,current_revision,already_applied,changes:[{entity,action,id,label,before,after}],candidate_snapshot:Snapshot|null,risks:string[],requires_confirmation}.

- The backend starts one immediate SQLite transaction. It reads master_id and current_revision from planning_state **before** simulation, then validates the package identity, receipt and base revision inside that same transaction. For a new package, base_revision must equal this pre-simulation current_revision.
- Each change contains the operation's actual database row before simulation and its database row after **all** operations (null for an absent row). These field differences remain available for exact review; they are not enough to reconstruct the full candidate workspace.
- For a new, valid package, candidate_snapshot is the complete simulated post-operation Snapshot produced by the same snapshot_rows query inside that transaction. It includes all seven collections, not only changed rows. Nodes include the work-tree JOIN's project_id and scheduled_date projection; database triggers and dependent projections have already run. The frontend must not overlay raw after rows onto another snapshot or invent missing joined fields.
- candidate_snapshot.master_id identifies the same master. Its revision is the simulated **post-operation** revision, which may exceed base_revision/current_revision because revision triggers ran. It is not required to equal the pre-simulation revision and is not an adopted revision. Snapshot timestamps and stale/export metadata in this object describe the simulated view, not a saved export.
- The transaction is explicitly rolled back before the response is returned. Business rows, dependent rows and planning_state revision do not persist; no receipt is inserted and no feedback snapshot is exported by preview. A transient preview_token is retained in the desktop process to bind the exact package content (and its source file, when applicable) for a later, separate apply request. Merely rendering or switching this preview never adopts a plan.
- An exact replay is recognized by the existing receipt's package ID **and exact canonical content**. It returns already_applied=true, candidate_snapshot=null and no new simulation risks; it does not simulate or create a second candidate. The package's old base revision may differ from current_revision only for this exact replay. Reusing a package ID with different content or using another master is rejected.

Risks include any new/changed goal; changed acceptance criteria, hard deadline or high priority; increased adopted weekly minutes; active fixed-constraint edits; actual node-state/progress changes; and accepted evidence. Risky changes require explicit main-window user confirmation even when source is codex. No package-level approved field is accepted.

## Frontend candidate review and adoption protection

The desktop's current response always supplies master_id and candidate_snapshot. TypeScript marks them optional only so older field-diff-only preview responses remain readable; missing fields do not authorize a guessed visualization.

The read-only candidate visualization requires all of the following:
- already_applied is false; candidate_snapshot exists and has all seven collections with safe row shapes.
- preview.master_id, the currently loaded Snapshot.master_id and candidate_snapshot.master_id match.
- The currently loaded Snapshot.revision equals preview.current_revision and preview.base_revision; all revisions are nonnegative safe integers, and candidate_snapshot.revision is at least the current revision.

A missing candidate, identity/version mismatch, invalid collection or already-applied receipt shows an explicit fallback asking for a fresh read/preview. Existing field differences remain reviewable. This fallback is not permission to adopt, and it does not silently combine old chat state or raw row differences with a newer master.

The candidate view is a collapsible, read-only goal/project/group/action outline with five rolling horizons: one week, one month, three months, one year and three years. It uses the existing date-window overlap rules, retains undated work and ancestors needed for matching children, and preserves original titles, descriptions, next steps and acceptance criteria. Interface labels are localized separately. Dates, estimates and simulated capacity remain proposals, not evidence of actual completion; old project progress is not presented as a forecast. Proposed effort is separate from adopted effort. Capacity remains unverified when the budget or adopted estimates are missing; a known simulated calculation is not a guarantee that fixed periods or conflicts were checked by the user.

The visual view coexists with field differences, risk messages and the explicit confirmation checkbox; it provides no edit, apply, export or configuration action. PlanningPage also locks adoption if the loaded master identity/revision changed after preview or a new package's base/current revisions differ. Risky adoption remains disabled until the main-window checkbox is checked. The backend independently rereads a source file, checks the token/content and revalidates the base inside the apply transaction, even if the UI previously allowed a click. Preview rendering, fallback text and model-generated package metadata never replace these protections.

Frontend owns src/features/planning/planService.ts invoking these actions and creates manual packages; preview/apply same as files. Backend DB revision triggers cover old UI/Widget. apply exports snapshot; old writes mark snapshot_stale and focus/refresh exports. SQLite sole master; snapshots transfer only.

## 计划视图与每周参考 / Planning views and weekly reference

2.3.3 开发视图不新增协议实体或数据库迁移。今日 / 本周把已排期行动与无日期待排期分开，不把 backlog 当作本周承诺。计划范围可选择目标关联计划、所有项目、未关联目标的旧项目，或单个目标及其下级目标；范围、搜索和观察跨度只影响显示，不移动、删除或重新安排计划。

连续时间轴按真实开始、结束、安排和截止日期形成站点；宽度充足时水平展示，不足时沿同一根轴蛇形折行，DOM 和键盘顺序仍按日期。节点间距不是实际时长。跨观察起点的区间保留原起止日期，无日期行动在轴外列出，不捏造日期或未知结束时间。

`/weekly` 是独立“每周作息参考”，只从当前快照的 `constraints` 读取有效固定时段，保留用户标题和生效日期；不调用原日历的周期生成入口。七天查看、周切换和作息模板保存都不创建行动、`Commitment`、`ProjectSchedule` 或打卡，也不修改主本修订。空白不是已验证的可用容量，作息示例不是已采用计划或药物安排。

只有明确点击“保存参考模板”才写入本机 `localStorage` 的 `scheduleos.weekly-reference.v1`。它是 UI 偏好，不在 SQLite、`Snapshot`、`PlanPackage` 或现有 ZIP 数据包的 UI-state 白名单中，因此不随 ZIP/快照/计划包迁移；换机或清除界面存储后须重新设置。损坏偏好读取失败时保留原内容并提示，不静默覆盖。上述查看或模板保存均不能替代实际任务的手动添加、确认与结果记录。

The 2.3.3 development views add no protocol entity or database migration. Today / This week keeps scheduled actions separate from undated backlog, without treating the latter as a weekly commitment. Scope can show goal-linked plans, all projects, legacy projects without a goal, or one goal and its descendants. Scope, search and observation windows affect display only; they do not move, delete or reschedule plans.

The continuous timeline creates stops from actual planned starts, ends, scheduled dates and deadlines. It is horizontal when space allows and follows the same axis through serpentine wrapping otherwise; DOM and keyboard order remain chronological. Node spacing is not elapsed time. Intervals crossing the observation boundary retain their original dates; undated work stays outside the axis, with no invented date or end time.

`/weekly` is a separate **Weekly reference**, reading effective fixed periods from the current snapshot's `constraints` while retaining user titles and effective dates. It does not call the original calendar's recurring-generation path. Viewing seven days, changing weeks and saving the routine template create no action, `Commitment`, `ProjectSchedule` or check-in, and do not change the master revision. Blank space is not verified capacity, and routine examples are neither adopted plans nor medication schedules.

Only an explicit **Save reference template** writes `scheduleos.weekly-reference.v1` to this device's `localStorage`. This UI preference is not in SQLite, `Snapshot`, `PlanPackage` or the existing ZIP UI-state allowlist, so it does not migrate with those packages. Set it again after changing devices or clearing application UI storage. Unreadable preferences remain untouched and show a warning instead of being silently overwritten. Viewing or saving a reference does not replace manually adding and confirming actual tasks or recording outcomes.

## 修订稳定性与周期补齐 / Revision stability and recurring materialization

2.3.2 以只追加的 `0012_stable_recurring_reads.sql` 升至 schema 12，替换周期生成触发器，不改写已发布迁移。重复请求已经生成的周期日期时，若打卡累计进度和投影来源均未变化，不再仅更新 `projects.updated_at`，避免无业务变化的主本修订增长。既有安排、打卡明细和实际结果保持；不回滚历史生成或取消记录。工作树的加载路径也不再调用最近打开时间写入；实际编辑和明确保存不受影响。

`read_workspace` 仍是纯读取，不触发周期生成。但原日历与桌面缩略窗的 `listRange` / `listToday` 会调用已有周期生成入口，补齐规则范围内尚未存在的安排或打卡明细。真实插入仍通过修订触发器增长主本 revision；累计进度确实变化时也正常更新。因此不能把日历导航称为绝对只读，也不能在新增后继续采用旧 revision 的候选包。应重新读取快照并预览；主本身份、精确内容 token、事务采用和同包幂等保护不变。

Version 2.3.2 adds `0012_stable_recurring_reads.sql` as append-only schema 12, replacing the recurring-generation trigger without editing released migrations. Repeating a generation request for existing dates no longer updates `projects.updated_at` when both the cumulative check-in progress and its projection source are unchanged, avoiding master-revision growth without a business change. Existing schedules, check-in items and actual results remain intact; historical generated or cancelled records are not rolled back. Loading a work tree also no longer writes its last-opened timestamp; actual edits and explicit saves are unaffected.

`read_workspace` remains a pure read with no recurring generation. The original calendar and desktop widget use `listRange` / `listToday`, which can still materialize missing schedules or check-in items within the recurrence range. Real insertions still advance the master revision through existing triggers; genuinely changed cumulative progress is updated normally. Calendar navigation is therefore not absolutely read-only. Read a fresh snapshot and preview again after new data rather than applying a package against an old revision. Master identity, exact-content tokens, transactional adoption and same-package idempotency remain unchanged.

## Safety and verification limits

The exchange is local; package source is descriptive metadata, not authentication or permission. Main-window confirmation must cover changes to actual state as well as important plan constraints. Snapshots are not writable masters. Tests use synthetic databases, never the live personal database. Protected planning graphs may reject legacy whole-graph Undo/Redo to preserve plan metadata and evidence; normal graphs retain existing behavior. Build, browser harness, native launch, migration of real data and installation are separate acceptance stages.

## 单次固定开始时间 / One-off fixed starts

`node.appointment_start_minute` 是可空整数（0–1439），表示 `planned_start` 当日的本地开始时刻；只有开始、没有结束的事件不必虚构时间区间。存在时必须有合法开始日期，结束日期只能为空或同日；估时不是结束时间。旧快照省略该字段时按未设置处理，当前后端快照和差异会显式返回整数或 null。

包只开放该 scalar，不开放任意 `metadata` 写入。后端受控合并既有 metadata 对象并保留其余键；null 只清除此键，损坏 metadata 报错而不清空。仍使用既有事务、身份、修订、预览 token 与幂等保护，不增加 migration、不改变实际进度或 actuals。更改已设置的时刻或关联日期须经过风险确认。

今日、本周、大纲、时间线和候选预览显示日期、开始时刻及“结束时间待定”，同日按时刻排序。本周存在结束未知的未完成事件时，固定时长仍只统计有界约束，但容量标记未核验，不把未知占用当作已证实的零分钟。不提供闹钟或通知。

`node.appointment_start_minute` is a nullable integer from 0 to 1439, a local start on `planned_start`. A known start requires a valid start date; the end date must be empty or the same day. An effort estimate never implies an end time. Older snapshots may omit the field; current backend snapshots and before/after rows return a minute or null explicitly.

Packages can write only this scalar, not arbitrary metadata. The backend merges its controlled metadata key, preserves unrelated keys, and rejects malformed metadata without clearing it. Null removes only this key. Identity, revision, preview-token, transaction and idempotency protections remain in force. No migration, actual-progress or actuals change is introduced. Changing an existing fixed start or its date requires risk confirmation.

Today/This week, outline, timeline and read-only candidates show the date, start and unknown end; same-day actions sort by time. An unfinished appointment with no known end keeps the weekly capacity unverified. It is not silently treated as proven zero occupancy. This feature does not provide an alarm or notification.

## 旧元数据的兼容读取 / Legacy metadata read compatibility

2.3.1 开发构建允许读取包含旧非法 JSON、非对象 JSON 或非法固定开始值的主本与导出包。快照及候选模拟不修复或清空原文：节点携带 `metadata_warning`，固定开始值返回 null，其他项目和节点仍可读取。null 与警告共同表示时间未知；不能把它解释为已经确认没有预约，也不能因此宣称容量已核验。

写入仍严格校验：受影响节点在计划编辑器中只读，尝试通过计划包更新该节点会被拒绝；正常节点仍可预览和采用。追加投入或证据不重写 metadata，仍可继续。旧画布的整图撤销 / 重做若发现目标图的节点或连线 metadata 无法解析为对象，则拒绝恢复，避免映射时的空对象覆盖原文；不写 metadata 的普通画布编辑不受此守卫影响。该只读兼容不等于数据修复，也不代替安装、原生运行或本人采用验收。

The 2.3.1 development build can read a workspace or exported package containing legacy malformed JSON, non-object JSON or invalid fixed-start values. Snapshot and candidate simulation preserve the raw metadata, attach `metadata_warning`, and project the start as null without blocking other nodes. Null together with the warning means unknown timing, not verified absence of an appointment; capacity remains unverified when relevant timing is unknown.

Mutations remain strict: affected nodes are read-only in the plan editor and rejected by node package updates, while unaffected nodes remain previewable and adoptable. Effort and evidence records do not rewrite metadata and remain available. Whole-graph canvas Undo/Redo rejects a target graph whose node or edge metadata cannot be parsed as objects, preventing an empty mapped object from replacing the raw value; ordinary canvas edits that do not write metadata remain available. Read compatibility is not metadata repair or evidence of installation, native runtime acceptance or personal plan adoption.

# Soren Schedule OS

<p align="center"><img src="public/logo-160.svg" srcset="public/logo-320.svg 2x" alt="Soren Schedule OS" width="160" height="160" /></p>

标志直接采用用户提供的原始 SVG，[原件母版](public/logo.svg)与侧栏、README 和原生图标源逐字节一致，保留透明背景及原始细节，不再描摹、简化或重新采样 SVG。原件约 1.43 MB，本身使用 SVG 容器内嵌 PNG，并非纯矢量路径；保真来自直接保留原件，不宣称位图可以无限放大。Windows PNG/ICO 仅按系统所需尺寸从同一内嵌原图生成。

**简体中文** · [English](#english)

[![GitHub](https://img.shields.io/badge/GitHub-O--u--i%2FSoren--Schedule--OS-181717?logo=github)](https://github.com/O-u-i/Soren-Schedule-OS) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Soren Schedule OS 是开源、单用户、本地优先的 Windows 计划与进度平台。当前源码版本为 2.5.0，提供目标大纲、连续时间轴、独立每周作息参考、一次性日程与本地计划包：把长期方向落实到项目、行动和每周承诺，同时保留日历、工作树、周期打卡与 ZIP 数据迁移。源码提交与 Windows 安装包发行是不同步骤；请勿把源码版本或浏览器截图当作自己设备的安装验收结果。

本项目最初通过 Vibe Coding 构建；欢迎提交脱敏复现步骤、提出改进或 Fork。它不包含账户、云同步、团队协作、手机端、内置模型执行器、云端 AI 规划、在线服务或复杂通知系统。

## 当前开发能力

- 默认“今日 / 本周”，目标大纲和连续时间轴；同一目标按 1 周、1 月、3 月、1 年、3 年查看
- 参考计划默认完整可见，可按跨度筛选；独立参考日期和审查状态不改写实际进度或硬截止
- 独立“每周作息参考”：按星期调整起床、用餐与运动参考；保护 9 小时睡眠及 30 分钟入睡缓冲
- 日历与周参考共享一次性临时日程；安排后只在指定日期出现，不加入项目库或周期计划
- 日历提供仅限当天的手动作息打卡，不推导完成度或健康结果
- 目标 → 项目 → 行动，日期区间、工时估计、判断依据、周承诺与固定时段
- 单次行动可记录固定开始时刻，结束未知不造时长；各计划视图按时刻展示，未知占用保持容量未核验
- 本地计划包发现、差异预览、风险确认、事务采用与只读快照反馈
- 主本身份、修订校验和同包幂等，拒绝旧建议静默覆盖人工修改
- 项目库总览、可收窄至图标栏的导航、按需详情面板；画布选择/漫游、缩略图和键盘操作
- 中文优先，可切换完整英文界面；语言切换不改变业务数据或重挂编辑器，托盘和应用文件对话框标签同步切换
- 重做月历与日期详情，直接输入年份、选择月份；保留上/下个月和今天，支持键盘选日
- 原日历、工作树、文件夹、节点和打卡历史继续可访问

计划不是实际完成证据。容量、硬截止和个人成果仍须按来源确认；外部 Agent 可以准备候选包，但不能越过主窗口预览和确认流程。

### 计划视图与参考

- **今日 / 本周**区分执行安排和只读的本周计划参考；参考日期不是本周投入承诺，也不自动完成行动。
- **目标大纲 / 时间线**默认显示当前目标关联的全部参考行动，也可选择单个目标及其下级目标；归档项目可作为参考显示，不恢复执行。筛选只派生视图，不修改主本。
- **时间线**沿连续日期轴查看，每项行动只显示一次。拖到有效日期区块，或双击修改参考状态与参考日期；悬浮/聚焦 `?` 查看完整计划路径。参考状态为灰/绿/红，不代表实际打卡。
- **每周作息参考**（`/weekly`）按当前已登记固定时段及有效日期显示七天课表，附可调整的作息示例。至少保留 9 小时睡眠及 30 分钟入睡缓冲；起床、用餐、跑步和健身可按星期调整，球类为可选。模板不会生成项目或循环安排。
- **一次性临时日程**在“日历与打卡”中记录会议等单次事项；可先放入待排区，再从日历或周参考选日期和时间。排期后从待排区移出，只出现在指定日期，不创建 Project 或 WorkNode；开始时间可留空，时长按 0.5 小时调整；旧事项未知结束仍保持未知。日历和周参考共用同一编辑器。
- **本日作息打卡**需手动点击，只能记录当天；不把计划参考、空白时间或打卡状态解释成健康结果。

作息模板只在点击“保存参考模板”后写入本机 `localStorage`，不是 SQLite 计划主本；当前不包含在 ZIP 数据迁移包、反馈快照或计划包中。换机或清除应用界面存储后，需要重新设置。模板不安排服药时间，服药遵医嘱。一次性日程与作息打卡属于 SQLite 数据，会随数据库备份迁移。


<a id="screenshots"></a>

## 界面截图

截图均采用合成演示数据，不含私人计划、健康资料或真实数据库。浏览器预览不等于 Windows 安装、原生桌面运行或真实数据升级验收。

### 连续时间轴 · 2026-10-21

以下是 2.3.3 开发中的真实时间轴组件浏览器预览，不是设计稿。宽度不足时同一条轴连续折行；[水平单行示例](docs/screenshots/timeline-straight-zh.png)展示空间充足时的布局。节点间距不代表实际时长。

![连续时间轴：按日期蛇形折行，无日期行动单独保留（合成演示数据）](docs/screenshots/timeline-zh.png)

### 每周作息参考 · 2026-10-21

以下是 2.3.3 开发源码中的真实每周参考组件浏览器截图，使用虚构课程与作息示例，不是个人课表、已采用计划或真实主本。固定时段与可调整示例分开显示；短时段保留完整时间，长标题可打开只读详情。查看和保存参考模板不会生成任务或打卡，也不代表 Windows 已安装或通过原生桌面验收。

![每周作息参考：七天固定时段与可调整示例（2026-10-21，2.3.3 浏览器合成数据）](docs/screenshots/weekly-reference-zh.png)

### 既有应用界面 · 2026-10-20

以下三张图来自 2.3.1 开发源码的真实浏览器界面，使用当前原始 SVG 和内存合成数据。已检查直接跳转年份及英文切换；这些历史截图不冒充 2.3.3 完整应用验收。

### 今日与本周

![今日与本周：行动、容量与本地计划交换（合成演示数据）](docs/screenshots/planning-zh.png)

### 日历与直接选年

![日历：直接输入年份、选择月份与查看日期安排（合成演示数据）](docs/screenshots/calendar-zh.png)

### 项目与画布

![项目与画布：项目库、关系与行动路径（合成演示数据）](docs/screenshots/workspace-zh.png)

## 保留的 v2.3.0 能力

- 长期项目创建、编辑、状态、颜色和归档
- 月历选中日期详情、原生拖放、同项目同日唯一安排
- 18 种颜色预设与自定义颜色
- 项目与文件夹工作树、拓扑排序、蛇形布局、锁定和归位
- 节点、六种关系连线、缩放、平移、多选和自动布局
- 节点编辑、复制、删除、会话内撤销/重做和自动保存
- 平均节点与节点权重进度模式，节点与日历状态双向同步
- 周期项目节点推进或逐日打卡，累计打卡率与未记录状态
- 进度历史、下一目标、桌面缩略窗和快速提交
- 系统托盘、始终置顶、位置记忆和 Windows 开机自启动
- SQLite 本地持久化、完整性校验恢复和 ZIP 数据迁移
- NSIS 单用户安装包

## 开发与检查

需要 Node.js 22、Rust stable MSVC、Visual Studio C++ Build Tools、Windows SDK 和 WebView2。

```powershell
npm.cmd install
node scripts/verify-brand.mjs
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
cargo test --manifest-path src-tauri/Cargo.toml
npm.cmd run tauri dev
```

生成生产安装包：

```powershell
npm.cmd run tauri -- build --bundles nsis
```

构建、安装、人工验收和发布是不同状态；仅有构建成功不证明托盘、桌面缩略窗或个人数据升级已经人工验收。

### 旧数据读取修复（2.3.1 开发构建）

旧节点的扩展元数据即使不是合法 JSON，也不再阻断整个计划页和反馈快照。应用保留原文并显示警告；受影响节点在计划编辑器中暂只读，正常节点仍可使用，容量不冒充已核验。ZIP 数据包通过“设置 → 数据迁移与恢复”选择，不是双击后直接作为项目打开。无法解析元数据的画布禁止旧整图撤销 / 重做，以免原文被空对象覆盖；不涉及元数据的普通画布编辑、投入和证据记录仍可继续。升级不会自动采用候选计划，也不会自动清空或修补元数据。构建成功不等于安装或原生桌面验收。

### 修订稳定性（2.3.2 开发工作树）

schema v12 以追加迁移修正周期生成的空更新：重复读取已生成的周期日期，且累计进度投影未变化时，不再仅为刷新时间戳而增加主本修订。仅打开工作树也不再写入最近打开时间。日历与缩略窗仍可能按已有周期规则补齐新的安排或打卡明细；这些真实新增仍增长修订，不会取消或删除已生成记录。因此日历并非完全只读；新增数据后，旧快照或候选包仍须重新读取和预览。此说明描述当前源码，不作为 2.3.2 安装验收结论。

## 数据与本地计划桥

业务数据库位于 Tauri AppConfig 目录下的 `personal-schedule-os.sqlite3`。SQLite 是已采用计划与实际记录的唯一主本，文件快照不是第二个可写主本。

- v3 为旧项目幂等创建默认工作树；v8 增加文件夹和关系。
- v9 增加安排节点状态快照与原子进度重置。
- v10 增加周期打卡、明细和累计打卡率投影。
- v11 增加薄目标层、行动计划字段、周承诺、容量、固定约束、追加证据和计划包修订机制；旧 Task 仅留在 legacy 表，不重新引入独立任务产品。
- v12 修正重复周期生成的无变化项目更新，保留真实新增安排、打卡明细和既有实际记录。

升级前保留一致性备份。设置页导出 ZIP 数据包；恢复先校验格式、SQLite 完整性、schema 和必要表，校验失败不覆盖主本。不要手工编辑活动数据库或删除迁移。

新计划入口：

1. 在“今日 / 本周”看近期行动，在“目标大纲”和“时间线”查看跨度关系。
2. 主窗口配置一个现有本地交换目录并导出快照；外部规划者读取快照，不直接改 SQLite。
3. 将 `*.plan.json` 候选包放入交换目录，刷新、预览差异，确认风险后采用。预览不是写入。
4. 采用重新核对主本与修订，成功后反馈快照；旧界面修改使旧快照失效，应先刷新。
5. 用户记录实际完成与证据，不把未来目标或导入成功当作实际成果。

协议与边界见 [本地计划桥](docs/planning-bridge.md)。个人计划、健康资料、数据库、交换目录内容和 Agent 规则应在仓库外或明确忽略的路径；公共测试只用合成数据。

## 原日历与工作树

1. 日历顶部可直接输入 1900–9998 年，按 Enter 或点击“前往”跳转；月份下拉也可立即跳转，无需逐月跨年。Esc 取消未确认年份，原上/下个月和“今天”仍可用。
2. 从日历或工作树新建同一个项目。
3. 从“项目与画布”的项目库打开项目；选择模式下双击空白画布，或点击新建节点。
4. 拖动连接点建立关系，在节点详情修改状态、日期和安排。
5. 实际节点状态和项目进度按既有 tracking mode 更新。
6. 切换“漫游”或按住 Space / Shift 拖动画布；锁定布局仍可查看节点，禁止结构与几何修改。
7. `Ctrl+Z` 撤销、`Ctrl+Shift+Z` 重做、`Ctrl+D` 复制、`Delete` 删除前确认。

完整设计、迁移策略、快捷键与限制见 [工作树架构](docs/worktree-architecture.md)。

## 贡献与许可

通过 [GitHub Issues](https://github.com/O-u-i/Soren-Schedule-OS/issues) 反馈复现步骤、预期结果、版本和脱敏日志。不要上传真实个人数据库、健康资料、密钥或未经许可原文。提交前运行上述检查；发布还需 Windows NSIS 构建与实际桌面验收。

源码采用 [MIT](LICENSE)，仅适用于权利人有权授权的内容。第三方依赖保留各自许可，见 [第三方说明](THIRD_PARTY_NOTICES.md)。没有托管第三方网站的私有组件或素材。


---

## English

The logo uses the user-supplied original SVG directly. The [master](public/logo.svg), sidebar, README and native SVG source are byte-identical, preserving the original detail and transparent background without retracing, simplification or resampling the SVG. The approximately 1.43 MB original embeds a PNG inside an SVG container; it is not path-only vector artwork. Fidelity comes from keeping the source unchanged, not from a claim of unlimited raster resolution. Windows PNG/ICO sizes are derived only from that same embedded original image.

Soren Schedule OS is an open-source, single-user, local-first **Windows planning and progress workspace**. The current source version is 2.5.0, with goal outlines, a continuous timeline, an independent weekly reference, one-off agenda items and a local plan-package bridge, while preserving the calendar, project canvases, recurring check-ins and ZIP data migration. A source commit and a Windows installer release are separate steps; neither a source version nor a browser screenshot establishes installation acceptance on your device.

The app started as a Vibe Coding project. Sanitized bug reports, improvements and forks are welcome. It has no accounts, cloud sync, collaboration, mobile app, embedded model runner, cloud AI planning, online services or complex notification system.

### Current workspace

- Today / This week, goal outline and continuous timeline; **one week, one month, three months, one year and three years** are views of the same plan.
- Scheduled actions and undated backlog remain separate; goal-scope filters affect the view without moving, deleting or rescheduling data.
- A separate weekly reference shows seven days of fixed periods and adjustable routine examples, with nine hours of sleep plus a thirty-minute sleep-onset buffer protected.
- Calendar and weekly reference share one-off agenda items. Scheduling removes an item from the pending list and shows it on its selected date, without creating a Project or WorkNode.
- Calendar offers a manual check-in for today only; it does not infer progress or health outcomes.
- Goal → Project → Action, date ranges, effort estimates, decision bases, weekly commitments and fixed constraints.
- One-off actions support fixed starts without invented end times. Planning views show and sort these starts; unknown occupancy keeps capacity unverified.
- Local package discovery, real before/after previews, risk confirmation, transactional adoption and read-only feedback snapshots.
- Master identity, revision checks and same-package idempotency prevent stale proposals from silently overwriting human edits.
- Project library, navigation collapsible to an icon rail, on-demand inspectors, selection/pan controls, minimap and keyboard actions.
- Redesigned month calendar with direct year entry (1900–9998), a month selector, Previous/Next/Today controls and keyboard date navigation.
- **Chinese by default, with English UI switching.** Changing language does not modify business data or remount the editor. User-authored names and descriptions are not translated.
- Original calendar, folders, nodes, recurring check-ins and history remain accessible.

A plan is not completion evidence. Confirm capacity, hard deadlines and personal outcomes against their sources. External agents prepare proposals; they cannot bypass the main window's preview and confirmation.

### Planning views and references

- **Today / This week** separates execution check-ins from read-only plan references for the coming week. Reference dates do not adopt weekly hours or complete actions.
- **Goal outline / Timeline** show the current goal-linked reference plans or one goal with its descendants. Archived projects can remain visible as references without restoring execution. Scope selection derives a view only; it does not change the master.
- **Timeline** displays each action once on a continuous date-ordered axis. Drag to a valid date zone, or double-click to edit reference review state and date; hover or focus `?` for the full plan path. Gray, green and red are reference states, not actual progress.
- **Weekly reference** (`/weekly`) displays registered fixed periods within their effective dates alongside adjustable routines. It protects nine hours of sleep plus thirty minutes for sleep onset; wake, meals, running and fitness are adjustable by weekday, while ball sports are optional. The template does not generate projects or recurring schedules.
- **One-off agenda items** can be held in a pending list, then scheduled once from Calendar or Weekly reference. Scheduled items leave that list and appear only on their chosen date, without a Project or WorkNode. Start time can remain unknown; duration uses half-hour increments. Both views share the same editor, and legacy unknown end times remain unspecified.
- **Routine check-ins** are manual and limited to today; no plan, blank time or check-in implies a health outcome.

The routine template is saved to this device's `localStorage` only after **Save reference template**. It is not part of the SQLite plan master, ZIP data migration package, feedback snapshot or plan package. Set it again after changing devices or clearing application UI storage. One-off agenda items and routine check-ins are SQLite data and are included in database backups. The template does not schedule medication; follow the prescriber's instructions.


### Screenshots

The [screenshots](#screenshots) use synthetic data only, with no personal plans, health information or real database content. The continuous timeline images were captured from the actual component in a browser on 2026-10-21 during 2.3.3 development, including [horizontal](docs/screenshots/timeline-straight-zh.png) and [serpentine](docs/screenshots/timeline-zh.png) layouts. The [weekly reference screenshot](docs/screenshots/weekly-reference-zh.png) was captured from the actual 2.3.3 development component in a browser on 2026-10-21, using fictional courses and routine examples—not a personal timetable, adopted plan or live master. Fixed periods and suggestions remain distinct; short periods keep the full time visible, and long titles open read-only details. Viewing or saving a reference generates no tasks or check-ins and does not establish native installation or desktop acceptance. The three existing application screenshots were captured on 2026-10-20 from 2.3.1 development source: Today / This week, direct year-and-month calendar navigation, and Projects & canvas. Those retain their original provenance and the current original SVG; direct year navigation and English UI switching were checked. Browser previews do not establish Windows installation, native desktop runtime or real-data upgrade acceptance.

### Preserved desktop features

Projects support names, descriptions, status, 18 color presets, custom colors and archiving. The calendar supports date details, native drag-and-drop and one schedule per project per day. Canvases support nodes, six relationship types, zoom, pan, selection, automatic layout, copying and confirmed deletion. Session Undo/Redo is protected on graphs with planning references.

Progress uses equal or weighted nodes, or cumulative daily check-ins for recurring projects. Future targets and planning containers are not actual progress. Desktop features include history, a compact widget, tray controls, always-on-top, position memory, an optional Windows startup setting, SQLite persistence, integrity-checked ZIP restore and a per-user NSIS installer.

### Development and verification

Requires Node.js 22, Rust stable MSVC, Visual Studio C++ Build Tools, Windows SDK and WebView2.

```powershell
npm.cmd install
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
cargo test --manifest-path src-tauri/Cargo.toml
npm.cmd run tauri dev
```

Build an installer:

```powershell
npm.cmd run tauri -- build --bundles nsis
```

Build success, installation, human desktop acceptance and publication are separate. A successful build alone does not verify tray/widget behavior or a real personal database upgrade.

### Legacy-data reading fix (2.3.1 development build)

Malformed extension metadata on a legacy node no longer blocks the whole plan workspace or feedback snapshot. Raw metadata is preserved and flagged; affected nodes are read-only in the plan editor, normal nodes remain usable, and capacity stays unverified when timing is unknown. Select a ZIP data package through **Settings → Data migration and restore** rather than opening it as a project by double-clicking. Whole-graph canvas Undo/Redo is blocked when raw metadata cannot be parsed, preventing replacement with an empty object; ordinary canvas edits that do not rewrite metadata, effort and evidence records remain available. Upgrading does not adopt candidate plans or silently clear or repair metadata. A successful build does not establish installation or native desktop acceptance.

### Revision stability (2.3.2 development tree)

Append-only schema v12 fixes no-op updates during recurring generation: rereading already-generated dates no longer advances the master revision merely to refresh a project timestamp when its cumulative progress projection is unchanged. Merely opening a work tree no longer writes its last-opened timestamp. The calendar and widget may still materialize new schedules or check-in items under existing recurrence rules. Those real additions still advance the revision; existing generated records are not cancelled or deleted. The calendar is therefore not wholly read-only, and new data still requires a fresh snapshot or package preview. This describes current source behavior, not installation acceptance of 2.3.2.

### Data and local planning bridge

The database is `personal-schedule-os.sqlite3` under Tauri's AppConfig directory. SQLite is the only master for adopted plans and actuals. Snapshots are not a second writable master.

Migrations are append-only: v3 added default project trees; v8 folders and relationships; v9 node status snapshots and atomic progress resets; v10 daily check-ins and their projections. v11 adds a thin goal layer, action planning fields, commitments, capacity, fixed constraints, append-only evidence and package revision checks. v12 suppresses unchanged project updates during repeated recurring generation while retaining real new schedules, check-in items and existing actual records. Legacy Task tables are preserved, not revived as a separate task product.

Keep a consistent backup before upgrading. Settings exports ZIP packages; restore validates format, SQLite integrity, schema and required tables before replacing the master. Never edit an active database manually or delete migrations.

1. Review immediate actions in Today / This week and broader direction in the outline or timeline.
2. Configure an existing local exchange directory in the main window and export a fresh snapshot. External planners read it, not SQLite.
3. Place `*.plan.json` proposals in that directory. Refresh, preview differences and explicitly confirm risks before adoption. Preview does not write plan data.
4. Adoption rechecks identity and revision, then returns an updated feedback snapshot. Refresh after human edits.
5. Record real completion and evidence yourself; importing a plan does not complete it.

See the [local bridge protocol](docs/planning-bridge.md). Keep personal plans, health documents, databases, exchange contents and agent rules outside Git. Public tests use synthetic data only.

### Canvas workflow

In the calendar, enter any year from 1900 to 9998 and press Enter or select **Go**. Choose a month directly without paging through intervening months. Escape cancels an unconfirmed year; previous/next month and **Today** remain available.

Open a project from **Projects & canvas**. In selection mode, double-click blank space or use the create-node action. Connect node handles, then edit status, dates and schedule links in the inspector. Use the pan button or hold **Space / Shift** to move around. A locked layout still permits inspection but blocks structural and geometric edits.

`Ctrl+Z` undoes, `Ctrl+Shift+Z` redoes, `Ctrl+D` duplicates; `Delete` requires confirmation. Planning-linked graphs protect legacy whole-graph Undo/Redo. Node and calendar results continue to respect the project's tracking mode. See [canvas architecture](docs/worktree-architecture.md).

### Contributing and license

Use [GitHub Issues](https://github.com/O-u-i/Soren-Schedule-OS/issues) with reproduction steps, expected behavior, version and sanitized logs. Do not upload real databases, health information, secrets or unlicensed originals. Run the checks above; a release also needs a Windows NSIS build and actual desktop acceptance.

Source is [MIT licensed](LICENSE), only where the rights holder can grant that license. Dependencies retain their own terms; see [third-party notices](THIRD_PARTY_NOTICES.md). Private components and assets from third-party sites are not bundled.

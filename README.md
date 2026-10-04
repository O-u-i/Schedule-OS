# Soren Schedule OS

Soren Schedule OS 是一款仅供个人使用的 Windows 本地桌面应用。v2.3 为周期项目增加节点推进与逐日打卡两种固定安排模式，并保留统一蛇形工作树和可迁移的本地 ZIP 数据包。

本项目为满足个人日常使用需求，通过 Vibe Coding 开发。如遇到 Bug，欢迎提交 Issue 反馈，也可以 Fork 本仓库自行修复或完善。

## v2.3.0 功能

- 长期项目创建、编辑、状态、颜色和归档
- 月历同日最多直接显示 6 个项目，选中日期详情和原生拖放安排
- 18 种颜色预设和任意颜色取色器
- 每个项目自动拥有一个默认工作树，使用统一动态路由
- 扁平项目文件夹、拖放归类、等权平均进度和独立文件夹工作树
- 文件夹项目节点先后连线、稳定拓扑排序、蛇形自动布局、锁定与归位
- 安排区项目搜索、工作树文件夹同步和文件夹折叠状态记忆
- 矩形节点、六种关系连线、缩放、平移、多选和自动布局
- 节点编辑、复制、删除、会话内 Undo/Redo 和数据库自动保存
- 平均节点与节点权重两种自动进度模式
- 节点安排到日历，桌面缩略窗显示节点标题和项目自动进度
- 安排实际节点状态与工作树双向同步，并支持项目进度一键清零
- 周期项目可选择节点模式或打卡模式；打卡模式逐节点记录完成、未完成和未记录
- 打卡工作树使用未开始/进行中生命周期，并按全部到期项计算累计打卡率
- 同项目同日唯一安排，重复拖放直接打开已有安排
- 起始、目标和实际进度管理
- 下一次计划、下一目标和最新实际进度
- 进度提交历史
- 可关闭的轻量进度动画
- 桌面缩略窗口、始终置顶、位置记忆和快速提交
- 系统托盘与 Windows 开机自启动
- SQLite 本地持久化、ZIP 数据迁移包和完整性校验恢复
- NSIS 单用户安装包

本项目不包含账户、云同步、团队协作、手机端、AI 规划、在线服务或复杂通知系统。

## 开发

需要 Node.js 22、Rust stable MSVC、Visual Studio C++ Build Tools、Windows SDK 和 WebView2。

```powershell
npm.cmd install
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
npm.cmd run tauri dev
```

生成生产安装包：

```powershell
npm.cmd run tauri build -- --bundles nsis
```

## 数据

业务数据库位于 Tauri AppConfig 目录下的 `personal-schedule-os.sqlite3`。v3 migration 为旧项目幂等创建默认工作树；v8 只追加项目文件夹、成员和文件夹连线表；v9 增加安排节点状态快照与原子进度重置；v10 增加周期打卡模式、打卡明细和累计打卡率投影。任务旧模型仍只在 `legacy_tasks` 中保留用于迁移审计。

关键数据库升级前，应用会生成 `personal-schedule-os.pre-v3.sqlite3`、`personal-schedule-os.pre-v9.sqlite3` 或 `personal-schedule-os.pre-v10.sqlite3` 安全副本。设置页可导出 ZIP 数据包，包内以单层结构保存数据库、界面状态、清单和说明；恢复时会校验 ZIP 格式、SQLite 完整性、schema version 和必要数据表，恢复失败不会覆盖当前数据库。旧版 `.sqlite3` 备份仍可恢复。

## 快速使用

1. 在“安排”或“工作树”中新建项目；两个入口创建的是同一个 Project。
2. 打开“工作树”，从左侧选择项目。双击空白画布或点“＋ 节点”。
3. 从节点右侧连接点拖到另一节点左侧连接点；选中连线可修改关系。
4. 在右侧把节点状态改为“已完成”，项目进度会自动更新。
5. 在节点详情选择日期并创建安排，安排区和桌面缩略窗会同步显示。
6. `Ctrl+Z` 撤销，`Ctrl+Shift+Z` 重做，`Ctrl+D` 复制，`Delete` 删除（删除前确认）。

完整设计、迁移策略、快捷键、已知限制与扩展方式见 [工作树架构](docs/worktree-architecture.md)。

# ScheduleOS Dot 本机契约

适用于包含 `workspace` 协议的 ScheduleOS 2.7.0 / schema 16。新权限默认关闭，在「设置 → Dot 联动」单独开启全部计划读取、再按需开启新增。关闭读取同时撤销新增权限。「计划来源」只列活跃大纲卡片和工作空间文件夹，点开后沿原视图查看子项，不限制 Dot 的读取范围。数量来自当前配置，不写死。

直接和 Dot 对话的用法、提示词和参考资料见 [`dot/README.md`](../dot/README.md)。本文件只定义 ScheduleOS 附带的 Windows 本机命令协议，不会把聊天接到本机数据。

## 默认入口：日历优先

在同一个 Windows 身份、同一台设备上运行**已部署的** ScheduleOS。CLI 只从应用配置定位主本及已绑定的参考大纲，不接收数据库路径、表名、URL、任意计划包或 SQL。成功返回一行 UTF‑8 JSON，失败退出 `2`，不使用快照兜底。CLI 查询及新增不要求 GUI 打开。

```text
personal-schedule-os.exe --dot-read workspace [<YYYY-MM-DD> <YYYY-MM-DD>]
personal-schedule-os.exe --open-calendar <YYYY-MM-DD>
personal-schedule-os.exe --dot-add-agenda workspace <JSON>
```

- `--dot-read workspace` 协议版本为 `2`。默认从新加坡今天起查 7 天；也可指定含首尾的 1–42 天。先读同一主本事务内的 `calendar`：正式安排、已排一次性日程、待排事项、当日有效固定时段。已确认重叠标为 `overlap`，缺少足够时间证据标为 `unverified`。读后可按 `calendar.first` 用 `--open-calendar` 打开同日；后台读取不弹窗。
- `sources` 仅列两类顶层入口；`reference` 展开大纲的项目、阶段及行动，`workspace` 按项目与父节点展开本机工作树，也包含尚未归入文件夹的活跃项目。返回计划必要字段，不导出数据库、原始元数据、项目描述或私人备注。参考文件按当次内容校验；版本未对齐不将旧参考排期作为当前日期。计划日期、参考日期、开始时间和硬截止不同；空值不补成午夜或默认时长。
- `--dot-add-agenda` 只新增临时事项。示例使用合成数据：`{"master_id":"synthetic-master","base_revision":17,"request_id":"synthetic-request","title":"Synthetic review","date":"2030-01-19","start_minute":null,"duration_minutes":null,"plan":null}`。不指定日期则加入待排；定日但未定时间的事项保留时间空值。补排必须提供 `plan: {"source":"workspace","id":"…"}` 或 `source:"reference"`，逐项匹配当前 `gap_candidates` 的标题、起始日、可空分钟和时长。事务再次确认当日日历完全空白；不替换、不推移已有事项。日期已过、修订变化或来源未核实时不写。
- 回执可精确重放，成功后重新读取才核实现值。恢复换发主本 ID，清除读写权限及回执；旧请求不得跨恢复使用。旧试点的权限与新入口互不授权。备份、恢复和 CLI 使用同一套本机协调锁。
- ScheduleOS 保存后，下一次本机查询会读到当前主本，不会主动唤醒 Dot。外部新增后，已打开且可见的日历与周作息约每 5 秒检查修订并重读，不动草稿。没有常驻模型、轮询外网或推送服务。此本机命令不验证 ChatGPT 手动或定时对话的连接及送达。

## 兼容入口：已有雅思绑定

只保留已绑定的使用方式，新界面可解除但不再创建旧绑定。协议版本 `1` 的 `ielts` 与默认 `workspace` 分开：

```text
personal-schedule-os.exe --dot-read ielts
personal-schedule-os.exe --dot-set-reference ielts <node_id> <YYYY-MM-DD> <master_id> <base_revision> <request_id>
```

- `--dot-read ielts` 仍只提供绑定的已定日考试议程、相关项目、节点和安排。若旧绑定不可用，改用默认入口核对日历，而不是重建旧绑定。
- `--dot-set-reference` 只接受已绑定且启用写入时的一个现有、未完成且未跳过的行动或里程碑。验证主本、读时修订和明确日期，沿用计划包记录校验与低风险操作事务；没有可传入的确认开关。成功回执包含旧值、新值、节点、请求 ID 和提交时的修订。原样重试返回 `already_applied:true` 与原回执，不生成第二次写入；同一 ID 不可换内容或绑定。重放不是当前值，请另行读取。更新不改考试、正式安排、硬截止、状态或实际记录。

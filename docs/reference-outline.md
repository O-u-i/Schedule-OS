# Markdown 参考大纲

Schedule OS 的“目标大纲”是 Markdown 的只读投影。它不会把笔记写入 SQLite，也不会把大纲保存直接变成实际安排或打卡。

## 入口

入口文件必须叫 `index.md`。它只列出当前目录内的主题 Markdown：

```md
---
review_status: pending
---

- [[study.md]]
- [职业准备](career.md)
```

Schedule OS 只读取入口中明确列出的文件，不扫描整个 Obsidian vault。文件必须是本机普通 UTF-8 Markdown，不能通过符号链接、网络路径或目录穿越引用。

## 主题文件

主题、项目和阶段分别使用一级、二级和三级标题；每一级都必须有稳定 ID：

```md
# 课程学习 {#study color=#3F7865}

成果：完成课程并留下可核查的学习成果

时间：2026 年 11 月 - 2027 年 1 月

说明：保留来源和待核信息，不在这里写实际完成证明。

## 课程项目 {#course}

成果：形成课程项目的阶段成果

时间：2026 年 11 月

### 准备与整理 {#assignments}

成果：整理要求并完成第一份草稿

时间：2026 年 11 月

- 阅读课程 brief
- 核对提交要求
```

主题可使用 `color=#RRGGBB`，实体可使用 `archived`；这两个属性只改变显示。正文、表格、列表和链接会作为安全的 Markdown 内容显示，HTML、图片和危险链接不会被执行或加载。

## 参考排期

先使用项目内的编译脚本生成大纲 JSON。大纲及排期可能含私人计划，请将输入材料和生成文件都保存在 Git 工作树之外的本机目录；编译器会拒绝向 Git 工作树写入。两个占位路径需要换成自己的路径：

```powershell
./scripts/build-reference.ps1 `
  -Index "<outline-directory>/index.md" `
  -Output "<working-directory>/compiled-outline.json"
```

Athena 的独立 Planner 工具可以根据编译后的大纲 JSON 和显式日期操作生成同目录的 `reference-schedule.json`；该工具不随本仓库分发：

```powershell
python "<planner-root>/scripts/build_reference_schedule.py" `
  --outline "<working-directory>/compiled-outline.json" `
  --operations "<working-directory>/reference-operations.json" `
  --output "<outline-directory>/reference-schedule.json"
```

排期包绑定 `outline_version`。大纲版本变化后，时间线保留排期包中的旧大纲快照并显示未对齐提示；它不会混用新正文，也不会修改实际安排。首次生成后如需替换已有包，必须显式加入 `--replace`。

候选笔记、排期操作和输出包属于私人规划材料，不应提交到源码仓库。

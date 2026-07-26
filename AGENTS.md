# Personal Schedule OS 开发约束

## 产品范围

应用是 Windows 单用户、本地优先的长期项目进度安排工具。核心业务对象只有 `Project` 和 `ProjectSchedule`；旧 `Task` 不是新模型的一部分。不得主动加入账户、云后端、同步、外部日历、团队协作、移动端、AI 规划、在线服务、复杂通知或微服务。

## 架构与质量

- 按 `projects`、`schedule`、`settings`、`widget` 等业务功能划分模块。
- UI、业务规则、数据库访问和 Tauri 平台访问必须分离。
- React 组件不得执行 SQL 或直接调用 Tauri plugin；只能调用 feature service 或 platform service。
- `App.tsx` 只负责路由、应用壳和错误边界，不承载业务逻辑。
- schema 变化必须新增只追加 migration；已经发布的 migration 不得修改。
- `projects.current_progress` 是数据库维护的投影，不得由 UI 直接写入。
- 所有关键数据操作必须捕获错误并向 UI 返回可理解的中文信息。
- 避免循环依赖、过度耦合、无现实用途的抽象和不必要的全局状态框架。
- 修改前检查 Git 工作树，保护用户已有及无关改动。
- 每个版本完成后运行 Vitest、TypeScript 检查、Vite production build、Cargo test 和 Tauri NSIS production build。

## 数据规则

- 同一项目同一日期最多一条安排。
- `target_progress >= start_progress`，进度均为 0–100 整数。
- `actual_progress` 可低于、等于或高于目标，但只能在安排当天或之后提交。
- 项目当前进度来自最近一次有效提交的 `actual_progress`，未来目标不得影响它。
- 项目使用归档，安排使用取消；正常产品流程不硬删除。

## 文件安全

- 禁止批量删除文件或目录。
- 禁止 `del /s`、`rd /s`、`rmdir /s`、`Remove-Item -Recurse` 和 `rm -rf`。
- 每次只能删除一个经过确认的明确文件路径。
- 若确实需要批量删除，停止操作并请项目负责人手动处理。

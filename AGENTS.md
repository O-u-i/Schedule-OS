# Personal Schedule OS 工程约束

## 产品范围

仅实现 Windows 单用户本地日程、任务、项目进度、周视图、开机启动和手动备份恢复。不得主动加入账户、云后端、同步、在线服务、团队协作、移动端、AI 规划、复杂通知或微服务。

## 架构与质量

- 按 `tasks`、`projects`、`settings` 等业务功能划分模块。
- UI、业务逻辑、数据库和平台访问必须分离。
- React 组件不得直接执行 SQL 或直接调用 Tauri plugin。
- `App.tsx` 只负责应用壳、路由和错误边界，不承载主要业务逻辑。
- 数据库结构变化必须添加新的只追加 migration；不得修改已发布 migration。
- 所有关键数据操作必须捕获错误并向 UI 返回可理解的信息。
- 避免循环依赖、过度耦合、无现实用途的抽象和不必要的状态管理框架。
- 每个版本完成后运行 Vitest、TypeScript 检查、前端 production build、Cargo test 和 Tauri production build。
- 修改前检查 Git 工作树，保护用户已有和无关改动。

## 文件安全

- 禁止批量删除文件或目录。
- 禁止 `del /s`、`rd /s`、`rmdir /s`、`Remove-Item -Recurse` 和 `rm -rf`。
- 只能一次删除一个经过确认的明确文件路径；需要批量删除时停止并请项目负责人手动处理。


# 架构

应用采用单窗口、单进程、单 SQLite 数据库。

`React UI → feature hooks/services → repositories → Tauri SQL → SQLite`

开机启动、文件选择、备份恢复和重启通过独立 platform services 访问 Tauri 能力。组件只依赖 feature API；SQL 只存在于 `src/infrastructure/database`。Rust 端负责 plugin 注册、migration 和需要关闭数据库后执行的受控文件操作。

不使用全局状态框架。页面数据由 feature hooks 管理，表单状态保持在组件内部。


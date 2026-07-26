use std::fs;
use std::path::{Path, PathBuf};

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager,
};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_sql::{Migration, MigrationKind};

const DATABASE_FILE: &str = "personal-schedule-os.sqlite3";
const DATABASE_URL: &str = "sqlite:personal-schedule-os.sqlite3";
const STAGED_RESTORE_FILE: &str = "restore-staging.sqlite3";
const PRE_RESTORE_FILE: &str = "personal-schedule-os.pre-restore.sqlite3";
const PRE_V2_MIGRATION_FILE: &str = "personal-schedule-os.pre-v2.sqlite3";

fn app_data_file(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))?;
    fs::create_dir_all(&directory)
        .map_err(|error| format!("无法创建应用数据目录：{error}"))?;
    Ok(directory.join(name))
}

fn ensure_sqlite_extension(path: &Path) -> Result<(), String> {
    let valid = path
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value.eq_ignore_ascii_case("sqlite3"));
    if valid {
        Ok(())
    } else {
        Err("备份文件必须使用 .sqlite3 扩展名。".into())
    }
}

fn backup_before_v2_migration(app: &AppHandle) -> Result<(), String> {
    let database = app_data_file(app, DATABASE_FILE)?;
    let backup = app_data_file(app, PRE_V2_MIGRATION_FILE)?;
    if database.is_file() && !backup.exists() {
        fs::copy(database, backup)
            .map_err(|error| format!("创建 v2 迁移前安全副本失败：{error}"))?;
    }
    Ok(())
}

fn show_window(app: &AppHandle, label: &str) -> Result<(), String> {
    let window = app
        .get_webview_window(label)
        .ok_or_else(|| format!("找不到窗口：{label}"))?;
    window.show().map_err(|error| error.to_string())?;
    window.unminimize().map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())
}

#[tauri::command]
fn show_main_window(app: AppHandle) -> Result<(), String> {
    show_window(&app, "main")
}

#[tauri::command]
fn show_widget_window(app: AppHandle) -> Result<(), String> {
    show_window(&app, "widget")
}

#[tauri::command]
fn backup_database(app: AppHandle, destination_path: String) -> Result<(), String> {
    let destination = PathBuf::from(destination_path);
    ensure_sqlite_extension(&destination)?;
    let source = app_data_file(&app, DATABASE_FILE)?;
    if !source.exists() {
        return Err("尚未找到可备份的数据库。".into());
    }
    fs::copy(source, destination).map_err(|error| format!("备份数据库失败：{error}"))?;
    Ok(())
}

#[tauri::command]
fn stage_restore(app: AppHandle, source_path: String) -> Result<(), String> {
    let source = PathBuf::from(source_path);
    ensure_sqlite_extension(&source)?;
    if !source.is_file() {
        return Err("所选备份文件不存在。".into());
    }
    let staged = app_data_file(&app, STAGED_RESTORE_FILE)?;
    if staged.exists() {
        fs::remove_file(&staged).map_err(|error| format!("清理旧暂存文件失败：{error}"))?;
    }
    fs::copy(source, staged).map_err(|error| format!("暂存备份失败：{error}"))?;
    Ok(())
}

#[tauri::command]
fn discard_staged_restore(app: AppHandle) -> Result<(), String> {
    let staged = app_data_file(&app, STAGED_RESTORE_FILE)?;
    if staged.exists() {
        fs::remove_file(staged).map_err(|error| format!("清理暂存备份失败：{error}"))?;
    }
    Ok(())
}

#[tauri::command]
fn apply_staged_restore(app: AppHandle) -> Result<(), String> {
    let staged = app_data_file(&app, STAGED_RESTORE_FILE)?;
    if !staged.is_file() {
        return Err("没有通过校验的暂存备份。".into());
    }
    let database = app_data_file(&app, DATABASE_FILE)?;
    let safety_copy = app_data_file(&app, PRE_RESTORE_FILE)?;
    if database.exists() {
        fs::copy(&database, safety_copy)
            .map_err(|error| format!("创建恢复前安全副本失败：{error}"))?;
    }
    fs::copy(&staged, &database).map_err(|error| format!("替换数据库失败：{error}"))?;
    fs::remove_file(staged).map_err(|error| format!("清理暂存备份失败：{error}"))?;
    Ok(())
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let open_main = MenuItem::with_id(app, "open-main", "打开主窗口", true, None::<&str>)?;
    let open_widget =
        MenuItem::with_id(app, "open-widget", "打开桌面缩略窗", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open_main, &open_widget, &quit])?;

    TrayIconBuilder::new()
        .icon(app.default_window_icon().expect("application icon").clone())
        .tooltip("Personal Schedule OS")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open-main" => {
                let _ = show_window(app, "main");
            }
            "open-widget" => {
                let _ = show_window(app, "widget");
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = show_window(tray.app_handle(), "widget");
            }
        })
        .build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![
        Migration {
            version: 1,
            description: "create_initial_schema",
            sql: include_str!("../migrations/0001_initial.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "replace_tasks_with_project_schedules",
            sql: include_str!("../migrations/0002_project_schedules.sql"),
            kind: MigrationKind::Up,
        },
    ];

    tauri::Builder::default()
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("pre-migration-backup")
                .setup(|app, _api| {
                    backup_before_v2_migration(app)
                        .map_err(|error| std::io::Error::other(error).into())
                })
                .build(),
        )
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = show_window(app, "main");
        }))
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DATABASE_URL, migrations)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .invoke_handler(tauri::generate_handler![
            show_main_window,
            show_widget_window,
            backup_database,
            stage_restore,
            discard_staged_restore,
            apply_staged_restore
        ])
        .setup(|app| {
            setup_tray(app)?;
            let autostart = std::env::args().any(|argument| argument == "--autostart");
            if autostart {
                if let Some(main) = app.get_webview_window("main") {
                    main.hide()?;
                }
                if let Some(widget) = app.get_webview_window("widget") {
                    widget.show()?;
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("Personal Schedule OS failed to start");
}

#[cfg(test)]
mod tests {
    use super::ensure_sqlite_extension;
    use std::path::Path;

    #[test]
    fn accepts_sqlite3_backup_extension_case_insensitively() {
        assert!(ensure_sqlite_extension(Path::new("backup.sqlite3")).is_ok());
        assert!(ensure_sqlite_extension(Path::new("backup.SQLITE3")).is_ok());
    }

    #[test]
    fn rejects_other_backup_extensions() {
        assert!(ensure_sqlite_extension(Path::new("backup.db")).is_err());
        assert!(ensure_sqlite_extension(Path::new("backup")).is_err());
    }
}

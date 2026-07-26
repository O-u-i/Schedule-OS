use std::fs;
use std::path::{Path, PathBuf};

use tauri::Manager;
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_sql::{Migration, MigrationKind};

const DATABASE_FILE: &str = "personal-schedule-os.sqlite3";
const DATABASE_URL: &str = "sqlite:personal-schedule-os.sqlite3";
const STAGED_RESTORE_FILE: &str = "restore-staging.sqlite3";
const PRE_RESTORE_FILE: &str = "personal-schedule-os.pre-restore.sqlite3";

fn app_data_file(app: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))?;
    fs::create_dir_all(&directory).map_err(|error| format!("无法创建应用数据目录：{error}"))?;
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

#[tauri::command]
fn backup_database(app: tauri::AppHandle, destination_path: String) -> Result<(), String> {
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
fn stage_restore(app: tauri::AppHandle, source_path: String) -> Result<(), String> {
    let source = PathBuf::from(source_path);
    ensure_sqlite_extension(&source)?;
    if !source.is_file() {
        return Err("所选备份文件不存在。".into());
    }
    let staged = app_data_file(&app, STAGED_RESTORE_FILE)?;
    fs::copy(source, staged).map_err(|error| format!("暂存备份失败：{error}"))?;
    Ok(())
}

#[tauri::command]
fn discard_staged_restore(app: tauri::AppHandle) -> Result<(), String> {
    let staged = app_data_file(&app, STAGED_RESTORE_FILE)?;
    if staged.exists() {
        fs::remove_file(staged).map_err(|error| format!("清理暂存备份失败：{error}"))?;
    }
    Ok(())
}

#[tauri::command]
fn apply_staged_restore(app: tauri::AppHandle) -> Result<(), String> {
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![Migration {
        version: 1,
        description: "create_initial_schema",
        sql: include_str!("../migrations/0001_initial.sql"),
        kind: MigrationKind::Up,
    }];

    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DATABASE_URL, migrations)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .invoke_handler(tauri::generate_handler![
            backup_database,
            stage_restore,
            discard_staged_restore,
            apply_staged_restore
        ])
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

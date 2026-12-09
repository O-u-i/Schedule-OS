use std::ffi::OsString;
mod master_lock;
mod planning;
mod private_output;
mod reference;
pub use reference::run_cli as run_reference_cli;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OpenFlags};
use sqlx::{sqlite::{SqliteConnectOptions, SqlitePoolOptions}, ConnectOptions};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager,
};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_sql::{DbInstances, DbPool, Migration, MigrationKind};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const DATABASE_FILE: &str = "personal-schedule-os.sqlite3";
const DATABASE_URL: &str = "sqlite:personal-schedule-os.sqlite3";
const STAGED_RESTORE_FILE: &str = "restore-staging.sqlite3";
const PRE_RESTORE_FILE: &str = "personal-schedule-os.pre-restore.sqlite3";
const PRE_V3_MIGRATION_FILE: &str = "personal-schedule-os.pre-v3.sqlite3";
const PRE_V9_MIGRATION_FILE: &str = "personal-schedule-os.pre-v9.sqlite3";
const PRE_V10_MIGRATION_FILE: &str = "personal-schedule-os.pre-v10.sqlite3";
const PRE_V13_MIGRATION_FILE: &str = "personal-schedule-os.pre-v13.sqlite3";
const PRE_V14_MIGRATION_FILE: &str = "personal-schedule-os.pre-v14.sqlite3";
const PACKAGE_DATABASE_FILE: &str = "personal-schedule-os.sqlite3";
const PACKAGE_MANIFEST_FILE: &str = "manifest.json";
const PACKAGE_UI_STATE_FILE: &str = "ui-state.json";
const PACKAGE_README_FILE: &str = "README.txt";
const PACKAGE_FORMAT: &str = "personal-schedule-os-data-package";
const PACKAGE_SCHEMA_VERSION: u64 = 16;
const MAX_PACKAGE_UI_BYTES: u64 = 1024 * 1024;
const MAX_PACKAGE_DB_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const WEEKLY_TEMPLATE_KEY: &str = "scheduleos.weekly-reference";

fn validate_restore_database(path: &Path) -> Result<u64, String> {
    let connection = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|error| format!("无法以只读方式打开暂存数据库：{error}"))?;
    let integrity: String = connection
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(|error| format!("无法执行 SQLite 完整性检查：{error}"))?;
    if integrity != "ok" {
        return Err(format!("备份未通过 SQLite 完整性检查：{integrity}"));
    }
    let version: u64 = connection
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(|error| format!("无法读取数据库 schema 版本：{error}"))?;
    if !(1..=PACKAGE_SCHEMA_VERSION).contains(&version) {
        return Err(if version > PACKAGE_SCHEMA_VERSION {
            format!("备份 schema v{version} 高于当前支持的 v{PACKAGE_SCHEMA_VERSION}")
        } else {
            "该文件不是受支持的 Personal Schedule OS 备份。".into()
        });
    }
    let has_projects: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='projects')",
            [],
            |row| row.get(0),
        )
        .map_err(|error| format!("无法检查 projects 数据表：{error}"))?;
    let has_schedules: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='project_schedules')",
            [],
            |row| row.get(0),
        )
        .map_err(|error| format!("无法检查 project_schedules 数据表：{error}"))?;
    if !has_projects || (version >= 2 && !has_schedules) {
        return Err("备份缺少必要的数据表。".into());
    }
    if version >= 11 {
        for table in ["planning_goals", "planning_state", "planning_commitments", "planning_budgets", "planning_constraints", "planning_evidence", "planning_receipts"] {
            let exists: bool = connection.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1)", [table], |row| row.get(0))
                .map_err(|error| format!("无法检查计划数据表：{error}"))?;
            if !exists { return Err(format!("备份缺少计划数据表：{table}")); }
        }
    }
    if version >= 13 {
        for (table, required_columns) in [
            ("agenda_items", &["id", "title", "scheduled_date", "start_minute", "end_minute", "status", "created_at", "updated_at"][..]),
            ("routine_checkins", &["scheduled_date", "recorded_at"][..]),
        ] {
            let exists: bool = connection
                .query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1)", [table], |row| row.get(0))
                .map_err(|error| format!("无法检查作息数据表：{error}"))?;
            if !exists { return Err(format!("备份缺少作息数据表：{table}")); }
            if let Some(column) = missing_required_column(&connection, table, required_columns)? {
                return Err(format!("备份缺少作息数据列：{table}.{column}"));
            }
        }
    }
    if version >= 14 {
        if let Some(column) = missing_required_column(&connection, "agenda_items", &["duration_minutes"])? {
            return Err(format!("备份缺少作息数据列：agenda_items.{column}"));
        }
    }
    if version >= 15 {
        for (table, columns) in [
            ("dot_binding", &["singleton", "project_id", "agenda_id", "allow_write"][..]),
            ("dot_reference_receipts", &["request_id", "request_json", "receipt_json"][..]),
        ] {
            if let Some(column) = missing_required_column(&connection, table, columns)? {
                return Err(format!("备份缺少 Dot 联动数据列：{table}.{column}"));
            }
        }
    }
    if version >= 16 {
        if let Some(column) = missing_required_column(&connection, "reference_state", &["singleton", "state_json"])? {
            return Err(format!("备份缺少参考模块数据列：reference_state.{column}"));
        }
    }
    Ok(version)
}

fn missing_required_column(connection: &Connection, table: &str, required: &[&str]) -> Result<Option<String>, String> {
    let mut statement = connection.prepare("SELECT name FROM pragma_table_info(?1)")
        .map_err(|error| format!("无法检查作息数据列：{error}"))?;
    let rows = statement.query_map([table], |row| row.get::<_, String>(0))
        .map_err(|error| format!("无法读取作息数据列：{error}"))?;
    let mut actual = Vec::new();
    for row in rows { actual.push(row.map_err(|error| format!("无法读取作息数据列：{error}"))?); }
    Ok(required.iter().find(|column| !actual.iter().any(|name| name == **column)).map(|column| (*column).to_string()))
}

fn sqlite_sidecar_path(database: &Path, suffix: &str) -> PathBuf {
    let mut value = OsString::from(database.as_os_str());
    value.push(suffix);
    PathBuf::from(value)
}

fn should_exit_on_window_close(label: &str) -> bool {
    label == "main"
}

fn remove_sqlite_sidecars(database: &Path) -> Result<(), String> {
    for sidecar in [
        sqlite_sidecar_path(database, "-wal"),
        sqlite_sidecar_path(database, "-shm"),
    ] {
        if sidecar.exists() {
            fs::remove_file(&sidecar).map_err(|error| {
                format!("无法清理 SQLite 旁路文件 {}：{error}", sidecar.display())
            })?;
        }
    }
    Ok(())
}

fn ensure_database_writable(path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        let mut permissions = fs::metadata(path)
            .map_err(|error| format!("无法读取恢复数据库权限：{error}"))?
            .permissions();
        if permissions.readonly() {
            permissions.set_readonly(false);
            fs::set_permissions(path, permissions)
                .map_err(|error| format!("无法移除恢复数据库的只读属性：{error}"))?;
        }
    }
    Ok(())
}

fn probe_database_writable(path: &Path) -> Result<(), String> {
    let connection =
        Connection::open(path).map_err(|error| format!("无法打开恢复后的数据库：{error}"))?;
    connection
        .busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|error| format!("无法设置数据库写入等待：{error}"))?;
    let _: String = connection
        .query_row("PRAGMA journal_mode=WAL", [], |row| row.get(0))
        .map_err(|error| format!("无法启用 SQLite WAL：{error}"))?;
    connection
        .execute_batch("BEGIN IMMEDIATE; ROLLBACK;")
        .map_err(|error| format!("恢复数据库写入探测失败：{error}"))?;
    Ok(())
}

fn rollback_database(database: &Path, safety_copy: &Path) -> Result<(), String> {
    remove_sqlite_sidecars(database)?;
    if database.exists() {
        fs::remove_file(database)
            .map_err(|error| format!("移除失败的恢复数据库时出错：{error}"))?;
    }
    if safety_copy.is_file() {
        fs::copy(safety_copy, database)
            .map_err(|error| format!("自动回滚原数据库失败：{error}"))?;
        ensure_database_writable(database)?;
    }
    Ok(())
}

fn normalized_migration_sql(sql: &'static str) -> &'static str {
    if sql.contains("\r\n") {
        Box::leak(sql.replace("\r\n", "\n").into_boxed_str())
    } else {
        sql
    }
}

fn app_data_file(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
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

fn ensure_zip_extension(path: &Path) -> Result<(), String> {
    let valid = path
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value.eq_ignore_ascii_case("zip"));
    if valid {
        Ok(())
    } else {
        Err("数据包必须使用 .zip 扩展名。".into())
    }
}

fn write_data_package(
    database: &Path,
    destination: &Path,
    ui_state_json: &str,
    exported_at: &str,
) -> Result<(), String> {
    let ui_state: serde_json::Value = serde_json::from_str(ui_state_json)
        .map_err(|error| format!("界面状态格式无效：{error}"))?;
    if !ui_state.is_object() {
        return Err("界面状态必须是 JSON 对象。".into());
    }
    if ui_state_json.len() as u64 > MAX_PACKAGE_UI_BYTES {
        return Err("界面状态超过数据包大小限制。".into());
    }
    if fs::metadata(database).map_err(|error| error.to_string())?.len() > MAX_PACKAGE_DB_BYTES {
        return Err("数据库超过数据包大小限制。".into());
    }

    let output = File::create_new(destination).map_err(|error| format!("无法创建数据包：{error}"))?;
    let mut archive = ZipWriter::new(output);
    let options = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .unix_permissions(0o600);

    archive
        .start_file(PACKAGE_DATABASE_FILE, options)
        .map_err(|error| format!("无法写入数据库条目：{error}"))?;
    let mut source = File::open(database).map_err(|error| format!("无法读取数据库：{error}"))?;
    io::copy(&mut source, &mut archive).map_err(|error| format!("压缩数据库失败：{error}"))?;

    let manifest = serde_json::json!({
        "format": PACKAGE_FORMAT,
        "packageVersion": 1,
        "appVersion": env!("CARGO_PKG_VERSION"),
        "schemaVersion": PACKAGE_SCHEMA_VERSION,
        "exportedAt": exported_at,
        "databaseFile": PACKAGE_DATABASE_FILE
    });
    archive
        .start_file(PACKAGE_MANIFEST_FILE, options)
        .map_err(|error| format!("无法写入数据包清单：{error}"))?;
    archive
        .write_all(
            serde_json::to_string_pretty(&manifest)
                .map_err(|error| format!("无法生成数据包清单：{error}"))?
                .as_bytes(),
        )
        .map_err(|error| format!("无法写入数据包清单：{error}"))?;

    archive
        .start_file(PACKAGE_UI_STATE_FILE, options)
        .map_err(|error| format!("无法写入界面状态：{error}"))?;
    archive
        .write_all(ui_state_json.as_bytes())
        .map_err(|error| format!("无法写入界面状态：{error}"))?;

    archive
        .start_file(PACKAGE_README_FILE, options)
        .map_err(|error| format!("无法写入数据包说明：{error}"))?;
    archive
        .write_all(
            "Personal Schedule OS 数据包\r\n\r\n- personal-schedule-os.sqlite3 保存项目、工作树画布、日历、实际记录、每周作息模板、参考大纲和排期快照。\r\n- ui-state.json 保存文件夹折叠状态和参考审阅标记。\r\n- manifest.json 记录数据包版本。\r\n\r\n在兼容版本中打开“设置 > 数据迁移与恢复”并选择本 ZIP。参考快照可直接查看，实时刷新需要重新选择原始 Markdown 入口。\r\n"
                .as_bytes(),
        )
        .map_err(|error| format!("无法写入数据包说明：{error}"))?;

    archive
        .finish()
        .map_err(|error| format!("无法完成数据包压缩：{error}"))?;
    Ok(())
}

fn read_archive_text(
    archive: &mut ZipArchive<File>,
    name: &str,
    maximum_size: u64,
) -> Result<String, String> {
    let mut entry = archive
        .by_name(name)
        .map_err(|_| format!("数据包缺少 {name}。"))?;
    if entry.size() > maximum_size {
        return Err(format!("数据包中的 {name} 过大。"));
    }
    let mut text = String::new();
    entry
        .read_to_string(&mut text)
        .map_err(|error| format!("无法读取 {name}：{error}"))?;
    Ok(text)
}

fn extract_data_package(source: &Path, staged_database: &Path) -> Result<String, String> {
    let input = File::open(source).map_err(|error| format!("无法打开数据包：{error}"))?;
    let mut archive =
        ZipArchive::new(input).map_err(|error| format!("数据包不是有效 ZIP：{error}"))?;

    let manifest_text = read_archive_text(&mut archive, PACKAGE_MANIFEST_FILE, 1024 * 1024)?;
    let manifest: serde_json::Value = serde_json::from_str(&manifest_text)
        .map_err(|error| format!("数据包清单格式无效：{error}"))?;
    if manifest.get("format").and_then(|value| value.as_str()) != Some(PACKAGE_FORMAT) {
        return Err("该 ZIP 不是 Personal Schedule OS 数据包。".into());
    }
    if manifest
        .get("packageVersion")
        .and_then(|value| value.as_u64())
        != Some(1)
    {
        return Err("当前应用不支持该数据包版本。".into());
    }

    {
        let mut database_entry = archive
            .by_name(PACKAGE_DATABASE_FILE)
            .map_err(|_| "数据包缺少数据库文件。".to_string())?;
        if database_entry.is_dir() || database_entry.size() > MAX_PACKAGE_DB_BYTES {
            return Err("数据包中的数据库条目无效。".into());
        }
        let mut staged = File::create(staged_database)
            .map_err(|error| format!("无法创建恢复暂存文件：{error}"))?;
        let copied = io::copy(&mut Read::by_ref(&mut database_entry).take(MAX_PACKAGE_DB_BYTES + 1), &mut staged)
            .map_err(|error| format!("无法解压数据库：{error}"))?;
        if copied > MAX_PACKAGE_DB_BYTES {
            return Err("数据包中的数据库过大。".into());
        }
        staged
            .flush()
            .map_err(|error| format!("无法保存恢复暂存文件：{error}"))?;
    }

    let ui_state = match archive.by_name(PACKAGE_UI_STATE_FILE) {
        Ok(mut entry) => {
            if entry.size() > MAX_PACKAGE_UI_BYTES {
                return Err("数据包中的界面状态过大。".into());
            }
            let mut text = String::new();
            entry
                .read_to_string(&mut text)
                .map_err(|error| format!("无法读取界面状态：{error}"))?;
            let value: serde_json::Value = serde_json::from_str(&text)
                .map_err(|error| format!("界面状态格式无效：{error}"))?;
            if !value.is_object() {
                return Err("界面状态必须是 JSON 对象。".into());
            }
            text
        }
        Err(zip::result::ZipError::FileNotFound) => "{}".into(),
        Err(error) => return Err(format!("无法读取界面状态：{error}")),
    };
    Ok(ui_state)
}

fn backup_before_v3_migration(app: &AppHandle) -> Result<(), String> {
    let database = app_data_file(app, DATABASE_FILE)?;
    let backup = app_data_file(app, PRE_V3_MIGRATION_FILE)?;
    if database.is_file() && !backup.exists() {
        fs::copy(database, backup)
            .map_err(|error| format!("创建 v2 迁移前安全副本失败：{error}"))?;
    }
    Ok(())
}

fn backup_before_v9_migration(app: &AppHandle) -> Result<(), String> {
    let database = app_data_file(app, DATABASE_FILE)?;
    let backup = app_data_file(app, PRE_V9_MIGRATION_FILE)?;
    if database.is_file() && !backup.exists() {
        fs::copy(database, backup)
            .map_err(|error| format!("创建 v9 迁移前安全副本失败：{error}"))?;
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

fn calendar_navigation(args: &[String]) -> Result<Option<String>, &'static str> {
    if args.get(1).is_none_or(|command| command != "--open-calendar") {
        return Ok(None);
    }
    if let [_, _, date] = args {
        if chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").is_ok_and(|parsed|
            parsed.to_string() == *date && ("1900-01-01"..="9998-12-31").contains(&date.as_str())) {
            let hash = serde_json::json!(format!("#/calendar?date={date}"));
            return Ok(Some(format!(
                "if(location.hash!=={hash}){{location.hash={hash}}}else{{window.dispatchEvent(new HashChangeEvent('hashchange'))}}"
            )));
        }
    }
    Err("用法：--open-calendar YYYY-MM-DD（1900–9998）")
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
    let destination = private_output::checked_file_destination(&destination)?;
    let source = app_data_file(&app, DATABASE_FILE)?;
    let config = source.parent().unwrap();
    let _guard = master_lock::try_acquire(config, true)?;
    master_lock::refuse_staged_restore(config)?;
    if !source.exists() {
        return Err("尚未找到可备份的数据库。".into());
    }
    if destination == source.canonicalize().map_err(|error| error.to_string())? {
        return Err("备份不能覆盖当前主本。".into());
    }
    consistent_database_copy(&source, &destination)
}

fn consistent_database_copy(source: &Path, destination: &Path) -> Result<(), String> {
    let db = Connection::open_with_flags(source, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| format!("无法读取待备份的主本：{error}"))?;
    db.busy_timeout(std::time::Duration::from_secs(5))
        .and_then(|_| db.execute("VACUUM INTO ?1", [destination.to_string_lossy().as_ref()]))
        .map_err(|error| format!("无法创建一致的主本备份：{error}"))?;
    Ok(())
}

fn backup_before_v10_migration(app: &AppHandle) -> Result<(), String> {
    let database = app_data_file(app, DATABASE_FILE)?;
    let backup = app_data_file(app, PRE_V10_MIGRATION_FILE)?;
    if database.is_file() && !backup.exists() {
        fs::copy(database, backup)
            .map_err(|error| format!("创建 v10 迁移前安全副本失败：{error}"))?;
    }
    Ok(())
}

fn backup_before_v13_migration(app: &AppHandle) -> Result<(), String> {
    let database = app_data_file(app, DATABASE_FILE)?;
    let backup = app_data_file(app, PRE_V13_MIGRATION_FILE)?;
    backup_v13_database(&database, &backup)
}

fn backup_before_v14_migration(app: &AppHandle) -> Result<(), String> {
    let database = app_data_file(app, DATABASE_FILE)?;
    let backup = app_data_file(app, PRE_V14_MIGRATION_FILE)?;
    if !database.is_file() || backup.exists() { return Ok(()); }
    let connection = Connection::open_with_flags(&database, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)
        .map_err(|error| format!("无法读取 v14 迁移前数据库：{error}"))?;
    let version: u64 = connection.query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(|error| format!("无法读取 v14 迁移前 schema：{error}"))?;
    if version < 14 {
        connection.execute("VACUUM INTO ?1", [backup.to_string_lossy().as_ref()])
            .map_err(|error| format!("创建 v14 一致安全副本失败：{error}"))?;
    }
    Ok(())
}

fn backup_before_schema_migration(app: &AppHandle, target: u64) -> Result<(), String> {
    let database = app_data_file(app, DATABASE_FILE)?;
    let backup = app_data_file(app, &format!("personal-schedule-os.pre-v{target}.sqlite3"))?;
    if !database.is_file() || backup.exists() { return Ok(()); }
    let db = Connection::open_with_flags(&database, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| format!("无法读取 v{target} 迁移前数据库：{error}"))?;
    let version: u64 = db.query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(|error| format!("无法读取 v{target} 迁移前 schema：{error}"))?;
    if version < target {
        drop(db);
        consistent_database_copy(&database, &backup)?;
    }
    Ok(())
}

fn backup_v13_database(database: &Path, backup: &Path) -> Result<(), String> {
    if !database.is_file() || backup.exists() { return Ok(()); }
    let connection = Connection::open_with_flags(
        database,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    ).map_err(|error| format!("无法读取 v13 迁移前数据库：{error}"))?;
    let version: u64 = connection.query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(|error| format!("无法读取 v13 迁移前 schema：{error}"))?;
    if version < 13 {
        connection.execute("VACUUM INTO ?1", [backup.to_string_lossy().as_ref()])
            .map_err(|error| format!("创建 v13 一致安全副本失败：{error}"))?;
    }
    Ok(())
}

#[tauri::command]
fn export_data_package(
    app: AppHandle,
    destination_path: String,
    ui_state_json: String,
    exported_at: String,
) -> Result<(), String> {
    let destination = PathBuf::from(destination_path);
    ensure_zip_extension(&destination)?;
    let destination = private_output::checked_file_destination(&destination)?;
    let source = app_data_file(&app, DATABASE_FILE)?;
    export_package(source.parent().unwrap(), &destination, &ui_state_json, &exported_at)
}

fn export_package(config: &Path, destination: &Path, ui_state_json: &str, exported_at: &str) -> Result<(), String> {
    let source = config.join(DATABASE_FILE);
    let _guard = master_lock::try_acquire(config, true)?;
    master_lock::refuse_staged_restore(config)?;
    if !source.is_file() {
        return Err("尚未找到可导出的数据库。".into());
    }
    let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
        .map_err(|error| format!("无法生成数据包的暂存名称：{error}"))?.as_nanos();
    let copy = config.join(format!("backup-copy-{}-{nonce}.sqlite3", std::process::id()));
    let temporary = destination.with_file_name(format!(".schedule-os-{}-{nonce}.tmp", std::process::id()));
    let result = (|| {
        consistent_database_copy(&source, &copy)?;
        reference::prepare_export(config, &copy)?;
        write_data_package(&copy, &temporary, ui_state_json, exported_at)?;
        fs::rename(&temporary, destination).map_err(|error| format!("无法保存数据包：{error}"))
    })();
    let _ = fs::remove_file(&copy);
    if let Err(error) = result {
        let _ = fs::remove_file(&temporary);
        return Err(error);
    }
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
    let _guard = master_lock::try_acquire(staged.parent().unwrap(), true)?;
    if staged.exists() {
        fs::remove_file(&staged).map_err(|error| format!("清理旧暂存文件失败：{error}"))?;
    }
    remove_sqlite_sidecars(&staged)?;
    fs::copy(source, &staged).map_err(|error| format!("暂存备份失败：{error}"))?;
    match validate_restore_database(&staged) {
        Ok(_) => Ok(()),
        Err(error) => {
            let _ = fs::remove_file(staged);
            Err(error)
        }
    }
}

#[tauri::command]
fn stage_restore_package(app: AppHandle, source_path: String) -> Result<String, String> {
    let source = PathBuf::from(source_path);
    ensure_zip_extension(&source)?;
    if !source.is_file() {
        return Err("所选数据包不存在。".into());
    }
    let staged = app_data_file(&app, STAGED_RESTORE_FILE)?;
    let _guard = master_lock::try_acquire(staged.parent().unwrap(), true)?;
    if staged.exists() {
        fs::remove_file(&staged).map_err(|error| format!("清理旧暂存文件失败：{error}"))?;
    }
    remove_sqlite_sidecars(&staged)?;
    match extract_data_package(&source, &staged)
        .and_then(|ui_state| validate_restore_database(&staged).map(|_| ui_state))
    {
        Ok(ui_state) => Ok(ui_state),
        Err(error) => {
            let _ = fs::remove_file(staged);
            Err(error)
        }
    }
}

#[tauri::command]
fn discard_staged_restore(app: AppHandle) -> Result<(), String> {
    let staged = app_data_file(&app, STAGED_RESTORE_FILE)?;
    let _guard = master_lock::try_acquire(staged.parent().unwrap(), true)?;
    if staged.exists() {
        fs::remove_file(&staged).map_err(|error| format!("清理暂存备份失败：{error}"))?;
    }
    remove_sqlite_sidecars(&staged)?;
    Ok(())
}

fn prepare_restored_master(staged: &Path, current: &Path) -> Result<(), String> {
    let version = validate_restore_database(staged)?;
    if version < 11 { return Ok(()); }
    ensure_database_writable(staged)?;
    let mut db = Connection::open_with_flags(staged, OpenFlags::SQLITE_OPEN_READ_WRITE)
        .map_err(|error| format!("无法打开暂存主本：{error}"))?;
    let _: String = db.query_row("PRAGMA journal_mode=DELETE", [], |row| row.get(0))
        .map_err(|error| format!("无法整理暂存主本的日志：{error}"))?;
    let restore_error = |error| format!("无法重新初始化恢复后的计划主本：{error}");
    let exchange_directory = Connection::open_with_flags(current, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .and_then(|current_db| current_db.query_row::<Option<String>, _, _>(
            "SELECT exchange_directory FROM planning_state WHERE singleton=1", [], |row| row.get(0),
        ))
        .unwrap_or(None);
    let tx = db.transaction().map_err(restore_error)?;
    // Rotate even for a backup of this master; a restored revision can repeat.
    tx.execute("UPDATE planning_state SET master_id=lower(hex(randomblob(16))),
                last_exported_revision=-1, exchange_directory=?1 WHERE singleton=1",
                [exchange_directory]).map_err(restore_error)?;
    if version >= 15 {
        tx.execute_batch("DELETE FROM dot_binding; DELETE FROM dot_reference_receipts;
                          DELETE FROM app_settings WHERE key IN ('dot_workspace_read','dot_workspace_write');")
            .map_err(restore_error)?;
    }
    tx.commit().map_err(restore_error)?;
    Ok(())
}

#[cfg(test)]
fn replace_from_staged(config: &Path) -> Result<(), String> {
    let _guard = master_lock::try_acquire(config, true)?;
    replace_locked(config)
}

fn replace_locked(config: &Path) -> Result<(), String> {
    let staged = config.join(STAGED_RESTORE_FILE);
    if !staged.is_file() {
        return Err("没有通过校验的暂存备份。".into());
    }
    let database = config.join(DATABASE_FILE);
    prepare_restored_master(&staged, &database)?;
    let safety_copy = config.join(PRE_RESTORE_FILE);
    if database.exists() {
        ensure_database_writable(&database)?;
        let pending_copy = config.join("personal-schedule-os.pre-restore.pending.sqlite3");
        if pending_copy.exists() {
            fs::remove_file(&pending_copy).map_err(|error| format!("无法清理旧的安全副本暂存：{error}"))?;
        }
        if consistent_database_copy(&database, &pending_copy).is_err() {
            // A damaged master must still be replaceable by a valid backup.
            fs::copy(&database, &pending_copy)
                .map_err(|error| format!("创建恢复前安全副本失败：{error}"))?;
        }
        fs::rename(&pending_copy, &safety_copy)
            .map_err(|error| format!("无法保存恢复前安全副本：{error}"))?;
    }
    remove_sqlite_sidecars(&database)?;
    if let Err(error) = fs::rename(&staged, &database) {
        return Err(format!("原子替换数据库失败：{error}"));
    }
    let verification = ensure_database_writable(&database)
        .and_then(|_| validate_restore_database(&database).map(|_| ()))
        .and_then(|_| probe_database_writable(&database));
    if let Err(error) = verification {
        rollback_database(&database, &safety_copy)?;
        return Err(format!("{error}；已自动恢复原数据库。"));
    }
    Ok(())
}

fn sqlite_options(path: &Path) -> SqliteConnectOptions {
    SqliteConnectOptions::new().filename(path).foreign_keys(true)
}

fn restore_migrator(version: u64) -> sqlx::migrate::Migrator {
    use sqlx::migrate::{Migration as SqlMigration, Migrator};
    Migrator {
        migrations: migrations().into_iter()
            .filter(|migration| migration.version as u64 <= version)
            .map(|migration| SqlMigration::new(
                migration.version, migration.description.into(), migration.kind.into(), migration.sql.into(), false,
            ))
            .collect::<Vec<_>>().into(),
        ..Migrator::DEFAULT
    }
}

async fn migrate_staged_database(staged: &Path) -> Result<(), String> {
    ensure_database_writable(staged)?;
    let mut connection = sqlite_options(staged).connect().await
        .map_err(|error| format!("无法打开暂存备份：{error}"))?;
    restore_migrator(PACKAGE_SCHEMA_VERSION).run_direct(&mut connection).await
        .map_err(|error| format!("备份无法升级到当前版本：{error}"))?;
    sqlx::Connection::close(connection).await
        .map_err(|error| format!("无法关闭已升级的暂存备份：{error}"))?;
    validate_restore_database(staged)?;
    Ok(())
}

fn prepare_weekly_template(database: &Path, staged: &Path, source_version: u64) -> Result<(), String> {
    use rusqlite::OptionalExtension;
    let read = |db: &Connection| db.query_row(
        "SELECT value FROM app_settings WHERE key = ?1", [WEEKLY_TEMPLATE_KEY], |row| row.get::<_, String>(0),
    ).optional();
    let staged_db = Connection::open_with_flags(staged, OpenFlags::SQLITE_OPEN_READ_WRITE)
        .map_err(|error| format!("无法打开暂存备份：{error}"))?;
    let value = if source_version >= 16 {
        Some(read(&staged_db).map_err(|error| format!("无法读取备份中的每周参考模板：{error}"))?
            .unwrap_or_else(|| r#"{"legacy":null,"blocks":null}"#.into()))
    } else {
        // Legacy packages have no template. Keep the receiving app's stored template.
        Connection::open_with_flags(database, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .ok().and_then(|current| read(&current).ok().flatten())
    };
    if let Some(value) = value {
        let valid = value.len() <= MAX_PACKAGE_UI_BYTES as usize &&
            serde_json::from_str::<serde_json::Value>(&value).is_ok_and(|record| {
                ["legacy", "blocks"].iter().all(|key| record.get(key).is_some_and(|field| field.is_null() || field.is_string()))
            });
        if !valid {
            return Err("每周参考模板格式无效或过大。".into());
        }
        staged_db.execute(
            "INSERT INTO app_settings(key,value,updated_at) VALUES (?1,?2,datetime('now'))
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            rusqlite::params![WEEKLY_TEMPLATE_KEY, value],
        ).map_err(|error| format!("无法恢复每周参考模板：{error}"))?;
    }
    Ok(())
}

#[tauri::command]
async fn apply_staged_restore(app: AppHandle) -> Result<(), String> {
    let database = app_data_file(&app, DATABASE_FILE)?;
    let config = database.parent().unwrap();
    restore_into_pool(config, &app.state::<DbInstances>()).await
}

async fn restore_into_pool(config: &Path, instances: &DbInstances) -> Result<(), String> {
    let database = config.join(DATABASE_FILE);
    let _guard = master_lock::try_acquire(config, true)?;
    let staged = config.join(STAGED_RESTORE_FILE);
    let source_version = validate_restore_database(&staged)?;
    migrate_staged_database(&staged).await?;
    reference::prepare_import(config, &staged, source_version)?;
    prepare_weekly_template(&database, &staged, source_version)?;

    // Keep SQL IPC behind the write lock until the replacement pool is ready.
    let mut pools = instances.0.write().await;
    if let Some(DbPool::Sqlite(pool)) = pools.remove(DATABASE_URL) {
        pool.close().await;
    }
    let result = replace_locked(config);
    let open = || SqlitePoolOptions::new().connect_with(sqlite_options(&database));
    let pool = match open().await {
        Ok(pool) => pool,
        Err(error) if result.is_ok() => {
            rollback_database(&database, &config.join(PRE_RESTORE_FILE))?;
            let pool = open().await.map_err(|cause| format!("无法重新打开恢复前的数据库：{cause}"))?;
            pools.insert(DATABASE_URL.into(), DbPool::Sqlite(pool));
            return Err(format!("无法连接恢复后的数据库，已恢复原数据库：{error}"));
        }
        Err(error) => return Err(format!("{} 无法重新连接数据库：{error}", result.unwrap_err())),
    };
    pools.insert(DATABASE_URL.into(), DbPool::Sqlite(pool));
    result
}

#[tauri::command]
fn reload_restored_views(app: AppHandle) -> Result<(), String> {
    for label in ["widget", "main"] {
        if let Some(window) = app.get_webview_window(label) {
            window.reload().map_err(|error| format!("无法刷新应用窗口：{error}"))?;
        }
    }
    Ok(())
}

struct TrayMenuItems {
    open_main: MenuItem<tauri::Wry>,
    open_widget: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

fn interface_labels(locale: &str) -> Result<[&'static str; 4], String> {
    match locale {
        "zh-CN" => Ok(["打开主窗口", "打开桌面缩略窗", "退出", "今日推进"]),
        "en" => Ok(["Open main window", "Open desktop widget", "Quit", "Today's focus"]),
        _ => Err("Unsupported interface language".into()),
    }
}

#[tauri::command]
fn set_interface_locale(app: AppHandle, locale: String) -> Result<(), String> {
    let [main_label, widget_label, quit_label, widget_title] = interface_labels(&locale)?;
    let items = app.state::<TrayMenuItems>();
    items.open_main.set_text(main_label).map_err(|error| error.to_string())?;
    items.open_widget.set_text(widget_label).map_err(|error| error.to_string())?;
    items.quit.set_text(quit_label).map_err(|error| error.to_string())?;
    if let Some(widget) = app.get_webview_window("widget") {
        widget.set_title(widget_title).map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let [main_label, widget_label, quit_label, _] = interface_labels("zh-CN").expect("default language");
    let open_main = MenuItem::with_id(app, "open-main", main_label, true, None::<&str>)?;
    let open_widget = MenuItem::with_id(app, "open-widget", widget_label, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", quit_label, true, None::<&str>)?;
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
    app.manage(TrayMenuItems { open_main, open_widget, quit });
    Ok(())
}

fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "create_initial_schema",
            sql: normalized_migration_sql(include_str!("../migrations/0001_initial.sql")),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "replace_tasks_with_project_schedules",
            sql: normalized_migration_sql(include_str!("../migrations/0002_project_schedules.sql")),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "add_project_work_trees",
            sql: normalized_migration_sql(include_str!("../migrations/0003_work_trees.sql")),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "atomically_initialize_project_work_tree",
            sql: normalized_migration_sql(include_str!(
                "../migrations/0004_atomic_project_work_tree.sql"
            )),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "atomically_apply_graph_mutations",
            sql: normalized_migration_sql(include_str!(
                "../migrations/0005_atomic_graph_mutations.sql"
            )),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "add_node_sizes_schedule_insights_and_recurring_projects",
            sql: normalized_migration_sql(include_str!(
                "../migrations/0006_schedule_insights_and_recurring_projects.sql"
            )),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "add_node_milestones_and_recurrence_end",
            sql: normalized_migration_sql(include_str!(
                "../migrations/0007_node_milestones_and_recurrence_end.sql"
            )),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "add_flat_project_folders",
            sql: normalized_migration_sql(include_str!("../migrations/0008_project_folders.sql")),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "sync_schedule_and_work_node_statuses",
            sql: normalized_migration_sql(include_str!(
                "../migrations/0009_schedule_node_status_sync.sql"
            )),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 10,
            description: "add_recurring_checkin_mode",
            sql: normalized_migration_sql(include_str!(
                "../migrations/0010_recurring_checkin_mode.sql"
            )),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 11,
            description: "add_local_planning_bridge",
            sql: normalized_migration_sql(include_str!("../migrations/0011_planning_bridge.sql")),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 12,
            description: "stabilize_recurring_reads",
            sql: normalized_migration_sql(include_str!("../migrations/0012_stable_recurring_reads.sql")),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 13,
            description: "add_temporary_agenda_and_routine_checkins",
            sql: normalized_migration_sql(include_str!("../migrations/0013_temporary_agenda.sql")),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 14,
            description: "support_untimed_agenda_duration",
            sql: normalized_migration_sql(include_str!("../migrations/0014_agenda_duration.sql")),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 15,
            description: "add_dot_pilot_binding_and_receipts",
            sql: normalized_migration_sql(include_str!("../migrations/0015_dot_pilot.sql")),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 16,
            description: "store_portable_reference_state",
            sql: normalized_migration_sql(include_str!("../migrations/0016_portable_reference.sql")),
            kind: MigrationKind::Up,
        },
    ]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    planning::dot::run_cli(&context.config().identifier);
    let initial_calendar = std::sync::Mutex::new(
        calendar_navigation(&std::env::args().collect::<Vec<_>>()).unwrap_or_else(|error| {
            eprintln!("{error}");
            std::process::exit(2)
        })
    );

    tauri::Builder::default()
        .manage(planning::PlanningBridge::default())
        .on_page_load(move |webview, payload| {
            if webview.label() == "main" && payload.event() == tauri::webview::PageLoadEvent::Finished {
                if let Ok(mut initial) = initial_calendar.lock() {
                    if let Some(script) = initial.take() { let _ = webview.eval(script); }
                }
            }
        })
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("pre-migration-backup")
                .setup(|app, _api| {
                    let database = app_data_file(app, DATABASE_FILE).map_err(io::Error::other)?;
                    let guard = master_lock::startup(database.parent().unwrap()).map_err(io::Error::other)?;
                    backup_before_v3_migration(app)
                        .and_then(|_| backup_before_v9_migration(app))
                        .and_then(|_| backup_before_v10_migration(app))
                        .and_then(|_| backup_before_v13_migration(app))
                        .and_then(|_| backup_before_v14_migration(app))
                        .and_then(|_| planning::backup_before_migration(app))
                        .and_then(|_| backup_before_schema_migration(app, 15))
                        .and_then(|_| backup_before_schema_migration(app, 16))
                        .map_err(io::Error::other)?;
                    app.manage(StartupLock(std::sync::Mutex::new(Some(guard))));
                    Ok(())
                })
                .build(),
        )
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let (Ok(Some(script)), Some(window)) = (calendar_navigation(&args), app.get_webview_window("main")) {
                let _ = window.eval(script);
            }
            let _ = show_window(app, "main");
        }))
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DATABASE_URL, migrations())
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .invoke_handler(tauri::generate_handler![
            planning::handle_plan_request,
            planning::dot::handle_dot_settings,
            reference::handle_reference_request,
            set_interface_locale,
            show_main_window,
            show_widget_window,
            backup_database,
            export_data_package,
            stage_restore,
            stage_restore_package,
            discard_staged_restore,
            apply_staged_restore,
            reload_restored_views
        ])
        .setup(|app| {
            // SQL preload has finished applying all migrations.
            app.state::<StartupLock>().0.lock().map_err(|_| io::Error::other("无法释放主本迁移锁。"))?.take();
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
                // The widget remains a tray surface, but closing the main window must
                // actually terminate this instance so a second launch cannot leave a
                // hidden process behind.
                if window.label() == "widget" {
                    api.prevent_close();
                    let _ = window.hide();
                } else if should_exit_on_window_close(window.label()) {
                    window.app_handle().exit(0);
                }
            }
        })
        .run(context)
        .expect("Personal Schedule OS failed to start");
}

struct StartupLock(std::sync::Mutex<Option<File>>);

#[cfg(test)]
mod backup_tests;

#[cfg(test)]
mod tests {
    use super::{
        backup_v13_database, ensure_database_writable, ensure_sqlite_extension, ensure_zip_extension,
        extract_data_package, normalized_migration_sql, probe_database_writable,
        remove_sqlite_sidecars, validate_restore_database, write_data_package,
        should_exit_on_window_close,
    };
    use rusqlite::{params, Connection};
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_file(suffix: &str) -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        std::env::temp_dir().join(format!(
            "personal-schedule-os-{}-{nonce}.{suffix}",
            std::process::id()
        ))
    }

    fn routine_test_file(suffix: &str) -> PathBuf {
        let nonce = SystemTime::now().duration_since(UNIX_EPOCH).expect("clock").as_nanos();
        let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/test-artifacts");
        fs::create_dir_all(&directory).expect("create ignored test artifact directory");
        directory.join(format!("v13-{}-{nonce}.{suffix}", std::process::id()))
    }

    #[test]
    fn creates_one_consistent_pre_v13_backup_before_schema_upgrade() {
        let database = routine_test_file("sqlite3");
        let backup = routine_test_file("pre-v13.sqlite3");
        {
            let connection = Connection::open(&database).expect("create source database");
            connection.execute_batch("CREATE TABLE marker(value TEXT); INSERT INTO marker VALUES('preserved'); PRAGMA user_version=12;").expect("prepare v12 schema");
        }
        backup_v13_database(&database, &backup).expect("create pre-migration backup");
        backup_v13_database(&database, &backup).expect("existing backup is not replaced");
        let original = Connection::open(&database).expect("open source");
        let copied = Connection::open_with_flags(&backup, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).expect("open backup read only");
        assert_eq!(original.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0)).unwrap(), 12);
        assert_eq!(copied.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0)).unwrap(), 12);
        assert_eq!(copied.query_row("SELECT value FROM marker", [], |row| row.get::<_, String>(0)).unwrap(), "preserved");
        assert!(backup_v13_database(Path::new("missing.sqlite3"), &routine_test_file("missing.sqlite3")).is_ok());
    }

    #[test]
    fn validates_v13_routine_tables_in_restored_packages() {
        let database = routine_test_file("restore.sqlite3");
        let connection = Connection::open(&database).expect("create package database");
        connection.execute_batch("CREATE TABLE projects(id TEXT); CREATE TABLE project_schedules(id TEXT); CREATE TABLE planning_goals(id TEXT); CREATE TABLE planning_state(id INTEGER); CREATE TABLE planning_commitments(id TEXT); CREATE TABLE planning_budgets(id TEXT); CREATE TABLE planning_constraints(id TEXT); CREATE TABLE planning_evidence(id TEXT); CREATE TABLE planning_receipts(id TEXT); PRAGMA user_version=13;").expect("create v13 plan schema");
        connection.execute_batch("CREATE TABLE agenda_items(id TEXT); CREATE TABLE routine_checkins(date TEXT);").expect("add routine tables");
        let error = validate_restore_database(&database).unwrap_err();
        assert!(error.contains("agenda_items.title"), "{error}");
        connection.execute_batch("ALTER TABLE agenda_items ADD COLUMN title TEXT;").expect("add required agenda title");
        assert!(validate_restore_database(&database).unwrap_err().contains("agenda_items.scheduled_date"));
        connection.execute_batch("ALTER TABLE agenda_items ADD COLUMN scheduled_date TEXT; ALTER TABLE agenda_items ADD COLUMN start_minute INTEGER; ALTER TABLE agenda_items ADD COLUMN end_minute INTEGER; ALTER TABLE agenda_items ADD COLUMN status TEXT; ALTER TABLE agenda_items ADD COLUMN created_at TEXT; ALTER TABLE agenda_items ADD COLUMN updated_at TEXT;").expect("complete agenda columns");
        assert!(validate_restore_database(&database).unwrap_err().contains("routine_checkins.scheduled_date"));
        connection.execute_batch("ALTER TABLE routine_checkins RENAME COLUMN date TO recorded_at; ALTER TABLE routine_checkins ADD COLUMN scheduled_date TEXT;").expect("complete check-in columns");
        assert_eq!(validate_restore_database(&database).expect("valid v13 package"), 13);
        connection.execute_batch("PRAGMA user_version=14;").expect("claim v14 schema");
        assert!(validate_restore_database(&database).unwrap_err().contains("agenda_items.duration_minutes"));
        connection.execute_batch("ALTER TABLE agenda_items ADD COLUMN duration_minutes INTEGER;").expect("complete v14 columns");
        assert_eq!(validate_restore_database(&database).expect("valid v14 package"), 14);
    }

    #[test]
    fn dated_untimed_agenda_preserves_legacy_records_and_validates_half_hour_duration() {
        let connection = Connection::open_in_memory().expect("in-memory agenda");
        connection.execute_batch("CREATE TABLE planning_state(singleton INTEGER,revision INTEGER); INSERT INTO planning_state VALUES(1,0);").unwrap();
        connection.execute_batch(include_str!("../migrations/0013_temporary_agenda.sql")).unwrap();
        connection.execute("INSERT INTO agenda_items VALUES('legacy','Legacy','2026-10-22',1200,NULL,'scheduled','created','updated')", []).unwrap();
        connection.execute_batch(include_str!("../migrations/0014_agenda_duration.sql")).expect("append-only migration");
        let legacy: (Option<i64>, String, String) = connection.query_row("SELECT end_minute,created_at,updated_at FROM agenda_items WHERE id='legacy'", [], |row| Ok((row.get(0)?,row.get(1)?,row.get(2)?))).unwrap();
        assert_eq!(legacy, (None, "created".into(), "updated".into()));
        assert_eq!(connection.query_row("SELECT revision FROM planning_state", [], |row| row.get::<_,i64>(0)).unwrap(), 1);
        connection.execute("INSERT INTO agenda_items VALUES('video','Video','2026-10-27',NULL,NULL,'scheduled','created','updated',30)", []).unwrap();
        let dated: (String, Option<i64>, i64) = connection.query_row("SELECT scheduled_date,start_minute,duration_minutes FROM agenda_items WHERE id='video'", [], |row| Ok((row.get(0)?,row.get(1)?,row.get(2)?))).unwrap();
        assert_eq!(dated, ("2026-10-27".into(), None, 30));
        for invalid in [15,45,-30,1500] {
            assert!(connection.execute("UPDATE agenda_items SET duration_minutes=?1 WHERE id='video'", [invalid]).is_err());
        }
        assert!(connection.execute("UPDATE agenda_items SET start_minute=1430,end_minute=1440 WHERE id='video'", []).is_err());
        connection.execute("UPDATE agenda_items SET start_minute=540,end_minute=570 WHERE id='video'", []).unwrap();
        assert_eq!(connection.query_row("SELECT revision FROM planning_state", [], |row| row.get::<_,i64>(0)).unwrap(), 3);
        assert_eq!(connection.query_row("PRAGMA integrity_check", [], |row| row.get::<_,String>(0)).unwrap(), "ok");
    }

    #[test]
    fn native_interface_labels_use_one_language_and_reject_unknown_locales() {
        assert_eq!(super::interface_labels("zh-CN").unwrap(), ["打开主窗口", "打开桌面缩略窗", "退出", "今日推进"]);
        assert_eq!(super::interface_labels("en").unwrap(), ["Open main window", "Open desktop widget", "Quit", "Today's focus"]);
        assert!(super::interface_labels("en").unwrap().iter().all(|label| label.is_ascii()));
        assert!(super::interface_labels("fr").is_err());
        assert!(super::interface_labels("").is_err());
    }

    #[test]
    fn closing_main_exits_the_process_while_widget_close_keeps_tray_surface() {
        assert!(should_exit_on_window_close("main"));
        assert!(!should_exit_on_window_close("widget"));
    }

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

    #[test]
    fn accepts_only_zip_data_packages() {
        assert!(ensure_zip_extension(Path::new("backup.zip")).is_ok());
        assert!(ensure_zip_extension(Path::new("backup.ZIP")).is_ok());
        assert!(ensure_zip_extension(Path::new("backup.sqlite3")).is_err());
    }

    #[test]
    fn data_package_round_trip_keeps_database_and_ui_state() {
        let database = unique_temp_file("sqlite3");
        let package = unique_temp_file("zip");
        let staged = unique_temp_file("staged.sqlite3");
        fs::write(&database, b"database-content").expect("write source database");

        write_data_package(
            &database,
            &package,
            r#"{"schedule-collapsed-folder-ids":["folder-a"]}"#,
            "2026-08-06T00:00:00.000Z",
        )
        .expect("write package");
        let ui_state = extract_data_package(&package, &staged).expect("extract package");

        assert_eq!(fs::read(&staged).expect("read staged"), b"database-content");
        assert!(ui_state.contains("folder-a"));

        fs::remove_file(database).expect("remove source");
        fs::remove_file(package).expect("remove package");
        fs::remove_file(staged).expect("remove staged");
    }

    #[cfg(windows)]
    #[test]
    fn restored_database_is_made_writable_and_accepts_a_write_transaction() {
        let database = unique_temp_file("restore.sqlite3");
        {
            let connection = Connection::open(&database).expect("create restore database");
            connection
                .execute_batch(
                    "CREATE TABLE projects (id TEXT PRIMARY KEY);
                     CREATE TABLE project_schedules (id TEXT PRIMARY KEY);
                     PRAGMA user_version = 9;",
                )
                .expect("create required schema");
        }
        let mut permissions = fs::metadata(&database).expect("metadata").permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&database, permissions).expect("make readonly");

        ensure_database_writable(&database).expect("make writable");
        assert_eq!(validate_restore_database(&database).expect("validate"), 9);
        probe_database_writable(&database).expect("write probe");

        remove_sqlite_sidecars(&database).expect("remove sidecars");
        fs::remove_file(database).expect("remove database");
    }

    #[test]
    fn normalizes_windows_line_endings_for_stable_migration_checksums() {
        assert_eq!(normalized_migration_sql("one\r\ntwo\r\n"), "one\ntwo\n");
        assert_eq!(normalized_migration_sql("one\ntwo\n"), "one\ntwo\n");
    }

    #[test]
    fn migrates_v1_projects_to_one_work_tree_idempotently() {
        let connection = Connection::open_in_memory().expect("open sqlite");
        connection
            .execute_batch(include_str!("../migrations/0001_initial.sql"))
            .expect("apply v1");
        connection
            .execute(
                "INSERT INTO projects (id,name,description,created_at,updated_at)
                 VALUES ('project-a','学习 Transformer','','2026-01-01','2026-01-01')",
                [],
            )
            .expect("insert legacy project");
        connection
            .execute_batch(include_str!("../migrations/0002_project_schedules.sql"))
            .expect("apply v2");
        connection
            .execute(
                "UPDATE projects SET current_progress = 42 WHERE id = 'project-a'",
                [],
            )
            .expect("set legacy progress");
        connection
            .execute_batch(include_str!("../migrations/0003_work_trees.sql"))
            .expect("apply v3");
        connection
            .execute_batch(include_str!(
                "../migrations/0004_atomic_project_work_tree.sql"
            ))
            .expect("apply v4");
        connection
            .execute_batch(include_str!(
                "../migrations/0005_atomic_graph_mutations.sql"
            ))
            .expect("apply v5");
        connection
            .execute_batch(include_str!(
                "../migrations/0006_schedule_insights_and_recurring_projects.sql"
            ))
            .expect("apply v6");
        connection
            .execute_batch(include_str!(
                "../migrations/0007_node_milestones_and_recurrence_end.sql"
            ))
            .expect("apply v7");
        connection
            .execute_batch(include_str!("../migrations/0008_project_folders.sql"))
            .expect("apply v8");
        connection
            .execute_batch(include_str!(
                "../migrations/0009_schedule_node_status_sync.sql"
            ))
            .expect("apply v9");
        connection
            .execute_batch(include_str!(
                "../migrations/0010_recurring_checkin_mode.sql"
            ))
            .expect("apply v10");

        let count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM work_trees WHERE project_id = 'project-a'",
                [],
                |row| row.get(0),
            )
            .expect("count trees");
        let legacy: i64 = connection
            .query_row(
                "SELECT legacy_progress FROM projects WHERE id = 'project-a'",
                [],
                |row| row.get(0),
            )
            .expect("legacy progress");
        let version: i64 = connection
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .expect("schema version");
        let tracking_mode: String = connection
            .query_row(
                "SELECT recurrence_tracking_mode FROM projects WHERE id='project-a'",
                [],
                |row| row.get(0),
            )
            .expect("tracking mode");
        assert_eq!(count, 1);
        assert_eq!(legacy, 42);
        assert_eq!(version, 10);
        assert_eq!(tracking_mode, "node");

        connection
            .execute(
                "INSERT OR IGNORE INTO work_trees
                 (id,project_id,view_key,created_at,updated_at)
                 SELECT 'tree-' || id,id,'default',updated_at,updated_at FROM projects",
                [],
            )
            .expect("repeat initialization");
        let repeated_count: i64 = connection
            .query_row("SELECT COUNT(*) FROM work_trees", [], |row| row.get(0))
            .expect("count repeated trees");
        assert_eq!(repeated_count, 1);
    }

    #[test]
    fn work_node_progress_trigger_supports_average_and_weighted_modes() {
        let connection = Connection::open_in_memory().expect("open sqlite");
        connection
            .execute_batch(include_str!("../migrations/0001_initial.sql"))
            .expect("apply v1");
        connection
            .execute_batch(include_str!("../migrations/0002_project_schedules.sql"))
            .expect("apply v2");
        connection
            .execute_batch(include_str!("../migrations/0003_work_trees.sql"))
            .expect("apply v3");
        connection
            .execute_batch(include_str!(
                "../migrations/0004_atomic_project_work_tree.sql"
            ))
            .expect("apply v4");
        connection
            .execute_batch(include_str!(
                "../migrations/0005_atomic_graph_mutations.sql"
            ))
            .expect("apply v5");
        connection
            .execute(
                "INSERT INTO projects
                  (id,name,description,created_at,updated_at)
                 VALUES ('p','P','','2026-01-01','2026-01-01')",
                [],
            )
            .expect("insert project");
        let tree_id: String = connection
            .query_row(
                "SELECT id FROM work_trees WHERE project_id='p' AND view_key='default'",
                [],
                |row| row.get(0),
            )
            .expect("auto-created tree");
        connection
            .execute_batch(&format!(
                "INSERT INTO work_nodes
              (id,tree_id,title,status,weight,position_x,position_y,created_at,updated_at)
             VALUES ('a','{tree_id}','A','completed',3,0,0,'2026-01-01','2026-01-01');
             INSERT INTO work_nodes
              (id,tree_id,title,status,weight,position_x,position_y,created_at,updated_at)
             VALUES ('b','{tree_id}','B','not_started',1,1,1,'2026-01-01','2026-01-01');"
            ))
            .expect("insert nodes");
        let average: i64 = connection
            .query_row(
                "SELECT current_progress FROM projects WHERE id='p'",
                [],
                |row| row.get(0),
            )
            .expect("average");
        assert_eq!(average, 50);
        connection
            .execute(
                "UPDATE projects SET progress_mode='weighted' WHERE id='p'",
                [],
            )
            .unwrap();
        connection
            .execute("UPDATE work_nodes SET weight=weight WHERE id='a'", [])
            .unwrap();
        let weighted: i64 = connection
            .query_row(
                "SELECT current_progress FROM projects WHERE id='p'",
                [],
                |row| row.get(0),
            )
            .expect("weighted");
        assert_eq!(weighted, 75);
    }

    #[test]
    fn recurring_checkins_are_atomic_and_keep_node_lifecycle_separate() {
        let connection = Connection::open_in_memory().expect("open sqlite");
        for migration in [
            include_str!("../migrations/0001_initial.sql"),
            include_str!("../migrations/0002_project_schedules.sql"),
            include_str!("../migrations/0003_work_trees.sql"),
            include_str!("../migrations/0004_atomic_project_work_tree.sql"),
            include_str!("../migrations/0005_atomic_graph_mutations.sql"),
            include_str!("../migrations/0006_schedule_insights_and_recurring_projects.sql"),
            include_str!("../migrations/0007_node_milestones_and_recurrence_end.sql"),
            include_str!("../migrations/0008_project_folders.sql"),
            include_str!("../migrations/0009_schedule_node_status_sync.sql"),
            include_str!("../migrations/0010_recurring_checkin_mode.sql"),
        ] {
            connection
                .execute_batch(migration)
                .expect("apply migration");
        }
        connection
            .execute_batch(
                "INSERT INTO projects
                   (id,name,description,status,color,custom_color,project_type,
                    recurrence_kind,recurrence_value,recurrence_start_date,
                    recurrence_tracking_mode,created_at,updated_at)
                 VALUES ('habit','Habit','','active','ocean','#3778d4','recurring',
                         'interval',1,date('now','localtime'),'checkin',
                         strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
                 INSERT INTO work_nodes
                   (id,tree_id,title,status,position_x,position_y,created_at,updated_at)
                 SELECT 'water',id,'Drink water','not_started',0,0,
                        strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')
                 FROM work_trees WHERE project_id='habit';
                 INSERT INTO work_nodes
                   (id,tree_id,title,status,position_x,position_y,created_at,updated_at)
                 SELECT 'read',id,'Read','not_started',1,1,
                        strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')
                 FROM work_trees WHERE project_id='habit';
                 INSERT INTO recurring_schedule_generation_requests
                   (id,occurrences_json,created_at)
                 VALUES ('generate',json_array(json_object(
                   'projectId','habit','date',date('now','localtime'))),
                   strftime('%Y-%m-%dT%H:%M:%fZ','now'));",
            )
            .expect("create checkin schedule");

        let schedule_id: String = connection
            .query_row(
                "SELECT id FROM project_schedules WHERE project_id='habit'",
                [],
                |row| row.get(0),
            )
            .expect("schedule");
        let items: Vec<(String, String)> = {
            let mut statement = connection
                .prepare("SELECT id,node_id FROM schedule_checkin_items WHERE schedule_id=?1 ORDER BY node_id")
                .expect("prepare items");
            statement
                .query_map([&schedule_id], |row| Ok((row.get(0)?, row.get(1)?)))
                .expect("query items")
                .collect::<Result<_, _>>()
                .expect("collect items")
        };
        assert_eq!(items.len(), 2);
        let results = serde_json::json!({
            items[0].0.clone(): "completed",
            items[1].0.clone(): null
        });
        connection
            .execute(
                "INSERT INTO schedule_checkin_submission_requests
                   (id,schedule_id,results_json,submitted_at)
                 VALUES ('submit',?1,?2,strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
                params![schedule_id, results.to_string()],
            )
            .expect("submit checkins");

        let progress: i64 = connection
            .query_row(
                "SELECT current_progress FROM projects WHERE id='habit'",
                [],
                |row| row.get(0),
            )
            .expect("progress");
        let active_nodes: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM work_nodes WHERE status='in_progress'",
                [],
                |row| row.get(0),
            )
            .expect("active nodes");
        let schedule_status: String = connection
            .query_row(
                "SELECT status FROM project_schedules WHERE id=?1",
                [&schedule_id],
                |row| row.get(0),
            )
            .expect("schedule status");
        assert_eq!(progress, 50);
        assert_eq!(active_nodes, 1);
        assert_eq!(schedule_status, "submitted");

        connection
            .execute(
                "UPDATE project_schedules
                 SET status='cancelled',actual_progress=NULL,actual_submitted_at=NULL,
                     updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
                 WHERE id=?1",
                [&schedule_id],
            )
            .expect("cancel checkin schedule");
        let cancelled_progress: i64 = connection
            .query_row(
                "SELECT current_progress FROM projects WHERE id='habit'",
                [],
                |row| row.get(0),
            )
            .expect("cancelled progress");
        assert_eq!(cancelled_progress, 0);
        connection
            .execute(
                "UPDATE project_schedules SET status='planned',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?1",
                [&schedule_id],
            )
            .expect("reactivate checkin schedule");
        let reactivated_progress: i64 = connection
            .query_row(
                "SELECT current_progress FROM projects WHERE id='habit'",
                [],
                |row| row.get(0),
            )
            .expect("reactivated progress");
        assert_eq!(reactivated_progress, 50);

        let cleared = serde_json::json!({
            items[0].0.clone(): null,
            items[1].0.clone(): null
        });
        connection
            .execute(
                "INSERT INTO schedule_checkin_submission_requests
                   (id,schedule_id,results_json,submitted_at)
                 VALUES ('clear',?1,?2,strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
                params![schedule_id, cleared.to_string()],
            )
            .expect("clear checkins");
        let cleared_state: (i64, String, i64) = connection
            .query_row(
                "SELECT project.current_progress,schedule.status,
                        (SELECT COUNT(*) FROM work_nodes WHERE status='in_progress')
                 FROM projects project JOIN project_schedules schedule ON schedule.project_id=project.id
                 WHERE project.id='habit'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("cleared state");
        assert_eq!(cleared_state, (0, "planned".into(), 1));

        connection
            .execute_batch(
                "INSERT INTO project_schedules
                   (id,project_id,scheduled_date,start_progress,target_progress,note,status,is_recurring,created_at,updated_at)
                 VALUES ('future','habit',date('now','localtime','+1 day'),0,0,'周期打卡','planned',1,
                         strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
                 DELETE FROM work_nodes WHERE id='water';",
            )
            .expect("delete node with history and future item");
        let preserved_history: (i64, String) = connection
            .query_row(
                "SELECT node_id IS NULL,node_title FROM schedule_checkin_items
                 WHERE schedule_id=?1 AND node_title='Drink water'",
                [&schedule_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("historical snapshot");
        let future_items: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM schedule_checkin_items WHERE schedule_id='future'",
                [],
                |row| row.get(0),
            )
            .expect("future items");
        assert_eq!(preserved_history, (1, "Drink water".into()));
        assert_eq!(future_items, 1);
    }

    #[test]
    fn graph_mutation_triggers_are_atomic_and_detach_schedules() {
        let connection = Connection::open_in_memory().expect("open sqlite");
        for migration in [
            include_str!("../migrations/0001_initial.sql"),
            include_str!("../migrations/0002_project_schedules.sql"),
            include_str!("../migrations/0003_work_trees.sql"),
            include_str!("../migrations/0004_atomic_project_work_tree.sql"),
            include_str!("../migrations/0005_atomic_graph_mutations.sql"),
            include_str!("../migrations/0006_schedule_insights_and_recurring_projects.sql"),
            include_str!("../migrations/0007_node_milestones_and_recurrence_end.sql"),
        ] {
            connection
                .execute_batch(migration)
                .expect("apply migration");
        }
        connection
            .execute(
                "INSERT INTO projects
                  (id,name,description,created_at,updated_at)
                 VALUES ('p','P','','2026-01-01','2026-01-01')",
                [],
            )
            .expect("insert project");
        let tree_id: String = connection
            .query_row(
                "SELECT id FROM work_trees WHERE project_id='p'",
                [],
                |row| row.get(0),
            )
            .expect("tree");
        connection
            .execute(
                "INSERT INTO work_nodes
                  (id,tree_id,title,position_x,position_y,created_at,updated_at)
                 VALUES ('n',?1,'Node',0,0,'2026-01-01','2026-01-01')",
                [&tree_id],
            )
            .expect("node");
        connection
            .execute(
                "INSERT INTO project_schedules
                  (id,project_id,work_node_id,scheduled_date,start_progress,target_progress,
                   note,status,created_at,updated_at)
                 VALUES ('s','p','n','2026-01-02',0,10,'','planned','2026-01-01','2026-01-01')",
                [],
            )
            .expect("schedule");
        connection
            .execute("DELETE FROM work_nodes WHERE id='n'", [])
            .expect("delete node");
        let detached: Option<String> = connection
            .query_row(
                "SELECT work_node_id FROM project_schedules WHERE id='s'",
                [],
                |row| row.get(0),
            )
            .expect("detached schedule");
        assert_eq!(detached, None);

        let nodes = format!(
            r#"[{{"id":"n","treeId":"{tree_id}","title":"Restored","description":"","status":"not_started","weight":1,"includeInProgress":true,"isOptional":false,"nodeType":"task","positionX":10,"positionY":20,"deadline":null,"metadata":{{}},"scheduleEntryId":"s","createdAt":"2026-01-01","updatedAt":"2026-01-01"}}]"#
        );
        connection
            .execute(
                "INSERT INTO work_tree_restore_requests
                  (id,tree_id,nodes_json,edges_json,created_at)
                 VALUES ('restore',?1,?2,'[]','2026-01-02')",
                params![tree_id, nodes],
            )
            .expect("restore graph");
        let restored: (String, Option<String>) = connection
            .query_row(
                "SELECT n.title, s.work_node_id
                 FROM work_nodes n JOIN project_schedules s ON s.id='s'
                 WHERE n.id='n'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("restored node");
        assert_eq!(restored, ("Restored".into(), Some("n".into())));

        connection
            .execute(
                "INSERT INTO work_node_position_requests
                  (id,tree_id,positions_json,created_at)
                 VALUES ('move',?1,'[{\"id\":\"n\",\"x\":30,\"y\":40}]','2026-01-03')",
                [&tree_id],
            )
            .expect("move nodes");
        let position: (f64, f64) = connection
            .query_row(
                "SELECT position_x, position_y FROM work_nodes WHERE id='n'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("position");
        assert_eq!(position, (30.0, 40.0));
    }

    #[test]
    fn recurring_generation_and_progress_carry_forward_are_atomic() {
        let connection = Connection::open_in_memory().expect("open sqlite");
        for migration in [
            include_str!("../migrations/0001_initial.sql"),
            include_str!("../migrations/0002_project_schedules.sql"),
            include_str!("../migrations/0003_work_trees.sql"),
            include_str!("../migrations/0004_atomic_project_work_tree.sql"),
            include_str!("../migrations/0005_atomic_graph_mutations.sql"),
            include_str!("../migrations/0006_schedule_insights_and_recurring_projects.sql"),
            include_str!("../migrations/0007_node_milestones_and_recurrence_end.sql"),
        ] {
            connection
                .execute_batch(migration)
                .expect("apply migration");
        }
        connection
            .execute(
                "INSERT INTO projects
                  (id,name,description,current_progress,status,color,custom_color,
                   project_type,recurrence_kind,recurrence_value,recurrence_start_date,
                   created_at,updated_at)
                 VALUES ('course','Course','',20,'active','ocean','#3778d4',
                         'recurring','weekly',1,'2026-07-01','2026-07-01','2026-07-01')",
                [],
            )
            .expect("insert recurring project");
        connection
            .execute(
                "INSERT INTO recurring_schedule_generation_requests
                  (id,occurrences_json,created_at)
                 VALUES ('generate',
                   '[{\"projectId\":\"course\",\"date\":\"2026-07-06\"},
                     {\"projectId\":\"course\",\"date\":\"2026-07-13\"}]',
                   '2026-07-01')",
                [],
            )
            .expect("generate occurrences");
        let generated: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM project_schedules
                 WHERE project_id='course' AND is_recurring=1",
                [],
                |row| row.get(0),
            )
            .expect("count generated");
        assert_eq!(generated, 2);

        connection
            .execute(
                "UPDATE project_schedules
                 SET actual_progress=10, actual_submitted_at='2026-07-06T10:00:00Z',
                     status='submitted', updated_at='2026-07-06T10:00:00Z'
                 WHERE project_id='course' AND scheduled_date='2026-07-06'",
                [],
            )
            .expect("submit lower actual");
        let carried: (i64, i64) = connection
            .query_row(
                "SELECT start_progress,target_progress FROM project_schedules
                 WHERE project_id='course' AND scheduled_date='2026-07-13'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("next schedule");
        assert_eq!(carried, (10, 20));
    }

    #[test]
    fn node_milestone_submission_updates_schedule_and_work_tree_together() {
        let connection = Connection::open_in_memory().expect("open sqlite");
        for migration in [
            include_str!("../migrations/0001_initial.sql"),
            include_str!("../migrations/0002_project_schedules.sql"),
            include_str!("../migrations/0003_work_trees.sql"),
            include_str!("../migrations/0004_atomic_project_work_tree.sql"),
            include_str!("../migrations/0005_atomic_graph_mutations.sql"),
            include_str!("../migrations/0006_schedule_insights_and_recurring_projects.sql"),
            include_str!("../migrations/0007_node_milestones_and_recurrence_end.sql"),
        ] {
            connection
                .execute_batch(migration)
                .expect("apply migration");
        }
        connection
            .execute(
                "INSERT INTO projects
                  (id,name,description,created_at,updated_at)
                 VALUES ('p','P','','2000-01-01','2000-01-01')",
                [],
            )
            .expect("project");
        let tree_id: String = connection
            .query_row(
                "SELECT id FROM work_trees WHERE project_id='p'",
                [],
                |row| row.get(0),
            )
            .expect("tree");
        for (id, title) in [("a", "A"), ("b", "B")] {
            connection
                .execute(
                    "INSERT INTO work_nodes
                      (id,tree_id,title,position_x,position_y,created_at,updated_at)
                     VALUES (?1,?2,?3,0,0,'2000-01-01','2000-01-01')",
                    params![id, tree_id, title],
                )
                .expect("node");
        }
        connection
            .execute(
                "INSERT INTO project_schedules
                  (id,project_id,scheduled_date,start_progress,target_progress,
                   start_node_ids,target_node_ids,note,status,created_at,updated_at)
                 VALUES ('s','p','2000-01-02',50,100,'[\"a\"]','[\"b\"]','',
                         'planned','2000-01-01','2000-01-01')",
                [],
            )
            .expect("schedule");
        connection
            .execute(
                "INSERT INTO schedule_node_submission_requests
                  (id,schedule_id,actual_node_ids,actual_progress,submitted_at)
                 VALUES ('request','s','[\"b\"]',100,'2000-01-02T12:00:00Z')",
                [],
            )
            .expect("submit nodes");
        let submitted: (String, String, i64) = connection
            .query_row(
                "SELECT s.status,s.actual_node_ids,
                        (SELECT COUNT(*) FROM work_nodes WHERE id='b' AND status='completed')
                 FROM project_schedules s WHERE s.id='s'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("submission state");
        assert_eq!(submitted, ("submitted".into(), "[\"b\"]".into(), 1));
    }

    #[test]
    fn project_folders_preserve_projects_and_enforce_membership_dag() {
        let connection = Connection::open_in_memory().expect("open sqlite");
        connection
            .execute_batch("PRAGMA foreign_keys = ON;")
            .unwrap();
        for migration in [
            include_str!("../migrations/0001_initial.sql"),
            include_str!("../migrations/0002_project_schedules.sql"),
            include_str!("../migrations/0003_work_trees.sql"),
            include_str!("../migrations/0004_atomic_project_work_tree.sql"),
            include_str!("../migrations/0005_atomic_graph_mutations.sql"),
            include_str!("../migrations/0006_schedule_insights_and_recurring_projects.sql"),
            include_str!("../migrations/0007_node_milestones_and_recurrence_end.sql"),
            include_str!("../migrations/0008_project_folders.sql"),
        ] {
            connection
                .execute_batch(migration)
                .expect("apply migration");
        }
        connection
            .execute_batch(
                "INSERT INTO projects
               (id,name,description,current_progress,created_at,updated_at)
             VALUES
               ('p1','P1','',20,'2026-01-01','2026-01-01'),
               ('p2','P2','',80,'2026-01-01','2026-01-01'),
               ('p3','P3','',50,'2026-01-01','2026-01-01');
             UPDATE projects SET current_progress=20 WHERE id='p1';
             UPDATE projects SET current_progress=80 WHERE id='p2';
             UPDATE projects SET current_progress=50 WHERE id='p3';
             INSERT INTO project_folders (id,name,created_at,updated_at)
             VALUES ('f1','Folder 1','2026-01-01','2026-01-01'),
                    ('f2','Folder 2','2026-01-01','2026-01-01');
             INSERT INTO project_folder_move_requests
               (id,project_id,folder_id,created_at)
             VALUES ('m1','p1','f1','2026-01-01');
             INSERT INTO project_folder_move_requests
               (id,project_id,folder_id,created_at)
             VALUES ('m2','p2','f1','2026-01-01');
             INSERT INTO project_folder_move_requests
               (id,project_id,folder_id,created_at)
             VALUES ('m3','p3','f2','2026-01-01');
             INSERT INTO project_folder_edges
               (id,folder_id,source_project_id,target_project_id,created_at,updated_at)
             VALUES ('e1','f1','p1','p2','2026-01-01','2026-01-01');",
            )
            .expect("seed folder data");

        let average: f64 = connection
            .query_row(
                "SELECT AVG(p.current_progress)
             FROM project_folder_members m JOIN projects p ON p.id=m.project_id
             WHERE m.folder_id='f1' AND p.archived_at IS NULL",
                [],
                |row| row.get(0),
            )
            .expect("folder average");
        assert_eq!(average, 50.0);

        assert!(connection
            .execute(
                "INSERT INTO project_folder_edges
               (id,folder_id,source_project_id,target_project_id,created_at,updated_at)
             VALUES ('cycle','f1','p2','p1','2026-01-01','2026-01-01')",
                []
            )
            .is_err());
        assert!(connection
            .execute(
                "INSERT INTO project_folder_edges
               (id,folder_id,source_project_id,target_project_id,created_at,updated_at)
             VALUES ('cross','f1','p1','p3','2026-01-01','2026-01-01')",
                []
            )
            .is_err());

        connection
            .execute(
                "UPDATE projects SET archived_at='2026-01-03' WHERE id='p2'",
                [],
            )
            .expect("archive member");
        let visible_average: f64 = connection
            .query_row(
                "SELECT AVG(p.current_progress)
             FROM project_folder_members m JOIN projects p ON p.id=m.project_id
             WHERE m.folder_id='f1' AND p.archived_at IS NULL",
                [],
                |row| row.get(0),
            )
            .expect("visible average");
        assert_eq!(visible_average, 20.0);
        connection
            .execute("UPDATE projects SET archived_at=NULL WHERE id='p2'", [])
            .expect("restore member");
        let restored_average: f64 = connection
            .query_row(
                "SELECT AVG(p.current_progress)
             FROM project_folder_members m JOIN projects p ON p.id=m.project_id
             WHERE m.folder_id='f1' AND p.archived_at IS NULL",
                [],
                |row| row.get(0),
            )
            .expect("restored average");
        assert_eq!(restored_average, 50.0);

        connection.execute(
            "INSERT INTO project_schedules
               (id,project_id,scheduled_date,start_progress,target_progress,note,status,created_at,updated_at)
             VALUES ('s1','p1','2026-01-02',0,20,'','planned','2026-01-01','2026-01-01')",
            []
        ).expect("schedule");
        connection
            .execute("DELETE FROM project_folders WHERE id='f1'", [])
            .expect("delete folder");
        let preserved: (i64, i64, i64) = connection
            .query_row(
                "SELECT
               (SELECT COUNT(*) FROM projects WHERE id IN ('p1','p2')),
               (SELECT COUNT(*) FROM project_schedules WHERE id='s1'),
               (SELECT COUNT(*) FROM project_folder_members WHERE project_id IN ('p1','p2'))",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("preserved data");
        assert_eq!(preserved, (2, 1, 0));
    }

    #[test]
    fn schedule_node_statuses_sync_both_ways_and_reset_atomically() {
        let connection = Connection::open_in_memory().expect("open sqlite");
        connection
            .execute_batch("PRAGMA foreign_keys = ON;")
            .unwrap();
        for migration in [
            include_str!("../migrations/0001_initial.sql"),
            include_str!("../migrations/0002_project_schedules.sql"),
            include_str!("../migrations/0003_work_trees.sql"),
            include_str!("../migrations/0004_atomic_project_work_tree.sql"),
            include_str!("../migrations/0005_atomic_graph_mutations.sql"),
            include_str!("../migrations/0006_schedule_insights_and_recurring_projects.sql"),
            include_str!("../migrations/0007_node_milestones_and_recurrence_end.sql"),
            include_str!("../migrations/0008_project_folders.sql"),
            include_str!("../migrations/0009_schedule_node_status_sync.sql"),
        ] {
            connection
                .execute_batch(migration)
                .expect("apply migration");
        }
        connection
            .execute(
                "INSERT INTO projects (id,name,description,created_at,updated_at)
             VALUES ('p','Project','','2000-01-01','2000-01-01')",
                [],
            )
            .expect("project");
        let tree_id: String = connection
            .query_row(
                "SELECT id FROM work_trees WHERE project_id='p'",
                [],
                |row| row.get(0),
            )
            .expect("tree");
        for (id, status) in [
            ("a", "completed"),
            ("b", "not_started"),
            ("c", "in_progress"),
        ] {
            connection
                .execute(
                    "INSERT INTO work_nodes
                   (id,tree_id,title,status,position_x,position_y,created_at,updated_at)
                 VALUES (?1,?2,?1,?3,0,0,'2000-01-01','2000-01-01')",
                    params![id, tree_id, status],
                )
                .expect("node");
        }
        connection
            .execute_batch(
                "INSERT INTO project_schedules
               (id,project_id,scheduled_date,start_progress,target_progress,
                start_node_ids,target_node_ids,note,status,created_at,updated_at)
             VALUES
               ('s1','p','2000-01-02',33,67,'[\"a\"]','[\"b\"]','',
                'planned','2000-01-01','2000-01-01'),
               ('s2','p','2000-01-03',0,33,'[]','[\"c\"]','',
                'planned','2000-01-01','2000-01-01');
             INSERT INTO schedule_node_submission_requests
               (id,schedule_id,actual_node_ids,actual_progress,submitted_at,node_statuses)
             VALUES
               ('submit','s1','[\"b\"]',33,'2000-01-02T12:00:00Z',
                '{\"a\":\"not_started\",\"b\":\"completed\",\"c\":\"in_progress\"}');",
            )
            .expect("submit status snapshot");

        let statuses: (String, String, String) = connection
            .query_row(
                "SELECT
               (SELECT status FROM work_nodes WHERE id='a'),
               (SELECT status FROM work_nodes WHERE id='b'),
               (SELECT status FROM work_nodes WHERE id='c')",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("work node statuses");
        assert_eq!(
            statuses,
            (
                "not_started".into(),
                "completed".into(),
                "in_progress".into()
            )
        );

        connection
            .execute(
                "UPDATE work_nodes SET status='completed',updated_at='2000-01-02T13:00:00Z'
             WHERE id='c'",
                [],
            )
            .expect("update from work tree");
        let synchronized: (String, String, i64) = connection
            .query_row(
                "SELECT
               json_extract(actual_node_statuses,'$.c'),
               actual_node_ids,
               actual_progress
             FROM project_schedules WHERE id='s1'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("synchronized schedule");
        assert_eq!(synchronized.0, "completed");
        assert!(synchronized.1.contains("\"b\""));
        assert!(synchronized.1.contains("\"c\""));
        assert_eq!(synchronized.2, 67);

        let carried_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM json_each(
               (SELECT start_node_ids FROM project_schedules WHERE id='s2')
             )",
                [],
                |row| row.get(0),
            )
            .expect("carried full snapshot");
        assert_eq!(carried_count, 2);

        connection
            .execute(
                "INSERT INTO project_progress_reset_requests (id,project_id,created_at)
             VALUES ('reset','p','2000-01-02T14:00:00Z')",
                [],
            )
            .expect("reset project progress");
        let reset: (i64, i64, i64) = connection
            .query_row(
                "SELECT
               (SELECT COUNT(*) FROM work_nodes WHERE tree_id=?1 AND status='not_started'),
               (SELECT current_progress FROM projects WHERE id='p'),
               (SELECT COUNT(*) FROM json_each(
                  (SELECT start_node_ids FROM project_schedules WHERE id='s2')
                ))",
                [&tree_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("reset state");
        assert_eq!(reset, (3, 0, 0));
    }
}

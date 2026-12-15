use std::fs;
use std::path::Path;

use rusqlite::{Connection, OpenFlags};

use super::{private_output, reference, PACKAGE_SCHEMA_VERSION};

fn open_source(source: &Path) -> Result<Connection, String> {
    let db = Connection::open_with_flags(source, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| format!("无法读取待备份的主本：{error}"))?;
    db.busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|error| format!("无法设置备份等待时间：{error}"))?;
    Ok(db)
}

fn vacuum_into(db: &Connection, destination: &Path) -> Result<(), String> {
    // Includes committed WAL content; copying the main file alone does not.
    db.execute("VACUUM INTO ?1", [destination.to_string_lossy().as_ref()])
        .map_err(|error| format!("无法创建一致的主本备份：{error}"))?;
    Ok(())
}

pub(super) fn consistent_database_copy(source: &Path, destination: &Path) -> Result<(), String> {
    vacuum_into(&open_source(source)?, destination)
}

// Called with the exclusive startup lock, before SQL preload runs migrations.
pub(super) fn before_migration(database: &Path) -> Result<(), String> {
    if !database
        .try_exists()
        .map_err(|e| format!("无法检查迁移前的主本：{e}"))?
    {
        return Ok(());
    }
    let db = open_source(database)?;
    let current: u64 = db
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(|e| format!("无法读取迁移前的 schema 版本：{e}"))?;
    if current > PACKAGE_SCHEMA_VERSION {
        return Err(format!(
            "主本 schema v{current} 高于当前支持的 v{PACKAGE_SCHEMA_VERSION}。"
        ));
    }

    // Keep historical checkpoint names; v12 did not introduce a checkpoint.
    for target in [3, 9, 10, 11]
        .into_iter()
        .chain(13..=PACKAGE_SCHEMA_VERSION)
    {
        if current >= target {
            continue;
        }
        let backup = database.with_file_name(format!("personal-schedule-os.pre-v{target}.sqlite3"));
        match fs::symlink_metadata(&backup) {
            Ok(m) if m.is_file() && m.len() > 0 && !private_output::is_link_or_reparse(&m) => {
                continue
            }
            Ok(_) => {
                return Err(format!(
                    "v{target} 迁移前安全副本无效，请先另存并检查该文件。"
                ))
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("无法检查 v{target} 迁移前安全副本：{e}")),
        }
        // A failed VACUUM must never leave a partial file under a checkpoint name.
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let pending =
            backup.with_extension(format!("{}-{nonce}.pending.sqlite3", std::process::id()));
        fs::File::create_new(&pending)
            .map_err(|e| format!("无法创建 v{target} 安全副本暂存：{e}"))?;
        let result = vacuum_into(&db, &pending).and_then(|_| {
            // Publish without ever replacing a checkpoint created in the meantime.
            fs::hard_link(&pending, &backup)
                .map_err(|e| format!("无法保存 v{target} 迁移前安全副本，已停止升级。请检查是否已有同名文件，以及数据目录是否可写并支持硬链接：{e}"))
        });
        let cleanup = fs::remove_file(&pending);
        result?;
        cleanup.map_err(|e| format!("无法清理 v{target} 安全副本暂存：{e}"))?;
    }
    Ok(())
}

// These settings and idempotency receipts belong to a single installation.
// Strip them on export and again when importing older packages or raw SQLite.
pub(super) fn clear_local_dot_state(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch(
        "DELETE FROM dot_binding;
         DELETE FROM dot_reference_receipts;
         DELETE FROM app_settings WHERE key IN ('dot_workspace_read','dot_workspace_write');",
    )
}

pub(super) fn prepare_portable_copy(config: &Path, copy: &Path) -> Result<(), String> {
    let error = |e| format!("无法清理数据包中的本机设置：{e}");
    let mut db =
        Connection::open_with_flags(copy, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(error)?;
    // Also erase removed content in SQLite pages, not just the visible rows.
    db.pragma_update(None, "secure_delete", true)
        .map_err(error)?;
    let tx = db.transaction().map_err(error)?;
    reference::prepare_export(config, &tx)?;
    tx.execute(
        "UPDATE planning_state SET exchange_directory=NULL, last_exported_revision=-1
         WHERE singleton=1",
        [],
    )
    .map_err(error)?;
    clear_local_dot_state(&tx).map_err(error)?;
    tx.commit().map_err(error)
}

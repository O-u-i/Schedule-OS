use super::*;
use serde_json::{json, Value};
use sqlx::SqlitePool;

const DATE: &str = "2026-01-05";
const TEMPLATE: &str = r#"{"legacy":"{\"wake\":510}","blocks":"[{\"id\":\"walk\",\"title\":\"Synthetic weekly walk\",\"days\":[1,4],\"start\":480,\"end\":510,\"parked\":false}]"}"#;

fn fixture_dir(label: &str) -> PathBuf {
    use std::sync::atomic::{AtomicUsize, Ordering};
    static SEQUENCE: AtomicUsize = AtomicUsize::new(0);
    let sequence = SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/test-artifacts")
        .join(format!("backup-{label}-{}-{nonce}-{sequence}", std::process::id()));
    fs::create_dir_all(&path).unwrap();
    path
}

async fn create_workspace(config: &Path, version: u64) -> SqlitePool {
    let pool = SqlitePoolOptions::new()
        .connect_with(sqlite_options(&config.join(DATABASE_FILE)).create_if_missing(true))
        .await.unwrap();
    restore_migrator(version).run(&pool).await.unwrap();
    pool
}

#[test]
fn migration_does_not_duplicate_an_up_to_date_database() {
    let config = fixture_dir("current");
    let source = config.join(DATABASE_FILE);
    let db = Connection::open(&source).unwrap();
    db.pragma_update(None, "user_version", PACKAGE_SCHEMA_VERSION).unwrap();
    backup::before_migration(&source).unwrap();
    assert_eq!(fs::read_dir(config).unwrap().count(), 1);
}

#[test]
fn migration_keeps_committed_wal_records_and_never_overwrites_checkpoints() {
    let config = fixture_dir("wal");
    let source = config.join(DATABASE_FILE);
    backup::before_migration(&source).expect("new installation");
    assert!(!source.exists());
    let live = Connection::open(&source).unwrap();
    live.execute_batch(
        "PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; PRAGMA user_version=2;
         CREATE TABLE marker(value TEXT); INSERT INTO marker VALUES('wal-committed');",
    ).unwrap();
    backup::before_migration(&source).unwrap();
    live.execute("UPDATE marker SET value='newer'", []).unwrap();
    backup::before_migration(&source).unwrap();
    for version in [3, 9, 10, 11, 13, 14, 15, 16] {
        let path = config.join(format!("personal-schedule-os.pre-v{version}.sqlite3"));
        let copy = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
        let marker: String = copy.query_row("SELECT value FROM marker", [], |row| row.get(0)).unwrap();
        assert_eq!(marker, "wal-committed");
        let version: i64 = copy.query_row("PRAGMA user_version", [], |row| row.get(0)).unwrap();
        assert_eq!(version, 2);
    }
    let original: String = live.query_row("SELECT value FROM marker", [], |row| row.get(0)).unwrap();
    assert_eq!(original, "newer");
}

#[test]
fn migration_only_checkpoints_pending_versions_and_rejects_invalid_targets() {
    let config = fixture_dir("v12");
    let source = config.join(DATABASE_FILE);
    let db = Connection::open(&source).unwrap();
    db.pragma_update(None, "user_version", 12).unwrap();
    fs::create_dir(config.join("personal-schedule-os.pre-v14.sqlite3")).unwrap();
    assert!(backup::before_migration(&source).unwrap_err().contains("v14"));
    assert!(!config.join("personal-schedule-os.pre-v11.sqlite3").exists());
    let v13 = config.join("personal-schedule-os.pre-v13.sqlite3");
    let copy = Connection::open_with_flags(v13, OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
    assert_eq!(copy.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0)).unwrap(), 12);
    assert_eq!(db.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0)).unwrap(), 12);
    db.pragma_update(None, "user_version", PACKAGE_SCHEMA_VERSION + 1).unwrap();
    assert!(backup::before_migration(&source).unwrap_err().contains("高于"));
}

fn seed_reference(config: &Path) -> String {
    let index = config.join("index.md");
    fs::write(&index, "- [[topic.md]]\n").unwrap();
    fs::write(config.join("topic.md"), "# Synthetic topic {#topic}\n\n## Synthetic project {#project}\n\n### Synthetic stage {#stage}\n\n- Preserve this reference action\n").unwrap();
    reference::bind_for_test(config, &index).unwrap();
    let db = Connection::open(config.join(DATABASE_FILE)).unwrap();
    let state: String = db.query_row("SELECT state_json FROM reference_state", [], |row| row.get(0)).unwrap();
    let state: Value = serde_json::from_str(&state).unwrap();
    let outline = &state["document"];
    let schedule = json!({
        "version": 1, "outline_version": outline["version"],
        "generated_at": "2026-01-01T00:00:00Z", "outline": outline,
        "items": [{"id":"ref-date","theme_id":"topic","project_id":"project","stage_id":"stage","start":DATE,"end":null}],
        "focus": ["ref-date"]
    });
    fs::write(config.join("reference-schedule.json"), schedule.to_string()).unwrap();
    state["source_id"].as_str().unwrap().into()
}

#[test]
fn zip_round_trip_reconnects_to_projects_calendar_weekly_template_and_reference() {
    tauri::async_runtime::block_on(async {
        let source = fixture_dir("source");
        let target = fixture_dir("target");
        let source_pool = create_workspace(&source, PACKAGE_SCHEMA_VERSION).await;
        let db = Connection::open(source.join(DATABASE_FILE)).unwrap();
        db.execute_batch(
            "INSERT INTO projects(id,name,created_at,updated_at)
             VALUES ('p','Synthetic project','2026-01-01','2026-01-01');
             UPDATE work_trees SET viewport_x=240, zoom=1.25 WHERE project_id='p';
             INSERT INTO work_nodes(id,tree_id,title,position_x,position_y,created_at,updated_at)
               SELECT 'n',id,'Synthetic node',123,456,'2026-01-01','2026-01-01' FROM work_trees WHERE project_id='p';
             INSERT INTO project_schedules(id,project_id,scheduled_date,start_progress,target_progress,created_at,updated_at)
             VALUES ('s','p','2026-01-05',0,50,'2026-01-01','2026-01-01');
             INSERT INTO agenda_items(id,title,scheduled_date,duration_minutes,status,created_at,updated_at)
             VALUES ('a','Synthetic one-time event','2026-01-05',90,'scheduled','2026-01-01','2026-01-01');
             INSERT INTO routine_checkins VALUES ('2026-01-05','2026-01-05T06:00:00Z');
             INSERT INTO app_settings(key,value,updated_at) VALUES
               ('dot_workspace_read','true','2026-01-01'),('dot_workspace_write','true','2026-01-01');
             INSERT INTO dot_binding VALUES (1,'p','a',1);
             INSERT INTO dot_reference_receipts VALUES ('synthetic-local-request','{}','{}');"
        ).unwrap();
        db.execute("INSERT INTO app_settings(key,value,updated_at) VALUES (?1,?2,'2026-01-01')",
            [WEEKLY_TEMPLATE_KEY, TEMPLATE]).unwrap();
        db.execute("UPDATE planning_state SET exchange_directory='synthetic-source-exchange'", []).unwrap();
        let (master_id, revision): (String, i64) = db.query_row(
            "SELECT master_id,revision FROM planning_state", [], |row| Ok((row.get(0)?, row.get(1)?)),
        ).unwrap();
        drop(db);
        let source_id = seed_reference(&source);
        let ui_state = json!({"worktree-collapsed-folder-ids":["folder-a"]});
        let package = source.join("synthetic.zip");
        export_package(&source, &package, &ui_state.to_string(), "2026-01-01T00:00:00Z").unwrap();
        let source_unchanged: (i64, String, i64, i64, i64) = sqlx::query_as(
            "SELECT revision,exchange_directory,(SELECT allow_write FROM dot_binding),
             (SELECT count(*) FROM dot_reference_receipts),
             (SELECT count(*) FROM app_settings WHERE key IN ('dot_workspace_read','dot_workspace_write'))
             FROM planning_state"
        ).fetch_one(&source_pool).await.unwrap();
        assert_eq!(source_unchanged, (revision, "synthetic-source-exchange".into(), 1, 1, 2));
        source_pool.close().await;

        let instances = DbInstances::default();
        let old_pool = create_workspace(&target, PACKAGE_SCHEMA_VERSION).await;
        instances.0.write().await.insert(DATABASE_URL.into(), DbPool::Sqlite(old_pool.clone()));
        let ui = extract_data_package(&package, &target.join(STAGED_RESTORE_FILE)).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&ui).unwrap(), ui_state);
        // Inspect the portable file itself, not just the database after restore resets local state.
        let staged = target.join(STAGED_RESTORE_FILE);
        let bytes = fs::read(&staged).unwrap();
        for marker in ["synthetic-source-exchange", "synthetic-local-request", "dot_workspace_read",
                       "dot_workspace_write", source.file_name().unwrap().to_str().unwrap()] {
            assert!(!bytes.windows(marker.len()).any(|part| part == marker.as_bytes()), "exported: {marker}");
        }
        let portable = Connection::open_with_flags(&staged, OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
        assert_eq!(portable.query_row("SELECT count(*) FROM dot_binding", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
        drop(portable);
        restore_into_pool(&target, &instances).await.unwrap();
        assert!(old_pool.is_closed());
        let pools = instances.0.read().await;
        let DbPool::Sqlite(pool) = &pools[DATABASE_URL];
        let project: (String, Option<String>, f64, f64, f64) = sqlx::query_as(
            "SELECT p.name,p.archived_at,t.viewport_x,t.zoom,n.position_x FROM projects p
             JOIN work_trees t ON t.project_id=p.id JOIN work_nodes n ON n.tree_id=t.id WHERE p.id='p'",
        ).fetch_one(pool).await.unwrap();
        assert_eq!(project, ("Synthetic project".into(), None, 240.0, 1.25, 123.0));
        let (schedule_date,): (String,) = sqlx::query_as("SELECT scheduled_date FROM project_schedules WHERE id='s'")
            .fetch_one(pool).await.unwrap();
        assert_eq!(schedule_date, DATE);
        let agenda: (String, Option<i64>, i64) = sqlx::query_as(
            "SELECT scheduled_date,start_minute,duration_minutes FROM agenda_items WHERE id='a'",
        ).fetch_one(pool).await.unwrap();
        assert_eq!(agenda, (DATE.into(), None, 90));
        let (checkins,): (i64,) = sqlx::query_as("SELECT count(*) FROM routine_checkins WHERE scheduled_date=?").bind(DATE)
            .fetch_one(pool).await.unwrap();
        assert_eq!(checkins, 1);
        let (weekly,): (String,) = sqlx::query_as("SELECT value FROM app_settings WHERE key=?").bind(WEEKLY_TEMPLATE_KEY)
            .fetch_one(pool).await.unwrap();
        assert_eq!(weekly, TEMPLATE);
        let (reference_json,): (String,) = sqlx::query_as("SELECT state_json FROM reference_state")
            .fetch_one(pool).await.unwrap();
        let restored: Value = serde_json::from_str(&reference_json).unwrap();
        assert_eq!(restored["source"], Value::Null);
        assert_eq!(restored["source_id"], source_id);
        assert_eq!(restored["document"]["themes"][0]["title"], "Synthetic topic");
        assert_eq!(restored["schedule"]["items"][0]["start"], DATE);
        assert_eq!(restored["schedule"]["focus"], json!(["ref-date"]));
        assert!(reference::live_titles(&target).unwrap().is_empty());
        let (restored_master, exchange_directory): (String, Option<String>) =
            sqlx::query_as("SELECT master_id,exchange_directory FROM planning_state").fetch_one(pool).await.unwrap();
        assert_ne!(restored_master, master_id);
        let (restored_revision,): (i64,) = sqlx::query_as("SELECT revision FROM planning_state")
            .fetch_one(pool).await.unwrap();
        assert_eq!(restored_revision, revision + 1, "the binding delete trigger fires exactly once");
        assert_eq!(exchange_directory, None);
        let (permissions,): (i64,) = sqlx::query_as("SELECT count(*) FROM app_settings WHERE key='dot_workspace_read'")
            .fetch_one(pool).await.unwrap();
        assert_eq!(permissions, 0);
        assert_eq!(sqlx::query("UPDATE projects SET name='Synthetic save after restore' WHERE id='p'")
            .execute(pool).await.unwrap().rows_affected(), 1);
    });
}

#[test]
fn restore_refuses_orphan_records_before_retiring_the_open_pool() {
    assert_restore_refused(
        "PRAGMA foreign_keys=OFF;
         INSERT INTO projects(id,name,created_at,updated_at,goal_id)
         VALUES('orphan','Synthetic project','2026-01-01','2026-01-01','missing-goal')",
        "外键",
    );
}

#[test]
fn restore_refuses_a_missing_master_before_retiring_the_open_pool() {
    assert_restore_refused("DELETE FROM planning_state", "主本");
}

fn assert_restore_refused(damage: &str, reason: &str) {
    tauri::async_runtime::block_on(async {
        let target = fixture_dir("invalid");
        let current = create_workspace(&target, PACKAGE_SCHEMA_VERSION).await;
        let instances = DbInstances::default();
        instances.0.write().await.insert(DATABASE_URL.into(), DbPool::Sqlite(current.clone()));
        let staged = target.join(STAGED_RESTORE_FILE);
        consistent_database_copy(&target.join(DATABASE_FILE), &staged).unwrap();
        let candidate = Connection::open(&staged).unwrap();
        candidate.execute_batch(damage).unwrap();
        let integrity: String = candidate.query_row("PRAGMA integrity_check", [], |row| row.get(0)).unwrap();
        assert_eq!(integrity, "ok", "SQLite integrity alone cannot detect this case");
        drop(candidate);

        let error = restore_into_pool(&target, &instances).await.unwrap_err();
        assert!(error.contains(reason), "{error}");
        assert!(!current.is_closed());
        assert!(!target.join(PRE_RESTORE_FILE).exists());
        let (masters, projects): (i64, i64) = sqlx::query_as(
            "SELECT count(*), (SELECT count(*) FROM projects) FROM planning_state",
        ).fetch_one(&current).await.unwrap();
        assert_eq!((masters, projects), (1, 0));
        current.close().await;
    });
}

#[test]
fn legacy_database_migrates_before_replacing_the_open_pool() {
    for version in [1, 10, 14] {
        check_legacy_restore(version);
    }
}

fn check_legacy_restore(source_version: u64) {
    tauri::async_runtime::block_on(async {
        let source = fixture_dir("legacy");
        let target = fixture_dir("upgrade");
        let legacy = create_workspace(&source, source_version).await;
        sqlx::query("INSERT INTO projects(id,name,created_at,updated_at) VALUES ('old','Synthetic old project','2026-01-01','2026-01-01')")
            .execute(&legacy).await.unwrap();
        legacy.close().await;
        let instances = DbInstances::default();
        let current = create_workspace(&target, PACKAGE_SCHEMA_VERSION).await;
        sqlx::query("INSERT INTO app_settings(key,value,updated_at) VALUES (?,?,?)")
            .bind(WEEKLY_TEMPLATE_KEY).bind(TEMPLATE).bind(DATE).execute(&current).await.unwrap();
        let reference_id = seed_reference(&target);
        instances.0.write().await.insert(DATABASE_URL.into(), DbPool::Sqlite(current.clone()));

        let staged = target.join(STAGED_RESTORE_FILE);
        fs::copy(source.join(DATABASE_FILE), &staged).unwrap();
        let invalid = Connection::open(&staged).unwrap();
        invalid.execute("UPDATE _sqlx_migrations SET checksum=x'00' WHERE version=?1", [source_version]).unwrap();
        drop(invalid);
        let error = restore_into_pool(&target, &instances).await.unwrap_err();
        assert!(error.contains("无法升级"));
        assert!(!current.is_closed());
        let (projects,): (i64,) = sqlx::query_as("SELECT count(*) FROM projects")
            .fetch_one(&current).await.unwrap();
        assert_eq!(projects, 0);

        fs::copy(source.join(DATABASE_FILE), &staged).unwrap();
        restore_into_pool(&target, &instances).await.unwrap();
        assert!(current.is_closed());
        let pools = instances.0.read().await;
        let DbPool::Sqlite(pool) = &pools[DATABASE_URL];
        let (project,): (String,) = sqlx::query_as("SELECT name FROM projects WHERE id='old'").fetch_one(pool).await.unwrap();
        let (version,): (u64,) = sqlx::query_as("PRAGMA user_version").fetch_one(pool).await.unwrap();
        let (weekly,): (String,) = sqlx::query_as("SELECT value FROM app_settings WHERE key=?").bind(WEEKLY_TEMPLATE_KEY)
            .fetch_one(pool).await.unwrap();
        assert_eq!(version, PACKAGE_SCHEMA_VERSION);
        assert_eq!(project, "Synthetic old project");
        assert_eq!(weekly, TEMPLATE);
        let (reference_json,): (String,) = sqlx::query_as("SELECT state_json FROM reference_state").fetch_one(pool).await.unwrap();
        let reference: Value = serde_json::from_str(&reference_json).unwrap();
        assert_eq!(reference["source_id"], reference_id);
        assert!(reference["source"].is_string());
        assert!(target.join(PRE_RESTORE_FILE).is_file());
    });
}

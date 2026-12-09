use super::*;
use serde_json::{json, Value};
use sqlx::SqlitePool;

const DATE: &str = "2026-01-05";
const TEMPLATE: &str = r#"{"legacy":"{\"wake\":510}","blocks":"[{\"id\":\"walk\",\"title\":\"Synthetic weekly walk\",\"days\":[1,4],\"start\":480,\"end\":510,\"parked\":false}]"}"#;

fn fixture_dir(label: &str) -> PathBuf {
    let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/test-artifacts")
        .join(format!("backup-{label}-{}-{nonce}", std::process::id()));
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
             INSERT INTO app_settings(key,value,updated_at) VALUES ('dot_workspace_read','true','2026-01-01');"
        ).unwrap();
        db.execute("INSERT INTO app_settings(key,value,updated_at) VALUES (?1,?2,'2026-01-01')",
            [WEEKLY_TEMPLATE_KEY, TEMPLATE]).unwrap();
        db.execute("UPDATE planning_state SET exchange_directory='synthetic-source-exchange'", []).unwrap();
        let master_id: String = db.query_row("SELECT master_id FROM planning_state", [], |row| row.get(0)).unwrap();
        drop(db);
        let source_id = seed_reference(&source);
        let ui_state = json!({"worktree-collapsed-folder-ids":["folder-a"]});
        let package = source.join("synthetic.zip");
        export_package(&source, &package, &ui_state.to_string(), "2026-01-01T00:00:00Z").unwrap();
        source_pool.close().await;

        let instances = DbInstances::default();
        let old_pool = create_workspace(&target, PACKAGE_SCHEMA_VERSION).await;
        instances.0.write().await.insert(DATABASE_URL.into(), DbPool::Sqlite(old_pool.clone()));
        let ui = extract_data_package(&package, &target.join(STAGED_RESTORE_FILE)).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&ui).unwrap(), ui_state);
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
        assert_eq!(exchange_directory, None);
        let (permissions,): (i64,) = sqlx::query_as("SELECT count(*) FROM app_settings WHERE key='dot_workspace_read'")
            .fetch_one(pool).await.unwrap();
        assert_eq!(permissions, 0);
        assert_eq!(sqlx::query("UPDATE projects SET name='Synthetic save after restore' WHERE id='p'")
            .execute(pool).await.unwrap().rows_affected(), 1);
    });
}

#[test]
fn legacy_database_migrates_before_replacing_the_open_pool() {
    tauri::async_runtime::block_on(async {
        let source = fixture_dir("legacy");
        let target = fixture_dir("upgrade");
        let legacy = create_workspace(&source, 14).await;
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
        invalid.execute("UPDATE _sqlx_migrations SET checksum=x'00' WHERE version=14", []).unwrap();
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

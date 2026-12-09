use super::*;

fn workspace_cli_fixture() -> PathBuf {
    let serial = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
    let config = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/test-artifacts")
        .join(format!("dot-workspace-{}-{serial}", std::process::id()));
    fs::create_dir_all(&config).unwrap();
    let db = dot_database();
    db.execute_batch(
        "INSERT INTO project_folders(id,name,created_at,updated_at) VALUES('folder-a','Synthetic folder','now','now');
         INSERT INTO project_folder_members(folder_id,project_id,created_at,updated_at) VALUES('folder-a','p','now','now');
         INSERT INTO app_settings(key,value,updated_at) VALUES('dot_workspace_read','true','now');
         UPDATE work_nodes SET planned_start='2030-01-19',
            metadata='{\"appointment_start_minute\":540}' WHERE id='n';
         UPDATE agenda_items SET start_minute=510,end_minute=600 WHERE id='other-exam';
         INSERT INTO agenda_items(id,title,created_at,updated_at) VALUES('pending','Synthetic pending','now','now');"
    ).unwrap();
    db.execute("VACUUM INTO ?1", [config.join(crate::DATABASE_FILE).to_string_lossy().as_ref()]).unwrap();
    config
}

#[test]
fn dot_settings_expose_only_top_level_sources_and_keep_read_and_write_opt_in() {
    let config = workspace_cli_fixture();
    let db = open_db(&config.join(crate::DATABASE_FILE), false).unwrap();
    db.execute("DELETE FROM app_settings WHERE key='dot_workspace_read'", []).unwrap();
    fs::write(config.join("index.md"), "- [[topic.md]]\n").unwrap();
    fs::write(config.join("topic.md"), "# Synthetic topic {#topic}\n\n## Child project {#child}\n").unwrap();
    crate::reference::bind_for_test(&config, &config.join("index.md")).unwrap();
    let settings = |request| dot::settings_at(&config, request);
    let args = ["workspace".into()];
    let read = || dot::cli(&config, "--dot-read", &args);
    let initial = settings(dot::SettingsRequest::List).unwrap();
    assert_eq!(initial["scopes"], json!([
        {"id":"reference:topic","kind":"reference","title":"Synthetic topic"},
        {"id":"folder:folder-a","kind":"folder","title":"Synthetic folder"}
    ]));
    assert_eq!(initial["workspace_read"], false);
    assert_eq!(initial["workspace_write"], false);
    assert!(read().is_err());
    assert!(settings(dot::SettingsRequest::SetWorkspace { read: true, write: true }).is_err());
    settings(dot::SettingsRequest::SetWorkspace { read: true, write: false }).unwrap();
    assert_eq!(read().unwrap()["write_enabled"], false);
    settings(dot::SettingsRequest::SetWorkspace { read: true, write: true }).unwrap();
    assert_eq!(read().unwrap()["write_enabled"], true);
    settings(dot::SettingsRequest::SetWorkspace { read: false, write: false }).unwrap();
    assert!(read().is_err());
    let reenabled = settings(dot::SettingsRequest::SetWorkspace { read: true, write: false }).unwrap();
    assert_eq!(reenabled["workspace_write"], false);
    settings(dot::SettingsRequest::SetWorkspace { read: true, write: true }).unwrap();
    drop(db);
    fs::copy(config.join(crate::DATABASE_FILE), config.join(crate::STAGED_RESTORE_FILE)).unwrap();
    crate::replace_from_staged(&config).unwrap();
    let restored = settings(dot::SettingsRequest::List).unwrap();
    assert_eq!(restored["workspace_read"], false);
    assert_eq!(restored["workspace_write"], false);
    assert!(read().is_err());
}

#[test]
fn dot_workspace_starts_with_the_live_calendar_and_drills_into_both_top_level_sources() {
    let config = workspace_cli_fixture();
    fs::write(config.join("index.md"), "- [[topic.md]]\n").unwrap();
    fs::write(config.join("topic.md"), "# Synthetic topic {#topic}\n\n## Synthetic reference project {#child}\n\n### Synthetic reference stage {#stage}\n\n- Synthetic stage action\n").unwrap();
    crate::reference::bind_for_test(&config, &config.join("index.md")).unwrap();
    let read = || dot::cli(&config, "--dot-read", &["workspace", "2030-01-19", "2030-01-20"].map(str::to_owned)).unwrap();
    let first = read();
    assert_eq!(first["timezone"], "Asia/Singapore");
    assert_eq!(first["calendar"]["days"][0]["agenda"][0]["id"], "other-exam");
    assert_eq!(first["calendar"]["days"][1]["agenda"][0]["start_minute"], Value::Null);
    assert_eq!(first["calendar"]["pending"][0]["id"], "pending");
    assert_eq!(first["calendar"]["conflicts"][0]["state"], "overlap");
    assert_eq!(first["sources"].as_array().unwrap().len(), 2);
    assert_eq!(first["sources"][0]["id"], "reference:topic");
    assert_eq!(first["sources"][1]["id"], "folder:folder-a");
    assert_eq!(first["reference"]["themes"][0]["projects"][0]["stages"][0]["actions"], json!(["Synthetic stage action"]));
    assert_eq!(first["workspace"]["nodes"][0]["project_id"], "p");
    assert!(first["workspace"]["projects"].as_array().unwrap().iter().any(|project| project["id"] == "other"));
    assert!(!first.to_string().contains("PRIVATE_SCHEDULE_NOTE"));
    // Refresh from the configured source even when ScheduleOS has not been reopened.
    fs::write(config.join("topic.md"), "# Changed source {#topic}\n").unwrap();
    assert_eq!(read()["sources"][0]["title"], "Changed source");
    fs::write(config.join("reference-schedule.json"), "{invalid").unwrap();
    let partial = read();
    assert_eq!(partial["reference_schedule_unavailable"], true);
    assert_eq!(partial["sources"][0]["title"], "Changed source");
    assert_eq!(partial["calendar"]["days"][0]["agenda"][0]["id"], "other-exam");
}

#[test]
fn dot_workspace_agenda_writes_are_opt_in_idempotent_and_refuse_a_newly_occupied_gap() {
    let config = workspace_cli_fixture();
    let start = (chrono::Utc::now().date_naive() + chrono::Duration::days(3)).to_string();
    let read = || dot::cli(&config, "--dot-read", &["workspace".into(),start.clone(),start.clone()]).unwrap();
    let write = |data: Value| dot::cli(&config, "--dot-add-agenda", &["workspace".into(),data.to_string()]);
    let first = read();
    let mut request = json!({
        "master_id":first["master_id"],"base_revision":first["revision"],"request_id":"synthetic-open",
        "title":"Synthetic temporary appointment","date":start,"start_minute":null,"duration_minutes":null
    });
    assert!(write(request.clone()).unwrap_err().contains("未开启"));
    let db = open_db(&config.join(crate::DATABASE_FILE), false).unwrap();
    db.execute_batch("INSERT INTO app_settings(key,value,updated_at) VALUES('dot_workspace_write','true','now');").unwrap();
    let fresh = read();
    assert!(fresh["calendar"]["days"][0]["blank"].as_bool().unwrap());
    request["base_revision"] = fresh["revision"].clone();
    let added = write(request.clone()).unwrap();
    let replay = write(request.clone()).unwrap();
    assert_eq!(added["id"], replay["id"]);
    assert_eq!(replay["already_applied"], true);
    assert_eq!(read()["calendar"]["days"][0]["agenda"].as_array().unwrap().len(), 1);
    assert!(read()["calendar"]["days"][0]["agenda"][0]["start_minute"].is_null());
    request["request_id"] = json!("synthetic-stale");
    assert!(write(request.clone()).unwrap_err().contains("修订"));
    request["base_revision"] = read()["revision"].clone();
    request["plan"] = json!({"source":"workspace","id":"n"});
    assert!(write(request).unwrap_err().contains("不再空白"));
    assert_eq!(read()["calendar"]["days"][0]["agenda"].as_array().unwrap().len(), 1);
}

#[test]
fn dot_can_fill_a_calendar_gap_from_an_exact_plan_without_reporting_its_own_event_as_a_conflict() {
    let config = workspace_cli_fixture();
    let date = (chrono::Utc::now().date_naive() + chrono::Duration::days(3)).to_string();
    let db = open_db(&config.join(crate::DATABASE_FILE), false).unwrap();
    db.execute("UPDATE work_nodes SET planned_start=?1 WHERE id='n'", [&date]).unwrap();
    dot::settings_at(&config, dot::SettingsRequest::SetWorkspace { read: true, write: true }).unwrap();
    let read = || dot::cli(&config, "--dot-read", &["workspace".into(), date.clone(), date.clone()]).unwrap();
    let before = read();
    assert_eq!(before["calendar"]["gap_candidates"][0]["id"], "n");
    let proposed = json!({
        "master_id":before["master_id"],"base_revision":before["revision"],"request_id":"fill-from-plan",
        "title":"Synthetic action","date":date,"start_minute":540,"duration_minutes":null,
        "plan":{"source":"workspace","id":"n"}
    });
    let write = |payload: Value| dot::cli(&config, "--dot-add-agenda", &["workspace".into(), payload.to_string()]);
    let mut changed = proposed.clone();
    changed["start_minute"] = json!(600);
    assert!(write(changed).unwrap_err().contains("不一致"));
    let receipt = write(proposed).unwrap();
    let after = read();
    assert_eq!(after["calendar"]["days"][0]["agenda"][0]["id"], receipt["id"]);
    assert_eq!(after["calendar"]["gap_candidates"], json!([]));
    assert_eq!(after["calendar"]["conflicts"], json!([]));
}

fn dot_database() -> Connection {
    let db = database();
    for migration in [
        include_str!("../../migrations/0013_temporary_agenda.sql"),
        include_str!("../../migrations/0014_agenda_duration.sql"),
        include_str!("../../migrations/0015_dot_pilot.sql"),
        include_str!("../../migrations/0016_portable_reference.sql"),
    ] {
        db.execute_batch(migration).unwrap();
    }
    db.execute_batch(
        "INSERT INTO projects(id,name,description,created_at,updated_at) VALUES
           ('p','Synthetic Prep','PRIVATE_PROJECT_NOTE','now','now'),('other','PRIVATE_OTHER','', 'now','now');
         INSERT INTO work_nodes(id,tree_id,title,description,position_x,position_y,created_at,updated_at)
           SELECT 'n',id,'Synthetic action','PRIVATE_NODE_NOTE',0,0,'now','now' FROM work_trees WHERE project_id='p';
         INSERT INTO work_nodes(id,tree_id,title,description,position_x,position_y,created_at,updated_at)
           SELECT 'other-node',id,'PRIVATE_OTHER_NODE','',0,0,'now','now' FROM work_trees WHERE project_id='other';
         INSERT INTO work_nodes(id,tree_id,title,status,include_in_progress,position_x,position_y,created_at,updated_at)
           SELECT 'note',id,'PRIVATE_NOTE_TITLE','skipped',0,0,0,'now','now' FROM work_trees WHERE project_id='p';
         INSERT INTO work_nodes(id,tree_id,title,status,position_x,position_y,created_at,updated_at)
           SELECT 'skipped',id,'Synthetic skipped action','skipped',0,0,'now','now' FROM work_trees WHERE project_id='p';
         INSERT INTO project_schedules(id,project_id,scheduled_date,start_progress,target_progress,note,target_node_ids,created_at,updated_at)
           VALUES ('slot','p','2030-01-11',0,10,'PRIVATE_SCHEDULE_NOTE','[\"n\",\"note\"]','now','now'),
                  ('other-slot','other','2030-01-10',0,10,'PRIVATE_OTHER_SCHEDULE','[]','now','now');
         INSERT INTO agenda_items(id,title,scheduled_date,status,created_at,updated_at) VALUES
           ('exam','Synthetic exam','2030-01-20','scheduled','now','now'),
           ('other-exam','Synthetic exam','2030-01-19','scheduled','now','now');
         INSERT INTO dot_binding VALUES(1,'p','exam',0);",
    ).unwrap();
    db
}

#[test]
fn dot_reads_the_bound_live_exam_without_private_fields_or_inferred_time() {
    let mut db = dot_database();
    let first = dot::read_ielts(&mut db).expect("fresh scoped master read");
    assert_eq!(first["exam"]["scheduled_date"], "2030-01-20");
    assert_eq!(first["timezone"], "Asia/Shanghai");
    assert!(first["queried_at"].as_str().unwrap().ends_with("+08:00"));
    assert!(first["exam"]["start_minute"].is_null());
    assert!(first["exam"]["end_minute"].is_null());
    assert_eq!(first["schedules"].as_array().unwrap().len(), 1);
    assert_eq!(first["schedules"][0]["node_ids"], json!(["n"]));
    assert!(!first.to_string().contains("PRIVATE_"));
    db.execute_batch("UPDATE agenda_items SET title='Synthetic rename',scheduled_date='2030-01-22' WHERE id='exam';").unwrap();
    let changed = dot::read_ielts(&mut db).unwrap();
    assert_eq!(changed["exam"]["title"], "Synthetic rename");
    assert_eq!(changed["exam"]["scheduled_date"], "2030-01-22");
    assert!(changed["revision"].as_i64() > first["revision"].as_i64());
    db.execute_batch("UPDATE agenda_items SET status='cancelled' WHERE id='exam';").unwrap();
    assert_eq!(dot::read_ielts(&mut db).unwrap()["exam"]["status"], "cancelled");
    db.execute_batch("DELETE FROM agenda_items WHERE id='exam';").unwrap();
    assert!(dot::read_ielts(&mut db).unwrap_err().contains("重新绑定"));
}

#[test]
fn dot_write_is_opt_in_and_revision_bound_with_an_exact_replay_receipt() {
    let mut db = dot_database();
    db.execute_batch("UPDATE work_nodes SET planned_start='2030-01-10',deadline='2030-01-18' WHERE id='n'").unwrap();
    let before = dot::read_ielts(&mut db).unwrap();
    let args = |read: &Value, node: &str, date: &str| -> Vec<String> {
        vec![
            node.to_owned(),
            date.to_owned(),
            read["master_id"].as_str().unwrap().to_owned(),
            read["revision"].to_string(),
            "synthetic-request-a".to_owned(),
        ]
    };
    let write = |db: &mut Connection, args: Vec<String>| dot::set_reference(db, &args);
    assert!(write(&mut db, args(&before, "n", "2030-01-16")).is_err());
    db.execute_batch("UPDATE dot_binding SET allow_write=1; UPDATE agenda_items SET title='New exam title' WHERE id='exam';").unwrap();
    assert!(write(&mut db, args(&before, "n", "2030-01-16")).is_err());
    let fresh = dot::read_ielts(&mut db).unwrap();
    assert!(write(&mut db, args(&fresh, "missing", "2030-01-16")).is_err());
    assert!(write(&mut db, args(&fresh, "other-node", "2030-01-16")).is_err());
    assert!(write(&mut db, args(&fresh, "skipped", "2030-01-16")).is_err());
    assert!(write(&mut db, args(&fresh, "n", "2030-02-30")).is_err());
    let mut wrong_master = args(&fresh, "n", "2030-01-16");
    wrong_master[2] = "different-master".into();
    assert!(write(&mut db, wrong_master).unwrap_err().contains("主本 ID"));

    let receipt = write(&mut db, args(&fresh, "n", "2030-01-16")).unwrap();
    assert_eq!(receipt["old_reference_date"], Value::Null);
    assert_eq!(receipt["new_reference_date"], "2030-01-16");
    let saved = dot::read_ielts(&mut db).unwrap();
    assert_eq!(saved["revision"], receipt["revision"]);
    assert_eq!(saved["nodes"][0]["reference_date"], "2030-01-16");
    assert_eq!(saved["nodes"][0]["planned_start"], "2030-01-10");
    assert_eq!(saved["nodes"][0]["deadline"], "2030-01-18");
    assert_eq!(saved["nodes"][0]["status"], "not_started");
    assert_eq!(saved["exam"], fresh["exam"]);
    assert_eq!(saved["schedules"], fresh["schedules"]);

    let replay = write(&mut db, args(&fresh, "n", "2030-01-16")).unwrap();
    assert_eq!(replay["already_applied"], true);
    assert_eq!(replay["revision"], saved["revision"]);
    assert!(write(&mut db, args(&fresh, "n", "2030-01-17")).is_err());
    assert_eq!(dot::read_ielts(&mut db).unwrap()["revision"], saved["revision"]);
    db.execute_batch("UPDATE work_nodes SET status='completed' WHERE id='n'").unwrap();
    let completed = dot::read_ielts(&mut db).unwrap();
    let mut other_request = args(&completed, "n", "2030-01-17");
    other_request[4] = "synthetic-request-b".into();
    assert!(write(&mut db, other_request).is_err());
    assert_eq!(dot::read_ielts(&mut db).unwrap()["nodes"][0]["reference_date"], "2030-01-16");
}

#[test]
fn dot_cli_refuses_maintenance_and_a_restored_copy_requires_binding_again() {
    let serial = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
    let config = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/test-artifacts")
        .join(format!("dot-restore-{}-{serial}", std::process::id()));
    fs::create_dir_all(&config).unwrap();
    let cli_read = || dot::cli(&config, "--dot-read", &["ielts".into()]);
    assert!(cli_read().unwrap_err().contains("不可用"));
    let database = config.join(crate::DATABASE_FILE);
    let staged = config.join(crate::STAGED_RESTORE_FILE);
    dot_database().execute("VACUUM INTO ?1", [database.to_string_lossy().as_ref()]).unwrap();
    let first = cli_read().unwrap();
    {
        let _maintenance = crate::master_lock::try_acquire(&config, true).unwrap();
        assert!(cli_read().unwrap_err().contains("维护"));
        assert!(dot::cli(&config, "--dot-set-reference", &["ielts".into(),"n".into(),"2030-01-16".into(),"master".into(),"1".into(),"synthetic".into()]).is_err());
        assert!(crate::replace_from_staged(&config).unwrap_err().contains("维护"));
    }
    fs::copy(&database, &staged).unwrap();
    assert!(cli_read().unwrap_err().contains("恢复"));
    crate::replace_from_staged(&config).unwrap();
    assert!(cli_read().unwrap_err().contains("尚未绑定"));
    let mut db = open_db(&database, false).unwrap();
    assert_ne!(state(&db).unwrap().0, first["master_id"].as_str().unwrap());
    db.execute("INSERT INTO dot_binding VALUES(1,'p','exam',0)", []).unwrap();
    assert_eq!(dot::read_ielts(&mut db).unwrap()["exam"], first["exam"]);
}

#[test]
fn reference_date_preview_and_save_preserve_execution_and_hard_dates() {
    let mut db = database();
    let (p, c) = package(&db, json!([project_op(), {
        "entity":"node","action":"upsert","id":"reference",
        "data":{"project_id":"p","title":"Synthetic reference","planned_start":"2026-10-21","deadline":"2026-11-30"}
    }]));
    apply_prepared(&mut db, &p, &c, true).unwrap();
    let before = snapshot(&db, Path::new("synthetic-exchange")).unwrap();
    let (mut p, _) = package(&db, json!([{"entity":"node","action":"upsert","id":"reference","data":{"reference_date":"2026-10-28"}}]));
    p.package_id = "synthetic-reference-date".into();
    let c = serde_json::to_string(&p).unwrap();
    validate_package(&p).expect("reference date is a supported reference-only edit");
    let preview = simulate_preview(&mut db, &p, &c, Path::new("synthetic-exchange")).unwrap();
    assert!(preview.risks.is_empty());
    assert_eq!(preview.candidate_snapshot.unwrap()["nodes"][0]["reference_date"], "2026-10-28");
    assert_eq!(snapshot(&db, Path::new("synthetic-exchange")).unwrap()["nodes"], before["nodes"]);
    apply_prepared(&mut db, &p, &c, false).unwrap();
    let saved = snapshot(&db, Path::new("synthetic-exchange")).unwrap();
    assert_eq!(saved["nodes"][0]["reference_date"], "2026-10-28");
    assert_eq!(saved["nodes"][0]["planned_start"], "2026-10-21");
    assert_eq!(saved["nodes"][0]["deadline"], "2026-11-30");
    assert_eq!(saved["nodes"][0]["status"], "not_started");
    assert_eq!(saved["projects"], before["projects"]);
    assert!(saved["nodes"][0]["scheduled_date"].is_null());
    assert!(saved["evidence"].as_array().unwrap().is_empty());
    for value in [json!("2026-02-30"), json!(540), json!(true), json!("2026-1-2")] {
        assert!(parse_package(&serde_json::to_vec(&json!({"protocol_version":1,"package_id":"invalid-ref","master_id":saved["master_id"],"base_revision":saved["revision"],"source":"manual","summary":"Synthetic invalid date","operations":[{"entity":"node","action":"upsert","id":"reference","data":{"reference_date":value}}]})).unwrap()).is_err());
    }
}
#[test]
fn legacy_flat_import_metadata_remains_readable_and_editable_without_losing_source() {
    let mut db = database();
    let (p, c) = package(&db, json!([project_op(), node_op("legacy-import", "task")]));
    apply_prepared(&mut db, &p, &c, true).unwrap();
    let raw = "{source:Synthetic import,conversationId:01234567-89ab-cdef-0123-456789abcdef,sequence:7}";
    db.execute("UPDATE work_nodes SET metadata=?1 WHERE id='legacy-import'", [raw]).unwrap();
    let before = state(&db).unwrap();
    let saved = snapshot(&db, Path::new("synthetic-exchange")).unwrap();
    assert!(saved["nodes"][0].get("metadata_warning").is_none());
    assert_eq!(saved["nodes"][0]["metadata"], raw);
    assert_eq!(state(&db).unwrap(), before);
    let (mut p, _) = package(&db, json!([{"entity":"node","action":"upsert","id":"legacy-import","data":{"planned_start":"2026-10-22","appointment_start_minute":1200}}]));
    p.package_id = "synthetic-legacy-time".into();
    let c = serde_json::to_string(&p).unwrap();
    assert!(simulate_preview(&mut db, &p, &c, Path::new("synthetic-exchange")).is_ok());
    apply_prepared(&mut db, &p, &c, true).unwrap();
    let saved = snapshot(&db, Path::new("synthetic-exchange")).unwrap();
    let metadata: Value = serde_json::from_str(saved["nodes"][0]["metadata"].as_str().unwrap()).unwrap();
    assert_eq!(metadata["source"], "Synthetic import");
    assert_eq!(metadata["sequence"], 7);
    assert_eq!(metadata["legacy_raw"], raw);
    assert_eq!(metadata[APPOINTMENT_START], 1200);
}

#[test]
fn legacy_import_metadata_does_not_guess_ambiguous_or_unknown_extensions() {
    for raw in [
        "{source:x,conversationId:not-a-uuid,sequence:1}",
        "{source:x,conversationId:01234567-89ab-cdef-0123-456789abcdef,sequence:1,appointment_start_minute:540}",
        "{source:x,conversationId:01234567-89ab-cdef-0123-456789abcdef,sequence:-1}",
        "{source:x,conversationId:01234567-89ab-cdef-0123-456789abcdef,sequence:1.5}",
    ] {
        let data = json!({"metadata":raw});
        assert!(node_metadata(data.as_object().unwrap()).is_err(), "{raw}");
    }
}

#[test]
fn repeated_recurring_generation_preserves_revision_but_new_occurrences_still_count() {
    let db = database();
    db.execute("INSERT INTO projects(id,name,description,project_type,recurrence_kind,recurrence_value,recurrence_start_date,recurrence_tracking_mode,created_at,updated_at) VALUES('repeat','Synthetic repeat','','recurring','interval',1,'2000-01-01','checkin','2000-01-01','2000-01-01')", []).unwrap();
    db.execute("INSERT INTO work_nodes(id,tree_id,title,position_x,position_y,created_at,updated_at) SELECT 'repeat-node',id,'Synthetic check-in',0,0,'2000-01-01','2000-01-01' FROM work_trees WHERE project_id='repeat' AND view_key='default'", []).unwrap();
    let occurrence = r#"[{"projectId":"repeat","date":"2000-01-01"}]"#;
    let initial_revision = state(&db).unwrap().1;
    db.execute("INSERT INTO recurring_schedule_generation_requests(id,occurrences_json,created_at) VALUES('first',?1,'2000-01-02')", [occurrence]).unwrap();
    let before_state = state(&db).unwrap();
    let before_projects = rows(&db, "SELECT * FROM projects ORDER BY id", &[]).unwrap();
    let before_schedules = rows(&db, "SELECT * FROM project_schedules ORDER BY id", &[]).unwrap();
    let before_items = rows(&db, "SELECT * FROM schedule_checkin_items ORDER BY id", &[]).unwrap();
    assert!(before_state.1 > initial_revision, "new recurring materialization must count as a real change");
    assert_eq!(before_schedules.len(), 1);
    assert_eq!(before_items.len(), 1);
    db.execute("INSERT INTO recurring_schedule_generation_requests(id,occurrences_json,created_at) VALUES('same',?1,'2000-01-03')", [occurrence]).unwrap();
    assert_eq!(state(&db).unwrap(), before_state, "reading existing recurring dates must not stale a plan package");
    assert_eq!(rows(&db, "SELECT * FROM projects ORDER BY id", &[]).unwrap(), before_projects);
    assert_eq!(rows(&db, "SELECT * FROM project_schedules ORDER BY id", &[]).unwrap(), before_schedules);
    assert_eq!(rows(&db, "SELECT * FROM schedule_checkin_items ORDER BY id", &[]).unwrap(), before_items);
    db.execute("INSERT INTO recurring_schedule_generation_requests(id,occurrences_json,created_at) VALUES('new',?1,'2000-01-04')", [r#"[{"projectId":"repeat","date":"2000-01-02"}]"#]).unwrap();
    assert!(state(&db).unwrap().1 > before_state.1, "real recurring materialization must invalidate stale previews");
    assert_eq!(rows(&db, "SELECT * FROM project_schedules", &[]).unwrap().len(), 2);
    assert_eq!(rows(&db, "SELECT * FROM schedule_checkin_items", &[]).unwrap().len(), 2);
    let generated_revision = state(&db).unwrap().1;
    let schedule_id = before_schedules[0]["id"].as_str().unwrap();
    let item_id = before_items[0]["id"].as_str().unwrap();
    let results = serde_json::to_string(&std::collections::BTreeMap::from([(item_id, "completed")])).unwrap();
    db.execute("INSERT INTO schedule_checkin_submission_requests(id,schedule_id,results_json,submitted_at) VALUES('submit',?1,?2,'2000-01-05')", [schedule_id, &results]).unwrap();
    assert!(state(&db).unwrap().1 > generated_revision, "actual check-in submission must invalidate stale previews");
    let submitted = row(&db, "project_schedules", "id", schedule_id).unwrap().unwrap();
    assert_eq!(submitted["status"], "submitted");
    assert_eq!(submitted["actual_progress"], 100);
    assert_eq!(row(&db, "projects", "id", "repeat").unwrap().unwrap()["current_progress"], 50);
    assert_eq!(row(&db, "schedule_checkin_items", "id", item_id).unwrap().unwrap()["result"], "completed");
    let actual_state = state(&db).unwrap();
    let actual_project = row(&db, "projects", "id", "repeat").unwrap();
    db.execute("INSERT INTO recurring_schedule_generation_requests(id,occurrences_json,created_at) VALUES('after-actual',?1,'2000-01-06')", [occurrence]).unwrap();
    assert_eq!(state(&db).unwrap(), actual_state, "rereading after a real check-in must preserve its result and revision");
    assert_eq!(row(&db, "projects", "id", "repeat").unwrap(), actual_project);
    assert_eq!(row(&db, "project_schedules", "id", schedule_id).unwrap().unwrap(), submitted);
    let generated_revision = state(&db).unwrap().1;
    db.execute("UPDATE projects SET name='Synthetic actual edit' WHERE id='repeat'", []).unwrap();
    assert_eq!(state(&db).unwrap().1, generated_revision + 1);
}

#[test]
#[ignore = "requires an explicitly supplied exported data package, never a live database"]
fn exported_backup_workspace_can_be_read_without_rewriting_metadata() {
    let source = PathBuf::from(std::env::var_os("SCHEDULEOS_TEST_DATA_PACKAGE").expect("exported ZIP path"));
    let target = PathBuf::from(std::env::var_os("SCHEDULEOS_TEST_STAGED_DATABASE").expect("new isolated database path"));
    assert!(!target.exists(), "never overwrite an existing database");
    let original_archive = fs::read(&source).unwrap();
    crate::extract_data_package(&source, &target).expect("extract package using production restore path");
    crate::validate_restore_database(&target).expect("production integrity/schema restore checks");
    let original_database = fs::read(&target).unwrap();
    let db = open_db(&target, true).unwrap();
    db.execute_batch("PRAGMA query_only=ON").unwrap();
    let original_nodes = rows(&db, "SELECT * FROM work_nodes ORDER BY id", &[]).unwrap();
    let before_state = state(&db).unwrap();
    let exchange = target.parent().unwrap().join("unused-exchange");
    let saved = snapshot(&db, &exchange).expect("read every restored node using production snapshot path");
    let nodes = saved["nodes"].as_array().unwrap();
    assert_eq!(nodes.len(), original_nodes.len());
    for before in &original_nodes {
        let after = nodes.iter().find(|node| node["id"] == before["id"]).unwrap();
        assert_eq!(after["metadata"], before["metadata"]);
        assert_eq!(after["status"], before["status"]);
    }
    assert_eq!(state(&db).unwrap(), before_state);
    assert_eq!(rows(&db, "SELECT * FROM work_nodes ORDER BY id", &[]).unwrap(), original_nodes);
    println!("restored nodes={}, preserved metadata warnings={}, projects={}", nodes.len(), nodes.iter().filter(|node| node.get("metadata_warning").is_some()).count(), saved["projects"].as_array().unwrap().len());
    drop(db);
    assert_eq!(fs::read(&target).unwrap(), original_database);
    assert_eq!(fs::read(&source).unwrap(), original_archive);
}

#[test]
fn legacy_metadata_errors_do_not_block_workspace_reads_or_other_nodes() {
    for raw in ["{legacyKey: true}", "broken", "[]", "null", r#"{"appointment_start_minute":"540"}"#] {
        let mut db = database();
        let (p, c) = package(&db, json!([project_op(), node_op("bad", "task"), node_op("good", "task")]));
        apply_prepared(&mut db, &p, &c, true).unwrap();
        db.execute("UPDATE work_nodes SET metadata=?1 WHERE id='bad'", [raw]).unwrap();
        let before_state = state(&db).unwrap();
        let before_nodes = rows(&db, "SELECT * FROM work_nodes ORDER BY id", &[]).unwrap();
        let saved = snapshot(&db, Path::new("synthetic-exchange")).expect("one legacy metadata error must not lock the whole workspace");
        let nodes = saved["nodes"].as_array().unwrap();
        assert_eq!(nodes.len(), 2);
        let bad = nodes.iter().find(|node| node["id"] == "bad").unwrap();
        let good = nodes.iter().find(|node| node["id"] == "good").unwrap();
        assert_eq!(bad["metadata"], raw);
        assert!(bad[APPOINTMENT_START].is_null());
        assert!(bad["metadata_warning"].as_str().is_some_and(|warning| !warning.is_empty()));
        assert!(good.get("metadata_warning").is_none());
        assert_eq!(state(&db).unwrap(), before_state);
        assert_eq!(rows(&db, "SELECT * FROM work_nodes ORDER BY id", &[]).unwrap(), before_nodes);
        for data in [json!({"title":"Synthetic unsafe edit"}), json!({"appointment_start_minute":null})] {
            let (mut p, _) = package(&db, json!([{"entity":"node","action":"upsert","id":"bad","data":data}]));
            p.package_id = "synthetic-blocked-edit".into();
            let c = serde_json::to_string(&p).unwrap();
            assert!(simulate_preview(&mut db, &p, &c, Path::new("synthetic-exchange")).is_err());
            assert!(apply_prepared(&mut db, &p, &c, true).is_err());
            assert_eq!(state(&db).unwrap(), before_state);
            assert_eq!(rows(&db, "SELECT * FROM work_nodes ORDER BY id", &[]).unwrap(), before_nodes);
        }
        let (mut p, _) = package(&db, json!([{"entity":"node","action":"upsert","id":"good","data":{"title":"Synthetic safe edit"}}]));
        p.package_id = "synthetic-unaffected-edit".into();
        let c = serde_json::to_string(&p).unwrap();
        assert!(simulate_preview(&mut db, &p, &c, Path::new("synthetic-exchange")).unwrap().candidate_snapshot.is_some());
        apply_prepared(&mut db, &p, &c, true).unwrap();
        assert_eq!(row(&db, "work_nodes", "id", "bad").unwrap().unwrap()["metadata"], raw);
        assert_eq!(row(&db, "work_nodes", "id", "good").unwrap().unwrap()["title"], "Synthetic safe edit");
    }
}

#[test]
fn appointment_start_minute_roundtrips_without_actual_progress() {
    let mut db = database();
    let (p, c) = package(&db, json!([project_op(), {
        "entity":"node","action":"upsert","id":"appointment",
        "data":{"project_id":"p","title":"Synthetic appointment","planned_start":"2026-10-21","appointment_start_minute":540}
    }]));
    apply_prepared(&mut db, &p, &c, true).unwrap();
    let saved = snapshot(&db, Path::new("synthetic-exchange")).unwrap();
    assert_eq!(saved["nodes"][0]["appointment_start_minute"], 540);
    assert_eq!(saved["nodes"][0]["status"], "not_started");
    assert_eq!(saved["projects"][0]["current_progress"], 0);
    assert!(rows(&db, "SELECT * FROM project_schedules", &[]).unwrap().is_empty());
    assert!(rows(&db, "SELECT * FROM planning_evidence", &[]).unwrap().is_empty());
}
#[test]
fn appointment_start_minute_preview_preserves_metadata_and_requires_confirmation() {
    let mut db = database();
    let (p, c) = package(&db, json!([project_op(), node_op("n", "task")]));
    apply_prepared(&mut db, &p, &c, true).unwrap();
    db.execute("UPDATE work_nodes SET metadata=?1 WHERE id='n'", [r#"{"canvas":{"color":"blue"},"custom":"preserve"}"#]).unwrap();
    let before = snapshot(&db, Path::new("synthetic-exchange")).unwrap();
    let before_state = state(&db).unwrap();
    assert!(before["nodes"][0]["appointment_start_minute"].is_null());
    let (mut p, _) = package(&db, json!([{"entity":"node","action":"upsert","id":"n","data":{"planned_start":"2026-10-21","appointment_start_minute":540}}]));
    p.package_id = "synthetic-time-anchor".into();
    let c = serde_json::to_string(&p).unwrap();
    let preview = simulate_preview(&mut db, &p, &c, Path::new("synthetic-exchange")).unwrap();
    assert!(preview.risks.iter().any(|risk| risk.contains("改变固定开始时间")));
    assert!(preview.changes[0]["before"]["appointment_start_minute"].is_null());
    assert_eq!(preview.changes[0]["after"]["appointment_start_minute"], 540);
    let candidate = preview.candidate_snapshot.unwrap();
    assert_eq!(candidate["nodes"][0]["appointment_start_minute"], 540);
    assert_eq!(candidate["nodes"][0]["status"], before["nodes"][0]["status"]);
    assert_eq!(candidate["projects"][0]["current_progress"], before["projects"][0]["current_progress"]);
    assert_eq!(candidate["evidence"], before["evidence"]);
    assert!(rows(&db, "SELECT * FROM project_schedules", &[]).unwrap().is_empty());
    assert_eq!(snapshot(&db, Path::new("synthetic-exchange")).unwrap()["nodes"], before["nodes"]);
    assert_eq!(state(&db).unwrap(), before_state);
    assert!(apply_prepared(&mut db, &p, &c, false).unwrap_err().contains("本人核实"));
    assert_eq!(state(&db).unwrap(), before_state);
    let (replay, revision) = apply_prepared(&mut db, &p, &c, true).unwrap();
    assert!(!replay);
    assert!(revision > before_state.1);
    let saved = snapshot(&db, Path::new("synthetic-exchange")).unwrap();
    let metadata: Value = serde_json::from_str(saved["nodes"][0]["metadata"].as_str().unwrap()).unwrap();
    assert_eq!(metadata, json!({"canvas":{"color":"blue"},"custom":"preserve","appointment_start_minute":540}));
    assert_eq!(apply_prepared(&mut db, &p, &c, true).unwrap(), (true, revision));
    assert_eq!(saved["nodes"], snapshot(&db, Path::new("synthetic-exchange")).unwrap()["nodes"]);
}
#[test]
fn appointment_start_minute_boundaries_clear_and_unrelated_edits() {
    for minute in [0, 1439] {
        let mut db = database();
        let (p, c) = package(&db, json!([project_op(), {"entity":"node","action":"upsert","id":"n","data":{"project_id":"p","title":"Synthetic appointment","planned_start":"2026-10-21","planned_end":"2026-10-21","appointment_start_minute":minute}}]));
        apply_prepared(&mut db, &p, &c, true).unwrap();
        assert_eq!(snapshot(&db, Path::new("exchange")).unwrap()["nodes"][0]["appointment_start_minute"], minute);
        db.execute("UPDATE work_nodes SET metadata=json_set(metadata,'$.custom','preserve') WHERE id='n'", []).unwrap();
        let (mut p, _) = package(&db, json!([{"entity":"node","action":"upsert","id":"n","data":{"title":"Synthetic renamed"}}]));
        p.package_id = "synthetic-unrelated-edit".into();
        let c = serde_json::to_string(&p).unwrap();
        apply_prepared(&mut db, &p, &c, true).unwrap();
        assert_eq!(snapshot(&db, Path::new("exchange")).unwrap()["nodes"][0]["appointment_start_minute"], minute);
        let (mut p, _) = package(&db, json!([{"entity":"node","action":"upsert","id":"n","data":{"appointment_start_minute":null,"planned_start":null,"planned_end":null}}]));
        p.package_id = "synthetic-clear-time".into();
        let c = serde_json::to_string(&p).unwrap();
        let preview = simulate_preview(&mut db, &p, &c, Path::new("exchange")).unwrap();
        assert_eq!(preview.changes[0]["before"]["appointment_start_minute"], minute);
        assert!(preview.changes[0]["after"]["appointment_start_minute"].is_null());
        apply_prepared(&mut db, &p, &c, true).unwrap();
        let saved = snapshot(&db, Path::new("exchange")).unwrap();
        assert!(saved["nodes"][0]["appointment_start_minute"].is_null());
        assert_eq!(saved["nodes"][0]["status"], "not_started");
        assert_eq!(saved["projects"][0]["current_progress"], 0);
        let metadata: Value = serde_json::from_str(saved["nodes"][0]["metadata"].as_str().unwrap()).unwrap();
        assert_eq!(metadata, json!({"custom":"preserve"}));
    }
}
#[test]
fn appointment_start_minute_rejects_invalid_values_and_non_node_fields() {
    let db = database();
    let (valid, _) = package(&db, json!([{"entity":"node","action":"upsert","id":"n","data":{"project_id":"p","title":"Synthetic","planned_start":"2026-10-21","appointment_start_minute":540}}]));
    for value in [json!(-1), json!(1440), json!(1.5), json!("540"), json!(true), json!({"minute":540}), json!([540])] {
        let mut p = valid.clone();
        p.operations[0].data.insert(APPOINTMENT_START.into(), value);
        assert!(parse_package(&serde_json::to_vec(&p).unwrap()).is_err());
    }
    for entity in ["goal", "project", "constraint", "budget", "commitment", "evidence"] {
        let mut p = valid.clone();
        p.operations[0].entity = entity.into();
        assert!(parse_package(&serde_json::to_vec(&p).unwrap()).is_err());
    }
    let mut p = valid;
    p.operations[0].data.insert("metadata".into(), json!("{}"));
    assert!(parse_package(&serde_json::to_vec(&p).unwrap()).is_err());
}
#[test]
fn appointment_start_minute_requires_one_date_and_preserves_invalid_metadata() {
    for data in [
        json!({"project_id":"p","title":"Synthetic","appointment_start_minute":540}),
        json!({"project_id":"p","title":"Synthetic","planned_start":"2026-10-21","planned_end":"2026-10-22","appointment_start_minute":540}),
    ] {
        let mut db = database();
        let (p, c) = package(&db, json!([project_op(), {"entity":"node","action":"upsert","id":"n","data":data}]));
        assert!(simulate_preview(&mut db, &p, &c, Path::new("exchange")).is_err());
        assert!(rows(&db, "SELECT * FROM projects", &[]).unwrap().is_empty());
    }
    let mut db = database();
    let (p, c) = package(&db, json!([project_op(), {"entity":"node","action":"upsert","id":"n","data":{"project_id":"p","title":"Synthetic","planned_start":"2026-10-21","appointment_start_minute":540}}]));
    apply_prepared(&mut db, &p, &c, true).unwrap();
    for data in [json!({"planned_start":null}), json!({"planned_end":"2026-10-22"})] {
        let (mut p, _) = package(&db, json!([{"entity":"node","action":"upsert","id":"n","data":data}]));
        p.package_id = "synthetic-invalid-date-update".into();
        let c = serde_json::to_string(&p).unwrap();
        assert!(simulate_preview(&mut db, &p, &c, Path::new("exchange")).is_err());
        assert_eq!(snapshot(&db, Path::new("exchange")).unwrap()["nodes"][0]["appointment_start_minute"], 540);
    }
    for raw in ["broken", "[]", "null", r#"{"appointment_start_minute":"540","custom":"preserve"}"#] {
        db.execute("UPDATE work_nodes SET metadata=?1 WHERE id='n'", [raw]).unwrap();
        let before_state = state(&db).unwrap();
        let (mut p, _) = package(&db, json!([{"entity":"node","action":"upsert","id":"n","data":{"appointment_start_minute":null}}]));
        p.package_id = "synthetic-invalid-metadata".into();
        let c = serde_json::to_string(&p).unwrap();
        assert!(simulate_preview(&mut db, &p, &c, Path::new("exchange")).is_err());
        assert!(apply_prepared(&mut db, &p, &c, true).is_err());
        assert_eq!(row(&db, "work_nodes", "id", "n").unwrap().unwrap()["metadata"], raw);
        assert_eq!(state(&db).unwrap(), before_state);
    }
}

#[test]
fn appointment_start_minute_preserves_submitted_actuals_and_legacy_restore_guard() {
    let mut db = database();
    let (p, c) = package(&db, json!([project_op(), node_op("n", "task")]));
    apply_prepared(&mut db, &p, &c, true).unwrap();
    db.execute("INSERT INTO project_schedules(id,project_id,scheduled_date,start_progress,target_progress,actual_progress,actual_submitted_at,status,created_at,updated_at) VALUES('actual','p','2026-10-19',0,100,25,'2026-10-19T01:00:00Z','submitted','now','now')", []).unwrap();
    let actuals = rows(&db, "SELECT * FROM project_schedules", &[]).unwrap();
    let before = snapshot(&db, Path::new("exchange")).unwrap();
    let (mut p, _) = package(&db, json!([{"entity":"node","action":"upsert","id":"n","data":{"planned_start":"2026-10-21","appointment_start_minute":540}}]));
    p.package_id = "synthetic-keep-actuals".into();
    let c = serde_json::to_string(&p).unwrap();
    let preview = simulate_preview(&mut db, &p, &c, Path::new("exchange")).unwrap();
    assert_eq!(preview.candidate_snapshot.unwrap()["projects"][0]["current_progress"], before["projects"][0]["current_progress"]);
    assert_eq!(rows(&db, "SELECT * FROM project_schedules", &[]).unwrap(), actuals);
    apply_prepared(&mut db, &p, &c, true).unwrap();
    let saved = snapshot(&db, Path::new("exchange")).unwrap();
    assert_eq!(saved["projects"][0]["current_progress"], before["projects"][0]["current_progress"]);
    assert_eq!(saved["nodes"][0]["status"], before["nodes"][0]["status"]);
    assert_eq!(rows(&db, "SELECT * FROM project_schedules", &[]).unwrap(), actuals);
    let (mut p, _) = package(&db, json!([{"entity":"node","action":"upsert","id":"n","data":{"planned_start":"2026-10-22"}}]));
    p.package_id = "synthetic-move-appointment".into();
    let c = serde_json::to_string(&p).unwrap();
    assert!(simulate_preview(&mut db, &p, &c, Path::new("exchange")).unwrap().risks.iter().any(|risk| risk.contains("改变固定开始时间")));
    let tree = saved["nodes"][0]["tree_id"].as_str().unwrap();
    let restored = json!([{"id":"n","title":"Restored synthetic","status":"not_started","positionX":0,"positionY":0,"createdAt":"now","updatedAt":"now"}]);
    let error = db.execute("INSERT INTO work_tree_restore_requests(id,tree_id,nodes_json,edges_json,created_at) VALUES('r',?1,?2,'[]','now')", params![tree, restored.to_string()]).unwrap_err();
    assert!(error.to_string().contains("不能使用旧版整图撤销"));
    assert_eq!(saved["nodes"], snapshot(&db, Path::new("exchange")).unwrap()["nodes"]);
    assert_eq!(rows(&db, "SELECT * FROM project_schedules", &[]).unwrap(), actuals);
}
#[test]
fn preview_reports_real_before_after_and_rolls_back() {
    let mut db = database();
    let (p, c) = package(&db, json!([project_op(), node_op("n", "milestone")]));
    apply_prepared(&mut db, &p, &c, true).unwrap();
    let (mut p, _) = package(&db, json!([{"entity":"node","action":"upsert","id":"n","data":{"status":"completed","deadline":"2026-11-01"}}]));
    p.package_id = "preview-diff".into();
    let c = serde_json::to_string(&p).unwrap();
    let revision = state(&db).unwrap().1;
    let changes = simulate_preview(&mut db, &p, &c, Path::new("exchange")).unwrap().changes;
    assert_eq!(changes[0]["before"]["status"], "not_started");
    assert_eq!(changes[0]["after"]["status"], "completed");
    assert_eq!(changes[0]["after"]["deadline"], "2026-11-01");
    assert_eq!(row(&db, "work_nodes", "id", "n").unwrap().unwrap()["status"], "not_started");
    assert_eq!(state(&db).unwrap().1, revision);
}
#[test]
fn preview_candidate_snapshot_joins_new_nodes_and_leaves_all_master_rows_unchanged() {
    let mut db = database();
    let before = snapshot(&db, Path::new("synthetic-exchange")).unwrap();
    let state_before = state(&db).unwrap();
    let (p, c) = package(&db, json!([
        {"entity":"goal","action":"upsert","id":"g","data":{"title":"Synthetic goal"}},
        {"entity":"project","action":"upsert","id":"p","data":{"name":"Synthetic project","goal_id":"g"}},
        node_op("n", "task"),
        {"entity":"commitment","action":"upsert","id":"c","data":{"node_id":"n","week_start":"2026-10-19","planned_minutes":60,"status":"proposed"}},
        {"entity":"budget","action":"upsert","id":"2026-10-19","data":{"capacity_minutes":null,"note":"Unknown synthetic capacity"}},
        {"entity":"constraint","action":"upsert","id":"fixed","data":{"title":"Synthetic class","day_of_week":1,"start_minute":480,"end_minute":540}},
        {"entity":"evidence","action":"append","id":"e","data":{"node_id":"n","note":"Synthetic unverified note"}}
    ]));
    let preview = simulate_preview(&mut db, &p, &c, Path::new("synthetic-exchange")).unwrap();
    assert_eq!(preview.master_id, state_before.0);
    assert_eq!(preview.current_revision, state_before.1);
    assert!(!preview.already_applied);
    let candidate = preview.candidate_snapshot.expect("a new candidate needs a full rollback-only snapshot");
    for name in ["goals", "projects", "nodes", "commitments", "budgets", "constraints", "evidence"] {
        assert_eq!(candidate[name].as_array().unwrap().len(), 1, "{name}");
    }
    assert_eq!(candidate["protocol_version"], 1);
    assert_eq!(candidate["master_id"], state_before.0);
    assert!(candidate["revision"].as_i64().unwrap() > state_before.1);
    assert_eq!(candidate["exchange_directory"], "synthetic-exchange");
    assert_eq!(candidate["projects"][0]["goal_id"], "g");
    assert_eq!(candidate["projects"][0]["current_progress"], 0);
    assert_eq!(candidate["nodes"][0]["project_id"], "p");
    assert!(candidate["nodes"][0]["tree_id"].is_string());
    assert!(candidate["nodes"][0]["scheduled_date"].is_null());
    assert_eq!(candidate["nodes"][0]["status"], "not_started");
    assert_eq!(candidate["commitments"][0]["status"], "proposed");
    assert!(candidate["budgets"][0]["capacity_minutes"].is_null());
    assert_eq!(candidate["evidence"][0]["verification"], "pending");
    let after = snapshot(&db, Path::new("synthetic-exchange")).unwrap();
    for name in ["goals", "projects", "nodes", "commitments", "budgets", "constraints", "evidence"] {
        assert_eq!(after[name], before[name], "{name} must roll back");
    }
    assert_eq!(state(&db).unwrap(), state_before);
    assert!(rows(&db, "SELECT * FROM work_trees", &[]).unwrap().is_empty());
    assert!(rows(&db, "SELECT * FROM planning_receipts", &[]).unwrap().is_empty());
}
#[test]
fn preview_candidate_includes_trigger_projection_and_derived_schedule_without_saving() {
    let mut db = database();
    let (p, c) = package(&db, json!([project_op(), node_op("n", "task")]));
    apply_prepared(&mut db, &p, &c, true).unwrap();
    for (id, date, status) in [("cancelled", "2026-10-19", "cancelled"), ("later", "2026-10-22", "planned"), ("first", "2026-10-21", "planned")] {
        db.execute("INSERT INTO project_schedules(id,project_id,scheduled_date,start_progress,target_progress,work_node_id,status,created_at,updated_at) VALUES(?1,'p',?2,0,100,'n',?3,'now','now')", params![id, date, status]).unwrap();
    }
    let before = snapshot(&db, Path::new("synthetic-exchange")).unwrap();
    let before_schedules = rows(&db, "SELECT * FROM project_schedules ORDER BY id", &[]).unwrap();
    let before_receipts = rows(&db, "SELECT * FROM planning_receipts ORDER BY package_id", &[]).unwrap();
    let before_state = state(&db).unwrap();
    let (mut p, _) = package(&db, json!([{"entity":"node","action":"upsert","id":"n","data":{"status":"completed"}}]));
    p.package_id = "synthetic-status-candidate".into();
    let c = serde_json::to_string(&p).unwrap();
    let preview = simulate_preview(&mut db, &p, &c, Path::new("synthetic-exchange")).unwrap();
    assert_eq!(preview.master_id, before_state.0);
    assert_eq!(preview.current_revision, before_state.1);
    assert!(preview.risks.iter().any(|risk| risk.contains("实际状态/进度")));
    assert_eq!(preview.changes.len(), 1, "implicit project projection is not a package operation");
    let candidate = preview.candidate_snapshot.unwrap();
    assert_eq!(candidate["projects"][0]["current_progress"], 100);
    assert_eq!(candidate["nodes"][0]["project_id"], "p");
    assert_eq!(candidate["nodes"][0]["scheduled_date"], "2026-10-21");
    assert_eq!(candidate["nodes"][0]["status"], "completed");
    let after = snapshot(&db, Path::new("synthetic-exchange")).unwrap();
    for name in ["goals", "projects", "nodes", "commitments", "budgets", "constraints", "evidence"] {
        assert_eq!(after[name], before[name], "{name} must roll back");
    }
    assert_eq!(state(&db).unwrap(), before_state);
    assert_eq!(rows(&db, "SELECT * FROM project_schedules ORDER BY id", &[]).unwrap(), before_schedules);
    assert_eq!(rows(&db, "SELECT * FROM planning_receipts ORDER BY package_id", &[]).unwrap(), before_receipts);
}
#[test]
fn preview_candidate_failure_rolls_back_and_rejects_stale_or_wrong_master() {
    let mut db = database();
    let (p, c) = package(&db, json!([project_op(), {"entity":"node","action":"upsert","id":"bad","data":{"project_id":"missing","title":"Synthetic missing project"}}]));
    let before = snapshot(&db, Path::new("synthetic-exchange")).unwrap();
    let before_state = state(&db).unwrap();
    assert!(simulate_preview(&mut db, &p, &c, Path::new("synthetic-exchange")).is_err());
    let after = snapshot(&db, Path::new("synthetic-exchange")).unwrap();
    for name in ["goals", "projects", "nodes", "commitments", "budgets", "constraints", "evidence"] {
        assert_eq!(after[name], before[name], "{name} must roll back on failure");
    }
    assert_eq!(state(&db).unwrap(), before_state);
    assert!(rows(&db, "SELECT * FROM work_trees", &[]).unwrap().is_empty());
    let (p, c) = package(&db, json!([project_op()]));
    db.execute("INSERT INTO planning_budgets(week_start,capacity_minutes,note,updated_at) VALUES('2026-10-19',null,'Synthetic intervening edit','now')", []).unwrap();
    assert!(simulate_preview(&mut db, &p, &c, Path::new("synthetic-exchange")).is_err());
    let (mut p, _) = package(&db, json!([project_op()]));
    p.master_id = "synthetic-wrong-master".into();
    let c = serde_json::to_string(&p).unwrap();
    assert!(simulate_preview(&mut db, &p, &c, Path::new("synthetic-exchange")).err().unwrap().contains("主本"));
    assert!(rows(&db, "SELECT * FROM projects", &[]).unwrap().is_empty());
}
#[test]
fn preview_candidate_exact_replay_has_no_duplicate_simulated_snapshot() {
    let mut db = database();
    let (p, c) = package(&db, json!([project_op(), node_op("n", "task")]));
    apply_prepared(&mut db, &p, &c, true).unwrap();
    let before = state(&db).unwrap();
    let receipts = rows(&db, "SELECT * FROM planning_receipts", &[]).unwrap();
    let preview = simulate_preview(&mut db, &p, &c, Path::new("synthetic-exchange")).unwrap();
    assert!(preview.already_applied);
    assert!(preview.candidate_snapshot.is_none());
    assert!(preview.risks.is_empty());
    assert_eq!(preview.master_id, before.0);
    assert_eq!(preview.current_revision, before.1);
    assert_eq!(state(&db).unwrap(), before);
    assert_eq!(rows(&db, "SELECT * FROM planning_receipts", &[]).unwrap(), receipts);
    assert_eq!(rows(&db, "SELECT * FROM projects", &[]).unwrap().len(), 1);
    assert_eq!(rows(&db, "SELECT * FROM work_nodes", &[]).unwrap().len(), 1);
}

#[test]
fn package_catalog_can_distinguish_applied_receipts_from_candidates() {
    let mut db = database();
    let (package, canonical) = package(&db, json!([project_op()]));
    assert!(!package_applied(&db, &package.package_id).unwrap());
    apply_prepared(&mut db, &package, &canonical, true).unwrap();
    assert!(package_applied(&db, &package.package_id).unwrap());
}

fn database() -> Connection {
    let db = Connection::open_in_memory().unwrap();
    for sql in [
        include_str!("../../migrations/0001_initial.sql"),
        include_str!("../../migrations/0002_project_schedules.sql"),
        include_str!("../../migrations/0003_work_trees.sql"),
        include_str!("../../migrations/0004_atomic_project_work_tree.sql"),
        include_str!("../../migrations/0005_atomic_graph_mutations.sql"),
        include_str!("../../migrations/0006_schedule_insights_and_recurring_projects.sql"),
        include_str!("../../migrations/0007_node_milestones_and_recurrence_end.sql"),
        include_str!("../../migrations/0008_project_folders.sql"),
        include_str!("../../migrations/0009_schedule_node_status_sync.sql"),
        include_str!("../../migrations/0010_recurring_checkin_mode.sql"),
        include_str!("../../migrations/0011_planning_bridge.sql"),
        include_str!("../../migrations/0012_stable_recurring_reads.sql"),
    ] {
        db.execute_batch(sql).unwrap();
    }
    db
}
fn package(db: &Connection, ops: Value) -> (PlanPackage, String) {
    parse_package(&serde_json::to_vec(&json!({"protocol_version":1,"package_id":"synthetic-package","master_id":state(db).unwrap().0,"base_revision":state(db).unwrap().1,"source":"manual","summary":"Synthetic only","operations":ops})).unwrap()).unwrap()
}
fn project_op() -> Value {
    json!({"entity":"project","action":"upsert","id":"p","data":{"name":"Synthetic project"}})
}
fn node_op(id: &str, kind: &str) -> Value {
    json!({"entity":"node","action":"upsert","id":id,"data":{"project_id":"p","title":"Synthetic node","node_type":kind}})
}
#[test]
fn preview_file_binding_rejects_changed_content_and_local_directory_is_stable() {
    let db = database();
    let unique: String = db
        .query_row("SELECT lower(hex(randomblob(12)))", [], |r| r.get(0))
        .unwrap();
    let dir = std::env::temp_dir().join(format!("scheduleos-package-{unique}"));
    fs::create_dir(&dir).unwrap();
    let canonical_dir = safe_directory(&dir).unwrap();
    assert_eq!(safe_directory(&canonical_dir).unwrap(), canonical_dir);
    let (p, c) = package(&db, json!([project_op()]));
    let path = canonical_dir.join("synthetic.plan.json");
    fs::write(&path, &c).unwrap();
    let prepared = Prepared {
        package: p.clone(),
        canonical: c,
        file: Some(path.clone()),
    };
    recheck_prepared_file(&canonical_dir, &prepared).unwrap();
    let mut changed = p;
    changed.summary = "changed".into();
    fs::write(&path, serde_json::to_vec(&changed).unwrap()).unwrap();
    assert!(recheck_prepared_file(&canonical_dir, &prepared)
        .unwrap_err()
        .contains("内容已改变"));
    fs::write(&path, b"{\"protocol_version\":").unwrap();
    assert!(read_package_file(&path).is_err());
    fs::remove_file(path).unwrap();
    fs::remove_dir(dir).unwrap();
}
#[test]
fn master_mismatch_and_edits_after_preview_cannot_apply() {
    let mut db = database();
    let (p, c) = package(&db, json!([project_op()]));
    simulate(&mut db, &p, &c).unwrap();
    db.execute("INSERT INTO planning_budgets(week_start,capacity_minutes,note,updated_at) VALUES('2026-10-19',null,'Synthetic manual edit','now')",[]).unwrap();
    assert!(apply_prepared(&mut db, &p, &c, false).is_err());
    assert!(rows(&db, "SELECT * FROM projects", &[]).unwrap().is_empty());
    let (mut wrong, _) = package(&db, json!([project_op()]));
    wrong.master_id = "other-master".into();
    let c = serde_json::to_string(&wrong).unwrap();
    assert!(apply_prepared(&mut db, &wrong, &c, true)
        .unwrap_err()
        .contains("主本"));
}
#[test]
fn migration_preserves_old_progress_checkins_and_goal_container_separation() {
    let db = Connection::open_in_memory().unwrap();
    for sql in [
        include_str!("../../migrations/0001_initial.sql"),
        include_str!("../../migrations/0002_project_schedules.sql"),
        include_str!("../../migrations/0003_work_trees.sql"),
        include_str!("../../migrations/0004_atomic_project_work_tree.sql"),
        include_str!("../../migrations/0005_atomic_graph_mutations.sql"),
        include_str!("../../migrations/0006_schedule_insights_and_recurring_projects.sql"),
        include_str!("../../migrations/0007_node_milestones_and_recurrence_end.sql"),
        include_str!("../../migrations/0008_project_folders.sql"),
        include_str!("../../migrations/0009_schedule_node_status_sync.sql"),
        include_str!("../../migrations/0010_recurring_checkin_mode.sql"),
    ] {
        db.execute_batch(sql).unwrap();
    }
    db.execute("INSERT INTO projects(id,name,description,current_progress,legacy_progress,created_at,updated_at) VALUES('old','Synthetic legacy','',42,42,'2026-01-01','2026-01-01')",[]).unwrap();
    let before = rows(&db, "SELECT * FROM projects", &[]).unwrap();
    db.execute_batch(include_str!("../../migrations/0011_planning_bridge.sql"))
        .unwrap();
    let after = rows(&db, "SELECT * FROM projects", &[]).unwrap();
    for (key, value) in before[0].as_object().unwrap() {
        assert_eq!(&after[0][key], value);
    }
    let tree: String = db
        .query_row(
            "SELECT id FROM work_trees WHERE project_id='old'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    db.execute("INSERT INTO work_nodes(id,tree_id,title,status,node_type,include_in_progress,position_x,position_y,created_at,updated_at) VALUES('container',?1,'Synthetic group','not_started','container',0,0,0,'now','now')",[tree]).unwrap();
    assert_eq!(
        row(&db, "projects", "id", "old").unwrap().unwrap()["current_progress"],
        42
    );
    assert_eq!(
        row(&db, "projects", "id", "old").unwrap().unwrap()["progress_source"],
        "legacy"
    );
    db.execute("INSERT INTO projects(id,name,description,project_type,recurrence_tracking_mode,created_at,updated_at) VALUES('check','Synthetic checkin','','recurring','checkin','now','now')",[]).unwrap();
    let tree: String = db
        .query_row(
            "SELECT id FROM work_trees WHERE project_id='check'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert!(db.execute("INSERT INTO work_nodes(id,tree_id,title,node_type,include_in_progress,position_x,position_y,created_at,updated_at) VALUES('bad',?1,'Group','container',0,0,0,'now','now')",[tree]).is_err());
}
#[test]
fn migration_creates_goal_without_building_a_work_tree() {
    let mut db = database();
    let (p, c) = package(
        &db,
        json!([{"entity":"goal","action":"upsert","id":"g","data":{"title":"Synthetic direction"}}]),
    );
    apply_prepared(&mut db, &p, &c, true).unwrap();
    assert_eq!(
        rows(&db, "SELECT * FROM planning_goals", &[])
            .unwrap()
            .len(),
        1
    );
    assert!(rows(&db, "SELECT * FROM projects", &[]).unwrap().is_empty());
    assert!(rows(&db, "SELECT * FROM work_trees", &[])
        .unwrap()
        .is_empty());
}
#[test]
fn snapshot_is_pure_and_legacy_writes_invalidate() {
    let db = database();
    let before = db.total_changes();
    let rev = state(&db).unwrap().1;
    snapshot(&db, Path::new("exchange")).unwrap();
    snapshot(&db, Path::new("exchange")).unwrap();
    assert_eq!(before, db.total_changes());
    assert_eq!(rev, state(&db).unwrap().1);
    db.execute("INSERT INTO projects(id,name,description,created_at,updated_at) VALUES('p','Synthetic','','now','now')",[]).unwrap();
    assert!(state(&db).unwrap().1 > rev);
}
#[test]
fn apply_is_idempotent_and_conflicts_are_rejected() {
    let mut db = database();
    let (p, c) = package(&db, json!([project_op()]));
    let (_, risks) = simulate(&mut db, &p, &c).unwrap();
    assert!(risks.is_empty());
    let (_, r) = apply_prepared(&mut db, &p, &c, false).unwrap();
    assert_eq!(apply_prepared(&mut db, &p, &c, false).unwrap(), (true, r));
    let (mut changed, _) = package(&db, json!([project_op()]));
    changed.summary = "changed".into();
    let canon = serde_json::to_string(&changed).unwrap();
    assert!(apply_prepared(&mut db, &changed, &canon, false)
        .unwrap_err()
        .contains("包 ID"));
    let (mut stale, _) = package(&db, json!([project_op()]));
    stale.package_id = "different".into();
    stale.base_revision = 0;
    let canon = serde_json::to_string(&stale).unwrap();
    assert!(apply_prepared(&mut db, &stale, &canon, false).is_err());
}
#[test]
fn confirm_gate_rolls_back_and_container_is_excluded() {
    let mut db = database();
    let (p, c) = package(
        &db,
        json!([project_op(),node_op("n","task"),node_op("container","container"),{"entity":"commitment","action":"upsert","id":"commit","data":{"node_id":"n","week_start":"2026-10-19","planned_minutes":60,"status":"adopted"}}]),
    );
    let rev = state(&db).unwrap().1;
    assert!(apply_prepared(&mut db, &p, &c, false).is_err());
    assert_eq!(state(&db).unwrap().1, rev);
    assert!(rows(&db, "SELECT * FROM projects", &[]).unwrap().is_empty());
    apply_prepared(&mut db, &p, &c, true).unwrap();
    assert_eq!(
        row(&db, "work_nodes", "id", "container").unwrap().unwrap()["include_in_progress"],
        0
    );
    db.execute("UPDATE work_nodes SET status='completed' WHERE id='n'", [])
        .unwrap();
    assert_eq!(
        row(&db, "projects", "id", "p").unwrap().unwrap()["current_progress"],
        100
    );
}
#[test]
fn invalid_second_operation_rolls_everything_back() {
    let mut db = database();
    let (p, c) = package(
        &db,
        json!([project_op(),{"entity":"node","action":"upsert","id":"n","data":{"project_id":"missing","title":"Synthetic"}}]),
    );
    assert!(apply_prepared(&mut db, &p, &c, true).is_err());
    assert!(rows(&db, "SELECT * FROM projects", &[]).unwrap().is_empty());
    assert_eq!(state(&db).unwrap().1, 0);
}
#[test]
fn malformed_unauthorized_and_half_written_packages_rejected() {
    assert!(parse_package(br#"{"protocol_version":"#).is_err());
    let db = database();
    let (p, _) = package(&db, json!([project_op()]));
    let mut v = serde_json::to_value(p).unwrap();
    v["approved"] = json!(true);
    assert!(parse_package(&serde_json::to_vec(&v).unwrap()).is_err());
    v.as_object_mut().unwrap().remove("approved");
    v["operations"][0]["data"]["current_progress"] = json!(100);
    assert!(parse_package(&serde_json::to_vec(&v).unwrap()).is_err());
    assert!(package_path(Path::new("exchange"), "../escape.plan.json").is_err());
    assert!(!date_valid("2026-02-30"));
}
#[test]
fn unknown_workload_remains_null_and_requires_confirmation() {
    let mut db = database();
    let (p, c) = package(
        &db,
        json!([project_op(),node_op("n","task"),
      {"entity":"budget","action":"upsert","id":"2026-10-19","data":{"capacity_minutes":null}},
      {"entity":"commitment","action":"upsert","id":"c","data":{"node_id":"n","week_start":"2026-10-19","status":"adopted","planned_minutes":null}}]),
    );
    assert!(apply_prepared(&mut db, &p, &c, false).is_err());
    apply_prepared(&mut db, &p, &c, true).unwrap();
    assert!(row(&db, "planning_budgets", "week_start", "2026-10-19")
        .unwrap()
        .unwrap()["capacity_minutes"]
        .is_null());
    assert!(row(&db, "planning_commitments", "id", "c")
        .unwrap()
        .unwrap()["planned_minutes"]
        .is_null());
}
#[test]
fn invalid_types_and_calendar_dates_are_rejected() {
    let db = database();
    let (p, _) = package(
        &db,
        json!([{"entity":"goal","action":"upsert","id":"g","data":{"title":"Synthetic","planned_start":"2026-10-19"}}]),
    );
    let mut value = serde_json::to_value(p).unwrap();
    value["operations"][0]["data"]["planned_start"] = json!("2026-02-30");
    assert!(parse_package(&serde_json::to_vec(&value).unwrap()).is_err());
}
#[test]
fn snapshot_export_replaces_atomically_and_failure_keeps_committed_data() {
    let mut db = database();
    let unique: String = db
        .query_row("SELECT lower(hex(randomblob(12)))", [], |r| r.get(0))
        .unwrap();
    let dir = std::env::temp_dir().join(format!("scheduleos-planning-{unique}"));
    fs::create_dir(&dir).unwrap();
    write_snapshot(&db, &dir).unwrap();
    write_snapshot(&db, &dir).unwrap();
    let value: Value =
        serde_json::from_slice(&fs::read(dir.join("snapshot.json")).unwrap()).unwrap();
    assert_eq!(value["revision"], 0);
    let (p, c) = package(&db, json!([project_op()]));
    apply_prepared(&mut db, &p, &c, false).unwrap();
    let bad = dir.join("not-a-directory");
    fs::write(&bad, b"synthetic").unwrap();
    assert!(write_snapshot(&db, &bad).is_err());
    assert!(row(&db, "projects", "id", "p").unwrap().is_some());
    assert_ne!(state(&db).unwrap().1, state(&db).unwrap().2);
    fs::remove_file(dir.join("snapshot.json")).unwrap();
    fs::remove_file(bad).unwrap();
    fs::remove_dir(dir).unwrap();
}

#[test]
fn snapshot_export_refuses_a_git_worktree_before_writing() {
    let db = database();
    let unique: String = db
        .query_row("SELECT lower(hex(randomblob(12)))", [], |r| r.get(0))
        .unwrap();
    let worktree = std::env::temp_dir().join(format!("scheduleos-private-export-{unique}"));
    fs::create_dir(&worktree).unwrap();
    let marker = worktree.join(".git");
    fs::write(&marker, b"gitdir: synthetic").unwrap();
    let destination = worktree.join("public");
    fs::create_dir(&destination).unwrap();
    db.execute(
        "UPDATE planning_state SET exchange_directory=?1",
        [destination.to_string_lossy().as_ref()],
    )
    .unwrap();

    // An existing configuration still permits reading the plan master.
    let legacy_exchange = exchange_directory(&db, &worktree, false).unwrap();
    assert_eq!(snapshot(&db, &legacy_exchange).unwrap()["snapshot_stale"], true);
    let exported_revision = state(&db).unwrap().2;
    let result = write_snapshot(&db, &legacy_exchange);
    assert_eq!(state(&db).unwrap().2, exported_revision);
    let refused_existing = resolve_exchange_directory(&destination, true);
    let missing = worktree.join("exchange");
    let refused_missing = resolve_exchange_directory(&missing, true);
    let refused_zip = crate::private_output::checked_file_destination(&destination.join("demo.zip"));
    assert!(!missing.exists());
    let wrote_snapshot = destination.join("snapshot.json").exists();
    if wrote_snapshot {
        fs::remove_file(destination.join("snapshot.json")).unwrap();
    }
    fs::remove_dir(&destination).unwrap();
    fs::remove_file(&marker).unwrap();
    fs::remove_dir(&worktree).unwrap();

    assert!(matches!(result, Err(message) if message.contains("仓库")));
    assert!(matches!(refused_existing, Err(message) if message.contains("仓库")));
    assert!(matches!(refused_missing, Err(message) if message.contains("仓库")));
    assert!(matches!(refused_zip, Err(message) if message.contains("仓库")));
    assert!(!wrote_snapshot);
}

#[test]
fn feedback_snapshot_status_detects_missing_and_invalid_files_without_writing() {
    let db = database();
    let unique: String = db
        .query_row("SELECT lower(hex(randomblob(12)))", [], |r| r.get(0))
        .unwrap();
    let root = std::env::temp_dir().join(format!("scheduleos-snapshot-health-{unique}"));
    let missing_directory = root.join("not-created");
    let initial_revision = state(&db).unwrap().1;

    let missing_directory_snapshot = snapshot(&db, &missing_directory).unwrap();
    assert_eq!(missing_directory_snapshot["snapshot_stale"], true);
    assert!(!missing_directory.exists(), "workspace reads must not create the configured directory");
    db.execute(
        "UPDATE planning_state SET exchange_directory=?1",
        [missing_directory.to_string_lossy().as_ref()],
    )
    .unwrap();
    assert_eq!(exchange_directory(&db, &root, false).unwrap(), missing_directory);
    assert!(!missing_directory.exists(), "resolving a missing configured directory must not create it");
    assert_eq!(state(&db).unwrap().1, initial_revision);

    fs::create_dir(&root).unwrap();
    let canonical_root = root.canonicalize().unwrap();
    let missing_file_snapshot = snapshot(&db, &canonical_root).unwrap();
    assert_eq!(missing_file_snapshot["snapshot_stale"], true);

    fs::write(root.join("snapshot.json"), b"{broken json").unwrap();
    let invalid_file_snapshot = snapshot(&db, &canonical_root).unwrap();
    assert_eq!(invalid_file_snapshot["snapshot_stale"], true);

    write_snapshot(&db, &root).unwrap();
    let current_snapshot = snapshot(&db, &canonical_root).unwrap();
    assert_eq!(current_snapshot["snapshot_stale"], false);
    let exported_state = state(&db).unwrap();

    fs::write(
        root.join("snapshot.json"),
        br#"{"protocol_version":1,"master_id":"wrong","revision":0,"snapshot_stale":false,"goals":[],"projects":[],"nodes":[],"commitments":[],"budgets":[],"constraints":[],"evidence":[]}"#,
    )
    .unwrap();
    assert_eq!(snapshot(&db, &canonical_root).unwrap()["snapshot_stale"], true);

    fs::write(
        root.join("snapshot.json"),
        br#"{"protocol_version":1,"master_id":"synthetic","revision":0,"snapshot_stale":false}"#,
    )
    .unwrap();
    assert_eq!(snapshot(&db, &canonical_root).unwrap()["snapshot_stale"], true);

    fs::write(root.join("snapshot.json"), b"{broken json").unwrap();
    let replaced_with_invalid_snapshot = snapshot(&db, &canonical_root).unwrap();
    assert_eq!(replaced_with_invalid_snapshot["snapshot_stale"], true);
    assert_eq!(state(&db).unwrap(), exported_state, "status reads must not alter planning revisions");

    fs::remove_file(root.join("snapshot.json")).unwrap();
    fs::remove_dir(root).unwrap();
}

#[test]
fn pre_migration_backup_includes_wal_and_never_overwrites() {
    let db = database();
    let unique: String = db
        .query_row("SELECT lower(hex(randomblob(12)))", [], |r| r.get(0))
        .unwrap();
    let dir = std::env::temp_dir().join(format!("scheduleos-backup-{unique}"));
    fs::create_dir(&dir).unwrap();
    let source = dir.join("source.sqlite3");
    let backup = dir.join("backup.sqlite3");
    let live = Connection::open(&source).unwrap();
    live.execute_batch("PRAGMA journal_mode=WAL;PRAGMA user_version=10;CREATE TABLE synthetic(value TEXT);INSERT INTO synthetic VALUES('wal-committed');").unwrap();
    backup_v10_database(&source, &backup).unwrap();
    let copy = Connection::open(&backup).unwrap();
    assert_eq!(
        copy.query_row("SELECT value FROM synthetic", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "wal-committed"
    );
    drop(copy);
    backup_v10_database(&source, &backup).unwrap();
    drop(live);
    fs::remove_file(source).unwrap();
    fs::remove_file(backup).unwrap();
    fs::remove_dir(dir).unwrap();
}
#[test]
fn parent_cycles_and_evidence_mutation_rejected() {
    let mut db = database();
    let (p, c) = package(
        &db,
        json!([project_op(),node_op("n","task"),{"entity":"evidence","action":"append","id":"e","data":{"node_id":"n","note":"Synthetic checked output"}}]),
    );
    apply_prepared(&mut db, &p, &c, true).unwrap();
    assert!(db
        .execute(
            "UPDATE planning_evidence SET note='changed' WHERE id='e'",
            []
        )
        .is_err());
    let (mut p, _) = package(
        &db,
        json!([{"entity":"goal","action":"upsert","id":"g1","data":{"title":"A"}},{"entity":"goal","action":"upsert","id":"g2","data":{"title":"B","parent_id":"g1"}},{"entity":"goal","action":"upsert","id":"g1","data":{"parent_id":"g2"}}]),
    );
    p.package_id = "cycle".into();
    let c = serde_json::to_string(&p).unwrap();
    assert!(apply_prepared(&mut db, &p, &c, true).is_err());
    assert!(rows(&db, "SELECT * FROM planning_goals", &[])
        .unwrap()
        .is_empty());
}

#[test]
fn legacy_restore_is_allowed_only_without_planning_metadata_or_references() {
    for mode in ["plain", "estimate", "commitment", "evidence", "incoming"] {
        let mut db = database();
        let (p, c) = package(&db, json!([project_op(), node_op("n", "task")]));
        apply_prepared(&mut db, &p, &c, true).unwrap();
        let tree = row(&db, "work_nodes", "id", "n").unwrap().unwrap()["tree_id"]
            .as_str()
            .unwrap()
            .to_owned();
        match mode {
            "estimate" => {
                db.execute("UPDATE work_nodes SET estimate_minutes=0 WHERE id='n'", [])
                    .unwrap();
            }
            "commitment" => {
                db.execute("INSERT INTO planning_commitments(id,node_id,week_start,created_at,updated_at) VALUES('c','n','2026-10-19','now','now')", []).unwrap();
            }
            "evidence" => {
                db.execute("INSERT INTO planning_evidence(id,node_id,note,recorded_at) VALUES('e','n','Synthetic evidence','now')", []).unwrap();
            }
            _ => {}
        }
        let mut nodes = json!([{"id":"n","title":"Restored synthetic","status":"not_started","positionX":0,"positionY":0,"createdAt":"now","updatedAt":"now"}]);
        if mode == "incoming" {
            nodes[0]["plannedStart"] = json!("2026-10-19");
        }
        let before = snapshot(&db, Path::new("exchange")).unwrap();
        let result = db.execute("INSERT INTO work_tree_restore_requests(id,tree_id,nodes_json,edges_json,created_at) VALUES('r',?1,?2,'[]','now')", params![tree, nodes.to_string()]);
        if mode == "plain" {
            result.unwrap();
            assert_eq!(
                row(&db, "work_nodes", "id", "n").unwrap().unwrap()["title"],
                "Restored synthetic"
            );
        } else {
            assert!(
                result
                    .unwrap_err()
                    .to_string()
                    .contains("不能使用旧版整图撤销"),
                "{mode}"
            );
            let after = snapshot(&db, Path::new("exchange")).unwrap();
            assert_eq!(before["revision"], after["revision"]);
            assert_eq!(before["nodes"], after["nodes"]);
        }
    }
}

#[test]
fn actual_node_state_and_accepted_evidence_require_personal_confirmation() {
    for status in ["in_progress", "completed", "skipped", "not_started"] {
        let mut db = database();
        let (p, c) = package(&db, json!([project_op(), node_op("n", "task")]));
        apply_prepared(&mut db, &p, &c, true).unwrap();
        if status == "not_started" {
            db.execute("UPDATE work_nodes SET status='completed' WHERE id='n'", [])
                .unwrap();
        }
        let (mut p, _) = package(
            &db,
            json!([{"entity":"node","action":"upsert","id":"n","data":{"status":status}}]),
        );
        p.package_id = format!("status-{status}");
        p.source = "codex".into();
        let c = serde_json::to_string(&p).unwrap();
        let (_, risks) = simulate(&mut db, &p, &c).unwrap();
        assert!(
            risks
                .iter()
                .any(|r| r.contains("实际状态/进度变化需本人核实")),
            "{status}"
        );
        let rev = state(&db).unwrap().1;
        assert!(apply_prepared(&mut db, &p, &c, false).is_err());
        assert_eq!(state(&db).unwrap().1, rev);
        apply_prepared(&mut db, &p, &c, true).unwrap();
    }
    let mut db = database();
    let (p, c) = package(
        &db,
        json!([project_op(), node_op("n", "task"), {"entity":"evidence","action":"append","id":"e","data":{"node_id":"n","note":"Synthetic evidence","verification":"accepted"}}]),
    );
    assert!(apply_prepared(&mut db, &p, &c, false).is_err());
    assert_eq!(state(&db).unwrap().1, 0);
}

#[test]
fn exchange_creation_requires_a_safe_existing_parent() {
    let db = database();
    let unique: String = db
        .query_row("SELECT lower(hex(randomblob(12)))", [], |r| r.get(0))
        .unwrap();
    let root = std::env::temp_dir().join(format!("scheduleos-exchange-{unique}"));
    fs::create_dir(&root).unwrap();
    let nested = root.join("missing-parent").join("exchange");
    db.execute(
        "UPDATE planning_state SET exchange_directory=?1",
        [nested.to_string_lossy().as_ref()],
    )
    .unwrap();
    assert!(exchange_directory(&db, &root, true).is_err());
    assert!(!root.join("missing-parent").exists());
    let target = root.join("exchange");
    db.execute("UPDATE planning_state SET exchange_directory=NULL", [])
        .unwrap();
    let readonly = exchange_directory(&db, &root, false).unwrap();
    assert_eq!(readonly, target);
    assert!(!target.exists());
    let created = exchange_directory(&db, &root, true).unwrap();
    assert_eq!(created, target.canonicalize().unwrap());
    fs::remove_dir(target).unwrap();
    fs::remove_dir(root).unwrap();
}

#[cfg(windows)]
#[test]
fn exchange_junction_is_rejected_before_any_outside_directory_is_created() {
    use std::os::windows::process::CommandExt;
    let db = database();
    let unique: String = db
        .query_row("SELECT lower(hex(randomblob(12)))", [], |r| r.get(0))
        .unwrap();
    let root = std::env::temp_dir().join(format!("scheduleos-junction-{unique}"));
    let outside = std::env::temp_dir().join(format!("scheduleos-outside-{unique}"));
    fs::create_dir(&root).unwrap();
    fs::create_dir(&outside).unwrap();
    let link = root.join("link");
    let quote = |p: &Path| p.to_string_lossy().replace('\'', "''");
    let command = format!("$ErrorActionPreference='Stop'; New-Item -ItemType Junction -Path '{}' -Target '{}' | Out-Null", quote(&link), quote(&outside));
    let output = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", &command])
        .creation_flags(0x08000000)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let target = link.join("exchange");
    db.execute(
        "UPDATE planning_state SET exchange_directory=?1",
        [target.to_string_lossy().as_ref()],
    )
    .unwrap();
    assert!(exchange_directory(&db, &root, true)
        .unwrap_err()
        .contains("符号链接"));
    assert!(!outside.join("exchange").exists());
    assert!(write_snapshot(&db, &link).is_err());
    assert!(!outside.join("snapshot.json").exists());
    fs::remove_dir(link).unwrap();
    fs::remove_dir(outside).unwrap();
    fs::remove_dir(root).unwrap();
}

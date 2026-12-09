use super::*;
use crate::master_lock;
use chrono::{FixedOffset, SecondsFormat, Utc};

mod workspace;

const PROFILE: &str = "ielts";

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Binding {
    project_id: String,
    agenda_id: String,
    allow_write: bool,
}

fn binding(db: &Connection) -> Result<Option<Binding>, String> {
    db.query_row(
        "SELECT project_id,agenda_id,allow_write FROM dot_binding WHERE singleton=1",
        [],
        |r| {
            Ok(Binding {
                project_id: r.get(0)?,
                agenda_id: r.get(1)?,
                allow_write: r.get(2)?,
            })
        },
    )
    .optional()
    .map_err(err)
}

fn project(db: &Connection, id: &str) -> Result<Option<Value>, String> {
    Ok(rows(
        db,
        "SELECT id,name AS title,status FROM projects WHERE id=?1 AND archived_at IS NULL",
        &[&id],
    )?
    .pop())
}

fn exam(db: &Connection, id: &str) -> Result<Option<Value>, String> {
    Ok(rows(
        db,
        "SELECT id,title,scheduled_date,start_minute,end_minute,duration_minutes,status
         FROM agenda_items WHERE id=?1",
        &[&id],
    )?
    .pop())
}

fn resolve(db: &Connection, binding: &Binding) -> Result<(Value, Value), String> {
    let project = project(db, &binding.project_id)?
        .ok_or("绑定的项目已不存在或已归档。请在设置中重新绑定。")?;
    let exam =
        exam(db, &binding.agenda_id)?.ok_or("绑定的考试议程已不存在。请在设置中重新绑定。")?;
    Ok((project, exam))
}

pub(super) fn read_ielts(db: &mut Connection) -> Result<Value, String> {
    let tx = db.transaction().map_err(err)?;
    let (master, revision, _) = state(&tx)?;
    let binding =
        binding(&tx)?.ok_or("尚未绑定雅思试点。请在设置 > Dot 联动中选择项目和考试议程。")?;
    let (project, exam) = resolve(&tx, &binding)?;
    let nodes = rows(
        &tx,
        "SELECT n.id,n.title,n.node_type,n.status,n.planned_start,n.planned_end,n.deadline,n.metadata
         FROM work_nodes n JOIN work_trees t ON t.id=n.tree_id
         WHERE t.project_id=?1 AND n.node_type IN ('task','milestone')
           AND NOT (n.status='skipped' AND n.include_in_progress=0)
         ORDER BY n.created_at,n.id",
        &[&binding.project_id],
    )?.into_iter().map(|node| {
        let mut projected = plan_row(node, "node")?;
        let data = projected.as_object_mut().ok_or("行动记录无效。")?;
        data.remove("metadata");
        if data.contains_key("metadata_warning") {
            data.insert("metadata_warning".into(), json!(true));
        }
        Ok(projected)
    }).collect::<Result<Vec<_>, String>>()?;
    let mut schedules = rows(
        &tx,
        "SELECT s.id,s.scheduled_date,s.status,s.work_node_id,s.target_node_ids
         FROM project_schedules s
         WHERE s.project_id=?1 ORDER BY s.scheduled_date,s.id",
        &[&binding.project_id],
    )?;
    let node_ids: std::collections::HashSet<_> = nodes
        .iter()
        .filter_map(|node| node["id"].as_str())
        .collect();
    for schedule in &mut schedules {
        let data = schedule.as_object_mut().ok_or("正式安排记录无效。")?;
        let direct = data.remove("work_node_id").unwrap_or(Value::Null);
        let targets = data.remove("target_node_ids").unwrap_or(Value::Null);
        let targets: Vec<Value> =
            serde_json::from_str(targets.as_str().ok_or("安排节点引用无效。")?).map_err(err)?;
        let mut seen = std::collections::HashSet::new();
        let links: Vec<_> = std::iter::once(&direct)
            .chain(&targets)
            .filter_map(Value::as_str)
            .filter(|id| node_ids.contains(*id) && seen.insert(*id))
            .collect();
        data.insert("node_ids".into(), json!(links));
    }
    let queried_at = Utc::now()
        .with_timezone(&FixedOffset::east_opt(8 * 3600).unwrap())
        .to_rfc3339_opts(SecondsFormat::Secs, false);
    Ok(json!({
        "protocol_version": 1, "profile": PROFILE, "master_id": master, "revision": revision,
        "queried_at": queried_at, "timezone": "Asia/Shanghai", "write_enabled": binding.allow_write,
        "project": project, "exam": exam, "nodes": nodes, "schedules": schedules
    }))
}

fn eligible_node(db: &Connection, node_id: &str, project_id: &str) -> Result<Value, String> {
    rows(
        db,
        "SELECT n.title,n.metadata FROM work_nodes n JOIN work_trees t ON t.id=n.tree_id
         WHERE n.id=?1 AND t.project_id=?2 AND n.node_type IN ('task','milestone')
           AND n.status IN ('not_started','in_progress','blocked')",
        &[&node_id, &project_id],
    )?
    .pop()
    .ok_or_else(|| "只能修改绑定项目下已有、未完成且未跳过的行动或里程碑。".into())
}

fn reference_of(node: &Value) -> Result<Value, String> {
    Ok(plan_row(node.clone(), "node")?[REFERENCE_DATE].clone())
}

pub(super) fn set_reference(db: &mut Connection, args: &[String]) -> Result<Value, String> {
    let [node_id, date, master_id, base, request_id] = args else {
        return Err("用法：--dot-set-reference ielts <node_id> <YYYY-MM-DD> <master_id> <base_revision> <request_id>".into());
    };
    let base_revision: i64 = base
        .parse()
        .ok()
        .filter(|v| *v >= 0)
        .ok_or("主本基线修订无效。")?;
    if !valid_id(node_id) || !valid_id(master_id) || !valid_id(request_id) || !date_valid(date) {
        return Err("节点、主本、请求 ID 或参考日期格式无效。".into());
    }
    let package = PlanPackage {
        protocol_version: 1,
        package_id: request_id.clone(),
        master_id: master_id.clone(),
        base_revision,
        source: "codex".into(),
        summary: "Dot 雅思试点：调整一条参考日期".into(),
        operations: vec![Operation {
            entity: "node".into(),
            action: "upsert".into(),
            id: node_id.clone(),
            data: Map::from_iter([(REFERENCE_DATE.into(), json!(date))]),
        }],
    };
    validate_package(&package)?;
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(err)?;
    let (master, revision, _) = state(&tx)?;
    if master != *master_id {
        return Err("Dot 主本 ID 不匹配。请重新读取，勿覆盖。".into());
    }
    let binding = binding(&tx)?
        .filter(|binding| binding.allow_write)
        .ok_or("Dot 参考日期回写未开启。")?;
    let (_, exam) = resolve(&tx, &binding)?;
    if exam["status"] != "scheduled" {
        return Err("绑定的考试议程未排期或已取消，不能回写。".into());
    }

    let canonical = serde_json::to_string(&json!({
        "package": package, "project_id": binding.project_id, "agenda_id": binding.agenda_id
    }))
    .map_err(err)?;
    let previous: Option<(String, String)> = tx
        .query_row(
            "SELECT request_json,receipt_json FROM dot_reference_receipts WHERE request_id=?1",
            [request_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(err)?;
    if let Some((request, result)) = previous {
        if request != canonical {
            return Err("请求 ID 已用于不同的写入内容或绑定。".into());
        }
        let mut receipt: Value = serde_json::from_str(&result).map_err(err)?;
        receipt["already_applied"] = json!(true);
        return Ok(receipt);
    }
    if revision != base_revision {
        return Err(format!(
            "计划已变化：读取基线 {base_revision}，当前修订 {revision}。未写入，请重新核对。"
        ));
    }
    let before = eligible_node(&tx, node_id, &binding.project_id)?;
    let old = reference_of(&before)?;
    if old != *date {
        apply_confirmed_ops(&tx, &package, false)?;
    }
    let after = eligible_node(&tx, node_id, &binding.project_id)?;
    let saved_date = reference_of(&after)?;
    if saved_date != *date {
        return Err("参考日期读回不一致，已回滚。".into());
    }
    let receipt = json!({
        "protocol_version": 1, "profile": PROFILE, "master_id": master, "revision": state(&tx)?.1,
        "request_id": request_id, "node_id": node_id, "title": after["title"],
        "old_reference_date": old, "new_reference_date": saved_date, "already_applied": false
    });
    tx.execute(
        "INSERT INTO dot_reference_receipts(request_id,request_json,receipt_json) VALUES(?1,?2,?3)",
        params![
            request_id,
            canonical,
            serde_json::to_string(&receipt).map_err(err)?
        ],
    )
    .map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(receipt)
}

pub(crate) fn cli(config: &Path, command: &str, args: &[String]) -> Result<Value, String> {
    if command == "--dot-add-agenda" {
        let [profile, rest @ ..] = args else {
            return Err("请指定 workspace。".into());
        };
        return if profile == "workspace" {
            workspace::add_agenda(config, rest)
        } else {
            Err("临时日程只支持 workspace。".into())
        };
    }
    let readonly = match command {
        "--dot-read" => true,
        "--dot-set-reference" => false,
        _ => return Err("未知 Dot 命令。".into()),
    };
    let [profile, rest @ ..] = args else {
        return Err("请指定试点 ielts。".into());
    };
    if readonly && profile == "workspace" {
        return workspace::read(config, rest);
    }
    if profile != PROFILE {
        return Err("当前仅支持 Dot 试点 ielts。".into());
    }
    if readonly && !rest.is_empty() {
        return Err("用法：--dot-read ielts".into());
    }
    if !readonly && rest.len() != 5 {
        return Err("用法：--dot-set-reference ielts <node_id> <YYYY-MM-DD> <master_id> <base_revision> <request_id>".into());
    }
    let path = config.join(crate::DATABASE_FILE);
    if !path.is_file() {
        return Err(
            "此 Windows 用户的 ScheduleOS 主本不可用。请用同一用户打开 ScheduleOS 核对。".into(),
        );
    }
    let _guard = master_lock::try_acquire(config, !readonly)?;
    master_lock::refuse_staged_restore(config)?;
    let mut db =
        open_db(&path, readonly).map_err(|_| "无法打开 ScheduleOS 主本；请确认应用及本机权限。")?;
    let schema: u64 = db
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(err)?;
    if schema != crate::PACKAGE_SCHEMA_VERSION {
        return Err("ScheduleOS 主本版本与 Dot 命令不匹配。请先用相应版本打开应用。".into());
    }
    if readonly {
        read_ielts(&mut db)
    } else {
        set_reference(&mut db, rest)
    }
}

pub(crate) fn run_cli(identifier: &str) {
    let mut args = std::env::args_os().skip(1);
    let Some(command) = args.next() else { return };
    let Some(command) = command.to_str().filter(|s| {
        matches!(
            *s,
            "--dot-read" | "--dot-set-reference" | "--dot-add-agenda"
        )
    }) else {
        return;
    };
    let result = (|| {
        let root = dirs::config_dir().ok_or("无法定位此用户的 ScheduleOS 主本。")?;
        let args: Vec<String> = args
            .map(|arg| arg.into_string().map_err(|_| "Dot 命令参数无效。"))
            .collect::<Result<_, _>>()?;
        cli(&root.join(identifier), command, &args)
    })();
    match result {
        Ok(value) => println!("{value}"),
        Err(message) => {
            eprintln!("{}", json!({"protocol_version":1, "error":message}));
            std::process::exit(2);
        }
    }
    std::process::exit(0);
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum SettingsRequest {
    List,
    SetWorkspace { read: bool, write: bool },
    ClearLegacy,
}

pub(super) fn settings_at(config: &Path, request: SettingsRequest) -> Result<Value, String> {
    use rusqlite::TransactionBehavior::{Deferred, Immediate};
    let readonly = matches!(request, SettingsRequest::List);
    let _guard = master_lock::try_acquire(config, !readonly)?;
    master_lock::refuse_staged_restore(config)?;
    let mut db = open_db(&config.join(crate::DATABASE_FILE), readonly)?;
    let tx = db
        .transaction_with_behavior(if readonly { Deferred } else { Immediate })
        .map_err(err)?;
    match request {
        SettingsRequest::List => {}
        SettingsRequest::SetWorkspace { read, write } => {
            if write && (!read || !workspace::permitted(&tx, workspace::READ)?) {
                return Err("请先单独开启 Dot 读取，再开启新增权限。".into());
            }
            let mut changed = false;
            for (key, allowed) in [(workspace::READ, read), (workspace::WRITE, write)] {
                if allowed != workspace::permitted(&tx, key)? {
                    tx.execute(
                        "INSERT INTO app_settings(key,value,updated_at) VALUES(?1,?2,?3)
                         ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at",
                        params![key, allowed.to_string(), now(&tx)?],
                    ).map_err(err)?;
                    changed = true;
                }
            }
            if changed {
                tx.execute(
                    "UPDATE planning_state SET revision=revision+1 WHERE singleton=1",
                    [],
                )
                .map_err(err)?;
            }
        }
        SettingsRequest::ClearLegacy => {
            tx.execute("DELETE FROM dot_binding WHERE singleton=1", [])
                .map_err(err)?;
        }
    }
    let (themes, reference_unavailable) = match crate::reference::live_titles(config) {
        Ok(themes) => (themes, false),
        Err(_) => (vec![], true),
    };
    let result = json!({
        "scopes": workspace::source_list(themes.iter().map(|(id, title)| (id.as_str(), title.as_str())), &workspace::folders(&tx)?),
        "workspace_read": workspace::permitted(&tx, workspace::READ)?,
        "workspace_write": workspace::permitted(&tx, workspace::WRITE)?,
        "legacy_binding": binding(&tx)?.is_some(),
        "reference_unavailable": reference_unavailable
    });
    tx.commit().map_err(err)?;
    Ok(result)
}

#[tauri::command]
pub(crate) fn handle_dot_settings(
    app: AppHandle,
    window: WebviewWindow,
    request: SettingsRequest,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Dot 联动设置仅供主窗口使用。".into());
    }
    settings_at(&app.path().app_config_dir().map_err(err)?, request)
}

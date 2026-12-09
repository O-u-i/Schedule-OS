use crate::private_output::{is_link_or_reparse, reject_git_worktree};
use rusqlite::{
    params,
    types::{Value as SqlValue, ValueRef},
    Connection, OpenFlags, OptionalExtension,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State, WebviewWindow};

pub(crate) mod dot;

const MAX_BYTES: u64 = 2 * 1024 * 1024;
const APPOINTMENT_START: &str = "appointment_start_minute";
const REFERENCE_DATE: &str = "reference_date";
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct PlanPackage {
    protocol_version: u32,
    package_id: String,
    master_id: String,
    base_revision: i64,
    source: String,
    summary: String,
    operations: Vec<Operation>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Operation {
    entity: String,
    action: String,
    id: String,
    data: Map<String, Value>,
}
#[derive(Clone)]
struct Prepared {
    package: PlanPackage,
    canonical: String,
    file: Option<PathBuf>,
}
#[derive(Default)]
pub struct PlanningBridge {
    previews: Mutex<HashMap<String, Prepared>>,
}

fn err(e: impl std::fmt::Display) -> String {
    format!("计划操作失败：{e}")
}
fn now(db: &Connection) -> Result<String, String> {
    db.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')", [], |r| {
        r.get(0)
    })
    .map_err(err)
}
fn state(db: &Connection) -> Result<(String, i64, i64), String> {
    db.query_row(
        "SELECT master_id,revision,last_exported_revision FROM planning_state WHERE singleton=1",
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )
    .map_err(err)
}
fn package_applied(db: &Connection, package_id: &str) -> Result<bool, String> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM planning_receipts WHERE package_id=?1)",
        [package_id],
        |row| row.get(0),
    )
    .map_err(err)
}
fn open_db(path: &Path, readonly: bool) -> Result<Connection, String> {
    let flags = if readonly {
        OpenFlags::SQLITE_OPEN_READ_ONLY
    } else {
        OpenFlags::SQLITE_OPEN_READ_WRITE
    };
    let db = Connection::open_with_flags(path, flags).map_err(err)?;
    db.busy_timeout(std::time::Duration::from_secs(5))
        .map_err(err)?;
    db.execute_batch("PRAGMA foreign_keys=ON;").map_err(err)?;
    Ok(db)
}

fn legacy_import_metadata(raw: &str) -> Option<Map<String, Value>> {
    let fields = raw.strip_prefix('{')?.strip_suffix('}')?.split(',').collect::<Vec<_>>();
    if fields.len() != 3 { return None; }
    let source = fields[0].strip_prefix("source:")?;
    let conversation = fields[1].strip_prefix("conversationId:")?;
    let sequence = fields[2].strip_prefix("sequence:")?.parse::<u64>().ok()?;
    let uuid = conversation.as_bytes();
    if source.is_empty()
        || source.chars().any(|c| c.is_control() || matches!(c, ',' | '{' | '}' ))
        || uuid.len() != 36
        || !uuid.iter().enumerate().all(|(i, byte)| {
            if [8, 13, 18, 23].contains(&i) { *byte == b'-' } else { byte.is_ascii_hexdigit() }
        })
    { return None; }
    let mut metadata = Map::new();
    metadata.insert("source".into(), json!(source));
    metadata.insert("conversationId".into(), json!(conversation));
    metadata.insert("sequence".into(), json!(sequence));
    metadata.insert("legacy_raw".into(), json!(raw));
    Some(metadata)
}
pub fn backup_before_migration(app: &AppHandle) -> Result<(), String> {
    let config = app.path().app_config_dir().map_err(err)?;
    backup_v10_database(
        &config.join(super::DATABASE_FILE),
        &config.join("personal-schedule-os.pre-v11.sqlite3"),
    )
}
fn backup_v10_database(database: &Path, backup: &Path) -> Result<(), String> {
    if !database.is_file() || backup.exists() {
        return Ok(());
    }
    let db = open_db(database, true)?;
    let version: i64 = db
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(err)?;
    if version < 11 {
        // VACUUM INTO includes committed WAL content; copying the main file alone does not.
        db.execute("VACUUM INTO ?1", [backup.to_string_lossy().as_ref()])
            .map_err(|e| format!("创建 v11 一致安全副本失败：{e}"))?;
    }
    Ok(())
}
fn rows(db: &Connection, sql: &str, args: &[&dyn rusqlite::ToSql]) -> Result<Vec<Value>, String> {
    let mut s = db.prepare(sql).map_err(err)?;
    let names = s
        .column_names()
        .iter()
        .map(|s| s.to_string())
        .collect::<Vec<_>>();
    let mapped = s
        .query_map(args, |r| {
            let mut out = Map::new();
            for (i, name) in names.iter().enumerate() {
                let v = match r.get_ref(i)? {
                    ValueRef::Null => Value::Null,
                    ValueRef::Integer(v) => json!(v),
                    ValueRef::Real(v) => json!(v),
                    ValueRef::Text(v) => json!(String::from_utf8_lossy(v)),
                    ValueRef::Blob(_) => Value::Null,
                };
                out.insert(name.clone(), v);
            }
            Ok(Value::Object(out))
        })
        .map_err(err)?;
    mapped.collect::<Result<Vec<_>, _>>().map_err(err)
}
fn row(db: &Connection, table: &str, key: &str, id: &str) -> Result<Option<Value>, String> {
    Ok(
        rows(db, &format!("SELECT * FROM {table} WHERE {key}=?1"), &[&id])?
            .into_iter()
            .next(),
    )
}
fn node_metadata(data: &Map<String, Value>) -> Result<Map<String, Value>, String> {
    let raw = match data.get("metadata") {
        None => "{}",
        Some(Value::String(raw)) => raw,
        _ => return Err("行动元数据类型无效；已保留原数据。".into()),
    };
    serde_json::from_str::<Value>(raw)
        .ok()
        .and_then(|value| value.as_object().cloned())
        .or_else(|| legacy_import_metadata(raw))
        .ok_or_else(|| "行动元数据损坏；已保留原数据，无法读取或修改固定开始时间。".into())
}
fn validate_appointment_minute(value: &Value) -> Result<(), String> {
    if !value.is_null() && value.as_i64().is_none_or(|minute| !(0..=1439).contains(&minute)) {
        return Err("固定开始时间必须为空或 0–1439 的整数分钟。".into());
    }
    Ok(())
}
fn appointment_minute(data: &Map<String, Value>) -> Result<Value, String> {
    let value = node_metadata(data)?.get(APPOINTMENT_START).cloned().unwrap_or(Value::Null);
    validate_appointment_minute(&value)?;
    Ok(value)
}
fn plan_row(mut value: Value, entity: &str) -> Result<Value, String> {
    if entity == "node" {
        let data = value.as_object_mut().ok_or("行动记录无效。")?;
        // Legacy graph metadata was not JSON-validated. Preserve it verbatim;
        // one unreadable extension must not lock every plan and backup export.
        // Mutations still use strict appointment_minute validation below.
        match appointment_minute(data) {
            Ok(minute) => { data.insert(APPOINTMENT_START.into(), minute); }
            Err(warning) => {
                data.insert(APPOINTMENT_START.into(), Value::Null);
                data.insert("metadata_warning".into(), json!(warning));
            }
        }
        let reference = node_metadata(data).ok().and_then(|metadata| metadata.get(REFERENCE_DATE).cloned()).filter(|value| value.as_str().is_some_and(date_valid)).unwrap_or(Value::Null);
        data.insert(REFERENCE_DATE.into(), reference);
    }
    Ok(value)
}
fn snapshot(db: &Connection, exchange: &Path) -> Result<Value, String> {
    // One SQLite read transaction prevents a mixed-revision multi-table snapshot.
    db.execute_batch("BEGIN DEFERRED").map_err(err)?;
    let result = snapshot_rows(db, exchange);
    db.execute_batch("ROLLBACK").map_err(err)?;
    result
}
fn snapshot_rows(db: &Connection, exchange: &Path) -> Result<Value, String> {
    let (master, revision, exported) = state(db)?;
    let snapshot_stale = !feedback_snapshot_is_current(db, exchange, &master, revision, exported);
    let nodes = rows(db,"SELECT n.*,t.project_id,(SELECT s.scheduled_date FROM project_schedules s WHERE s.work_node_id=n.id AND s.status!='cancelled' ORDER BY s.scheduled_date LIMIT 1) AS scheduled_date FROM work_nodes n JOIN work_trees t ON t.id=n.tree_id ORDER BY n.created_at,n.id",&[])?
        .into_iter().map(|node| plan_row(node, "node")).collect::<Result<Vec<_>, _>>()?;
    Ok(
        json!({"protocol_version":1,"master_id":master,"revision":revision,"exported_at":now(db)?,"exchange_directory":exchange.to_string_lossy(),"snapshot_stale":snapshot_stale,
 "goals":rows(db,"SELECT * FROM planning_goals ORDER BY created_at,id",&[])?,
 "projects":rows(db,"SELECT * FROM projects ORDER BY created_at,id",&[])?,
 "nodes":nodes,
 "commitments":rows(db,"SELECT * FROM planning_commitments ORDER BY week_start,id",&[])?,
 "budgets":rows(db,"SELECT * FROM planning_budgets ORDER BY week_start",&[])?,
 "constraints":rows(db,"SELECT * FROM planning_constraints ORDER BY day_of_week,start_minute,id",&[])?,
 "evidence":rows(db,"SELECT * FROM planning_evidence ORDER BY recorded_at,id",&[])?}),
    )
}
fn valid_id(s: &str) -> bool {
    !s.trim().is_empty()
        && s.len() <= 128
        && !s.chars().any(|c| c.is_control() || c == '/' || c == '\\')
}
fn date_valid(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 10
        || b[4] != b'-'
        || b[7] != b'-'
        || !b
            .iter()
            .enumerate()
            .all(|(i, x)| i == 4 || i == 7 || x.is_ascii_digit())
    {
        return false;
    }
    let y = s[0..4].parse::<u32>().unwrap_or(0);
    let m = s[5..7].parse::<u32>().unwrap_or(0);
    let d = s[8..10].parse::<u32>().unwrap_or(0);
    let days = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if y % 4 == 0 && (y % 100 != 0 || y % 400 == 0) {
                29
            } else {
                28
            }
        }
        _ => 0,
    };
    y >= 1 && d >= 1 && d <= days
}
fn text_value<'a>(data: &'a Map<String, Value>, key: &str) -> Result<Option<&'a str>, String> {
    match data.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Ok(Some(s)),
        _ => Err(format!("{key} 必须是文字或空值。")),
    }
}
fn validate_package(p: &PlanPackage) -> Result<(), String> {
    if p.protocol_version != 1
        || !valid_id(&p.package_id)
        || !valid_id(&p.master_id)
        || p.base_revision < 0
        || !matches!(p.source.as_str(), "codex" | "manual")
        || p.summary.len() > 2000
        || p.operations.is_empty()
        || p.operations.len() > 1000
    {
        return Err("计划包版本、标识、来源或操作数量无效。".into());
    }
    for op in &p.operations {
        if !valid_id(&op.id) {
            return Err("实体标识无效。".into());
        }
        let (_, _, allowed) = spec(&op.entity)?;
        let action = if op.entity == "evidence" {
            "append"
        } else {
            "upsert"
        };
        if op.action != action || op.data.keys().any(|k| !allowed.contains(&k.as_str())) {
            return Err(format!("{} 包含未允许的操作或字段。", op.entity));
        }
        for (k, v) in &op.data {
            if v.is_array() || v.is_object() || v.as_str().is_some_and(|s| s.len() > 20000) {
                return Err(format!("{k} 数据过大或类型无效。"));
            }
        }
        if let Some(value) = op.data.get(APPOINTMENT_START) {
            validate_appointment_minute(value)?;
        }
        for k in [
            "parent_id",
            "project_id",
            "goal_id",
            "node_id",
            "schedule_id",
        ] {
            if let Some(v) = text_value(&op.data, k)? {
                if !valid_id(v) {
                    return Err(format!("{k} 标识无效。"));
                }
            }
        }
        for k in [
            "planned_start",
            REFERENCE_DATE,
            "planned_end",
            "hard_deadline",
            "deadline",
            "week_start",
            "start_date",
            "end_date",
            "recurrence_start_date",
            "recurrence_end_date",
        ] {
            if let Some(v) = text_value(&op.data, k)? {
                if !date_valid(v) {
                    return Err(format!("{k} 日期无效。"));
                }
            }
        }
    }
    Ok(())
}
fn parse_package(bytes: &[u8]) -> Result<(PlanPackage, String), String> {
    if bytes.len() as u64 > MAX_BYTES {
        return Err("计划包超过 2 MiB。".into());
    }
    let p: PlanPackage =
        serde_json::from_slice(bytes).map_err(|e| format!("计划包 JSON 无效：{e}"))?;
    validate_package(&p)?;
    let canonical = serde_json::to_string(&p).map_err(err)?;
    Ok((p, canonical))
}
fn spec(entity: &str) -> Result<(&'static str, &'static str, &'static [&'static str]), String> {
    Ok(match entity {
        "goal" => (
            "planning_goals",
            "id",
            &[
                "parent_id",
                "title",
                "description",
                "success_criteria",
                "planned_start",
                "planned_end",
                "hard_deadline",
                "priority",
                "status",
            ],
        ),
        "project" => (
            "projects",
            "id",
            &[
                "goal_id",
                "name",
                "description",
                "status",
                "color",
                "custom_color",
                "project_type",
                "recurrence_kind",
                "recurrence_value",
                "recurrence_start_date",
                "recurrence_end_date",
                "recurrence_count",
                "recurrence_tracking_mode",
            ],
        ),
        "node" => (
            "work_nodes",
            "id",
            &[
                "project_id",
                "parent_id",
                "title",
                "description",
                "status",
                "node_type",
                "planned_start",
                "planned_end",
                "deadline",
                "estimate_minutes",
                "acceptance_criteria",
                "weight",
                "include_in_progress",
                "is_optional",
                "appointment_start_minute",
                REFERENCE_DATE,
            ],
        ),
        "commitment" => (
            "planning_commitments",
            "id",
            &["node_id", "week_start", "planned_minutes", "status"],
        ),
        "budget" => (
            "planning_budgets",
            "week_start",
            &["capacity_minutes", "note"],
        ),
        "constraint" => (
            "planning_constraints",
            "id",
            &[
                "title",
                "day_of_week",
                "start_minute",
                "end_minute",
                "start_date",
                "end_date",
                "status",
            ],
        ),
        "evidence" => (
            "planning_evidence",
            "id",
            &[
                "node_id",
                "schedule_id",
                "locator",
                "note",
                "source",
                "verification",
            ],
        ),
        _ => return Err("计划包实体不在白名单中。".into()),
    })
}
fn sql_value(v: &Value) -> Result<SqlValue, String> {
    Ok(match v {
        Value::Null => SqlValue::Null,
        Value::String(v) => SqlValue::Text(v.clone()),
        Value::Bool(v) => SqlValue::Integer(i64::from(*v)),
        Value::Number(v) => SqlValue::Integer(v.as_i64().ok_or("只接受整数。")?),
        _ => return Err("字段类型无效。".into()),
    })
}
fn validate_record(entity: &str, data: &Map<String, Value>, db: &Connection) -> Result<(), String> {
    if entity == "node" {
        let minute = data.get(APPOINTMENT_START).unwrap_or(&Value::Null);
        validate_appointment_minute(minute)?;
        if !minute.is_null() {
            let start = text_value(data, "planned_start")?.ok_or("固定开始时间必须有计划开始日期。")?;
            if !date_valid(start) || text_value(data, "planned_end")?.is_some_and(|end| end != start) {
                return Err("固定开始时间只能用于单日行动；计划结束日期须留空或等于开始日期。".into());
            }
        }
    }
    for key in [
        "parent_id",
        "goal_id",
        "project_id",
        "node_id",
        "schedule_id",
    ] {
        if let Some(value) = text_value(data, key)? {
            if !valid_id(value) {
                return Err(format!("{key} 标识无效。"));
            }
        }
    }
    for key in ["title", "name"] {
        if let Some(v) = data.get(key) {
            if v.as_str()
                .is_none_or(|s| s.trim().is_empty() || s.len() > 500)
            {
                return Err(format!("{key} 必须是非空文字。"));
            }
        }
    }
    for key in [
        "description",
        "success_criteria",
        "acceptance_criteria",
        "note",
        "locator",
        "source",
    ] {
        if data.get(key).is_some_and(|v| !v.is_string()) {
            return Err(format!("{key} 必须是文字。"));
        }
    }
    for (a, b) in [
        ("planned_start", "planned_end"),
        ("start_date", "end_date"),
        ("recurrence_start_date", "recurrence_end_date"),
    ] {
        if let (Some(x), Some(y)) = (text_value(data, a)?, text_value(data, b)?) {
            if x > y {
                return Err("计划结束不能早于开始。".into());
            }
        }
    }
    if entity == "budget" || entity == "commitment" {
        let w = data
            .get("week_start")
            .and_then(Value::as_str)
            .ok_or("请选择周一日期。")?;
        let monday: bool = db
            .query_row("SELECT strftime('%w',?1)='1'", [w], |r| r.get(0))
            .map_err(err)?;
        if !date_valid(w) || !monday {
            return Err("周开始日期必须是周一。".into());
        }
    }
    for key in ["estimate_minutes", "planned_minutes", "capacity_minutes"] {
        if let Some(v) = data.get(key) {
            if !v.is_null() && v.as_i64().is_none_or(|x| !(0..=10080).contains(&x)) {
                return Err(format!("{key} 必须为 0–10080 的整数。"));
            }
        }
    }
    for (key, minimum, maximum) in [
        ("weight", 1, 1000000),
        ("include_in_progress", 0, 1),
        ("is_optional", 0, 1),
        ("day_of_week", 1, 7),
        ("start_minute", 0, 1439),
        ("end_minute", 1, 1440),
    ] {
        if let Some(value) = data.get(key) {
            let number = value.as_i64().or_else(|| value.as_bool().map(i64::from));
            if number.is_none_or(|v| v < minimum || v > maximum) {
                return Err(format!("{key} 整数范围无效。"));
            }
        }
    }
    if entity == "constraint" && data["start_minute"].as_i64() >= data["end_minute"].as_i64() {
        return Err("固定时段结束必须晚于开始。".into());
    }
    if entity == "project" {
        let color = data["custom_color"].as_str().ok_or("项目颜色无效。")?;
        if color.len() != 7
            || !color.starts_with('#')
            || !color[1..].bytes().all(|v| v.is_ascii_hexdigit())
        {
            return Err("项目颜色必须是六位十六进制值。".into());
        }
        if data["recurrence_count"].as_i64().is_some_and(|v| v < 1) {
            return Err("周期次数必须为正整数。".into());
        }
    }
    if entity == "project" {
        if data["project_type"] == "recurring" {
            let kind = data["recurrence_kind"]
                .as_str()
                .ok_or("周期项目缺少周期类型。")?;
            let max = match kind {
                "weekly" => 7,
                "monthly" => 31,
                "interval" => 365,
                _ => return Err("周期类型无效。".into()),
            };
            if data["recurrence_value"]
                .as_i64()
                .is_none_or(|v| v < 1 || v > max)
                || data["recurrence_start_date"].is_null()
            {
                return Err("周期项目参数不完整。".into());
            }
            if !data["recurrence_end_date"].is_null() && !data["recurrence_count"].is_null() {
                return Err("周期截止与次数只能选一个。".into());
            }
        } else if data["recurrence_tracking_mode"] == "checkin" {
            return Err("打卡只适用于周期项目。".into());
        }
    }
    Ok(())
}
fn merge_op(
    db: &Connection,
    op: &Operation,
    time: &str,
    risks: &mut Vec<String>,
) -> Result<(), String> {
    let (table, key, _) = spec(&op.entity)?;
    let old = row(db, table, key, &op.id)?;
    if op.entity == "evidence" && old.is_some() {
        return Err("证据只可追加新记录。".into());
    }
    let mut data = old
        .as_ref()
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    let is_new = old.is_none();
    if is_new {
        let defaults = match op.entity.as_str() {
            "goal" => {
                json!({"id":op.id,"parent_id":null,"title":"","description":"","success_criteria":"","planned_start":null,"planned_end":null,"hard_deadline":null,"priority":"normal","status":"draft","created_at":time,"updated_at":time})
            }
            "project" => {
                json!({"id":op.id,"goal_id":null,"name":"","description":"","status":"active","color":"ocean","custom_color":"#2563EB","project_type":"long_term","recurrence_kind":null,"recurrence_value":null,"recurrence_start_date":null,"recurrence_end_date":null,"recurrence_count":null,"recurrence_tracking_mode":"node","created_at":time,"updated_at":time})
            }
            "node" => {
                json!({"id":op.id,"parent_id":null,"title":"","description":"","status":"not_started","weight":1,"include_in_progress":1,"is_optional":0,"node_type":"task","position_x":80,"position_y":80,"planned_start":null,"planned_end":null,"deadline":null,"estimate_minutes":null,"acceptance_criteria":"","created_at":time,"updated_at":time})
            }
            "commitment" => {
                json!({"id":op.id,"node_id":"","week_start":"","planned_minutes":null,"status":"proposed","created_at":time,"updated_at":time})
            }
            "budget" => {
                json!({"week_start":op.id,"capacity_minutes":null,"note":"","updated_at":time})
            }
            "constraint" => {
                json!({"id":op.id,"title":"","day_of_week":0,"start_minute":0,"end_minute":0,"start_date":null,"end_date":null,"status":"active","created_at":time,"updated_at":time})
            }
            "evidence" => {
                json!({"id":op.id,"node_id":"","schedule_id":null,"locator":"","note":"","source":"manual","verification":"pending","recorded_at":time})
            }
            _ => unreachable!(),
        };
        data = defaults.as_object().unwrap().clone();
    }
    for (k, v) in &op.data {
        data.insert(k.clone(), v.clone());
    }
    let old_minute = if op.entity == "node" {
        let minute = old.as_ref().and_then(Value::as_object).map(appointment_minute).transpose()?.unwrap_or(Value::Null);
        data.entry(APPOINTMENT_START).or_insert_with(|| minute.clone());
        minute
    } else {
        Value::Null
    };
    if is_new && op.entity == "budget" && !op.data.contains_key("capacity_minutes") {
        return Err("请提供周容量，未核验时明确填 null。".into());
    }
    if op.entity == "commitment" && data["status"] == "adopted" && data["planned_minutes"].is_null()
    {
        risks.push(format!("{}：采用尚未核验投入的行动。", op.id));
    }
    if op.entity == "node" {
        if is_new {
            let project = data.remove("project_id").ok_or("新节点缺少 project_id。")?;
            let tree: String = db
                .query_row(
                    "SELECT id FROM work_trees WHERE project_id=?1 AND view_key='default'",
                    [project.as_str().ok_or("project_id 无效。")?],
                    |r| r.get(0),
                )
                .map_err(|_| "项目或默认工作树不存在。")?;
            data.insert("tree_id".into(), json!(tree));
        } else if let Some(project) = data.remove("project_id") {
            let actual: String = db
                .query_row(
                    "SELECT project_id FROM work_trees WHERE id=?1",
                    [data["tree_id"].as_str().unwrap_or("")],
                    |r| r.get(0),
                )
                .map_err(err)?;
            if project != actual {
                return Err("不能把已有节点移动到另一项目。".into());
            }
        }
        if data["node_type"] == "container" {
            data.insert("include_in_progress".into(), json!(0));
        }
    }
    validate_record(&op.entity, &data, db)?;
    if op.entity == "node" {
        let minute = data.remove(APPOINTMENT_START).unwrap_or(Value::Null);
        if old_minute != minute || (!minute.is_null() && ["planned_start", "planned_end"].iter().any(|key| {
            op.data.contains_key(*key) && old.as_ref().and_then(|row| row.get(*key)) != data.get(*key)
        })) {
            risks.push(format!("{}：改变固定开始时间。", op.id));
        }
        if op.data.contains_key(APPOINTMENT_START) {
            let mut metadata = node_metadata(&data)?;
            if minute.is_null() {
                metadata.remove(APPOINTMENT_START);
            } else {
                metadata.insert(APPOINTMENT_START.into(), minute);
            }
            data.insert("metadata".into(), json!(serde_json::to_string(&metadata).map_err(err)?));
        }
        let reference = data.remove(REFERENCE_DATE);
        if let Some(reference) = reference {
            let mut metadata = node_metadata(&data)?;
            if reference.is_null() { metadata.remove(REFERENCE_DATE); }
            else { metadata.insert(REFERENCE_DATE.into(), reference); }
            data.insert("metadata".into(), json!(serde_json::to_string(&metadata).map_err(err)?));
        }
    }
    for k in [
        "hard_deadline",
        "deadline",
        "success_criteria",
        "acceptance_criteria",
    ] {
        if op.data.contains_key(k) && old.as_ref().and_then(|x| x.get(k)) != data.get(k) {
            risks.push(format!("{}：改变目标、验收或硬截止（{}）。", op.id, k));
        }
    }
    if op.entity == "goal"
        && (is_new
            || op
                .data
                .iter()
                .any(|(k, v)| old.as_ref().and_then(|x| x.get(k)) != Some(v)))
    {
        risks.push(format!("{}：新建或改变方向/成果。", op.id));
    }
    if op.data.get("priority").is_some_and(|v| {
        v == "high" || old.as_ref().and_then(|x| x.get("priority")) == Some(&json!("high"))
    }) {
        risks.push(format!("{}：改变重要优先级。", op.id));
    }
    if op.entity == "constraint"
        && (data["status"] == "active" || old.as_ref().is_some_and(|x| x["status"] == "active"))
    {
        risks.push(format!("{}：改变固定时段约束。", op.id));
    }
    if op.entity == "evidence" && data["verification"] == "accepted" {
        risks.push(format!("{}：接受执行证据需本人核实。", op.id));
    }
    if op.entity == "node"
        && data["node_type"] != "container"
        && ((op.data.contains_key("status")
            && old
                .as_ref()
                .map(|x| &x["status"])
                .unwrap_or(&json!("not_started"))
                != &data["status"])
            || ["weight", "include_in_progress"].iter().any(|k| {
                old.as_ref()
                    .is_some_and(|x| op.data.contains_key(*k) && x[*k] != data[*k])
            }))
    {
        risks.push(format!("{}：实际状态/进度变化需本人核实。", op.id));
    }
    if op.entity == "project"
        && !is_new
        && op
            .data
            .get("name")
            .is_some_and(|v| old.as_ref().unwrap()["name"] != *v)
    {
        risks.push(format!("{}：改变已有项目目标名称。", op.id));
    }
    if op.entity != "evidence" {
        data.insert("updated_at".into(), json!(time));
    }
    let mut keys = data.keys().cloned().collect::<Vec<_>>();
    if !is_new {
        keys.retain(|k| k != key && k != "created_at"); // Preserve every unspecified historical/layout field.
        keys.retain(|k| {
            op.data.contains_key(k)
                || (op.entity == "node" && k == "metadata" && (op.data.contains_key(APPOINTMENT_START) || op.data.contains_key(REFERENCE_DATE)))
                || k == "updated_at"
                || (op.entity == "node"
                    && k == "include_in_progress"
                    && data["node_type"] == "container")
        });
    }
    let values = keys
        .iter()
        .map(|k| sql_value(&data[k]))
        .collect::<Result<Vec<_>, _>>()?;
    if is_new {
        let placeholders = (1..=keys.len())
            .map(|i| format!("?{i}"))
            .collect::<Vec<_>>()
            .join(",");
        db.execute(
            &format!(
                "INSERT INTO {table} ({}) VALUES ({placeholders})",
                keys.join(",")
            ),
            rusqlite::params_from_iter(values),
        )
        .map_err(err)?;
    } else if !keys.is_empty() {
        let updates = keys
            .iter()
            .enumerate()
            .map(|(i, k)| format!("{k}=?{}", i + 1))
            .collect::<Vec<_>>()
            .join(",");
        let mut vals = values;
        vals.push(SqlValue::Text(op.id.clone()));
        db.execute(
            &format!("UPDATE {table} SET {updates} WHERE {key}=?{}", vals.len()),
            rusqlite::params_from_iter(vals),
        )
        .map_err(err)?;
    }
    if op.entity == "evidence" {
        let valid:bool=db.query_row("SELECT NOT EXISTS(SELECT 1 FROM planning_evidence e JOIN project_schedules s ON s.id=e.schedule_id JOIN work_nodes n ON n.id=e.node_id JOIN work_trees t ON t.id=n.tree_id WHERE e.id=?1 AND s.project_id<>t.project_id)",[&op.id],|r|r.get(0)).map_err(err)?;
        if !valid {
            return Err("证据安排必须属于节点所在项目。".into());
        }
    }
    Ok(())
}
fn adopted_totals(db: &Connection) -> Result<HashMap<String, i64>, String> {
    let mut s=db.prepare("SELECT week_start,COALESCE(SUM(planned_minutes),0) FROM planning_commitments WHERE status='adopted' GROUP BY week_start").map_err(err)?;
    let data = s
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
        .map_err(err)?;
    data.collect::<Result<HashMap<_, _>, _>>().map_err(err)
}
fn apply_ops(db: &Connection, p: &PlanPackage) -> Result<Vec<String>, String> {
    let before = adopted_totals(db)?;
    let mut risks = Vec::new();
    let time = now(db)?;
    for op in &p.operations {
        merge_op(db, op, &time, &mut risks)?;
    }
    for (week, minutes) in adopted_totals(db)? {
        if minutes > *before.get(&week).unwrap_or(&0) {
            risks.push(format!("{week}：已采用周投入增加到 {minutes} 分钟。"));
        }
    }
    risks.sort();
    risks.dedup();
    Ok(risks)
}
fn check_base(db: &Connection, p: &PlanPackage, canonical: &str) -> Result<bool, String> {
    let (master, revision, _) = state(db)?;
    if p.master_id != master {
        return Err("计划包主本 ID 不匹配。".into());
    }
    let receipt: Option<String> = db
        .query_row(
            "SELECT package_json FROM planning_receipts WHERE package_id=?1",
            [&p.package_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    if let Some(existing) = receipt {
        if existing != canonical {
            return Err("包 ID 已用于不同内容。".into());
        }
        return Ok(true);
    }
    if p.base_revision != revision {
        return Err(format!(
            "计划已变化：包基线 {}，当前修订 {revision}。请重新生成或预览。",
            p.base_revision
        ));
    }
    Ok(false)
}
fn simulate(
    db: &mut Connection,
    p: &PlanPackage,
    canonical: &str,
) -> Result<(bool, Vec<String>), String> {
    simulate_preview(db, p, canonical, Path::new("exchange"))
        .map(|preview| (preview.already_applied, preview.risks))
}
struct SimulatedPreview {
    master_id: String,
    current_revision: i64,
    already_applied: bool,
    risks: Vec<String>,
    changes: Vec<Value>,
    candidate_snapshot: Option<Value>,
}
fn simulate_preview(
    db: &mut Connection,
    p: &PlanPackage,
    canonical: &str,
    exchange: &Path,
) -> Result<SimulatedPreview, String> {
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(err)?;
    let (master_id, current_revision, _) = state(&tx)?;
    let replay = check_base(&tx, p, canonical)?;
    let before = p.operations.iter().map(|op| {
        let (table, key, _) = spec(&op.entity)?;
        row(&tx, table, key, &op.id)?.map(|value| plan_row(value, &op.entity)).transpose()
    }).collect::<Result<Vec<_>, String>>()?;
    let risks = if replay {
        Vec::new()
    } else {
        apply_ops(&tx, p)?
    };
    let changes = p.operations.iter().zip(before).map(|(op, before)| {
        let (table, key, _) = spec(&op.entity)?;
        let after = row(&tx, table, key, &op.id)?.map(|value| plan_row(value, &op.entity)).transpose()?;
        Ok(json!({"entity":op.entity,"action":op.action,"id":op.id,
            "label":op.data.get("title").or(op.data.get("name")).and_then(Value::as_str).unwrap_or(&op.id),
            "before":before,"after":after}))
    }).collect::<Result<Vec<Value>, String>>()?;
    // This is the simulated post-change view, never an exported or adopted master.
    let candidate_snapshot = if replay {
        None
    } else {
        Some(snapshot_rows(&tx, exchange)?)
    };
    tx.rollback().map_err(err)?;
    Ok(SimulatedPreview {
        master_id,
        current_revision,
        already_applied: replay,
        risks,
        changes,
        candidate_snapshot,
    })
}
fn apply_prepared(
    db: &mut Connection,
    p: &PlanPackage,
    canonical: &str,
    confirm: bool,
) -> Result<(bool, i64), String> {
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(err)?;
    let replay = check_base(&tx, p, canonical)?;
    if !replay {
        apply_confirmed_ops(&tx, p, confirm)?;
        let revision = state(&tx)?.1;
        tx.execute("INSERT INTO planning_receipts(package_id,package_json,applied_revision,applied_at) VALUES(?1,?2,?3,?4)",params![p.package_id,canonical,revision,now(&tx)?]).map_err(err)?;
    }
    let revision = state(&tx)?.1;
    tx.commit().map_err(err)?;
    Ok((replay, revision))
}

fn apply_confirmed_ops(db: &Connection, p: &PlanPackage, confirm: bool) -> Result<(), String> {
    let risks = apply_ops(db, p)?;
    if !risks.is_empty() && !confirm {
        return Err(
            "此变更涉及目标、硬截止、重要优先级、固定时段、采用投入或实际状态/证据；请本人核实并在平台明确确认。".into(),
        );
    }
    Ok(())
}

fn feedback_snapshot_is_current(
    db: &Connection,
    exchange: &Path,
    master_id: &str,
    revision: i64,
    exported_revision: i64,
) -> bool {
    if revision != exported_revision {
        return false;
    }
    let target = exchange.join("snapshot.json");
    let Ok(before) = fs::symlink_metadata(&target) else {
        return false;
    };
    if !before.is_file() || is_link_or_reparse(&before) || before.len() > MAX_BYTES {
        return false;
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(1).custom_flags(0x00200000);
    }
    let Ok(mut file) = options.open(&target) else {
        return false;
    };
    let Ok(opened) = file.metadata() else {
        return false;
    };
    if !opened.is_file() || is_link_or_reparse(&opened) || opened.len() > MAX_BYTES {
        return false;
    }
    let mut bytes = Vec::new();
    if Read::by_ref(&mut file)
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .is_err()
        || bytes.len() as u64 > MAX_BYTES
    {
        return false;
    }
    let Ok(after) = fs::symlink_metadata(&target) else {
        return false;
    };
    if !after.is_file()
        || is_link_or_reparse(&after)
        || before.len() != after.len()
        || before.modified().ok() != after.modified().ok()
    {
        return false;
    }
    let Ok(value) = serde_json::from_slice::<Value>(&bytes) else {
        return false;
    };
    let expected_exchange = exchange.to_string_lossy();
    value.get("protocol_version").and_then(Value::as_i64) == Some(1)
        && value.get("master_id").and_then(Value::as_str) == Some(master_id)
        && value.get("revision").and_then(Value::as_i64) == Some(revision)
        && value.get("snapshot_stale").and_then(Value::as_bool) == Some(false)
        && value.get("exported_at").and_then(Value::as_str).is_some()
        && value.get("exchange_directory").and_then(Value::as_str) == Some(expected_exchange.as_ref())
        && ["goals", "projects", "nodes", "commitments", "budgets", "constraints", "evidence"]
            .iter()
            .all(|key| value.get(*key).is_some_and(Value::is_array))
        && state(db).is_ok_and(|(_, current, exported)| current == revision && exported == revision)
}

fn validate_directory_path(path: &Path) -> Result<(), String> {
    let spelling = path.to_string_lossy();
    if !path.is_absolute()
        || (spelling.starts_with("\\\\") && !spelling.starts_with("\\\\?\\"))
        || spelling.starts_with("\\\\?\\UNC\\")
    {
        return Err("交换目录必须是本机绝对路径。".into());
    }
    let mut prefix = PathBuf::new();
    for c in path.components() {
        #[cfg(windows)]
        if let Component::Prefix(p) = c {
            use std::path::Prefix;
            if !matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)) {
                return Err("交换目录必须是本机磁盘路径。".into());
            }
        }
        if matches!(c, Component::ParentDir | Component::CurDir) {
            return Err("交换目录不能含相对跳转。".into());
        }
        prefix.push(c);
        if matches!(c, Component::Prefix(_)) {
            continue; // A bare Windows drive prefix is not itself a filesystem entry.
        }
        match fs::symlink_metadata(&prefix) {
            Ok(m) if is_link_or_reparse(&m) => return Err("交换目录不能经过符号链接。".into()),
            Ok(m) if !m.is_dir() => return Err("交换目录必须是文件夹。".into()),
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(err(e)),
            _ => {}
        }
    }
    Ok(())
}
fn safe_directory(path: &Path) -> Result<PathBuf, String> {
    validate_directory_path(path)?;
    let p = path.canonicalize().map_err(err)?;
    if !p.is_dir() {
        return Err("交换目录不存在。".into());
    }
    Ok(p)
}
fn resolve_exchange_directory(path: &Path, create: bool) -> Result<PathBuf, String> {
    // Validate all existing ancestors before any filesystem write, including junctions on Windows.
    validate_directory_path(path)?;
    if path.exists() {
        let directory = safe_directory(path)?;
        if create {
            reject_git_worktree(&directory)?;
        }
        return Ok(directory);
    }
    if create {
        let parent = safe_directory(path.parent().ok_or("交换目录缺少父目录。")?)?;
        reject_git_worktree(&parent)?;
        let target = parent.join(path.file_name().ok_or("交换目录名无效。")?);
        fs::create_dir(&target).map_err(err)?; // Only this one controlled level may be created.
        return safe_directory(&target);
    }
    Ok(path.to_owned())
}
fn exchange_directory(db: &Connection, config: &Path, create: bool) -> Result<PathBuf, String> {
    let saved: Option<String> = db
        .query_row(
            "SELECT exchange_directory FROM planning_state WHERE singleton=1",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    let p = saved
        .map(PathBuf::from)
        .unwrap_or_else(|| config.join("exchange"));
    resolve_exchange_directory(&p, create)
}
fn package_path(exchange: &Path, name: &str) -> Result<PathBuf, String> {
    if !name.ends_with(".plan.json")
        || name.len() > 180
        || Path::new(name).components().count() != 1
        || name.contains(['/', '\\', ':'])
    {
        return Err("只能选择交换目录顶层 .plan.json 文件。".into());
    }
    let p = exchange.join(name);
    let m = fs::symlink_metadata(&p).map_err(err)?;
    if !m.is_file() || is_link_or_reparse(&m) || m.len() > MAX_BYTES {
        return Err("计划包不是完整普通文件或超过大小限制。".into());
    }
    Ok(p)
}
fn read_package_file(path: &Path) -> Result<(PlanPackage, String), String> {
    let before = fs::symlink_metadata(path).map_err(err)?;
    if !before.is_file() || is_link_or_reparse(&before) || before.len() > MAX_BYTES {
        return Err("计划包不是完整普通文件。".into());
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // Only other readers may share this handle: the package cannot be edited/replaced while read.
        options.share_mode(1).custom_flags(0x00200000);
    }
    let mut f = options.open(path).map_err(err)?;
    let opened = f.metadata().map_err(err)?;
    if is_link_or_reparse(&opened) || !opened.is_file() {
        return Err("计划包必须是本地普通文件。".into());
    }
    let mut bytes = Vec::new();
    Read::by_ref(&mut f)
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(err)?;
    let after = fs::symlink_metadata(path).map_err(err)?;
    if is_link_or_reparse(&after)
        || before.len() != after.len()
        || before.modified().ok() != after.modified().ok()
    {
        return Err("计划包仍在写入，请稍后刷新。".into());
    }
    parse_package(&bytes)
}
fn recheck_prepared_file(exchange: &Path, prepared: &Prepared) -> Result<(), String> {
    if let Some(path) = &prepared.file {
        let safe = package_path(
            exchange,
            path.file_name()
                .and_then(|n| n.to_str())
                .ok_or("计划包文件名无效。")?,
        )?;
        if safe != *path {
            return Err("交换目录已变化，请重新预览。".into());
        }
        let (_, content) = read_package_file(&safe)?;
        if content != prepared.canonical {
            return Err("计划包内容已改变，请重新预览。".into());
        }
    }
    Ok(())
}
fn write_snapshot(db: &Connection, exchange: &Path) -> Result<Value, String> {
    let exchange = safe_directory(exchange)?;
    reject_git_worktree(&exchange)?;
    let mut data = snapshot(db, &exchange)?;
    let revision = data["revision"].as_i64().unwrap();
    data["snapshot_stale"] = json!(false);
    let suffix: String = db
        .query_row("SELECT lower(hex(randomblob(12)))", [], |r| r.get(0))
        .map_err(err)?;
    let temp = exchange.join(format!("snapshot.{suffix}.tmp"));
    let target = exchange.join("snapshot.json");
    if fs::symlink_metadata(&target).is_ok_and(|m| is_link_or_reparse(&m) || !m.is_file()) {
        return Err("快照目标不是普通文件。".into());
    }
    let mut f = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map_err(err)?;
    let result = (|| {
        f.write_all(&serde_json::to_vec_pretty(&data).map_err(err)?)
            .map_err(err)?;
        f.sync_all().map_err(err)?;
        drop(f);
        fs::rename(&temp, &target).map_err(err)?;
        db.execute(
            "UPDATE planning_state SET last_exported_revision=?1 WHERE singleton=1 AND revision=?1",
            [revision],
        )
        .map_err(err)?;
        Ok(
            json!({"path":target.to_string_lossy(),"revision":revision,"snapshot_stale":state(db)?.1!=revision}),
        )
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

#[tauri::command]
pub fn handle_plan_request(
    app: AppHandle,
    window: WebviewWindow,
    bridge: State<'_, PlanningBridge>,
    request: Value,
) -> Result<Value, String> {
    let action = request
        .get("action")
        .and_then(Value::as_str)
        .ok_or("缺少计划动作。")?;
    if window.label() != "main" && !matches!(action, "read_workspace" | "workspace_version") {
        return Err("此计划操作仅允许主窗口执行。".into());
    }
    let config = app.path().app_config_dir().map_err(err)?;
    let _guard = super::master_lock::try_acquire(&config, false)?;
    super::master_lock::refuse_staged_restore(&config)?;
    let path = config.join(super::DATABASE_FILE);
    let mut db = open_db(&path, matches!(action, "read_workspace" | "workspace_version"))?;
    if action == "workspace_version" {
        let (master_id, revision, _) = state(&db)?;
        return Ok(json!({ "master_id": master_id, "revision": revision }));
    }
    let exchange = exchange_directory(&db, &config, false)?;
    match action {
        "read_workspace" => snapshot(&db, &exchange),
        "configure_exchange" => {
            let dir = request["directory"].as_str().ok_or("请选择交换目录。")?;
            let target = if dir.is_empty() {
                config.join("exchange")
            } else {
                PathBuf::from(dir)
            };
            let resolved = if dir.is_empty() {
                resolve_exchange_directory(&target, true)?
            } else {
                let directory = safe_directory(&target)?;
                reject_git_worktree(&directory)?;
                directory
            };
            db.execute(
                "UPDATE planning_state SET exchange_directory=?1 WHERE singleton=1",
                [resolved.to_string_lossy().as_ref()],
            )
            .map_err(err)?;
            Ok(json!({"exchange_directory":resolved.to_string_lossy()}))
        }
        "list_packages" => {
            let mut packages = Vec::new();
            match fs::read_dir(&exchange) {
                Ok(entries) => for entry in entries.take(1000) {
                    let entry = entry.map_err(err)?;
                    let name = entry.file_name().to_string_lossy().to_string();
                    if !name.ends_with(".plan.json") {
                        continue;
                    }
                    let parsed = package_path(&exchange, &name).and_then(|p| read_package_file(&p));
                    match parsed{Ok((p,_))=>packages.push(json!({"name":name,"valid":true,"error":null,"package_id":p.package_id,"summary":p.summary,"master_id":p.master_id,"base_revision":p.base_revision,"already_applied":package_applied(&db,&p.package_id)?})),Err(e)=>packages.push(json!({"name":name,"valid":false,"error":e,"package_id":null,"summary":null,"already_applied":false}))}
                },
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {},
                Err(error) => return Err(err(error)),
            }
            packages.sort_by_key(|p| p["name"].as_str().unwrap_or("").to_owned());
            let (master, rev, exported) = state(&db)?;
            let snapshot_stale = !feedback_snapshot_is_current(&db, &exchange, &master, rev, exported);
            Ok(
                json!({"exchange_directory":exchange.to_string_lossy(),"packages":packages,"snapshot_stale":snapshot_stale}),
            )
        }
        "preview_package" => {
            let (p, canonical, file) = if let Some(name) = request["name"].as_str() {
                let path = package_path(&exchange, name)?;
                let (p, c) = read_package_file(&path)?;
                (p, c, Some(path))
            } else {
                let bytes = serde_json::to_vec(request.get("package").ok_or("缺少计划包。")?)
                    .map_err(err)?;
                let (p, c) = parse_package(&bytes)?;
                (p, c, None)
            };
            let preview = simulate_preview(&mut db, &p, &canonical, &exchange)?;
            let token: String = db
                .query_row("SELECT lower(hex(randomblob(24)))", [], |r| r.get(0))
                .map_err(err)?;
            let answer = json!({"preview_token":token,"package_id":p.package_id,"summary":p.summary,"master_id":preview.master_id,"base_revision":p.base_revision,"current_revision":preview.current_revision,"already_applied":preview.already_applied,"changes":preview.changes,"candidate_snapshot":preview.candidate_snapshot,"requires_confirmation":!preview.risks.is_empty(),"risks":preview.risks});
            let mut map = bridge.previews.lock().map_err(err)?;
            if map.len() >= 100 {
                map.clear();
            }
            map.insert(
                token,
                Prepared {
                    package: p,
                    canonical,
                    file,
                },
            );
            Ok(answer)
        }
        "apply_package" => {
            let token = request["preview_token"]
                .as_str()
                .ok_or("请先预览计划包。")?;
            let prepared = bridge
                .previews
                .lock()
                .map_err(err)?
                .get(token)
                .cloned()
                .ok_or("预览已过期，请重新预览。")?;
            recheck_prepared_file(&exchange, &prepared)?;
            let (replay, revision) = apply_prepared(
                &mut db,
                &prepared.package,
                &prepared.canonical,
                request["confirm_risks"].as_bool().unwrap_or(false),
            )?;
            let exported = write_snapshot(&db, &exchange);
            let export_error = exported.err();
            let (master, rev, last) = state(&db)?;
            let snapshot_stale = !feedback_snapshot_is_current(&db, &exchange, &master, rev, last);
            Ok(
                json!({"package_id":prepared.package.package_id,"already_applied":replay,"revision":revision,"snapshot_stale":snapshot_stale,"export_error":export_error}),
            )
        }
        "export_snapshot" => write_snapshot(&db, &exchange),
        _ => Err("未知计划动作。".into()),
    }
}

#[cfg(test)]
mod tests;

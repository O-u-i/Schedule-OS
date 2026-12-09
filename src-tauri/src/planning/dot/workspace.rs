use super::*;
use chrono::{Datelike, Duration, NaiveDate};

pub(super) const READ: &str = "dot_workspace_read";
pub(super) const WRITE: &str = "dot_workspace_write";
const TIMEZONE: &str = "Asia/Singapore";

pub(super) fn permitted(db: &Connection, key: &str) -> Result<bool, String> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM app_settings WHERE key=?1 AND value='true')",
        [key],
        |row| row.get(0),
    )
    .map_err(err)
}

fn singapore_now() -> chrono::DateTime<FixedOffset> {
    Utc::now().with_timezone(&FixedOffset::east_opt(8 * 3600).unwrap())
}

fn parse_date(value: &str) -> Result<NaiveDate, String> {
    if !date_valid(value) || !(1900..=9998).contains(&value[..4].parse::<u32>().unwrap_or(0)) {
        return Err("请输入有效的 YYYY-MM-DD 日期（1900–9998）。".into());
    }
    NaiveDate::parse_from_str(value, "%Y-%m-%d").map_err(err)
}

pub(super) fn source_list<'a>(
    themes: impl IntoIterator<Item = (&'a str, &'a str)>,
    folders: &[Value],
) -> Vec<Value> {
    let mut result: Vec<_> = themes
        .into_iter()
        .map(|(id, title)| {
            json!({
                "id":format!("reference:{id}"),"title":title,"kind":"reference"
            })
        })
        .collect();
    result.extend(folders.iter().map(|folder| json!({
        "id":format!("folder:{}",folder["id"].as_str().unwrap()),"title":folder["title"],"kind":"folder"
    })));
    result
}

pub(super) fn folders(db: &Connection) -> Result<Vec<Value>, String> {
    rows(
        db,
        "SELECT id,name AS title FROM project_folders ORDER BY created_at,id",
        &[],
    )
}

fn schedules(db: &Connection, start: &str, end: &str) -> Result<Vec<Value>, String> {
    let mut result = rows(db,
        "SELECT s.id,s.project_id,p.name AS title,s.scheduled_date,s.status,s.work_node_id,s.target_node_ids
         FROM project_schedules s JOIN projects p ON p.id=s.project_id
         WHERE p.archived_at IS NULL AND s.status!='cancelled' AND s.scheduled_date BETWEEN ?1 AND ?2
         ORDER BY s.scheduled_date,p.name,s.id", &[&start,&end])?;
    for schedule in &mut result {
        let data = schedule.as_object_mut().unwrap();
        let direct = data.remove("work_node_id").unwrap_or(Value::Null);
        let target = data.remove("target_node_ids").unwrap_or(Value::Null);
        let mut ids: Vec<String> =
            serde_json::from_str(target.as_str().ok_or("正式安排的节点引用无效。")?)
                .map_err(err)?;
        if let Some(id) = direct.as_str() {
            if !ids.iter().any(|item| item == id) {
                ids.push(id.to_owned());
            }
        }
        data.insert("node_ids".into(), json!(ids));
    }
    Ok(result)
}

const AGENDA_FIELDS: &str =
    "id,title,scheduled_date,start_minute,end_minute,duration_minutes,status";

fn appointments(db: &Connection, start: &str, end: &str) -> Result<Vec<Value>, String> {
    rows(db, "SELECT a.id,a.title,a.scheduled_date,a.start_minute,a.end_minute,a.duration_minutes,a.status,
          json_extract(r.request_json,'$.request.plan.id') AS plan_id,
          json_extract(r.request_json,'$.request.plan.source') AS plan_source
        FROM agenda_items a LEFT JOIN dot_reference_receipts r
          ON json_extract(r.receipt_json,'$.id')=a.id AND json_extract(r.request_json,'$.action')='add_agenda'
        WHERE a.status='scheduled' AND a.scheduled_date BETWEEN ?1 AND ?2
        ORDER BY a.scheduled_date,a.start_minute,a.id", &[&start,&end])
}

fn fixed_constraints(db: &Connection, start: &str, end: &str) -> Result<Vec<Value>, String> {
    rows(db, "SELECT id,title,day_of_week,start_minute,end_minute,start_date,end_date FROM planning_constraints
        WHERE status='active' AND (start_date IS NULL OR start_date<=?2) AND (end_date IS NULL OR end_date>=?1)
        ORDER BY day_of_week,start_minute,id", &[&start,&end])
}

fn calendar_days(db: &Connection, start: NaiveDate, end: NaiveDate) -> Result<Vec<Value>, String> {
    let s = start.to_string();
    let e = end.to_string();
    let schedules = schedules(db, &s, &e)?;
    let agenda = appointments(db, &s, &e)?;
    let fixed = fixed_constraints(db, &s, &e)?;
    let mut days = Vec::new();
    for offset in 0..=(end - start).num_days() {
        let date = start + Duration::days(offset);
        let key = date.to_string();
        let schedules: Vec<_> = schedules
            .iter()
            .filter(|item| item["scheduled_date"] == key)
            .collect();
        let agenda: Vec<_> = agenda
            .iter()
            .filter(|item| item["scheduled_date"] == key)
            .collect();
        let fixed: Vec<_> = fixed
            .iter()
            .filter(|item| {
                item["day_of_week"] == date.weekday().number_from_monday()
                    && item["start_date"]
                        .as_str()
                        .is_none_or(|day| day <= key.as_str())
                    && item["end_date"]
                        .as_str()
                        .is_none_or(|day| day >= key.as_str())
            })
            .collect();
        days.push(
            json!({"date":key,"blank":schedules.is_empty() && agenda.is_empty() && fixed.is_empty(),
            "schedules":schedules,"agenda":agenda,"fixed":fixed}),
        );
    }
    Ok(days)
}

fn planning_nodes(db: &Connection) -> Result<Vec<Value>, String> {
    rows(db, "SELECT n.id,t.project_id,m.folder_id,n.parent_id,n.title,n.node_type,n.status,n.include_in_progress,
        n.is_optional,n.planned_start,n.planned_end,n.deadline,n.estimate_minutes,n.acceptance_criteria,n.metadata
        FROM work_nodes n JOIN work_trees t ON t.id=n.tree_id JOIN projects p ON p.id=t.project_id
        LEFT JOIN project_folder_members m ON m.project_id=p.id
        WHERE p.archived_at IS NULL ORDER BY n.created_at,n.id", &[])?
        .into_iter().map(|node| {
            let mut node = plan_row(node, "node")?;
            let data = node.as_object_mut().unwrap();
            data.remove("metadata");
            if data.contains_key("metadata_warning") { data.insert("metadata_warning".into(), json!(true)); }
            Ok(node)
        }).collect()
}

fn project_candidates(nodes: &[Value]) -> Vec<Value> {
    nodes.iter().filter(|node| ["task", "milestone"].iter().any(|kind| node["node_type"] == *kind)
        && ["not_started", "in_progress", "blocked"].iter().any(|status| node["status"] == *status)
        && node["planned_start"].as_str().is_some_and(|date| date_valid(date)
            && node["planned_end"].as_str().is_none_or(|end| date_valid(end) && end >= date)))
        .map(|node| json!({"id":node["id"],"source":"workspace","project_id":node["project_id"],"title":node["title"],
            "scope_id":node["folder_id"].as_str().map(|id| format!("folder:{id}")),
            "date":node["planned_start"],"end_date":node["planned_end"],"start_minute":node[APPOINTMENT_START],
            "duration_minutes":null,"status":node["status"]})).collect()
}

fn calendar_findings(days: &[Value], plans: &[Value]) -> (Vec<Value>, Vec<Value>) {
    let mut conflicts = Vec::new();
    let mut gaps = Vec::new();
    for day in days {
        let date = day["date"].as_str().unwrap();
        for plan in plans.iter().filter(|item| {
            item["date"] == date
                || (item["date"].as_str().is_some_and(|from| from <= date)
                    && item["end_date"].as_str().is_some_and(|to| to >= date))
        }) {
            if plan["source"] == "workspace"
                && day["schedules"].as_array().unwrap().iter().any(|item| {
                    item["project_id"] == plan["project_id"]
                        && item["node_ids"].as_array().unwrap().contains(&plan["id"])
                })
            {
                continue;
            }
            if day["blank"] == true {
                if plan["date"] == date && plan["status"] != "blocked" {
                    gaps.push(plan.clone());
                }
                continue;
            }
            let records = day["agenda"]
                .as_array()
                .unwrap()
                .iter()
                .chain(day["fixed"].as_array().unwrap());
            for booked in records {
                if booked["plan_id"] == plan["id"]
                    && booked["plan_source"] == plan["source"]
                    && plan["date"] == date
                    && booked["start_minute"] == plan["start_minute"]
                {
                    continue;
                }
                let (plan_start, booked_start, booked_end) = (
                    (plan["date"] == date)
                        .then(|| plan["start_minute"].as_i64())
                        .flatten(),
                    booked["start_minute"].as_i64(),
                    booked["end_minute"].as_i64(),
                );
                let state = match (plan_start, booked_start, booked_end) {
                    (Some(a), Some(b), Some(end)) if (b..end).contains(&a) => "overlap",
                    (Some(a), Some(b), None) if a == b => "overlap",
                    (Some(a), Some(_), Some(end)) if a >= end => continue,
                    _ => "unverified",
                };
                conflicts.push(json!({"date":date,"state":state,"plan_id":plan["id"],"plan_title":plan["title"],
                    "calendar_id":booked["id"],"calendar_title":booked["title"]}));
            }
            for booked in day["schedules"].as_array().unwrap() {
                conflicts.push(json!({"date":date,"state":"unverified","plan_id":plan["id"],"plan_title":plan["title"],
                    "calendar_id":booked["id"],"calendar_title":booked["title"]}));
            }
        }
    }
    (conflicts, gaps)
}

fn open_workspace(config: &Path, readonly: bool) -> Result<(fs::File, Connection), String> {
    let path = config.join(crate::DATABASE_FILE);
    if !path.is_file() {
        return Err("此 Windows 用户的 ScheduleOS 主本不可用。".into());
    }
    let guard = master_lock::try_acquire(config, !readonly)?;
    master_lock::refuse_staged_restore(config)?;
    let db = open_db(&path, readonly)?;
    if db
        .query_row("PRAGMA user_version", [], |row| row.get::<_, u64>(0))
        .map_err(err)?
        != crate::PACKAGE_SCHEMA_VERSION
    {
        return Err("ScheduleOS 主本版本与 Dot 命令不匹配。请先打开相应版本完成升级。".into());
    }
    if !permitted(&db, READ)? {
        return Err("请在设置 > Dot 联动开启全部计划读取。".into());
    }
    Ok((guard, db))
}

pub(super) fn read(config: &Path, args: &[String]) -> Result<Value, String> {
    let clock = singapore_now();
    let today = clock.date_naive();
    let (start, end) = match args {
        [] => (today, today + Duration::days(6)),
        [start, end] => (parse_date(start)?, parse_date(end)?),
        _ => return Err("用法：--dot-read workspace [YYYY-MM-DD YYYY-MM-DD]".into()),
    };
    if !(0..=41).contains(&(end - start).num_days()) {
        return Err("一次可核对连续 1–42 天。".into());
    }
    let (_guard, mut db) = open_workspace(config, true)?;
    let tx = db.transaction().map_err(err)?;
    if !permitted(&tx, READ)? {
        return Err("请在设置 > Dot 联动开启全部计划读取。".into());
    }
    let days = calendar_days(&tx, start, end)?;
    let pending = rows(&tx, &format!("SELECT {AGENDA_FIELDS} FROM agenda_items WHERE status='pending' ORDER BY created_at,id"), &[])?;
    let (master_id, revision, _) = state(&tx)?;
    let folder_list = folders(&tx)?;
    let projects = rows(
        &tx,
        "SELECT p.id,p.name AS title,p.status,m.folder_id,p.goal_id FROM projects p
        LEFT JOIN project_folder_members m ON m.project_id=p.id WHERE p.archived_at IS NULL
        ORDER BY p.created_at,p.id",
        &[],
    )?;
    let nodes = planning_nodes(&tx)?;
    let (reference, reference_error) = match crate::reference::live_catalog(config) {
        Ok(reference) => (reference, None),
        Err(_) => (
            crate::reference::DotReference::default(),
            Some("未能核实本机已绑定的参考大纲；未用旧副本。"),
        ),
    };
    let themes = reference
        .outline
        .as_ref()
        .and_then(|value| value["themes"].as_array())
        .into_iter()
        .flatten()
        .filter_map(|theme| Some((theme["id"].as_str()?, theme["title"].as_str()?)));
    let sources = source_list(themes, &folder_list);
    let mut plans = reference.plans;
    plans.extend(project_candidates(&nodes));
    let (conflicts, gaps) = calendar_findings(&days, &plans);
    let today_key = today.to_string();
    let gaps: Vec<_> = gaps
        .into_iter()
        .filter(|item| {
            item["date"]
                .as_str()
                .is_some_and(|date| date >= today_key.as_str())
        })
        .collect();
    Ok(json!({
        "protocol_version":2,"profile":"workspace","timezone":TIMEZONE,
        "queried_at":clock.to_rfc3339_opts(SecondsFormat::Secs,false),
        "master_id":master_id,"revision":revision,"write_enabled":permitted(&tx, WRITE)?,
        "calendar":{"first":start.to_string(),"last":end.to_string(),"days":days,"pending":pending,"conflicts":conflicts,"gap_candidates":gaps,
            "view":format!("#/calendar?date={start}")},
        "sources":sources,"reference":reference.outline,"reference_schedule_stale":reference.schedule_stale,
        "reference_schedule_unavailable":reference.schedule_unavailable,"reference_error":reference_error,
        "workspace":{"folders":folder_list,"projects":projects,"nodes":nodes}
    }))
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct PlanSource {
    source: String,
    id: String,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct AgendaRequest {
    master_id: String,
    base_revision: i64,
    request_id: String,
    title: String,
    date: Option<String>,
    start_minute: Option<i64>,
    duration_minutes: Option<i64>,
    plan: Option<PlanSource>,
}

pub(super) fn add_agenda(config: &Path, args: &[String]) -> Result<Value, String> {
    let [raw] = args else {
        return Err("用法：--dot-add-agenda workspace <JSON>".into());
    };
    if raw.len() > 8192 {
        return Err("临时日程指令超过长度限制。".into());
    }
    let mut request: AgendaRequest =
        serde_json::from_str(raw).map_err(|_| "临时日程指令格式无效。")?;
    request.title = request.title.trim().to_owned();
    if !valid_id(&request.master_id)
        || !valid_id(&request.request_id)
        || request.base_revision < 0
        || !(1..=500).contains(&request.title.chars().count())
        || request.title.chars().any(char::is_control)
        || request
            .start_minute
            .is_some_and(|minute| !(0..1440).contains(&minute))
        || request
            .duration_minutes
            .is_some_and(|minute| !(30..=1440).contains(&minute) || minute % 30 != 0)
        || (request.date.is_none()
            && (request.start_minute.is_some()
                || request.duration_minutes.is_some()
                || request.plan.is_some()))
        || request.plan.as_ref().is_some_and(|plan| {
            !valid_id(&plan.id) || !matches!(plan.source.as_str(), "reference" | "workspace")
        })
    {
        return Err("临时日程名称、日期、时长或请求标识无效。".into());
    }
    let date = request.date.as_deref().map(parse_date).transpose()?;
    let end = request
        .start_minute
        .zip(request.duration_minutes)
        .map(|(start, span)| start + span);
    if end.is_some_and(|minute| minute > 1440) {
        return Err("临时日程不能跨越午夜。".into());
    }

    let (_guard, mut db) = open_workspace(config, false)?;
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(err)?;
    if !permitted(&tx, READ)? || !permitted(&tx, WRITE)? {
        return Err("Dot 临时日程写入未开启。".into());
    }
    let (master, revision, _) = state(&tx)?;
    if master != request.master_id {
        return Err("Dot 主本 ID 不匹配；未加入日程。".into());
    }
    let canonical = json!({"action":"add_agenda","request":request}).to_string();
    let replay: Option<(String, String)> = tx
        .query_row(
            "SELECT request_json,receipt_json FROM dot_reference_receipts WHERE request_id=?1",
            [&request.request_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(err)?;
    if let Some((previous, receipt)) = replay {
        if canonical != previous {
            return Err("请求 ID 已用于不同操作。".into());
        }
        let mut receipt: Value = serde_json::from_str(&receipt).map_err(err)?;
        receipt["already_applied"] = json!(true);
        return Ok(receipt);
    }
    if revision != request.base_revision {
        return Err("计划主本修订已变；请重查日历，未加入日程。".into());
    }
    if date.is_some_and(|day| day < singapore_now().date_naive()) {
        return Err("不能往已过去的新加坡日期加排期。".into());
    }

    if let Some(plan) = &request.plan {
        let date = date.ok_or("填补空白需要明确日期。")?;
        if calendar_days(&tx, date, date)?[0]["blank"] != true {
            return Err("所选日期的日历不再空白；保留原安排。".into());
        }
        let plans = if plan.source == "reference" {
            crate::reference::live_catalog(config)?.plans
        } else {
            project_candidates(&planning_nodes(&tx)?)
        };
        let matched = plans.iter().any(|item| {
            item["id"] == plan.id
                && item["status"] != "blocked"
                && item["title"] == request.title
                && item["date"] == request.date.as_deref().unwrap()
                && item["start_minute"] == json!(request.start_minute)
                && item["duration_minutes"] == json!(request.duration_minutes)
        });
        if !matched {
            return Err("该计划与当前来源或原定日期不一致；请重新核对。".into());
        }
    }
    let duplicate: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM agenda_items WHERE status!='cancelled' AND title=?1
           AND scheduled_date IS ?2 AND start_minute IS ?3 AND duration_minutes IS ?4)",
            params![
                request.title,
                request.date,
                request.start_minute,
                request.duration_minutes
            ],
            |row| row.get(0),
        )
        .map_err(err)?;
    if duplicate {
        return Err("相同的临时事项已存在；未重复添加。".into());
    }
    let id: String = tx
        .query_row("SELECT lower(hex(randomblob(16)))", [], |row| row.get(0))
        .map_err(err)?;
    let status = if request.date.is_some() {
        "scheduled"
    } else {
        "pending"
    };
    tx.execute("INSERT INTO agenda_items(id,title,scheduled_date,start_minute,end_minute,duration_minutes,status,created_at,updated_at)
        VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?8)",
        params![id,request.title,request.date,request.start_minute,end,request.duration_minutes,status,now(&tx)?]).map_err(err)?;
    let receipt = json!({"protocol_version":2,"profile":"workspace","id":id,"revision":state(&tx)?.1,
        "master_id":master,"request_id":request.request_id,"title":request.title,"scheduled_date":request.date,
        "start_minute":request.start_minute,"end_minute":end,"duration_minutes":request.duration_minutes,
        "status":status,"already_applied":false});
    tx.execute(
        "INSERT INTO dot_reference_receipts(request_id,request_json,receipt_json) VALUES(?1,?2,?3)",
        params![request.request_id, canonical, receipt.to_string()],
    )
    .map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(receipt)
}

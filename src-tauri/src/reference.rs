use crate::private_output::{is_link_or_reparse, reject_git_worktree};
use chrono::{DateTime, NaiveDate, Utc};
use pulldown_cmark::{Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES: usize = 10 * 1024 * 1024;
const MAX_THEMES: usize = 100;
const MAX_STATE_BYTES: usize = MAX_TOTAL_BYTES * 3;
const STATE_FILE: &str = "reference-state.json";
const SCHEDULE_FILE: &str = "reference-schedule.json";
static REFERENCE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Outline {
    version: String,
    generated_at: String,
    themes: Vec<Theme>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Theme {
    id: String,
    title: String,
    color: Option<String>,
    outcome: String,
    time: String,
    description: String,
    archived: bool,
    #[serde(default)]
    content: String,
    #[serde(default)]
    source: String,
    projects: Vec<Project>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Project {
    id: String,
    title: String,
    outcome: String,
    time: String,
    description: String,
    archived: bool,
    #[serde(default)]
    content: String,
    #[serde(default)]
    source: String,
    stages: Vec<Stage>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Stage {
    id: String,
    title: String,
    outcome: String,
    time: String,
    description: String,
    archived: bool,
    #[serde(default)]
    content: String,
    #[serde(default)]
    source: String,
    actions: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct ScheduleItem {
    id: String,
    theme_id: String,
    project_id: String,
    stage_id: String,
    start: Option<String>,
    end: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct ReferenceSchedule {
    version: u32,
    outline_version: String,
    generated_at: String,
    outline: Outline,
    items: Vec<ScheduleItem>,
    focus: Vec<String>,
}

#[derive(Clone, Default, Serialize, Deserialize)]
struct ReferenceState {
    source: Option<PathBuf>,
    #[serde(default)]
    source_id: Option<String>,
    document: Option<Outline>,
    schedule: Option<ReferenceSchedule>,
}

#[derive(Deserialize)]
pub struct ReferenceRequest {
    action: String,
    path: Option<PathBuf>,
}

#[derive(Serialize)]
pub struct ReferenceResponse {
    document: Option<Outline>,
    schedule: Option<ReferenceSchedule>,
    error: Option<String>,
    source_id: Option<String>,
    snapshot_only: bool,
}

fn error(message: impl std::fmt::Display) -> String {
    format!("参考资料读取失败：{message}")
}

fn source_id(path: &Path) -> String {
    let spelling = path.to_string_lossy();
    #[cfg(windows)]
    let spelling = spelling.to_lowercase();
    format!("{:x}", Sha256::digest(spelling.as_bytes()))
}

fn validate_local_path(path: &Path) -> Result<(), String> {
    let spelling = path.to_string_lossy();
    if !path.is_absolute()
        || (spelling.starts_with("\\\\") && !spelling.starts_with("\\\\?\\"))
        || spelling.starts_with("\\\\?\\UNC\\")
    {
        return Err("请选择本机磁盘上的绝对路径。".into());
    }
    let mut prefix = PathBuf::new();
    for part in path.components() {
        #[cfg(windows)]
        if let Component::Prefix(p) = part {
            use std::path::Prefix;
            if !matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)) {
                return Err("不支持网络路径。".into());
            }
        }
        if matches!(part, Component::ParentDir | Component::CurDir) {
            return Err("路径不能包含相对跳转。".into());
        }
        prefix.push(part);
        if matches!(part, Component::Prefix(_)) {
            continue;
        }
        let metadata = fs::symlink_metadata(&prefix)
            .map_err(|e| error(format!("{}：{e}", prefix.display())))?;
        if is_link_or_reparse(&metadata) {
            return Err(format!("不支持符号链接或重解析路径：{}", prefix.display()));
        }
    }
    Ok(())
}

fn read_file_locked(path: &Path, limit: u64) -> Result<(Vec<u8>, File, fs::Metadata), String> {
    validate_local_path(path)?;
    let before = fs::symlink_metadata(path).map_err(error)?;
    if !before.is_file() || is_link_or_reparse(&before) || before.len() > limit {
        return Err(format!("不是有效的普通文件或文件过大：{}", path.display()));
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(1).custom_flags(0x00200000);
    }
    let mut file = options.open(path).map_err(error)?;
    let opened = file.metadata().map_err(error)?;
    if !opened.is_file() || is_link_or_reparse(&opened) {
        return Err(format!("文件不是普通文件：{}", path.display()));
    }
    let mut bytes = Vec::new();
    Read::by_ref(&mut file)
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(error)?;
    let after = fs::symlink_metadata(path).map_err(error)?;
    if bytes.len() as u64 > limit
        || is_link_or_reparse(&after)
        || before.len() != after.len()
        || before.modified().ok() != after.modified().ok()
        || opened.len() != after.len()
    {
        return Err(format!("文件正在变化，请稍后重试：{}", path.display()));
    }
    Ok((bytes, file, after))
}

fn read_file(path: &Path, limit: u64) -> Result<Vec<u8>, String> {
    read_file_locked(path, limit).map(|(bytes, _, _)| bytes)
}

fn safe_relative_path(link: &str) -> Result<PathBuf, String> {
    if link.is_empty() || link.contains(['\\', ':', '?', '#']) {
        return Err(format!("主题链接不是相对 Markdown 路径：{link}"));
    }
    let path = Path::new(link);
    if path
        .components()
        .any(|p| !matches!(p, Component::Normal(_)))
        || path.extension().and_then(|s| s.to_str()) != Some("md")
    {
        return Err(format!("主题链接必须是当前目录内的 .md 文件：{link}"));
    }
    Ok(path.to_owned())
}

fn index_links(source: &str) -> Result<Vec<PathBuf>, String> {
    let mut links = Vec::new();
    let mut front_matter = false;
    for (i, line) in source.lines().enumerate() {
        let line = line.trim();
        if i == 0 && line == "---" {
            front_matter = true;
            continue;
        }
        if front_matter {
            if line == "---" {
                front_matter = false;
            }
            continue;
        }
        let item = line
            .strip_prefix("- ")
            .or_else(|| line.strip_prefix("* "))
            .unwrap_or(line)
            .trim();
        let link = if let Some(wiki) = item.strip_prefix("[[").and_then(|v| v.strip_suffix("]]")) {
            Some(wiki.split('|').next().unwrap_or("").trim().to_owned())
        } else if item.starts_with('[') && item.ends_with(')') {
            Parser::new(item).find_map(|event| match event {
                Event::Start(Tag::Link { dest_url, .. }) => Some(dest_url.into_string()),
                _ => None,
            })
        } else {
            None
        };
        if let Some(link) = link {
            links.push(safe_relative_path(&link)?);
            if links.len() > MAX_THEMES {
                return Err("主题文件数量超过限制。".into());
            }
        }
    }
    if front_matter {
        return Err("入口文件的 YAML 区块未结束。".into());
    }
    if links.is_empty() {
        return Err("入口文件没有主题链接。".into());
    }
    let unique: HashSet<_> = links.iter().collect();
    if unique.len() != links.len() {
        return Err("入口文件包含重复主题链接。".into());
    }
    Ok(links)
}

#[derive(Default)]
struct Fields {
    outcome: String,
    time: String,
    description: String,
    actions: Vec<String>,
}

fn fields(body: &str) -> Fields {
    let mut fields = Fields::default();
    let mut paragraph = None::<String>;
    let mut item = None::<String>;
    let mut item_depth = 0usize;
    for event in Parser::new_ext(body, Options::ENABLE_TABLES | Options::ENABLE_TASKLISTS) {
        match event {
            Event::Start(Tag::Item) => {
                item_depth += 1;
                if item_depth == 1 {
                    item = Some(String::new());
                }
            }
            Event::End(TagEnd::Item) => {
                if item_depth == 1 {
                    if let Some(value) = item
                        .take()
                        .map(|v| v.trim().to_owned())
                        .filter(|v| !v.is_empty())
                    {
                        fields.actions.push(value);
                    }
                }
                item_depth = item_depth.saturating_sub(1);
            }
            Event::Start(Tag::Paragraph) if item_depth == 0 => paragraph = Some(String::new()),
            Event::End(TagEnd::Paragraph) if item_depth == 0 => {
                if let Some(value) = paragraph.take() {
                    let value = value.trim();
                    for (label, target) in [
                        ("成果", &mut fields.outcome),
                        ("时间", &mut fields.time),
                        ("说明", &mut fields.description),
                    ] {
                        if let Some(rest) = value
                            .strip_prefix(label)
                            .and_then(|v| v.strip_prefix(['：', ':']))
                        {
                            if !target.is_empty() {
                                target.push('\n');
                            }
                            target.push_str(rest.trim());
                            break;
                        }
                    }
                }
            }
            Event::Text(value) | Event::Code(value) => {
                if let Some(text) = paragraph.as_mut() {
                    text.push_str(&value);
                }
                if let Some(text) = item.as_mut() {
                    text.push_str(&value);
                }
            }
            Event::SoftBreak | Event::HardBreak => {
                if let Some(text) = paragraph.as_mut() {
                    text.push('\n');
                }
                if let Some(text) = item.as_mut() {
                    text.push(' ');
                }
            }
            _ => {}
        }
    }
    fields
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 80
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn heading(raw: &str, allow_color: bool) -> Result<(String, String, Option<String>, bool), String> {
    let (title, suffix) = raw
        .rsplit_once(" {#")
        .ok_or_else(|| format!("标题缺少稳定标识：{raw}"))?;
    let suffix = suffix
        .strip_suffix('}')
        .ok_or_else(|| format!("标题标识格式无效：{raw}"))?;
    let mut parts = suffix.split_whitespace();
    let id = parts.next().unwrap_or("");
    if !valid_id(id) || title.trim().is_empty() {
        return Err(format!("标题或标识无效：{raw}"));
    }
    let mut color = None;
    let mut archived = false;
    for part in parts {
        if part == "archived" && !archived {
            archived = true;
        } else if allow_color && color.is_none() {
            let value = part
                .strip_prefix("color=#")
                .ok_or_else(|| format!("标题属性无效：{raw}"))?;
            if value.len() != 6 || !value.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err(format!("主题颜色应为 #RRGGBB：{raw}"));
            }
            color = Some(format!("#{}", value.to_ascii_uppercase()));
        } else {
            return Err(format!("标题属性无效：{raw}"));
        }
    }
    Ok((title.trim().into(), id.into(), color, archived))
}

struct Section {
    level: u8,
    title: String,
    start: usize,
    body_start: usize,
}

fn sections(source: &str) -> Vec<Section> {
    let mut result = Vec::new();
    let mut current = None::<(u8, String, usize)>;
    for (event, range) in Parser::new_ext(
        source,
        Options::ENABLE_TABLES | Options::ENABLE_YAML_STYLE_METADATA_BLOCKS,
    )
    .into_offset_iter()
    {
        match event {
            Event::Start(Tag::Heading { level, .. }) => {
                let level = match level {
                    HeadingLevel::H1 => 1,
                    HeadingLevel::H2 => 2,
                    HeadingLevel::H3 => 3,
                    _ => 4,
                };
                if level <= 3 {
                    current = Some((level, String::new(), range.start));
                }
            }
            Event::Text(value) | Event::Code(value) => {
                if let Some((_, title, _)) = current.as_mut() {
                    title.push_str(&value);
                }
            }
            Event::End(TagEnd::Heading(_)) => {
                if let Some((level, title, start)) = current.take() {
                    result.push(Section {
                        level,
                        title,
                        start,
                        body_start: range.end,
                    });
                }
            }
            _ => {}
        }
    }
    result
}

fn parse_theme(source: &str, locator: &str) -> Result<Theme, String> {
    let sections = sections(source);
    let mut theme = None::<Theme>;
    let mut project_index = None::<usize>;
    for (index, section) in sections.iter().enumerate() {
        let end = sections
            .get(index + 1)
            .map_or(source.len(), |next| next.start);
        let body = source
            .get(section.body_start..end)
            .unwrap_or("")
            .trim()
            .to_owned();
        let field = fields(&body);
        let (title, id, color, archived) = heading(&section.title, section.level == 1)?;
        let line = source[..section.start]
            .bytes()
            .filter(|&b| b == b'\n')
            .count()
            + 1;
        let source = format!("{locator}:{line}");
        match section.level {
            1 if theme.is_none() => {
                theme = Some(Theme {
                    id,
                    title,
                    color,
                    outcome: field.outcome,
                    time: field.time,
                    description: field.description,
                    archived,
                    content: body,
                    source,
                    projects: Vec::new(),
                })
            }
            1 => return Err(format!("{locator}：每个主题文件只能有一个一级标题。")),
            2 => {
                let theme = theme
                    .as_mut()
                    .ok_or_else(|| format!("{locator}：项目必须位于主题标题之后。"))?;
                theme.projects.push(Project {
                    id,
                    title,
                    outcome: field.outcome,
                    time: field.time,
                    description: field.description,
                    archived,
                    content: body,
                    source,
                    stages: Vec::new(),
                });
                project_index = Some(theme.projects.len() - 1);
            }
            3 => {
                let theme = theme
                    .as_mut()
                    .ok_or_else(|| format!("{locator}：阶段必须位于项目标题之后。"))?;
                let project = project_index
                    .and_then(|i| theme.projects.get_mut(i))
                    .ok_or_else(|| format!("{locator}：阶段必须位于项目标题之后。"))?;
                project.stages.push(Stage {
                    id,
                    title,
                    outcome: field.outcome,
                    time: field.time,
                    description: field.description,
                    archived,
                    content: body,
                    source,
                    actions: field.actions,
                });
            }
            _ => unreachable!(),
        }
    }
    theme.ok_or_else(|| format!("{locator}：缺少主题标题。"))
}

fn valid_outline(outline: &Outline) -> Result<(), String> {
    if outline.version.len() != 64
        || !outline
            .version
            .bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
    {
        return Err("大纲版本不是有效的 SHA-256。".into());
    }
    if DateTime::parse_from_rfc3339(&outline.generated_at).is_err() {
        return Err("大纲生成时间无效。".into());
    }
    let mut ids = HashSet::new();
    for theme in &outline.themes {
        if theme.title.trim().is_empty()
            || theme.color.as_ref().is_some_and(|c| {
                c.len() != 7
                    || !c.starts_with('#')
                    || !c[1..].bytes().all(|b| b.is_ascii_hexdigit())
            })
            || theme.projects.iter().any(|p| {
                p.title.trim().is_empty() || p.stages.iter().any(|s| s.title.trim().is_empty())
            })
        {
            return Err("大纲标题或主题颜色无效。".into());
        }
        for id in std::iter::once(&theme.id).chain(
            theme
                .projects
                .iter()
                .flat_map(|p| std::iter::once(&p.id).chain(p.stages.iter().map(|s| &s.id))),
        ) {
            if !valid_id(id) || !ids.insert(id) {
                return Err(format!("大纲标识无效或重复：{id}"));
            }
        }
    }
    Ok(())
}

fn compile(index: &Path) -> Result<Outline, String> {
    if index.file_name().and_then(|v| v.to_str()) != Some("index.md") {
        return Err("请选择名为 index.md 的大纲入口。".into());
    }
    let root = index.parent().ok_or("入口文件缺少目录。")?;
    let (index_bytes, index_handle, index_metadata) = read_file_locked(index, MAX_FILE_BYTES)?;
    let mut locks = vec![(index.to_owned(), index_handle, index_metadata)];
    let index_text = std::str::from_utf8(&index_bytes).map_err(|_| "入口文件必须使用 UTF-8。")?;
    let links = index_links(index_text)?;
    let mut hasher = Sha256::new();
    let mut total = index_bytes.len();
    let mut fingerprint = |name: &str, bytes: &[u8]| {
        hasher.update((name.len() as u64).to_be_bytes());
        hasher.update(name.as_bytes());
        hasher.update((bytes.len() as u64).to_be_bytes());
        hasher.update(bytes);
    };
    fingerprint("index.md", &index_bytes);
    let mut themes = Vec::new();
    for relative in links {
        let path = root.join(&relative);
        let (bytes, handle, metadata) = read_file_locked(&path, MAX_FILE_BYTES)?;
        locks.push((path, handle, metadata));
        total += bytes.len();
        if total > MAX_TOTAL_BYTES {
            return Err("大纲文件总大小超过限制。".into());
        }
        let label = relative.to_string_lossy().replace('\\', "/");
        fingerprint(&label, &bytes);
        let text = std::str::from_utf8(&bytes).map_err(|_| format!("{label} 必须使用 UTF-8。"))?;
        themes.push(parse_theme(text, &label)?);
    }
    for (path, handle, expected) in &locks {
        let current = fs::symlink_metadata(path).map_err(error)?;
        let opened = handle.metadata().map_err(error)?;
        if is_link_or_reparse(&current)
            || current.len() != expected.len()
            || current.modified().ok() != expected.modified().ok()
            || opened.len() != expected.len()
            || opened.modified().ok() != expected.modified().ok()
        {
            return Err(format!("大纲文件正在变化，请稍后重试：{}", path.display()));
        }
    }
    let outline = Outline {
        version: format!("{:x}", hasher.finalize()),
        generated_at: Utc::now().to_rfc3339(),
        themes,
    };
    valid_outline(&outline)?;
    Ok(outline)
}

fn live_outline(config: &Path) -> Result<Option<Outline>, String> {
    read_state(config)?.source.as_deref().map(compile).transpose()
}

pub(crate) fn live_titles(config: &Path) -> Result<Vec<(String, String)>, String> {
    Ok(live_outline(config)?.into_iter().flat_map(|outline| outline.themes)
        .filter(|theme| !theme.archived).map(|theme| (theme.id, theme.title)).collect())
}

#[derive(Default)]
pub(crate) struct DotReference {
    pub(crate) outline: Option<serde_json::Value>,
    pub(crate) plans: Vec<serde_json::Value>,
    pub(crate) schedule_stale: bool,
    pub(crate) schedule_unavailable: bool,
}

fn live_schedule(index: &Path) -> Result<Option<ReferenceSchedule>, String> {
    let parent = index.parent().ok_or("大纲入口缺少目录。")?;
    validate_local_path(parent)?;
    let path = parent.join(SCHEDULE_FILE);
    match fs::symlink_metadata(&path) {
        // A disconnected source is not an explicit removal of the schedule.
        Err(e) if e.kind() == std::io::ErrorKind::NotFound && parent.is_dir() => Ok(None),
        Err(e) => Err(error(e)),
        Ok(_) => {
            let input = serde_json::from_slice(&read_file(&path, MAX_FILE_BYTES)?)
                .map_err(|e| error(format!("参考排期格式无效：{e}")))?;
            validate_schedule(&input)?;
            Ok(Some(input))
        }
    }
}

/// Never fall back to a cached outline or schedule after a failed live read.
pub(crate) fn live_catalog(config: &Path) -> Result<DotReference, String> {
    use serde_json::json;
    let Some(index) = read_state(config)?.source else { return Ok(DotReference::default()); };
    let document = compile(&index)?;
    let (items, schedule_stale, schedule_unavailable) = match live_schedule(&index) {
        Ok(Some(input)) if input.outline_version == document.version => (input.items, false, false),
        Ok(Some(_)) => (vec![], true, false),
        Ok(None) => (vec![], false, false),
        Err(_) => (vec![], false, true),
    };
    let mut dated = Vec::new();
    let themes: Vec<_> = document.themes.iter().filter(|theme| !theme.archived).map(|theme| {
        let projects: Vec<_> = theme.projects.iter().filter(|project| !project.archived).map(|project| {
            let stages: Vec<_> = project.stages.iter().filter(|stage| !stage.archived).map(|stage| {
                let periods: Vec<_> = items.iter().filter(|item| item.theme_id == theme.id && item.project_id == project.id && item.stage_id == stage.id)
                    .map(|item| json!({"start":item.start,"end":item.end})).collect();
                dated.extend(items.iter().filter(|item| item.theme_id == theme.id && item.project_id == project.id && item.stage_id == stage.id)
                    .filter_map(|item| Some(json!({
                        "id":item.id,"title":stage.title,"date":item.start.as_ref()?,
                        "end_date":item.end,"start_minute":null,"duration_minutes":null,"source":"reference",
                        "scope_id":format!("reference:{}",theme.id)
                    }))));
                json!({"id":stage.id,"title":stage.title,"outcome":stage.outcome,"time":stage.time,"actions":stage.actions,"periods":periods})
            }).collect();
            json!({"id":project.id,"title":project.title,"outcome":project.outcome,"time":project.time,"stages":stages})
        }).collect();
        json!({"id":theme.id,"title":theme.title,"outcome":theme.outcome,"time":theme.time,"projects":projects})
    }).collect();
    Ok(DotReference {
        outline: Some(json!({"version":document.version,"themes":themes})),
        plans: dated, schedule_stale, schedule_unavailable,
    })
}

#[cfg(test)]
pub(crate) fn bind_for_test(config: &Path, path: &Path) -> Result<(), String> {
    let response = execute(config, ReferenceRequest { action: "bind".into(), path: Some(path.into()) });
    response.error.map_or(Ok(()), Err)
}

fn valid_date(value: &str) -> bool {
    NaiveDate::parse_from_str(value, "%Y-%m-%d")
        .map(|date| date.format("%Y-%m-%d").to_string() == value)
        .unwrap_or(false)
}

fn validate_schedule(schedule: &ReferenceSchedule) -> Result<(), String> {
    if schedule.version != 1
        || schedule.outline_version != schedule.outline.version
        || DateTime::parse_from_rfc3339(&schedule.generated_at).is_err()
    {
        return Err("参考排期的版本或生成时间无效。".into());
    }
    valid_outline(&schedule.outline)?;
    let mut ids = HashSet::new();
    for item in &schedule.items {
        if !valid_id(&item.id) || !ids.insert(&item.id) {
            return Err(format!("排期标识无效或重复：{}", item.id));
        }
        let linked = schedule
            .outline
            .themes
            .iter()
            .find(|t| t.id == item.theme_id)
            .and_then(|t| t.projects.iter().find(|p| p.id == item.project_id))
            .and_then(|p| p.stages.iter().find(|s| s.id == item.stage_id));
        if linked.is_none() {
            return Err(format!("排期关联的大纲层级不存在：{}", item.id));
        }
        if item.start.is_none() && item.end.is_none()
            || item.start.as_deref().is_some_and(|d| !valid_date(d))
            || item.end.as_deref().is_some_and(|d| !valid_date(d))
            || item
                .start
                .as_ref()
                .zip(item.end.as_ref())
                .is_some_and(|(a, b)| a > b)
        {
            return Err(format!("排期日期无效：{}", item.id));
        }
    }
    let mut focus = HashSet::new();
    if schedule
        .focus
        .iter()
        .any(|id| !ids.contains(id) || !focus.insert(id))
    {
        return Err("近期重点包含重复或不存在的排期。".into());
    }
    Ok(())
}

fn write_json(path: &Path, value: &impl Serialize, replace: bool) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(value).map_err(error)?;
    let parent = path.parent().ok_or("输出路径缺少目录。")?;
    validate_local_path(parent)?;
    if let Ok(metadata) = fs::symlink_metadata(path) {
        if !replace {
            return Err(format!("输出文件已存在：{}", path.display()));
        }
        if !metadata.is_file() || is_link_or_reparse(&metadata) {
            return Err("输出目标必须是普通文件。".into());
        }
    }
    let name = path
        .file_name()
        .and_then(|v| v.to_str())
        .ok_or("输出文件名无效。")?;
    let mut temp = None;
    for attempt in 0..100 {
        let candidate = parent.join(format!(".{name}.{}.{}.tmp", std::process::id(), attempt));
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => {
                temp = Some((candidate, file));
                break;
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(error(e)),
        }
    }
    let (temporary, mut file) = temp.ok_or("无法创建临时输出文件。")?;
    let result = (|| {
        file.write_all(&bytes).map_err(error)?;
        file.sync_all().map_err(error)?;
        drop(file);
        if replace {
            fs::rename(&temporary, path).map_err(error)
        } else {
            fs::hard_link(&temporary, path).map_err(error)?;
            fs::remove_file(&temporary).map_err(error)
        }
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

fn decode_state(bytes: &[u8]) -> Result<ReferenceState, String> {
    if bytes.len() > MAX_STATE_BYTES {
        return Err("参考快照超过大小限制。".into());
    }
    let state: ReferenceState =
        serde_json::from_slice(bytes).map_err(|e| error(format!("参考缓存损坏：{e}")))?;
    if state.source_id.as_ref().is_some_and(|id| {
        id.len() != 64 || !id.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
    }) {
        return Err("参考快照标识无效。".into());
    }
    if let (Some(source), Some(saved_id)) = (&state.source, &state.source_id) {
        if saved_id != &source_id(source) {
            return Err("参考缓存与绑定来源不一致。".into());
        }
    }
    if state.source.is_none() && state.source_id.is_none() && (state.document.is_some() || state.schedule.is_some()) {
        return Err("参考快照缺少标识。".into());
    }
    if let Some(outline) = &state.document {
        valid_outline(outline)?;
    }
    if let Some(schedule) = &state.schedule {
        validate_schedule(schedule)?;
    }
    Ok(state)
}

fn read_legacy_state(config: &Path) -> Result<ReferenceState, String> {
    let path = config.join(STATE_FILE);
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(ReferenceState::default()),
        Err(e) => Err(error(e)),
        Ok(_) => decode_state(&read_file(&path, MAX_STATE_BYTES as u64)?),
    }
}

fn read_db_state(db: &Connection) -> Result<Option<ReferenceState>, String> {
    db.query_row("SELECT state_json FROM reference_state WHERE singleton = 1", [], |row| row.get::<_, String>(0))
        .optional().map_err(error)?
        .map(|json| decode_state(json.as_bytes())).transpose()
}

fn write_db_state(db: &Connection, state: &ReferenceState) -> Result<(), String> {
    let json = serde_json::to_string(state).map_err(error)?;
    if json.len() > MAX_STATE_BYTES {
        return Err("参考快照超过大小限制。".into());
    }
    db.execute(
        "INSERT INTO reference_state(singleton, state_json) VALUES (1, ?1)
         ON CONFLICT(singleton) DO UPDATE SET state_json = excluded.state_json",
        [json],
    ).map_err(error)?;
    Ok(())
}

fn open_reference_db(config: &Path, flags: OpenFlags) -> Result<Option<Connection>, String> {
    let database = config.join(super::DATABASE_FILE);
    if !database.is_file() {
        return Ok(None);
    }
    let db = Connection::open_with_flags(database, flags).map_err(error)?;
    let version = db.query_row("PRAGMA user_version", [], |row| row.get::<_, u64>(0)).map_err(error)?;
    Ok((version >= 16).then_some(db))
}

fn read_state(config: &Path) -> Result<ReferenceState, String> {
    load_state(config).map(|(state, _)| state)
}

// The first successful refresh after a v16 upgrade still migrates the legacy cache.
fn load_state(config: &Path) -> Result<(ReferenceState, bool), String> {
    if let Some(db) = open_reference_db(config, OpenFlags::SQLITE_OPEN_READ_ONLY)? {
        if let Some(state) = read_db_state(&db)? {
            return Ok((state, false));
        }
        return Ok((read_legacy_state(config)?, true));
    }
    Ok((read_legacy_state(config)?, false))
}

fn write_state(config: &Path, state: &ReferenceState) -> Result<(), String> {
    match open_reference_db(config, OpenFlags::SQLITE_OPEN_READ_WRITE)? {
        Some(db) => write_db_state(&db, state),
        None => write_json(&config.join(STATE_FILE), state, true),
    }
}

fn unlink_source(state: &mut ReferenceState) {
    if let Some(source) = state.source.take() {
        state.source_id = Some(source_id(&source));
    }
}

pub(crate) fn prepare_export(config: &Path, copy: &Connection) -> Result<(), String> {
    let mut state = match read_db_state(copy)? {
        Some(state) => state,
        None => read_legacy_state(config)?,
    };
    if let Some(index) = &state.source {
        if let Ok(document) = compile(index) {
            state.document = Some(document);
        }
        if let Ok(schedule) = live_schedule(index) {
            state.schedule = schedule;
        }
    }
    unlink_source(&mut state);
    write_db_state(copy, &state)
}

pub(crate) fn prepare_import(config: &Path, staged: &Path, source_version: u64) -> Result<(), String> {
    let db = Connection::open_with_flags(staged, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(error)?;
    if source_version >= 16 {
        let mut state = read_db_state(&db)?.unwrap_or_default();
        unlink_source(&mut state);
        write_db_state(&db, &state)
    } else {
        // Old backups did not carry references. Keep the receiving app's reference state.
        // A missing row still permits reading the receiving app's legacy cache.
        if let Ok(state) = read_state(config) {
            write_db_state(&db, &state)?;
        }
        Ok(())
    }
}

// A workspace refresh reads both inputs under the same lock. Absence is a
// successful removal; a failed input retains only its own last-good value.
fn refresh_state(
    config: &Path,
    state: &mut ReferenceState,
    action: &str,
    needs_import: bool,
) -> Result<(), String> {
    let Some(path) = state.source.as_deref() else { return Ok(()); };
    let mut errors = Vec::new();
    let mut next = ReferenceState {
        source: state.source.clone(),
        source_id: state.source_id.clone(),
        ..Default::default()
    };
    if action != "read_schedule" {
        match compile(path) {
            Ok(document) => next.document = Some(document),
            Err(message) => errors.push(message),
        }
    }
    let schedule = if matches!(action, "read_schedule" | "read_workspace") {
        match live_schedule(path) {
            Ok(value) => Some(value),
            Err(message) => { errors.push(message); None }
        }
    } else {
        None
    };
    // Compilation timestamps change even if the input and the parsed result did not.
    let document_changed = next.document.as_ref().is_some_and(|doc| {
        state.document.as_ref().is_none_or(|old| doc.version != old.version || doc.themes != old.themes)
    });
    let schedule_changed = schedule.as_ref().is_some_and(|value| *value != state.schedule);
    if document_changed || schedule_changed || (needs_import && next.document.is_some()) {
        if !document_changed {
            next.document = state.document.clone();
        }
        next.schedule = schedule.unwrap_or_else(|| state.schedule.clone());
        match write_state(config, &next) {
            Ok(()) => *state = next,
            Err(message) => errors.push(message),
        }
    }
    if errors.is_empty() { Ok(()) } else { Err(errors.join("\n")) }
}

fn execute(config: &Path, request: ReferenceRequest) -> ReferenceResponse {
    let (mut state, needs_import) = match load_state(config) {
        Ok(state) => state,
        Err(error) => {
            return ReferenceResponse {
                document: None,
                schedule: None,
                error: Some(error),
                source_id: None,
                snapshot_only: false,
            }
        }
    };
    let result = match request.action.as_str() {
        "bind" => (|| {
            let path = request.path.ok_or("请选择大纲入口文件。")?;
            let document = compile(&path)?;
            let path = fs::canonicalize(path).map_err(error)?;
            let next = ReferenceState {
                source_id: Some(source_id(&path)), source: Some(path),
                document: Some(document), schedule: None,
            };
            write_state(config, &next)?;
            state = next;
            Ok(())
        })(),
        "read" | "refresh" | "read_schedule" | "read_workspace" => {
            refresh_state(config, &mut state, &request.action, needs_import)
        }
        _ => Err("不支持的参考资料操作。".into()),
    };
    let source_id = state
        .source_id
        .or_else(|| state.source.as_ref().map(|p| source_id(p)));
    let snapshot_only = state.source.is_none() && (state.document.is_some() || state.schedule.is_some());
    ReferenceResponse {
        document: state.document,
        schedule: state.schedule,
        error: result.err(),
        source_id,
        snapshot_only,
    }
}

#[tauri::command]
pub fn handle_reference_request(app: AppHandle, request: ReferenceRequest) -> ReferenceResponse {
    let _guard = match REFERENCE_LOCK.lock() {
        Ok(guard) => guard,
        Err(_) => {
            return ReferenceResponse {
                document: None,
                schedule: None,
                error: Some("参考读取暂不可用，请重启后重试。".into()),
                source_id: None,
                snapshot_only: false,
            }
        }
    };
    let config = match app.path().app_config_dir() {
        Ok(path) => path,
        Err(e) => {
            return ReferenceResponse {
                document: None,
                schedule: None,
                error: Some(error(e)),
                source_id: None,
                snapshot_only: false,
            }
        }
    };
    if let Err(e) = fs::create_dir_all(&config) {
        return ReferenceResponse {
            document: None,
            schedule: None,
            error: Some(error(e)),
            source_id: None,
            snapshot_only: false,
        };
    }
    let _master = match super::master_lock::try_acquire(&config, false) {
        Ok(guard) => guard,
        Err(message) => return ReferenceResponse {
            document: None, schedule: None, error: Some(message), source_id: None, snapshot_only: false,
        },
    };
    execute(&config, request)
}

pub fn run_cli() -> Result<bool, String> {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new("--compile-reference")) {
        return Ok(false);
    }
    let input = args
        .next()
        .map(PathBuf::from)
        .ok_or("请提供 index.md 路径。")?;
    let output = args
        .next()
        .map(PathBuf::from)
        .ok_or("请提供输出 JSON 路径。")?;
    if output.extension().and_then(|value| value.to_str()) != Some("json") {
        return Err("输出文件必须使用 .json 扩展名。".into());
    }
    let replace = match args.next() {
        None => false,
        Some(flag) if flag == "--replace" && args.next().is_none() => true,
        _ => return Err("用法：--compile-reference <index.md> <output.json> [--replace]".into()),
    };
    if input == output {
        return Err("输出不能覆盖大纲入口。".into());
    }
    let document = compile(&input)?;
    let parent = output.parent().ok_or("输出路径缺少目录。")?;
    validate_local_path(parent)?;
    reject_git_worktree(&parent.canonicalize().map_err(error)?)?;
    write_json(&output, &document, replace)?;
    println!("{}", document.version);
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn fixture() -> PathBuf {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("reference-tests")
            .join(format!(
                "{}-{}",
                std::process::id(),
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
        fs::create_dir_all(&path).unwrap();
        path
    }

    const STUDY: &str = "---\nreview_status: pending\n---\n# Study {#study color=#337755}\n\n**成果：** Complete coursework\n\n## Course {#course}\n\n### Review {#review}\n\n**时间：** November\n\n- Read chapter\n\n| Topic | Detail |\n| --- | --- |\n| A | B |\n";

    #[test]
    fn authored_theme_projects_and_stages_become_readable_outline() {
        let theme = parse_theme(STUDY, "study.md").unwrap();
        assert_eq!(theme.id, "study");
        assert_eq!(theme.outcome, "Complete coursework");
        assert_eq!(theme.projects[0].id, "course");
        assert_eq!(theme.projects[0].stages[0].time, "November");
        assert_eq!(theme.projects[0].stages[0].actions[0], "Read chapter");
        assert!(theme.projects[0].stages[0]
            .content
            .contains("| Topic | Detail |"));
    }

    #[test]
    fn compile_uses_only_declared_themes_and_fingerprints_all_sources() {
        let root = fixture();
        let index = root.join("index.md");
        fs::write(
            &index,
            "---\nreview_status: pending\n---\n# Index\n\n[[study.md]]\n- [Life](life.md)\n",
        )
        .unwrap();
        fs::write(root.join("study.md"), STUDY).unwrap();
        fs::write(
            root.join("life.md"),
            "# Life {#life}\n\n## Home {#home}\n\n### Rest {#rest}\n",
        )
        .unwrap();
        fs::write(root.join("not-linked.md"), "not a theme").unwrap();
        let first = compile(&index).unwrap();
        assert_eq!(first.themes.len(), 2);
        assert_eq!(first.version, compile(&index).unwrap().version);
        assert_eq!(first.themes[0].source, "study.md:4");
        fs::write(
            root.join("life.md"),
            "# Life {#life}\n\n## Home {#home}\n\n### Rest {#rest}\n\nAdded.\n",
        )
        .unwrap();
        assert_ne!(first.version, compile(&index).unwrap().version);
        fs::write(root.join("life.md"), "# Life {#study}\n").unwrap();
        assert!(compile(&index).unwrap_err().contains("重复"));
    }

    #[test]
    fn unsafe_links_and_duplicate_ids_are_rejected() {
        for link in [
            "../outside.md",
            "C:/outside.md",
            "https://example.com/a.md",
            "/outside.md",
            "nested/../../outside.md",
            "a.md#section",
        ] {
            assert!(safe_relative_path(link).is_err(), "{link}");
        }
        assert!(index_links("[[same.md]]\n[[same.md]]\n").is_err());
        assert!(heading(&format!("Title {{#{}}}", "x".repeat(81)), true).is_err());
        assert!(parse_theme("# Missing id\n", "missing.md").is_err());
    }

    #[test]
    fn a_missing_source_folder_is_not_a_deleted_schedule() {
        let root = fixture();
        assert!(live_schedule(&root.join("unavailable").join("index.md")).is_err());
        assert!(live_schedule(&root.join("index.md")).unwrap().is_none());
    }

    #[test]
    fn portable_snapshot_refreshes_schedule_independently_of_outline_errors() {
        let root = fixture();
        let index = root.join("index.md");
        fs::write(&index, "[[study.md]]\n").unwrap();
        fs::write(root.join("study.md"), STUDY).unwrap();
        let outline = compile(&index).unwrap();
        let copy = Connection::open_in_memory().unwrap();
        copy.execute_batch(include_str!("../migrations/0016_portable_reference.sql")).unwrap();
        let cached = ReferenceState {
            source: Some(index), source_id: None, document: Some(outline.clone()),
            schedule: Some(ReferenceSchedule {
                version: 1, outline_version: outline.version.clone(),
                generated_at: "2026-10-29T10:00:00Z".into(), outline, items: vec![], focus: vec![],
            }),
        };
        fs::write(root.join("study.md"), "# Broken title\n").unwrap();
        write_db_state(&copy, &cached).unwrap();
        prepare_export(&root, &copy).unwrap();
        let result = read_db_state(&copy).unwrap().unwrap();
        assert!(result.source.is_none() && result.document.is_some());
        assert!(result.schedule.is_none(), "explicit removal must not resurrect the cache");
        write_db_state(&copy, &cached).unwrap();
        fs::write(root.join(SCHEDULE_FILE), "bad json").unwrap();
        prepare_export(&root, &copy).unwrap();
        assert!(read_db_state(&copy).unwrap().unwrap().schedule.is_some());
    }

    #[test]
    fn workspace_refresh_updates_both_sources_once_and_skips_unchanged_writes() {
        let root = fixture();
        let db = Connection::open(root.join(super::super::DATABASE_FILE)).unwrap();
        db.execute_batch(include_str!("../migrations/0016_portable_reference.sql")).unwrap();
        db.execute_batch("CREATE TABLE writes(dummy INTEGER);
            CREATE TRIGGER count_updates AFTER UPDATE ON reference_state BEGIN
            INSERT INTO writes VALUES(1); END;").unwrap();
        let writes = || db.query_row("SELECT count(*) FROM writes", [], |row| row.get::<_, i64>(0)).unwrap();
        let index = root.join("index.md");
        let source = root.join("study.md");
        fs::write(&index, "[[study.md]]\n").unwrap();
        fs::write(&source, STUDY).unwrap();
        bind_for_test(&root, &index).unwrap();
        fs::write(&source, format!("{STUDY}\nNew material.")).unwrap();
        let outline = compile(&index).unwrap();
        let schedule = ReferenceSchedule {
            version: 1, outline_version: outline.version.clone(),
            generated_at: "2026-10-29T10:00:00Z".into(), outline, items: vec![], focus: vec![],
        };
        write_json(&root.join(SCHEDULE_FILE), &schedule, false).unwrap();
        let read = || execute(&root, ReferenceRequest { action: "read_workspace".into(), path: None });
        let result = read();
        assert!(result.error.is_none(), "{:?}", result.error);
        assert_eq!(result.document.unwrap().version, schedule.outline_version);
        assert!(result.schedule.is_some());
        assert_eq!(writes(), 1);
        // Do not depend on both calls landing within one tick of the clock.
        db.execute_batch("UPDATE reference_state SET state_json =
            json_set(state_json,'$.document.generated_at','2020-01-01T00:00:00Z');").unwrap();
        let previous = writes();
        assert!(read().error.is_none());
        assert_eq!(writes(), previous);

        fs::write(root.join(SCHEDULE_FILE), "bad json").unwrap();
        fs::write(&source, STUDY).unwrap();
        let partial = read();
        assert!(partial.error.is_some());
        assert_ne!(partial.document.unwrap().version, schedule.outline_version);
        assert!(partial.schedule.is_some(), "retain good cached schedule on parse failure");
        fs::write(&source, "# Broken title\n").unwrap();
        fs::remove_file(root.join(SCHEDULE_FILE)).unwrap();
        let missing = read();
        assert!(missing.error.is_some());
        assert!(missing.document.is_some());
        assert!(missing.schedule.is_none(), "absence clears a schedule even when outline refresh fails");
        assert!(read_state(&root).unwrap().schedule.is_none());
    }

    #[test]
    fn failed_refresh_preserves_last_good_document_and_schedule() {
        let root = fixture();
        let index = root.join("index.md");
        let source = root.join("study.md");
        fs::write(&index, "[[study.md]]\n").unwrap();
        fs::write(&source, STUDY).unwrap();
        let bound = execute(
            &root,
            ReferenceRequest {
                action: "bind".into(),
                path: Some(index.clone()),
            },
        );
        assert!(bound.error.is_none());
        let outline = bound.document.unwrap();
        let schedule = ReferenceSchedule {
            version: 1,
            outline_version: outline.version.clone(),
            generated_at: "2026-10-29T10:00:00+08:00".into(),
            outline: outline.clone(),
            items: vec![ScheduleItem {
                id: "item".into(),
                theme_id: "study".into(),
                project_id: "course".into(),
                stage_id: "review".into(),
                start: Some("2026-11-01".into()),
                end: None,
            }],
            focus: vec!["item".into()],
        };
        write_json(&root.join(SCHEDULE_FILE), &schedule, false).unwrap();
        let loaded = execute(
            &root,
            ReferenceRequest {
                action: "read_schedule".into(),
                path: None,
            },
        );
        assert!(loaded.error.is_none());
        assert!(loaded.schedule.is_some());
        fs::write(root.join(SCHEDULE_FILE), "invalid json").unwrap();
        let failed = execute(
            &root,
            ReferenceRequest {
                action: "read_schedule".into(),
                path: None,
            },
        );
        assert!(failed.error.is_some());
        assert_eq!(failed.schedule.unwrap().outline_version, outline.version);
        fs::write(&source, "# Broken title\n").unwrap();
        let failed = execute(
            &root,
            ReferenceRequest {
                action: "refresh".into(),
                path: None,
            },
        );
        assert!(failed.error.is_some());
        assert_eq!(failed.document.unwrap().version, outline.version);
        let failed = execute(
            &root,
            ReferenceRequest {
                action: "bind".into(),
                path: Some(root.join("missing-index.md")),
            },
        );
        assert!(failed.error.is_some());
        assert!(failed.schedule.is_some());
    }

    #[test]
    fn missing_schedule_does_not_restore_stale_cache_on_error() {
        let root = fixture();
        let index = root.join("index.md");
        let schedule_path = root.join(SCHEDULE_FILE);
        fs::write(&index, "[[study.md]]\n").unwrap();
        fs::write(root.join("study.md"), STUDY).unwrap();
        let outline = execute(
            &root,
            ReferenceRequest {
                action: "bind".into(),
                path: Some(index),
            },
        )
        .document
        .unwrap();
        let schedule = ReferenceSchedule {
            version: 1,
            outline_version: outline.version.clone(),
            generated_at: "2026-10-29T10:00:00Z".into(),
            outline,
            items: vec![ScheduleItem {
                id: "item".into(),
                theme_id: "study".into(),
                project_id: "course".into(),
                stage_id: "review".into(),
                start: Some("2026-11-01".into()),
                end: None,
            }],
            focus: vec!["item".into()],
        };
        write_json(&schedule_path, &schedule, false).unwrap();
        let read_schedule = || {
            execute(
                &root,
                ReferenceRequest {
                    action: "read_schedule".into(),
                    path: None,
                },
            )
        };
        let loaded = read_schedule();
        assert!(loaded.error.is_none());
        assert!(loaded.schedule.is_some());
        fs::remove_file(&schedule_path).unwrap();
        let missing = read_schedule();
        assert!(missing.error.is_none());
        assert!(missing.schedule.is_none());
        fs::write(&schedule_path, "invalid json").unwrap();
        let failed = read_schedule();
        assert!(failed.error.is_some());
        assert!(failed.schedule.is_none());
    }

    #[test]
    fn binding_another_source_clears_schedule_and_output_does_not_clobber() {
        let root = fixture();
        let index = root.join("index.md");
        fs::write(&index, "[[study.md]]\n").unwrap();
        fs::write(root.join("study.md"), STUDY).unwrap();
        let bound = execute(
            &root,
            ReferenceRequest {
                action: "bind".into(),
                path: Some(index),
            },
        );
        let first_source = bound.source_id.clone().unwrap();
        let outline = bound.document.unwrap();
        let schedule = ReferenceSchedule {
            version: 1,
            outline_version: outline.version.clone(),
            generated_at: "2026-10-29T10:00:00Z".into(),
            outline: outline.clone(),
            items: vec![],
            focus: vec![],
        };
        write_json(&root.join(SCHEDULE_FILE), &schedule, false).unwrap();
        assert!(execute(
            &root,
            ReferenceRequest {
                action: "read_schedule".into(),
                path: None
            }
        )
        .schedule
        .is_some());
        let other = root.join("other");
        fs::create_dir(&other).unwrap();
        fs::write(other.join("index.md"), "[[life.md]]\n").unwrap();
        fs::write(other.join("life.md"), "# Life {#life}\n").unwrap();
        let rebound = execute(
            &root,
            ReferenceRequest {
                action: "bind".into(),
                path: Some(other.join("index.md")),
            },
        );
        assert!(rebound.error.is_none());
        assert_ne!(rebound.source_id.as_deref(), Some(first_source.as_str()));
        assert!(rebound.schedule.is_none());
        let missing = execute(
            &root,
            ReferenceRequest {
                action: "read_schedule".into(),
                path: None,
            },
        );
        assert!(missing.error.is_none());
        assert!(missing.schedule.is_none());
        let output = root.join("result.json");
        fs::write(&output, "do not overwrite").unwrap();
        assert!(write_json(&output, &outline, false).is_err());
        assert_eq!(fs::read_to_string(output).unwrap(), "do not overwrite");
    }

    #[test]
    fn schedule_requires_valid_relationships_dates_and_focus() {
        let root = fixture();
        fs::write(root.join("index.md"), "[[study.md]]\n").unwrap();
        fs::write(root.join("study.md"), STUDY).unwrap();
        let outline = compile(&root.join("index.md")).unwrap();
        let mut schedule = ReferenceSchedule {
            version: 1,
            outline_version: outline.version.clone(),
            generated_at: "2026-10-29T10:00:00Z".into(),
            outline,
            items: vec![ScheduleItem {
                id: "one".into(),
                theme_id: "study".into(),
                project_id: "course".into(),
                stage_id: "review".into(),
                start: Some("2026-02-29".into()),
                end: None,
            }],
            focus: vec!["one".into()],
        };
        assert!(validate_schedule(&schedule).is_err());
        schedule.items[0].start = Some("2026-02-28".into());
        assert!(validate_schedule(&schedule).is_ok());
        schedule.items[0].stage_id = "unknown".into();
        assert!(validate_schedule(&schedule).is_err());
        schedule.items[0].stage_id = "review".into();
        schedule.focus.push("one".into());
        assert!(validate_schedule(&schedule).is_err());
    }
}

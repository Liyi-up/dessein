mod extract;
#[cfg(test)]
mod tests;
mod titles;

use crate::agents::Agent as Source;
use serde::Serialize;
use serde_json::Value;
use std::{collections::{HashMap, HashSet, VecDeque}, env, fs, os::unix::fs::OpenOptionsExt, path::{Path, PathBuf}, process::{Command, Stdio}, sync::{Arc, Mutex}, time::UNIX_EPOCH};
use uuid::Uuid;

#[derive(Clone)]
struct Candidate { source: Source, root: PathBuf, path: PathBuf, title: String, updated: u64 }

impl Candidate {
    fn open(&self) -> Option<fs::File> {
        let path = self.path.canonicalize().ok()?;
        if path != self.path || !path.starts_with(&self.root) { return None; }
        open_regular(&path)
    }
}

fn open_regular(path: &Path) -> Option<fs::File> {
    let file = fs::OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK).open(path).ok()?;
    file.metadata().ok()?.is_file().then_some(file)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary { key: String, source: Source, title: String, updated_at: u64 }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Catalog { entries: Vec<Summary>, unavailable: Vec<Source>, next_cursor: Option<String> }

#[derive(Default)]
struct Snapshot {
    pending: VecDeque<Candidate>, issued: HashMap<String, Candidate>, next: Option<String>, unavailable: Vec<Source>,
    retained: Option<String>,
}

#[derive(Default)]
pub struct Recent(Arc<Mutex<Snapshot>>);

fn folder(variable: &str, default: PathBuf) -> PathBuf {
    env::var_os(variable).map(PathBuf::from).filter(|path| path.is_absolute()).unwrap_or(default)
}

fn children(path: &Path) -> Result<Vec<PathBuf>, ()> {
    match fs::read_dir(path) {
        Ok(entries) => Ok(entries.filter_map(Result::ok).filter(|entry| entry.file_type().is_ok_and(|kind| !kind.is_symlink())).map(|entry| entry.path()).collect()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(_) => Err(()),
    }
}

fn candidate(source: Source, root: &Path, path: PathBuf, title: &str, stamp: Option<u64>) -> Option<Candidate> {
    let canonical = path.canonicalize().ok()?;
    let root = root.canonicalize().ok()?;
    if !canonical.starts_with(&root) { return None; }
    let metadata = canonical.metadata().ok()?;
    if !metadata.is_file() || metadata.len() == 0 { return None; }
    let updated = stamp.or_else(|| Some(metadata.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64))?;
    Some(Candidate { source, root, path: canonical, title: title.into(), updated })
}

fn indexed_codex(home: &Path, names: &HashMap<String, String>, rows: &mut Vec<Candidate>) -> Result<bool, ()> {
    let mut databases = children(home)?;
    databases.retain(|path| path.file_name().and_then(|name| name.to_str()).is_some_and(|name| name.starts_with("state_") && name.ends_with(".sqlite")));
    databases.sort_by_key(|path| path.file_stem().and_then(|name| name.to_str())?.strip_prefix("state_")?.parse::<u32>().ok());
    let Some(db) = databases.last() else { return Ok(false) };
    let output = ["COALESCE(recency_at_ms,updated_at_ms,updated_at*1000)", "updated_at*1000"].iter().find_map(|stamp| {
        ["name", "NULL"].iter().find_map(|column| {
            let sql = format!("SELECT id, rollout_path, {column} AS label, {stamp} AS stamp FROM threads WHERE archived=0 AND source NOT LIKE '%subagent%' AND source!='exec'");
            Command::new("/usr/bin/sqlite3").args(["-init","/dev/null","-readonly","-batch","-json","-cmd",".timeout 250"]).arg(db).arg(sql)
                .stdin(Stdio::null()).output().ok().filter(|reply| reply.status.success())
        })
    }).ok_or(())?;
    if output.stdout.is_empty() { return Ok(true); }
    let list: Vec<Value> = serde_json::from_slice(&output.stdout).map_err(|_| ())?;
    let root = home.join("sessions");
    for item in list {
        if let Some(path) = item["rollout_path"].as_str() {
            let title = item["label"].as_str().and_then(titles::nonblank)
                .or_else(|| item["id"].as_str().and_then(|id| names.get(id)).map(String::as_str)).unwrap_or_default();
            rows.extend(candidate(Source::Codex, &root, path.into(), title, item["stamp"].as_u64()));
        }
    }
    Ok(true)
}

fn collect(source: Source, home: &Path, rows: &mut Vec<Candidate>) -> Result<(), ()> {
    let names = if source == Source::Codex { titles::codex_names(home) } else { HashMap::new() };
    let (root, depth) = match source {
        Source::Codex => {
            if indexed_codex(home, &names, rows).unwrap_or(false) { return Ok(()); }
            (home.join("sessions"), 3)
        }
        Source::Claude => (home.join("projects"), 1),
        Source::Deepseek => (home.join("sessions"), 2),
        Source::Gemini => (home.join("tmp"), 2),
    };
    let mut dirs = vec![root.clone()];
    for level in 0..depth {
        let mut next = Vec::new();
        for dir in dirs {
            for child in children(&dir)? {
                if child.is_dir() && (source != Source::Gemini || level == 0 || child.ends_with("chats")) { next.push(child); }
            }
        }
        dirs = next;
    }
    for dir in dirs {
        for path in children(&dir)? {
            let Some(name) = path.file_name().and_then(|name| name.to_str()) else { continue };
            let valid = match source {
                Source::Codex => name.starts_with("rollout-") && name.ends_with(".jsonl"),
                Source::Claude => name.strip_suffix(".jsonl").is_some_and(|id| Uuid::parse_str(id).is_ok()),
                Source::Deepseek => name == "session.v4.jsonl.zstd",
                Source::Gemini => name.starts_with("session-") && (name.ends_with(".jsonl") || name.ends_with(".json")),
            };
            if valid {
                let title = if source == Source::Codex {
                    name.strip_suffix(".jsonl").and_then(|stem| stem.get(stem.len().checked_sub(36)?..))
                        .and_then(|id| names.get(id)).map(String::as_str).unwrap_or_default()
                } else { "" };
                rows.extend(candidate(source, &root, path, title, None));
            }
        }
    }
    Ok(())
}

fn child_session(row: &Value) -> bool {
    row["isSidechain"] == true || !row["parentSession"].is_null() || row["delegationDepth"].as_u64().unwrap_or(0) > 0 ||
        row["kind"].as_str().is_some_and(|kind| matches!(kind, "subagent" | "sub-agent" | "child")) ||
        row.pointer("/payload/source/subagent").is_some() || row.pointer("/payload/source").is_some_and(|source| source == "exec")
}

impl Snapshot {
    fn new(mut rows: Vec<Candidate>, unavailable: Vec<Source>) -> Self {
        rows.sort_unstable_by(|left, right| right.updated.cmp(&left.updated).then_with(|| left.path.cmp(&right.path)));
        let mut seen = HashSet::new();
        rows.retain(|row| seen.insert(row.path.clone()));
        Self { pending: rows.into(), unavailable, ..Self::default() }
    }

    fn refresh(&mut self, rows: Vec<Candidate>, unavailable: Vec<Source>, keep_key: Option<&str>) {
        let selected = keep_key.and_then(|key| self.issued.remove_entry(key));
        *self = Self::new(rows, unavailable);
        if let Some((key, item)) = selected {
            self.retained = Some(key.clone());
            self.issued.insert(key, item);
        }
    }

    fn page(&mut self, cursor: Option<&str>) -> Result<Catalog, String> {
        if self.next.as_deref() != cursor { return Err("列表已刷新，请重新打开最近对话。".into()); }
        let mut entries = Vec::new();
        while entries.len() < 3 {
            let Some(mut row) = self.pending.pop_front() else { break };
            let Some(title) = titles::read(&row) else { continue };
            let key = self.retained.as_ref().filter(|key| self.issued.get(*key).is_some_and(|selected|
                selected.source == row.source && selected.path == row.path)).cloned().unwrap_or_else(|| Uuid::new_v4().to_string());
            row.title = title.clone();
            entries.push(Summary { key: key.clone(), source: row.source, title, updated_at: row.updated });
            self.issued.insert(key, row);
        }
        self.next = (!self.pending.is_empty()).then(|| Uuid::new_v4().to_string());
        Ok(Catalog { entries, unavailable: self.unavailable.clone(), next_cursor: self.next.clone() })
    }
}

#[tauri::command]
pub async fn recent_conversations(state: tauri::State<'_, Recent>, cursor: Option<String>, keep_key: Option<String>) -> Result<Catalog, String> {
    let registry = Arc::clone(&state.0);
    let home = PathBuf::from(env::var_os("HOME").ok_or("无法定位用户目录。")?);
    tauri::async_runtime::spawn_blocking(move || {
        let mut snapshot = registry.lock().unwrap();
        if let Some(key) = cursor.as_deref() { return snapshot.page(Some(key)); }
        let mut rows = Vec::new(); let mut unavailable = Vec::new();
        let sources = [(Source::Codex, folder("CODEX_HOME", home.join(".codex"))), (Source::Claude, folder("CLAUDE_CONFIG_DIR", home.join(".claude"))),
            (Source::Deepseek, folder("DSH_HOME", home.join(".dsh"))), (Source::Gemini, home.join(".gemini"))];
        #[cfg(feature = "verify")]
        let sources = if crate::verify::requested() { crate::verify_fixtures::sources()? } else { sources };
        for (source, path) in sources {
            if collect(source, &path, &mut rows).is_err() { unavailable.push(source); }
        }
        snapshot.refresh(rows, unavailable, keep_key.as_deref());
        snapshot.page(None)
    }).await.map_err(|_| "读取最近对话失败。")?
}

#[tauri::command]
pub async fn conversation_excerpt(state: tauri::State<'_, Recent>, key: String) -> Result<extract::Excerpt, String> {
    let registry = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || {
        let item = registry.lock().unwrap().issued.get(&key).cloned().ok_or("列表已刷新，请重新选择对话。")?;
        #[cfg(feature = "verify")]
        if crate::verify::interaction() && item.title == crate::verify_fixtures::SLOW_TITLE { crate::verify_fixtures::wait_for_reply(); }
        extract::read(&item)
    }).await.map_err(|_| "无法读取对话。")?
}

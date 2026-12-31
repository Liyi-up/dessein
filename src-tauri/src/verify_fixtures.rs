use std::{fs, io::Write, path::PathBuf, sync::{Condvar, Mutex, OnceLock}, time::{Duration, UNIX_EPOCH}};
use crate::agents::Agent;
use tauri::{App, Manager};

static ROOT: OnceLock<PathBuf> = OnceLock::new();
static SAMPLE_PATH: OnceLock<PathBuf> = OnceLock::new();
pub const SLOW_TITLE: &str = "验收：浮窗上沿";

#[derive(Clone, Copy, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Timing { Normal, Hold, Immediate }
static TIMING: Mutex<Timing> = Mutex::new(Timing::Normal);
static RELEASE: Condvar = Condvar::new();

#[tauri::command]
pub fn fixture_timing(mode: Timing) -> Result<(), String> {
    if !crate::verify::interaction() { return Err("仅限交互验收。".into()); }
    *TIMING.lock().unwrap() = mode;
    RELEASE.notify_all();
    Ok(())
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceUpdate { Partial, Finish, Append, Remove }

#[tauri::command]
pub fn fixture_source(update: SourceUpdate) -> Result<(), String> {
    if !crate::verify::interaction() { return Err("仅限交互验收。".into()); }
    let path = SAMPLE_PATH.get().ok_or("未初始化验收记录。")?;
    let tail = match update {
        SourceUpdate::Partial => "\n{\"type\":\"assistant\"",
        SourceUpdate::Finish => ",\"message\":{\"content\":\"外部会话新回复：仅验收键盘。\"}}\n",
        SourceUpdate::Append => "{\"type\":\"user\",\"message\":{\"content\":\"预览后才写入的消息。\"}}\n",
        SourceUpdate::Remove => return fs::remove_file(path).map_err(|_| "未能移除验收记录。".into()),
    };
    fs::OpenOptions::new().append(true).open(path).and_then(|mut file| file.write_all(tail.as_bytes())).map_err(|_| "未能更新验收记录。".into())
}

pub fn wait_for_reply() {
    let mode = TIMING.lock().unwrap();
    match *mode {
        Timing::Hold => { drop(RELEASE.wait_timeout_while(mode, Duration::from_secs(30), |mode| *mode == Timing::Hold).unwrap()); }
        Timing::Normal => { drop(mode); std::thread::sleep(Duration::from_millis(1400)); }
        Timing::Immediate => (),
    }
}

pub fn prepare(app: &App) -> Result<(), Box<dyn std::error::Error>> {
    let root = app.path().app_config_dir()?.join("fixture-records");
    for index in 0..7 {
        let title = match index {
            0 => SLOW_TITLE.to_owned(),
            1 => "验收：访谈周报要能回到原话，在保留每条结论出处的同时，核对受访者的原句、录音时间点与下一轮追问".to_owned(),
            _ => format!("验收：草稿 {index}"),
        };
        let message = format!("这段是第 {index} 条对话的正文，不是标题。");
        let id = uuid::Uuid::new_v4().to_string();
        let (path, turn) = if index % 2 == 0 {
            (root.join(format!("claude/projects/demo/{id}.jsonl")),
             serde_json::json!({"type":"user","message":{"content":message}}))
        } else {
            (root.join(format!("codex/sessions/2026/01/01/rollout-2026-01-01T00-00-00-{id}.jsonl")),
             serde_json::json!({"type":"event_msg","payload":{"type":"user_message","message":message}}))
        };
        fs::create_dir_all(path.parent().unwrap())?;
        let mut rows = turn.to_string();
        if index % 2 == 0 {
            rows.push_str(&format!("\n{}", serde_json::json!({"type":"ai-title","sessionId":id,"aiTitle":title})));
        } else {
            let mut names = fs::OpenOptions::new().create(true).append(true).open(root.join("codex/session_index.jsonl"))?;
            writeln!(names, "{}", serde_json::json!({"id":id,"thread_name":title}))?;
        }
        if index == 0 {
            let text = format!("{}方案二：保持上沿，单独验收回退。", "展开浮窗时保持上沿不动。\n".repeat(200));
            rows.push_str(&format!("\n{}", serde_json::json!({"type":"assistant","message":{"content":text}})));
            SAMPLE_PATH.set(path.clone()).map_err(|_| "验收记录已初始化")?;
        }
        fs::write(&path, rows)?;
        fs::File::open(path)?.set_modified(UNIX_EPOCH + Duration::from_secs(2_000_000_000 - index))?;
    }
    ROOT.set(root).map_err(|_| "验收目录已存在")?;
    Ok(())
}

pub fn sources() -> Result<[(Agent, PathBuf); 4], String> {
    let root = ROOT.get().ok_or("未初始化验收记录。")?;
    Ok([(Agent::Codex, root.join("codex")), (Agent::Claude, root.join("claude")),
        (Agent::Deepseek, root.join("dsh")), (Agent::Gemini, root.join("gemini"))])
}

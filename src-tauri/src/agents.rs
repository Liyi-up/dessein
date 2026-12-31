use crate::{host::{self, Outcome, Scratch}, methods};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    io::{Read, Write},
    os::unix::process::CommandExt,
    process::{Command, Stdio},
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Agent { Codex, Claude, Deepseek, Gemini }

impl Agent {
    fn binary(self) -> &'static str {
        match self { Self::Codex => "codex", Self::Claude => "claude", Self::Deepseek => "dsh", Self::Gemini => "gemini" }
    }
    pub fn supported(self) -> bool { matches!(self, Self::Codex | Self::Claude) }
}

fn run(agent: Agent, args: &[&str], input: Option<String>, stopped: &AtomicBool, seconds: u64, stderr: bool) -> Result<(bool, Vec<u8>), String> {
    let (binary, path) = host::executable(agent.binary())?;
    let scratch = Scratch::new()?;
    let mut child = Command::new(binary).args(args).env("PATH", path)
        .current_dir(&scratch.0).process_group(0)
        .stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(if stderr { Stdio::null() } else { Stdio::piped() })
        .stderr(if stderr { Stdio::piped() } else { Stdio::null() }).spawn().map_err(|_| "无法启动宿主。")?;
    let stream: Box<dyn Read + Send> = if stderr { Box::new(child.stderr.take().unwrap()) } else { Box::new(child.stdout.take().unwrap()) };
    let reader = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        stream.take((1 << 20) + 1).read_to_end(&mut bytes).ok()?;
        (bytes.len() <= 1 << 20).then_some(bytes)
    });
    if let (Some(mut pipe), Some(text)) = (child.stdin.take(), input) {
        std::thread::spawn(move || { let _ = pipe.write_all(text.as_bytes()); });
    }
    let deadline = Instant::now() + Duration::from_secs(seconds);
    let status = loop {
        if stopped.load(Ordering::Acquire) || Instant::now() >= deadline {
            unsafe { libc::kill(-(child.id() as i32), libc::SIGKILL); }
            let _ = child.wait();
            return Err("宿主等待已停止或超时，原稿已保留。".into());
        }
        if let Some(status) = child.try_wait().map_err(|_| "无法读取宿主状态。")? { break status; }
        std::thread::sleep(Duration::from_millis(35));
    };
    Ok((status.success(), reader.join().ok().flatten().ok_or("宿主输出过大或不完整。")?))
}

#[derive(Serialize)]
pub struct Probe { id: Agent, status: &'static str, version: Option<String> }

fn probe(agent: Agent) -> Probe {
    let mut info = Probe { id: agent, status: "missing", version: None };
    if host::executable(agent.binary()).is_err() { return info; }
    info.status = "failed";
    let stop = AtomicBool::new(false);
    let Ok((true, bytes)) = run(agent, &["--version"], None, &stop, 6, false) else { return info; };
    info.version = String::from_utf8(bytes).ok().map(|text| text.trim().chars().take(80).collect());
    if !agent.supported() { info.status = "detected"; return info; }
    if agent == Agent::Claude {
        let Ok((true, help)) = run(agent, &["--help"], None, &stop, 6, false) else { return info; };
        let help = String::from_utf8_lossy(&help);
        if !["--safe-mode", "--tools ", "--no-session-persistence", "--strict-mcp-config", "--permission-prompts"].iter().all(|flag| help.contains(flag)) {
            info.status = "incompatible"; return info;
        }
        if let Ok((_, bytes)) = run(agent, &["auth","status","--json"], None, &stop, 6, false) {
            match serde_json::from_slice::<Value>(&bytes).ok().and_then(|value| value["loggedIn"].as_bool()) {
                Some(true) => info.status = "ready", Some(false) => info.status = "login", None => (),
            }
        }
    } else if let Ok((ok, bytes)) = run(agent, &["login","status"], None, &stop, 6, true) {
        let status = String::from_utf8_lossy(&bytes).to_lowercase();
        if ok { info.status = "ready"; } else if status.contains("not logged in") { info.status = "login"; }
    }
    info
}

#[tauri::command]
pub async fn probe_agents(only: Option<Agent>) -> Result<Vec<Probe>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ids = only.map_or_else(|| vec![Agent::Codex, Agent::Claude, Agent::Deepseek, Agent::Gemini], |agent| vec![agent]);
        std::thread::scope(|scope| ids.into_iter().map(|agent| scope.spawn(move || probe(agent)))
            .collect::<Vec<_>>().into_iter().map(|worker| worker.join().map_err(|_| "探测未完成。".into())).collect())
    }).await.map_err(|_| "探测未完成。")?
}

pub fn claude(input: &methods::Input, stopped: &AtomicBool) -> Result<Outcome, String> {
    let system = input.rules(methods::text_rules());
    let args = ["-p", "--safe-mode", "--tools", "", "--strict-mcp-config", "--mcp-config", r#"{"mcpServers":{}}"#,
        "--settings", r#"{"disableAllHooks":true}"#, "--disable-slash-commands", "--no-session-persistence",
        "--permission-mode", "dontAsk", "--permission-prompts", "none", "--output-format", "json", "--system-prompt", &system];
    let (ok, bytes) = run(Agent::Claude, &args, Some(input.message()), stopped, 180, false)?;
    let reply: Value = serde_json::from_slice(&bytes).map_err(|_| "Claude Code 未返回完整结果，请检查版本、登录或网络。")?;
    if !ok || reply["is_error"] != false || reply["subtype"] != "success" { return Err("Claude Code 未完成改写，请检查登录、模型或额度。".into()); }
    let model = reply["modelUsage"].as_object().filter(|usage| usage.len() == 1).and_then(|usage| usage.keys().next()).cloned();
    Ok(Outcome { body: methods::validate_text(reply["result"].as_str().ok_or("宿主结果无正文。")?, &input.draft)?, model, effort: None, connection: "Claude Code".into() })
}

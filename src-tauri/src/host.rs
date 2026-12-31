use crate::methods::{self, Rewrite};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    env, fs,
    io::{BufRead, BufReader, Read, Write},
    os::unix::{fs::DirBuilderExt, process::CommandExt},
    path::PathBuf,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc,
    },
    time::{Duration, Instant},
};

const INCOMPATIBLE: &str = "Codex 未确认无工具的临时会话。请更新 Codex CLI；原文未发送。";
const DISCONNECTED: &str = "Codex 连接中断，请检查本机宿主后重试。";
const INVALID: &str = "Codex 的回复与本次请求不匹配。";

pub fn executable(name: &str) -> Result<(PathBuf, std::ffi::OsString), String> {
    let mut paths: Vec<_> = env::split_paths(&env::var_os("PATH").unwrap_or_default())
        .filter(|path| path.is_absolute())
        .collect();
    paths.extend(["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].map(PathBuf::from));
    if let Some(home) = env::var_os("HOME") {
        paths.push(PathBuf::from(home).join(".local/bin"))
    }
    let binary = paths
        .iter()
        .map(|dir| dir.join(name))
        .find(|file| {
            use std::os::unix::fs::PermissionsExt;
            file.metadata().is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
        })
        .ok_or_else(|| format!("未找到 {name}，请安装后重新探测。"))?;
    Ok((
        binary,
        env::join_paths(paths).map_err(|_| "宿主路径无效。")?,
    ))
}

pub struct Scratch(pub PathBuf);

impl Scratch {
    pub fn new() -> Result<Self, String> {
        let dir = env::temp_dir().join(format!("dessein-{}", uuid::Uuid::new_v4()));
        fs::DirBuilder::new().mode(0o700).create(&dir).map_err(|_| "无法创建临时会话目录。")?;
        Ok(Self(dir))
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

struct Process(Child);

impl Drop for Process {
    fn drop(&mut self) {
        unsafe {
            libc::kill(-(self.0.id() as i32), libc::SIGKILL);
        }
        let _ = self.0.wait();
    }
}

struct Connection {
    input: ChildStdin,
    events: mpsc::Receiver<Value>,
    cancelled: Arc<AtomicBool>,
    deadline: Instant,
    _process: Process,
    _scratch: Scratch,
}

impl Connection {
    fn start(cancelled: Arc<AtomicBool>) -> Result<Self, String> {
        let (program, path) = executable("codex")?;
        let scratch = Scratch::new()?;
        let mut process = Process(
            Command::new(program)
                .args(["app-server", "--stdio", "--disable", "hooks", "--log-dir"])
                .arg(&scratch.0)
                .env("PATH", path)
                .env_remove("CODEX_THREAD_ID")
                .current_dir(&scratch.0)
                .process_group(0)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|_| "无法启动 Codex CLI，请检查安装。")?,
        );
        let input = process.0.stdin.take().ok_or(DISCONNECTED)?;
        let stdout = process.0.stdout.take().ok_or(DISCONNECTED)?;
        let (sender, events) = mpsc::sync_channel(32);
        std::thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            let mut line = Vec::new();
            loop {
                line.clear();
                if reader
                    .by_ref()
                    .take(2 << 20)
                    .read_until(b'\n', &mut line)
                    .is_err()
                    || line.last() != Some(&b'\n')
                {
                    break;
                }
                let Ok(message) = serde_json::from_slice::<Value>(&line) else {
                    break;
                };
                if sender.send(message).is_err() {
                    break;
                }
            }
        });
        Ok(Self {
            input,
            events,
            cancelled,
            deadline: Instant::now() + Duration::from_secs(180),
            _process: process,
            _scratch: scratch,
        })
    }

    fn check(&self) -> Result<(), String> {
        if self.cancelled.load(Ordering::Acquire) {
            return Err("已停止等待。".into());
        }
        if Instant::now() >= self.deadline {
            return Err("宿主响应超时。原文已保留，可手动重试。".into());
        }
        Ok(())
    }

    fn send(&mut self, message: Value) -> Result<(), String> {
        self.check()?;
        writeln!(&mut self.input, "{message}")
            .and_then(|_| self.input.flush())
            .map_err(|_| DISCONNECTED.into())
    }

    fn next(&self) -> Result<Value, String> {
        loop {
            self.check()?;
            match self.events.recv_timeout(Duration::from_millis(100)) {
                Ok(message) if message.get("method").is_some() && message.get("id").is_some() => {
                    return Err("宿主要求额外操作，已终止本次改写。".into())
                }
                Ok(message) => return Ok(message),
                Err(mpsc::RecvTimeoutError::Disconnected) => return Err(DISCONNECTED.into()),
                Err(mpsc::RecvTimeoutError::Timeout) => (),
            }
        }
    }

    fn request(&mut self, id: u8, method: &str, params: Value) -> Result<Value, String> {
        self.send(json!({"id":id,"method":method,"params":params}))?;
        loop {
            let message = self.next()?;
            if message["id"].as_u64() == Some(id.into()) {
                if message.get("error").is_some() {
                    return Err(if id < 3 {
                        INCOMPATIBLE
                    } else {
                        "Codex 拒绝了请求，请检查登录状态、模型及额度。"
                    }
                    .into());
                }
                return message.get("result").cloned().ok_or_else(|| INVALID.into());
            }
        }
    }
}

fn isolated(session: &Value) -> bool {
    session["isolatedDynamicTools"] == true
        && session["thread"]["ephemeral"] == true
        && session["instructionSources"]
            .as_array()
            .is_some_and(Vec::is_empty)
        && session["approvalPolicy"] == "never"
        && session["sandbox"]["type"] == "readOnly"
        && session["sandbox"]["networkAccess"] == false
}

fn read_final(connection: &Connection, thread: &str, turn: &str) -> Result<String, String> {
    let mut answer = None;
    loop {
        let message = connection.next()?;
        let params = &message["params"];
        if params["threadId"] != thread {
            continue;
        }
        match message["method"].as_str() {
            Some("item/started" | "item/completed") if params["turnId"] == turn => {
                let item = &params["item"];
                match item["type"].as_str() {
                    Some("reasoning" | "userMessage") => (),
                    Some("agentMessage") => {
                        if message["method"] == "item/completed"
                            && (item["phase"] == "final_answer" || item["phase"].is_null())
                        {
                            answer = item["text"].as_str().map(str::to_owned);
                        }
                    }
                    _ => return Err("宿主返回了非文本操作，已终止本次改写。".into()),
                }
            }
            Some("turn/completed") if params["turn"]["id"] == turn => {
                if params["turn"]["status"] == "completed" {
                    return answer.ok_or_else(|| INVALID.into());
                }
                return Err("Codex 未完成改写。请检查宿主的登录、网络或额度。".into());
            }
            _ => (),
        }
    }
}

#[derive(Serialize)]
pub struct Outcome {
    #[serde(flatten)]
    pub body: Rewrite,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub connection: String,
}

pub fn rewrite(input: methods::Input, cancelled: Arc<AtomicBool>) -> Result<Outcome, String> {
    let mut connection = Connection::start(cancelled)?;
    connection.request(1, "initialize", json!({"clientInfo":{"name":env!("CARGO_PKG_NAME"),"title":"Dessein","version":env!("CARGO_PKG_VERSION")},"capabilities":{"experimentalApi":true}}))?;
    connection.send(json!({"method":"initialized","params":{}}))?;
    let session = connection.request(2, "thread/start", json!({"ephemeral":true,"isolatedDynamicTools":true,"dynamicTools":[],
        "environments":[],"cwd":connection._scratch.0,"sandbox":"read-only","approvalPolicy":"never","allowProviderModelFallback":false,
        "baseInstructions":methods::ROLE,"developerInstructions":input.rules(methods::instructions())}))?;
    if !isolated(&session) {
        return Err(INCOMPATIBLE.into());
    }
    let thread = session["thread"]["id"].as_str().ok_or(INCOMPATIBLE)?;
    let started = connection.request(3, "turn/start", json!({"threadId":thread,"input":[{"type":"text","text":input.message(),"text_elements":[]}],"outputSchema":methods::output_schema()}))?;
    let turn = started["turn"]["id"].as_str().ok_or(INVALID)?;
    Ok(Outcome {
        connection: "Codex".into(),
        body: methods::validate(&read_final(&connection, thread, turn)?, &input.draft)?,
        model: session["model"].as_str().map(str::to_owned),
        effort: session["reasoningEffort"].as_str().map(str::to_owned),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_explicit_isolation_acknowledgements() {
        let valid = json!({"isolatedDynamicTools":true, "thread":{"ephemeral":true},
            "instructionSources":[], "approvalPolicy":"never","sandbox":{"type":"readOnly","networkAccess":false}});
        assert!(isolated(&valid));
        for key in [
            "isolatedDynamicTools",
            "thread",
            "instructionSources",
            "approvalPolicy",
            "sandbox",
        ] {
            let mut reply = valid.clone();
            reply.as_object_mut().unwrap().remove(key);
            assert!(!isolated(&reply), "{key}");
        }
        for (field, value) in [
            ("/thread/ephemeral", json!(false)),
            ("/isolatedDynamicTools", json!(false)),
            ("/approvalPolicy", json!("on-request")),
            ("/instructionSources", json!(["AGENTS.md"])),
            ("/sandbox/type", json!("workspaceWrite")),
            ("/sandbox/networkAccess", json!(true)),
        ] {
            let mut reply = valid.clone();
            *reply.pointer_mut(field).unwrap() = value;
            assert!(!isolated(&reply), "{field}");
        }
    }
}

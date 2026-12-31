use crate::{connections::{Connections, Preferences}, gateway::{loopback, Config, Protocol}};
use reqwest::{redirect::Policy, Client, StatusCode, Url};
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, env, fs, io::Read, path::{Path, PathBuf}, process::{Command, Stdio}, sync::Mutex, time::{Duration, Instant}};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

const EXPIRED: &str = "检测已过期，请重新检测。";
const STOPPED: &str = "未连接到本机 Magpie，请打开 Magpie 后重新检测。";
const INVALID: &str = "该服务不是可识别的本机 Magpie。";
const LIMIT: usize = 512 * 1024;
const TTL: Duration = Duration::from_secs(300);

fn origin(value: &str) -> Result<String, String> {
    let url = Url::parse(value).map_err(|_| INVALID)?;
    if !matches!(url.scheme(), "http" | "https") || !loopback(&url) || !url.username().is_empty()
        || url.password().is_some() || url.query().is_some() || url.fragment().is_some() || url.path() != "/" { return Err(INVALID.into()); }
    Ok(url.origin().ascii_serialization())
}

pub fn local_endpoint(config: &Config) -> bool {
    config.protocol == Protocol::Chat && config.endpoint.strip_suffix("/v1/chat/completions").is_some_and(|base| origin(base).is_ok())
}

fn locate() -> Result<String, String> {
    #[cfg(feature = "verify")]
    if crate::verify::requested() { return crate::verify::fixture_origin(); }
    let home = PathBuf::from(env::var_os("HOME").ok_or(STOPPED)?);
    let cli = [PathBuf::from("/Applications/Magpie.app/Contents/MacOS/magpie"), home.join("Applications/Magpie.app/Contents/MacOS/magpie"),
        PathBuf::from("/opt/homebrew/bin/magpie"), PathBuf::from("/usr/local/bin/magpie"), home.join(".local/bin/magpie")]
        .into_iter().find(|path| path.is_file());
    if let Some(cli) = cli {
        let mut child = Command::new(cli).args(["status", "--json"]).current_dir("/")
            .stdin(Stdio::null()).stderr(Stdio::null()).stdout(Stdio::piped()).spawn().map_err(|_| STOPPED)?;
        let deadline = Instant::now() + Duration::from_secs(4);
        loop {
            match child.try_wait() {
                Ok(Some(status)) if status.success() => break,
                Ok(Some(_)) => return Err(STOPPED.into()),
                Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(20)),
                _ => { let _ = child.kill(); let _ = child.wait(); return Err(STOPPED.into()); }
            }
        }
        #[derive(Deserialize)]
        struct Status { running: bool, url: Option<String> }
        let status: Status = serde_json::from_reader(child.stdout.take().ok_or(STOPPED)?.take(16 * 1024)).map_err(|_| INVALID)?;
        if !status.running { return Err(STOPPED.into()); }
        return origin(status.url.as_deref().ok_or(INVALID)?);
    }
    let config = env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).filter(|value| value.is_absolute()).unwrap_or_else(|| home.join(".config"));
    settings_origin(&config.join("magpie/settings.json"))
}

fn settings_origin(path: &Path) -> Result<String, String> {
    #[derive(Deserialize)]
    struct Settings { port: Option<u16> }
    let port = match fs::File::open(path) {
        Ok(file) => serde_json::from_reader::<_, Settings>(file.take(LIMIT as u64)).map_err(|_| "Magpie 本机端口配置无效。")?.port.unwrap_or(3425),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => 3425,
        Err(_) => return Err("无法读取 Magpie 本机端口配置。".into()),
    };
    if port == 0 { return Err("Magpie 本机端口配置无效。".into()); }
    Ok(format!("http://127.0.0.1:{port}"))
}

#[derive(Clone, Deserialize, Serialize)]
pub struct Model { id: String, #[serde(default)] display_name: Option<String> }

enum Directory { Auth, Models(Vec<Model>, bool) }

async fn read_json<T: serde::de::DeserializeOwned>(mut response: reqwest::Response) -> Result<T, String> {
    let mut bytes = Vec::new();
    while let Some(part) = response.chunk().await.map_err(|_| "读取 Magpie 回复中断。")? {
        if bytes.len() + part.len() > LIMIT { return Err("Magpie 回复过大。".into()); }
        bytes.extend_from_slice(&part);
    }
    serde_json::from_slice(&bytes).map_err(|_| "Magpie 回复格式无效。".into())
}

async fn directory(base: &str, key: Option<&str>) -> Result<Directory, String> {
    let base = origin(base)?;
    let client = Client::builder().no_proxy().redirect(Policy::none()).retry(reqwest::retry::never())
        .resolve("localhost", ([127, 0, 0, 1], 0).into()).user_agent(concat!("Dessein/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(4)).build().map_err(|_| STOPPED)?;
    let identity = client.get(format!("{base}/api/hello")).send().await.map_err(|_| STOPPED)?;
    #[derive(Deserialize)]
    struct Hello { name: String }
    if !identity.status().is_success() || read_json::<Hello>(identity).await.map_err(|_| INVALID)?.name != "magpie" { return Err(INVALID.into()); }
    let listing = || client.get(format!("{base}/v1/models?kind=chat"));
    let mut reply = listing().send().await.map_err(|_| "读取 Magpie 模型目录超时或连接中断。")?;
    let authenticated = reply.status() == StatusCode::UNAUTHORIZED && key.is_some();
    if authenticated {
        if let Some(key) = key { reply = listing().bearer_auth(key).send().await.map_err(|_| "无法验证网关密钥。")?; }
    }
    match reply.status() {
        StatusCode::UNAUTHORIZED => return Ok(Directory::Auth),
        StatusCode::FORBIDDEN => return Err("无权读取模型目录，请检查 Magpie 的访问设置。".into()),
        status if !status.is_success() => return Err(format!("无法读取 Magpie 模型目录（HTTP {}）。", status.as_u16())),
        _ => (),
    }
    #[derive(Deserialize)]
    struct Listing { data: Vec<Model> }
    let mut models = read_json::<Listing>(reply).await?.data;
    let mut seen = HashSet::new();
    models.retain(|model| !model.id.is_empty() && model.id.trim() == model.id && model.id.len() <= 256
        && !model.id.chars().any(char::is_control) && seen.insert(model.id.clone()));
    if models.is_empty() { return Err("没有可用的对话模型，请在 Magpie 中启用模型后重新检测。".into()); }
    Ok(Directory::Models(models, authenticated))
}

enum Stage { Loading, Auth, Ready(Vec<Model>, String) }
struct Session { id: Uuid, base: String, stage: Stage, started: Instant }
#[derive(Default)]
pub struct Discovery(Mutex<Option<Session>>);

impl Discovery {
    fn with<T>(&self, id: Uuid, action: impl FnOnce(&mut Session) -> Result<T, String>) -> Result<T, String> {
        let mut slot = self.0.lock().unwrap();
        let session = slot.as_mut().filter(|item| item.id == id && item.started.elapsed() < TTL).ok_or(EXPIRED)?;
        action(session)
    }
    fn finish(&self, id: Uuid, base: String, found: Directory, key: String) -> Result<Report, String> {
        self.with(id, |session| {
            let report = match found {
                Directory::Auth => { session.stage = Stage::Auth; Report::Auth }
                Directory::Models(models, authenticated) => {
                    session.stage = Stage::Ready(models.clone(), if authenticated { key } else { String::new() });
                    Report::Ready { endpoint: format!("{base}/v1/chat/completions"), models }
                }
            };
            session.base = base;
            Ok(report)
        })
    }
}

#[cfg(test)]
#[path = "magpie_tests.rs"]
mod tests;

#[derive(Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum Report { Auth, Ready { endpoint: String, models: Vec<Model> } }

#[tauri::command]
pub async fn discover_magpie(app: AppHandle, session: Uuid) -> Result<Report, String> {
    let discovery = app.state::<Discovery>();
    *discovery.0.lock().unwrap() = Some(Session { id: session, base: String::new(), stage: Stage::Loading, started: Instant::now() });
    let base = tauri::async_runtime::spawn_blocking(locate).await.map_err(|_| STOPPED)??;
    let found = directory(&base, None).await?;
    if matches!(found, Directory::Auth) {
        discovery.with(session, |_| Ok(()))?;
        if let Some(key) = app.state::<Connections>().magpie_secret(&format!("{base}/v1/chat/completions"))? {
            let found = directory(&base, Some(&key)).await?;
            return discovery.finish(session, base, found, key);
        }
    }
    discovery.finish(session, base, found, String::new())
}

#[tauri::command]
pub async fn authorize_magpie(app: AppHandle, session: Uuid, secret: String) -> Result<Report, String> {
    if secret.is_empty() || secret.len() > 8192 || secret.chars().any(char::is_control) { return Err("密钥格式无效。".into()); }
    let discovery = app.state::<Discovery>();
    let base = discovery.with(session, |item| if matches!(item.stage, Stage::Auth) { Ok(item.base.clone()) } else { Err(EXPIRED.into()) })?;
    let found = directory(&base, Some(&secret)).await?;
    discovery.finish(session, base, found, secret)
}

#[tauri::command]
pub fn discard_magpie(discovery: State<Discovery>, session: Uuid) {
    discovery.0.lock().unwrap().take_if(|item| item.id == session);
}

#[tauri::command]
pub fn save_magpie(discovery: State<Discovery>, store: State<Connections>, session: Uuid, model: String, activate: bool) -> Result<Preferences, String> {
    discovery.with(session, |item| {
        let Stage::Ready(models, key) = &item.stage else { return Err(EXPIRED.into()) };
        if !models.iter().any(|entry| entry.id == model) { return Err("请选择目录中的模型。".into()); }
        let config = Config { preset: "magpie".into(), name: "Magpie".into(), protocol: Protocol::Chat,
            endpoint: format!("{}/v1/chat/completions", item.base), model }.normalize()?;
        let updated = store.save(config, key, activate)?;
        item.stage = Stage::Loading;
        Ok(updated)
    })
}

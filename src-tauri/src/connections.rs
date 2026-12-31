use crate::gateway::{self, Config};
use security_framework::passwords::{delete_generic_password, get_generic_password, set_generic_password};
use serde::{Deserialize, Serialize};
use std::{fs, io::Write, os::unix::fs::OpenOptionsExt, path::PathBuf, sync::Mutex, time::{Duration, Instant}};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Route { Codex, Claude, Api }

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Gateway {
    #[serde(flatten)]
    pub config: Config,
    pub revision: Uuid,
    pub has_secret: bool,
}

#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preferences {
    pub current: Option<Route>,
    pub last_agent: Option<Route>,
    pub saved: Option<Gateway>,
    #[serde(default)]
    pub magpie: Option<Gateway>,
    pub active_gateway: Option<Gateway>,
    pub allowed: Vec<String>,
}

impl Preferences {
    fn migrate(&mut self) {
        if self.saved.as_ref().is_some_and(|item| item.config.preset == "magpie") {
            let mut old = self.saved.take().unwrap();
            if self.magpie.is_none() && crate::magpie::local_endpoint(&old.config) { self.magpie = Some(old); }
            else { old.config.preset = "custom".into(); self.saved = Some(old); }
        }
    }
    fn grant(&self) -> Option<String> {
        match self.current? {
            Route::Codex => Some("codex".into()), Route::Claude => Some("claude".into()),
            Route::Api => Some(format!("api:{}", self.active_gateway.as_ref()?.revision)),
        }
    }
}

struct Tested { ticket: Uuid, config: Config, key: String, expires: Instant }

#[derive(Default)]
struct TestSlot { pending: Option<Uuid>, passed: Option<Tested> }

pub struct Connections {
    prefs: Mutex<Preferences>,
    tested: Mutex<TestSlot>,
    file: PathBuf,
    service: String,
}

impl Connections {
    pub fn open(app: &AppHandle) -> Result<Self, Box<dyn std::error::Error>> {
        let file = app.path().app_config_dir()?.join("connections.json");
        let mut prefs: Preferences = match fs::read(&file) {
            Ok(bytes) => serde_json::from_slice(&bytes)?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Preferences::default(),
            Err(error) => return Err(error.into()),
        };
        prefs.migrate();
        Ok(Self { prefs: Mutex::new(prefs), tested: Mutex::default(), file, service: format!("{}.gateway", app.config().identifier) })
    }
    fn persist(&self, before: &mut Preferences, mut next: Preferences) -> Result<(), String> {
        let id = |gateway: &Option<Gateway>| gateway.as_ref().map(|item| item.revision);
        let kept = [id(&next.saved), id(&next.magpie), id(&next.active_gateway)];
        next.allowed.retain(|grant| grant.strip_prefix("api:").is_none_or(|v| Uuid::parse_str(v).ok().is_some_and(|key| kept.contains(&Some(key)))));
        let tmp = self.file.with_extension(format!("{}.tmp", Uuid::new_v4()));
        let bytes = serde_json::to_vec(&next).map_err(|_| "连接配置无效。")?;
        let write = || -> std::io::Result<()> {
            fs::create_dir_all(self.file.parent().unwrap())?;
            fs::OpenOptions::new().create_new(true).write(true).mode(0o600).open(&tmp)?.write_all(&bytes)?;
            fs::rename(&tmp, &self.file)
        };
        if write().is_err() { let _ = fs::remove_file(tmp); return Err("无法保存连接配置，原设置未更改。".into()); }
        for old in [&before.saved, &before.magpie, &before.active_gateway].into_iter().flatten() {
            if old.has_secret && !kept.contains(&Some(old.revision)) { let _ = delete_generic_password(&self.service, &old.revision.to_string()); }
        }
        *before = next;
        Ok(())
    }
    fn secret(&self, gateway: &Gateway) -> Result<String, String> {
        if !gateway.has_secret { return Ok(String::new()); }
        let bytes = get_generic_password(&self.service, &gateway.revision.to_string()).map_err(|_| "无法读取此网关的钥匙串项目。")?;
        String::from_utf8(bytes).map_err(|_| "钥匙串项目无效。".into())
    }
    pub fn magpie_secret(&self, endpoint: &str) -> Result<Option<String>, String> {
        let saved = self.prefs.lock().unwrap().magpie.clone();
        saved.filter(|item| item.config.endpoint == endpoint && item.has_secret).map(|item| self.secret(&item)).transpose()
    }
    pub fn save(&self, config: Config, key: &str, activate: bool) -> Result<Preferences, String> {
        let mut prefs = self.prefs.lock().unwrap();
        let mut next = prefs.clone();
        let slot = if config.preset == "magpie" { &mut next.magpie } else { &mut next.saved };
        let prior = slot.as_ref().filter(|item| item.config.endpoint == config.endpoint
            && item.config.protocol == config.protocol && item.config.model == config.model && item.has_secret == !key.is_empty());
        let same = if let Some(item) = prior { self.secret(item)? == key } else { false };
        let revision = if same { prior.unwrap().revision } else { Uuid::new_v4() };
        let item = Gateway { config, revision, has_secret: !key.is_empty() };
        let new_secret = item.has_secret && !same;
        if new_secret { set_generic_password(&self.service, &revision.to_string(), key.as_bytes()).map_err(|_| "无法写入系统钥匙串，网关未保存。")?; }
        *slot = Some(item.clone());
        if activate { next.current = Some(Route::Api); next.active_gateway = Some(item); }
        if let Err(error) = self.persist(&mut prefs, next) {
            if new_secret { let _ = delete_generic_password(&self.service, &revision.to_string()); }
            return Err(error);
        }
        Ok(prefs.clone())
    }
    pub fn resolve(&self, expected: &str, once: bool) -> Result<(Route, Option<(Config, String)>), String> {
        let prefs = self.prefs.lock().unwrap();
        let current = prefs.current.ok_or("请先选择连接。")?;
        if prefs.grant().as_deref() != Some(expected) || !(once || prefs.allowed.iter().any(|grant| grant == expected)) {
            return Err("请重新确认要发送的连接。".into());
        }
        let gateway = if matches!(current, Route::Api) {
            let item = prefs.active_gateway.as_ref().ok_or("未启用网关。")?;
            let secret = self.secret(item)?;
            Some((item.config.clone().normalize()?, secret))
        } else { None };
        Ok((current, gateway))
    }
}

#[tauri::command]
pub fn get_connections(store: State<Connections>) -> Preferences { store.prefs.lock().unwrap().clone() }

#[tauri::command]
pub fn activate_route(store: State<Connections>, route: Route) -> Result<Preferences, String> {
    let mut prefs = store.prefs.lock().unwrap();
    let mut next = prefs.clone();
    if route == Route::Api { next.active_gateway = Some(next.saved.clone().ok_or("请先测试并保存网关。")?); }
    else { next.last_agent = Some(route); next.active_gateway = None; }
    next.current = Some(route);
    store.persist(&mut prefs, next)?;
    Ok(prefs.clone())
}

#[tauri::command]
pub fn remember_route(store: State<Connections>, expected: String) -> Result<Preferences, String> {
    let mut prefs = store.prefs.lock().unwrap();
    if prefs.grant().as_deref() != Some(&expected) { return Err("连接已变更，请重新确认。".into()); }
    let mut next = prefs.clone();
    if !next.allowed.contains(&expected) { next.allowed.push(expected); store.persist(&mut prefs, next)?; }
    Ok(prefs.clone())
}

#[tauri::command]
pub fn discard_gateway_test(store: State<Connections>) { *store.tested.lock().unwrap() = TestSlot::default(); }

#[tauri::command]
pub async fn test_gateway(app: AppHandle, config: Config, secret: String, reuse: bool) -> Result<Uuid, String> {
    let store = app.state::<Connections>();
    let config = config.normalize()?;
    if config.preset != "custom" { return Err("请通过本机 Magpie 入口选择模型。".into()); }
    let ticket = Uuid::new_v4();
    if secret.len() > 8192 || secret.chars().any(char::is_control) { return Err("密钥格式无效。".into()); }
    let key = if reuse && secret.is_empty() {
        let saved = store.prefs.lock().unwrap().saved.clone().ok_or("没有可沿用的密钥。")?;
        if saved.config.endpoint != config.endpoint { return Err("端点已改变，请为新地址重新填写密钥。".into()); }
        store.secret(&saved)?
    } else { secret };
    *store.tested.lock().unwrap() = TestSlot { pending: Some(ticket), passed: None };
    gateway::test(&config, &key).await?;
    let mut slot = store.tested.lock().unwrap();
    if slot.pending != Some(ticket) { return Err("本次测试已取消。".into()); }
    slot.pending = None;
    slot.passed = Some(Tested { ticket, config, key, expires: Instant::now() + Duration::from_secs(300) });
    Ok(ticket)
}

#[tauri::command]
pub fn save_gateway(store: State<Connections>, ticket: Uuid, activate: Option<bool>) -> Result<Preferences, String> {
    let tested = store.tested.lock().unwrap().passed.take_if(|test| test.ticket == ticket).filter(|test| test.expires > Instant::now()).ok_or("请重新测试连接。")?;
    store.save(tested.config, &tested.key, activate.unwrap_or(false))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gateway::Protocol;

    fn config(preset: &str) -> Config {
        Config { name: preset.into(), preset: preset.into(), endpoint: "http://127.0.0.1:3425/v1/chat/completions".into(),
            protocol: Protocol::Chat, model: "route".into() }
    }

    #[test]
    fn old_presets_migrate_without_resetting_active_route_revision_or_consent() {
        for (endpoint, local) in [("http://127.0.0.1:3425/v1/chat/completions", true), ("https://example.org/v1/chat/completions", false)] {
            let mut config = config("magpie"); config.endpoint = endpoint.into();
            let item = Gateway { config, revision: Uuid::new_v4(), has_secret: true };
            let grant = format!("api:{}", item.revision);
            let old = serde_json::json!({"current":"api","lastAgent":"codex","saved":item,"activeGateway":item,"allowed":[grant]});
            let mut migrated: Preferences = serde_json::from_value(old).unwrap();
            migrated.migrate();
            assert_eq!(migrated.active_gateway.as_ref().unwrap().revision, item.revision);
            assert!(migrated.allowed.contains(&grant));
            assert_eq!(migrated.magpie.is_some(), local);
            let slot = if local { migrated.magpie } else { migrated.saved }.unwrap();
            assert_eq!(slot.config.preset, if local { "magpie" } else { "custom" });
            assert_eq!(slot.revision, item.revision);
        }
    }

    #[test]
    fn store_keeps_both_presets_and_only_changes_route_on_explicit_use() {
        let temp = crate::host::Scratch::new().unwrap();
        let store = Connections { prefs: Mutex::default(), tested: Mutex::default(), file: temp.0.join("connections.json"), service: "unused".into() };
        let manual = store.save(config("custom"), "", true).unwrap().saved.unwrap();
        let saved = store.save(config("magpie"), "", false).unwrap();
        assert_eq!(saved.active_gateway.unwrap().revision, manual.revision);
        let first = saved.magpie.unwrap();
        let unchanged = store.save(config("magpie"), "", true).unwrap();
        assert_eq!(unchanged.active_gateway.unwrap().revision, first.revision);
        assert_eq!(unchanged.saved.unwrap().revision, manual.revision);
        let mut next = config("magpie"); next.model = "new".into();
        let changed = store.save(next, "", false).unwrap();
        assert_ne!(changed.magpie.unwrap().revision, first.revision);
        assert_eq!(changed.active_gateway.unwrap().revision, first.revision);
        assert!(store.resolve(&format!("api:{}", first.revision), true).is_ok());
    }
}

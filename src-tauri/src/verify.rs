use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString, NSWorkspace};
use objc2_foundation::{NSString, NSURL};
use std::{fs, path::Path, sync::{Mutex, OnceLock}, time::Duration};
use tauri::{webview::PageLoadEvent, App, Context, Manager, WebviewWindowBuilder, Wry};

pub const BOARD: &str = "local.dessein.desktop.verification";
const RESERVED: &str = "Control+Shift+KeyY";
const SAVED: &str = "Control+Shift+KeyU";
static OPENED: Mutex<Option<String>> = Mutex::new(None);

pub fn check_link(workspace: &NSWorkspace, url: &NSURL, id: &str) -> Result<(), String> {
    workspace
        .URLForApplicationToOpenURL(url)
        .ok_or("系统找不到打开引用的应用。")?;
    *OPENED.lock().unwrap() = Some(id.into());
    Ok(())
}

#[tauri::command]
pub fn check_delivery(app: tauri::AppHandle, expected: String, cited: bool) -> Result<(), String> {
    if !requested() {
        return Err("仅用于隐藏验收".into());
    }
    let board = NSPasteboard::pasteboardWithName(&NSString::from_str(BOARD));
    let copied = board.stringForType(unsafe { NSPasteboardTypeString });
    board.clearContents();
    if copied.as_deref() != Some(&NSString::from_str(&expected))
        || board.name().to_string() != BOARD
    {
        return Err("剪贴板不是完整纯文本正文".into());
    }
    if cited && OPENED.lock().unwrap().take().is_none() {
        return Err("引用按钮未打开有效的固定来源".into());
    }
    if fs::read_to_string(
        app.path()
            .app_config_dir()
            .map_err(|_| "无验收目录")?
            .join("shortcut.txt"),
    )
    .as_deref()
    .ok()
        != Some(SAVED)
    {
        return Err("验收快捷键未持久化".into());
    }
    Ok(())
}

#[derive(serde::Serialize)]
pub struct GatewaySample { endpoint: String, model: String, fixture: bool }

#[tauri::command]
pub fn gateway_sample(fixture: bool) -> Result<GatewaySample, String> {
    if !requested() { return Err("非验收模式".into()); }
    if !fixture {
        if let (Ok(endpoint), Ok(model)) = (std::env::var("DESSEIN_VERIFY_ENDPOINT"), std::env::var("DESSEIN_VERIFY_MODEL")) {
            return Ok(GatewaySample { endpoint, model, fixture: false });
        }
    }
    static ENDPOINT: OnceLock<String> = OnceLock::new();
    let endpoint = ENDPOINT.get_or_init(|| {
        use std::{io::{BufRead, BufReader, Read, Write}, net::TcpListener};
        let listener = TcpListener::bind("127.0.0.1:0").expect("验收回环端口");
        let endpoint = format!("http://{}/v1/chat/completions", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                let mut reader = BufReader::new(&stream);
                let mut request = String::new();
                if reader.read_line(&mut request).is_err() { continue; }
                let mut length = 0;
                let mut auth = false;
                while let Some(Ok(line)) = reader.by_ref().lines().next() {
                    let lower = line.to_lowercase();
                    if line.is_empty() { break; }
                    if let Some(value) = lower.strip_prefix("content-length: ") { length = value.parse().unwrap_or(0); }
                    auth |= lower.strip_prefix("authorization: bearer ") == Some("dessein-fixture");
                }
                if length > 128 * 1024 { continue; }
                let mut bytes = vec![0; length];
                if reader.read_exact(&mut bytes).is_err() { continue; }
                let body: serde_json::Value = serde_json::from_slice(&bytes).unwrap_or_default();
                let (status, text) = if request.starts_with("GET /api/hello ") { ("200 OK", r#"{"name":"magpie"}"#.into()) }
                else if request.starts_with("GET /v1/models?kind=chat ") {
                    ("200 OK", r#"{"data":[{"id":"fixture","display_name":"验收模型"},{"id":"fixture-group","display_name":"验收路由组"}]}"#.into())
                } else if !auth && !interaction() { ("401 Unauthorized", String::new()) } else {
                    let draft = &body["messages"][1]["content"];
                    let message = if draft == "Connection test. Return OK." { "OK".to_owned() } else {
                        let draft = draft.as_str().unwrap_or_default();
                        if interaction() {
                            crate::verify_fixtures::wait_for_reply();
                            let span = "每条结论附原文。";
                            serde_json::json!({"prompt":format!("{draft}\n{span}"),"applied":[{"id":"sharpen.check","span":span}]}).to_string()
                        } else { serde_json::json!({"prompt":draft,"applied":[]}).to_string() }
                    };
                    ("200 OK", serde_json::json!({"model":"fixture","choices":[{"finish_reason":"stop","message":{"content":message}}]}).to_string())
                };
                let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}", text.len());
            }
        });
        endpoint
    });
    Ok(GatewaySample { endpoint: endpoint.clone(), model: "fixture".into(), fixture: true })
}

pub fn requested() -> bool {
    std::env::args().any(|arg| matches!(arg.as_str(), "--verify-webview" | "--verify-layout" | "--verify-interactions"))
}

pub fn interaction() -> bool {
    std::env::args().any(|arg| arg == "--verify-interactions")
}

pub fn visible_interaction() -> bool {
    interaction() && !std::env::args().any(|arg| arg == "--hidden")
}

fn layout_only() -> bool {
    std::env::args().any(|arg| arg == "--verify-layout")
}

pub fn configure(mut context: Context<Wry>) -> Context<Wry> {
    if requested() {
        context.config_mut().app.windows[0].create = false;
        if layout_only() && std::env::args().any(|arg| arg == "--compact") {
            context.config_mut().app.windows[0].width = 420.0;
        }
        context
            .config_mut()
            .identifier
            .push_str(&format!(".verification.{}", std::process::id()));
    }
    context
}

pub fn setup(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};
    let titles: Vec<_> = crate::status_menu(app.handle())?
        .items()?
        .into_iter()
        .filter_map(|item| item.as_menuitem().and_then(|item| item.text().ok()))
        .collect();
    if titles != ["打开 Dessein", "连接…", "设置快捷键…", "退出"] {
        return Err("菜单栏状态项文案不符".into());
    }
    if !layout_only() && !interaction() {
        app.global_shortcut().register(RESERVED.parse::<Shortcut>()?)?;
        app.global_shortcut().register("Control+Super+KeyP".parse::<Shortcut>()?)?;
        app.manage(crate::shortcut::setup(app.handle()));
    } else {
        app.manage(crate::shortcut::verification_binding());
    }
    if interaction() { crate::verify_fixtures::prepare(app)?; }
    let mut config = app.config().app.windows[0].clone();
    config.visible = false;
    config.focus = false;
    config.always_on_top = false;
    config.incognito = true;
    config.background_throttling = Some(tauri::utils::config::BackgroundThrottlingPolicy::Disabled);
    let settings = app.path().app_config_dir()?;
    WebviewWindowBuilder::from_config(app, &config)?
        .on_document_title_changed(move |window, title| {
            if let Some(step) = title.strip_prefix("DESSEIN_STEP:") {
                println!("STEP {step}");
            } else if let Some(report) = title.strip_prefix("DESSEIN_CHECK:") {
                cleanup(&settings, &window.app_handle().config().identifier);
                println!("{report}");
                window
                    .app_handle()
                    .exit(i32::from(!report.starts_with("PASS")));
            }
        })
        .on_page_load(|window, payload| {
            let script = if interaction() { include_str!("../../scripts/verify-interactions.js") }
                else if layout_only() { include_str!("../../scripts/verify-layout.js") }
                else { include_str!("../../scripts/verify-webview.js") };
            if payload.event() == PageLoadEvent::Finished && window.eval(script).is_err()
            {
                window.app_handle().exit(1);
            }
        })
        .build()?;
    if visible_interaction() {
        WebviewWindowBuilder::new(app, "backdrop", tauri::WebviewUrl::External("about:blank".parse()?)).title("Dessein · 验收底板")
            .inner_size(980., 790.).center().focused(false).background_color(tauri::window::Color(218, 224, 225, 255)).build()?;
    }
    let handle = app.handle().clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(680));
        eprintln!("FAIL: native WebView timed out");
        if let Ok(path) = handle.path().app_config_dir() { cleanup(&path, &handle.config().identifier); }
        handle.exit(1);
    });
    Ok(())
}

fn cleanup(path: &Path, identifier: &str) {
    if !identifier.ends_with(&format!(".verification.{}", std::process::id())) { return; }
    let file = path.join("connections.json");
    if let Some(prefs) = fs::read(&file).ok().and_then(|bytes| serde_json::from_slice::<crate::connections::Preferences>(&bytes).ok()) {
        for item in [prefs.saved, prefs.magpie, prefs.active_gateway].into_iter().flatten().filter(|item| item.has_secret) {
            let _ = security_framework::passwords::delete_generic_password(&format!("{identifier}.gateway"), &item.revision.to_string());
        }
    }
    let _ = fs::remove_file(file);
    let _ = fs::remove_file(path.join("shortcut.txt"));
    if interaction() { let _ = fs::remove_dir_all(path.join("fixture-records")); }
    let _ = fs::remove_dir(path);
}

pub fn fixture_origin() -> Result<String, String> {
    let sample = gateway_sample(true)?;
    sample.endpoint.strip_suffix("/v1/chat/completions").map(str::to_owned).ok_or("验收回环端点无效。".into())
}

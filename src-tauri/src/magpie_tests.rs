use super::*;
use std::{io::{BufRead, BufReader, Write}, net::TcpListener, thread};

fn serve(responses: Vec<(u16, &'static str)>) -> (String, thread::JoinHandle<Vec<String>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let worker = thread::spawn(move || {
        let mut requests = Vec::new();
        for (status, data) in responses {
            let (mut socket, _) = listener.accept().unwrap();
            let lines = BufReader::new(&socket).lines().map(Result::unwrap).take_while(|line| !line.is_empty()).collect::<Vec<_>>();
            requests.push(lines.join("\n").to_lowercase());
            write!(socket, "HTTP/1.1 {status} Reply\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{data}", data.len()).unwrap();
        }
        requests
    });
    (base, worker)
}

const HELLO: (u16, &str) = (200, r#"{"name":"magpie"}"#);
const MODELS: (u16, &str) = (200, r#"{"data":[{"id":"route","display_name":"路由"},{"id":"route"},{"id":"family/chat"}]}"#);

#[test]
fn local_status_accepts_only_loopback_origins_and_uses_configured_port() {
    for value in ["https://127.0.0.1:8443", "http://[::1]:23/", "http://localhost:3425"] { assert!(origin(value).is_ok()); }
    for value in ["https://example.org", "file:///tmp/magpie", "http://127.0.0.1/path", "http://name@localhost", "http://localhost/?key=value"] {
        assert!(origin(value).is_err());
    }
    let temp = crate::host::Scratch::new().unwrap();
    let path = temp.0.join("settings.json");
    assert_eq!(settings_origin(&path).unwrap(), "http://127.0.0.1:3425");
    fs::write(&path, r#"{"port":49153}"#).unwrap();
    assert_eq!(settings_origin(&path).unwrap(), "http://127.0.0.1:49153");
    fs::write(&path, r#"{"port":0}"#).unwrap();
    assert!(settings_origin(&path).is_err());
}

#[tokio::test]
async fn discovery_reads_only_identity_and_unique_chat_models_without_credentials() {
    let (base, worker) = serve(vec![HELLO, MODELS]);
    let Directory::Models(models, auth) = directory(&base, Some("catalog-test")).await.unwrap() else { panic!("缺少目录") };
    assert!(!auth);
    assert_eq!(models.iter().map(|model| model.id.as_str()).collect::<Vec<_>>(), ["route", "family/chat"]);
    assert_eq!(models[0].display_name.as_deref(), Some("路由"));
    let requests = worker.join().unwrap();
    assert!(requests[0].starts_with("get /api/hello ") && requests[1].starts_with("get /v1/models?kind=chat "));
    assert!(requests.iter().all(|request| !request.contains("authorization:") && request.contains("user-agent: dessein/")));
}

#[tokio::test]
async fn key_only_follows_matched_identity_and_401_from_same_catalog() {
    let (base, worker) = serve(vec![HELLO, (401, ""), MODELS]);
    assert!(matches!(directory(&base, Some("catalog-test")).await, Ok(Directory::Models(_, true))));
    let requests = worker.join().unwrap();
    assert!(requests[..2].iter().all(|request| !request.contains("authorization:")));
    assert!(requests[2].starts_with("get /v1/models?kind=chat ") && requests[2].contains("authorization:"));
    let (base, worker) = serve(vec![HELLO, (401, "")]);
    assert!(matches!(directory(&base, None).await, Ok(Directory::Auth)));
    assert_eq!(worker.join().unwrap().len(), 2);
    let (base, worker) = serve(vec![HELLO, (401, ""), (401, "")]);
    assert!(matches!(directory(&base, Some("catalog-test")).await, Ok(Directory::Auth)));
    assert_eq!(worker.join().unwrap().len(), 3);
}

#[tokio::test]
async fn unknown_service_forbidden_or_invalid_directory_does_not_prompt_for_a_key() {
    for (responses, error) in [
        (vec![(200, r#"{"name":"other"}"#)], "不是"), (vec![(307, "")], "不是"),
        (vec![HELLO, (403, "")], "无权"), (vec![HELLO, (200, "broken")], "格式"),
        (vec![HELLO, (200, r#"{"data":[]}"#)], "没有可用"),
    ] {
        let (base, worker) = serve(responses);
        assert!(directory(&base, Some("catalog-test")).await.err().unwrap().contains(error));
        assert!(worker.join().unwrap().iter().all(|request| !request.contains("authorization:")));
    }
}

#[test]
fn stale_or_discarded_discovery_cannot_restore_a_catalog() {
    let current = Uuid::new_v4();
    let discovery = Discovery(Mutex::new(Some(Session { id: current, stage: Stage::Loading, base: String::new(), started: Instant::now() })));
    assert!(discovery.finish(Uuid::new_v4(), String::new(), Directory::Auth, String::new()).is_err());
    assert!(discovery.finish(current, "http://localhost".into(), Directory::Auth, String::new()).is_ok());
    discovery.0.lock().unwrap().as_mut().unwrap().started -= TTL;
    assert!(discovery.with(current, |_| Ok(())).is_err());
    discovery.0.lock().unwrap().take();
    assert!(discovery.finish(current, String::new(), Directory::Auth, String::new()).is_err());
}

#[tokio::test]
#[ignore = "需要已启动的本机 Magpie；仅作无密钥只读检查"]
async fn local_magpie_catalog_read_only() {
    let base = locate().unwrap();
    match directory(&base, None).await.unwrap() {
        Directory::Models(models, false) => println!("本机 Magpie：身份匹配，{} 个对话模型，未发送推理请求。", models.len()),
        Directory::Auth => println!("本机 Magpie：身份匹配，目录需要鉴权；未读取密钥。"),
        Directory::Models(_, true) => panic!("无密钥读取不应使用鉴权"),
    }
}

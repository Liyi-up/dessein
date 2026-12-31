use crate::{host::Outcome, methods};
use reqwest::{redirect::Policy, Client, Url};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{sync::atomic::{AtomicBool, Ordering}, time::Duration};

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Protocol { Chat, Messages, Responses }

#[derive(Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct Config {
    pub preset: String,
    pub name: String,
    pub endpoint: String,
    pub protocol: Protocol,
    pub model: String,
}

impl Config {
    pub fn normalize(mut self) -> Result<Self, String> {
        self.name = self.name.trim().to_owned();
        self.model = self.model.trim().to_owned();
        if !matches!(self.preset.as_str(), "magpie" | "custom") || self.model.is_empty() || self.model.len() > 256 || self.name.len() > 160 {
            return Err("请检查网关名称、预设和模型 ID。".into());
        }
        if self.name.is_empty() { self.name = if self.preset == "magpie" { "Magpie" } else { "自定义网关" }.into(); }
        let url = Url::parse(self.endpoint.trim()).map_err(|_| "请填写完整请求地址。")?;
        if url.host().is_none() || !(url.scheme() == "https" || loopback(&url) && url.scheme() == "http") ||
            url.path() == "/" || !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some() {
            return Err("请填写带接口路径的 HTTPS 地址，不含凭据、参数或片段；本机回环允许 HTTP。".into());
        }
        self.endpoint = url.to_string();
        Ok(self)
    }
}

pub(crate) fn loopback(url: &Url) -> bool {
    matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
}

fn payload(config: &Config, system: &str, text: &str, testing: bool) -> Value {
    let messages = json!([{"role":"system","content":system},{"role":"user","content":text}]);
    match config.protocol {
        Protocol::Chat => json!({"model":config.model,"messages":messages,"stream":false}),
        Protocol::Responses => json!({"model":config.model,"instructions":system,"input":text,"stream":false,"store":false}),
        Protocol::Messages => json!({"model":config.model,"system":system,"messages":[{"role":"user","content":text}],
            "max_tokens":if testing {128} else {8192},"stream":false}),
    }
}

fn parse_reply(protocol: Protocol, reply: &Value) -> Result<String, String> {
    let invalid = "网关没有返回完整的文本结果，请核对协议、模型或输出长度。";
    let body = match protocol {
        Protocol::Chat => {
            let choice = &reply["choices"][0];
            if choice["finish_reason"] != "stop" || !choice["message"]["tool_calls"].is_null() ||
                !choice["message"]["function_call"].is_null() || !choice["message"]["refusal"].is_null() { return Err(invalid.into()); }
            choice["message"]["content"].as_str().map(str::to_owned)
        }
        Protocol::Messages => {
            if !matches!(reply["stop_reason"].as_str(), Some("end_turn" | "stop_sequence")) ||
                reply["content"].as_array().is_some_and(|items| items.iter().any(|item| item["type"] == "tool_use")) { return Err(invalid.into()); }
            reply["content"].as_array().map(|items| items.iter().filter(|item| item["type"] == "text")
                .filter_map(|item| item["text"].as_str()).collect())
        }
        Protocol::Responses => {
            if reply["status"] != "completed" || reply["output"].as_array().is_some_and(|items| items.iter().any(|item|
                !matches!(item["type"].as_str(), Some("message" | "reasoning")) || item["status"] == "incomplete")) { return Err(invalid.into()); }
            reply["output"].as_array().map(|items| items.iter().filter(|item| item["type"] == "message" && item["role"] == "assistant")
                .filter_map(|item| item["content"].as_array()).flatten().filter(|item| item["type"] == "output_text")
                .filter_map(|item| item["text"].as_str()).collect())
        }
    };
    body.filter(|text| !text.trim().is_empty()).ok_or_else(|| invalid.into())
}

async fn request(config: &Config, key: &str, system: &str, text: &str, testing: bool) -> Result<(String, Option<String>), String> {
    let builder = Client::builder().user_agent(concat!("Dessein/", env!("CARGO_PKG_VERSION"))).redirect(Policy::none()).retry(reqwest::retry::never())
        .connect_timeout(Duration::from_secs(8)).timeout(Duration::from_secs(if testing { 50 } else { 150 }))
        ;
    let local = Url::parse(&config.endpoint).is_ok_and(|url| loopback(&url));
    let client = (if local { builder.no_proxy() } else { builder }).build().map_err(|_| "无法创建网关连接。")?;
    let mut request = client.post(&config.endpoint).json(&payload(config, system, text, testing));
    if matches!(config.protocol, Protocol::Messages) {
        request = request.header("anthropic-version", "2023-06-01");
        if !key.is_empty() { request = request.header("x-api-key", key); }
    } else if !key.is_empty() { request = request.bearer_auth(key); }
    let mut response = request.send().await.map_err(|cause| if cause.is_timeout() { "网关超时，未自动重发。" } else { "连接失败，请检查地址、证书或服务状态。" })?;
    if !response.status().is_success() { return Err(format!("网关返回 HTTP {}，请检查协议、鉴权与额度。", response.status().as_u16())); }
    let mut buffer = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "读取网关结果时中断。")? {
        if buffer.len() + chunk.len() > 2 << 20 { return Err("网关回复过大。".into()); }
        buffer.extend_from_slice(&chunk);
    }
    let reply: Value = serde_json::from_slice(&buffer).map_err(|_| "网关返回的不是 JSON，请检查协议与端点。")?;
    Ok((parse_reply(config.protocol, &reply)?, reply["model"].as_str().map(str::to_owned)))
}

pub async fn test(config: &Config, secret: &str) -> Result<(), String> {
    request(config, secret, "Reply with exactly OK.", "Connection test. Return OK.", true).await.map(|_| ())
}

pub async fn rewrite(config: &Config, key: &str, input: &methods::Input, stopped: &AtomicBool) -> Result<Outcome, String> {
    if stopped.load(Ordering::Acquire) { return Err("已停止等待。".into()); }
    let rules = input.rules(methods::text_rules());
    let message = input.message();
    let (text, model) = tokio::select! {
        response = request(config, key, &rules, &message, false) => response?,
        _ = async { while !stopped.load(Ordering::Acquire) { tokio::time::sleep(Duration::from_millis(80)).await; } } => return Err("已停止等待。".into()),
    };
    Ok(Outcome { body: methods::validate_text(&text, &input.draft)?, model, effort: None, connection: config.name.clone() })
}

#[cfg(test)]
#[path = "gateway_checks.rs"]
mod tests;

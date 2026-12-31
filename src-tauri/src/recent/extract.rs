use super::{child_session, Candidate, Source};
use serde::Serialize;
use serde_json::Value;
use std::{collections::VecDeque, fs::File, io::{BufRead, BufReader, Read, Seek, SeekFrom}};

pub(super) const TAIL: u64 = 4 << 20;
pub(super) const DECODE_LIMIT: u64 = 48 << 20;
pub(super) const RECORD_LIMIT: usize = 2 << 20;
const UNREADABLE: &str = "无法读取对话，请重新选择。";
const TOO_LARGE: &str = "对话记录过大，无法可靠提取最近正文。";
const PART_CHARS: usize = 600;
const EDGE_PARTS: usize = 2;
const PREVIEW_TURNS: usize = 16;
const DEFAULT_TURNS: usize = 8;

#[derive(Serialize, PartialEq)]
pub(super) struct Part { pub index: usize, pub text: String }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Turn {
    #[serde(skip)]
    id: Option<String>,
    pub role: &'static str,
    pub part_count: usize,
    pub parts: Vec<Part>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Excerpt {
    pub(super) turns: VecDeque<Turn>,
    pub(super) earlier: bool,
    pub(super) skipped_records: bool,
    pub(super) default_start: usize,
    pub(super) budget_limited: bool,
    pub(super) byte_limit: usize,
}

pub(super) fn document(file: File) -> Result<Value, &'static str> {
    if file.metadata().map_err(|_| UNREADABLE)?.len() > TAIL { return Err(TOO_LARGE); }
    serde_json::from_reader(file.take(TAIL)).map_err(|_| UNREADABLE)
}

fn visible(text: &str) -> Option<String> {
    let text = text.trim();
    if text.is_empty() || text.contains("PRIVATE KEY-----") || ["<environment_context>", "<system-reminder>", "<app-context>", "<permissions ",
        "<command_", "<skills_instructions>", "# AGENTS.md instructions", "<local-command-"].iter().any(|prefix| text.starts_with(prefix)) { return None; }
    let mut output = String::new();
    for (index, line) in text.lines().enumerate() {
        let lower = line.to_ascii_lowercase();
        if index > 0 { output.push('\n'); }
        output.push_str(if ["authorization:", "bearer ", "api_key", "api-key", "api key:", "password=", "password:", "access_token",
            "secret_key", "sk-", "ghp_", "github_pat_", "akia"].iter().any(|needle| lower.contains(needle)) { "〔敏感行已省略〕" } else { line });
    }
    Some(output)
}

fn content(value: &Value) -> Option<String> {
    if let Some(text) = value.as_str() { return visible(text); }
    let parts = value.as_array()?;
    let mut text = String::new();
    for part in parts {
        if part["thought"] == true || part["type"].as_str().is_some_and(|kind| !matches!(kind, "text" | "Text" | "input_text" | "output_text")) { continue; }
        if let Some(piece) = part["text"].as_str().and_then(visible) {
            if !text.is_empty() { text.push('\n'); } text.push_str(&piece);
        }
    }
    (!text.is_empty()).then_some(text)
}

fn push(excerpt: &mut Excerpt, role: &'static str, value: &Value, id: Option<&str>) {
    let Some(text) = content(value) else { return };
    let mut offsets: Vec<_> = text.char_indices().step_by(PART_CHARS).map(|(offset, _)| offset).collect();
    let part_count = offsets.len();
    offsets.push(text.len());
    let parts = offsets.windows(2).enumerate().filter(|(index, _)| *index < EDGE_PARTS || part_count - index <= EDGE_PARTS)
        .map(|(index, range)| Part { index, text: text[range[0]..range[1]].into() }).collect();
    let turn = Turn { id: id.map(str::to_owned), role, part_count, parts };
    if let Some(existing) = id.and_then(|id| excerpt.turns.iter_mut().find(|entry| entry.id.as_deref() == Some(id))) {
        *existing = turn; return;
    }
    if part_count == turn.parts.len() && excerpt.turns.back().is_some_and(|last| last.role == role && last.parts == turn.parts) { return; }
    if excerpt.turns.len() == PREVIEW_TURNS { excerpt.turns.pop_front(); excerpt.earlier = true; }
    excerpt.turns.push_back(turn);
}

fn gemini(turns: &mut Excerpt, row: &Value) {
    if let Some(id) = row["$rewindTo"].as_str() {
        turns.turns.truncate(turns.turns.iter().position(|turn| turn.id.as_deref() == Some(id)).unwrap_or(0)); return;
    }
    if let Some(messages) = row.pointer("/$set/messages").or_else(|| row.get("messages")).and_then(Value::as_array) {
        turns.turns.clear(); turns.earlier = false;
        for message in messages { gemini_message(turns, message); }
    } else { gemini_message(turns, row); }
}

fn gemini_message(turns: &mut Excerpt, row: &Value) {
    let role = match row["type"].as_str() { Some("user") => "用户", Some("gemini") => "助手", _ => return };
    push(turns, role, &row["content"], row["id"].as_str());
}

fn record(turns: &mut Excerpt, source: Source, row: &Value) {
    match source {
        Source::Codex if row["type"] == "event_msg" => {
            let payload = &row["payload"];
            match payload["type"].as_str() {
                Some("user_message") => push(turns, "用户", &payload["message"], None),
                Some("agent_message") if payload["phase"] != "commentary" => push(turns, "助手", &payload["message"], None),
                Some("item_completed") => {
                    let item = &payload["item"];
                    match item["type"].as_str() {
                        Some("UserMessage") => push(turns, "用户", &item["content"], item["id"].as_str()),
                        Some("AgentMessage") if item["phase"] != "commentary" => push(turns, "助手", &item["content"], item["id"].as_str()),
                        _ => (),
                    }
                }
                _ => (),
            }
        }
        Source::Codex if row["type"] == "response_item" && row["payload"]["type"] == "message" && row["payload"]["role"] == "user" =>
            push(turns, "用户", &row["payload"]["content"], row["payload"]["id"].as_str()),
        Source::Claude if row["isMeta"] != true && row["isCompactSummary"] != true && row["toolUseResult"].is_null() => {
            let role = match row["type"].as_str() { Some("user") => "用户", Some("assistant") => "助手", _ => return };
            push(turns, role, &row["message"]["content"], None);
        }
        Source::Deepseek => match row["type"].as_str() {
            Some("user/message") => push(turns, "用户", &row["data"]["content"], None),
            Some("assistant/message") => push(turns, "助手", &row["data"]["message"]["content"], None),
            _ => (),
        },
        Source::Gemini => gemini(turns, row),
        _ => (),
    }
}

pub(super) fn has_user_message(source: Source, row: &Value) -> bool {
    if source == Source::Gemini {
        let messages = row.pointer("/$set/messages").or_else(|| row.get("messages")).and_then(Value::as_array);
        if let Some(messages) = messages {
            return messages.iter().any(|message| message["type"] == "user" && content(&message["content"]).is_some());
        }
    }
    let mut turns = Excerpt::default();
    record(&mut turns, source, row);
    turns.turns.iter().any(|turn| turn.role == "用户")
}

fn rows(reader: impl Read, source: Source, turns: &mut Excerpt) -> Result<(), &'static str> {
    let mut stream = BufReader::new(reader.take(DECODE_LIMIT + 1));
    let mut total = 0;
    let mut bytes = Vec::new();
    let mut tail_error = None;
    loop {
        bytes.clear();
        let size = (&mut stream).take(RECORD_LIMIT as u64 + 1).read_until(b'\n', &mut bytes).map_err(|_| UNREADABLE)?;
        if size == 0 { break; }
        total += size as u64;
        if size > RECORD_LIMIT {
            if source == Source::Gemini { return Err(TOO_LARGE); }
            if !bytes.ends_with(b"\n") { total += stream.skip_until(b'\n').map_err(|_| UNREADABLE)? as u64; }
            turns.skipped_records = true;
            tail_error = Some(TOO_LARGE);
        } else if !bytes.iter().all(u8::is_ascii_whitespace) {
            match serde_json::from_slice::<Value>(&bytes) {
                Ok(row) => {
                    if child_session(&row) { return Err(UNREADABLE); }
                    record(turns, source, &row);
                    tail_error = None;
                }
                Err(_) if source == Source::Gemini => return Err("记录无法完整解析，请稍后刷新。"),
                Err(_) => { turns.skipped_records = true; tail_error = Some("记录末尾无法完整解析，请稍后刷新。"); }
            }
        }
        if total > DECODE_LIMIT { return Err(TOO_LARGE); }
    }
    tail_error.map_or(Ok(()), Err)
}

pub(super) fn read(item: &Candidate) -> Result<Excerpt, String> {
    let mut file = item.open().ok_or(UNREADABLE)?;
    let mut turns = Excerpt { byte_limit: crate::methods::CONTEXT_LIMIT, ..Excerpt::default() };
    if item.source == Source::Deepseek {
        let mut decoder = zstd::stream::read::Decoder::new(file).map_err(|_| UNREADABLE)?;
        decoder.window_log_max(26).map_err(|_| UNREADABLE)?;
        rows(decoder, item.source, &mut turns)?;
    } else if item.path.extension().is_some_and(|extension| extension == "json") {
        let row = document(file)?;
        if child_session(&row) { return Err(UNREADABLE.into()); }
        record(&mut turns, item.source, &row);
    } else {
        if file.metadata().map_err(|_| UNREADABLE)?.len() > TAIL {
            turns.earlier = true;
            file.seek(SeekFrom::End(-(TAIL as i64))).map_err(|_| UNREADABLE)?;
            let mut reader = BufReader::new(file);
            reader.skip_until(b'\n').map_err(|_| UNREADABLE)?;
            rows(reader, item.source, &mut turns)?;
        } else { rows(file, item.source, &mut turns)?; }
    }
    if turns.turns.is_empty() { return Err("没有可引用的对话正文。".into()); }
    turns.default_start = turns.turns.len();
    let mut bytes = 0;
    for turn in turns.turns.iter().rev().take(DEFAULT_TURNS) {
        bytes += turn.role.len() + "：".len() + turn.parts[0].text.len()
            + if turn.part_count > 1 { "…".len() } else { 0 } + if bytes > 0 { 2 } else { 0 };
        if bytes > turns.byte_limit { turns.budget_limited = true; break; }
        turns.default_start -= 1;
    }
    Ok(turns)
}

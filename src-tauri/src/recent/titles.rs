use super::{child_session, extract, open_regular, Candidate, Source};
use serde_json::Value;
use std::{collections::HashMap, io::{BufRead, BufReader, Read, Seek, SeekFrom}, path::Path};

const UNNAMED: &str = "未命名对话";
const HEAD_LIMIT: u64 = 8 << 20;

pub(super) fn nonblank(text: &str) -> Option<&str> {
    let text = text.trim();
    (!text.is_empty()).then_some(text)
}

fn label(value: &Value) -> Option<String> {
    value.as_str().and_then(nonblank).map(str::to_owned)
}

fn json_lines(input: impl Read) -> impl Iterator<Item = Value> {
    let mut stream = BufReader::new(input);
    let mut bytes = Vec::new();
    std::iter::from_fn(move || loop {
        bytes.clear();
        let size = (&mut stream).take(extract::RECORD_LIMIT as u64 + 1).read_until(b'\n', &mut bytes).ok()?;
        if size == 0 { return None; }
        if size > extract::RECORD_LIMIT {
            if !bytes.ends_with(b"\n") { stream.skip_until(b'\n').ok()?; }
        } else if let Ok(row) = serde_json::from_slice(&bytes) { return Some(row); }
    })
}

pub(super) fn codex_names(home: &Path) -> HashMap<String, String> {
    let Some(file) = open_regular(&home.join("session_index.jsonl")) else { return HashMap::new() };
    let mut index = BufReader::new(file);
    if index.get_ref().metadata().is_ok_and(|info| info.len() > extract::DECODE_LIMIT) &&
        (index.seek(SeekFrom::End(-(extract::DECODE_LIMIT as i64))).is_err() || index.skip_until(b'\n').is_err()) { return HashMap::new(); }
    json_lines(index.take(extract::DECODE_LIMIT)).filter_map(|row| {
        Some((row["id"].as_str()?.to_owned(), row["thread_name"].as_str()?.trim().to_owned()))
    }).collect()
}

fn harness_name(item: &Candidate, header: &Value) -> Option<String> {
    let id = item.path.parent()?.file_name()?.to_str()?;
    if header["id"].as_str()? != id { return None; }
    let path = item.root.parent()?.join("storages/session_projcache/sessions").join(format!("{id}.json"));
    if path.canonicalize().ok()? != path { return None; }
    let file = open_regular(&path)?;
    if file.metadata().ok()?.modified().ok()? < item.path.metadata().ok()?.modified().ok()? { return None; }
    let cache = extract::document(file).ok()?;
    if cache.pointer("/record/identity/createdAt")? != header.get("createdAt")? { return None; }
    label(cache.pointer("/record/rows/title/val")?)
}

pub(super) fn read(item: &Candidate) -> Option<String> {
    let file = item.open()?;
    if item.path.extension().is_some_and(|extension| extension == "json") {
        let row = extract::document(file).ok()?;
        return (!child_session(&row) && extract::has_user_message(item.source, &row))
            .then(|| label(&row["summary"]).unwrap_or_else(|| UNNAMED.into()));
    }

    let tail = if matches!(item.source, Source::Claude | Source::Gemini) && file.metadata().ok()?.len() > extract::DECODE_LIMIT {
        let mut reader = BufReader::new(item.open()?);
        reader.seek(SeekFrom::End(-(extract::TAIL as i64))).ok()?;
        reader.skip_until(b'\n').ok()?;
        Some(reader.take(extract::TAIL))
    } else { None };
    let mut reader: Box<dyn Read> = if item.source == Source::Deepseek {
        let mut decoder = zstd::stream::read::Decoder::new(file).ok()?;
        decoder.window_log_max(26).ok()?;
        Box::new(decoder)
    } else { Box::new(file) };
    let limit = if item.source == Source::Codex || tail.is_some() { HEAD_LIMIT } else { extract::DECODE_LIMIT };
    let mut indexed = nonblank(&item.title).map(str::to_owned);
    let (mut custom, mut automatic, mut summary) = (None, None, None);
    let mut has_user = false;
    for row in json_lines((&mut reader).take(limit)).chain(tail.into_iter().flat_map(json_lines)) {
        if child_session(&row) || (item.source == Source::Gemini && row["kind"].as_str().is_some_and(|kind| kind != "main")) {
            if has_user { continue; }
            return None;
        }
        match item.source {
            Source::Claude if row["sessionId"].as_str().is_none_or(|id| item.path.file_stem().is_some_and(|stem| stem == id)) =>
                match row["type"].as_str() {
                    Some("custom-title") => custom = label(&row["customTitle"]),
                    Some("ai-title") => automatic = label(&row["aiTitle"]),
                    Some("summary") => summary = label(&row["summary"]),
                    _ => (),
                },
            Source::Deepseek if row["type"] == "session" => indexed = harness_name(item, &row),
            Source::Deepseek if row["type"] == "session/title" => summary = label(&row["data"]["title"]),
            Source::Gemini => {
                if let Some(value) = row.pointer("/$set/summary").or_else(|| row.get("summary").filter(|_| row.get("type").is_none())) {
                    summary = label(value);
                }
            }
            _ => (),
        }
        has_user = has_user || extract::has_user_message(item.source, &row);
        if has_user && (item.source == Source::Codex || indexed.is_some()) { break; }
    }
    if item.source == Source::Deepseek && indexed.is_none() && reader.read(&mut [0]).ok()? != 0 { summary = None; }
    has_user.then(|| indexed.or(custom).or(automatic).or(summary).unwrap_or_else(|| UNNAMED.into()))
}

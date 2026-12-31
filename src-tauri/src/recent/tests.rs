use super::*;
use serde_json::json;
use std::os::unix::fs::symlink;

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let root = env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&root).unwrap();
        Self(root)
    }
    fn item(&self, source: Source, name: &str, records: &[Value], updated: u64) -> Candidate {
        let text = records.iter().map(Value::to_string).collect::<Vec<_>>().join("\n");
        let path = self.0.join(name);
        if source == Source::Deepseek { fs::write(&path, zstd::encode_all(text.as_bytes(), 1).unwrap()).unwrap(); }
        else { fs::write(&path, text).unwrap(); }
        candidate(source, &self.0, path, "", Some(updated)).unwrap()
    }
}
impl Drop for Fixture { fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); } }

fn default_text(excerpt: &extract::Excerpt) -> String {
    excerpt.turns.iter().skip(excerpt.default_start).map(|turn| format!("{}：{}{}", turn.role, turn.parts[0].text,
        if turn.part_count > 1 { "…" } else { "" })).collect::<Vec<_>>().join("\n\n")
}

#[test]
fn global_top_three_skip_children_corrupt_files_and_duplicates() {
    let files = Fixture::new();
    let message = json!({"type":"user","message":{"content":"玻璃浮窗"}});
    let mut items = (1..=4).map(|stamp| files.item(Source::Claude, &format!("{stamp}.jsonl"), std::slice::from_ref(&message), stamp)).collect::<Vec<_>>();
    items.push(items[3].clone());
    items.push(files.item(Source::Deepseek, "child.zstd", &[json!({"type":"session","parentSession":"parent"})], 8));
    let corrupt = files.item(Source::Gemini, "broken.jsonl", &[json!({})], 9);
    fs::write(&corrupt.path, b"incomplete").unwrap(); items.push(corrupt);
    items.push(files.item(Source::Gemini, "empty.json", &[json!({"kind":"main","summary":"已命名但无对话","messages":[]})], 10));
    items.push(files.item(Source::Gemini, "gem.json", &[json!({"kind":"main","summary":"月相","messages":[{"type":"user","content":"提问"}]})], 6));
    let mut snapshot = Snapshot::new(items, vec![]);
    let first = snapshot.page(None).unwrap();
    assert_eq!(first.entries.iter().map(|item| item.updated_at).collect::<Vec<_>>(), [6, 4, 3]);
    assert_eq!(first.entries[0].title, "月相"); assert_eq!(first.entries[1].title, "未命名对话");
    let second = snapshot.page(first.next_cursor.as_deref()).unwrap();
    assert_eq!(second.entries.iter().map(|item| item.updated_at).collect::<Vec<_>>(), [2, 1]);
    assert!(second.next_cursor.is_none() && snapshot.issued.contains_key(&first.entries[0].key));
    assert!(snapshot.page(first.next_cursor.as_deref()).is_err());
}

#[test]
fn pages_are_stable_skip_empty_sessions_and_read_older_headers_on_demand() {
    let files = Fixture::new();
    let turn = json!({"type":"user","message":{"content":"讨论的问题"}});
    let mut items = (1..=7).map(|stamp| files.item(Source::Claude, &format!("{stamp}.jsonl"), std::slice::from_ref(&turn), stamp)).collect::<Vec<_>>();
    let older = items[3].path.clone();
    let mut metadata_only = files.item(Source::Codex, "meta", &[json!({"type":"session_meta","payload":{"source":"cli"}})], 12);
    metadata_only.title = "从索引获取但还没有发言".into();
    items.push(metadata_only);
    items.push(files.item(Source::Claude, "tool", &[json!({"type":"user","message":{"content":[{"type":"tool_result","text":"工具记录"}]}})], 10));
    let mut snapshot = Snapshot::new(items, vec![]);
    let first = snapshot.page(None).unwrap();
    assert_eq!(first.entries.iter().map(|item| item.updated_at).collect::<Vec<_>>(), [7, 6, 5]);
    fs::write(older, format!("{turn}\n{}", json!({"type":"ai-title","aiTitle":"按需读取的标题"}))).unwrap();
    let middle = snapshot.page(first.next_cursor.as_deref()).unwrap();
    assert_eq!(middle.entries[0].title, "按需读取的标题");
    assert!(snapshot.page(first.next_cursor.as_deref()).is_err());
    let last = snapshot.page(middle.next_cursor.as_deref()).unwrap();
    assert_eq!(last.entries.len(), 1); assert!(last.next_cursor.is_none());
    assert_eq!(snapshot.issued.len(), 7);
    assert!(Snapshot::default().page(middle.next_cursor.as_deref()).is_err());
}

#[test]
fn only_visible_codex_claude_and_harness_text_is_returned() {
    let files = Fixture::new();
    let codex = files.item(Source::Codex, "codex", &[
        json!({"type":"response_item","payload":{"type":"message","role":"developer","content":[{"text":"hidden"}]}}),
        json!({"type":"event_msg","payload":{"type":"user_message","message":"准则"}}),
        json!({"type":"event_msg","payload":{"type":"item_completed","item":{"id":"2","type":"AgentMessage","phase":"final_answer","content":[{"type":"Text","text":"核对"}]}}}),
    ], 0);
    let claude = files.item(Source::Claude, "claude", &[
        json!({"type":"user","message":{"content":"准则"}}), json!({"type":"assistant","message":{"content":[{"type":"thinking","text":"hidden"},{"type":"text","text":"核对"}]}}),
        json!({"type":"user","message":{"content":[{"type":"tool_result","text":"hidden"}]}}),
    ], 0);
    let dsh = files.item(Source::Deepseek, "harness", &[
        json!({"type":"session","delegationDepth":0}), json!({"type":"user/message","data":{"content":[{"type":"text","text":"准则"}]}}),
        json!({"type":"tool/result","data":{"text":"hidden"}}), json!({"type":"assistant/message","data":{"message":{"content":[{"type":"text","text":"核对"}]}}}),
    ], 0);
    for item in [codex, claude, dsh] { assert_eq!(default_text(&extract::read(&item).unwrap()), "用户：准则\n\n助手：核对"); }
}

#[test]
fn gemini_uses_latest_snapshot_and_rewind_not_deleted_messages() {
    let files = Fixture::new();
    let item = files.item(Source::Gemini, "gem.jsonl", &[
        json!({"$set":{"messages":[{"id":"0","type":"user","content":"old"}]}}),
        json!({"$set":{"messages":[{"id":"1","type":"user","content":[{"text":"准则"}]},{"id":"2","type":"gemini","content":"删除"}]}}),
        json!({"$rewindTo":"2"}),json!({"id":"3","type":"gemini","content":[{"thought":true,"text":"hidden"},{"text":"保留"}]}),
    ], 0);
    assert_eq!(default_text(&extract::read(&item).unwrap()), "用户：准则\n\n助手：保留");
}

#[test]
fn missing_unreadable_stale_and_outside_paths_fail_closed() {
    let files = Fixture::new();
    let outside = Fixture::new();
    let record = json!({"type":"user","message":{"content":"正文"}});
    let item = files.item(Source::Claude, "one", std::slice::from_ref(&record), 0);
    let other = outside.item(Source::Claude, "other", &[record], 0);
    assert!(candidate(Source::Claude, &files.0, other.path.clone(), "", None).is_none());
    fs::remove_file(&item.path).unwrap(); assert!(extract::read(&item).is_err());
    symlink(other.path, &item.path).unwrap(); assert!(extract::read(&item).is_err());
    for source in [Source::Codex, Source::Claude, Source::Deepseek, Source::Gemini] {
        let mut rows = Vec::new(); collect(source, &files.0.join("none"), &mut rows).unwrap(); assert!(rows.is_empty());
    }
    assert!(!Snapshot::default().issued.contains_key("/not/a/session"));
}

#[test]
fn excerpt_is_bounded_and_preserves_latest_and_separates_draft() {
    let files = Fixture::new();
    let mut records: Vec<_> = (0..14).map(|index| json!({"type":"user","message":{"content":format!("开场{index}{}", "界".repeat(2000))}})).collect();
    records.push(json!({"type":"assistant","message":{"content":"最后答复\npassword=private_fixture"}}));
    let item = files.item(Source::Claude, "long", &records, 0);
    let excerpt = extract::read(&item).unwrap();
    assert!(excerpt.budget_limited && !excerpt.earlier && excerpt.default_start > 0);
    let text = default_text(&excerpt);
    assert!(text.len() <= crate::methods::CONTEXT_LIMIT && text.contains("最后答复") && text.contains("〔敏感行已省略〕") && !text.contains("password=") && !text.contains("开场0"));
    let draft = "改写这个「reference」";
    let input = crate::methods::Input::new(draft.into(), Some(text.clone())).unwrap();
    let wire: Value = serde_json::from_str(&input.message()).unwrap();
    assert_eq!((wire["draft"].as_str(), wire["reference"].as_str()), (Some(draft), Some(text.as_str())));
    let plain = crate::methods::Input::new(draft.into(), None).unwrap(); assert_eq!(plain.message(), draft);
    assert!(crate::methods::Input::new(draft.into(), Some("a".repeat(4097))).is_err());
}

#[test]
fn new_draft_uses_latest_visible_turns_of_the_same_selected_conversation() {
    let files = Fixture::new();
    let original = json!({"type":"user","message":{"content":"按月整理产品反馈。"}});
    let used = json!({"type":"user","message":{"content":"从本月反馈中提取两个主题。"}});
    let reply = json!({"type":"assistant","message":{"content":"列出留存、活跃两个主题。"}});
    let selected = files.item(Source::Claude, "chosen.jsonl", std::slice::from_ref(&original), 2);
    let other = files.item(Source::Claude, "other.jsonl", &[original.clone(), json!({"type":"assistant","message":{"content":"另一条同名对话的回复。"}})], 1);
    let mut catalog = Snapshot::new(vec![selected.clone(), other.clone()], vec![]);
    let page = catalog.page(None).unwrap();
    assert_eq!(page.entries[0].title, page.entries[1].title);
    let key = &page.entries[0].key;
    let first = default_text(&extract::read(&catalog.issued[key]).unwrap());

    fs::write(&selected.path, format!("{original}\n{used}\n{reply}")).unwrap();
    catalog.refresh(vec![other], vec![], Some(key));
    catalog.page(None).unwrap();
    assert!(!catalog.issued.contains_key(&page.entries[1].key));
    let latest = default_text(&extract::read(&catalog.issued[key]).unwrap());
    assert_eq!(latest, format!("{first}\n\n用户：从本月反馈中提取两个主题。\n\n助手：列出留存、活跃两个主题。"));
    let draft = "只展开第二个主题。";
    let input = crate::methods::Input::new(draft.into(), Some(latest.clone())).unwrap();
    fs::remove_file(&selected.path).unwrap();
    assert_eq!(serde_json::from_str::<Value>(&input.message()).unwrap(), json!({"draft":draft,"reference":latest}));
    assert!(extract::read(&catalog.issued[key]).is_err());
    catalog.refresh(vec![], vec![], None);
    assert!(!catalog.issued.contains_key(key));
}

#[test]
fn refreshing_the_list_preserves_the_selected_key_even_on_a_later_page() {
    let files = Fixture::new();
    let message = json!({"type":"user","message":{"content":"同名对话"}});
    let selected = files.item(Source::Claude, "selected.jsonl", std::slice::from_ref(&message), 1);
    let mut catalog = Snapshot::new(vec![selected.clone()], vec![]);
    let key = catalog.page(None).unwrap().entries.remove(0).key;
    let mut rows = (2..=4).map(|stamp| files.item(Source::Claude, &format!("{stamp}.jsonl"), std::slice::from_ref(&message), stamp)).collect::<Vec<_>>();
    rows.push(selected);
    catalog.refresh(rows, vec![], Some(&key));
    let first = catalog.page(None).unwrap();
    assert!(first.entries.iter().all(|row| row.key != key));
    assert_eq!(catalog.page(first.next_cursor.as_deref()).unwrap().entries[0].key, key);
}

#[test]
fn collectors_find_all_four_layouts_and_merge_by_recency() {
    let files = Fixture::new();
    let layouts = [(Source::Codex, "sessions/2026/12/28/rollout-fixture.jsonl"),
        (Source::Claude, "projects/dessein/01234567-89ab-4cde-8abc-0123456789ab.jsonl"),
        (Source::Deepseek, "sessions/dessein/main/session.v4.jsonl.zstd"),
        (Source::Gemini, "tmp/project/chats/session-example.jsonl")];
    let records = [json!({"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"请核对"}]}}),
        json!({"type":"user","message":{"content":"请核对"}}),json!({"type":"user/message","data":{"content":"请核对"}}),
        json!({"kind":"main","sessionId":"main","type":"user","content":"请核对"})];
    let mut all = Vec::new();
    for (index, ((source, name), row)) in layouts.iter().zip(records.iter()).enumerate() {
        fs::create_dir_all(files.0.join(name).parent().unwrap()).unwrap();
        files.item(*source, name, std::slice::from_ref(row), 0);
        let mut scan = Vec::new(); collect(*source, &files.0, &mut scan).unwrap();
        assert_eq!(scan.len(), 1); scan[0].updated = index as u64; all.extend(scan);
    }
    assert_eq!(Snapshot::new(all, vec![]).page(None).unwrap().entries.iter().map(|row| row.updated_at).collect::<Vec<_>>(), [3, 2, 1]);
}

#[test]
fn codex_names_join_by_id_without_using_title_or_prompt_previews() {
    let files = Fixture::new();
    let dir = files.0.join("sessions/2026/12/31");
    fs::create_dir_all(&dir).unwrap();
    let ids = (0..3).map(|_| Uuid::new_v4().to_string()).collect::<Vec<_>>();
    let turn = json!({"type":"event_msg","payload":{"type":"user_message","message":"第一条消息不是标题"}});
    let paths = ids.iter().map(|id| {
        let path = dir.join(format!("rollout-2026-12-31T00-00-00-{id}.jsonl"));
        fs::write(&path, turn.to_string()).unwrap(); path
    }).collect::<Vec<_>>();
    let index = [(0, "索引里的旧名"), (1, "改名前"), (1, "索引改名后")].map(|(index, name)|
        json!({"id":ids[index],"thread_name":name}).to_string()).join("\n");
    fs::write(files.0.join("session_index.jsonl"), format!("{index}\n{{")).unwrap();
    let list = || {
        let mut rows = Vec::new(); collect(Source::Codex, &files.0, &mut rows).unwrap();
        let mut titles = Snapshot::new(rows, vec![]).page(None).unwrap().entries.into_iter().map(|row| row.title).collect::<Vec<_>>();
        titles.sort(); titles
    };
    let expected = |names: [&str; 3]| { let mut names = names.map(str::to_owned); names.sort(); names };
    assert_eq!(list(), expected(["索引里的旧名", "索引改名后", "未命名对话"]));
    let db = files.0.join("state_5.sqlite");
    let sql = |query: &str| assert!(Command::new("/usr/bin/sqlite3").arg(&db).arg(query).status().unwrap().success());
    sql("CREATE TABLE threads(id TEXT,rollout_path TEXT,title TEXT,updated_at INTEGER,archived INTEGER,source TEXT)");
    for (id, path) in ids.iter().zip(paths) {
        sql(&format!("INSERT INTO threads VALUES('{id}','{}','第一条消息不是标题',10,0,'cli')", path.display()));
    }
    assert_eq!(list(), expected(["索引里的旧名", "索引改名后", "未命名对话"]));
    sql(&format!("ALTER TABLE threads ADD COLUMN name TEXT; UPDATE threads SET name='侧栏新名' WHERE id='{}'", ids[0]));
    assert_eq!(list(), expected(["侧栏新名", "索引改名后", "未命名对话"]));
}

#[test]
fn claude_prefers_own_latest_rename_even_in_large_transcripts() {
    let files = Fixture::new();
    let id = Uuid::new_v4().to_string();
    let name = format!("{id}.jsonl");
    let turn = json!({"type":"user","message":{"content":"<pasted_content id=\"6467\">"}});
    let auto = json!({"type":"ai-title","sessionId":id,"aiTitle":"自动标题"});
    let get = |rows: &[Value]| Snapshot::new(vec![files.item(Source::Claude, &name, rows, 1)], vec![]).page(None).unwrap().entries.remove(0).title;
    assert_eq!(get(&[turn.clone()]), "未命名对话");
    assert_eq!(get(&[turn.clone(), auto.clone()]), "自动标题");
    let long_name = "玻璃浮窗与验收·".repeat(18);
    let item = files.item(Source::Claude, &name, &[turn, json!({"type":"custom-title","sessionId":id,"customTitle":"旧名"})], 1);
    use std::io::{Seek, SeekFrom, Write};
    let mut log = fs::OpenOptions::new().write(true).open(&item.path).unwrap();
    log.seek(SeekFrom::End(0)).unwrap(); writeln!(log).unwrap();
    log.seek(SeekFrom::Start(extract::DECODE_LIMIT + 1)).unwrap();
    let rename = json!({"type":"custom-title","sessionId":id,"customTitle":long_name});
    let foreign = json!({"type":"custom-title","sessionId":Uuid::new_v4().to_string(),"customTitle":"另一条对话"});
    writeln!(log, "\n{rename}\n{auto}\n{foreign}").unwrap();
    assert_eq!(titles::read(&item).as_deref(), Some(long_name.as_str()));
}

#[test]
fn harness_and_gemini_use_the_latest_native_title_not_message_text() {
    let files = Fixture::new();
    let dsh = files.item(Source::Deepseek, "harness.zstd", &[json!({"type":"session","delegationDepth":0}),
        json!({"type":"user/message","data":{"content":"The user changed the approval policy"}}),
        json!({"type":"session/title","data":{"title":"初始名"}}), json!({"type":"session/title","data":{"title":"运行环境验收"}})], 2);
    let gem = files.item(Source::Gemini, "gem.jsonl", &[json!({"kind":"main","summary":"原名"}),
        json!({"type":"user","content":"不是标题"}), json!({"$set":{"summary":"浮窗动效"}})], 1);
    let page = Snapshot::new(vec![gem, dsh], vec![]).page(None).unwrap();
    assert_eq!(page.entries.iter().map(|row| &*row.title).collect::<Vec<_>>(), ["运行环境验收", "浮窗动效"]);
}

#[test]
fn harness_uses_only_a_current_title_projection_for_the_same_session() {
    let files = Fixture::new();
    let session = "sessions/project/main/session.v4.jsonl.zstd";
    let cache = files.0.join("storages/session_projcache/sessions/main.json");
    fs::create_dir_all(files.0.join(session).parent().unwrap()).unwrap();
    fs::create_dir_all(cache.parent().unwrap()).unwrap();
    let records = [json!({"type":"session","id":"main","createdAt":10}), json!({"type":"user/message","data":{"content":"正文"}}),
        json!({"type":"session/title","data":{"title":"记录标题"}})];
    let item = files.item(Source::Deepseek, session, &records, 0);
    let stamp = |path: &Path, seconds| fs::File::open(path).unwrap().set_modified(UNIX_EPOCH + std::time::Duration::from_secs(seconds)).unwrap();
    stamp(&item.path, 10);
    let title = |created, modified| {
        let native = json!({"record":{"identity":{"createdAt":created},"rows":{"title":{"val":"原生索引标题"}}}});
        fs::write(&cache, native.to_string()).unwrap(); stamp(&cache, modified);
        let mut rows = Vec::new(); collect(Source::Deepseek, &files.0, &mut rows).unwrap();
        Snapshot::new(rows, vec![]).page(None).unwrap().entries.remove(0).title
    };
    assert_eq!(title(10, 11), "原生索引标题");
    assert_eq!(title(10, 9), "记录标题");
    assert_eq!(title(8, 11), "记录标题");
}

#[test]
fn older_turns_are_available_locally_without_extending_the_default_scope() {
    let files = Fixture::new();
    let records = (1..=19).map(|index| json!({"type":"user","message":{"content":format!("第{index}条")}})).collect::<Vec<_>>();
    let item = files.item(Source::Claude, "rows", &records, 0);
    let excerpt = extract::read(&item).unwrap();
    assert!(excerpt.earlier && !excerpt.budget_limited);
    assert_eq!((excerpt.turns.len(), excerpt.default_start, excerpt.byte_limit), (16, 8, 4096));
    assert_eq!(excerpt.turns[0].parts[0].text, "第4条");
    assert!(default_text(&excerpt).starts_with("用户：第12条\n"));
}

#[test]
fn long_reply_exposes_its_ending_and_marks_only_real_gaps() {
    let files = Fixture::new();
    let intro = "🍋".repeat(600);
    let reply = format!("{intro}{}\n方案二：分批灰度\npassword=fixture", "乙".repeat(2400));
    let records = [json!({"type":"user","message":{"content":intro}}),
        json!({"type":"assistant","message":{"content":[{"type":"thinking","text":"不展示"},{"type":"text","text":reply}]}})];
    let excerpt = extract::read(&files.item(Source::Claude, "long-reply", &records, 0)).unwrap();
    let first = &excerpt.turns[0]; let last = &excerpt.turns[1];
    assert_eq!(first.part_count, 1);
    assert_eq!(first.parts[0].text, intro);
    assert_eq!((last.part_count, last.parts.iter().map(|part| part.index).collect::<Vec<_>>()), (6, vec![0, 1, 4, 5]));
    assert_eq!(last.parts[3].text, "\n方案二：分批灰度\n〔敏感行已省略〕");
    assert_eq!(default_text(&excerpt), format!("助手：{intro}…"));
    assert!(!serde_json::to_string(&excerpt).unwrap().contains("fixture"));
}

#[test]
fn incomplete_tail_cannot_pass_for_the_latest_reply_and_reread_recovers() {
    let files = Fixture::new();
    let old = json!({"type":"assistant","message":{"content":"旧名单"}});
    let draft = json!({"type":"user","message":{"content":"请重新排序"}});
    let latest = json!({"type":"assistant","message":{"content":"新名单"}});
    let item = files.item(Source::Claude, "partial", &[old.clone(), draft.clone()], 0);
    fs::write(&item.path, format!("{old}\n{draft}\n{{\"type\":\"assistant\"\n\n")).unwrap();
    assert!(extract::read(&item).err().unwrap().contains("末尾"));
    fs::write(&item.path, format!("{old}\n{draft}\n{latest}")).unwrap();
    let excerpt = extract::read(&item).unwrap();
    assert!(!excerpt.skipped_records && default_text(&excerpt).ends_with("助手：新名单"));
    fs::write(&item.path, format!("{old}\ninvalid\n{draft}\n{latest}")).unwrap();
    assert!(extract::read(&item).unwrap().skipped_records);
}

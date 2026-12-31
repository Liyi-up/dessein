use crate::methods::{self, validate};
use serde_json::{json, to_value, Value};

fn rewrite(prompt: &str, applied: Value) -> Value {
    let encoded = json!({"prompt":prompt, "applied":applied}).to_string();
    to_value(validate(&encoded, "请改写").unwrap()).unwrap()
}

#[test]
fn citations_only_for_unique_grounded_spans() {
    let output = rewrite(
        "逐条核对。一一一",
        json!([
            {"id":"sharpen.check","span":"逐条核对"}, {"id":"sharpen.check","span":"核对"},
            {"id":"intent.align","span":"一一"}, {"id":"reframe.term","span":"外来片段"},
            {"id":"https://example.org","span":"逐条"}, {"id":"sharpen.raw-material","span":""}
        ]),
    );
    let citations = output["citations"].as_array().unwrap();
    assert_eq!(citations.len(), 1);
    assert_eq!(citations[0]["id"], "sharpen.check");
    assert_eq!(citations[0]["span"], "逐条核对");
    assert!(citations[0]["quote"]
        .as_str()
        .unwrap()
        .contains("show the result is right"));
    assert_ne!(methods::source_url("sharpen.check"), None);
    assert_eq!(methods::source_url("https://example.org"), None);
}

#[test]
fn clear_draft_gets_no_spurious_evidence() {
    let sample = "保留 ID 为 A-107 的条目，不要改编号。";
    let encoded =
        json!({"prompt":sample, "applied":[{"id":"intent.align","span":"A-107"}]}).to_string();
    let result = validate(&encoded, sample).unwrap();
    assert_eq!(result.prompt, sample);
    assert!(result.citations.is_empty());
}

#[test]
fn unusable_body_is_not_a_prompt() {
    for text in [
        "not JSON",
        "{}",
        r#"{"prompt":" \n ","applied":[]}"#,
        r#"{"prompt":"hi","applied":null}"#,
    ] {
        assert!(validate(text, "hi").is_err());
    }
    let oversized = json!({"prompt":"a".repeat(256 * 1024 + 1),"applied":[]});
    assert!(validate(&oversized.to_string(), "hi").is_err());
    assert_eq!(
        rewrite("保留 42，不添结论", json!([]))["prompt"],
        "保留 42，不添结论"
    );
}

#[test]
fn text_only_hosts_must_return_a_single_structured_prompt() {
    let body = r#"{"prompt":"把访谈整理成一页。","applied":[]}"#;
    for reply in [body.to_string(), format!("```json\n{body}\n```")] {
        assert_eq!(methods::validate_text(&reply, "访谈").unwrap().prompt, "把访谈整理成一页。");
    }
    assert!(methods::validate_text(&format!("好的。\n{body}"), "访谈").is_err());
}

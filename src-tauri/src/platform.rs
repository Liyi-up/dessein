use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString, NSWorkspace};
use objc2_foundation::{NSString, NSURL};

#[tauri::command]
pub fn copy_prompt(text: String) -> Result<(), String> {
    if text.trim().is_empty() || text.len() > 256 * 1024 {
        return Err("没有可复制的正文。".into());
    }
    let board = NSPasteboard::generalPasteboard();
    #[cfg(feature = "verify")]
    let board = if crate::verify::requested() {
        NSPasteboard::pasteboardWithName(&NSString::from_str(crate::verify::BOARD))
    } else {
        board
    };
    board.clearContents();
    board
        .setString_forType(&NSString::from_str(&text), unsafe {
            NSPasteboardTypeString
        })
        .then_some(())
        .ok_or_else(|| "无法写入剪贴板。".into())
}

#[tauri::command]
pub fn open_source(id: String) -> Result<(), String> {
    let link = crate::methods::source_url(&id).ok_or("没有对应的来源。")?;
    let url = NSURL::URLWithString(&NSString::from_str(&link)).ok_or("无效的来源地址。")?;
    let workspace = NSWorkspace::sharedWorkspace();
    #[cfg(feature = "verify")]
    if crate::verify::requested() {
        return crate::verify::check_link(&workspace, &url, &id);
    }
    workspace
        .openURL(&url)
        .then_some(())
        .ok_or_else(|| "无法打开来源。".into())
}

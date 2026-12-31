use crate::show_pad;
use serde::Serialize;
use std::{fs, path::PathBuf, sync::{Mutex, OnceLock}};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const DEFAULT: &str = "Control+Super+KeyP";
const DEFAULTS: [&str; 3] = [DEFAULT, "Control+Alt+KeyP", "Control+Shift+KeyP"];
const NO_DEFAULT: &str = "没有可注册的默认组合，请录制其他快捷键。";
static APP: OnceLock<AppHandle> = OnceLock::new();

unsafe extern "C" {
    fn dessein_register_default(slot: u32, command: bool, option: bool, shift: bool, callback: extern "C" fn()) -> bool;
    fn dessein_unregister_default(slot: u32) -> bool;
}

extern "C" fn summon() {
    if let Some(app) = APP.get() { let _ = show_pad(app); }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Binding {
    combo: Option<String>,
    registered: bool,
}

pub struct Keyboard(Mutex<Binding>);

#[cfg(feature = "verify")]
pub fn verification_binding() -> Keyboard {
    Keyboard(Mutex::new(Binding { combo: Some(DEFAULT.into()), registered: true }))
}

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join("shortcut.txt"))
        .map_err(|_| "无法读取设置目录。".into())
}

fn parse(combo: &str) -> Result<Shortcut, String> {
    let invalid = "请用 ⌃、⌥ 或 ⌘ 搭配字母、数字或空格，避开系统及编辑快捷键。";
    let key_count = combo.split('+').count();
    if !(2..=3).contains(&key_count) {
        return Err("此组合不可用，请换一个。".into());
    }
    let key = combo.rsplit('+').next().unwrap_or("");
    let valid = key
        .strip_prefix("Key")
        .is_some_and(|name| name.len() == 1 && name.as_bytes()[0].is_ascii_uppercase())
        || key
            .strip_prefix("Digit")
            .is_some_and(|name| name.len() == 1 && name.as_bytes()[0].is_ascii_digit())
        || key == "Space";
    let shortcut = combo.parse::<Shortcut>().map_err(|_| invalid)?;
    if !valid || shortcut.mods.bits().count_ones() as usize + 1 != key_count
        || !shortcut
            .mods
            .intersects(Modifiers::CONTROL | Modifiers::ALT | Modifiers::SUPER)
        || (shortcut.mods == Modifiers::SUPER
            && matches!(
                key,
                "KeyA" | "KeyC" | "KeyV" | "KeyX" | "KeyZ" | "KeyW" | "KeyQ" | "Space"
            ))
        || (shortcut.mods == Modifiers::CONTROL && key == "Space")
    {
        return Err(invalid.into());
    }
    Ok(shortcut)
}

fn register(app: &AppHandle, combo: &str) -> Result<(), String> {
    let shortcut = parse(combo)?;
    if let Some(index) = DEFAULTS.iter().position(|candidate| *candidate == combo) {
        APP.get_or_init(|| app.clone());
        let mods = shortcut.mods;
        return unsafe { dessein_register_default(index as u32, mods.contains(Modifiers::SUPER),
            mods.contains(Modifiers::ALT), mods.contains(Modifiers::SHIFT), summon) }
            .then_some(()).ok_or_else(|| "此组合不可注册或已被系统占用。".into());
    }
    app.global_shortcut()
        .on_shortcut(shortcut, |app, _, event| {
            if event.state == ShortcutState::Pressed {
                let _ = show_pad(app);
            }
        })
        .map_err(|_| "此组合未能注册，可能已被占用。请选择其他组合。".into())
}

fn unregister(app: &AppHandle, combo: &str) -> Result<(), String> {
    if let Some(index) = DEFAULTS.iter().position(|candidate| *candidate == combo) {
        return unsafe { dessein_unregister_default(index as u32) }.then_some(()).ok_or_else(|| "未能释放快捷键。".into());
    }
    app.global_shortcut().unregister(parse(combo)?).map_err(|reason| reason.to_string())
}

pub fn setup(app: &AppHandle) -> Keyboard {
    let saved = file(app).ok().and_then(|path| fs::read_to_string(path).ok());
    Keyboard(Mutex::new(initial(saved.as_deref(), |combo| register(app, combo).is_ok())))
}

fn initial(saved: Option<&str>, mut register: impl FnMut(&str) -> bool) -> Binding {
    if let Some(combo) = saved.filter(|value| parse(value).is_ok()) {
        return Binding { combo: Some(combo.to_owned()), registered: register(combo) };
    }
    let combo = DEFAULTS.into_iter().find(|candidate| register(candidate));
    Binding { combo: combo.map(str::to_owned), registered: combo.is_some() }
}

#[tauri::command]
pub fn get_shortcut(state: State<'_, Keyboard>) -> Binding {
    state.0.lock().unwrap().clone()
}

#[tauri::command]
pub fn default_shortcut(app: AppHandle, state: State<'_, Keyboard>) -> Result<String, String> {
    let current = state.0.lock().unwrap();
    for combo in DEFAULTS {
        if current.registered && current.combo.as_deref() == Some(combo) { return Ok(combo.into()); }
        if register(&app, combo).is_ok() {
            unregister(&app, combo)?;
            return Ok(combo.into());
        }
    }
    Err(NO_DEFAULT.into())
}

#[tauri::command]
pub fn set_shortcut(
    app: AppHandle,
    state: State<'_, Keyboard>,
    combo: String,
) -> Result<Binding, String> {
    parse(&combo)?;
    let mut old = state.0.lock().unwrap();
    if old.combo.as_deref() == Some(&combo) && old.registered {
        return Ok(old.clone());
    }
    let path = file(&app)?;
    let temp = path.with_extension("tmp");
    fs::create_dir_all(path.parent().unwrap()).map_err(|_| "无法创建设置目录。")?;
    register(&app, &combo)?;
    if fs::write(&temp, &combo)
        .and_then(|_| fs::rename(&temp, &path))
        .is_err()
    {
        let _ = unregister(&app, &combo);
        let _ = fs::remove_file(&temp);
        return Err("无法保存快捷键，原快捷键未更改。".into());
    }
    if let Some(previous) = old.combo.as_deref().filter(|_| old.registered) {
        if let Err(error) = unregister(&app, previous) {
            let _ = unregister(&app, &combo);
            let _ = fs::write(&path, previous);
            return Err(format!("无法替换原快捷键：{error}"));
        }
    }
    *old = Binding { combo: Some(combo), registered: true };
    Ok(old.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_supported_chords_and_rejects_reserved_keys() {
        for chord in [
            DEFAULT,
            "Control+Shift+KeyY",
            "Alt+Digit7",
            "Control+Alt+Space",
        ] {
            assert!(parse(chord).is_ok(), "{chord}");
        }
        for chord in [
            "KeyY",
            "Shift+KeyY",
            "Alt+Tab",
            "Super+KeyV",
            "Super+Space",
            "Control+Space",
            "Alt+KeyAB",
        ] {
            assert!(parse(chord).is_err(), "{chord}");
        }
    }

    #[test]
    fn accepts_only_two_or_three_physical_keys() {
        assert_eq!(DEFAULT, "Control+Super+KeyP");
        for chord in ["Alt+Digit9", "Control+Super+KeyP", "Shift+Super+KeyY"] {
            assert!(parse(chord).is_ok(), "{chord}");
        }
        for chord in ["Control+Alt+Super+KeyP", "Control+Shift+Super+KeyY",
            "Alt+Shift+Super+KeyP", "Control+Alt+Shift+KeyP", "Control+Alt+Shift+Super+KeyU",
            "Control+Control+KeyP", "Control+Ctrl+KeyP"] {
            assert!(parse(chord).is_err(), "{chord}");
        }
    }

    #[test]
    fn tries_default_candidates_until_registered_or_exhausted() {
        for combo in DEFAULTS { assert!(parse(combo).is_ok()); }
        for saved in [None, Some("Control+Alt+Super+KeyP"), Some("Control+Alt+Shift+Super+Digit6")] {
            for success in 0..=DEFAULTS.len() {
                let mut attempts = Vec::new();
                let binding = initial(saved, |combo| {
                    attempts.push(combo.to_owned());
                    DEFAULTS.get(success).copied() == Some(combo)
                });
                assert_eq!(attempts, DEFAULTS[..(success + 1).min(DEFAULTS.len())]);
                assert_eq!(binding.registered, success < DEFAULTS.len());
                assert_eq!(binding.combo.as_deref(), DEFAULTS.get(success).copied());
            }
        }
    }

    #[test]
    fn custom_key_is_kept_even_when_registration_fails() {
        for success in [true, false] {
            let saved = "Alt+Digit9";
            let binding = initial(Some(saved), |combo| { assert_eq!(combo, saved); success });
            assert_eq!(binding.combo.as_deref(), Some(saved));
            assert_eq!(binding.registered, success);
        }
    }
}

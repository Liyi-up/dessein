use objc2_app_kit::{NSEvent, NSEventModifierFlags, NSEventType, NSWindow, NSWorkspace};
use objc2_foundation::{NSPoint, NSString};
use tauri::{Manager, WebviewWindow};
use tokio::sync::oneshot;

#[derive(serde::Serialize)]
pub struct Sample {
    height: f64,
    top: f64,
    alpha: f64,
    visible: bool,
    key: bool,
    reduced: bool,
    number: isize,
    desktop: bool,
    radius: f64,
}

#[tauri::command]
pub async fn sample_panel(window: WebviewWindow, action: String, point: Option<[f64; 2]>) -> Result<Sample, String> {
    if !crate::verify::interaction() { return Err("非交互验收模式".into()); }
    let app = window.app_handle().clone();
    let (reply, done) = oneshot::channel();
    crate::panel::native(&window, move |native| {
        match action.as_str() {
            "show" => { let _ = crate::panel::show_pad(&app); }
            "outside" => {
                let backdrop = app.get_webview_window("backdrop").unwrap();
                let other = unsafe { &*backdrop.ns_window().unwrap().cast::<NSWindow>() };
                other.makeKeyAndOrderFront(None);
                click(other, NSPoint::new(18., 18.));
            }
            "click" => {
                let [left, top] = point.unwrap();
                click(native, NSPoint::new(left, native.frame().size.height - top));
            }
            "capture" => {
                if let Some(path) = std::env::var_os("DESSEIN_VERIFY_CAPTURE") {
                    let status = std::process::Command::new("/usr/sbin/screencapture")
                        .args(["-x", "-o", &format!("-l{}", native.windowNumber())]).arg(path).status();
                    if !status.is_ok_and(|result| result.success()) { eprintln!("未能截取验收浮窗"); }
                }
            }
            "return" | "shift-return" => {
                let flags = if action == "shift-return" { NSEventModifierFlags::Shift } else { NSEventModifierFlags::empty() };
                let chars = NSString::from_str("\r");
                for kind in [NSEventType::KeyDown, NSEventType::KeyUp] {
                    if let Some(event) = NSEvent::keyEventWithType_location_modifierFlags_timestamp_windowNumber_context_characters_charactersIgnoringModifiers_isARepeat_keyCode(
                        kind, NSPoint::new(0., 0.), flags, 0., native.windowNumber(), None, &chars, &chars, false, 36) {
                        native.sendEvent(&event);
                    }
                }
            }
            _ => (),
        }
        let frame = native.frame();
        let _ = reply.send(Sample { height: frame.size.height, top: frame.origin.y + frame.size.height,
            alpha: native.alphaValue(), visible: native.isVisible(), key: native.isKeyWindow(),
            reduced: NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion(), number: native.windowNumber(),
            desktop: crate::verify::visible_interaction(),
            radius: native.contentView().and_then(|view| view.layer()).filter(|layer| layer.masksToBounds()).map_or(0., |layer| layer.cornerRadius()) });
    }).map_err(|err| err.to_string())?;
    done.await.map_err(|err| err.to_string())
}

fn click(window: &NSWindow, point: NSPoint) {
    for kind in [NSEventType::LeftMouseDown, NSEventType::LeftMouseUp] {
        if let Some(event) = NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
            kind, point, NSEventModifierFlags::empty(), 0., window.windowNumber(), None, 1, 1, 1.) {
            window.sendEvent(&event);
        }
    }
}

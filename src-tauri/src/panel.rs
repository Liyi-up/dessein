use block2::RcBlock;
use objc2_app_kit::{NSAnimatablePropertyContainer, NSAnimationContext, NSFocusRingType, NSView, NSWindow, NSWindowAnimationBehavior, NSWorkspace};
use objc2_quartz_core::{kCACornerCurveContinuous, CAMediaTimingFunction};
use std::{cell::RefCell, sync::atomic::{AtomicBool, AtomicU64, Ordering::SeqCst}};
use tauri::{AppHandle, Manager, WebviewWindow};
use tokio::sync::oneshot;

#[derive(Default)]
pub struct Motion {
    measured: AtomicBool,
    shown: AtomicBool,
    generation: AtomicU64,
}

pub fn native(window: &WebviewWindow, action: impl FnOnce(&NSWindow) + Send + 'static) -> tauri::Result<()> {
    window.with_webview(move |platform| action(unsafe { &*platform.ns_window().cast::<NSWindow>() }))
}

fn reduced() -> bool {
    NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
}

fn animate(duration: f64, easing: [f32; 4], changes: impl FnOnce(&NSAnimationContext)) {
    NSAnimationContext::beginGrouping();
    let context = NSAnimationContext::currentContext();
    context.setDuration(duration);
    context.setTimingFunction(Some(&CAMediaTimingFunction::functionWithControlPoints(
        easing[0], easing[1], easing[2], easing[3],
    )));
    changes(&context);
    NSAnimationContext::endGrouping();
}

fn appear(window: &NSWindow) {
    if reduced() { window.setAlphaValue(1.0); }
    else { animate(0.16, [0.16, 0.82, 0.28, 1.0], |_| window.animator().setAlphaValue(1.0)); }
}

pub fn show_pad(app: &AppHandle) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else { return Ok(()) };
    let target = window.clone();
    native(&window, move |native| {
        let motion = target.state::<Motion>();
        let already_shown = motion.shown.swap(true, SeqCst);
        motion.generation.fetch_add(1, SeqCst);
        if !native.isVisible() && !reduced() { native.setAlphaValue(0.0); }
        let _ = target.app_handle().show();
        let _ = target.show();
        let _ = target.set_focus();
        if !already_shown || native.alphaValue() < 1.0 { appear(native); }
    })
}

pub fn refocused(window: &WebviewWindow) -> tauri::Result<()> {
    let app = window.app_handle().clone();
    native(window, move |native| {
        let motion = app.state::<Motion>();
        if native.isVisible() && native.isKeyWindow() && motion.measured.load(SeqCst) && !motion.shown.swap(true, SeqCst) {
            motion.generation.fetch_add(1, SeqCst);
            appear(native);
        }
    })
}

type Acknowledgement = oneshot::Sender<Result<(), String>>;

pub fn hide(window: &WebviewWindow, reply: Option<Acknowledgement>) -> tauri::Result<()> {
    let app = window.app_handle().clone();
    native(window, move |native| {
        let motion = app.state::<Motion>();
        if !motion.shown.swap(false, SeqCst) {
            if let Some(reply) = reply { let _ = reply.send(Ok(())); }
            return;
        }
        let generation = motion.generation.fetch_add(1, SeqCst) + 1;
        let reply = RefCell::new(reply);
        let finish = move || {
            let current = app.state::<Motion>().generation.load(SeqCst);
            let result = if current == generation { app.hide().map_err(|_| "未能隐藏浮窗。".into()) } else { Ok(()) };
            if let Some(reply) = reply.take() { let _ = reply.send(result); }
        };
        if reduced() || !native.isVisible() {
            native.setAlphaValue(0.0);
            finish();
        } else {
            let completion = RcBlock::new(finish);
            animate(0.11, [0.42, 0.0, 1.0, 1.0], |context| {
                context.setCompletionHandler(Some(&completion));
                native.animator().setAlphaValue(0.0);
            });
        }
    })
}

#[tauri::command]
pub async fn hide_pad(window: WebviewWindow) -> Result<(), String> {
    let (reply, done) = oneshot::channel();
    hide(&window, Some(reply)).map_err(|_| "未能隐藏浮窗。")?;
    done.await.map_err(|_| "浮窗已关闭。")?
}

#[tauri::command]
pub fn fit_pad(window: WebviewWindow, height: u32) -> Result<(), String> {
    let app = window.app_handle().clone();
    window.with_webview(move |platform| {
        let native = unsafe { &*platform.ns_window().cast::<NSWindow>() };
        let motion = app.state::<Motion>();
        let first = !motion.measured.swap(true, SeqCst);
        let mut frame = native.frame();
        let height = f64::from(height.clamp(110, 650));
        if first {
            native.setAnimationBehavior(NSWindowAnimationBehavior::None);
            let webview = unsafe { &*platform.inner().cast::<NSView>() };
            webview.setFocusRingType(NSFocusRingType::None);
            if let Some(content) = native.contentView() {
                content.setFocusRingType(NSFocusRingType::None);
                content.setWantsLayer(true);
                if let (Some(layer), Some(radius)) = (content.layer(), app.config().app.windows[0].window_effects.as_ref().and_then(|effects| effects.radius)) {
                    layer.setCornerRadius(radius);
                    layer.setCornerCurve(unsafe { kCACornerCurveContinuous });
                    layer.setMasksToBounds(true);
                    native.invalidateShadow();
                }
            }
        }
        let moving = !first && motion.shown.load(SeqCst) && !reduced();
        if moving || (height - frame.size.height).abs() >= 0.5 {
            frame.origin.y += frame.size.height - height;
            frame.size.height = height;
            if let Some(screen) = native.screen() {
                frame.origin.y = frame.origin.y.max(screen.visibleFrame().origin.y);
            }
            if moving { animate(0.22, [0.22, 0.78, 0.22, 1.0], |_| native.animator().setFrame_display(frame, true)); }
            else { native.setFrame_display(frame, true); }
        }
        #[cfg(feature = "verify")]
        if crate::verify::requested() { return; }
        if first { let _ = show_pad(&app); }
    }).map_err(|_| "无法调整窗口大小。".into())
}

#[cfg(test)]
mod checks;
mod agents;
mod connections;
mod gateway;
mod host;
mod jobs;
mod magpie;
mod methods;
mod panel;
mod platform;
mod recent;
mod shortcut;
#[cfg(feature = "verify")]
mod verify;
#[cfg(feature = "verify")]
mod verify_motion;
#[cfg(feature = "verify")]
mod verify_fixtures;

use tauri::{
    image::Image,
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, RunEvent, WindowEvent,
};
use panel::show_pad;

fn status_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let show = MenuItem::with_id(app, "show", "打开 Dessein", true, None::<&str>)?;
    let connections = MenuItem::with_id(app, "connections", "连接…", true, None::<&str>)?;
    let edit = MenuItem::with_id(app, "shortcut", "设置快捷键…", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    Menu::with_items(app, &[&show, &connections, &edit, &quit])
}

fn main() {
    let context = tauri::generate_context!();
    #[cfg(feature = "verify")]
    let context = verify::configure(context);
    let mut application = tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(jobs::Jobs::default())
        .manage(recent::Recent::default())
        .manage(magpie::Discovery::default())
        .manage(panel::Motion::default())
        .invoke_handler(tauri::generate_handler![
            panel::hide_pad,
            panel::fit_pad,
            platform::copy_prompt,
            platform::open_source,
            #[cfg(feature = "verify")]
            verify::check_delivery,
            #[cfg(feature = "verify")]
            verify::gateway_sample,
            #[cfg(feature = "verify")]
            verify_motion::sample_panel,
            #[cfg(feature = "verify")]
            verify_fixtures::fixture_timing,
            #[cfg(feature = "verify")]
            verify_fixtures::fixture_source,
            jobs::optimize,
            jobs::cancel,
            recent::recent_conversations,
            recent::conversation_excerpt,
            agents::probe_agents,
            connections::get_connections,
            connections::activate_route,
            connections::remember_route,
            connections::test_gateway,
            connections::discard_gateway_test,
            connections::save_gateway,
            magpie::discover_magpie,
            magpie::authorize_magpie,
            magpie::save_magpie,
            magpie::discard_magpie,
            shortcut::get_shortcut,
            shortcut::default_shortcut,
            shortcut::set_shortcut
        ])
        .setup(|app| {
            app.manage(connections::Connections::open(app.handle())?);
            #[cfg(feature = "verify")]
            if verify::requested() {
                return verify::setup(app);
            }
            app.manage(shortcut::setup(app.handle()));
            let menu = status_menu(app.handle())?;
            TrayIconBuilder::new()
                .icon(Image::from_bytes(include_bytes!("../icons/tray.png"))?)
                .icon_as_template(true)
                .tooltip("Dessein")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => {
                        let _ = show_pad(app);
                    }
                    "connections" => {
                        let _ = show_pad(app);
                        let _ = app.emit_to("main", "edit-connections", ());
                    }
                    "shortcut" => {
                        let _ = show_pad(app);
                        let _ = app.emit_to("main", "edit-shortcut", ());
                    }
                    "quit" => app.exit(0),
                    _ => (),
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" { return; }
            let Some(pad) = window.app_handle().get_webview_window("main") else { return };
            match event {
                WindowEvent::CloseRequested { api, .. } => { api.prevent_close(); let _ = panel::hide(&pad, None); }
                WindowEvent::Focused(true) => { let _ = panel::refocused(&pad); }
                _ => (),
            }
        })
        .build(context)
        .expect("无法启动 Dessein");
    application.set_activation_policy(tauri::ActivationPolicy::Accessory);
    application.set_dock_visibility(false);
    application.run(|app, event| match event {
        RunEvent::Reopen { .. } => {
            let _ = show_pad(app);
        }
        RunEvent::ExitRequested { .. } => app.state::<jobs::Jobs>().stop(None),
        _ => (),
    });
}

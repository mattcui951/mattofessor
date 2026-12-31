pub mod analysis;
pub mod aramhex;
pub mod augments;
pub mod branch;
pub mod builds;
pub mod capture;
pub mod cards;
mod coach;
mod commands;
pub mod content;
pub mod core;
pub mod data;
#[cfg(debug_assertions)]
mod dev;
pub mod dd;
pub mod display;
pub mod game;
pub mod gold;
pub mod hexstats;
pub mod hotkeys;
pub mod keywords;
pub mod lang;
pub mod lcu;
pub mod live;
pub mod net;
pub mod model;
pub mod ocr;
pub mod opgg;
pub mod os;
pub mod paths;
pub mod players;
pub mod positions;
pub mod recover;
pub mod riot;
pub mod score;
pub mod secret;
pub mod settings;
pub mod store;
pub mod tft;
pub mod tftcard;
pub mod update;
pub mod warm;

use std::io::Write;
// Used by release builds only (one copy at a time).
#[cfg(debug_assertions)]
use tauri_plugin_single_instance as _;
use tauri::menu::MenuBuilder;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, RunEvent};

/// Minimal file logger: %APPDATA%/Mattofessor/app.log, rotated at 5 MB.
struct FileLogger {
    file: parking_lot::Mutex<Option<std::fs::File>>,
}

impl log::Log for FileLogger {
    fn enabled(&self, m: &log::Metadata) -> bool {
        m.level() <= log::Level::Info
    }

    fn log(&self, record: &log::Record) {
        if !self.enabled(record.metadata()) {
            return;
        }
        let line = format!("{} {:5} {}: {}", chrono::Local::now().format("%Y-%m-%d %H:%M:%S"), record.level(), record.target(), record.args());
        if cfg!(debug_assertions) {
            eprintln!("{line}");
        }
        if let Some(f) = self.file.lock().as_mut() {
            let _ = writeln!(f, "{line}");
        }
    }

    fn flush(&self) {}
}

/// Empties `app.log` and removes the rotated one. The logger appends, so it goes on writing at
/// the start of the emptied file.
pub fn clear_logs(dir: &std::path::Path) -> std::io::Result<()> {
    std::fs::File::create(dir.join("app.log"))?;
    match std::fs::remove_file(dir.join("app.log.old")) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

fn init_logging() {
    let path = paths::config_dir().join("app.log");
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > 5 * 1024 * 1024) {
        let _ = std::fs::rename(&path, path.with_extension("log.old"));
    }
    let file = std::fs::OpenOptions::new().create(true).append(true).open(path).ok();
    let logger = Box::leak(Box::new(FileLogger { file: parking_lot::Mutex::new(file) }));
    let _ = log::set_logger(logger);
    log::set_max_level(log::LevelFilter::Info);
}

pub fn run() {
    init_logging();
    // After an update the installer restarts us with the old arguments; show the window anyway.
    let just_updated = update::take_marker();
    // After losing WebView2 the app restarts itself with the old arguments; keep the main
    // window as it was (closed during a game, so nothing covers it).
    let webview_restart = recover::take_marker();
    let started_minimized = match webview_restart {
        Some(show_main) => !show_main,
        None => std::env::args().any(|a| a == "--minimized") && !just_updated,
    };

    let builder = tauri::Builder::default();
    // One copy at a time; a dev build may run beside the installed app.
    #[cfg(not(debug_assertions))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|_app, _args, _cwd| {
        if let Some(core) = core::get() {
            core.show_main(None);
        }
    }));
    // In-game hotkeys on macOS are system hotkeys (`hotkeys::macos`).
    #[cfg(target_os = "macos")]
    let builder = builder.plugin(tauri_plugin_global_shortcut::Builder::new().build());
    let app = builder
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--minimized"])))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(move |app| {
            riot::load();
            let core = core::Core::init(app.handle().clone());
            app.manage(core.clone());

            // Keep the startup entry (Windows' Run key, a macOS launch agent) pointing at this
            // copy of the app. Dev builds never touch it.
            #[cfg(not(debug_assertions))]
            {
                use tauri_plugin_autostart::ManagerExt;
                let al = app.autolaunch();
                let result = if core.settings().start_with_windows { al.enable() } else { al.disable() };
                if let Err(e) = result {
                    log::warn!("could not update the start-at-login entry: {e}");
                }
            }
            if !settings::Settings::path().exists() {
                let _ = core.settings().save();
            }

            let menu = MenuBuilder::new(app).text("open", "Open Mattofessor").separator().text("quit", "Quit").build()?;
            // macOS draws menu bar icons from a black shape (a template) in its own colors.
            #[cfg(target_os = "macos")]
            let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray-template.png"))?;
            #[cfg(not(target_os = "macos"))]
            let icon = app.default_window_icon().cloned().expect("icon");
            TrayIconBuilder::with_id("tray")
                .icon(icon)
                .icon_as_template(true)
                .tooltip("Mattofessor")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|_app, event| {
                    let Some(core) = core::get() else { return };
                    match event.id().as_ref() {
                        "open" => core.show_main(None),
                        "quit" => core.quit(),
                        _ => {}
                    }
                })
                .on_tray_icon_event(|_tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        if let Some(core) = core::get() {
                            core.show_main(None);
                        }
                    }
                })
                .build(app)?;

            #[cfg(debug_assertions)]
            if tauri::is_dev() {
                // Only the Vite preview needs the HTTP bridge. A packaged debug app uses IPC.
                dev::start(core.clone());
            }
            // Champion data for the tags (champion kinds), even when no window has opened yet.
            tauri::async_runtime::spawn(async {
                if let Err(e) = dd::get("en").await {
                    log::warn!("champion data: {e:#}");
                }
            });
            game::spawn(core.clone());
            aramhex::spawn();
            content::spawn();
            data::spawn();
            cards::spawn(core.clone());
            gold::spawn(core.clone());
            update::spawn(core.clone());
            warm::spawn(core.clone());
            if !started_minimized {
                core.show_main(None);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::bootstrap,
            commands::static_data,
            commands::profile,
            commands::profile_saved,
            commands::profile_quick,
            commands::search,
            commands::game,
            commands::game_scores,
            coach::game_timeline,
            coach::coach_provider,
            coach::coach_review,
            commands::player_scores,
            commands::build,
            commands::rift_tiers,
            commands::aram_overview,
            commands::aram_champion,
            commands::aram_picks,
            commands::card_offer,
            commands::taken_augments,
            commands::augment_names,
            commands::import_build,
            commands::save_settings,
            commands::take_main_route,
            commands::log_error,
            commands::league_window_mode,
            commands::set_borderless,
            commands::fullscreen_tried,
            commands::dismiss_fullscreen_tried,
            commands::card_reader_status,
            commands::allow_screen_capture,
            commands::open_build,
            commands::content,
            commands::content_status,
            commands::game_data,
            commands::tft_index,
            commands::tft_tier,
            commands::tft_file,
            commands::champion_keywords,
            commands::edit_content,
            commands::publish_content,
            commands::aram_items,
            commands::aram_board,
            commands::aram_augment_board,
            commands::aram_combos,
            commands::aram_champion_page,
            commands::toggle_overlay,
            commands::hide_overlay,
            commands::fit_overlay,
            commands::toggle_spells,
            commands::hide_spells,
            commands::fit_spells,
            commands::tft_pin_get,
            commands::tft_pin_set,
            commands::tft_card_get,
            commands::fit_tft_card,
            commands::hide_tft_card,
            commands::toggle_tft_card,
            commands::open_profile,
            commands::set_riot_key,
            commands::check_update,
            commands::install_update,
            commands::capture_info,
            commands::open_captures,
            commands::delete_captures,
            commands::clear_player_data,
            commands::quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Mattofessor");

    app.run(|_app, event| match event {
        // Closing every window keeps the app in the tray; only Quit exits.
        RunEvent::ExitRequested { api, code, .. } => {
            let quitting = core::get().is_some_and(|c| c.is_quitting());
            if code.is_none() && !quitting {
                api.prevent_exit();
            }
        }
        // macOS: a click on the Dock icon (or opening the app again) with no window open.
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { has_visible_windows: false, .. } => {
            if let Some(core) = core::get() {
                core.show_main(None);
            }
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use log::Log;

    #[test]
    fn the_logger_still_writes_after_its_file_was_emptied() {
        let dir = std::env::temp_dir().join(format!("mattofessor-log-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("app.log")).unwrap();
        let logger = FileLogger { file: parking_lot::Mutex::new(Some(file)) };
        let say = |text: &str| logger.log(&log::Record::builder().level(log::Level::Info).args(format_args!("{text}")).build());
        say("signed in as Zyxqvorn#1");
        clear_logs(&dir).unwrap();
        say("saved player data cleared");
        let text = std::fs::read_to_string(dir.join("app.log")).unwrap();
        assert!(text.ends_with("saved player data cleared\n") && !text.contains("Zyxqvorn") && !text.contains('\0'), "{text:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

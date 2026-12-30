//! App-wide state: settings, windows and hotkeys.

use crate::game::LiveState;
use crate::hotkeys::{self, Action};
use crate::live::InGame;
use crate::model::Summoner;
use crate::settings::Settings;
use crate::os;
use parking_lot::{Mutex, RwLock};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

static CORE: OnceLock<Arc<Core>> = OnceLock::new();

pub fn get() -> Option<&'static Arc<Core>> {
    CORE.get()
}

pub struct Core {
    pub app: AppHandle,
    settings: RwLock<Settings>,
    pub me: RwLock<Option<Summoner>>,
    /// League client's language ("en_US", "zh_CN"...), for the "auto" language setting.
    pub client_locale: RwLock<Option<String>>,
    /// League client region ("NA", "EUW"...), for the Riot API.
    pub client_region: RwLock<Option<String>>,
    pub live: Mutex<LiveState>,
    pub ingame: Mutex<Option<InGame>>,
    in_game_keys: AtomicBool,
    quitting: AtomicBool,
    /// The overlay was opened automatically for the loading screen (and closes by itself).
    pub overlay_auto: AtomicBool,
    /// Height the overlay's content asked for (CSS pixels).
    overlay_content: AtomicU32,
    /// The zoom last given to the panel's page (f64 bits).
    overlay_zoom: AtomicU64,
    /// The player asked for the panel or spell timers while League ran in Full screen (they
    /// stayed closed): told once the game is over.
    fullscreen_tried: AtomicBool,
    spells_content: AtomicU32,
    /// The pinned TFT comp card of the game that is running: a copy of the pin taken when the
    /// game started (`tftcard`), none outside a TFT game. The card never reads the pin again.
    tft_card: Mutex<Option<serde_json::Value>>,
    tft_card_content: AtomicU32,
    /// Where the card was last placed, to tell a user's drag from our own placement.
    tft_card_placed: Mutex<Option<(i32, i32)>>,
    /// Where the spell timers were last placed, to tell a user's drag from our own placement.
    spells_placed: Mutex<Option<(i32, i32)>>,
    /// The thread the app's windows live on (`on_main`).
    main_thread: std::thread::ThreadId,
    /// A page the main window was asked to show that its page has not taken yet. A page still
    /// loading misses the "navigate" event, so the page takes the route from here.
    main_route: Mutex<Option<String>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Toast {
    pub text: String,
    pub tone: String,
}

impl Core {
    pub fn init(app: AppHandle) -> Arc<Core> {
        let core = Arc::new(Core {
            app,
            settings: RwLock::new(Settings::load()),
            me: RwLock::new(None),
            client_locale: RwLock::new(None),
            client_region: RwLock::new(None),
            live: Mutex::new(LiveState::default()),
            ingame: Mutex::new(None),
            in_game_keys: AtomicBool::new(false),
            quitting: AtomicBool::new(false),
            overlay_auto: AtomicBool::new(false),
            overlay_content: AtomicU32::new(640),
            overlay_zoom: AtomicU64::new(0),
            fullscreen_tried: AtomicBool::new(false),
            spells_content: AtomicU32::new(300),
            tft_card: Mutex::new(None),
            tft_card_content: AtomicU32::new(420),
            tft_card_placed: Mutex::new(None),
            spells_placed: Mutex::new(None),
            // `init` runs in the app's setup, on the main thread.
            main_thread: std::thread::current().id(),
            main_route: Mutex::new(None),
        });
        let _ = CORE.set(core.clone());
        core
    }

    pub fn settings(&self) -> Settings {
        self.settings.read().clone()
    }

    pub fn set_settings(&self, s: Settings) -> anyhow::Result<()> {
        s.save()?;
        let reset_spells = s.spells_pos.is_none() && self.settings.read().spells_pos.is_some();
        *self.settings.write() = s;
        // "Reset their position": open spell timers go back to their first place at once.
        if reset_spells && self.spells_visible() {
            self.show_spells();
        }
        if !self.settings.read().gold_diff {
            self.hide_gold();
        }
        self.reregister_hotkeys();
        // A new panel size shows at once.
        if self.overlay_visible() {
            if let Some(w) = self.app.get_webview_window("overlay") {
                self.place_overlay(&w);
            }
        }
        let _ = self.app.emit("settings", self.settings());
        Ok(())
    }

    /// The UI language id (`lang`): the setting, or the League client's language for "auto".
    pub fn language(&self) -> String {
        let s = self.settings.read().language.clone();
        if crate::lang::known(&s) {
            return s;
        }
        self.client_locale.read().as_deref().map(crate::lang::from_client).unwrap_or_else(crate::lang::english).id.to_string()
    }

    /// The zoom setting for the in-game windows (the panel has its own size).
    fn ui_scale(&self) -> f64 {
        // Narrower than the main window's 50-200%: these sit over the game.
        self.settings.read().ui_scale.clamp(0.8, 1.4)
    }

    pub fn region(&self) -> Option<String> {
        self.client_region.read().clone()
    }

    pub fn riot_status_changed(&self) {
        let st = crate::riot::status();
        let _ = self.app.emit("riot", st);
        if st == crate::riot::KeyStatus::Invalid {
            self.toast("[riot-key-invalid] Riot API key rejected", "error");
        }
    }

    pub fn toast(&self, text: impl Into<String>, tone: &str) {
        let _ = self.app.emit("toast", Toast { text: text.into(), tone: tone.into() });
    }

    pub fn is_quitting(&self) -> bool {
        self.quitting.load(Ordering::Relaxed)
    }

    pub fn quit(&self) {
        self.quitting.store(true, Ordering::Relaxed);
        self.app.exit(0);
    }

    /// Runs `f` on the main thread and waits for it. Windows are looked up and created there only,
    /// one request at a time, so two threads cannot both create the same window (that once gave
    /// two stacked main windows). None when the app is closing.
    fn on_main<R: Send + 'static>(&self, f: impl FnOnce(&Core) -> R + Send + 'static) -> Option<R> {
        if std::thread::current().id() == self.main_thread {
            return Some(f(self));
        }
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        self.app
            .run_on_main_thread(move || {
                if let Some(core) = get() {
                    let _ = tx.send(f(core));
                }
            })
            .ok()?;
        rx.recv().ok()
    }

    /// Show the main window, optionally on a page ("live", "profile", "builds", "settings").
    pub fn show_main(&self, route: Option<&str>) {
        let route = route.map(str::to_string);
        self.on_main(move |core| core.show_main_here(route.as_deref()));
    }

    fn show_main_here(&self, route: Option<&str>) {
        if let Some(w) = self.app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        } else {
            // A new window starts on the page it was opened for.
            *self.main_route.lock() = None;
            let hash = route.map(|r| format!("#/{r}")).unwrap_or_default();
            let built = WebviewWindowBuilder::new(&self.app, "main", WebviewUrl::App(format!("index.html{hash}").into()));
            let built = dev_data(built).title("Mattofessor").inner_size(1320.0, 860.0).min_inner_size(1040.0, 680.0).center();
            // The page draws its own title bar: on macOS around the system's window buttons.
            #[cfg(target_os = "macos")]
            let built = built
                .title_bar_style(tauri::TitleBarStyle::Overlay)
                .hidden_title(true)
                .traffic_light_position(tauri::LogicalPosition::new(14.0, 22.0));
            #[cfg(not(target_os = "macos"))]
            let built = built.decorations(false);
            match built.build() {
                Ok(w) => os::prepare_window(&w),
                Err(e) => {
                    log::error!("main window: {e}");
                    crate::recover::restart_if_lost(&self.app, &e.to_string(), true);
                }
            }
            return;
        }
        if let Some(r) = route {
            *self.main_route.lock() = Some(r.to_string());
            let _ = self.app.emit_to("main", "navigate", r);
        }
    }

    /// The page the main window was last asked to show, once (`show_main`).
    pub fn take_main_route(&self) -> Option<String> {
        self.main_route.lock().take()
    }

    /// One of the in-game windows, created (hidden) the first time.
    fn overlay_window(&self, label: &'static str) -> Option<WebviewWindow> {
        self.on_main(move |core| core.overlay_window_here(label)).flatten()
    }

    fn overlay_window_here(&self, label: &str) -> Option<WebviewWindow> {
        if let Some(w) = self.app.get_webview_window(label) {
            return Some(w);
        }
        let w = WebviewWindowBuilder::new(&self.app, label, WebviewUrl::App(format!("index.html#{label}").into()));
        let w = dev_data(w)
            .title("Mattofessor")
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .focused(false)
            .accept_first_mouse(true)
            .visible(false)
            .inner_size(400.0, 300.0)
            .build()
            .map_err(|e| {
                log::error!("{label} window: {e}");
                // Keep the main window open in the new copy if it is open now.
                let main_open = self.visible("main");
                crate::recover::restart_if_lost(&self.app, &e.to_string(), main_open);
            })
            .ok()?;
        os::prepare_overlay(&w);
        Some(w)
    }

    /// Screen area to cover: the game window, or the main monitor when there is no game.
    fn game_area(&self) -> os::Rect {
        if let Some(r) = os::game_window().and_then(os::window_rect) {
            return r;
        }
        // Champ select: the screen the League client is on.
        if let Some(r) = os::client_window().and_then(os::monitor_rect) {
            return r;
        }
        if let Some(m) = self.app.primary_monitor().ok().flatten() {
            return os::tauri_monitor_rect(&m);
        }
        os::Rect { x: 0, y: 0, w: 1920, h: 1080 }
    }

    /// Screen units per CSS pixel at `r`.
    fn scale_at(&self, r: os::Rect) -> f64 {
        os::screen_scale(&self.app, r)
    }

    fn visible(&self, label: &str) -> bool {
        self.app.get_webview_window(label).as_ref().is_some_and(os::is_visible)
    }

    fn hide_window(&self, label: &str) {
        if let Some(w) = self.app.get_webview_window(label) {
            os::hide(&w);
        }
    }

    pub fn overlay_visible(&self) -> bool {
        self.visible("overlay")
    }

    /// Centered on the game, as tall as its content (within the game area), and the zoom its
    /// page is drawn at.
    fn overlay_layout(&self) -> (os::Rect, f64) {
        let area = self.game_area();
        let dpi = self.scale_at(area);
        let content = self.overlay_content.load(Ordering::Relaxed) as f64;
        let room = area.h as f64 / dpi - OVERLAY_MARGIN;
        let zoom = overlay_zoom(&self.settings.read().overlay_size, area.w as f64 / dpi, room, content);
        let width = ((OVERLAY_WIDTH * zoom * dpi) as i32).min(area.w);
        let height = ((content * zoom * dpi) as i32).min(((room * dpi) as i32).max(0));
        (os::Rect { x: area.x + (area.w - width) / 2, y: area.y + (area.h - height) / 2, w: width, h: height }, zoom)
    }

    /// Size, place and zoom the panel (shown).
    fn place_overlay(&self, w: &WebviewWindow) {
        let (rect, zoom) = self.overlay_layout();
        if (f64::from_bits(self.overlay_zoom.load(Ordering::Relaxed)) - zoom).abs() > 1e-6 {
            self.overlay_zoom.store(zoom.to_bits(), Ordering::Relaxed);
            let _ = w.set_zoom(zoom);
        }
        os::show_topmost(w, rect);
    }

    /// In-game windows stay closed over a Full screen game (it would minimize).
    fn held_back(&self) -> bool {
        crate::display::game_fullscreen()
    }

    /// The player asked for an in-game window during a Full screen game.
    fn tried_in_fullscreen(&self) {
        if !self.fullscreen_tried.swap(true, Ordering::Relaxed) {
            log::info!("in-game panel asked for while League runs in Full screen: kept closed");
            let _ = self.app.emit("fullscreen-tried", true);
        }
    }

    pub fn fullscreen_tried(&self) -> bool {
        self.fullscreen_tried.load(Ordering::Relaxed)
    }

    pub fn clear_fullscreen_tried(&self) {
        if self.fullscreen_tried.swap(false, Ordering::Relaxed) {
            let _ = self.app.emit("fullscreen-tried", false);
        }
    }

    pub fn show_overlay(&self) {
        if self.held_back() {
            return;
        }
        let Some(w) = self.overlay_window("overlay") else { return };
        self.place_overlay(&w);
        let _ = self.app.emit("overlay-shown", true);
    }

    /// The overlay page reports its content height (CSS pixels, before its zoom); resize to fit
    /// when it changed.
    pub fn fit_overlay(&self, css_height: f64) {
        let h = css_height.clamp(120.0, 2400.0).round() as u32;
        // The zoom follows the content's height when the game is short, and the page measures
        // that height in whole pixels at its zoom: a pixel's rounding would change the zoom,
        // which changes the rounding again, and the panel would shake. Small changes wait.
        let old = self.overlay_content.load(Ordering::Relaxed);
        if h.abs_diff(old) <= OVERLAY_SETTLE {
            return;
        }
        self.overlay_content.store(h, Ordering::Relaxed);
        if !self.overlay_visible() {
            return;
        }
        if let Some(w) = self.app.get_webview_window("overlay") {
            self.place_overlay(&w);
        }
    }

    pub fn hide_overlay(&self) {
        self.overlay_auto.store(false, Ordering::Relaxed);
        self.hide_window("overlay");
    }

    /// The player closed the panel (hotkey or its X): also bring back a Full screen game that
    /// stepped aside (minimized) when the panel showed.
    pub fn close_overlay(&self) {
        self.hide_overlay();
        if let Some(g) = os::game_window() {
            os::restore_if_minimized(g);
        }
    }

    pub fn toggle_overlay(&self) {
        if self.overlay_visible() {
            self.close_overlay();
        } else if self.held_back() {
            self.tried_in_fullscreen();
        } else {
            self.overlay_auto.store(false, Ordering::Relaxed);
            self.show_overlay();
        }
    }

    /// Show the augment card win rates over `r` (screen units), click-through.
    pub fn show_cards(&self, r: os::Rect, offer: &crate::cards::Offer) {
        if self.held_back() {
            return;
        }
        let Some(w) = self.overlay_window("cards") else { return };
        let _ = w.set_ignore_cursor_events(true);
        let _ = self.app.emit_to("cards", "offer", offer);
        os::show_topmost(&w, r);
    }

    /// The card win-rate window, made ahead and hidden (`cards::prepare`).
    pub fn prepare_cards(&self) {
        if let Some(w) = self.overlay_window("cards") {
            let _ = w.set_ignore_cursor_events(true);
        }
    }

    pub fn hide_cards(&self) {
        self.hide_window("cards");
    }

    /// The team gold strip (`gold`): at the top of the game while Tab is held, click-through.
    pub fn show_gold(&self) {
        if self.held_back() {
            return;
        }
        let Some(game) = os::game_window().and_then(os::window_rect) else { return };
        self.show_gold_at(gold_rect(game));
    }

    pub fn show_gold_at(&self, r: os::Rect) {
        let Some(w) = self.overlay_window("gold") else { return };
        let _ = w.set_ignore_cursor_events(true);
        os::show_topmost(&w, r);
    }

    pub fn hide_gold(&self) {
        self.hide_window("gold");
    }

    /// The gold strip setting (read many times a second: no copy of all settings).
    pub fn gold_diff_on(&self) -> bool {
        self.settings.read().gold_diff
    }

    pub fn spells_visible(&self) -> bool {
        self.visible("spells")
    }

    pub fn show_spells(&self) {
        if self.held_back() {
            return;
        }
        let Some(w) = self.overlay_window("spells") else { return };
        let area = self.game_area();
        let scale = self.scale_at(area);
        let (width, height) = ((236.0 * scale * self.ui_scale()) as i32, (self.spells_content.load(Ordering::Relaxed) as f64 * scale) as i32);
        let (x, y) = self.settings().spells_pos.unwrap_or((area.x + (12.0 * scale) as i32, area.y + area.h / 2 - height / 2));
        os::show_topmost(&w, os::Rect { x, y, w: width, h: height });
        *self.spells_placed.lock() = Some((x, y));
    }

    pub fn fit_spells(&self, css_height: f64) {
        let h = css_height.clamp(80.0, 900.0).round() as u32;
        if self.spells_content.swap(h, Ordering::Relaxed) == h || !self.spells_visible() {
            return;
        }
        if let Some(w) = self.app.get_webview_window("spells") {
            if let Some(r) = os::own_rect(&w) {
                let scale = self.scale_at(r);
                os::show_topmost(&w, os::Rect { h: (h as f64 * scale) as i32, ..r });
            }
        }
    }

    pub fn hide_spells(&self) {
        if let Some(w) = self.app.get_webview_window("spells") {
            if let Some(p) = os::own_rect(&w) {
                // Remember the position only when the user dragged the window somewhere.
                let mut s = self.settings();
                let moved = *self.spells_placed.lock() != Some((p.x, p.y));
                if moved && s.spells_pos != Some((p.x, p.y)) && self.spells_visible() {
                    s.spells_pos = Some((p.x, p.y));
                    let _ = s.save();
                    *self.settings.write() = s;
                }
            }
        }
        self.hide_window("spells");
    }

    pub fn toggle_spells(&self) {
        if self.spells_visible() {
            self.hide_spells();
        } else if self.held_back() {
            self.tried_in_fullscreen();
        } else {
            self.show_spells();
        }
    }

    // ---- the pinned TFT comp card (tftcard.rs) -------------------------------------------

    /// The card of the TFT game that is running, as it was when the game started.
    pub fn tft_card(&self) -> Option<serde_json::Value> {
        self.tft_card.lock().clone()
    }

    pub fn tft_card_visible(&self) -> bool {
        self.visible("tftcard")
    }

    /// A TFT game started: fix the card from what is pinned now and take the card's hotkey (only
    /// when there is a card). Whether it shows by itself is `tft_card_on_start` (the watcher shows
    /// it once the game window is up, so it lands on the game).
    pub fn tft_game_started(&self) -> bool {
        let has = crate::tftcard::start_game(&mut self.tft_card.lock(), true, crate::tftcard::pin_get(crate::store::get()));
        log::info!("TFT game: {}", if has { "pinned comp card ready" } else { "no comp pinned" });
        if has {
            self.register_hotkeys(true);
        }
        has
    }

    pub fn tft_card_on_start(&self) -> bool {
        self.settings.read().tft_card_on_start
    }

    /// The game is over (any mode): the card and its window go.
    pub fn tft_game_ended(&self) {
        crate::tftcard::end_game(&mut self.tft_card.lock());
        self.hide_tft_card();
    }

    pub fn show_tft_card(&self) {
        if self.tft_card.lock().is_none() {
            return;
        }
        if self.held_back() {
            return;
        }
        let Some(w) = self.overlay_window("tftcard") else { return };
        let area = self.game_area();
        let scale = self.scale_at(area);
        let ui = self.ui_scale();
        let (width, height) = ((TFT_CARD_WIDTH * scale * ui) as i32, (self.tft_card_content.load(Ordering::Relaxed) as f64 * scale) as i32);
        let height = height.min(area.h - (24.0 * scale) as i32).max(0);
        let (x, y) = self.settings().tft_card_pos.unwrap_or((area.x + area.w - width - (12.0 * scale) as i32, area.y + (area.h - height) / 2));
        os::show_topmost(&w, os::Rect { x, y, w: width, h: height });
        *self.tft_card_placed.lock() = Some((x, y));
        // The page reads the card again each time it is shown.
        let _ = self.app.emit_to("tftcard", "tft-card", true);
    }

    /// The card page reports its content height (CSS pixels, at the window's zoom).
    pub fn fit_tft_card(&self, css_height: f64) {
        let h = css_height.clamp(120.0, 1200.0).round() as u32;
        if self.tft_card_content.swap(h, Ordering::Relaxed) == h || !self.tft_card_visible() {
            return;
        }
        if let Some(w) = self.app.get_webview_window("tftcard") {
            if let Some(r) = os::own_rect(&w) {
                let scale = self.scale_at(r);
                let max = self.game_area().h - (24.0 * scale) as i32;
                os::show_topmost(&w, os::Rect { h: ((h as f64 * scale) as i32).min(max).max(0), ..r });
            }
        }
    }

    pub fn hide_tft_card(&self) {
        if let Some(w) = self.app.get_webview_window("tftcard") {
            if let Some(p) = os::own_rect(&w) {
                // Remember the position only when the user dragged the window somewhere.
                let mut s = self.settings();
                let moved = *self.tft_card_placed.lock() != Some((p.x, p.y));
                if moved && s.tft_card_pos != Some((p.x, p.y)) && self.tft_card_visible() {
                    s.tft_card_pos = Some((p.x, p.y));
                    let _ = s.save();
                    *self.settings.write() = s;
                }
            }
        }
        self.hide_window("tftcard");
    }

    pub fn toggle_tft_card(&self) {
        if self.tft_card_visible() {
            self.hide_tft_card();
        } else if self.tft_card.lock().is_none() {
            // Nothing was pinned when this game started: no card, and no key was taken.
        } else if self.held_back() {
            self.tried_in_fullscreen();
        } else {
            self.show_tft_card();
        }
    }

    /// The hotkeys exist only from champ select to the end of a game (`game::keys_phase`), so
    /// they never take over keys in other apps.
    pub fn register_hotkeys(&self, in_game: bool) {
        self.in_game_keys.store(in_game, Ordering::Relaxed);
        if !in_game {
            hotkeys::disable();
            return;
        }
        let s = self.settings();
        let mut bindings = Vec::new();
        // A TFT game with a pinned card holds only the card's key.
        let card = self.tft_card.lock().is_some();
        for (key, action) in crate::tftcard::bindings(card, s.hotkey_overlay, s.hotkey_spells) {
            if key.is_empty() {
                continue;
            }
            match hotkeys::parse(&key) {
                Some(combo) => bindings.push((combo, action)),
                None => log::warn!("hotkey {key}: not a key this app understands"),
            }
        }
        hotkeys::enable(bindings);
    }

    pub fn reregister_hotkeys(&self) {
        self.register_hotkeys(self.in_game_keys.load(Ordering::Relaxed));
    }

    pub fn on_hotkey(&self, action: Action) {
        use crate::tftcard::Route;
        let card = self.tft_card.lock().is_some();
        let in_game = crate::game::in_game_phase(&self.live.lock().phase);
        match crate::tftcard::route(action, card, in_game) {
            Route::Card => self.toggle_tft_card(),
            Route::Panel => self.toggle_overlay(),
            // The spell timers are for a running game (champ select has the panel only).
            Route::Spells => self.toggle_spells(),
            Route::Nothing => {}
        }
    }
}

/// Debug builds keep their web view data (what the windows remember) apart from the installed
/// app's. Every window must use the same folder: they share one WebView2 environment.
/// `MATTOFESSOR_DEVTOOLS_PORT=<port>` opens the windows to DevTools on that port, for tests that
/// drive the real web view (every window passes the same arguments, as one environment needs).
fn dev_data<'a>(b: WebviewWindowBuilder<'a, tauri::Wry, AppHandle>) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    if !cfg!(debug_assertions) {
        return b;
    }
    let b = b.data_directory(crate::paths::config_dir().join("webview"));
    match std::env::var("MATTOFESSOR_DEVTOOLS_PORT").ok().and_then(|p| p.parse::<u16>().ok()) {
        // wry's own defaults, plus the port.
        Some(port) => b.additional_browser_args(&format!(
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required --remote-debugging-port={port}"
        )),
        None => b,
    }
}


/// Width the in-game panel is laid out at (CSS pixels): both teams side by side with their last
/// games. The size setting zooms it as a whole, so nothing stretches or leaves gaps.
const OVERLAY_WIDTH: f64 = 1520.0;

/// Width of the pinned TFT comp card (CSS pixels, before the UI scale).
const TFT_CARD_WIDTH: f64 = 340.0;

/// Room the panel leaves above and below it in the game (CSS pixels, both together).
const OVERLAY_MARGIN: f64 = 40.0;
/// Content height changes (CSS pixels) too small to resize the panel for: the page's bottom
/// padding takes them, and resizing for them can loop (see `fit_overlay`).
const OVERLAY_SETTLE: u32 = 2;

/// The panel's zoom for a size setting, for a game `game_width` CSS pixels wide with `room` CSS
/// pixels of height for a panel whose content is `content` high (before zoom). A game too narrow
/// or too short for the size gets a smaller zoom instead of a squeezed or cut-off layout, so every
/// player stays on screen; "xlarge" is as big as the game allows.
pub fn overlay_zoom(size: &str, game_width: f64, room: f64, content: f64) -> f64 {
    let wide = (game_width - 24.0) / OVERLAY_WIDTH;
    let tall = if content > 0.0 { room / content } else { f64::INFINITY };
    let fits = wide.min(tall);
    let wanted = match size {
        "small" => 0.75,
        "medium" => 0.875,
        "large" => 1.15,
        "xlarge" => fits,
        _ => 1.0,
    };
    wanted.min(fits).clamp(0.5, 3.0)
}

/// The team gold strip's place, in 1080-high game pixels (the HUD scales with the game's height).
/// Hextech ARAM has a timer at the top middle, 298 wide and 23 right of the middle (measured by
/// Huya's helper on real games, 720p and 1080p); the two teams' panels sit on each side of it.
const GOLD_TIMER: f64 = 298.0;
const GOLD_SHIFT: f64 = 23.0;
/// Each team's panel, and the strip's height.
pub const GOLD_PANEL: f64 = 170.0;
const GOLD_HEIGHT: f64 = 44.0;

/// Where the gold strip goes over a game window (the same units as the window's).
pub fn gold_rect(game: os::Rect) -> os::Rect {
    let f = game.h as f64 / 1080.0;
    let half = (GOLD_TIMER / 2.0 + GOLD_PANEL) * f;
    let middle = game.x as f64 + game.w as f64 / 2.0 + GOLD_SHIFT * f;
    os::Rect { x: (middle - half).round() as i32, y: game.y, w: (2.0 * half).round() as i32, h: (GOLD_HEIGHT * f).round() as i32 }
}

#[cfg(test)]
mod tests {
    use super::{gold_rect, overlay_zoom, OVERLAY_MARGIN};
    use crate::os::Rect;

    #[test]
    fn gold_strip_sits_around_the_timer() {
        let r = gold_rect(Rect { x: 0, y: 0, w: 1920, h: 1080 });
        assert_eq!((r.x, r.y, r.w, r.h), (664, 0, 638, 44), "centred 23 px right of the middle, at the top");
        // A 1440-high ultrawide on a second screen: the same strip, a third larger.
        let r = gold_rect(Rect { x: 3440, y: 0, w: 3440, h: 1440 });
        assert_eq!((r.w, r.h), (851, 59));
        assert!((r.x + r.w / 2 - (3440 + 1720 + 31)).abs() <= 1, "follows the game window, not the screen");
    }

    #[test]
    fn panel_zoom_follows_the_size_and_fits_the_game() {
        // A 2560-wide game has room for every size.
        assert_eq!(overlay_zoom("small", 2560.0, 1400.0, 640.0), 0.75);
        assert_eq!(overlay_zoom("regular", 2560.0, 1400.0, 640.0), 1.0);
        assert_eq!(overlay_zoom("large", 2560.0, 1400.0, 640.0), 1.15);
        assert!((overlay_zoom("xlarge", 2560.0, 2000.0, 640.0) * 1520.0 - (2560.0 - 24.0)).abs() < 1e-6);
        // Unknown sizes are regular.
        assert_eq!(overlay_zoom("huge", 2560.0, 1400.0, 640.0), 1.0);
        // A 1366-wide laptop: even "regular" shrinks to fit rather than squeezing the layout.
        assert!(overlay_zoom("regular", 1366.0, 728.0, 640.0) < 0.95);
        assert!(overlay_zoom("large", 1366.0, 728.0, 640.0) <= overlay_zoom("xlarge", 1366.0, 728.0, 640.0) + 1e-9);
    }

    #[test]
    fn panel_zoom_keeps_every_player_on_screen() {
        // A 3440x1440 ultrawide at 125% (2752x1152 CSS): filling the width would zoom 1.79x and
        // cut off a tall Hextech ARAM panel; the height decides instead.
        let room = 1152.0 - OVERLAY_MARGIN;
        let z = overlay_zoom("xlarge", 2752.0, room, 820.0);
        assert!((z * 820.0 - room).abs() < 1e-6, "as big as the height allows");
        // A short panel still fills the width.
        assert!((overlay_zoom("xlarge", 2752.0, room, 500.0) * 1520.0 - (2752.0 - 24.0)).abs() < 1e-6);
        // Smaller sizes shrink too rather than scroll.
        assert!(overlay_zoom("large", 2752.0, room, 1100.0) * 1100.0 <= room + 1e-9);
        // Content not reported yet: the width alone.
        assert_eq!(overlay_zoom("regular", 2560.0, 1400.0, 0.0), 1.0);
    }
}

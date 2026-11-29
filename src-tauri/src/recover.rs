//! Recovery from a lost WebView2 browser process (Windows).
//!
//! When Windows updates the WebView2 runtime while the app runs, the app keeps the old runtime's
//! environment, and once its browser process has gone (every window closed during a game) every
//! window made after that fails and stays broken until the app restarts: the in-game panel and
//! the card labels never appear. Seen 2026-11-27 after the runtime updated to 158.0.4370.45 under
//! a four-day-old app (`RPC_E_DISCONNECTED`, 0x80010108); a runtime folder taken away under a
//! dev build gives 0x80070002 instead, so any failure to create the webview counts. The app then
//! restarts itself, which loads the current runtime and finds the running game again.

use parking_lot::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

/// How Tauri reports a webview WebView2 could not make (`tauri_runtime::Error::CreateWebview`).
const CREATE_FAILED: &str = "failed to create webview";

/// No second restart within this many seconds of the last one, so a WebView2 that stays broken
/// (not installed, say) cannot make the app restart over and over.
const MIN_GAP_SECS: u64 = 30 * 60;

/// When the previous copy restarted for this (seconds since 1970), read from the marker.
static LAST_RESTART: Mutex<Option<u64>> = Mutex::new(None);

fn marker() -> std::path::PathBuf {
    crate::paths::config_dir().join("webview-restart")
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// True when a window failed because WebView2 could not make its webview.
pub fn lost_webview(error: &str) -> bool {
    error.contains(CREATE_FAILED)
}

/// The marker's contents: when the restart happened and whether the main window should open.
fn encode(at: u64, show_main: bool) -> String {
    format!("{at} {}", if show_main { "show" } else { "hidden" })
}

fn decode(s: &str) -> Option<(u64, bool)> {
    let (at, show) = s.trim().split_once(' ')?;
    Some((at.parse().ok()?, show == "show"))
}

/// Call once at startup: `Some(show_main)` when this copy was started by [`restart_if_lost`].
pub fn take_marker() -> Option<bool> {
    let text = std::fs::read_to_string(marker()).ok()?;
    let _ = std::fs::remove_file(marker());
    let (at, show_main) = decode(&text)?;
    log::info!("started again after WebView2 was lost");
    *LAST_RESTART.lock() = Some(at);
    Some(show_main)
}

fn may_restart(last: Option<u64>, now: u64) -> bool {
    last.is_none_or(|t| now.saturating_sub(t) >= MIN_GAP_SECS)
}

/// After a window could not be made: when WebView2 is gone, restart the app (on the main thread,
/// through the normal exit so the single-instance lock is released first). `show_main` reopens
/// the main window in the new copy; otherwise it starts in the tray, so nothing covers the game.
pub fn restart_if_lost(app: &tauri::AppHandle, error: &str, show_main: bool) {
    if !lost_webview(error) {
        return;
    }
    let now = now();
    if !may_restart(*LAST_RESTART.lock(), now) {
        log::warn!("WebView2 failed again within {} min of the last restart; not restarting", MIN_GAP_SECS / 60);
        return;
    }
    *LAST_RESTART.lock() = Some(now);
    if let Err(e) = std::fs::write(marker(), encode(now, show_main)) {
        log::warn!("WebView2 restart marker: {e}");
    }
    log::warn!("WebView2 was lost (windows can no longer be made); restarting the app");
    app.request_restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spots_the_real_error() {
        // The error as the app logged it on 2026-11-27.
        let real = "runtime error: failed to create webview: WebView2 error: WindowsError(Error { code: HRESULT(0x80010108), message: \"The object invoked has disconnected from its clients.\" })";
        assert!(lost_webview(real));
        // A dev build whose runtime folder was taken away.
        assert!(lost_webview("runtime error: failed to create webview: WebView2 error: WindowsError(Error { code: HRESULT(0x80070002), message: \"The system cannot find the file specified.\" })"));
        assert!(!lost_webview("runtime error: a window with label `overlay` already exists"));
    }

    #[test]
    fn marker_round_trip() {
        assert_eq!(decode(&encode(1_764_300_000, true)), Some((1_764_300_000, true)));
        assert_eq!(decode(&encode(5, false)), Some((5, false)));
        assert_eq!(decode("junk"), None);
    }

    #[test]
    fn restarts_at_most_every_half_hour() {
        assert!(may_restart(None, 1000));
        assert!(!may_restart(Some(1000), 1000 + MIN_GAP_SECS - 1));
        assert!(may_restart(Some(1000), 1000 + MIN_GAP_SECS));
    }
}

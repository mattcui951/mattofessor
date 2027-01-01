//! User settings (%APPDATA%\Mattofessor\settings.json).

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// "auto" (League client's language) or a language id (`lang`).
    pub language: String,
    /// Show / hide the in-game scouting panel. Only registered while a game runs.
    pub hotkey_overlay: String,
    /// Show / hide the enemy summoner spell timers.
    pub hotkey_spells: String,
    /// Bring the app forward on the Live page when champ select starts.
    pub open_in_champ_select: bool,
    /// Show the scouting panel by itself while the game loads; it hides when the match starts.
    pub show_during_loading: bool,
    /// Show the spell timers when a match starts (they can still be toggled with the hotkey).
    pub spells_on_start: bool,
    pub auto_import_runes: bool,
    pub auto_import_items: bool,
    pub start_with_windows: bool,
    /// Look for new versions in the background (updates are only offered, never forced).
    pub check_updates: bool,
    /// Last spell timer position (physical pixels), if the user moved it.
    pub spells_pos: Option<(i32, i32)>,
    /// Active theme id (built-in or one of `custom_themes`).
    pub theme: String,
    /// The user's own themes. Their shape belongs to the UI (src/lib/themes.ts).
    pub custom_themes: Vec<serde_json::Value>,
    /// The main window's zoom, 0.5-2.0; the small in-game windows follow it within 0.8-1.4.
    pub ui_scale: f64,
    /// Hextech ARAM statistics bracket: "all", "casual", "mid" or "high" (top 5%).
    pub aram_bracket: String,
    /// Save augment card samples during Hextech ARAM games (for building the augment reader).
    pub capture_augments: bool,
    /// Show your champion's win rate above the augment cards in Hextech ARAM.
    pub card_reader: bool,
    /// What an opened game in the match history lists per player: "overview" (items, CS, gold)
    /// or "combat" (damage dealt, taken, mitigated and healing).
    pub match_view: String,
    /// Text size of the match history and live match pages: "small", "medium", "large" or "xlarge".
    pub match_text: String,
    /// Density of those pages: "compact", "detailed" or "spacious".
    pub match_density: String,
    /// The in-game panel's size: "small", "medium", "regular", "large" or "xlarge" (as wide as
    /// the game). Text and everything else scale together.
    pub overlay_size: String,
    /// Shows the Hextech ARAM build editor on the Builds page.
    pub admin: bool,
    /// Opacity of the in-game windows' backgrounds, 0.3-1; 0 uses the theme's own.
    pub overlay_opacity: f64,
    /// The spell timers stay where they are (no dragging by their header).
    pub lock_spells: bool,
    /// While Tab is held in a game, show each team's item value and the gap at the top.
    pub gold_diff: bool,
    /// Show the pinned TFT comp card when a TFT game starts (it can still be toggled with the
    /// panel hotkey). Only a comp pinned before the game ever shows.
    pub tft_card_on_start: bool,
    /// Last TFT comp card position (physical pixels), if the user moved it.
    pub tft_card_pos: Option<(i32, i32)>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            language: "auto".into(),
            hotkey_overlay: "Ctrl+Shift+M".into(),
            hotkey_spells: "Ctrl+Shift+N".into(),
            open_in_champ_select: true,
            show_during_loading: true,
            spells_on_start: false,
            auto_import_runes: false,
            auto_import_items: false,
            start_with_windows: true,
            check_updates: true,
            spells_pos: None,
            theme: "graphite".into(),
            custom_themes: Vec::new(),
            ui_scale: 1.0,
            aram_bracket: "all".into(),
            capture_augments: false,
            card_reader: true,
            match_view: "overview".into(),
            match_text: "medium".into(),
            match_density: "detailed".into(),
            overlay_size: "regular".into(),
            admin: false,
            overlay_opacity: 0.0,
            lock_spells: false,
            gold_diff: true,
            tft_card_on_start: true,
            tft_card_pos: None,
        }
    }
}

impl Settings {
    pub fn path() -> std::path::PathBuf {
        crate::paths::config_dir().join("settings.json")
    }

    pub fn load() -> Self {
        std::fs::read_to_string(Self::path()).ok().and_then(|t| Self::parse(&t)).unwrap_or_default()
    }

    /// The file's text as settings. A byte order mark (some editors add one) would otherwise
    /// make it unreadable and reset every setting.
    fn parse(text: &str) -> Option<Self> {
        serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()
    }

    pub fn save(&self) -> anyhow::Result<()> {
        let path = Self::path();
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_string_pretty(self)?)?;
        std::fs::rename(tmp, path)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_file_with_a_byte_order_mark() {
        let s = Settings::parse("\u{feff}{\"language\":\"zh\",\"admin\":true}").expect("readable");
        assert!(s.admin);
        assert_eq!(s.language, "zh");
        assert!(Settings::parse("not json").is_none());
    }

    #[test]
    fn ignores_obsolete_match_settings_without_resetting_preferences() {
        for value in [serde_json::json!("all"), serde_json::json!("hextech"), serde_json::json!(true)] {
            let old = serde_json::json!({"autoAccept": value, "language": "fr", "autoImportItems": true});
            let s = Settings::parse(&old.to_string()).unwrap();
            assert_eq!(s.language, "fr");
            assert!(s.auto_import_items);
            assert!(serde_json::to_value(s).unwrap().get("autoAccept").is_none());
        }
    }

    #[test]
    fn missing_fields_take_defaults() {
        let s: Settings = serde_json::from_str(r#"{"language":"zh"}"#).unwrap();
        assert_eq!(s.language, "zh");
        assert_eq!(s.hotkey_overlay, "Ctrl+Shift+M");
        assert!(s.open_in_champ_select);
        assert_eq!(s.theme, "graphite");
        assert_eq!(s.ui_scale, 1.0);
        assert_eq!(s.match_view, "overview");
        assert_eq!((s.match_text.as_str(), s.match_density.as_str()), ("medium", "detailed"));
        assert_eq!(s.overlay_size, "regular");
        assert!(s.gold_diff && !s.lock_spells);
        assert!(s.tft_card_on_start && s.tft_card_pos.is_none());
        assert_eq!(s.overlay_opacity, 0.0, "the theme's opacity");
    }
}

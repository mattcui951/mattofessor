//! The pinned TFT comp card: a static reference the player chose before the game.
//!
//! Riot's Teamfight Tactics policy allows a fixed reference and forbids anything that reads or
//! reacts to the game. So this module never looks at the game: the pin is stored by the main
//! window, copied once when a TFT game starts (the game's snapshot) and dropped when it ends.
//! Pure functions here, so the rules are unit tested; the windows are `core.rs`.

use crate::hotkeys::Action;
use crate::store::Store;
use serde_json::Value;

/// Store key of the pin (the comp the player chose, for their next games).
pub const PIN_KEY: &str = "tft_pin";
/// The biggest pin kept (serialized). A real one is about 20 KB.
pub const MAX_PIN_BYTES: usize = 64 * 1024;

/// A pin the store may keep: an object of format 1 within the size limit.
pub fn validate_pin(pin: &Value) -> Result<(), String> {
    if !pin.is_object() {
        return Err("a pin is an object".into());
    }
    if pin.get("v").and_then(Value::as_i64) != Some(1) {
        return Err("unknown pin version".into());
    }
    let size = serde_json::to_string(pin).map(|s| s.len()).unwrap_or(usize::MAX);
    if size > MAX_PIN_BYTES {
        return Err(format!("the pin is too big ({size} bytes)"));
    }
    Ok(())
}

/// The stored pin, if there is a readable one.
pub fn pin_get(store: &Store) -> Option<Value> {
    let v: Value = serde_json::from_str(&store.kv_get(PIN_KEY)?).ok()?;
    validate_pin(&v).ok().map(|_| v)
}

/// Stores a pin, or removes it (an empty value). Does not touch a running game's snapshot.
pub fn pin_set(store: &Store, pin: Option<&Value>) -> Result<(), String> {
    let text = match pin {
        Some(p) => {
            validate_pin(p)?;
            p.to_string()
        }
        None => String::new(),
    };
    store.kv_set(PIN_KEY, &text).map_err(|e| format!("{e:#}"))
}

/// A TFT game started: the game's snapshot is a copy of the pin at this moment (later changes of
/// the pin apply to the next game). A League game has none. Returns whether there is a card.
pub fn start_game(slot: &mut Option<Value>, tft: bool, pin: Option<Value>) -> bool {
    *slot = if tft { pin } else { None };
    slot.is_some()
}

/// The game is over: the snapshot goes.
pub fn end_game(slot: &mut Option<Value>) {
    *slot = None;
}

/// What a hotkey does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Route {
    /// The League scouting panel.
    Panel,
    /// The enemy spell timers.
    Spells,
    /// The pinned comp card.
    Card,
    Nothing,
}

/// Where a hotkey goes. `card` is whether a TFT game with a snapshot is running (the only time
/// the card exists); `in_game` is whether a game (any mode) is running.
pub fn route(action: Action, card: bool, in_game: bool) -> Route {
    match action {
        Action::Overlay if card => Route::Card,
        Action::Overlay => Route::Panel,
        // Spell timers are for a League game in progress; never in TFT.
        Action::Spells if card => Route::Nothing,
        Action::Spells if in_game => Route::Spells,
        Action::Spells => Route::Nothing,
    }
}

/// The keys a hotkey registration holds: in a TFT game only the card's, otherwise both.
pub fn bindings(card: bool, overlay: String, spells: String) -> Vec<(String, Action)> {
    let mut v = vec![(overlay, Action::Overlay)];
    if !card {
        v.push((spells, Action::Spells));
    }
    v
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn pin(name: &str) -> Value {
        json!({ "v": 1, "name": name, "board": [] })
    }

    #[test]
    fn pin_is_validated() {
        assert!(validate_pin(&pin("A")).is_ok());
        assert!(validate_pin(&json!([1])).is_err());
        assert!(validate_pin(&json!({ "v": 2 })).is_err());
        assert!(validate_pin(&json!({ "name": "no version" })).is_err());
        let big = json!({ "v": 1, "pad": "x".repeat(MAX_PIN_BYTES) });
        assert!(validate_pin(&big).is_err(), "over 64 KB");
    }

    #[test]
    fn pin_is_stored_and_removed() {
        let st = Store::open_memory().unwrap();
        assert_eq!(pin_get(&st), None);
        pin_set(&st, Some(&pin("A"))).unwrap();
        assert_eq!(pin_get(&st), Some(pin("A")));
        assert!(pin_set(&st, Some(&json!({ "v": 9 }))).is_err());
        assert_eq!(pin_get(&st), Some(pin("A")), "a refused pin changes nothing");
        pin_set(&st, None).unwrap();
        assert_eq!(pin_get(&st), None);
    }

    #[test]
    fn snapshot_is_taken_at_game_start_and_never_follows_the_pin() {
        let st = Store::open_memory().unwrap();
        pin_set(&st, Some(&pin("A"))).unwrap();
        let mut slot = None;
        assert!(start_game(&mut slot, true, pin_get(&st)));
        assert_eq!(slot, Some(pin("A")));
        // Pinning another comp (or removing the pin) during the game only changes the stored pin.
        pin_set(&st, Some(&pin("B"))).unwrap();
        assert_eq!(slot, Some(pin("A")));
        pin_set(&st, None).unwrap();
        assert_eq!(slot, Some(pin("A")));
        // The game ends: gone. The next game takes whatever is pinned then.
        end_game(&mut slot);
        assert_eq!(slot, None);
        pin_set(&st, Some(&pin("C"))).unwrap();
        assert!(start_game(&mut slot, true, pin_get(&st)));
        assert_eq!(slot, Some(pin("C")));
    }

    #[test]
    fn no_card_without_a_pin_or_in_a_league_game() {
        let mut slot = Some(pin("old"));
        assert!(!start_game(&mut slot, true, None), "TFT game, nothing pinned");
        assert_eq!(slot, None);
        assert!(!start_game(&mut slot, false, Some(pin("A"))), "a League game never gets a card");
        assert_eq!(slot, None);
    }

    #[test]
    fn hotkeys_go_to_the_card_in_a_tft_game_and_league_is_unchanged() {
        // TFT game with a snapshot: the panel key shows the card, the spells key does nothing.
        assert_eq!(route(Action::Overlay, true, true), Route::Card);
        assert_eq!(route(Action::Spells, true, true), Route::Nothing);
        // League: the panel anywhere from champ select, the spell timers only in a game.
        assert_eq!(route(Action::Overlay, false, false), Route::Panel);
        assert_eq!(route(Action::Overlay, false, true), Route::Panel);
        assert_eq!(route(Action::Spells, false, true), Route::Spells);
        assert_eq!(route(Action::Spells, false, false), Route::Nothing);
    }

    #[test]
    fn a_tft_game_registers_only_the_card_key() {
        let keys = |card| bindings(card, "O".into(), "S".into()).into_iter().map(|(_, a)| a).collect::<Vec<_>>();
        assert_eq!(keys(true), vec![Action::Overlay]);
        assert_eq!(keys(false), vec![Action::Overlay, Action::Spells]);
    }
}

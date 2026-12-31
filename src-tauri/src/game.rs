//! Follows the League client's game flow once a second and keeps the live scouting state:
//! champ select (your team), then in game (everyone), with each player's card and tags.
//!
//! Phases (from `/lol-gameflow/v1/gameflow-phase`): None, Lobby, Matchmaking, ReadyCheck,
//! ChampSelect, GameStart, InProgress, Reconnect, WaitingForStats, PreEndOfGame, EndOfGame.

use crate::analysis::{self, Context, PlayerCard, Tag};
use crate::core::Core;
use crate::lcu;
use crate::players::{self, Inputs};
use crate::{builds, dd, live, os};
use parking_lot::Mutex;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::Emitter;

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveState {
    /// Client game flow phase; "" when the client is not running.
    pub phase: String,
    pub connected: bool,
    pub queue_id: i32,
    pub mode: String,
    pub map_id: i32,
    /// Teams of the current (or last) game; your team first.
    pub teams: Vec<LiveTeam>,
    /// Champions on the ARAM bench during champ select.
    pub bench: Vec<i32>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveTeam {
    pub id: i32,
    pub ally: bool,
    pub players: Vec<Slot>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Slot {
    pub puuid: String,
    pub champion_id: i32,
    pub position: String,
    pub spells: [i32; 2],
    pub me: bool,
    /// Riot ID when known.
    pub name: String,
    /// "loading" | "ready" | "error" | "hidden" (name hidden by the client in champ select)
    /// | "private" (the player hides their profile: streamer mode)
    pub status: String,
    pub error: Option<String>,
    pub card: Option<PlayerCard>,
}

#[derive(Clone, Debug, Default)]
struct Entry {
    puuid: String,
    champion_id: i32,
    position: String,
    spells: [i32; 2],
    team_id: i32,
    me: bool,
    name: String,
}

#[derive(Clone, Debug, Default)]
struct Roster {
    queue_id: i32,
    mode: String,
    map_id: i32,
    entries: Vec<Entry>,
    bench: Vec<i32>,
}

enum Fetch {
    Loading,
    Ready(Arc<Inputs>, Instant),
    Failed(String, Instant),
}

/// Player data for the current game, by puuid. Kept 10 minutes so champ select lookups carry
/// into the game.
static FETCHES: Mutex<Option<HashMap<String, Fetch>>> = Mutex::new(None);

fn with_fetches<R>(f: impl FnOnce(&mut HashMap<String, Fetch>) -> R) -> R {
    f(FETCHES.lock().get_or_insert_with(HashMap::new))
}

/// Set by "Clear saved player data"; the watcher drops what it holds on its next tick.
static FORGET: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn forget_players() {
    FORGET.store(true, Ordering::Relaxed);
}

impl Watch {
    /// Drops the players kept in memory, except those of a champ select or game in progress.
    fn forget(&mut self, phase: &str) {
        if phase != "ChampSelect" && !in_game_phase(phase) {
            self.roster.entries.clear();
            self.resolved.clear();
            self.last_game = None;
        }
        with_fetches(|m| m.retain(|puuid, _| self.roster.entries.iter().any(|e| &e.puuid == puuid)));
    }
}

fn i(v: &Value, k: &str) -> i32 {
    v.get(k).and_then(Value::as_i64).unwrap_or(0) as i32
}

fn s(v: &Value, k: &str) -> String {
    v.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}

fn riot_id(v: &Value) -> String {
    let (n, t) = (s(v, "gameName"), s(v, "tagLine"));
    if n.is_empty() {
        String::new()
    } else if t.is_empty() {
        n
    } else {
        format!("{n}#{t}")
    }
}

fn queue_of(session: &Value) -> (i32, String, i32) {
    let q = session.pointer("/gameData/queue").cloned().unwrap_or(Value::Null);
    let map = session.pointer("/map/id").and_then(Value::as_i64).map(|m| m as i32).unwrap_or_else(|| i(&q, "mapId"));
    (i(&q, "id"), s(&q, "gameMode"), map)
}

/// Whether the League features (player lookups, scouting, the in-game panel and hotkeys, the card
/// reader, the gold strip, build imports) may run for a game of this mode. Riot's Teamfight
/// Tactics policy forbids scouting, so a TFT game ("TFT" in the client's gameflow session) gets
/// none of them: only its mode and phase are shown.
pub fn league_features(mode: &str) -> bool {
    !mode.eq_ignore_ascii_case("TFT")
}

/// Your team (and the other team's champions) from `/lol-champ-select/v1/session`.
fn roster_from_champ_select(cs: &Value, me: &str) -> Vec<Entry> {
    let local = cs.get("localPlayerCellId").and_then(Value::as_i64).unwrap_or(-1);
    let mut out = Vec::new();
    for (key, mine) in [("myTeam", true), ("theirTeam", false)] {
        for p in cs.get(key).and_then(Value::as_array).cloned().unwrap_or_default() {
            let champ = match i(&p, "championId") {
                0 => i(&p, "championPickIntent"),
                c => c,
            };
            let team = match i(&p, "team") {
                2 => 200,
                1 => 100,
                _ if mine => 100,
                _ => 200,
            };
            let puuid = s(&p, "puuid");
            out.push(Entry {
                me: (mine && p.get("cellId").and_then(Value::as_i64) == Some(local)) || (!me.is_empty() && puuid == me),
                puuid,
                champion_id: champ,
                position: s(&p, "assignedPosition"),
                spells: [i(&p, "spell1Id"), i(&p, "spell2Id")],
                team_id: team,
                name: riot_id(&p),
            });
        }
    }
    out
}

/// Everyone in the game from `/lol-gameflow/v1/session`.
fn roster_from_session(session: &Value, me: &str) -> Vec<Entry> {
    let mut out = session_entries(session, me);
    // The Practice Tool's session keeps the teams of an earlier game; only your own pick is real.
    if queue_of(session).1 == "PRACTICETOOL" {
        let picks = session.pointer("/gameData/playerChampionSelections").and_then(Value::as_array).cloned().unwrap_or_default();
        out.retain(|e| e.me || picks.iter().any(|x| !e.puuid.is_empty() && s(x, "puuid") == e.puuid));
    }
    out
}

fn session_entries(session: &Value, me: &str) -> Vec<Entry> {
    let gd = session.get("gameData").cloned().unwrap_or(Value::Null);
    let selections: Vec<Value> = gd.get("playerChampionSelections").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut out = Vec::new();
    for (key, team) in [("teamOne", 100), ("teamTwo", 200)] {
        for p in gd.get(key).and_then(Value::as_array).cloned().unwrap_or_default() {
            let puuid = s(&p, "puuid");
            let champ = i(&p, "championId");
            let sel = selections.iter().find(|x| (!puuid.is_empty() && s(x, "puuid") == puuid) || (champ > 0 && i(x, "championId") == champ));
            out.push(Entry {
                me: !me.is_empty() && puuid == me,
                puuid,
                champion_id: champ,
                position: s(&p, "selectedPosition"),
                spells: sel.map(|x| [i(x, "spell1Id"), i(x, "spell2Id")]).unwrap_or([0, 0]),
                team_id: team,
                name: riot_id(&p),
            });
        }
    }
    out
}

/// Champions by Data Dragon key, for matching the game's players. The game does not always
/// write a key the way Data Dragon does ("FiddleSticks"), so the lookup ignores case.
#[derive(Default)]
struct Champs {
    /// Lower-case key -> id.
    ids: HashMap<String, i32>,
    /// Id -> key as Data Dragon writes it.
    keys: HashMap<i32, String>,
    /// Lower-case summoner spell key ("summonerflash") -> id.
    spells: HashMap<String, i32>,
}

impl Champs {
    fn new(list: impl IntoIterator<Item = (i32, String)>) -> Self {
        let keys: HashMap<i32, String> = list.into_iter().collect();
        Champs { ids: keys.iter().map(|(id, key)| (key.to_ascii_lowercase(), *id)).collect(), keys, spells: HashMap::new() }
    }

    fn with_spells(mut self, list: impl IntoIterator<Item = (i32, String)>) -> Self {
        self.spells = list.into_iter().map(|(id, key)| (key.to_ascii_lowercase(), id)).collect();
        self
    }

    /// 0 when the name is not a champion's.
    fn id(&self, key: &str) -> i32 {
        self.ids.get(&key.to_ascii_lowercase()).copied().unwrap_or(0)
    }

    /// The game's spell keys as ids (0 when not known).
    fn spell_ids(&self, keys: &[String]) -> [i32; 2] {
        let id = |n: usize| keys.get(n).and_then(|k| self.spells.get(&k.to_ascii_lowercase())).copied().unwrap_or(0);
        [id(0), id(1)]
    }

    async fn load() -> Self {
        match dd::get("en").await {
            Ok(d) => Self::new(d.champions.iter().map(|(id, c)| (*id, c.key.clone()))).with_spells(d.spells.iter().map(|(id, s)| (*id, s.key.clone()))),
            Err(e) => {
                log::warn!("champion ids: {e:#}");
                Self::default()
            }
        }
    }
}

/// Brings the client's session and the game's own player list together.
///
/// Each player the game reports is matched to a session player: by Riot ID, as you, by champion
/// on the same side, or as the one player left over on a side. Session players nobody matches
/// are dropped (the session can hold players from an earlier game), but only on a side where
/// every game player found theirs: a champion name that is not understood must never cost a
/// real player their place. The game's champion names are rewritten to Data Dragon's spelling,
/// taking the session's champion where the name itself did not tell.
///
/// Without champion data (static data not loaded) nothing changes.
fn settle(entries: Vec<Entry>, game: &mut live::InGame, champs: &Champs) -> Vec<Entry> {
    if game.players.is_empty() || champs.ids.is_empty() {
        return entries;
    }
    let side = |p: &live::LivePlayer| if p.team == "ORDER" { 100 } else { 200 };
    let mut keep = vec![false; entries.len()];
    // For each game player, their session player.
    let mut found: Vec<Option<usize>> = vec![None; game.players.len()];
    for (n, p) in game.players.iter().enumerate() {
        let (team, champ) = (side(p), champs.id(&p.champion));
        let by_name = entries.iter().enumerate().position(|(i, e)| !keep[i] && !e.name.is_empty() && e.name.eq_ignore_ascii_case(&p.riot_id));
        let by_me = || entries.iter().enumerate().position(|(i, e)| !keep[i] && p.me && e.me);
        let by_champ = || entries.iter().enumerate().position(|(i, e)| !keep[i] && champ > 0 && e.champion_id == champ && e.team_id == team);
        if let Some(i) = by_name.or_else(by_me).or_else(by_champ) {
            keep[i] = true;
            found[n] = Some(i);
        }
    }
    // Game players the session does not list (a player in streamer mode is left out of it).
    let mut missing: Vec<usize> = Vec::new();
    for team in [100, 200] {
        let players: Vec<usize> = (0..found.len()).filter(|n| found[*n].is_none() && side(&game.players[*n]) == team).collect();
        let left: Vec<usize> = (0..entries.len()).filter(|i| !keep[*i] && entries[*i].team_id == team).collect();
        match (players.as_slice(), left.as_slice()) {
            // Everyone the game has on this side is matched: what is left is not in this game.
            ([], _) => {}
            // Every session player on this side is taken: the rest are not in the session.
            (_, []) => missing.extend(players),
            ([n], [i]) => {
                keep[*i] = true;
                found[*n] = Some(*i);
            }
            // Which is whose cannot be told, so nobody goes.
            _ => left.iter().for_each(|i| keep[*i] = true),
        }
    }
    for (n, p) in game.players.iter_mut().enumerate() {
        let id = match champs.id(&p.champion) {
            0 => found[n].map(|i| entries[i].champion_id).unwrap_or(0),
            id => id,
        };
        if let Some(key) = champs.keys.get(&id) {
            p.champion.clone_from(key);
        }
    }
    // A missing player gets a row of their own (no puuid: nothing to look up), after the player
    // the game lists before them on their side, so the two teams still line up lane by lane.
    let mut after: HashMap<usize, Vec<Entry>> = HashMap::new();
    let mut first: HashMap<i32, Vec<Entry>> = HashMap::new();
    for n in missing {
        let p = &game.players[n];
        let entry = Entry {
            puuid: String::new(),
            champion_id: champs.id(&p.champion),
            position: String::new(),
            spells: champs.spell_ids(&p.spells),
            team_id: side(p),
            me: p.me,
            name: if p.riot_id.contains('#') { p.riot_id.clone() } else { String::new() },
        };
        let before = (0..n).rev().filter(|m| side(&game.players[*m]) == entry.team_id).find_map(|m| found[m]);
        match before {
            Some(i) => after.entry(i).or_default().push(entry),
            None => first.entry(entry.team_id).or_default().push(entry),
        }
    }
    let mut out = Vec::new();
    for (i, (e, keep)) in entries.into_iter().zip(keep).enumerate() {
        if !keep {
            continue;
        }
        if let Some(lead) = first.remove(&e.team_id) {
            out.extend(lead);
        }
        out.push(e);
        out.extend(after.remove(&i).unwrap_or_default());
    }
    for team in [100, 200] {
        out.extend(first.remove(&team).unwrap_or_default());
    }
    out
}

fn start_fetches(entries: &[Entry]) {
    let lcu = match lcu::current() {
        Some(l) => l,
        None => return,
    };
    for e in entries.iter().filter(|e| !e.puuid.is_empty()) {
        let stale = with_fetches(|m| match m.get(&e.puuid) {
            None => true,
            Some(Fetch::Loading) => false,
            Some(Fetch::Ready(_, at)) => at.elapsed() > Duration::from_secs(600),
            Some(Fetch::Failed(_, at)) => at.elapsed() > Duration::from_secs(20),
        });
        if !stale {
            continue;
        }
        with_fetches(|m| m.insert(e.puuid.clone(), Fetch::Loading));
        let (lcu, puuid) = (lcu.clone(), e.puuid.clone());
        tauri::async_runtime::spawn(async move {
            let started = Instant::now();
            let quick = match players::inputs_quick(&lcu, &puuid).await {
                Ok(q) => q,
                Err(e) => {
                    log::warn!("scouting {puuid}: {e:#}");
                    with_fetches(|m| m.insert(puuid, Fetch::Failed(format!("{e:#}"), Instant::now())));
                    return;
                }
            };
            with_fetches(|m| m.insert(puuid.clone(), Fetch::Ready(Arc::new(quick.clone()), Instant::now())));
            let history = players::history(&lcu, &puuid).await;
            let answered = matches!(history, Ok((_, true)));
            log::info!("scouted {puuid} in {:.1}s{}", started.elapsed().as_secs_f32(), if answered { "" } else { " (history failed)" });
            let full = Inputs { history: history.map(|(rows, _)| rows).unwrap_or(quick.history.clone()), fresh: true, history_ok: answered, ..quick };
            with_fetches(|m| m.insert(puuid, Fetch::Ready(Arc::new(full), Instant::now())));
        });
    }
}

fn build_state(phase: &str, connected: bool, roster: &Roster) -> LiveState {
    if !league_features(&roster.mode) {
        // A TFT game: the phase and mode only, no teams (so nothing is looked up or shown).
        return LiveState { phase: phase.into(), connected, queue_id: roster.queue_id, mode: roster.mode.clone(), map_id: roster.map_id, teams: Vec::new(), bench: Vec::new() };
    }
    let now = players::now_ms();
    let classes = crate::dd::classes();
    let my_team = roster.entries.iter().find(|e| e.me).map(|e| e.team_id).unwrap_or(100);
    let mut team_ids: Vec<i32> = roster.entries.iter().map(|e| e.team_id).collect();
    team_ids.sort();
    team_ids.dedup();
    team_ids.sort_by_key(|t| (*t != my_team, *t));
    let matchmade = roster.queue_id > 0;
    let mut teams = Vec::new();
    for tid in team_ids {
        let entries: Vec<&Entry> = roster.entries.iter().filter(|e| e.team_id == tid).collect();
        let mut ready: Vec<(String, i32, Vec<crate::model::GameRow>)> = Vec::new();
        let mut slots: Vec<Slot> = entries
            .iter()
            .map(|e| {
                let mut slot = Slot {
                    puuid: e.puuid.clone(),
                    champion_id: e.champion_id,
                    position: e.position.clone(),
                    spells: e.spells,
                    me: e.me,
                    name: e.name.clone(),
                    status: "loading".into(),
                    ..Default::default()
                };
                if e.puuid.is_empty() {
                    // The other team in champ select: the client hides every name there. Anyone
                    // else without a puuid hides their profile (streamer mode).
                    slot.status = if phase == "ChampSelect" && tid != my_team { "hidden" } else { "private" }.into();
                    return slot;
                }
                with_fetches(|m| match m.get(&e.puuid) {
                    Some(Fetch::Ready(inp, _)) => {
                        let ctx = Context {
                            champion_id: Some(e.champion_id).filter(|c| *c > 0),
                            position: Some(e.position.clone()).filter(|p| !p.is_empty()),
                            mode: Some(roster.mode.clone()).filter(|m| !m.is_empty()),
                            now_ms: now,
                            classes: classes.clone(),
                        };
                        let card = inp.card(&ctx);
                        if slot.name.is_empty() {
                            slot.name = format!("{}#{}", card.summoner.game_name, card.summoner.tag_line);
                        }
                        slot.card = Some(card);
                        slot.status = "ready".into();
                        ready.push((e.puuid.clone(), e.team_id, inp.history.clone()));
                    }
                    Some(Fetch::Failed(err, _)) => {
                        slot.status = "error".into();
                        slot.error = Some(err.clone());
                    }
                    _ => {}
                });
                slot
            })
            .collect();
        if matchmade {
            let groups = analysis::premade_groups(&ready);
            for slot in &mut slots {
                if let (Some(g), Some(card)) = (groups.get(&slot.puuid), slot.card.as_mut()) {
                    card.tags.insert(0, Tag { key: "premade".into(), tone: "duo".into(), arg: Some(json!(g)) });
                }
            }
        }
        teams.push(LiveTeam { id: tid, ally: tid == my_team, players: slots });
    }
    LiveState { phase: phase.into(), connected, queue_id: roster.queue_id, mode: roster.mode.clone(), map_id: roster.map_id, teams, bench: roster.bench.clone() }
}

#[derive(Default)]
struct Watch {
    phase: String,
    connected: bool,
    /// The client connected to (`lcu::generation`).
    client: u64,
    roster: Roster,
    last_emit: String,
    last_session_fetch: Option<Instant>,
    /// Last attempt to learn the signed-in account (a client still starting up does not answer).
    me_tried: Option<Instant>,
    loading_handled: bool,
    spells_started: bool,
    imported_for: Option<i32>,
    /// Riot ID -> puuid, for games where the client's session lists no puuids.
    resolved: HashMap<String, String>,
    /// The game's own player list, last time it answered (this match).
    last_game: Option<live::InGame>,
    /// This match's game id, from the client's session (`follow_finished_game` looks for it).
    game_id: Option<u64>,
    champs: Champs,
    /// Whether this phase's game is Teamfight Tactics, from the client's session; none until the
    /// session has been read (League features wait for it in champ select and in game).
    tft: Option<bool>,
    /// This TFT game's pinned comp card was fixed (`Core::tft_game_started`); once per game.
    tft_card_started: bool,
    /// When it started, and whether the card was shown by itself (or the setting says not to).
    tft_card_at: Option<Instant>,
    tft_card_shown: bool,
}

pub(crate) fn in_game_phase(p: &str) -> bool {
    matches!(p, "GameStart" | "InProgress" | "Reconnect")
}

/// Reads the game's mode from the client's session. A TFT game keeps only its queue, mode and map
/// in the roster (no players).
async fn learn_mode(w: &mut Watch, lcu: &lcu::Lcu) {
    if let Ok(Some(gs)) = lcu.get_opt("/lol-gameflow/v1/session").await {
        let (queue_id, mode, map_id) = queue_of(&gs);
        let tft = !league_features(&mode);
        w.tft = Some(tft);
        if tft {
            log::info!("TFT game (queue {queue_id}): League features are off");
            w.roster = Roster { queue_id, mode, map_id, ..Default::default() };
        }
    }
}

/// Ask the client who is signed in. Remembered as the last account, so the saved profile shows
/// at the next start before the client is up.
async fn learn_me(core: &Core, lcu: &lcu::Lcu) -> bool {
    match players::me(lcu).await {
        Ok(me) => {
            log::info!("signed in as {}#{}", me.game_name, me.tag_line);
            let _ = crate::store::get().kv_set("last_me", &me.puuid);
            *core.me.write() = Some(me);
            true
        }
        Err(e) => {
            log::warn!("current summoner: {e:#}");
            false
        }
    }
}

fn emit_connection(core: &Core, connected: bool) {
    let me = if connected { json!(*core.me.read()) } else { Value::Null };
    let _ = core.app.emit("connection", json!({ "connected": connected, "me": me, "language": core.language() }));
}

async fn on_connected(core: &Core, w: &mut Watch) {
    let Some(lcu) = lcu::current() else { return };
    crate::positions::load(&lcu).await;
    w.me_tried = Some(Instant::now());
    learn_me(core, &lcu).await;
    learn_locale(core, &lcu).await;
    emit_connection(core, true);
}

/// Ask the client for its language and region. A client still starting up refuses the call,
/// and without the language the card reader reads only English, so this is asked again until
/// it answers (with the signed-in account).
async fn learn_locale(core: &Core, lcu: &lcu::Lcu) -> bool {
    match lcu.get_value("/riotclient/region-locale").await {
        Ok(v) => {
            let locale = v.get("locale").and_then(Value::as_str).map(str::to_string);
            let Some(locale) = locale.filter(|l| !l.is_empty()) else { return false };
            log::info!("client language {locale}");
            *core.client_locale.write() = Some(locale);
            *core.client_region.write() = v.get("region").and_then(Value::as_str).map(str::to_string);
            crate::riot::check(core.region().as_deref()).await;
            true
        }
        Err(e) => {
            log::warn!("client language: {e:#}");
            false
        }
    }
}

/// The hotkeys work from champ select (the panel shows the picks there) to the end of the game.
fn keys_phase(p: &str) -> bool {
    p == "ChampSelect" || in_game_phase(p)
}

/// A stand-in game from the dev bridge is shown (debug builds): the watcher leaves it alone.
pub static DEMO: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Game time (s) from which the loading screen is over: the panel it opened closes then (in
/// Hextech ARAM the first augment cards come at once, and the reader waits for the panel).
const LOADING_DONE: f64 = 0.5;

fn on_phase_change(core: &Core, w: &mut Watch, old: &str, new: &str) {
    log::info!("phase {old} -> {new}");
    let league = w.tft != Some(true);
    if league && keys_phase(new) && !keys_phase(old) {
        core.register_hotkeys(true);
    }
    if !keys_phase(new) && keys_phase(old) {
        core.register_hotkeys(false);
        core.hide_overlay();
    }
    if new == "ChampSelect" {
        w.imported_for = None;
        w.roster = Roster::default();
        if league && core.settings().open_in_champ_select {
            core.show_main(Some("live"));
        }
    }
    if in_game_phase(new) && !in_game_phase(old) {
        w.loading_handled = false;
        if league {
            crate::cards::new_game();
            // Full screen hides every Mattofessor window: worth a line in a bug report.
            tauri::async_runtime::spawn(async {
                if let Some(m) = crate::display::window_mode().await {
                    log::info!("League window mode: {m}");
                }
            });
        }
        w.spells_started = false;
        w.last_session_fetch = None;
        w.last_game = None;
        w.game_id = None;
    }
    if !in_game_phase(new) && in_game_phase(old) {
        crate::capture::game_over();
        core.hide_overlay();
        core.hide_spells();
        core.tft_game_ended();
        w.tft_card_started = false;
        w.tft_card_shown = false;
        *core.ingame.lock() = None;
        // The panel was asked for but kept closed (Full screen): say why, now the game is over.
        if core.fullscreen_tried() {
            core.show_main(Some("live"));
        }
    }
    if new == "EndOfGame" && league {
        let _ = core.app.emit("profile-stale", ());
        // That refresh is usually too early: the client lists the game a few minutes later.
        if let Some(me) = core.me.read().as_ref().map(|m| m.puuid.clone()) {
            let (app, known) = (core.app.clone(), w.game_id.take());
            tauri::async_runtime::spawn(async move {
                match finished_game_id(known).await {
                    Some(id) => players::follow_finished_game(app, me, id).await,
                    None => log::warn!("finished game: no game id"),
                }
            });
        }
    }
}

/// The game that just ended: from its session while it ran, else what the client still says.
async fn finished_game_id(known: Option<u64>) -> Option<u64> {
    if known.is_some() {
        return known;
    }
    let lcu = lcu::current()?;
    for (path, field) in [("/lol-gameflow/v1/session", "/gameData/gameId"), ("/lol-end-of-game/v1/eog-stats-block", "/gameId")] {
        if let Ok(Some(v)) = lcu.get_opt(path).await {
            if let Some(id) = v.pointer(field).and_then(Value::as_u64).filter(|id| *id > 0) {
                return Some(id);
            }
        }
    }
    None
}

async fn auto_import(core: &Core, w: &mut Watch, cs: &Value) {
    let s = core.settings();
    if !(s.auto_import_runes || s.auto_import_items) {
        return;
    }
    if cs.pointer("/timer/phase").and_then(Value::as_str) != Some("FINALIZATION") {
        return;
    }
    let Some(me) = w.roster.entries.iter().find(|e| e.me) else { return };
    if me.champion_id <= 0 || w.imported_for == Some(me.champion_id) {
        return;
    }
    w.imported_for = Some(me.champion_id);
    let role = analysis_role(&me.position);
    // ARAM-family queues use ARAM builds; Hextech ARAM has no runes to import.
    let aram = matches!(w.roster.mode.as_str(), "ARAM" | "KIWI");
    let runes = s.auto_import_runes && w.roster.mode != "KIWI";
    if !(runes || s.auto_import_items) {
        return;
    }
    match builds::import(me.champion_id, role, if aram { "aram" } else { "rift" }, runes, s.auto_import_items).await {
        Ok(r) => {
            let what: Vec<String> = [r.rune_page, r.item_set].into_iter().flatten().collect();
            let what = what.join(" + ");
            core.toast(format!("[imported:{what}] Imported {what}"), "good");
        }
        Err(e) => core.toast(format!("{e:#}"), "error"),
    }
}

/// Whether to accept a ready check by itself: the setting ("off", "hextech", "all") and the queue's
/// game mode ("KIWI" is Hextech ARAM; "" when the client did not say).
pub fn should_accept(setting: &str, mode: &str) -> bool {
    match setting {
        "all" => true,
        "hextech" => mode == "KIWI",
        _ => false,
    }
}

/// The ready check (`/lol-matchmaking/v1/ready-check`) is open and not answered yet.
fn ready_check_open(rc: &Value) -> bool {
    rc.get("state").and_then(Value::as_str) == Some("InProgress") && rc.get("playerResponse").and_then(Value::as_str) == Some("None")
}

/// Accepts the ready check for the player when the setting says so (once per check: a declined
/// or accepted check is left alone).
async fn auto_accept(core: &Core, lcu: &lcu::Lcu) {
    let setting = core.settings().auto_accept;
    if setting == "off" {
        return;
    }
    let Ok(Some(rc)) = lcu.get_opt("/lol-matchmaking/v1/ready-check").await else { return };
    if !ready_check_open(&rc) {
        return;
    }
    let mode = match lcu.get_opt("/lol-gameflow/v1/session").await {
        Ok(Some(gs)) => queue_of(&gs).1,
        _ => String::new(),
    };
    if !should_accept(&setting, &mode) {
        return;
    }
    match lcu.post("/lol-matchmaking/v1/ready-check/accept", &json!({})).await {
        Ok(_) => log::info!("ready check accepted by itself ({setting}, mode {mode})"),
        Err(e) => log::warn!("accepting the ready check: {e:#}"),
    }
}

/// Client position name to the build role names.
pub fn analysis_role(position: &str) -> &'static str {
    match position.to_uppercase().as_str() {
        "TOP" => "top",
        "JUNGLE" => "jungle",
        "MIDDLE" | "MID" => "mid",
        "BOTTOM" => "adc",
        "UTILITY" => "support",
        _ => "",
    }
}

/// When the client's game session lists no puuids (or the client is closed), match players
/// by the Riot IDs the game reports.
async fn resolve_from_game(w: &mut Watch, game: &live::InGame) {
    let Some(lcu) = lcu::current() else { return };
    if w.roster.entries.iter().any(|e| !e.puuid.is_empty()) {
        return;
    }
    let mut entries = Vec::new();
    for p in &game.players {
        if !w.resolved.contains_key(&p.riot_id) && p.riot_id.contains('#') {
            if let Ok(puuid) = players::lookup(&lcu, &p.riot_id).await {
                w.resolved.insert(p.riot_id.clone(), puuid);
            }
        }
        entries.push(Entry {
            puuid: w.resolved.get(&p.riot_id).cloned().unwrap_or_default(),
            champion_id: 0,
            position: String::new(),
            spells: [0, 0],
            team_id: if p.team == "ORDER" { 100 } else { 200 },
            me: p.me,
            name: p.riot_id.clone(),
        });
    }
    if !entries.is_empty() {
        w.roster.entries = entries;
    }
}

async fn tick(core: &Arc<Core>, w: &mut Watch) {
    let connected = lcu::refresh();
    let client = lcu::generation();
    if connected && (!w.connected || client != w.client) {
        if w.connected {
            // A new client without a gap (e.g. signed in to another account): start over.
            log::info!("League client restarted");
            *core.me.write() = None;
        }
        w.client = client;
        on_connected(core, w).await;
    } else if !connected && w.connected {
        *core.me.write() = None;
        emit_connection(core, false);
    } else if connected
        && (core.me.read().is_none() || core.client_locale.read().is_none())
        && w.me_tried.is_none_or(|t| t.elapsed() > Duration::from_secs(5))
    {
        // The client was up before it could say who is signed in or its language: ask again.
        w.me_tried = Some(Instant::now());
        if let Some(lcu) = lcu::current() {
            let me = core.me.read().is_none() && learn_me(core, &lcu).await;
            let locale = core.client_locale.read().is_none() && learn_locale(core, &lcu).await;
            if me || locale {
                emit_connection(core, true);
            }
        }
    }
    w.connected = connected;

    let lcu = lcu::current();
    let mut phase = match &lcu {
        Some(l) => l.get_value("/lol-gameflow/v1/gameflow-phase").await.ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default(),
        None => String::new(),
    };
    let game_running = os::game_running();
    if phase.is_empty() && game_running {
        // Client closed during the game: the game itself still answers.
        phase = "InProgress".into();
    }
    if let Some(l) = &lcu {
        let relevant = phase == "ChampSelect" || in_game_phase(&phase);
        if phase != w.phase {
            // Each phase starts with the mode unknown; read it before anything else reacts.
            w.tft = None;
            learn_mode(w, l).await;
            if w.tft != Some(true) && !league_features(&w.roster.mode) {
                w.roster = Roster::default();
            }
        } else if w.tft.is_none() && relevant {
            learn_mode(w, l).await;
        }
    }
    if phase != w.phase {
        let old = std::mem::replace(&mut w.phase, phase.clone());
        on_phase_change(core, w, &old, &phase);
    }
    // A TFT game that is running: fix its pinned card now (the mode may be learned a moment after
    // the phase changed). A static reference only: nothing here reads the game itself.
    if w.tft == Some(true) && in_game_phase(&phase) && !w.tft_card_started {
        w.tft_card_started = true;
        w.tft_card_at = Some(Instant::now());
        w.tft_card_shown = !core.tft_game_started() || !core.tft_card_on_start();
    }
    // The card shows by itself once the game window is up (so it lands on the game), or after a
    // while without one.
    if w.tft_card_started && !w.tft_card_shown && in_game_phase(&phase) && (os::game_window().is_some() || w.tft_card_at.is_some_and(|t| t.elapsed() > Duration::from_secs(15))) {
        w.tft_card_shown = true;
        core.show_tft_card();
    }
    let me = core.me.read().as_ref().map(|m| m.puuid.clone()).unwrap_or_default();

    if phase == "ReadyCheck" {
        if let Some(l) = &lcu {
            auto_accept(core, l).await;
        }
    }
    // Wait for the game's mode before League features start (a TFT game gets none of them).
    let league = w.tft != Some(true);
    let hold = w.tft.is_none() && lcu.is_some() && (phase == "ChampSelect" || in_game_phase(&phase));
    if phase == "ChampSelect" && league && !hold {
        if let Some(l) = &lcu {
            if let Ok(Some(cs)) = l.get_opt("/lol-champ-select/v1/session").await {
                let (queue_id, mode, map_id) = match l.get_opt("/lol-gameflow/v1/session").await {
                    Ok(Some(gs)) => queue_of(&gs),
                    _ => (0, String::new(), 0),
                };
                let bench = cs.get("benchChampions").and_then(Value::as_array).map(|b| b.iter().filter_map(|c| c.get("championId")?.as_i64()).map(|c| c as i32).collect()).unwrap_or_default();
                w.roster = Roster { queue_id, mode, map_id, entries: roster_from_champ_select(&cs, &me), bench };
                auto_import(core, w, &cs).await;
            }
        }
    } else if in_game_phase(&phase) && !league {
        *core.ingame.lock() = None;
    } else if in_game_phase(&phase) && !hold {
        let due = w.last_session_fetch.is_none_or(|t| t.elapsed() > Duration::from_secs(5));
        if due {
            w.last_session_fetch = Some(Instant::now());
            if let Some(l) = &lcu {
                if let Ok(Some(gs)) = l.get_opt("/lol-gameflow/v1/session").await {
                    if let Some(id) = gs.pointer("/gameData/gameId").and_then(Value::as_u64).filter(|id| *id > 0) {
                        w.game_id = Some(id);
                    }
                    let entries = roster_from_session(&gs, &me);
                    let (queue_id, mode, map_id) = queue_of(&gs);
                    if !entries.is_empty() {
                        w.roster = Roster { queue_id, mode, map_id, entries, bench: Vec::new() };
                    }
                }
            }
        }
        let raw = live::fetch_raw().await;
        if let Some(r) = &raw {
            crate::capture::tick(core.settings().capture_augments, r);
        }
        let mut game = raw.as_ref().map(live::parse);
        if let Some(g) = &game {
            resolve_from_game(w, g).await;
            if w.roster.mode.is_empty() {
                w.roster.mode = g.mode.clone();
            }
        }
        // The session is read again every few seconds, so the game's list is applied every time,
        // from its last answer when it did not answer just now.
        let first_answer = w.last_game.is_none();
        if let Some(g) = game.as_mut().or(w.last_game.as_mut()) {
            if w.champs.ids.is_empty() {
                w.champs = Champs::load().await;
            }
            if first_answer && !w.champs.ids.is_empty() {
                for p in g.players.iter().filter(|p| w.champs.id(&p.champion) == 0) {
                    log::warn!("the game names a champion that is not known: {:?} ({})", p.champion, p.team);
                }
            }
            w.roster.entries = settle(std::mem::take(&mut w.roster.entries), g, &w.champs);
        }
        if game.is_some() {
            w.last_game.clone_from(&game);
        }
        // Loading screen: show the panel by itself until the match starts.
        let game_time = game.as_ref().map(|g| g.game_time).unwrap_or(0.0);
        let s = core.settings();
        if !w.loading_handled && os::game_window().is_some() {
            w.loading_handled = true;
            if s.show_during_loading && game_time < LOADING_DONE {
                core.overlay_auto.store(true, Ordering::Relaxed);
                core.show_overlay();
            }
        }
        if game_time >= LOADING_DONE {
            if core.overlay_auto.load(Ordering::Relaxed) {
                core.hide_overlay();
            }
            if s.spells_on_start && !w.spells_started {
                w.spells_started = true;
                core.show_spells();
            }
        }
        if let Some(g) = &game {
            let _ = core.app.emit("ingame", g);
        }
        *core.ingame.lock() = game;
    }

    if (phase == "ChampSelect" || in_game_phase(&phase)) && league && !hold {
        start_fetches(&w.roster.entries);
    }
    if FORGET.swap(false, Ordering::Relaxed) {
        w.forget(&phase);
    }
    let state = build_state(&phase, connected, &w.roster);
    let json = serde_json::to_string(&state).unwrap_or_default();
    // Debug builds: a stand-in game from the dev bridge (`/demo_game`) stays until a restart.
    if cfg!(debug_assertions) && DEMO.load(Ordering::Relaxed) {
        return;
    }
    if json != w.last_emit {
        w.last_emit = json;
        let _ = core.app.emit("live", &state);
        *core.live.lock() = state;
    }
}

pub fn spawn(core: Arc<Core>) {
    tauri::async_runtime::spawn(async move {
        let mut w = Watch::default();
        loop {
            let started = Instant::now();
            tick(&core, &mut w).await;
            let elapsed = started.elapsed();
            tokio::time::sleep(Duration::from_millis(1000).saturating_sub(elapsed).max(Duration::from_millis(200))).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auto_accept_follows_the_setting() {
        assert!(!should_accept("off", "KIWI"));
        assert!(should_accept("hextech", "KIWI"));
        assert!(!should_accept("hextech", "CLASSIC"));
        assert!(!should_accept("hextech", ""), "a queue the client did not name is not Hextech ARAM");
        assert!(should_accept("all", "CLASSIC") && should_accept("all", ""));
        assert!(!should_accept("something", "KIWI"), "an unknown setting is off");
        let rc = |state: &str, answer: &str| json!({"state": state, "playerResponse": answer});
        assert!(ready_check_open(&rc("InProgress", "None")));
        assert!(!ready_check_open(&rc("InProgress", "Accepted")), "already accepted");
        assert!(!ready_check_open(&rc("InProgress", "Declined")), "the player declined: left alone");
        assert!(!ready_check_open(&rc("Invalid", "None")));
    }

    #[test]
    fn forgetting_keeps_only_the_game_in_progress() {
        let entry = |p: &str| Entry { puuid: p.into(), champion_id: 0, position: String::new(), spells: [0, 0], team_id: 100, me: false, name: String::new() };
        let mut w = Watch { roster: Roster { entries: vec![entry("playing")], ..Default::default() }, ..Default::default() };
        w.resolved.insert("A#1".into(), "earlier".into());
        with_fetches(|m| {
            m.insert("playing".into(), Fetch::Loading);
            m.insert("earlier".into(), Fetch::Loading);
        });
        w.forget("InProgress");
        with_fetches(|m| assert!(m.contains_key("playing") && !m.contains_key("earlier")));
        assert_eq!((w.roster.entries.len(), w.resolved.len()), (1, 1));
        w.forget("Lobby");
        with_fetches(|m| assert!(!m.contains_key("playing")));
        assert_eq!((w.roster.entries.len(), w.resolved.len()), (0, 0));
    }

    #[test]
    fn champ_select_roster() {
        let cs = json!({
            "localPlayerCellId": 2,
            "myTeam": [
                {"cellId": 1, "puuid": "a", "championId": 0, "championPickIntent": 64, "assignedPosition": "jungle", "team": 1, "spell1Id": 4, "spell2Id": 11},
                {"cellId": 2, "puuid": "me", "championId": 103, "assignedPosition": "middle", "team": 1, "gameName": "Me", "tagLine": "NA1"}
            ],
            "theirTeam": [{"cellId": 6, "puuid": "", "championId": 0, "team": 2}]
        });
        let r = roster_from_champ_select(&cs, "me");
        assert_eq!(r.len(), 3);
        assert_eq!(r[0].champion_id, 64, "hover intent counts until locked");
        assert!(r[1].me && !r[0].me);
        assert_eq!(r[1].name, "Me#NA1");
        assert_eq!(r[2].team_id, 200);
        assert!(r[2].puuid.is_empty());
    }

    fn player(riot_id: &str, champion: &str, team: &str, me: bool) -> live::LivePlayer {
        live::LivePlayer { riot_id: riot_id.into(), champion: champion.into(), team: team.into(), me, ..Default::default() }
    }

    #[test]
    fn tft_game_gets_no_league_features() {
        let session = json!({
            "map": {"id": 22},
            "gameData": {
                "gameId": 7,
                "queue": {"id": 1100, "gameMode": "TFT", "mapId": 22},
                "teamOne": [{"puuid": "a", "championId": 0, "summonerName": "A"}],
                "teamTwo": [{"puuid": "b", "championId": 0, "summonerName": "B"}]
            }
        });
        let (q, mode, map) = queue_of(&session);
        assert_eq!((q, mode.as_str(), map), (1100, "TFT", 22));
        assert!(!league_features(&mode));
        assert!(!league_features("tft"));
        for m in ["CLASSIC", "ARAM", "KIWI", "PRACTICETOOL", ""] {
            assert!(league_features(m), "{m} keeps the League features");
        }
        // Even a roster that somehow holds players shows none: no teams, nothing to look up.
        let entries = roster_from_session(&session, "a");
        let st = build_state("InProgress", true, &Roster { queue_id: q, mode, map_id: map, entries, bench: vec![1] });
        assert_eq!((st.phase.as_str(), st.mode.as_str(), st.queue_id, st.map_id), ("InProgress", "TFT", 1100, 22));
        assert!(st.teams.is_empty() && st.bench.is_empty());
    }

    #[test]
    fn practice_tool_drops_stale_opponents() {
        // Recorded in the Practice Tool: you on Jax, five players left over from an earlier game.
        let gs = json!({
            "gameData": {
                "queue": {"id": 3140, "gameMode": "PRACTICETOOL", "mapId": 11},
                "teamOne": [{"puuid": "me", "championId": 24}],
                "teamTwo": [{"puuid": "a", "championId": 84}, {"puuid": "b", "championId": 36}, {"puuid": "me", "championId": 901}],
                "playerChampionSelections": [{"puuid": "me", "championId": 24, "spell1Id": 4, "spell2Id": 14}]
            }
        });
        let entries = roster_from_session(&gs, "me");
        assert_eq!(entries.len(), 2, "both of your entries are kept by the session rule");
        let mut game = live::InGame { players: vec![player("Me#NA1", "Jax", "ORDER", true)], ..Default::default() };
        let kept = settle(entries, &mut game, &champs(&[(24, "Jax"), (84, "Akali")]));
        assert_eq!(kept.len(), 1);
        assert_eq!((kept[0].champion_id, kept[0].team_id), (24, 100));
    }

    fn champs(list: &[(i32, &str)]) -> Champs {
        Champs::new(list.iter().map(|(id, key)| (*id, key.to_string())))
    }

    /// A ranked game's session: champions and sides, no names (the client leaves them out).
    fn solo_queue() -> Vec<Entry> {
        let e = |puuid: &str, champion_id, team_id| Entry { puuid: puuid.into(), champion_id, team_id, ..Default::default() };
        let mut entries = vec![e("me", 901, 100), e("adc", 22, 100), e("mid", 136, 100), e("sup", 147, 100), e("jg", 30, 100)];
        entries.extend([e("f1", 200, 200), e("f2", 21, 200), e("f3", 37, 200), e("f4", 9, 200), e("f5", 103, 200)]);
        entries[0].me = true;
        entries
    }

    const CHAMPS: [(i32, &str); 10] =
        [(901, "Smolder"), (22, "Ashe"), (136, "AurelionSol"), (147, "Seraphine"), (30, "Karthus"), (200, "Belveth"), (21, "MissFortune"), (37, "Sona"), (9, "Fiddlesticks"), (103, "Ahri")];

    fn puuids(entries: &[Entry]) -> Vec<&str> {
        entries.iter().map(|e| e.puuid.as_str()).collect()
    }

    #[test]
    fn unknown_champion_name_keeps_the_player() {
        // The game of 2026-11-11: Seraphine's name was read as "Name", so her player matched
        // nobody and was dropped from your team. (The second enemy shows the game's own spelling.)
        let mut game = live::InGame {
            players: vec![
                player("Me#NA1", "Smolder", "ORDER", true),
                player("Jg#1", "Karthus", "ORDER", false),
                player("Mid#1", "AurelionSol", "ORDER", false),
                player("Adc#1", "Ashe", "ORDER", false),
                player("Sup#1", "Name", "ORDER", false),
                player("F4#1", "FiddleSticks", "CHAOS", false),
                player("F1#1", "Belveth", "CHAOS", false),
                player("F5#1", "Ahri", "CHAOS", false),
                player("F2#1", "MissFortune", "CHAOS", false),
                player("F3#1", "Sona", "CHAOS", false),
            ],
            ..Default::default()
        };
        let kept = settle(solo_queue(), &mut game, &champs(&CHAMPS));
        assert_eq!(puuids(&kept), puuids(&solo_queue()), "all ten stay, in the session's order");
        assert_eq!(game.players[4].champion, "Seraphine", "named after the one session player left on that side");
        assert_eq!(game.players[5].champion, "Fiddlesticks", "Data Dragon's spelling, for the icon");
    }

    #[test]
    fn streamer_left_out_of_the_session_keeps_a_row() {
        // The game of 2026-12-06: an enemy in streamer mode was missing from the client's
        // session, so the panel showed five rows against four.
        let entries: Vec<Entry> = solo_queue().into_iter().filter(|e| e.puuid != "f3").collect();
        let mut game = live::InGame {
            players: vec![
                player("Me#NA1", "Smolder", "ORDER", true),
                player("Adc#1", "Ashe", "ORDER", false),
                player("Mid#1", "AurelionSol", "ORDER", false),
                player("Sup#1", "Seraphine", "ORDER", false),
                player("Jg#1", "Karthus", "ORDER", false),
                player("F1#1", "Belveth", "CHAOS", false),
                player("F2#1", "MissFortune", "CHAOS", false),
                live::LivePlayer { spells: vec!["SummonerHeal".into(), "SummonerFlash".into()], ..player("", "Sona", "CHAOS", false) },
                player("F4#1", "FiddleSticks", "CHAOS", false),
                player("F5#1", "Ahri", "CHAOS", false),
            ],
            ..Default::default()
        };
        let ids = champs(&CHAMPS).with_spells([(4, "SummonerFlash".to_string()), (7, "SummonerHeal".to_string())]);
        let kept = settle(entries, &mut game, &ids);
        assert_eq!(puuids(&kept), ["me", "adc", "mid", "sup", "jg", "f1", "f2", "", "f4", "f5"], "in the game's place on its side");
        let s = &kept[7];
        assert_eq!((s.champion_id, s.team_id, s.spells, s.name.as_str()), (37, 200, [7, 4], ""));
        // The next pass (no new session) finds the same row again instead of adding another.
        assert_eq!(puuids(&settle(kept, &mut game, &ids)).len(), 10);

        // Missing first on their side: before everyone else there.
        let entries: Vec<Entry> = solo_queue().into_iter().filter(|e| e.puuid != "me").collect();
        let mut game = live::InGame { players: game.players[..5].to_vec(), ..Default::default() };
        let kept = settle(entries, &mut game, &ids);
        assert_eq!(&puuids(&kept)[..5], ["", "adc", "mid", "sup", "jg"]);
        assert!(kept[0].me && kept[0].name == "Me#NA1");

        let st = build_state("InProgress", true, &Roster { queue_id: 420, entries: kept, ..Default::default() });
        assert_eq!(st.teams[0].players[0].status, "private");
        let cs = build_state("ChampSelect", true, &Roster { entries: vec![Entry { team_id: 100, me: true, puuid: "me".into(), ..Default::default() }, Entry { team_id: 200, ..Default::default() }], ..Default::default() });
        assert_eq!(cs.teams[1].players[0].status, "hidden", "champ select hides the other team's names");
    }

    #[test]
    fn two_unknown_names_on_a_side_keep_everyone() {
        let mut game = live::InGame {
            players: vec![
                player("Me#NA1", "Smolder", "ORDER", true),
                player("Jg#1", "Karthus", "ORDER", false),
                player("Mid#1", "AurelionSol", "ORDER", false),
                player("Adc#1", "?", "ORDER", false),
                player("Sup#1", "?", "ORDER", false),
                player("F1#1", "Belveth", "CHAOS", false),
            ],
            ..Default::default()
        };
        let kept = settle(solo_queue(), &mut game, &champs(&CHAMPS));
        assert_eq!(puuids(&kept), ["me", "adc", "mid", "sup", "jg", "f1"], "your side whole; the other side as the game has it");
        assert_eq!(game.players[3].champion, "?", "no guessing which of the two is which");
    }

    #[test]
    fn game_players_keep_real_roster() {
        let entries = vec![
            Entry { puuid: "me".into(), champion_id: 103, team_id: 100, me: true, ..Default::default() },
            Entry { puuid: "a".into(), champion_id: 64, team_id: 100, ..Default::default() },
            Entry { puuid: "b".into(), champion_id: 64, team_id: 200, name: "Foe#EUW".into(), ..Default::default() },
            Entry { puuid: "stale".into(), champion_id: 81, team_id: 200, ..Default::default() },
        ];
        let mut game = live::InGame {
            players: vec![
                player("Me#NA1", "Ahri", "ORDER", true),
                player("Ally#NA1", "LeeSin", "ORDER", false),
                player("Foe#EUW", "LeeSin", "CHAOS", false),
            ],
            ..Default::default()
        };
        let ids = champs(&[(103, "Ahri"), (64, "LeeSin")]);
        let kept: Vec<String> = settle(entries.clone(), &mut game, &ids).into_iter().map(|e| e.puuid).collect();
        assert_eq!(kept, ["me", "a", "b"], "same champion on each side is matched by side; the stale player goes");
        assert_eq!(settle(entries.clone(), &mut game, &Champs::default()).len(), 4, "no static data: keep everyone");
        assert_eq!(settle(entries, &mut live::InGame::default(), &ids).len(), 4, "no game players yet: keep everyone");
    }

    #[test]
    fn session_roster_and_state() {
        let gs = json!({
            "gameData": {
                "queue": {"id": 420, "gameMode": "CLASSIC", "mapId": 11},
                "teamOne": [{"puuid": "x", "championId": 1, "selectedPosition": "TOP"}],
                "teamTwo": [{"puuid": "me", "championId": 2, "selectedPosition": "MIDDLE"}],
                "playerChampionSelections": [{"puuid": "me", "championId": 2, "spell1Id": 4, "spell2Id": 14}]
            }
        });
        let entries = roster_from_session(&gs, "me");
        assert_eq!(entries[1].spells, [4, 14]);
        let (q, mode, map) = queue_of(&gs);
        assert_eq!((q, mode.as_str(), map), (420, "CLASSIC", 11));
        let st = build_state("InProgress", true, &Roster { queue_id: q, mode, map_id: map, entries, bench: Vec::new() });
        assert_eq!(st.teams.len(), 2);
        assert!(st.teams[0].ally, "your team first");
        assert_eq!(st.teams[0].id, 200);
        assert_eq!(st.teams[0].players[0].status, "loading");
    }
}

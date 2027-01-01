//! Debug builds only: a read-mostly JSON bridge on http://127.0.0.1:17431 so the UI can run in
//! a plain browser tab against the running app (see `src/dev/browser-preview.ts`).

use crate::commands;
use crate::core::Core;
use crate::{builds, dd, store};
use serde_json::{json, Value};
use tauri::Emitter;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

pub const PORT: u16 = 17431;

pub fn start(core: Arc<Core>) {
    tauri::async_runtime::spawn(async move {
        // After a restart (`recover`) the old copy can hold the port for a moment while it exits.
        let mut tries = 0;
        let listener = loop {
            match tokio::net::TcpListener::bind(("127.0.0.1", PORT)).await {
                Ok(l) => break l,
                Err(e) if tries < 20 => {
                    tries += 1;
                    log::debug!("dev bridge: {e}; trying again");
                    tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                }
                Err(e) => return log::warn!("dev bridge: {e}"),
            }
        };
        log::info!("dev bridge on http://127.0.0.1:{PORT}");
        while let Ok((stream, _)) = listener.accept().await {
            tauri::async_runtime::spawn(handle(stream, core.clone()));
        }
    });
}

fn query(q: &str) -> HashMap<String, String> {
    q.split('&')
        .filter_map(|kv| kv.split_once('='))
        // Form encoding: a space is a plus.
        .map(|(k, v)| (k.to_string(), urlencoding::decode(&v.replace('+', " ")).map(|s| s.into_owned()).unwrap_or_default()))
        .collect()
}

async fn route(core: &Core, path: &str, p: &HashMap<String, String>) -> Result<Value, String> {
    let arg = |k: &str| p.get(k).cloned().unwrap_or_default();
    let num = |k: &str| arg(k).parse::<i64>().unwrap_or(0);
    let e = |e: anyhow::Error| format!("{e:#}");
    match path {
        "/bootstrap" => Ok(commands::boot_value(core)),
        "/tft_index" => crate::tft::index().await.map(|v| json!(v)).map_err(e),
        "/tft_tier" => crate::tft::tier(&arg("patch"), &arg("region"), &arg("tier")).await.map(|v| json!(v)).map_err(e),
        "/tft_file" => crate::tft::file(&arg("path")).await.map(|v| json!(v)).map_err(e),
        "/live_state" => Ok(json!({ "live": *core.live.lock(), "ingame": *core.ingame.lock() })),
        "/static_data" => dd::get(&arg("lang")).await.map(|d| json!(*d)).map_err(e),
        "/profile" => commands::load_profile(core, Some(arg("puuid")).filter(|s| !s.is_empty())).await.map(|v| json!(v)).map_err(e),
        "/search" => {
            let lcu = crate::lcu::require().map_err(e)?;
            crate::players::lookup(&lcu, &arg("riotId")).await.map(|v| json!(v)).map_err(e)
        }
        "/game" => crate::players::game(num("gameId") as u64).await.map_err(e),
        "/timeline" => crate::timeline::game_timeline(num("gameId") as u64).await,
        "/scores" => {
            let g = crate::players::game(num("gameId") as u64).await.map_err(e)?;
            Ok(json!(crate::score::score_game(&g)))
        }
        "/profile_quick" => commands::quick_profile(core, &arg("puuid")).await.map(|v| json!(v)).map_err(e),
        "/profile_saved" => Ok(json!(commands::saved_profile(core, Some(arg("puuid")).filter(|s| !s.is_empty())))),
        "/player_scores" => {
            let ids: Vec<u64> = arg("gameIds").split(',').filter_map(|s| s.parse().ok()).collect();
            crate::commands::player_scores(arg("puuid"), ids).await.map(|v| json!(v))
        }
        "/rift_tiers" => crate::opgg::tiers().await.map(|v| json!(*v)).map_err(e),
        "/aram_overview" => {
            let b = arg("bracket");
            let (info, data) = crate::aramhex::bracket(&b).await.map_err(e)?;
            Ok(json!(crate::aramhex::overview(&info, &b, &data)))
        }
        "/aram_champion" => {
            let b = arg("bracket");
            let (info, data) = crate::aramhex::bracket(&b).await.map_err(e)?;
            Ok(json!(crate::aramhex::champion(&info, &b, &data, num("championId") as i32)))
        }
        "/aram_items" => crate::aramhex::item_overview(&arg("patch"), &arg("bracket")).await.map(|v| json!(v)).map_err(e),
        "/game_data" => Ok(json!(*crate::data::current())),
        "/content" => Ok(json!(crate::content::current())),
        "/content_status" => Ok(json!(crate::content::status())),
        "/champion_keywords" => crate::keywords::all().await.map(|v| json!(v)).map_err(e),
        "/aram_board" => crate::hexstats::board(&arg("patch"), &arg("bracket")).await.map(|v| json!(v)).map_err(e),
        "/aram_augment_board" => crate::hexstats::augment_board(&arg("patch"), &arg("bracket")).await.map(|v| json!(v)).map_err(e),
        "/aram_combos" => {
            let list = |k: &str| arg(k).split(',').filter_map(|s| s.parse().ok()).collect::<Vec<i32>>();
            crate::hexstats::combos(&arg("patch"), &arg("bracket"), num("minGames") as u64, &arg("sort"), &list("champions"), &list("augments")).await.map(|v| json!(v)).map_err(e)
        }
        "/aram_champion_page" => crate::hexstats::champion(num("championId") as i32, &arg("patch"), &arg("bracket")).await.map(|v| json!(v)).map_err(e),
        "/aram_picks" => crate::aramhex::champion_picks(num("championId") as i32, &arg("bracket")).await.map(|v| json!(v)).map_err(e),
        "/card_offer" => Ok(json!(crate::cards::current())),
        "/augment_names" => crate::augments::all(&arg("lang")).await.map(|v| json!(*v)).map_err(e),
        "/build" => builds::build(num("championId") as i32, &arg("role"), &arg("mode")).await.map(|v| json!(v)).map_err(e),
        "/import_build" => builds::import(num("championId") as i32, &arg("role"), &arg("mode"), arg("runes") == "true", arg("items") == "true")
            .await
            .map(|v| json!(v))
            .map_err(e),
        "/set_riot_key" => crate::riot::set_key(&arg("key"), core.region().as_deref()).await.map(|v| json!(v)).map_err(e),
        "/check_update" => Ok(json!(crate::update::check(core).await)),
        // An admin edit (JSON in `edit`), as `commands::edit_content` takes it.
        "/edit_content" => {
            if !core.settings().admin {
                return Err("Admin mode is off".into());
            }
            let edit: crate::content::Edit = serde_json::from_str(&arg("edit")).map_err(|x| x.to_string())?;
            crate::content::edit(edit).map(|c| json!(c)).map_err(e)
        }
        "/toggle_overlay" => {
            core.toggle_overlay();
            Ok(Value::Null)
        }
        "/toggle_tft_card" => {
            core.toggle_tft_card();
            Ok(Value::Null)
        }
        "/tft_pin_get" => Ok(json!(crate::tftcard::pin_get(store::get()))),
        "/tft_card_get" => Ok(json!(core.tft_card())),
        "/toggle_spells" => {
            core.toggle_spells();
            Ok(Value::Null)
        }
        // The card win rates at a given place (physical pixels) for card middles `xs` (fractions
        // of the width), to check where they land without a game.
        "/show_cards" => {
            let r = crate::os::Rect { x: num("x") as i32, y: num("y") as i32, w: num("w") as i32, h: num("h") as i32 };
            let xs: Vec<f64> = arg("xs").split(',').filter_map(|s| s.parse().ok()).collect();
            // `deltas`: each card's lift (points over the champion), for the tier letters.
            let deltas: Vec<f64> = arg("deltas").split(',').filter_map(|s| s.parse().ok()).collect();
            let cards = xs
                .iter()
                .enumerate()
                .map(|(i, x)| {
                    let d = deltas.get(i).copied().unwrap_or(0.0);
                    crate::cards::OfferCard {
                        id: i as i32 + 1,
                        x: *x,
                        stat: Some(crate::aramhex::AugRow { id: i as i32 + 1, games: 1000, win_rate: 0.5 + d, smoothed: 0.5 + d, delta: d, low_sample: false }),
                        best: i == 0,
                    }
                })
                .collect();
            core.show_cards(r, &crate::cards::Offer { champion_id: 1, base: Some(0.5), cards });
            Ok(Value::Null)
        }
        // A line from a web view (layout checks in debug builds), into the log.
        "/report" => {
            log::info!("report: {}", arg("text"));
            Ok(Value::Null)
        }
        // A stand-in Hextech ARAM game for the in-game panel without League: the players of your
        // latest cached game (`gameId` picks another), with their saved profiles. A player never
        // looked up borrows another saved profile, so every row shows a full layout.
        "/demo_game" => {
            let mut state = demo_game(core, num("gameId") as u64).await.map_err(e)?;
            if arg("phase") == "ChampSelect" {
                // Champ select: a bench, and the other team not known yet.
                state.phase = "ChampSelect".into();
                state.bench = vec![86, 22, 157, 25, 120, 498, 81, 17, 99, 412];
                for t in state.teams.iter_mut().filter(|t| !t.ally) {
                    for p in &mut t.players {
                        (p.status, p.card, p.name, p.puuid, p.champion_id) = ("hidden".into(), None, String::new(), String::new(), 0);
                    }
                }
            }
            if arg("streamer") == "1" {
                // The third player of the other team in streamer mode: no name, no profile.
                if let Some(p) = state.teams.iter_mut().find(|t| !t.ally).and_then(|t| t.players.get_mut(2)) {
                    (p.status, p.card, p.name, p.puuid) = ("private".into(), None, String::new(), String::new());
                }
            }
            let _ = core.app.emit("live", &state);
            *core.live.lock() = state;
            if arg("phase") != "ChampSelect" {
                let game = demo_ingame(core, num("gameId") as u64).await.map_err(e)?;
                let _ = core.app.emit("ingame", &game);
                *core.ingame.lock() = Some(game);
            }
            crate::game::DEMO.store(true, std::sync::atomic::Ordering::Relaxed);
            Ok(Value::Null)
        }
        "/hide_cards" => {
            core.hide_cards();
            Ok(Value::Null)
        }
        "/taken_augments" => Ok(json!(crate::cards::taken())),
        // Augment cards `ids` shown over a band (physical pixels) as the reader would: the card
        // win rates above it and the click watch on, each card a third of the band wide. A real
        // click on one, then `/demo_close`, takes it like a real pick.
        "/demo_pick" => {
            let band = crate::os::Rect { x: num("x") as i32, y: num("y") as i32, w: num("w") as i32, h: num("h") as i32 };
            let ids: Vec<i32> = arg("ids").split(',').filter_map(|s| s.parse().ok()).collect();
            // Your champion's numbers with each, as a real read shows them (`champion` picks one).
            let champion = match num("championId") as i32 {
                0 => core.live.lock().teams.iter().flat_map(|t| &t.players).find(|p| p.me).map(|p| p.champion_id).unwrap_or(0),
                c => c,
            };
            let bracket = core.settings().aram_bracket;
            let (info, b) = crate::aramhex::bracket(&bracket).await.map_err(e)?;
            let champ = crate::aramhex::champion(&info, &bracket, &b, champion);
            let n = ids.len().max(1) as f64;
            let xs: Vec<(i32, f64)> = ids.iter().enumerate().map(|(i, id)| (*id, (i as f64 + 0.5) / n)).collect();
            crate::cards::demo_pick(core, band, crate::cards::offer(champion, &champ, &xs));
            Ok(Value::Null)
        }
        "/demo_click" => {
            crate::cards::demo_click(num("x") as i32, num("y") as i32);
            Ok(Value::Null)
        }
        "/demo_close" => {
            crate::cards::demo_close(core);
            Ok(json!(crate::cards::taken()))
        }
        // The team gold strip at a given place (physical pixels): the strip's `gold_rect` over a
        // stand-in game window there.
        "/show_gold" => {
            let game = crate::os::Rect { x: num("x") as i32, y: num("y") as i32, w: num("w") as i32, h: num("h") as i32 };
            core.show_gold_at(crate::core::gold_rect(game));
            Ok(json!(crate::core::gold_rect(game).w))
        }
        "/hide_gold" => {
            core.hide_gold();
            Ok(Value::Null)
        }
        _ => Err(format!("unknown {path}")),
    }
}

/// The game's own live data for the stand-in game: everyone's champion, side and final items.
async fn demo_ingame(core: &Core, game_id: u64) -> anyhow::Result<crate::live::InGame> {
    let me = commands::saved_profile(core, None).ok_or_else(|| anyhow::anyhow!("no saved profile of yours"))?;
    let game_id = if game_id > 0 { game_id } else { me.history.first().ok_or_else(|| anyhow::anyhow!("no cached games"))?.game_id };
    let g = crate::players::game(game_id).await?;
    let champs = dd::get("en").await?;
    let ids = g["participantIdentities"].as_array().cloned().unwrap_or_default();
    let mut players = Vec::new();
    for p in g["participants"].as_array().cloned().unwrap_or_default() {
        let pid = p["participantId"].as_i64().unwrap_or(0);
        let who = ids.iter().find(|i| i["participantId"].as_i64() == Some(pid)).map(|i| i["player"].clone()).unwrap_or_default();
        let champion = champs.champions.get(&(p["championId"].as_i64().unwrap_or(0) as i32)).map(|c| c.key.clone()).unwrap_or_default();
        players.push(crate::live::LivePlayer {
            riot_id: format!("{}#{}", who["gameName"].as_str().unwrap_or_default(), who["tagLine"].as_str().unwrap_or_default()),
            champion,
            team: if p["teamId"].as_i64() == Some(200) { "CHAOS" } else { "ORDER" }.into(),
            level: p["stats"]["champLevel"].as_u64().unwrap_or(1) as u32,
            items: (0..7).filter_map(|i| p["stats"][format!("item{i}")].as_i64()).filter(|i| *i > 0).map(|i| i as i32).collect(),
            me: who["puuid"].as_str() == Some(me.card.summoner.puuid.as_str()),
            ..Default::default()
        });
    }
    let my_team = players.iter().find(|p| p.me).map(|p| p.team.clone()).unwrap_or_else(|| "ORDER".into());
    Ok(crate::live::InGame { game_time: 900.0, mode: "KIWI".into(), my_team, players })
}

async fn demo_game(core: &Core, game_id: u64) -> anyhow::Result<crate::game::LiveState> {
    use crate::game::{LiveState, LiveTeam, Slot};
    let me = commands::saved_profile(core, None).ok_or_else(|| anyhow::anyhow!("no saved profile of yours"))?;
    let game_id = if game_id > 0 { game_id } else { me.history.first().ok_or_else(|| anyhow::anyhow!("no cached games"))?.game_id };
    let g = crate::players::game(game_id).await?;
    let my_puuid = me.card.summoner.puuid.clone();
    let ids = g["participantIdentities"].as_array().cloned().unwrap_or_default();
    let saved = store::get().saved_puuids();
    let mut lent = saved.iter().cycle();
    let mut teams: Vec<LiveTeam> = Vec::new();
    for p in g["participants"].as_array().cloned().unwrap_or_default() {
        let pid = p["participantId"].as_i64().unwrap_or(0);
        let who = ids.iter().find(|i| i["participantId"].as_i64() == Some(pid)).map(|i| i["player"].clone()).unwrap_or_default();
        let puuid = who["puuid"].as_str().unwrap_or_default().to_string();
        let team_id = p["teamId"].as_i64().unwrap_or(100) as i32;
        let card = commands::saved_profile(core, Some(puuid.clone()))
            .or_else(|| lent.next().and_then(|other| commands::saved_profile(core, Some(other.clone()))))
            .map(|p| p.card)
            // A real game fills "this champion"; borrow their most played one's numbers.
            .map(|mut c| {
                if c.champ.is_none() {
                    c.champ = c.top_champs.first().cloned();
                }
                c
            });
        let slot = Slot {
            me: puuid == my_puuid,
            champion_id: p["championId"].as_i64().unwrap_or(0) as i32,
            spells: [p["spell1Id"].as_i64().unwrap_or(0) as i32, p["spell2Id"].as_i64().unwrap_or(0) as i32],
            name: format!("{}#{}", who["gameName"].as_str().unwrap_or_default(), who["tagLine"].as_str().unwrap_or_default()),
            status: if card.is_some() { "ready" } else { "error" }.into(),
            error: None,
            card,
            puuid,
            position: String::new(),
        };
        match teams.iter_mut().find(|t| t.id == team_id) {
            Some(t) => t.players.push(slot),
            None => teams.push(LiveTeam { id: team_id, ally: false, players: vec![slot] }),
        }
    }
    for t in &mut teams {
        t.ally = t.players.iter().any(|s| s.me);
    }
    teams.sort_by_key(|t| !t.ally);
    Ok(LiveState { phase: "InProgress".into(), connected: true, queue_id: 2400, mode: "KIWI".into(), map_id: 12, teams, bench: Vec::new() })
}

async fn handle(mut stream: tokio::net::TcpStream, core: Arc<Core>) {
    let mut buf = vec![0u8; 16 * 1024];
    let mut n = 0;
    while n < buf.len() {
        match stream.read(&mut buf[n..]).await {
            Ok(0) | Err(_) => break,
            Ok(k) => {
                n += k;
                if buf[..n].windows(4).any(|w| w == b"\r\n\r\n") {
                    break;
                }
            }
        }
    }
    let head = String::from_utf8_lossy(&buf[..n]);
    let target = head.lines().next().and_then(|l| l.split_whitespace().nth(1)).unwrap_or("/");
    let (path, q) = target.split_once('?').unwrap_or((target, ""));
    let (status, body) = match route(&core, path, &query(q)).await {
        Ok(v) => ("200 OK", v.to_string()),
        Err(msg) => ("500 Internal Server Error", json!({ "error": msg }).to_string()),
    };
    let resp = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes()).await;
}

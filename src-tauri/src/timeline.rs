//! The minute samples and events of a finished game, for the post-game review.

use serde_json::{json, Value};

use crate::lcu::Status;

#[tauri::command]
pub async fn game_timeline(game_id: u64) -> Result<Value, String> {
    let client = crate::lcu::require().map_err(|e| format!("{e:#}"))?;
    let value = client
        .get_value(&format!("/lol-match-history/v1/game-timelines/{game_id}"))
        .await
        .map_err(|e| failed(game_id, reason(&e)))?;
    let timeline = compact(value).ok_or_else(|| failed(game_id, "[no-timeline] fewer than two readable frames".into()))?;
    if timeline["skipped"] == true {
        log::warn!("timeline {game_id}: unreadable frames or events");
    }
    Ok(timeline)
}

fn failed(game_id: u64, why: String) -> String {
    log::warn!("timeline {game_id}: {why}");
    why
}

/// The coded reason (`err.*`) a request failed, in our own words with the HTTP status. The client's
/// text stays out of the log and the app, like the fields `compact` drops.
fn reason(e: &anyhow::Error) -> String {
    match e.downcast_ref::<Status>() {
        Some(s) => format!("[no-timeline] HTTP {}", s.0),
        None if e.to_string().starts_with("[client-unreachable]") => "[client-unreachable] no answer".into(),
        None => "[no-timeline] unreadable answer".into(),
    }
}

/// Keeps only the minute samples and events the panel uses. What cannot be read is left out and
/// `skipped` says so, for the panel to call the timeline incomplete.
fn compact(mut data: Value) -> Option<Value> {
    let frames = data.get_mut("frames")?.as_array_mut()?;
    let mut skipped = false;
    frames.retain_mut(|f| {
        let whole = trim(f);
        skipped |= whole != Some(true);
        whole.is_some()
    });
    (frames.len() >= 2).then(|| json!({ "frames": frames, "skipped": skipped }))
}

/// `None`: the frame cannot be read. `Some(false)`: a kill or objective in it is missing or has a gap.
fn trim(frame: &mut Value) -> Option<bool> {
    let frame = frame.as_object_mut()?;
    frame.retain(|k, _| matches!(k.as_str(), "timestamp" | "participantFrames" | "events"));
    frame.get("timestamp")?.as_u64()?;
    let players = frame.get_mut("participantFrames")?.as_object_mut()?;
    players.retain(|key, p| key.parse::<u32>().is_ok() && p["totalGold"].is_u64());
    for p in players.values_mut() {
        p.as_object_mut()?.retain(|k, _| k == "totalGold");
    }
    let events = frame.get_mut("events")?.as_array_mut()?;
    let mut whole = true;
    events.retain_mut(|e| {
        let readable = match e["type"].as_str() {
            Some("CHAMPION_KILL") => e["victimId"].is_u64(),
            Some("ELITE_MONSTER_KILL") => match e["monsterType"].as_str() {
                Some("DRAGON" | "BARON_NASHOR") => true,
                Some(other) if !other.is_empty() => return false,
                _ => false,
            },
            Some(_) => return false,
            None => false,
        } && e["timestamp"].is_u64();
        // The client gives killer 0 when no champion got the kill, so a killer is always there.
        let assists = &e["assistingParticipantIds"];
        whole &= readable && e["killerId"].is_u64() && (assists.is_null() || ids(assists));
        if !readable {
            return false;
        }
        // Preserve the difference between a missing assist list and an explicit empty one.
        let Some(fields) = e.as_object_mut() else { return false };
        fields.retain(|key, value| match key.as_str() {
            "type" | "timestamp" => true,
            "killerId" | "victimId" => value.is_u64(),
            "assistingParticipantIds" => ids(value),
            "monsterType" => matches!(value.as_str(), Some("DRAGON" | "BARON_NASHOR")),
            _ => false,
        });
        true
    });
    Some(whole)
}

fn ids(value: &Value) -> bool {
    value.as_array().is_some_and(|ids| ids.iter().all(Value::is_u64))
}

#[cfg(test)]
mod tests {
    use super::*;
    use anyhow::anyhow;

    #[test]
    fn timeline_drops_unneeded_fields_and_rejects_empty_responses() {
        assert!(compact(json!({"frames": []})).is_none());
        let f = json!({"timestamp": 10, "participantFrames": {"3": {"totalGold": 500, "position": {}}},
            "events": [{"type": "ITEM_SOLD"}, {"type": "ELITE_MONSTER_KILL", "monsterType": "HORDE"},
                {"type": "CHAMPION_KILL", "timestamp": 5, "killerId": 0, "victimId": 3, "victimDamageReceived": []}]});
        let result = compact(json!({"frames": [f, f], "gameId": 42})).unwrap();
        assert_eq!(result["frames"][0]["events"], json!([{"type": "CHAMPION_KILL", "timestamp": 5, "killerId": 0, "victimId": 3}]));
        assert_eq!(result["frames"][0]["participantFrames"]["3"], json!({"totalGold": 500}));
        assert!(result.get("gameId").is_none());
        assert_eq!(result["skipped"], false);
    }

    #[test]
    fn malformed_timeline_fields_cannot_reach_the_chart_or_look_like_an_empty_assist_list() {
        let frame = json!({
            "timestamp": 0, "participantFrames": {
                "1": {"totalGold": 400}, "2": {"totalGold": {"private": "value"}}, "name": {"totalGold": 500}
            },
            "events": [
                {"type": "CHAMPION_KILL", "timestamp": 2, "victimId": 3, "assistingParticipantIds": ["invalid"]},
                {"type": "CHAMPION_KILL", "timestamp": 3, "victimId": 5, "assistingParticipantIds": []},
                {"type": "ELITE_MONSTER_KILL", "timestamp": 4, "monsterType": "DRAGON", "killerId": 5},
                {"type": "ELITE_MONSTER_KILL", "timestamp": 5, "monsterType": "OTHER"},
                {"type": "CHAMPION_KILL", "timestamp": 6},
                {"type": "CHAMPION_KILL", "timestamp": "7", "victimId": 3},
                {"type": "ELITE_MONSTER_KILL", "timestamp": 8, "monsterType": "BARON_NASHOR", "killerId": "x"}
            ]
        });
        let compacted = compact(json!({"frames": [frame, frame]})).unwrap();
        let first = &compacted["frames"][0];
        assert_eq!(first["participantFrames"], json!({"1": {"totalGold": 400}}));
        assert_eq!(first["events"].as_array().unwrap().len(), 4);
        assert!(first["events"][0].get("assistingParticipantIds").is_none());
        assert_eq!(first["events"][1]["assistingParticipantIds"], json!([]));
        assert_eq!(first["events"][2]["monsterType"], "DRAGON");
        assert_eq!(first["events"][3], json!({"type": "ELITE_MONSTER_KILL", "timestamp": 8, "monsterType": "BARON_NASHOR"}));
    }

    #[test]
    fn a_kill_or_objective_that_cannot_be_read_marks_the_timeline_incomplete() {
        let skipped = |event: Value| {
            let frame = json!({"timestamp": 0, "participantFrames": {}, "events": [event]});
            compact(json!({"frames": [frame, frame]})).unwrap()["skipped"] == true
        };
        let kill = json!({"type": "CHAMPION_KILL", "timestamp": 2, "killerId": 0, "victimId": 3, "assistingParticipantIds": []});
        let dragon = json!({"type": "ELITE_MONSTER_KILL", "timestamp": 2, "killerId": 5, "monsterType": "DRAGON"});
        assert!(!skipped(kill.clone()));
        assert!(!skipped(dragon.clone()));
        for (event, key) in [(&kill, "timestamp"), (&kill, "killerId"), (&kill, "victimId"), (&dragon, "timestamp"),
            (&dragon, "killerId"), (&dragon, "monsterType"), (&dragon, "type")] {
            let mut bad = event.clone();
            bad[key] = json!({"odd": 1});
            assert!(skipped(bad.clone()), "bad {key}");
            bad.as_object_mut().unwrap().remove(key);
            assert!(skipped(bad), "no {key}");
        }
        let mut unnamed = dragon.clone();
        unnamed["monsterType"] = json!("");
        assert!(skipped(unnamed));
        let mut odd = kill;
        odd["assistingParticipantIds"] = json!(["x"]);
        assert!(skipped(odd));
    }

    #[test]
    fn a_failed_request_gives_a_code_and_never_the_clients_text() {
        let status = anyhow::Error::from(Status(404, "secret".into())).context("secret");
        assert_eq!(reason(&status), "[no-timeline] HTTP 404");
        assert_eq!(reason(&anyhow!("secret").context("[client-unreachable] secret")), "[client-unreachable] no answer");
        assert_eq!(reason(&anyhow!("secret")), "[no-timeline] unreadable answer");
    }

    #[test]
    fn an_unreadable_frame_is_skipped_and_the_others_stay() {
        let frame = |t: u64| json!({"timestamp": t, "participantFrames": {"1": {"totalGold": 500}}, "events": []});
        let odd = [
            json!({"participantFrames": {}, "events": []}),
            json!({"timestamp": 60000, "events": []}),
            json!({"timestamp": 60000, "participantFrames": {}}),
            json!({"timestamp": 60000, "participantFrames": null, "events": []}),
            json!(null),
        ];
        for bad in odd {
            let result = compact(json!({"frames": [frame(0), bad, frame(120000)]})).unwrap();
            assert_eq!(result, json!({"frames": [frame(0), frame(120000)], "skipped": true}));
            assert!(compact(json!({"frames": [frame(0), bad]})).is_none());
        }
    }
}

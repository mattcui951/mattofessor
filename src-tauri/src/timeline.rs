//! The minute samples and events of a finished game, for the post-game review.

use serde_json::{json, Value};

#[tauri::command]
pub async fn game_timeline(game_id: u64) -> Result<Value, String> {
    let client = crate::lcu::require().map_err(|e| format!("{e:#}"))?;
    let value = client
        .get_value(&format!("/lol-match-history/v1/game-timelines/{game_id}"))
        .await
        .map_err(|e| failed(game_id, &format!("{e:#}")))?;
    let timeline = compact(value).ok_or_else(|| failed(game_id, "fewer than two readable frames"))?;
    if timeline["skipped"] == true {
        log::warn!("timeline {game_id}: unreadable frames left out");
    }
    Ok(timeline)
}

/// Logs why a timeline did not load. The player reads a coded reason (`err.*`), not the raw answer.
fn failed(game_id: u64, why: &str) -> String {
    log::warn!("timeline {game_id}: {why}");
    if why.starts_with("[client-") { why.into() } else { format!("[no-timeline] {why}") }
}

/// Keeps only the minute samples and events the panel uses. A frame that cannot be read is left
/// out and `skipped` says so, for the panel to call the timeline incomplete.
fn compact(mut data: Value) -> Option<Value> {
    let frames = data.get_mut("frames")?.as_array_mut()?;
    let all = frames.len();
    frames.retain_mut(|f| trim(f).is_some());
    (frames.len() >= 2).then(|| json!({ "frames": frames, "skipped": frames.len() < all }))
}

fn trim(frame: &mut Value) -> Option<()> {
    let frame = frame.as_object_mut()?;
    frame.retain(|k, _| matches!(k.as_str(), "timestamp" | "participantFrames" | "events"));
    frame.get("timestamp")?.as_u64()?;
    let players = frame.get_mut("participantFrames")?.as_object_mut()?;
    players.retain(|key, p| key.parse::<u32>().is_ok() && p["totalGold"].is_u64());
    for p in players.values_mut() {
        p.as_object_mut()?.retain(|k, _| k == "totalGold");
    }
    let events = frame.get_mut("events")?.as_array_mut()?;
    events.retain_mut(|e| {
        if !e["timestamp"].is_u64() {
            return false;
        }
        match e["type"].as_str() {
            Some("CHAMPION_KILL") if e["victimId"].is_u64() => {}
            Some("ELITE_MONSTER_KILL") if matches!(e["monsterType"].as_str(), Some("DRAGON" | "BARON_NASHOR")) => {}
            _ => return false,
        }
        // Preserve the difference between a missing assist list and an explicit empty one.
        let Some(fields) = e.as_object_mut() else { return false };
        fields.retain(|key, value| match key.as_str() {
            "type" | "timestamp" => true,
            "killerId" | "victimId" => value.is_u64(),
            "assistingParticipantIds" => value.as_array().is_some_and(|ids| ids.iter().all(Value::is_u64)),
            "monsterType" => matches!(value.as_str(), Some("DRAGON" | "BARON_NASHOR")),
            _ => false,
        });
        true
    });
    Some(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timeline_drops_unneeded_fields_and_rejects_empty_responses() {
        assert!(compact(json!({"frames": []})).is_none());
        let f = json!({"timestamp": 10, "participantFrames": {"3": {"totalGold": 500, "position": {}}},
            "events": [{"type": "ITEM_SOLD"}, {"type": "CHAMPION_KILL", "timestamp": 5, "victimId": 3, "victimDamageReceived": []}]});
        let result = compact(json!({"frames": [f, f], "gameId": 42})).unwrap();
        assert_eq!(result["frames"][0]["events"], json!([{"type": "CHAMPION_KILL", "timestamp": 5, "victimId": 3}]));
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
    fn a_failed_request_keeps_the_client_codes_and_names_the_rest() {
        assert_eq!(failed(1, "[client-unreachable] timed out"), "[client-unreachable] timed out");
        assert_eq!(failed(1, "404 Not Found"), "[no-timeline] 404 Not Found");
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

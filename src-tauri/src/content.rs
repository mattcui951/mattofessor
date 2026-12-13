//! What the admin writes by hand and every copy of the app follows: Hextech ARAM builds and the
//! item and champion tier lists. It lives in one file, `content.json` on this repository's
//! `content` branch. Every app checks it every 3 minutes, keeps the last copy and starts from
//! the one it shipped with (`data/content.json`), whichever is newer.
//!
//! The admin's edits are kept as a draft (`content-draft.json`) and published a few seconds after
//! the last one, through the GitHub CLI (`gh`) the admin is signed in to. A failed publish keeps
//! the draft until the next try. Only a copy whose GitHub CLI account can push to this repository
//! is the admin's; everyone else never sees the editing tools.

use anyhow::{anyhow, bail, Context as _, Result};
use base64::Engine as _;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::Emitter;

use crate::branch::REPO;
const FILE: &str = "content.json";
const CHECK_EVERY: Duration = Duration::from_secs(3 * 60);
/// Edits close together go out as one publish.
const PUBLISH_AFTER: Duration = Duration::from_secs(4);
pub const TIERS: [&str; 5] = ["S", "A", "B", "C", "D"];
/// Champion classes: Data Dragon's champion tags.
pub const CLASSES: [&str; 6] = ["Fighter", "Assassin", "Mage", "Tank", "Support", "Marksman"];
/// Skill brackets with their own champion tiers: AramHex's 娱乐, 中分 and 前 5%.
pub const BRACKETS: [&str; 3] = ["casual", "mid", "high"];

/// A champion's hand-written Hextech ARAM builds. `sets` holds them (since 1.0.33); the flat
/// lists are the first one in the shape older apps read, filled in when it is saved.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct MayhemBuild {
    pub starters: Vec<i32>,
    /// Items in the order to buy them (boots where they belong).
    pub order: Vec<i32>,
    /// Swaps for some games.
    pub situational: Vec<i32>,
    pub note: String,
    /// Day of the last edit (YYYY-MM-DD).
    pub updated: String,
    /// The builds to choose from (lethality, crit, tank...), the first one recommended.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub sets: Vec<BuildSet>,
}

/// One of a champion's builds.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct BuildSet {
    /// A style the app names in each language ("@crit", "@tank"...) or the admin's own words.
    pub name: String,
    pub starters: Vec<i32>,
    /// Boots to choose from, best first.
    pub boots: Vec<i32>,
    /// The first item to buy, the second, and so on: each a few choices, best first.
    pub items: Vec<Vec<i32>>,
    /// Swaps for some games.
    pub situational: Vec<i32>,
    pub note: String,
    /// The template it follows (its id), changing with it. Empty: the champion's own.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub template: String,
}

impl BuildSet {
    fn retain(&mut self, keep: &impl Fn(i32) -> bool) {
        for list in [&mut self.starters, &mut self.boots, &mut self.situational] {
            list.retain(|id| keep(*id));
        }
        for slot in &mut self.items {
            slot.retain(|id| keep(*id));
        }
        self.items.retain(|slot| !slot.is_empty());
    }

    fn is_empty(&self) -> bool {
        self.starters.is_empty() && self.boots.is_empty() && self.items.is_empty()
    }

    /// The same name, items and note, whatever template either follows.
    fn same(&self, other: &BuildSet) -> bool {
        let plain = |s: &BuildSet| {
            let mut s = s.clone();
            s.template.clear();
            s.retain(&|_| true);
            s
        };
        plain(self) == plain(other)
    }
}

impl MayhemBuild {
    /// Keeps the items `keep` accepts, in the flat lists and every build.
    pub fn retain(&mut self, keep: impl Fn(i32) -> bool) {
        for list in [&mut self.starters, &mut self.order, &mut self.situational] {
            list.retain(|id| keep(*id));
        }
        for set in &mut self.sets {
            set.retain(&keep);
        }
    }

    /// A build written before sets gets one made from its lists, so a set can join it.
    fn own_sets(&mut self) {
        if self.sets.is_empty() && !(self.starters.is_empty() && self.order.is_empty()) {
            self.sets.push(BuildSet {
                starters: self.starters.clone(),
                items: self.order.iter().map(|id| vec![*id]).collect(),
                situational: self.situational.clone(),
                note: self.note.clone(),
                ..Default::default()
            });
        }
    }

    /// Drops empty choices and builds, and fills the flat lists from the first build: its
    /// starters, its first boots then each item's first choice, and its other choices with the
    /// situational items.
    fn tidy(&mut self) {
        self.retain(|_| true);
        self.sets.retain(|s| !s.is_empty());
        let Some(first) = self.sets.first() else { return };
        self.starters = first.starters.clone();
        self.order = first.boots.iter().take(1).chain(first.items.iter().filter_map(|slot| slot.first())).copied().collect();
        let mut situational: Vec<i32> = first.items.iter().flat_map(|slot| slot.iter().skip(1)).chain(&first.situational).copied().collect();
        let mut seen = std::collections::HashSet::new();
        situational.retain(|id| !self.order.contains(id) && seen.insert(*id));
        self.situational = situational;
        self.note = first.note.clone();
    }
}

/// A build set saved under a title ("坦克通用") for many champions. Their sets that follow it
/// (`BuildSet::template`) change with it; one edited for its champion becomes that champion's own.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Template {
    pub id: String,
    pub title: String,
    pub set: BuildSet,
}

fn today() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

/// Tier ("S" to "D") to ids, best first.
pub type Tiers = BTreeMap<String, Vec<i32>>;

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Content {
    /// When it last changed (RFC 3339, UTC); the newest copy wins.
    pub updated: String,
    /// Hextech ARAM builds by champion id.
    pub builds: BTreeMap<i32, MayhemBuild>,
    pub item_tiers: Tiers,
    /// Bracket (one of `BRACKETS`) to class (one of `CLASSES`) to its tiers.
    #[serde(rename = "championTiersByBracket")]
    pub champion_tiers: BTreeMap<String, BTreeMap<String, Tiers>>,
    /// What apps before 1.0.13 read: class to tiers for all players. Passed on unchanged.
    #[serde(rename = "championTiers", skip_serializing_if = "serde_json::Value::is_null")]
    pub old_champion_tiers: serde_json::Value,
    /// The admin's build templates, in the order saved.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub templates: Vec<Template>,
    /// Our own TFT comp guides, by the comp's id in the tier files.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub tft_guides: BTreeMap<String, TftGuide>,
    /// Fields a newer app version added: passed on as they are, so an older copy publishing an
    /// edit never drops them (1.0.12 dropped the per-bracket champion tiers that way).
    #[serde(flatten)]
    pub other: serde_json::Map<String, serde_json::Value>,
}

pub const GUIDE_LANGS: [&str; 8] = ["en", "es", "fr", "ja", "ko", "ru", "zh", "zh-TW"];
pub const GUIDE_DIFFICULTIES: [&str; 3] = ["easy", "medium", "hard"];
pub const GUIDE_ACTIONS: [&str; 5] = ["level", "roll", "slowroll", "hold", "pivot"];
const MAX_TEXT: usize = 300;

/// Our own guide for one TFT comp: when to level and roll, early boards, tips.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TftGuide {
    /// The patch it was written for (16.24).
    pub patch: String,
    /// RFC 3339, set when saved.
    pub updated: String,
    /// `easy`, `medium` or `hard`.
    pub difficulty: Option<String>,
    pub plan: Vec<PlanStep>,
    pub early: Vec<EarlyBoard>,
    /// Language code to tips.
    pub tips: BTreeMap<String, Vec<String>>,
    /// A custom comp name per language.
    pub name: BTreeMap<String, String>,
    #[serde(flatten)]
    pub other: serde_json::Map<String, serde_json::Value>,
}

/// One step of the stage-round plan.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct PlanStep {
    /// "2-1".
    pub stage: String,
    /// One of `GUIDE_ACTIONS`.
    pub action: String,
    pub level: Option<u8>,
    /// Language code to the step's note.
    pub note: BTreeMap<String, String>,
    #[serde(flatten)]
    pub other: serde_json::Map<String, serde_json::Value>,
}

/// An example early board.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct EarlyBoard {
    pub stage: String,
    /// Data Dragon unit ids.
    pub units: Vec<String>,
    /// Unit id to its item ids.
    pub items: BTreeMap<String, Vec<String>>,
    #[serde(flatten)]
    pub other: serde_json::Map<String, serde_json::Value>,
}

fn text(s: &str) -> String {
    s.trim().chars().take(MAX_TEXT).collect()
}

fn valid_stage(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 3 && (b'1'..=b'9').contains(&b[0]) && b[1] == b'-' && (b'1'..=b'9').contains(&b[2])
}

/// Language code to non-empty trimmed text, known languages only.
fn clean_texts(m: BTreeMap<String, String>) -> BTreeMap<String, String> {
    m.into_iter().filter(|(k, _)| GUIDE_LANGS.contains(&k.as_str())).map(|(k, v)| (k, text(&v))).filter(|(_, v)| !v.is_empty()).collect()
}

impl TftGuide {
    /// Drops what is invalid, trims, applies the limits and sorts. Does not set `updated`.
    fn tidy(&mut self) {
        self.patch = text(&self.patch);
        self.difficulty = self.difficulty.take().map(|d| d.trim().to_lowercase()).filter(|d| GUIDE_DIFFICULTIES.contains(&d.as_str()));
        let mut plan: Vec<PlanStep> = std::mem::take(&mut self.plan)
            .into_iter()
            .filter_map(|mut s| {
                s.stage = s.stage.trim().to_string();
                s.action = s.action.trim().to_lowercase();
                if !valid_stage(&s.stage) || !GUIDE_ACTIONS.contains(&s.action.as_str()) {
                    return None;
                }
                s.level = s.level.filter(|l| (1..=11).contains(l));
                s.note = clean_texts(s.note);
                Some(s)
            })
            .collect();
        plan.sort_by(|a, b| a.stage.cmp(&b.stage));
        plan.truncate(20);
        self.plan = plan;
        let mut early: Vec<EarlyBoard> = std::mem::take(&mut self.early)
            .into_iter()
            .filter_map(|mut b| {
                b.stage = b.stage.trim().to_string();
                if !valid_stage(&b.stage) {
                    return None;
                }
                b.units = b.units.iter().map(|u| text(u)).filter(|u| !u.is_empty()).take(10).collect();
                if b.units.is_empty() {
                    return None;
                }
                let units = b.units.clone();
                b.items = std::mem::take(&mut b.items)
                    .into_iter()
                    .filter(|(u, _)| units.contains(u))
                    .map(|(u, items)| (u, items.iter().map(|i| text(i)).filter(|i| !i.is_empty()).take(3).collect::<Vec<_>>()))
                    .filter(|(_, items)| !items.is_empty())
                    .collect();
                Some(b)
            })
            .collect();
        early.sort_by(|a, b| a.stage.cmp(&b.stage));
        early.truncate(8);
        self.early = early;
        self.tips = std::mem::take(&mut self.tips)
            .into_iter()
            .filter(|(k, _)| GUIDE_LANGS.contains(&k.as_str()))
            .map(|(k, v)| (k, v.iter().map(|t| text(t)).filter(|t| !t.is_empty()).take(10).collect::<Vec<_>>()))
            .filter(|(_, v)| !v.is_empty())
            .collect();
        self.name = clean_texts(std::mem::take(&mut self.name));
    }

    /// Nothing worth keeping: no plan, boards, tips, name or difficulty.
    fn is_empty(&self) -> bool {
        self.plan.is_empty() && self.early.is_empty() && self.tips.is_empty() && self.name.is_empty() && self.difficulty.is_none()
    }
}

/// One admin edit.
#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Edit {
    /// `build: None` removes the champion's build.
    Build { champion_id: i32, build: Option<MayhemBuild> },
    ItemTiers { tiers: Tiers },
    ChampionTiers { bracket: String, class: String, tiers: Tiers },
    /// Saves a template: `id` is the one to change (every set following it changes too), empty
    /// for a new one (or the one of that title).
    SaveTemplate { id: String, title: String, set: BuildSet },
    /// Removes a template; the sets that followed it stay, as their champions' own.
    DeleteTemplate { id: String },
    /// Gives exactly these champions a set following the template: adds it where missing and
    /// removes it from the others (a build left with nothing goes).
    LinkTemplate { id: String, champions: Vec<i32> },
    /// Saves our guide for a TFT comp; `guide: None` removes it.
    TftGuide { comp_id: String, guide: Option<TftGuide> },
    /// Moves a guide to another comp id (a comp's id changes between patches).
    RenameTftGuide { from: String, to: String },
}

/// Keeps known tiers only, each id once (the first place wins), and drops empty tiers.
fn clean(tiers: Tiers) -> Tiers {
    let mut seen = std::collections::HashSet::new();
    TIERS
        .iter()
        .filter_map(|t| {
            let ids: Vec<i32> = tiers.get(*t)?.iter().copied().filter(|id| seen.insert(*id)).collect();
            (!ids.is_empty()).then(|| (t.to_string(), ids))
        })
        .collect()
}

impl Content {
    /// The template's set, following it.
    fn template_set(&self, id: &str) -> Option<BuildSet> {
        let t = self.templates.iter().find(|t| t.id == id)?;
        Some(BuildSet { template: id.into(), ..t.set.clone() })
    }

    /// A set that no longer matches its template (edited for this champion) becomes the
    /// champion's own; so does one whose template is gone.
    fn check_links(&self, b: &mut MayhemBuild) {
        for s in &mut b.sets {
            if !s.template.is_empty() && !self.templates.iter().any(|t| t.id == s.template && t.set.same(s)) {
                s.template.clear();
            }
        }
    }

    /// Puts the template's set in every set following it.
    fn sync(&mut self, id: &str) {
        let Some(set) = self.template_set(id) else { return };
        for b in self.builds.values_mut() {
            let mut changed = false;
            for s in b.sets.iter_mut().filter(|s| s.template == id) {
                if *s != set {
                    *s = set.clone();
                    changed = true;
                }
            }
            if changed {
                b.tidy();
                b.updated = today();
            }
        }
    }

    fn apply(&mut self, edit: Edit) -> Result<()> {
        match edit {
            Edit::Build { champion_id, build } => match build
                .map(|mut b| {
                    b.tidy();
                    b
                })
                .filter(|b| !(b.starters.is_empty() && b.order.is_empty()))
            {
                Some(mut b) => {
                    self.check_links(&mut b);
                    b.updated = today();
                    self.builds.insert(champion_id, b);
                }
                None => {
                    self.builds.remove(&champion_id);
                }
            },
            Edit::ItemTiers { tiers } => self.item_tiers = clean(tiers),
            Edit::SaveTemplate { id, title, mut set } => {
                let title = title.trim().to_string();
                if title.is_empty() {
                    bail!("a template needs a title");
                }
                set.template.clear();
                set.retain(&|_| true);
                if set.is_empty() {
                    bail!("a template needs items");
                }
                let at = if id.is_empty() {
                    self.templates.iter().position(|t| t.title == title)
                } else {
                    Some(self.templates.iter().position(|t| t.id == id).ok_or_else(|| anyhow!("unknown template {id}"))?)
                };
                if self.templates.iter().enumerate().any(|(i, t)| t.title == title && Some(i) != at) {
                    bail!("a template named {title} exists");
                }
                let id = match at {
                    Some(i) => {
                        let t = &mut self.templates[i];
                        t.title = title;
                        t.set = set;
                        t.id.clone()
                    }
                    None => {
                        let base = chrono::Utc::now().timestamp_millis();
                        let id = (0..).map(|n| format!("t{:x}", base + n)).find(|id| !self.templates.iter().any(|t| &t.id == id)).unwrap_or_default();
                        self.templates.push(Template { id: id.clone(), title, set });
                        id
                    }
                };
                self.sync(&id);
            }
            Edit::DeleteTemplate { id } => {
                self.templates.retain(|t| t.id != id);
                for s in self.builds.values_mut().flat_map(|b| &mut b.sets) {
                    if s.template == id {
                        s.template.clear();
                    }
                }
            }
            Edit::LinkTemplate { id, champions } => {
                let Some(set) = self.template_set(&id) else { bail!("unknown template {id}") };
                let all: std::collections::BTreeSet<i32> = self.builds.keys().chain(&champions).copied().collect();
                for champion in all {
                    let want = champions.contains(&champion);
                    let b = self.builds.entry(champion).or_default();
                    let has = b.sets.iter().any(|s| s.template == id);
                    if want && !has {
                        b.own_sets();
                        b.sets.push(set.clone());
                    } else if !want && has {
                        b.sets.retain(|s| s.template != id);
                    } else {
                        continue;
                    }
                    b.tidy();
                    b.updated = today();
                    if b.sets.is_empty() {
                        self.builds.remove(&champion);
                    }
                }
            }
            Edit::TftGuide { comp_id, guide } => {
                let comp_id = comp_id.trim().to_string();
                if comp_id.is_empty() || comp_id.chars().count() > 200 {
                    bail!("a guide needs a comp id of 1 to 200 characters");
                }
                match guide {
                    Some(mut g) => {
                        g.tidy();
                        if g.is_empty() {
                            self.tft_guides.remove(&comp_id);
                        } else {
                            g.updated = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
                            self.tft_guides.insert(comp_id, g);
                        }
                    }
                    None => {
                        self.tft_guides.remove(&comp_id);
                    }
                }
            }
            Edit::RenameTftGuide { from, to } => {
                let to = to.trim().to_string();
                if to.is_empty() || to.chars().count() > 200 {
                    bail!("a guide needs a comp id of 1 to 200 characters");
                }
                if from != to {
                    if self.tft_guides.contains_key(&to) {
                        bail!("{to} already has a guide");
                    }
                    let g = self.tft_guides.remove(&from).ok_or_else(|| anyhow!("no guide for {from}"))?;
                    self.tft_guides.insert(to, g);
                }
            }
            Edit::ChampionTiers { bracket, class, tiers } => {
                if !BRACKETS.contains(&bracket.as_str()) {
                    bail!("unknown bracket {bracket}");
                }
                if !CLASSES.contains(&class.as_str()) {
                    bail!("unknown class {class}");
                }
                let tiers = clean(tiers);
                let classes = self.champion_tiers.entry(bracket.clone()).or_default();
                if tiers.is_empty() {
                    classes.remove(&class);
                } else {
                    classes.insert(class, tiers);
                }
                if classes.is_empty() {
                    self.champion_tiers.remove(&bracket);
                }
            }
        }
        self.updated = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        Ok(())
    }
}

// ---------------------------------------------------------------------------------------------
// Copies on disk

const SHIPPED: &str = include_str!("../data/content.json");

/// The repository branch: `content`, or `MATTOFESSOR_CONTENT_BRANCH` (to try publishing safely).
fn branch() -> String {
    std::env::var("MATTOFESSOR_CONTENT_BRANCH").ok().filter(|b| !b.is_empty()).unwrap_or_else(|| "content".into())
}

fn published_path() -> PathBuf {
    crate::paths::config_dir().join("content.json")
}

fn draft_path() -> PathBuf {
    crate::paths::config_dir().join("content-draft.json")
}

fn read(path: &PathBuf) -> Option<Content> {
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

fn write(path: &PathBuf, c: &Content) -> Result<()> {
    std::fs::write(path, serde_json::to_string_pretty(c)? + "\n")?;
    Ok(())
}

/// The newest published copy: the last one fetched or the shipped one.
fn published() -> Content {
    let shipped: Content = serde_json::from_str(SHIPPED).unwrap_or_default();
    match read(&published_path()) {
        Some(c) if c.updated >= shipped.updated => c,
        _ => shipped,
    }
}

static CURRENT: Mutex<Option<Content>> = Mutex::new(None);

/// The content in use: the admin's draft, else the newest published copy.
pub fn current() -> Content {
    CURRENT.lock().get_or_insert_with(|| draft().unwrap_or_else(published)).clone()
}

/// The admin's unpublished edits (none once this copy is known not to be the admin's).
fn draft() -> Option<Content> {
    if *ACCESS.lock() == Access::No {
        return None;
    }
    read(&draft_path())
}

pub fn build(champion_id: i32) -> Option<MayhemBuild> {
    current().builds.remove(&champion_id)
}

fn changed(c: Content) {
    *CURRENT.lock() = Some(c.clone());
    if let Some(core) = crate::core::get() {
        let _ = core.app.emit("content", c);
    }
}

// ---------------------------------------------------------------------------------------------
// Following the published copy

/// The published copy, unless its commit is the one read last time (`crate::branch`).
async fn fetch(seen: &mut Option<String>) -> Result<Option<Content>> {
    let Some(rev) = crate::branch::next(&branch(), seen).await else { return Ok(None) };
    let c = serde_json::from_slice(&crate::branch::file(&rev, FILE).await?).context("unreadable content.json")?;
    crate::branch::read_done(seen, &rev);
    Ok(Some(c))
}

/// Takes a newer published copy; the admin's draft stays in use until it is published.
fn receive(remote: Content) -> Result<()> {
    if remote.updated <= published().updated {
        return Ok(());
    }
    write(&published_path(), &remote)?;
    log::info!("content updated ({})", remote.updated);
    if draft().is_none() {
        changed(remote);
    }
    Ok(())
}

pub fn spawn() {
    tauri::async_runtime::spawn(async {
        loop {
            let a = tauri::async_runtime::spawn_blocking(check_access).await.unwrap_or(Access::Unknown);
            set_access(a);
            if a != Access::Unknown {
                break;
            }
            tokio::time::sleep(CHECK_EVERY).await;
        }
    });
    tauri::async_runtime::spawn(async {
        tokio::time::sleep(Duration::from_secs(3)).await;
        let mut seen: Option<String> = None;
        loop {
            match fetch(&mut seen).await {
                Ok(Some(c)) => {
                    if let Err(e) = receive(c) {
                        log::warn!("content: {e:#}");
                    }
                }
                Ok(None) => {}
                Err(e) => log::info!("content check: {e:#}"),
            }
            if can_edit() && draft_path().exists() && *PUBLISH.lock() == Publish::Failed {
                schedule_publish();
            }
            tokio::time::sleep(CHECK_EVERY).await;
        }
    });
}

// ---------------------------------------------------------------------------------------------
// Admin: who it is

#[derive(Clone, Copy, Debug, PartialEq)]
enum Access {
    /// Not asked yet, or GitHub could not answer.
    Unknown,
    Yes,
    No,
}

static ACCESS: Mutex<Access> = Mutex::new(Access::Unknown);

/// Whether this copy is the admin's: its GitHub CLI account can push to the repository.
pub fn can_edit() -> bool {
    *ACCESS.lock() == Access::Yes
}

/// Asks GitHub whether the GitHub CLI's account can push here. Without the CLI or signed in to
/// no account the answer is no; when GitHub cannot be reached it stays open for the next try.
fn check_access() -> Access {
    match gh_api(&[&format!("repos/{REPO}"), "--jq", ".permissions.push"], None) {
        Ok(push) if push == "true" => Access::Yes,
        Ok(_) => Access::No,
        Err(e) if e.is::<GhUnusable>() => {
            log::info!("admin check: {e}");
            Access::No
        }
        Err(e) => {
            log::info!("admin check: {e:#}");
            Access::Unknown
        }
    }
}

fn set_access(a: Access) {
    let was = std::mem::replace(&mut *ACCESS.lock(), a);
    log::info!("admin: {a:?}");
    if a == Access::No && was != Access::No && draft_path().exists() {
        // Edits left from when this copy could publish no longer apply.
        changed(published());
    }
    if let Some(core) = crate::core::get() {
        let _ = core.app.emit("content-status", status());
    }
}

// ---------------------------------------------------------------------------------------------
// Admin: edit and publish

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Publish {
    /// Nothing waits.
    Done,
    /// An edit waits to go out.
    Waiting,
    Publishing,
    Failed,
}

static PUBLISH: Mutex<Publish> = Mutex::new(Publish::Done);
static LAST_ERROR: Mutex<String> = Mutex::new(String::new());
/// Bumped by each edit, so only the last of a quick run publishes.
static EDITS: AtomicU64 = AtomicU64::new(0);
static PUBLISHING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub publish: Publish,
    pub error: String,
    /// Whether this copy is the admin's (see `can_edit`).
    pub can_edit: bool,
}

pub fn status() -> Status {
    let mut publish = *PUBLISH.lock();
    if publish == Publish::Done && draft_path().exists() {
        publish = Publish::Waiting;
    }
    Status { publish, error: LAST_ERROR.lock().clone(), can_edit: can_edit() }
}

fn set_publish(p: Publish, error: String) {
    *PUBLISH.lock() = p;
    *LAST_ERROR.lock() = error;
    if let Some(core) = crate::core::get() {
        let _ = core.app.emit("content-status", status());
    }
}

/// Applies an admin edit to the draft and publishes it shortly; returns the content now in use.
pub fn edit(e: Edit) -> Result<Content> {
    if !can_edit() {
        bail!("Only the admin can edit");
    }
    let mut c = current();
    c.apply(e)?;
    write(&draft_path(), &c)?;
    changed(c.clone());
    schedule_publish();
    Ok(c)
}

pub fn schedule_publish() {
    if !can_edit() {
        return;
    }
    let n = EDITS.fetch_add(1, Ordering::SeqCst) + 1;
    set_publish(Publish::Waiting, String::new());
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(PUBLISH_AFTER).await;
        if EDITS.load(Ordering::SeqCst) == n {
            publish().await;
        }
    });
}

async fn publish() {
    let _one = PUBLISHING.lock().await;
    let Some(draft) = read(&draft_path()) else {
        set_publish(Publish::Done, String::new());
        return;
    };
    set_publish(Publish::Publishing, String::new());
    let result = tauri::async_runtime::spawn_blocking({
        let draft = draft.clone();
        move || put(&draft)
    })
    .await
    .map_err(|e| anyhow!("{e}"))
    .and_then(|r| r);
    match result {
        Ok(()) => {
            let _ = write(&published_path(), &draft);
            // A newer edit made while this one went out stays as the draft.
            if read(&draft_path()).as_ref() == Some(&draft) {
                let _ = std::fs::remove_file(draft_path());
            }
            log::info!("content published ({})", draft.updated);
            set_publish(if draft_path().exists() { Publish::Waiting } else { Publish::Done }, String::new());
        }
        Err(e) => {
            log::warn!("content publish: {e:#}");
            set_publish(Publish::Failed, format!("{e:#}"));
        }
    }
}

/// Where the GitHub CLI's installers put it. An app started from Finder or the Dock gets a short
/// PATH without Homebrew's folders.
#[cfg(windows)]
const GH_INSTALLED: &[&str] = &[r"C:\Program Files\GitHub CLI\gh.exe"];
#[cfg(not(windows))]
const GH_INSTALLED: &[&str] = &["/opt/homebrew/bin/gh", "/usr/local/bin/gh"];
const GH_EXE: &str = if cfg!(windows) { "gh.exe" } else { "gh" };

/// The GitHub CLI, from PATH or where its installer puts it.
fn gh() -> std::process::Command {
    let exe = if which_gh() {
        PathBuf::from("gh")
    } else {
        GH_INSTALLED.iter().map(PathBuf::from).find(|p| p.is_file()).unwrap_or_else(|| PathBuf::from(GH_INSTALLED[0]))
    };
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut cmd = std::process::Command::new(exe);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt as _;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn which_gh() -> bool {
    std::env::var_os("PATH").is_some_and(|p| std::env::split_paths(&p).any(|d| d.join(GH_EXE).is_file()))
}

/// The GitHub CLI cannot act for anyone here: not installed, or signed in to no account.
#[derive(Debug)]
struct GhUnusable(&'static str);

impl std::fmt::Display for GhUnusable {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.0)
    }
}

impl std::error::Error for GhUnusable {}

/// Runs `gh api` and returns its output; `input` goes to its standard input.
fn gh_api(args: &[&str], input: Option<&str>) -> Result<String> {
    use std::io::Write as _;
    use std::process::Stdio;
    let mut child = gh()
        .arg("api")
        .args(args)
        .stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| GhUnusable("GitHub CLI (gh) is not installed"))?;
    if let (Some(text), Some(mut stdin)) = (input, child.stdin.take()) {
        stdin.write_all(text.as_bytes())?;
    }
    let out = child.wait_with_output()?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        // Signed out, or a token GitHub no longer takes.
        if err.contains("auth login") || err.contains("HTTP 401") {
            return Err(GhUnusable("GitHub CLI is not signed in (run gh auth login)").into());
        }
        bail!("{}", err.trim());
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// Writes the content file on the branch (GitHub's contents API).
fn put(c: &Content) -> Result<()> {
    let branch = branch();
    // The current file's id: GitHub needs it to replace the file (none when it is new).
    let sha = gh_api(&[&format!("repos/{REPO}/contents/{FILE}?ref={branch}"), "--jq", ".sha"], None).ok();
    let body = serde_json::json!({
        "message": format!("Update content ({})", c.updated),
        "content": base64::engine::general_purpose::STANDARD.encode(serde_json::to_string_pretty(c)? + "\n"),
        "branch": branch,
        "sha": sha,
    });
    gh_api(&["-X", "PUT", &format!("repos/{REPO}/contents/{FILE}"), "--input", "-", "--jq", ".commit.sha"], Some(&body.to_string()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tiers(rows: &[(&str, &[i32])]) -> Tiers {
        rows.iter().map(|(t, ids)| (t.to_string(), ids.to_vec())).collect()
    }

    #[test]
    fn tiers_keep_each_id_once_and_drop_empty_rows() {
        let t = clean(tiers(&[("S", &[1, 2]), ("A", &[2, 3]), ("B", &[]), ("Z", &[4])]));
        assert_eq!(t, tiers(&[("S", &[1, 2]), ("A", &[3])]));
    }

    #[test]
    fn edits_change_content_and_its_time() {
        let mut c = Content::default();
        let b = MayhemBuild { order: vec![3031], ..Default::default() };
        c.apply(Edit::Build { champion_id: 222, build: Some(b) }).unwrap();
        assert!(!c.updated.is_empty() && !c.builds[&222].updated.is_empty());
        c.apply(Edit::Build { champion_id: 222, build: Some(MayhemBuild::default()) }).unwrap();
        assert!(c.builds.is_empty(), "an empty build removes it");
        let mage = |bracket: &str, t: Tiers| Edit::ChampionTiers { bracket: bracket.into(), class: "Mage".into(), tiers: t };
        c.apply(mage("high", tiers(&[("S", &[1])]))).unwrap();
        c.apply(mage("casual", tiers(&[("D", &[1])]))).unwrap();
        assert_eq!(c.champion_tiers["high"]["Mage"]["S"], [1]);
        assert_eq!(c.champion_tiers["casual"]["Mage"]["D"], [1], "each bracket has its own");
        c.apply(mage("high", Tiers::new())).unwrap();
        assert!(!c.champion_tiers.contains_key("high"), "an empty bracket goes");
        assert!(c.apply(mage("all", Tiers::new())).is_err());
        assert!(c.apply(Edit::ChampionTiers { bracket: "mid".into(), class: "Jungler".into(), tiers: Tiers::new() }).is_err());
    }

    #[test]
    fn builds_fill_the_lists_older_apps_read() {
        let set = |name: &str, boots: Vec<i32>, items: Vec<Vec<i32>>| BuildSet {
            name: name.into(),
            starters: vec![1055],
            boots,
            items,
            situational: vec![3026],
            note: name.into(),
            ..Default::default()
        };
        let b = MayhemBuild {
            sets: vec![
                BuildSet { name: "empty".into(), ..Default::default() },
                set("@crit", vec![3006, 3047], vec![vec![3031, 6672], vec![], vec![3036], vec![3026, 6676]]),
                set("@tank", vec![3047], vec![vec![3143]]),
            ],
            ..Default::default()
        };
        let mut c = Content::default();
        c.apply(Edit::Build { champion_id: 1, build: Some(b) }).unwrap();
        let b = &c.builds[&1];
        assert_eq!(b.sets.len(), 2, "an empty build goes");
        assert_eq!(b.sets[0].items, [vec![3031, 6672], vec![3036], vec![3026, 6676]], "so do empty choices");
        assert_eq!(b.order, [3006, 3031, 3036, 3026], "first boots, then each first choice");
        assert_eq!(b.situational, [6672, 6676], "the other choices and the situational items, each once");
        assert_eq!((b.starters.as_slice(), b.note.as_str()), ([1055].as_slice(), "@crit"));

        let mut c = Content::default();
        let empty = MayhemBuild { sets: vec![BuildSet { name: "x".into(), ..Default::default() }], ..Default::default() };
        c.apply(Edit::Build { champion_id: 1, build: Some(empty) }).unwrap();
        assert!(c.builds.is_empty(), "a build with nothing in it is removed");
        let old: MayhemBuild = serde_json::from_str(r#"{"order": [3031]}"#).unwrap();
        assert!(old.sets.is_empty() && !serde_json::to_string(&old).unwrap().contains("sets"));
    }

    #[test]
    fn templates_follow_their_champions() {
        let mut c = Content::default();
        let tank = |ids: &[i32]| BuildSet { name: "@tank".into(), boots: vec![3047], items: ids.iter().map(|id| vec![*id]).collect(), ..Default::default() };
        let save = |c: &mut Content, id: &str, title: &str, s: BuildSet| c.apply(Edit::SaveTemplate { id: id.into(), title: title.into(), set: s });
        save(&mut c, "", " 坦克通用 ", tank(&[3143, 3075])).unwrap();
        let id = c.templates[0].id.clone();
        assert_eq!(c.templates[0].title, "坦克通用");
        assert!(save(&mut c, "", "空", BuildSet::default()).is_err(), "a template needs items");

        // A champion with its own build gets the template as one more set; one without gets a build.
        let own = BuildSet { name: "mine".into(), items: vec![vec![3068]], ..Default::default() };
        c.apply(Edit::Build { champion_id: 1, build: Some(MayhemBuild { sets: vec![own], ..Default::default() }) }).unwrap();
        c.apply(Edit::LinkTemplate { id: id.clone(), champions: vec![1, 2, 3] }).unwrap();
        assert_eq!(c.builds[&1].sets.len(), 2);
        assert_eq!(c.builds[&2].order, [3047, 3143, 3075], "the flat lists are filled");

        // Changing the template changes every set that follows it.
        save(&mut c, &id, "坦克通用", tank(&[3143, 3065])).unwrap();
        for champion in [1, 2, 3] {
            let s = c.builds[&champion].sets.iter().find(|s| s.template == id).unwrap();
            assert_eq!(s.items, [vec![3143], vec![3065]]);
        }
        assert_eq!(c.builds[&2].order, [3047, 3143, 3065]);

        // Saved unchanged, a set stays linked; edited for its champion, it becomes its own.
        let mut b = c.builds[&2].clone();
        c.apply(Edit::Build { champion_id: 2, build: Some(b.clone()) }).unwrap();
        assert_eq!(c.builds[&2].sets[0].template, id);
        b.sets[0].items.push(vec![3068]);
        c.apply(Edit::Build { champion_id: 2, build: Some(b) }).unwrap();
        assert_eq!(c.builds[&2].sets[0].template, "");
        save(&mut c, &id, "坦克通用", tank(&[3075])).unwrap();
        assert_eq!(c.builds[&2].sets[0].items.len(), 3, "its own set no longer changes");

        // Unlinking removes the template's set, and a build left with nothing.
        c.apply(Edit::LinkTemplate { id: id.clone(), champions: vec![1] }).unwrap();
        assert!(!c.builds.contains_key(&3));
        assert!(c.builds.contains_key(&2), "champion 2's set is its own now");
        assert_eq!(c.builds[&1].sets.len(), 2);

        // A second template cannot take a used title; removing one leaves its sets as own.
        assert!(save(&mut c, "", "爆穿通用", tank(&[3142])).is_ok());
        let other = c.templates[1].id.clone();
        assert!(save(&mut c, &other, "坦克通用", tank(&[3142])).is_err());
        c.apply(Edit::DeleteTemplate { id: id.clone() }).unwrap();
        assert_eq!(c.templates.len(), 1);
        assert!(c.builds[&1].sets.iter().all(|s| s.template.is_empty()) && c.builds[&1].sets.len() == 2);

        let e: Edit = serde_json::from_str(r#"{"kind": "linkTemplate", "id": "t1", "champions": [1]}"#).unwrap();
        assert!(matches!(e, Edit::LinkTemplate { champions, .. } if champions == [1]));
    }

    #[test]
    fn edits_read_from_the_page() {
        let e: Edit = serde_json::from_str(r#"{"kind": "championTiers", "bracket": "mid", "class": "Tank", "tiers": {"S": [1]}}"#).unwrap();
        assert!(matches!(e, Edit::ChampionTiers { bracket, class, .. } if bracket == "mid" && class == "Tank"));
        let e: Edit = serde_json::from_str(r#"{"kind": "build", "championId": 7, "build": null}"#).unwrap();
        assert!(matches!(e, Edit::Build { champion_id: 7, build: None }));
    }

    #[test]
    fn content_file_round_trips() {
        let shipped: Content = serde_json::from_str(SHIPPED).unwrap();
        let text = serde_json::to_string(&shipped).unwrap();
        assert_eq!(serde_json::from_str::<Content>(&text).unwrap(), shipped);
        let c: Content = serde_json::from_str(r#"{"builds": {"1": {"order": [3089]}}}"#).unwrap();
        assert_eq!(c.builds[&1].order, [3089]);
        assert!(!serde_json::to_string(&c).unwrap().contains(r#""championTiers""#), "no old key when there was none");
        // A field from a newer version survives a round trip through this one.
        let c: Content = serde_json::from_str(r#"{"updated": "x", "futureThing": {"a": [1]}}"#).unwrap();
        assert!(serde_json::to_string(&c).unwrap().contains(r#""futureThing":{"a":[1]}"#));
        // Older apps' all-players champion tiers are passed on as they are.
        let c: Content = serde_json::from_str(r#"{"championTiers": {"Mage": {"S": [1]}}, "championTiersByBracket": {"mid": {"Tank": {"A": [2]}}}}"#).unwrap();
        assert_eq!(c.champion_tiers["mid"]["Tank"]["A"], [2]);
        assert!(serde_json::to_string(&c).unwrap().contains(r#""championTiers":{"Mage":{"S":[1]}}"#));
    }

    fn guide() -> TftGuide {
        let step = |stage: &str, action: &str, level: Option<u8>, en: &str| PlanStep {
            stage: stage.into(),
            action: action.into(),
            level,
            note: [("en".to_string(), en.to_string())].into(),
            ..Default::default()
        };
        TftGuide {
            patch: "16.24".into(),
            difficulty: Some("medium".into()),
            plan: vec![step("3-1", "roll", None, " roll down "), step("2-1", "level", Some(5), "level up"), step("4-1", "level", Some(12), "bad level"), step("0-1", "hold", None, "x"), step("2-5", "dance", None, "x")],
            early: vec![EarlyBoard {
                stage: "2-1".into(),
                units: vec!["TFT19_Xayah".into(), " ".into(), "TFT19_Ahri".into()],
                items: [("TFT19_Xayah".to_string(), vec!["a".into(), "b".into(), "c".into(), "d".into()]), ("Gone".to_string(), vec!["z".into()])].into(),
                ..Default::default()
            }],
            tips: [("en".to_string(), vec![" tip ".into(), "".into()]), ("de".to_string(), vec!["nein".into()])].into(),
            name: [("xx".to_string(), "bad".to_string())].into(),
            ..Default::default()
        }
    }

    #[test]
    fn tft_guides_are_cleaned_and_saved() {
        let mut c = Content::default();
        c.apply(Edit::TftGuide { comp_id: "A~B".into(), guide: Some(guide()) }).unwrap();
        let g = &c.tft_guides["A~B"];
        assert!(!g.updated.is_empty());
        assert_eq!(g.difficulty.as_deref(), Some("medium"));
        let stages: Vec<_> = g.plan.iter().map(|s| (s.stage.as_str(), s.level)).collect();
        assert_eq!(stages, [("2-1", Some(5)), ("3-1", None), ("4-1", None)], "bad stages and actions go, bad levels clear, sorted");
        assert_eq!(g.plan[1].note["en"], "roll down");
        assert_eq!(g.early[0].units, ["TFT19_Xayah", "TFT19_Ahri"]);
        assert_eq!(g.early[0].items.len(), 1);
        assert_eq!(g.early[0].items["TFT19_Xayah"], ["a", "b", "c"]);
        assert_eq!(g.tips.keys().collect::<Vec<_>>(), ["en"]);
        assert_eq!(g.tips["en"], ["tip"]);
        assert!(g.name.is_empty());
        let bad = TftGuide { difficulty: Some("brutal".into()), ..guide() };
        c.apply(Edit::TftGuide { comp_id: "C".into(), guide: Some(bad) }).unwrap();
        assert_eq!(c.tft_guides["C"].difficulty, None);
    }

    #[test]
    fn tft_guide_limits_removal_and_rename() {
        let mut c = Content::default();
        let long = "x".repeat(500);
        let mut g = TftGuide {
            plan: (0..30).map(|i| PlanStep { stage: format!("{}-{}", 1 + i / 7, 1 + i % 7), action: "hold".into(), ..Default::default() }).collect(),
            early: (0..12).map(|i| EarlyBoard { stage: format!("2-{}", 1 + i % 7), units: (0..15).map(|u| format!("u{u}")).collect(), ..Default::default() }).collect(),
            tips: [("en".to_string(), (0..15).map(|i| format!("t{i}")).collect())].into(),
            ..Default::default()
        };
        g.name.insert("zh-TW".into(), long);
        c.apply(Edit::TftGuide { comp_id: "A".into(), guide: Some(g) }).unwrap();
        let g = &c.tft_guides["A"];
        assert_eq!((g.plan.len(), g.early.len(), g.early[0].units.len(), g.tips["en"].len()), (20, 8, 10, 10));
        assert_eq!(g.name["zh-TW"].chars().count(), 300);
        assert!(c.apply(Edit::TftGuide { comp_id: "x".repeat(201), guide: None }).is_err());

        c.apply(Edit::TftGuide { comp_id: "B".into(), guide: Some(guide()) }).unwrap();
        assert!(c.apply(Edit::RenameTftGuide { from: "A".into(), to: "B".into() }).is_err(), "target taken");
        assert!(c.apply(Edit::RenameTftGuide { from: "Z".into(), to: "Y".into() }).is_err(), "nothing to move");
        c.apply(Edit::RenameTftGuide { from: "A".into(), to: "A2".into() }).unwrap();
        assert!(c.tft_guides.contains_key("A2") && !c.tft_guides.contains_key("A"));

        c.apply(Edit::TftGuide { comp_id: "B".into(), guide: Some(TftGuide { patch: "16.24".into(), ..Default::default() }) }).unwrap();
        assert!(!c.tft_guides.contains_key("B"), "a guide left empty is removed");
        c.apply(Edit::TftGuide { comp_id: "A2".into(), guide: None }).unwrap();
        assert!(c.tft_guides.is_empty());
        let e: Edit = serde_json::from_str(r#"{"kind": "renameTftGuide", "from": "a", "to": "b"}"#).unwrap();
        assert!(matches!(e, Edit::RenameTftGuide { .. }));
        let e: Edit = serde_json::from_str(r#"{"kind": "tftGuide", "compId": "a", "guide": null}"#).unwrap();
        assert!(matches!(e, Edit::TftGuide { guide: None, .. }));
    }

    #[test]
    fn tft_guides_round_trip_and_older_files_stay_clean() {
        let mut c = Content::default();
        c.apply(Edit::TftGuide { comp_id: "A".into(), guide: Some(guide()) }).unwrap();
        let text = serde_json::to_string(&c).unwrap();
        assert!(text.contains(r#""tftGuides""#));
        assert_eq!(serde_json::from_str::<Content>(&text).unwrap(), c);
        let with_future = r#"{"tftGuides": {"A": {"patch": "1", "plan": [{"stage": "2-1", "action": "hold", "futureStep": 1}], "futureThing": [2]}}}"#;
        let c: Content = serde_json::from_str(with_future).unwrap();
        let out = serde_json::to_string(&c).unwrap();
        assert!(out.contains(r#""futureThing":[2]"#) && out.contains(r#""futureStep":1"#));
        let old: Content = serde_json::from_str(r#"{"builds": {"1": {"order": [3089]}}}"#).unwrap();
        assert!(old.tft_guides.is_empty() && !serde_json::to_string(&old).unwrap().contains("tftGuides"));
    }
}

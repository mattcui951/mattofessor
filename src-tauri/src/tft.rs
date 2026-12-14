//! Teamfight Tactics comp statistics: the `tft` branch of this repository, written by
//! .github/workflows/tft-data.yml (tools/tft). It holds `index.json` (what exists and when each
//! source was fetched) and `<patch>/<region>/<tier>.json` (the comps of one rank group).
//!
//! The branch is checked at most every 10 minutes (and `index.json` read at its latest commit
//! only when the commit changed). A tier file is downloaded only when the index's `fetchedAt` for
//! its source differs from the copy kept on disk; otherwise the disk copy is used. Every copy is
//! kept in the app's data folder (`tft/`), so the last good one works offline (`stale: true`).
//! Other files the index lists (`"file"` keys: statistics, set data, history) are read the same way
//! through `file`. The JSON goes to the page as it is. A file whose `schema` this app does not know is refused
//! with an error starting `tft.schema` (the page says to update the app).

use anyhow::{anyhow, bail, Context as _, Result};
use serde::Serialize;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::{Duration, Instant};

/// The file layout this app reads (`schema` in `index.json` and in every tier file).
pub const SUPPORTED_SCHEMA: u64 = 1;
/// How often the branch is looked at.
const CHECK_EVERY: Duration = Duration::from_secs(10 * 60);
/// After a failed check (offline), how soon the next call tries again.
const RETRY_AFTER: Duration = Duration::from_secs(60);
const INDEX: &str = "index.json";

#[derive(Clone, Debug, Serialize)]
pub struct IndexReply {
    pub index: Value,
    pub stale: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct TierReply {
    pub data: Value,
    pub stale: bool,
}

/// Where the branch's files come from (the network; a stand-in in tests).
trait Source {
    /// The commit to read next: none when it is the one already read (`seen`).
    async fn latest(&self, seen: &Option<String>) -> Option<String>;
    async fn file(&self, rev: &str, name: &str) -> Result<Vec<u8>>;
}

struct Github;

impl Source for Github {
    async fn latest(&self, seen: &Option<String>) -> Option<String> {
        crate::branch::next(&branch(), seen).await
    }
    async fn file(&self, rev: &str, name: &str) -> Result<Vec<u8>> {
        crate::branch::file(rev, name).await
    }
}

/// The branch: `tft`, or `MATTOFESSOR_TFT_BRANCH` (to try a test branch).
fn branch() -> String {
    std::env::var("MATTOFESSOR_TFT_BRANCH").ok().filter(|b| !b.is_empty()).unwrap_or_else(|| "tft".into())
}

#[derive(Default)]
struct State {
    /// When the branch was last looked at (a failed look counts, retried after `RETRY_AFTER`).
    checked: Option<Instant>,
    online: bool,
    /// The commit (or the branch) tier files are read at.
    rev: Option<String>,
    index: Option<Value>,
    /// The disk copy of the index was looked for.
    disk_read: bool,
}

struct Tft {
    dir: PathBuf,
    check_every: Duration,
    state: tokio::sync::Mutex<State>,
}

fn global() -> &'static Tft {
    static T: OnceLock<Tft> = OnceLock::new();
    T.get_or_init(|| Tft::new(crate::paths::config_dir().join("tft"), CHECK_EVERY))
}

fn schema_error(what: &str, found: Option<u64>) -> anyhow::Error {
    match found {
        Some(v) => anyhow!("tft.schema: {what} has schema {v}, this app reads {SUPPORTED_SCHEMA}"),
        None => anyhow!("tft.schema: {what} has no schema"),
    }
}

fn check_schema(v: &Value, what: &str) -> Result<()> {
    match v.get("schema").and_then(Value::as_u64) {
        Some(SUPPORTED_SCHEMA) => Ok(()),
        other => Err(schema_error(what, other)),
    }
}

fn parse(bytes: &[u8], what: &str) -> Result<Value> {
    let v: Value = serde_json::from_slice(bytes).with_context(|| format!("{what} is not JSON"))?;
    check_schema(&v, what)?;
    Ok(v)
}

/// `^\d+\.\d+/[a-z]+/[a-z_]+\.json$`: the only paths read from the branch.
fn valid_path(p: &str) -> bool {
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    let mut parts = p.split('/');
    let (Some(patch), Some(region), Some(file), None) = (parts.next(), parts.next(), parts.next(), parts.next()) else { return false };
    let Some((major, minor)) = patch.split_once('.') else { return false };
    let Some(tier) = file.strip_suffix(".json") else { return false };
    digits(major) && digits(minor) && !region.is_empty() && region.bytes().all(|b| b.is_ascii_lowercase()) && !tier.is_empty() && tier.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')
}

/// Any file the index may list: `<patch>/set.json`, `<patch>/<region>/<name>.stats.json`,
/// `history/<region>/<tier>.json`, ...: two or three segments of lowercase letters, digits, `_`
/// and inner dots, the last one ending `.json`. Nothing that climbs out of the data folder.
fn valid_file_path(p: &str) -> bool {
    let parts: Vec<&str> = p.split('/').collect();
    let segment = |s: &str| {
        !s.is_empty() && s.len() <= 40 && !s.starts_with('.') && !s.contains("..") && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'.')
    };
    (2..=3).contains(&parts.len()) && parts.iter().all(|s| segment(s)) && parts.last().is_some_and(|f| f.len() > 5 && f.ends_with(".json"))
}

/// Whether `path` is the value of a `file` key anywhere in the index.
fn listed(v: &Value, path: &str) -> bool {
    match v {
        Value::Object(m) => m.iter().any(|(k, x)| (k == "file" && x.as_str() == Some(path)) || listed(x, path)),
        Value::Array(a) => a.iter().any(|x| listed(x, path)),
        _ => false,
    }
}

/// What tells that a listed file may have changed: for files under a patch, the `fetchedAt` of the
/// file's own source (`<patch>/<region>/...`: CN and the Riot regions update apart), else of any
/// source of the patch (`<patch>/set.json`); else the index's `updatedAt` (history files).
fn stamp(index: &Value, path: &str) -> String {
    let mut parts = path.split('/');
    let first = parts.next().unwrap_or_default();
    let region = parts.next().unwrap_or_default();
    index
        .get("patches")
        .and_then(Value::as_array)
        .and_then(|ps| ps.iter().find(|p| p.get("patch").and_then(Value::as_str) == Some(first)))
        .and_then(|p| p.get("sources"))
        .and_then(Value::as_object)
        .and_then(|m| {
            fn at(s: &Value) -> Option<&str> {
                s.get("fetchedAt").and_then(Value::as_str)
            }
            m.get(region).and_then(at).or_else(|| m.values().find_map(at))
        })
        .or_else(|| index.get("updatedAt").and_then(Value::as_str))
        .unwrap_or_default()
        .to_string()
}

/// A request's names are plain words before they reach a path.
fn valid_request(patch: &str, region: &str, tier: &str) -> bool {
    valid_path(&format!("{patch}/{region}/{tier}.json"))
}

fn write_atomic(path: &std::path::Path, bytes: &[u8]) -> Result<()> {
    if let Some(d) = path.parent() {
        std::fs::create_dir_all(d)?;
    }
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, bytes)?;
    std::fs::rename(&tmp, path)?;
    Ok(())
}

impl Tft {
    fn new(dir: PathBuf, check_every: Duration) -> Tft {
        Tft { dir, check_every, state: tokio::sync::Mutex::new(State::default()) }
    }

    /// The index (the last good copy when the branch cannot be read) and whether it is stale.
    async fn index<S: Source>(&self, src: &S) -> Result<IndexReply> {
        let mut st = self.state.lock().await;
        let (index, stale) = self.current_index(src, &mut st).await?;
        Ok(IndexReply { index, stale })
    }

    async fn current_index<S: Source>(&self, src: &S, st: &mut State) -> Result<(Value, bool)> {
        if !st.disk_read {
            st.disk_read = true;
            if let Some(i) = std::fs::read(self.dir.join(INDEX)).ok().and_then(|b| parse(&b, INDEX).ok()) {
                st.index = Some(i);
            }
        }
        let wait = if st.online { self.check_every } else { RETRY_AFTER.min(self.check_every) };
        if st.checked.is_none_or(|t| t.elapsed() >= wait) {
            match self.refresh(src, st).await {
                Ok(()) => st.online = true,
                // A file this app cannot read is no reason to show an older copy.
                Err(e) if e.to_string().starts_with("tft.schema") => return Err(e),
                Err(e) => {
                    log::info!("tft branch: {e:#}");
                    st.online = false;
                }
            }
            st.checked = Some(Instant::now());
        }
        match &st.index {
            Some(i) => Ok((i.clone(), !st.online)),
            None => bail!("tft.offline: the TFT statistics are not available yet (no connection and nothing saved)"),
        }
    }

    /// Reads `index.json` when the branch has a new commit.
    async fn refresh<S: Source>(&self, src: &S, st: &mut State) -> Result<()> {
        let Some(rev) = src.latest(&st.rev).await else { return Ok(()) };
        let bytes = src.file(&rev, INDEX).await?;
        let index = parse(&bytes, INDEX)?;
        if let Err(e) = write_atomic(&self.dir.join(INDEX), &bytes) {
            log::warn!("tft: saving {INDEX}: {e:#}");
        }
        st.index = Some(index);
        st.rev = Some(rev);
        Ok(())
    }

    /// One tier file, from the disk copy unless the index says its source was fetched again.
    async fn tier<S: Source>(&self, src: &S, patch: &str, region: &str, tier: &str) -> Result<TierReply> {
        if !valid_request(patch, region, tier) {
            bail!("tft: unknown {patch}/{region}/{tier}");
        }
        let mut st = self.state.lock().await;
        let (index, stale) = self.current_index(src, &mut st).await?;
        let entry = index
            .get("patches")
            .and_then(Value::as_array)
            .and_then(|ps| ps.iter().find(|p| p.get("patch").and_then(Value::as_str) == Some(patch)))
            .and_then(|p| p.pointer(&format!("/sources/{region}")))
            .ok_or_else(|| anyhow!("tft: unknown patch or region {patch}/{region}"))?;
        let file = entry.pointer(&format!("/tiers/{tier}/file")).and_then(Value::as_str).ok_or_else(|| anyhow!("tft: unknown tier {patch}/{region}/{tier}"))?;
        let want = format!("{patch}/{region}/{tier}.json");
        if !valid_path(file) || file != want {
            bail!("tft: the index names {file:?} for {want}");
        }
        let fetched_at = entry.get("fetchedAt").and_then(Value::as_str).unwrap_or_default().to_string();
        let rev = st.rev.clone();
        self.load(src, rev, file, fetched_at, stale).await
    }

    /// Any file the current index lists (see `valid_file_path`), from the disk copy unless the
    /// index says it may have changed.
    async fn file<S: Source>(&self, src: &S, path: &str) -> Result<TierReply> {
        if !valid_file_path(path) {
            bail!("tft: unknown file {path:?}");
        }
        let mut st = self.state.lock().await;
        let (index, stale) = self.current_index(src, &mut st).await?;
        if !listed(&index, path) {
            bail!("tft: {path} is not listed in the index");
        }
        let rev = st.rev.clone();
        self.load(src, rev, path, stamp(&index, path), stale).await
    }

    /// The file's disk copy when it was saved for the same `fetched_at`, else a download (saved
    /// for next time); the last saved copy, stale, when the download fails.
    async fn load<S: Source>(&self, src: &S, rev: Option<String>, file: &str, fetched_at: String, stale: bool) -> Result<TierReply> {
        let path = self.dir.join(file);
        let cached = read_cached(&path);
        if let Some((at, data)) = &cached {
            if *at == fetched_at && !fetched_at.is_empty() {
                return Ok(TierReply { data: data.clone(), stale });
            }
        }
        let rev = rev.unwrap_or_else(branch);
        let downloaded = async {
            let bytes = src.file(&rev, file).await?;
            let data = parse(&bytes, file)?;
            Ok::<_, anyhow::Error>(data)
        }
        .await;
        match downloaded {
            Ok(data) => {
                let envelope = json!({ "fetchedAt": fetched_at, "data": data });
                if let Err(e) = write_atomic(&path, &serde_json::to_vec(&envelope)?) {
                    log::warn!("tft: saving {file}: {e:#}");
                }
                Ok(TierReply { data, stale })
            }
            Err(e) if e.to_string().starts_with("tft.schema") => Err(e),
            Err(e) => match cached {
                Some((_, data)) => {
                    log::info!("tft: {file}: {e:#}; using the saved copy");
                    Ok(TierReply { data, stale: true })
                }
                None => Err(e.context(format!("tft.offline: {file} is not saved and could not be downloaded"))),
            },
        }
    }
}

/// A saved tier file: when its source was fetched, and the data (none when unreadable or of
/// another schema).
fn read_cached(path: &std::path::Path) -> Option<(String, Value)> {
    let v: Value = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
    let at = v.get("fetchedAt")?.as_str()?.to_string();
    let data = v.get("data")?.clone();
    check_schema(&data, "saved file").ok()?;
    Some((at, data))
}

pub async fn index() -> Result<IndexReply> {
    global().index(&Github).await
}

pub async fn tier(patch: &str, region: &str, tier: &str) -> Result<TierReply> {
    global().tier(&Github, patch, region, tier).await
}

/// Any file the index lists: statistics, the set's data, history (`tft_file`).
pub async fn file(path: &str) -> Result<TierReply> {
    global().file(&Github, path).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::Mutex;

    #[derive(Default)]
    struct Fake {
        commit: Mutex<String>,
        files: Mutex<HashMap<String, String>>,
        fallback: AtomicBool,
        offline: AtomicBool,
        downloads: AtomicUsize,
    }

    impl Fake {
        fn set(&self, name: &str, text: &str) {
            self.files.lock().unwrap().insert(name.into(), text.into());
        }
    }

    impl Source for Fake {
        async fn latest(&self, seen: &Option<String>) -> Option<String> {
            if self.fallback.load(Ordering::Relaxed) || self.offline.load(Ordering::Relaxed) {
                return Some("tft".into());
            }
            let c = self.commit.lock().unwrap().clone();
            if seen.as_deref() == Some(c.as_str()) {
                None
            } else {
                Some(c)
            }
        }
        async fn file(&self, _rev: &str, name: &str) -> Result<Vec<u8>> {
            if self.offline.load(Ordering::Relaxed) {
                bail!("GitHub not reachable");
            }
            self.downloads.fetch_add(1, Ordering::Relaxed);
            self.files.lock().unwrap().get(name).map(|t| t.clone().into_bytes()).ok_or_else(|| anyhow!("{name}: GitHub answered 404"))
        }
    }

    fn sha(c: char) -> String {
        c.to_string().repeat(40)
    }

    fn index_text(schema: u64, fetched_at: &str, file: &str) -> String {
        json!({
            "schema": schema, "current": "16.24", "updatedAt": fetched_at,
            "patches": [{"patch": "16.24", "set": 19, "ddVersion": "16.24.1", "sources": {"cn": {
                "statDate": "2026-12-11", "fetchedAt": fetched_at,
                "tiers": {"all": {"file": file, "boards": 1, "comps": 1, "ranked": 1, "rankFloor": 1}}
            }}}]
        })
        .to_string()
    }

    fn tier_text(schema: u64, mark: &str) -> String {
        json!({"schema": schema, "tier": "all", "mark": mark, "comps": []}).to_string()
    }

    fn fixture() -> (Fake, Tft, PathBuf) {
        static N: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!("mattofessor-tft-test-{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
        let _ = std::fs::remove_dir_all(&dir);
        let fake = Fake::default();
        *fake.commit.lock().unwrap() = sha('a');
        fake.set(INDEX, &index_text(1, "t1", "16.24/cn/all.json"));
        fake.set("16.24/cn/all.json", &tier_text(1, "first"));
        let tft = Tft::new(dir.clone(), Duration::from_secs(600));
        (fake, tft, dir)
    }

    #[test]
    fn paths_are_checked() {
        for ok in ["16.24/cn/all.json", "16.24/cn/gold_emerald.json", "9.1/kr/x.json"] {
            assert!(valid_path(ok), "{ok}");
        }
        for bad in [
            "../16.24/cn/all.json",
            "16.24/cn/../all.json",
            "16.24/cn/all.JSON",
            "16.24/CN/all.json",
            "16.24/cn/all.json/x",
            "16/cn/all.json",
            "16.24/cn/all.txt",
            "16.24/cn/.json",
            "16.24//all.json",
            "x.24/cn/all.json",
            "16.24/cn/a-b.json",
            "/16.24/cn/all.json",
            "16.24\\cn\\all.json",
        ] {
            assert!(!valid_path(bad), "{bad}");
        }
    }

    #[tokio::test]
    async fn index_and_tier_download_then_save() {
        let (fake, tft, dir) = fixture();
        let i = tft.index(&fake).await.unwrap();
        assert!(!i.stale);
        assert_eq!(i.index["current"], "16.24");
        let t = tft.tier(&fake, "16.24", "cn", "all").await.unwrap();
        assert!(!t.stale);
        assert_eq!(t.data["mark"], "first");
        assert!(dir.join("index.json").exists() && dir.join("16.24/cn/all.json").exists());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn schema_mismatch_is_refused() {
        let (fake, tft, dir) = fixture();
        fake.set(INDEX, &index_text(2, "t1", "16.24/cn/all.json"));
        let e = tft.index(&fake).await.unwrap_err();
        assert!(e.to_string().starts_with("tft.schema"), "{e:#}");

        let (fake, tft, dir2) = fixture();
        fake.set("16.24/cn/all.json", &tier_text(2, "new"));
        let e = tft.tier(&fake, "16.24", "cn", "all").await.unwrap_err();
        assert!(e.to_string().starts_with("tft.schema"), "{e:#}");
        let _ = std::fs::remove_dir_all(dir);
        let _ = std::fs::remove_dir_all(dir2);
    }

    #[tokio::test]
    async fn bad_or_unknown_names_are_refused() {
        let (fake, tft, dir) = fixture();
        // The index names a path that is not the requested file.
        fake.set(INDEX, &index_text(1, "t1", "16.24/cn/other.json"));
        let e = tft.tier(&fake, "16.24", "cn", "all").await.unwrap_err();
        assert!(e.to_string().contains("the index names"), "{e:#}");
        for (p, r, t) in [("../x", "cn", "all"), ("16.24", "cn", "../all"), ("16.24", "xx", "all"), ("16.25", "cn", "all"), ("16.24", "cn", "nope")] {
            assert!(tft.tier(&fake, p, r, t).await.is_err(), "{p}/{r}/{t}");
        }
        // The index naming a path outside the pattern.
        let (fake, tft, dir2) = fixture();
        fake.set(INDEX, &index_text(1, "t1", "../../secret.json"));
        assert!(tft.tier(&fake, "16.24", "cn", "all").await.is_err());
        let _ = std::fs::remove_dir_all(dir);
        let _ = std::fs::remove_dir_all(dir2);
    }

    #[tokio::test]
    async fn unchanged_fetched_at_downloads_nothing() {
        let (fake, tft, dir) = fixture();
        tft.tier(&fake, "16.24", "cn", "all").await.unwrap();
        assert_eq!(fake.downloads.load(Ordering::Relaxed), 2, "index and tier file");
        // A new copy of the app (nothing in memory), the branch has a new commit, same fetchedAt.
        *fake.commit.lock().unwrap() = sha('b');
        fake.set("16.24/cn/all.json", &tier_text(1, "changed but same fetchedAt"));
        let again = Tft::new(dir.clone(), Duration::from_secs(600));
        let t = again.tier(&fake, "16.24", "cn", "all").await.unwrap();
        assert_eq!(t.data["mark"], "first", "the disk copy");
        assert_eq!(fake.downloads.load(Ordering::Relaxed), 3, "only the index again");
        // fetchedAt moved: the file is downloaded.
        *fake.commit.lock().unwrap() = sha('c');
        fake.set(INDEX, &index_text(1, "t2", "16.24/cn/all.json"));
        let fresh = Tft::new(dir.clone(), Duration::from_secs(600));
        let t = fresh.tier(&fake, "16.24", "cn", "all").await.unwrap();
        assert_eq!(t.data["mark"], "changed but same fetchedAt");
        assert_eq!(fake.downloads.load(Ordering::Relaxed), 5);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn the_branch_is_not_looked_at_again_within_the_interval() {
        let (fake, tft, dir) = fixture();
        tft.index(&fake).await.unwrap();
        *fake.commit.lock().unwrap() = sha('b');
        fake.set(INDEX, &index_text(1, "t2", "16.24/cn/all.json"));
        let i = tft.index(&fake).await.unwrap();
        assert_eq!(i.index["updatedAt"], "t1", "no new check yet");
        assert_eq!(fake.downloads.load(Ordering::Relaxed), 1);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn the_latest_commit_recovers_after_falling_back_to_an_older_branch_copy() {
        let (fake, _, dir) = fixture();
        let tft = Tft::new(dir.clone(), Duration::ZERO);
        assert_eq!(tft.index(&fake).await.unwrap().index["updatedAt"], "t1");

        fake.fallback.store(true, Ordering::Relaxed);
        fake.set(INDEX, &index_text(1, "older", "16.24/cn/all.json"));
        assert_eq!(tft.index(&fake).await.unwrap().index["updatedAt"], "older");

        fake.fallback.store(false, Ordering::Relaxed);
        fake.set(INDEX, &index_text(1, "t1", "16.24/cn/all.json"));
        let recovered = tft.index(&fake).await.unwrap().index["updatedAt"].clone();
        let _ = std::fs::remove_dir_all(dir);
        assert_eq!(recovered, "t1");
    }

    #[tokio::test]
    async fn saved_copy_is_used_when_the_download_fails() {
        let (fake, tft, dir) = fixture();
        tft.tier(&fake, "16.24", "cn", "all").await.unwrap();
        // Offline from now on, with the index saying the source was fetched again.
        fake.offline.store(true, Ordering::Relaxed);
        let again = Tft::new(dir.clone(), Duration::from_secs(600));
        let i = again.index(&fake).await.unwrap();
        assert!(i.stale, "the saved index");
        assert_eq!(i.index["current"], "16.24");
        let t = again.tier(&fake, "16.24", "cn", "all").await.unwrap();
        assert!(t.stale);
        assert_eq!(t.data["mark"], "first");

        // Online index with a newer fetchedAt, but the tier download fails: the saved copy, stale.
        fake.offline.store(false, Ordering::Relaxed);
        *fake.commit.lock().unwrap() = sha('b');
        fake.set(INDEX, &index_text(1, "t2", "16.24/cn/all.json"));
        fake.files.lock().unwrap().remove("16.24/cn/all.json");
        let third = Tft::new(dir.clone(), Duration::from_secs(600));
        let t = third.tier(&fake, "16.24", "cn", "all").await.unwrap();
        assert!(t.stale);
        assert_eq!(t.data["mark"], "first");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn nothing_saved_and_offline_is_an_error() {
        let (fake, tft, dir) = fixture();
        fake.offline.store(true, Ordering::Relaxed);
        let e = tft.index(&fake).await.unwrap_err();
        assert!(e.to_string().starts_with("tft.offline"), "{e:#}");
        let e = tft.tier(&fake, "16.24", "cn", "all").await.unwrap_err();
        assert!(e.to_string().starts_with("tft.offline"), "{e:#}");
        let _ = std::fs::remove_dir_all(dir);
    }

    /// An index that lists a stats file next to the tier file, a set file, and history, the way
    /// the pipeline writes them (`file` keys at different depths).
    fn rich_index(fetched_at: &str) -> String {
        json!({
            "schema": 1, "current": "16.24", "updatedAt": "u1",
            "patches": [{"patch": "16.24", "set": 19, "setData": {"file": "16.24/set.json"}, "sources": {"cn": {
                "statDate": "2026-12-11", "fetchedAt": fetched_at,
                "tiers": {"all": {"file": "16.24/cn/all.json", "stats": {"file": "16.24/cn/all.stats.json", "units": 1}}}
            }}}],
            "history": {"cn": {"all": {"file": "history/cn/all.json", "days": 1}}}
        })
        .to_string()
    }

    fn rich() -> (Fake, Tft, PathBuf) {
        let (fake, tft, dir) = fixture();
        fake.set(INDEX, &rich_index("t1"));
        fake.set("16.24/cn/all.stats.json", &tier_text(1, "stats"));
        fake.set("16.24/set.json", &tier_text(1, "set"));
        fake.set("history/cn/all.json", &tier_text(1, "history"));
        (fake, tft, dir)
    }

    #[test]
    fn file_paths_are_checked() {
        for ok in ["16.24/cn/all.stats.json", "16.24/set.json", "history/cn/gold_emerald.json", "16.24/cn/all.json"] {
            assert!(valid_file_path(ok), "{ok}");
        }
        for bad in [
            "index.json",
            "../16.24/set.json",
            "16.24/../set.json",
            "16.24/cn/../set.json",
            "16.24/.hidden.json",
            "/16.24/set.json",
            "16.24//set.json",
            "16.24/set.JSON",
            "16.24/set.txt",
            "16.24/.json",
            "a/b/c/d.json",
            "16.24\\set.json",
            "16.24/a-b.json",
            "",
        ] {
            assert!(!valid_file_path(bad), "{bad}");
        }
    }

    #[test]
    fn listed_finds_file_keys_at_any_depth() {
        let i: Value = serde_json::from_str(&rich_index("t1")).unwrap();
        for p in ["16.24/set.json", "16.24/cn/all.json", "16.24/cn/all.stats.json", "history/cn/all.json"] {
            assert!(listed(&i, p), "{p}");
        }
        // Not a `file` value: a key, a different key, or a path that is not named.
        for p in ["16.24/cn/master.json", "16.24/cn/all.stats", "16.25/set.json", "patch"] {
            assert!(!listed(&i, p), "{p}");
        }
        let other: Value = json!({"note": "16.24/set.json", "x": [{"files": "16.24/set.json"}]});
        assert!(!listed(&other, "16.24/set.json"));
    }

    #[tokio::test]
    async fn a_listed_file_is_downloaded_then_saved() {
        let (fake, tft, dir) = rich();
        for (path, mark) in [("16.24/cn/all.stats.json", "stats"), ("16.24/set.json", "set"), ("history/cn/all.json", "history")] {
            let r = tft.file(&fake, path).await.unwrap();
            assert!(!r.stale);
            assert_eq!(r.data["mark"], mark);
            assert!(dir.join(path).exists(), "{path}");
        }
        // Asked again: the disk copy (the patch's fetchedAt did not move).
        let n = fake.downloads.load(Ordering::Relaxed);
        tft.file(&fake, "16.24/set.json").await.unwrap();
        assert_eq!(fake.downloads.load(Ordering::Relaxed), n);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn a_file_the_index_does_not_list_is_refused() {
        let (fake, tft, dir) = rich();
        fake.set("16.24/cn/master.json", &tier_text(1, "master"));
        fake.set("16.24/secret.json", &tier_text(1, "secret"));
        for p in ["16.24/cn/master.json", "16.24/secret.json", "../../x.json", "index.json", "history/cn/other.json"] {
            let e = tft.file(&fake, p).await.unwrap_err();
            assert!(e.to_string().starts_with("tft: "), "{p}: {e:#}");
        }
        assert_eq!(fake.downloads.load(Ordering::Relaxed), 1, "only the index was downloaded");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn a_listed_file_with_a_newer_schema_is_refused() {
        let (fake, tft, dir) = rich();
        fake.set("16.24/set.json", &tier_text(2, "set"));
        let e = tft.file(&fake, "16.24/set.json").await.unwrap_err();
        assert!(e.to_string().starts_with("tft.schema"), "{e:#}");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn listed_files_work_offline_from_the_saved_copy() {
        let (fake, tft, dir) = rich();
        tft.file(&fake, "history/cn/all.json").await.unwrap();
        // Offline, with a new copy of the app: the saved index and file, stale.
        fake.offline.store(true, Ordering::Relaxed);
        let again = Tft::new(dir.clone(), Duration::from_secs(600));
        let r = again.file(&fake, "history/cn/all.json").await.unwrap();
        assert!(r.stale);
        assert_eq!(r.data["mark"], "history");
        // Never saved and offline: tft.offline.
        let e = again.file(&fake, "16.24/set.json").await.unwrap_err();
        assert!(e.to_string().starts_with("tft.offline"), "{e:#}");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn a_moved_fetched_at_downloads_a_patch_file_again() {
        let (fake, tft, dir) = rich();
        tft.file(&fake, "16.24/cn/all.stats.json").await.unwrap();
        *fake.commit.lock().unwrap() = sha('b');
        fake.set(INDEX, &rich_index("t2"));
        fake.set("16.24/cn/all.stats.json", &tier_text(1, "stats2"));
        let fresh = Tft::new(dir.clone(), Duration::from_secs(600));
        let r = fresh.file(&fake, "16.24/cn/all.stats.json").await.unwrap();
        assert_eq!(r.data["mark"], "stats2");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn stamp_follows_the_files_own_source() {
        let index = serde_json::json!({
            "updatedAt": "u",
            "patches": [{"patch": "16.24", "sources": {"cn": {"fetchedAt": "c"}, "kr": {"fetchedAt": "k"}}}]
        });
        assert_eq!(stamp(&index, "16.24/cn/all.json"), "c");
        assert_eq!(stamp(&index, "16.24/kr/master.stats.json"), "k");
        assert_eq!(stamp(&index, "16.24/set.json"), "c");
        assert_eq!(stamp(&index, "history/cn/all.json"), "u");
    }
}

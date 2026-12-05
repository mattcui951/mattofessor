//! The augment card reader: during Hextech ARAM, finds the augment cards on screen and shows your
//! champion's win rate with each one in a small click-through window above the cards.
//!
//! While no cards are known it searches: it captures the middle of the game window where card
//! titles sit, reads it with the system's own OCR (the game's language first), joins the words
//! that sit together into titles and matches each title to an augment name. Titles on one row
//! give the layout: where each card's title is. While cards are open it reads only those titles,
//! each enlarged on its own (a short title like "大力" is missed in a wide read), which is far
//! cheaper and more reliable. How often it searches follows your level: a pick is owed at levels
//! 3, 7, 11 and 15. Nothing is saved and nothing leaves the PC.

use crate::aramhex::{self, AugRow};
use crate::core::Core;
use crate::ocr::{self, Line, Word};
use crate::os;
use parking_lot::Mutex;
use serde::Serialize;
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::Emitter;

/// The band of the game window that is searched (fractions of its height). Card titles sit at 41%
/// of a 3440x1440 window; the cards are sized by the HUD scale, so other setups may move them.
const BAND: (f64, f64) = (0.30, 0.62);
/// From a card title's middle up to the card's top edge, in card spacings (334 px for 489 px).
const TITLE_TO_TOP: f64 = 0.683;
/// Height of the window with the win rates, and the gap below it, in card spacings.
const STRIP: f64 = 0.2;
const GAP: f64 = 0.012;
/// How often the card titles are read while cards are known. A read of three titles costs about
/// 30 ms of CPU (each a small image; the whole band read twice a language took 100).
const TRACK_EVERY: Duration = Duration::from_millis(300);
/// How often the screen is searched while a pick is owed (your level reached 3, 7, 11 or 15 and
/// fewer cards closed since). A search costs 30-50 ms of CPU, mostly Windows OCR. Searching the
/// whole band every 350 ms all game took a fifth of a core from the game, and players saw frame
/// drops in teamfights (2026-12-02).
const OWED_EVERY: Duration = Duration::from_millis(500);
/// How often the screen is searched while your level is not known.
const SEARCH_EVERY: Duration = Duration::from_millis(700);
/// How often the screen is searched while no pick is owed: some Hextech rules give extra cards
/// (a theme's card, a level past 15), found within a few seconds still.
const QUIET_EVERY: Duration = Duration::from_secs(2);
/// The levels a pick comes at.
const PICK_LEVELS: [u32; 4] = [3, 7, 11, 15];
/// A read never comes sooner than this many times the last read took (a slow PC reads less).
const READ_SHARE: u32 = 3;
/// While no cards are on screen, English is tried after the game's own language only every
/// this many searches (on an English game there is one language to try anyway).
const OTHER_LANG_EVERY: u32 = 4;
/// A read that found new cards is confirmed this soon (`SETTLED`).
const CONFIRM: Duration = Duration::from_millis(150);
const IDLE: Duration = Duration::from_secs(2);
/// Reads without cards before the win rates are hidden (a read without cards reads the titles,
/// then searches: a miss is not a title read the OCR fumbled).
const MISSES_TO_HIDE: u32 = 3;
/// How far (fraction of the window width) a card may move between two reads and still count as
/// settled. The cards fly in when they open: a read during that shows them in the wrong places.
const SETTLED: f64 = 0.01;

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OfferCard {
    pub id: i32,
    /// The card's middle, as a fraction of the window width.
    pub x: f64,
    /// Your champion's numbers with this augment (none: no data).
    pub stat: Option<AugRow>,
    /// The best of the offered cards.
    pub best: bool,
}

#[derive(Clone, Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Offer {
    pub champion_id: i32,
    /// The champion's own win rate.
    pub base: Option<f64>,
    pub cards: Vec<OfferCard>,
}

static OFFER: Mutex<Option<Offer>> = Mutex::new(None);

/// The cards on screen now, if any (the window asks when it opens).
pub fn current() -> Option<Offer> {
    OFFER.lock().clone()
}

// ---------------------------------------------------------------------------------------------
// The augment you took
//
// Which card was taken is not on screen once the cards close, and the game does not say during a
// match. While cards are shown the left button is watched (asked every `CLICK_EVERY`, no hook);
// when the cards close, the last click on a card (its face, not the reroll button under it)
// names the augment taken.

/// Cards as last shown: each augment and the part of the screen it is clicked on.
struct Shown {
    cards: Vec<(i32, os::Rect)>,
    since: Instant,
}

static SHOWN: Mutex<Option<Shown>> = Mutex::new(None);
/// Left button presses while cards were shown: when and where (screen units).
static CLICKS: Mutex<Vec<(Instant, i32, i32)>> = Mutex::new(Vec::new());
/// The augments taken this game, in order.
static TAKEN: Mutex<Vec<i32>> = Mutex::new(Vec::new());
static WATCH: AtomicBool = AtomicBool::new(false);
/// Debug builds: a demo pick is shown (`demo_pick`); the reader leaves it until `demo_close`.
static DEMO: AtomicBool = AtomicBool::new(false);

const CLICK_EVERY: Duration = Duration::from_millis(15);
/// Only a click this recent picks a card (a pick closes the cards within a second or so).
const CLICK_RECENT: Duration = Duration::from_secs(10);
/// A card's face around its title, in card spacings: 0.89 wide (gaps between cards are left
/// out), from its top edge (`TITLE_TO_TOP` above the title) to 0.55 under the title, short of
/// the reroll button below the card. Not measured on a real pick yet.
const CARD_W: f64 = 0.89;
const CARD_BELOW_TITLE: f64 = 0.55;

/// The augments taken this game, in order.
pub fn taken() -> Vec<i32> {
    TAKEN.lock().clone()
}

/// A new game: nothing taken yet.
pub fn new_game() {
    TAKEN.lock().clear();
    *SHOWN.lock() = None;
    CLICKS.lock().clear();
    if let Some(core) = crate::core::get() {
        let _ = core.app.emit("taken-augments", Vec::<i32>::new());
    }
}

/// Where each card is clicked (screen units), from the cards' layout and each card's place (a
/// fraction of the window's width).
pub fn card_rects(game: os::Rect, layout: &Layout, cards: &[(i32, f64)]) -> Vec<(i32, os::Rect)> {
    let unit = layout.unit;
    cards
        .iter()
        .map(|(id, x)| {
            let x = game.x as f64 + x * game.w as f64;
            let title = game.y as f64 + layout.title_y;
            let top = title - TITLE_TO_TOP * unit;
            let rect = os::Rect {
                x: (x - CARD_W * unit / 2.0).round() as i32,
                y: top.round() as i32,
                w: (CARD_W * unit).round() as i32,
                h: ((TITLE_TO_TOP + CARD_BELOW_TITLE) * unit).round() as i32,
            };
            (*id, rect)
        })
        .collect()
}

/// The card the last click landed on, of clicks made while these cards were shown.
pub fn clicked(cards: &[(i32, os::Rect)], clicks: &[(Instant, i32, i32)], since: Instant, now: Instant) -> Option<i32> {
    let inside = |r: &os::Rect, x: i32, y: i32| x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
    clicks
        .iter()
        .rev()
        .filter(|(t, _, _)| *t >= since && now.duration_since(*t) <= CLICK_RECENT)
        .find_map(|(_, x, y)| cards.iter().find(|(_, r)| inside(r, *x, *y)).map(|(id, _)| *id))
}

/// New cards are shown: a different set (not a reroll of one card) means the last set closed.
fn shown(core: &Core, cards: Vec<(i32, os::Rect)>) {
    let mut s = SHOWN.lock();
    let same_pick = s.as_ref().is_some_and(|old| old.cards.iter().any(|(id, _)| cards.iter().any(|(n, _)| n == id)));
    if same_pick {
        // A reroll, or the cards settling: the same pick, its clicks kept.
        if let Some(old) = s.as_mut() {
            old.cards = cards;
        }
    } else {
        let old = s.replace(Shown { cards, since: Instant::now() });
        drop(s);
        if let Some(old) = old {
            resolve(core, old);
        }
    }
    WATCH.store(true, Ordering::Relaxed);
}

/// The cards closed: which one was taken.
fn closed(core: &Core) {
    WATCH.store(false, Ordering::Relaxed);
    if let Some(old) = SHOWN.lock().take() {
        resolve(core, old);
    }
}

fn resolve(core: &Core, s: Shown) {
    let clicks = std::mem::take(&mut *CLICKS.lock());
    match clicked(&s.cards, &clicks, s.since, Instant::now()) {
        Some(id) => {
            let all = {
                let mut t = TAKEN.lock();
                t.push(id);
                t.clone()
            };
            log::info!("augment taken: {id} (of {})", s.cards.iter().map(|(id, _)| id.to_string()).collect::<Vec<_>>().join(", "));
            let _ = core.app.emit("taken-augments", all);
        }
        None => log::info!("augment taken: not seen ({} clicks while the cards were open)", clicks.len()),
    }
}

/// Debug builds: an offer shown over `band` as a read would show them (each a third of its
/// width, with the click watch on), to check a pick with a real click and no game.
#[cfg(debug_assertions)]
pub fn demo_pick(core: &Core, band: os::Rect, offer: Offer) {
    DEMO.store(true, Ordering::Relaxed);
    let n = offer.cards.len().max(1) as i32;
    let cards: Vec<(i32, os::Rect)> = offer.cards.iter().enumerate().map(|(i, c)| (c.id, os::Rect { x: band.x + band.w * i as i32 / n, y: band.y, w: band.w / n, h: band.h })).collect();
    *OFFER.lock() = Some(offer.clone());
    core.show_cards(os::Rect { y: band.y - band.h / 5, h: band.h / 5, ..band }, &offer);
    shown(core, cards);
}

/// Debug builds: a left click at a place (screen units), recorded as the click watch records one.
#[cfg(debug_assertions)]
pub fn demo_click(x: i32, y: i32) {
    if WATCH.load(Ordering::Relaxed) {
        CLICKS.lock().push((Instant::now(), x, y));
    }
}

/// Debug builds: the demo cards close (as after a pick).
#[cfg(debug_assertions)]
pub fn demo_close(core: &Core) {
    DEMO.store(false, Ordering::Relaxed);
    let _ = clear(core);
}

/// Watches the left button while cards are shown.
fn watch_clicks() {
    std::thread::Builder::new()
        .name("card clicks".into())
        .spawn(|| {
            let mut was_down = false;
            loop {
                if !WATCH.load(Ordering::Relaxed) {
                    was_down = false;
                    std::thread::sleep(Duration::from_millis(100));
                    continue;
                }
                let down = os::left_button_down();
                if down && !was_down {
                    if let Some((x, y)) = os::cursor_pos() {
                        let mut c = CLICKS.lock();
                        c.push((Instant::now(), x, y));
                        // Only the last few matter.
                        if c.len() > 32 {
                            c.remove(0);
                        }
                    }
                }
                was_down = down;
                std::thread::sleep(CLICK_EVERY);
            }
        })
        .expect("card click thread");
}

// ---------------------------------------------------------------------------------------------
// Matching text to augment names

/// Lower case letters and digits only (any script): OCR spacing and punctuation vary.
pub fn normalize(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

fn levenshtein(a: &[char], b: &[char]) -> usize {
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut cur = vec![i + 1; b.len() + 1];
        for (j, cb) in b.iter().enumerate() {
            cur[j + 1] = (prev[j] + usize::from(ca != cb))
                .min(prev[j + 1] + 1)
                .min(cur[j] + 1);
        }
        prev = cur;
    }
    prev[b.len()]
}

/// Augment names to match against: (normalized name, id), Hextech ARAM augments first so a
/// name shared with an Arena augment resolves to the Hextech one.
pub struct Names {
    list: Vec<(Vec<char>, i32)>,
}

impl Names {
    pub fn new<'a>(
        names: impl IntoIterator<Item = (i32, &'a str)>,
        hextech: &HashSet<i32>,
    ) -> Names {
        let mut list: Vec<(Vec<char>, i32)> = names
            .into_iter()
            .map(|(id, n)| (normalize(n).chars().collect::<Vec<char>>(), id))
            .filter(|(n, _)| n.len() >= 2)
            .collect();
        list.sort_by_key(|(n, id)| (!hextech.contains(id), n.len(), *id));
        list.dedup();
        Names { list }
    }

    /// The augment a line of text names, if it is close enough to one.
    pub fn find(&self, text: &str) -> Option<i32> {
        self.find_scored(text).map(|(id, _)| id)
    }

    /// The augment a text names and how many letters differ (0: exact).
    fn find_scored(&self, text: &str) -> Option<(i32, usize)> {
        let t: Vec<char> = normalize(text).chars().collect();
        if t.len() < 2 {
            return None;
        }
        if let Some((_, id)) = self.list.iter().find(|(n, _)| *n == t) {
            return Some((*id, 0));
        }
        // Close matches allow about one wrong letter in six (Latin) or one character in four
        // (Chinese, Japanese, Korean: short names, a character each word); shorter names must
        // match exactly. Only a clear winner counts: two names as close are a guess.
        let cjk = t.iter().any(|c| is_cjk(*c));
        let allowed = if cjk { t.len() / 4 } else { t.len() / 6 };
        if allowed == 0 {
            return None;
        }
        // The list holds Hextech augments first, so of two ids with one name the Hextech one wins.
        let mut best: Option<(usize, i32, &[char])> = None;
        let mut tied = false;
        for (n, id) in &self.list {
            if n.len().abs_diff(t.len()) > allowed {
                continue;
            }
            let d = levenshtein(n, &t);
            if d > allowed {
                continue;
            }
            match best {
                Some((bd, _, bn)) if d == bd && bn != n.as_slice() => tied = true,
                Some((bd, _, _)) if d >= bd => {}
                _ => {
                    best = Some((d, *id, n.as_slice()));
                    tied = false;
                }
            }
        }
        if tied {
            return None;
        }
        best.map(|(d, id, _)| (id, d))
    }
}

/// Words of at most this many letters and digits may sit around a title and be ignored: a
/// sparkle or a card's frame read as "x", "+" or "Il". Not Chinese (or Japanese, Korean) words:
/// the OCR gives each character of those as a word of its own.
const JUNK: usize = 2;

/// A Chinese, Japanese or Korean character.
fn is_cjk(c: char) -> bool {
    matches!(c as u32, 0x3040..=0x30FF | 0x3400..=0x4DBF | 0x4E00..=0x9FFF | 0xAC00..=0xD7AF | 0xF900..=0xFAFF)
}

/// The most cards an offer can have (three today; a mode with four is coming).
const MAX_CARDS: usize = 5;
/// Words closer than this many word heights belong to one piece of text (a card title). Words of
/// a title are about 0.3 heights apart (more in a wide font), titles of neighbouring cards 5+
/// (long names) and a card's frame about 4.5 away from its title.
const WORD_GAP: f32 = 3.0;

/// Texts on the screen: words that sit together on one row, joined (one card title each).
fn phrases(lines: &[Line]) -> Vec<Vec<Word>> {
    // Words, each once (wide images are read in overlapping tiles: a word can come twice).
    let mut words: Vec<Word> = Vec::new();
    for w in lines.iter().flat_map(|l| &l.words) {
        let twice = words.iter().any(|k| {
            k.text == w.text && (k.x - w.x).abs() < k.h / 2.0 && (k.y - w.y).abs() < k.h / 2.0
        });
        if !twice {
            words.push(w.clone());
        }
    }
    // Two words are neighbours when they sit on one line (middles within half the taller one's
    // height) close together (`WORD_GAP`); a phrase is a chain of neighbours. Each pair is judged
    // on its own: rows anchored on one word let a HUD number at the screen's edge, a few pixels
    // higher, cut the card titles' row in two ("屹立倒" and "不", 2026-12-03).
    let mid = |w: &Word| w.y + w.h / 2.0;
    let near = |a: &Word, b: &Word| {
        let h = a.h.max(b.h);
        let gap = a.x.max(b.x) - (a.x + a.w).min(b.x + b.w);
        (mid(a) - mid(b)).abs() < h / 2.0 && gap <= WORD_GAP * h
    };
    let mut group: Vec<usize> = (0..words.len()).collect();
    fn root(group: &mut [usize], mut i: usize) -> usize {
        while group[i] != i {
            group[i] = group[group[i]];
            i = group[i];
        }
        i
    }
    for i in 0..words.len() {
        for j in i + 1..words.len() {
            if near(&words[i], &words[j]) {
                let (a, b) = (root(&mut group, i), root(&mut group, j));
                group[a.max(b)] = a.min(b);
            }
        }
    }
    let mut out: Vec<Vec<Word>> = Vec::new();
    let mut slot: Vec<Option<usize>> = vec![None; words.len()];
    for (i, w) in words.iter().enumerate() {
        let r = root(&mut group, i);
        match slot[r] {
            Some(k) => out[k].push(w.clone()),
            None => {
                slot[r] = Some(out.len());
                out.push(vec![w.clone()]);
            }
        }
    }
    for phrase in &mut out {
        phrase.sort_by(|a, b| a.x.total_cmp(&b.x));
    }
    // Top to bottom, then left to right.
    out.sort_by(|a, b| mid(&a[0]).total_cmp(&mid(&b[0])).then(a[0].x.total_cmp(&b[0].x)));
    out
}

/// The augment a phrase names, with where its name is: the whole phrase, or the phrase without
/// junk words around it. A name inside other words does not count ("Recursion" is an augment of
/// its own, and so is a word in many descriptions).
fn title(phrase: &[Word], names: &Names) -> Option<(i32, Line)> {
    let junk = |w: &Word| {
        let n = normalize(&w.text);
        n.chars().count() <= JUNK && !n.chars().any(is_cjk)
    };
    let start = phrase.iter().position(|w| !junk(w))?;
    let end = phrase.iter().rposition(|w| !junk(w))?;
    // The longest run first: the whole phrase, then without junk at the ends.
    let mut runs = vec![(0, phrase.len() - 1)];
    if (start, end) != (0, phrase.len() - 1) {
        runs.push((start, end));
    }
    let mut best: Option<(i32, usize, usize, usize)> = None;
    for (i, j) in runs {
        let text = phrase[i..=j].iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" ");
        if let Some((id, d)) = names.find_scored(&text) {
            if best.is_none_or(|(_, bd, _, _)| d < bd) {
                best = Some((id, d, i, j));
            }
        }
    }
    let (id, _, i, j) = best?;
    let run = &phrase[i..=j];
    let x = run.iter().map(|w| w.x).fold(f32::MAX, f32::min);
    let y = run.iter().map(|w| w.y).fold(f32::MAX, f32::min);
    let x2 = run.iter().map(|w| w.x + w.w).fold(f32::MIN, f32::max);
    let y2 = run.iter().map(|w| w.y + w.h).fold(f32::MIN, f32::max);
    let text = run.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" ");
    Some((id, Line { text, x, y, w: x2 - x, h: y2 - y, words: run.to_vec() }))
}

/// The cards among the text read: augment titles, left to right, each with where its title is.
pub fn cards(lines: &[Line], names: &Names) -> Vec<(i32, Line)> {
    let mut found: Vec<(i32, Line)> = Vec::new();
    for phrase in phrases(lines) {
        if let Some((id, l)) = title(&phrase, names) {
            if !found.iter().any(|(f, _)| *f == id) {
                found.push((id, l));
            }
        }
    }
    // Card titles share one row: keep the row most matches are on (other text can name an
    // augment too, like a tooltip or a description).
    let mid = |l: &Line| l.y + l.h / 2.0;
    let row = found
        .iter()
        .max_by_key(|(_, l)| {
            found
                .iter()
                .filter(|(_, o)| (mid(o) - mid(l)).abs() < l.h)
                .count()
        })
        .map(|(_, l)| (mid(l), l.h));
    if let Some((y, h)) = row {
        found.retain(|(_, l)| (mid(l) - y).abs() < h);
    }
    found.sort_by(|a, b| a.1.x.total_cmp(&b.1.x));
    found.truncate(MAX_CARDS);
    found
}

/// The offer shown for matched cards: each card's numbers and the best one (only when at least two
/// cards have enough games to compare).
pub fn offer(champion_id: i32, champ: &aramhex::Champion, found: &[(i32, f64)]) -> Offer {
    let mut cards: Vec<OfferCard> = found
        .iter()
        .map(|(id, x)| OfferCard {
            id: *id,
            x: *x,
            stat: champ.augments.iter().find(|a| a.id == *id).cloned(),
            best: false,
        })
        .collect();
    let best = cards
        .iter()
        .enumerate()
        .filter_map(|(i, c)| {
            c.stat
                .as_ref()
                .filter(|s| !s.low_sample)
                .map(|s| (i, s.delta))
        })
        .collect::<Vec<_>>();
    if best.len() >= 2 {
        if let Some((i, _)) = best.iter().max_by(|a, b| a.1.total_cmp(&b.1)) {
            cards[*i].best = true;
        }
    }
    Offer {
        champion_id,
        base: champ.champion.as_ref().map(|c| c.win_rate),
        cards,
    }
}

/// Cards for the log: augment id @ place across the window.
fn describe(cards: &[(i32, f64)]) -> String {
    cards.iter().map(|(id, x)| format!("{id}@{x:.3}")).collect::<Vec<_>>().join(" ")
}

/// Whether two reads saw the same cards in the same places (the cards have stopped moving).
pub fn settled(prev: &[(i32, f64)], cur: &[(i32, f64)]) -> bool {
    prev.len() == cur.len()
        && prev
            .iter()
            .zip(cur)
            .all(|(a, b)| a.0 == b.0 && (a.1 - b.1).abs() < SETTLED)
}

/// Distance between neighbouring card centers (pixels): the unit the cards are drawn in.
fn spacing(found: &[(i32, Line)]) -> f64 {
    let xs: Vec<f64> = found
        .iter()
        .map(|(_, l)| (l.x + l.w / 2.0) as f64)
        .collect();
    let gap = xs.windows(2).map(|w| w[1] - w[0]).fold(f64::MAX, f64::min);
    // Two cards found may be the outer two: cards are about 20 title heights apart.
    let title = found
        .iter()
        .map(|(_, l)| l.h as f64)
        .fold(f64::MAX, f64::min);
    if found.len() == 2 && gap > 34.0 * title {
        gap / 2.0
    } else {
        gap
    }
}

/// Where the win rates go (physical pixels): across the game, just above the cards.
pub fn strip(game: os::Rect, layout: &Layout) -> os::Rect {
    let unit = layout.unit;
    let card_top = game.y as f64 + layout.title_y - TITLE_TO_TOP * unit;
    let h = (STRIP * unit).round() as i32;
    let y = ((card_top - GAP * unit) as i32 - h).max(game.y);
    os::Rect {
        x: game.x,
        y,
        w: game.w,
        h,
    }
}

// ---------------------------------------------------------------------------------------------
// Where the cards are

/// Card spacing per window height (489 px on a 1440 px high window), for when one card is all a
/// search found.
const UNIT_PER_HEIGHT: f64 = 489.0 / 1440.0;
/// A search covers this many card spacings each side of the window's middle (five cards): on a
/// 3440x1440 window 2542 px, one OCR tile (a whole 21:9 band is two).
const SEARCH_HALF: f64 = 2.6;
/// A title read covers this many card spacings each side of a card's middle (cards are 0.89 wide).
const SLOT_HALF: f64 = 0.46;
/// ...and this many above and below the title's middle (or 1.5 title heights, if more).
const TITLE_HALF: f64 = 0.08;
/// A title read finds its card's title this near the card's middle (card spacings).
const SLOT_NEAR: f64 = 0.3;
/// Heights (pixels) titles are enlarged to for the OCR, smoothly, in a black border: the first
/// on every read, the others in turn while a title is not read. Windows' OCR reads short Chinese
/// titles at some sizes only, at random: "大力" not at its own 26 px nor at 1.5 times, "溢流"
/// at 3 times only, "豪猪" at 1.5 and 3 times (2026-12-03); without a border no two-letter title.
const TITLE_SIZES: [f64; 4] = [78.0, 39.0, 52.0, 65.0];
const TITLE_BORDER: u32 = 60;
/// Reads in a row that know fewer than two cards before a layout is dropped (one augment name
/// on screen is not an offer).
const WEAK_READS: u32 = 2;

/// Where the cards are (pixels of the game window): their titles' row, the spacing between
/// cards, and the middle of each place a card can be in (an offer is centred in the window).
#[derive(Clone, Debug, PartialEq)]
pub struct Layout {
    pub title_y: f64,
    pub title_h: f64,
    pub unit: f64,
    pub slots: Vec<f64>,
}

fn mid_x(l: &Line) -> f64 {
    (l.x + l.w / 2.0) as f64
}

/// The part of the game window a search reads (pixels of the window).
pub fn search_rect(game_w: f64, game_h: f64) -> os::Rect {
    let half = (SEARCH_HALF * UNIT_PER_HEIGHT * game_h).min(game_w / 2.0);
    os::Rect {
        x: (game_w / 2.0 - half).round() as i32,
        y: (game_h * BAND.0).round() as i32,
        w: (2.0 * half).round() as i32,
        h: (game_h * (BAND.1 - BAND.0)).round() as i32,
    }
}

/// The layout of cards found (titles in pixels of the window): one place per card of an offer
/// centred in the window, those not read too.
pub fn layout(found: &[(i32, Line)], game_w: f64, game_h: f64) -> Layout {
    let unit = if found.len() >= 2 { spacing(found) } else { UNIT_PER_HEIGHT * game_h };
    let title_y = found.iter().map(|(_, l)| (l.y + l.h / 2.0) as f64).sum::<f64>() / found.len().max(1) as f64;
    let title_h = found.iter().map(|(_, l)| l.h as f64).fold(0.0, f64::max);
    let cx = game_w / 2.0;
    let ks: Vec<f64> = found.iter().map(|(_, l)| (mid_x(l) - cx) / unit).collect();
    // Cards sit a whole spacing from the middle (an odd count) or a half (an even count).
    let on = |shift: f64| ks.iter().all(|k| ((k - shift) - (k - shift).round()).abs() < 0.15);
    let reach = ks.iter().fold(0.0_f64, |m, k| m.max(k.abs()));
    let n = if on(0.0) {
        Some(((2.0 * reach).round() as usize + 1).clamp(3, MAX_CARDS))
    } else if on(0.5) {
        Some(((2.0 * reach).round() as usize + 1).clamp(4, MAX_CARDS - 1))
    } else {
        None
    };
    let slots = match n {
        Some(n) => (0..n)
            .map(|i| {
                let x = cx + (i as f64 - (n - 1) as f64 / 2.0) * unit;
                // A card read there gives its own place (more exact).
                found.iter().map(|(_, l)| mid_x(l)).find(|f| (f - x).abs() < SLOT_NEAR * unit).unwrap_or(x)
            })
            .filter(|x| *x > 0.0 && *x < game_w)
            .collect(),
        // Not centred (a layout this reader does not know): the cards read are all there is.
        None => found.iter().map(|(_, l)| mid_x(l)).collect(),
    };
    Layout { title_y, title_h, unit, slots }
}

/// The part of the window a title read captures: the row of titles across every place.
pub fn titles_rect(l: &Layout, game_w: f64, game_h: f64) -> os::Rect {
    let half_h = (TITLE_HALF * l.unit).max(1.5 * l.title_h);
    let first = l.slots.iter().copied().fold(f64::MAX, f64::min);
    let last = l.slots.iter().copied().fold(f64::MIN, f64::max);
    let x0 = (first - SLOT_HALF * l.unit).max(0.0);
    let x1 = (last + SLOT_HALF * l.unit).min(game_w);
    let y0 = (l.title_y - half_h).max(0.0);
    let y1 = (l.title_y + half_h).min(game_h);
    os::Rect { x: x0.round() as i32, y: y0.round() as i32, w: (x1 - x0).round().max(0.0) as i32, h: (y1 - y0).round().max(0.0) as i32 }
}

/// A line read in an image placed in the window: its pixels `f` window pixels each, the image's
/// corner at `dx`, `dy`.
fn placed(l: Line, f: f32, dx: f32, dy: f32) -> Line {
    let mut l = l.scaled(f);
    l.x += dx;
    l.y += dy;
    for w in &mut l.words {
        w.x += dx;
        w.y += dy;
    }
    l
}

/// Part of an image, each pixel made `k` by `k`.
#[cfg(test)]
fn crop(img: &os::Image, x: u32, y: u32, w: u32, h: u32, k: u32) -> os::Image {
    let (w, h) = (w.min(img.w.saturating_sub(x)), h.min(img.h.saturating_sub(y)));
    let mut rgba = Vec::with_capacity((w * k * h * k * 4) as usize);
    for oy in 0..h * k {
        let row = ((y + oy / k) * img.w) as usize;
        for ox in 0..w * k {
            let i = (row + (x + ox / k) as usize) * 4;
            rgba.extend_from_slice(&img.rgba[i..i + 4]);
        }
    }
    os::Image { w: w * k, h: h * k, rgba }
}

/// The cards a search of `img` finds (it shows the window's `at`, `f` window pixels a pixel),
/// titles in pixels of the window, and the language that read them: the first language that
/// finds two or more cards, else the one that found most.
pub fn search(img: &os::Image, at: os::Rect, f: f32, langs: &[&'static str], names: &Names) -> Option<(&'static str, Vec<(i32, Line)>)> {
    let mut best: Option<(&'static str, Vec<(i32, Line)>)> = None;
    for &lang in langs {
        if !ocr::available(lang) {
            continue;
        }
        match ocr::read(&img.rgba, img.w, img.h, lang) {
            Ok(lines) => {
                let lines: Vec<Line> = lines.into_iter().map(|l| placed(l, f, at.x as f32, at.y as f32)).collect();
                let found = cards(&lines, names);
                if found.len() >= 2 {
                    return Some((lang, found));
                }
                if !found.is_empty() && best.as_ref().is_none_or(|(_, b)| b.is_empty()) {
                    best = Some((lang, found));
                }
            }
            Err(e) => log::warn!("card reader OCR: {e:#}"),
        }
    }
    best
}

/// Part of an image (`x`..`x + w` across, all of it down) enlarged `k` times, smoothly (bilinear),
/// in a black border `m` pixels wide.
fn enlarged(img: &os::Image, x: u32, w: u32, k: f64, m: u32) -> os::Image {
    let (ow, oh) = ((w as f64 * k).round() as u32, (img.h as f64 * k).round() as u32);
    let (bw, bh) = (ow + 2 * m, oh + 2 * m);
    let mut rgba = [0, 0, 0, 255].repeat((bw * bh) as usize);
    let px = |x: u32, y: u32, c: usize| img.rgba[((y * img.w + x) * 4) as usize + c] as f64;
    let (last_x, last_y) = (x + w - 1, img.h - 1);
    for oy in 0..oh {
        let fy = ((oy as f64 + 0.5) / k - 0.5).max(0.0);
        let y0 = (fy as u32).min(last_y);
        let (y1, ay) = ((y0 + 1).min(last_y), fy - y0 as f64);
        for ox in 0..ow {
            let fx = x as f64 + ((ox as f64 + 0.5) / k - 0.5).max(0.0);
            let x0 = (fx as u32).min(last_x);
            let (x1, ax) = ((x0 + 1).min(last_x), fx - x0 as f64);
            let at = (((oy + m) * bw + ox + m) * 4) as usize;
            for c in 0..3 {
                let v = px(x0, y0, c) * (1.0 - ax) * (1.0 - ay) + px(x1, y0, c) * ax * (1.0 - ay) + px(x0, y1, c) * (1.0 - ax) * ay + px(x1, y1, c) * ax * ay;
                rgba[at + c] = v.round() as u8;
            }
        }
    }
    os::Image { w: bw, h: bh, rgba }
}

/// Each place's card in a title read of `img` (it shows the window's `at`, `f` window pixels a
/// pixel): the augment and where its title's middle is (pixels of the window). Each title is read
/// on its own, enlarged to each of its `sizes` (`TITLE_SIZES`) in turn until one reads, in the
/// game's language (and English at the first size).
pub fn read_titles(img: &os::Image, at: os::Rect, f: f32, l: &Layout, sizes: &[Vec<f64>], langs: &[&'static str], names: &Names) -> Vec<Option<(i32, f64, f64)>> {
    let f64_ = f as f64;
    let own = (l.title_h / f64_).max(4.0);
    l.slots
        .iter()
        .zip(sizes)
        .map(|(&slot, sizes)| {
            let x0 = ((slot - SLOT_HALF * l.unit - at.x as f64) / f64_).max(0.0) as u32;
            let x1 = (((slot + SLOT_HALF * l.unit - at.x as f64) / f64_).max(0.0) as u32).min(img.w);
            if x1 <= x0 + 4 || img.h < 2 {
                return None;
            }
            for (i, size) in sizes.iter().enumerate() {
                let k = (size / own).clamp(1.0, 6.0);
                let part = enlarged(img, x0, x1 - x0, k, TITLE_BORDER);
                let langs = if i == 0 { langs } else { &langs[..1] };
                for &lang in langs {
                    if !ocr::available(lang) {
                        continue;
                    }
                    let lines = match ocr::read(&part.rgba, part.w, part.h, lang) {
                        Ok(lines) => lines,
                        Err(e) => {
                            log::warn!("card reader OCR: {e:#}");
                            continue;
                        }
                    };
                    // Pixels of the enlarged image to the window.
                    let g = (f64_ / k) as f32;
                    let border = TITLE_BORDER as f32 * g;
                    let dx = at.x as f32 + x0 as f32 * f - border;
                    let lines: Vec<Line> = lines.into_iter().map(|ln| placed(ln, g, dx, at.y as f32 - border)).collect();
                    let near = phrases(&lines)
                        .iter()
                        .filter_map(|p| title(p, names))
                        .map(|(id, ln)| (id, mid_x(&ln), (ln.y + ln.h / 2.0) as f64))
                        .filter(|(_, x, _)| (x - slot).abs() < SLOT_NEAR * l.unit)
                        .min_by(|a, b| (a.1 - slot).abs().total_cmp(&(b.1 - slot).abs()));
                    if near.is_some() {
                        return near;
                    }
                }
            }
            None
        })
        .collect()
}

/// What one look at the screen saw.
#[derive(Debug, PartialEq)]
pub enum Seen {
    /// Cards: each one's augment and the middle of its place (pixels of the window), left to
    /// right; the language a search read them in.
    Cards { cards: Vec<(i32, f64)>, layout: Layout, lang: Option<&'static str> },
    /// The cards moved since the layout was made (they fly in when they open): look again soon.
    Moving,
    Nothing,
}

/// Follows the cards from one look to the next: their layout and each place's card. A place
/// whose title is not read keeps the card it had (the OCR fumbles a title now and then, the mouse
/// covers one); one read in a new card shows it (a reroll).
#[derive(Clone, Debug, Default)]
pub struct Tracker {
    pub layout: Option<Layout>,
    ids: Vec<Option<i32>>,
    weak: u32,
    /// Title reads made (which of the other `TITLE_SIZES` a known card's title is tried at).
    turn: usize,
}

impl Tracker {
    /// One look. `grab` captures a part of the game window (pixels of the window): the image and
    /// how many window pixels each of its pixels is. `search_langs` are tried by a search, the
    /// game's language `lang` then English by a title read.
    pub fn look(
        &mut self,
        grab: &mut dyn FnMut(os::Rect, bool) -> Option<(os::Image, f32)>,
        game_w: f64,
        game_h: f64,
        names: &Names,
        lang: &'static str,
        search_langs: &[&'static str],
    ) -> Seen {
        if let Some(l) = self.layout.clone() {
            let at = titles_rect(&l, game_w, game_h);
            let langs: &[&'static str] = if lang == "en" { &["en"] } else { &[lang, "en"] };
            if let Some((img, f)) = grab(at, false) {
                // A card not known yet is tried at every size; a known one (to see a reroll) at
                // the first and one other, in turn.
                self.turn += 1;
                let other = TITLE_SIZES[1 + self.turn % (TITLE_SIZES.len() - 1)];
                let sizes: Vec<Vec<f64>> = (0..l.slots.len())
                    .map(|i| if self.ids.get(i).copied().flatten().is_some() { vec![TITLE_SIZES[0], other] } else { TITLE_SIZES.to_vec() })
                    .collect();
                let read = read_titles(&img, at, f, &l, &sizes, langs, names);
                if read.iter().any(Option::is_some) {
                    // Off the row: the cards moved (a title's middle across is no sign: words
                    // beside it can be read as part of it).
                    let moved = read.iter().any(|r| r.is_some_and(|(_, _, ry)| (ry - l.title_y).abs() > l.title_h.max(4.0)));
                    if moved {
                        *self = Tracker::default();
                        return Seen::Moving;
                    }
                    for (i, r) in read.iter().enumerate() {
                        if let Some((id, _, _)) = r {
                            // A card read in another place too (a reroll moved it? never): the
                            // newest place wins.
                            for (j, other) in self.ids.iter_mut().enumerate() {
                                if j != i && *other == Some(*id) {
                                    *other = None;
                                }
                            }
                            self.ids[i] = Some(*id);
                        }
                    }
                    return self.seen(None);
                }
            }
        }
        // No layout, or none of its titles read: search.
        let at = search_rect(game_w, game_h);
        let Some((img, f)) = grab(at, true) else {
            return Seen::Nothing;
        };
        let Some((found_lang, found)) = search(&img, at, f, search_langs, names) else {
            return Seen::Nothing;
        };
        let l = layout(&found, game_w, game_h);
        let mut ids: Vec<Option<i32>> = l
            .slots
            .iter()
            .map(|x| found.iter().find(|(_, t)| (mid_x(t) - x).abs() < SLOT_NEAR * l.unit).map(|(id, _)| *id))
            .collect();
        match &self.layout {
            // The same places: a card the search missed keeps the one it had.
            Some(old) if old.slots.len() == l.slots.len() && old.slots.iter().zip(&l.slots).all(|(a, b)| (a - b).abs() < SETTLED * game_w) => {
                for (id, old) in ids.iter_mut().zip(&self.ids) {
                    if id.is_none() && !found.iter().any(|(f, _)| Some(*f) == *old) {
                        *id = *old;
                    }
                }
            }
            Some(_) => {}
            None => self.weak = 0,
        }
        self.ids = ids;
        self.layout = Some(l);
        self.seen(Some(found_lang))
    }

    fn seen(&mut self, lang: Option<&'static str>) -> Seen {
        let Some(l) = self.layout.clone() else {
            return Seen::Nothing;
        };
        let cards: Vec<(i32, f64)> = self.ids.iter().zip(&l.slots).filter_map(|(id, x)| id.map(|id| (id, *x))).collect();
        if cards.len() < 2 {
            self.weak += 1;
            if self.weak >= WEAK_READS {
                *self = Tracker::default();
            }
            return Seen::Nothing;
        }
        self.weak = 0;
        Seen::Cards { cards, layout: l, lang }
    }
}

// ---------------------------------------------------------------------------------------------
// The reader loop

struct Reader {
    /// Names in both languages, built once per bracket data set.
    names: Option<Arc<Names>>,
    /// The client language the names were built for (none: it was not known yet).
    names_lang: Option<&'static str>,
    /// The OCR language that found cards last (`lang` id): tried first.
    lang: &'static str,
    misses: u32,
    /// The cards the last read found (ids and places), shown once the next read agrees.
    last: Vec<(i32, f64)>,
    /// This game's setup was logged.
    told: bool,
    /// A black screen capture was logged this game.
    told_black: bool,
    /// Asked for screen recording (macOS), once a game.
    asked_screen: bool,
    /// The card window and the bracket's numbers are ready for this game (`prepare`).
    prepared: bool,
    /// When the read that first saw these cards started (for the log).
    seen_at: Option<std::time::Instant>,
    /// How long the last read took.
    read_time: Duration,
    /// How long to wait before the next read.
    next: Duration,
    /// Searches this game (for `OTHER_LANG_EVERY`).
    reads: u32,
    /// Where the cards are and which they are.
    track: Tracker,
    /// Offers closed this game: picks made (for how often to search).
    picks: u32,
}

impl Reader {
    fn new() -> Reader {
        Reader {
            names: None,
            names_lang: None,
            lang: "en",
            misses: 0,
            last: Vec::new(),
            told: false,
            told_black: false,
            asked_screen: false,
            prepared: false,
            seen_at: None,
            read_time: Duration::ZERO,
            next: SEARCH_EVERY,
            reads: 0,
            track: Tracker::default(),
            picks: 0,
        }
    }

    /// The win rates are hidden: the cards closed (a pick made) or were lost.
    fn hide(&mut self, core: &Core) {
        self.track = Tracker::default();
        self.last.clear();
        if clear(core) {
            self.picks += 1;
        }
    }

    /// How soon to look again with no new cards in sight: often while cards are known or a pick
    /// is owed at your level, seldom otherwise.
    fn pace(&self, level: Option<u32>) -> Duration {
        if self.track.layout.is_some() || OFFER.lock().is_some() {
            return TRACK_EVERY;
        }
        match level {
            Some(level) if owed(level, self.picks) => OWED_EVERY,
            Some(_) => QUIET_EVERY,
            None => SEARCH_EVERY,
        }
    }
}

/// Whether a pick is owed at a level with this many picks made.
fn owed(level: u32, picks: u32) -> bool {
    PICK_LEVELS.iter().filter(|l| level >= **l).count() as u32 > picks
}

/// Your level in the game, from the game's own data.
fn my_level(core: &Core) -> Option<u32> {
    core.ingame.lock().as_ref()?.players.iter().find(|p| p.me).map(|p| p.level).filter(|l| *l > 0)
}

/// Ready for the first pick of a game: the card window made (hidden; a new web view takes a
/// moment to start), the numbers of the bracket in use loaded, the game's language read first.
async fn prepare(core: &Arc<Core>, r: &mut Reader) {
    r.prepared = true;
    let started = std::time::Instant::now();
    core.prepare_cards();
    let bracket = core.settings().aram_bracket;
    if let Err(e) = aramhex::bracket(&bracket).await {
        log::warn!("card reader stats: {e:#}");
    }
    if let Some(l) = status(core).game_lang.filter(|l| ocr::available(l)) {
        r.lang = l;
    }
    log::info!("card reader ready in {} ms", started.elapsed().as_millis());
}

/// Whether the system can read the game's text: its language ("zh_CN", "en_US"...), the screen.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReaderStatus {
    /// The League client's language (`lang` id); none before it connected once.
    pub game_lang: Option<&'static str>,
    /// The OCR language tag for it ("ja-JP"...), for installing it on Windows.
    pub ocr_tag: Option<&'static str>,
    /// The game's language cannot be read on this computer (its OCR language is not installed).
    pub missing: bool,
    /// macOS has not let the app record the screen.
    pub screen_blocked: bool,
}

pub fn status(core: &Core) -> ReaderStatus {
    let game = core.client_locale.read().as_deref().map(crate::lang::from_client);
    ReaderStatus {
        game_lang: game.map(|l| l.id),
        ocr_tag: game.map(|l| l.ocr),
        missing: game.is_some_and(|l| !ocr::available(l.id)),
        screen_blocked: !os::screen_capture_allowed(),
    }
}

/// Mostly black: what a screen capture of a game in exclusive Full screen gives.
pub fn black(rgba: &[u8]) -> bool {
    let (px, _) = rgba.as_chunks::<4>();
    let n = px.len().max(1);
    let dark = px.iter().step_by(7).filter(|p| p[0] < 12 && p[1] < 12 && p[2] < 12).count();
    dark * 7 * 100 >= n * 98
}

async fn names() -> anyhow::Result<Names> {
    let (_, b) = aramhex::bracket("all").await?;
    let hextech: HashSet<i32> = b
        .hero_augments
        .values()
        .flat_map(|m| m.keys().copied())
        .collect();
    // English and the client's language (Chinese too while the client is not known yet).
    let game = core_lang();
    let mut sets = vec![crate::augments::all("en").await?];
    for l in [game.unwrap_or("zh")] {
        if l != "en" {
            sets.push(crate::augments::all(l).await?);
        }
    }
    let all = sets.iter().flat_map(|s| s.iter()).map(|(id, a)| (*id, a.name.as_str()));
    Ok(Names::new(all, &hextech))
}

/// The League client's language, when it connected once.
fn core_lang() -> Option<&'static str> {
    let core = crate::core::get()?;
    let locale = core.client_locale.read().clone()?;
    Some(crate::lang::from_client(&locale).id)
}

/// Your champion in a Hextech ARAM game, if that is what is being played.
/// The game's own data says who you are when the client's does not (another account's game).
fn my_hextech_champion(core: &Core) -> Option<i32> {
    let ingame = core.ingame.lock().clone();
    let live = core.live.lock();
    if live.mode != "KIWI" && ingame.as_ref().is_none_or(|g| g.mode != "KIWI") {
        return None;
    }
    let slots = || live.teams.iter().flat_map(|t| &t.players);
    let me = slots().find(|p| p.me).or_else(|| {
        let id = &ingame.as_ref()?.players.iter().find(|p| p.me)?.riot_id;
        slots().find(|p| !p.name.is_empty() && &p.name == id)
    });
    me.map(|p| p.champion_id).filter(|c| *c > 0)
}

/// Hides the win rates; whether they were shown.
fn clear(core: &Core) -> bool {
    let was = OFFER.lock().take().is_some();
    if was {
        core.hide_cards();
        closed(core);
    }
    was
}

/// One look at the screen. Returns false when there is nothing to watch (no game, not Hextech).
async fn step(core: &Arc<Core>, r: &mut Reader) -> bool {
    let Some(champion_id) = my_hextech_champion(core) else {
        return false;
    };
    let Some(game) = os::game_window().and_then(os::window_rect) else {
        return false;
    };
    // The client's language can be learned after the game started (a client that was still
    // starting up when the app connected): the names and the OCR language follow it.
    let client_lang = core_lang();
    if r.names.is_none() || r.names_lang != client_lang {
        match names().await {
            Ok(n) => {
                r.names = Some(Arc::new(n));
                r.names_lang = client_lang;
                if let Some(l) = client_lang.filter(|l| ocr::available(l)) {
                    r.lang = l;
                }
            }
            Err(e) => {
                log::warn!("card reader: {e:#}");
                return false;
            }
        }
    }
    let names = r.names.clone().expect("names");
    if !r.prepared {
        prepare(core, r).await;
    }
    // macOS shows nothing of other apps to an app the user did not let record the screen.
    if !os::screen_capture_allowed() {
        if !r.asked_screen {
            r.asked_screen = true;
            log::warn!("card reader: not allowed to record the screen (macOS privacy settings)");
            os::request_screen_capture();
        }
        return true;
    }
    // Mattofessor's own panel covers the cards and lists augments by name in columns: read
    // through it, its names look like cards in the wrong places. Wait until it closes.
    let level = my_level(core);
    if core.overlay_visible() {
        r.last.clear();
        r.misses += 1;
        if r.misses >= MISSES_TO_HIDE {
            r.hide(core);
        }
        r.next = r.pace(level);
        return true;
    }
    if !r.told {
        r.told = true;
        let st = status(core);
        let mode = crate::display::window_mode().await.unwrap_or("unknown");
        log::info!(
            "card reader: game window {}x{} at {},{}, League {mode}, game language {} (OCR {})",
            game.w, game.h, game.x, game.y, st.game_lang.unwrap_or("?"), if st.missing { "missing" } else { "ok" }
        );
        if st.missing {
            log::warn!("card reader: the system cannot read {} text (its OCR language is not installed)", st.game_lang.unwrap_or("?"));
        }
    }
    let first = r.lang;
    // Cards on screen (or just seen): every language every search, so a reroll is read at once.
    let tracking = r.track.layout.is_some() || OFFER.lock().is_some();
    let other_lang = first != "en" && (tracking || r.reads.is_multiple_of(OTHER_LANG_EVERY));
    if r.track.layout.is_none() {
        r.reads += 1;
    }
    let tell_black = !r.told_black;
    let read_started = std::time::Instant::now();
    let mut track = std::mem::take(&mut r.track);
    let (game_w, game_h) = (game.w as f64, game.h as f64);
    let looked = tauri::async_runtime::spawn_blocking(move || {
        let mut was_black = false;
        let mut grab = |at: os::Rect, search: bool| -> Option<(os::Image, f32)> {
            let img = os::capture(os::Rect { x: game.x + at.x, y: game.y + at.y, ..at })?;
            if search && tell_black && black(&img.rgba) {
                was_black = true;
                return None;
            }
            // A Retina capture has more pixels than the window has points.
            let f = at.w as f32 / img.w.max(1) as f32;
            Some((img, f))
        };
        let langs: &[&'static str] = if other_lang { &[first, "en"] } else { &[first] };
        let seen = track.look(&mut grab, game_w, game_h, &names, first, langs);
        (track, seen, was_black)
    })
    .await;
    r.read_time = read_started.elapsed();
    let seen = match looked {
        Ok((track, seen, was_black)) => {
            r.track = track;
            if was_black {
                r.told_black = true;
                log::warn!("card reader: the game screen captures as black (League in Full screen?)");
            }
            seen
        }
        Err(e) => {
            log::warn!("card reader: {e}");
            Seen::Nothing
        }
    };
    let (cards, layout, lang) = match seen {
        Seen::Cards { cards, layout, lang } => (cards, layout, lang),
        Seen::Moving => {
            r.last.clear();
            r.next = CONFIRM;
            return true;
        }
        Seen::Nothing => {
            r.last.clear();
            r.misses += 1;
            if r.misses >= MISSES_TO_HIDE {
                r.hide(core);
            }
            r.next = r.pace(level);
            return true;
        }
    };
    r.misses = 0;
    if let Some(lang) = lang {
        r.lang = lang;
    }
    let xs: Vec<(i32, f64)> = cards.iter().map(|(id, x)| (*id, x / game_w)).collect();
    if cfg!(debug_assertions) {
        log::info!("card read ({}): {}", lang.unwrap_or("titles"), describe(&xs));
    }
    let previous = std::mem::replace(&mut r.last, xs.clone());
    let same_cards = previous.len() == xs.len() && previous.iter().zip(&xs).all(|(a, b)| a.0 == b.0);
    if !same_cards {
        r.seen_at = Some(read_started);
    }
    if !settled(&previous, &xs) {
        // New cards (opening, or one just rerolled): look again soon.
        r.next = CONFIRM;
        return true;
    }
    r.next = TRACK_EVERY;

    let bracket_name = core.settings().aram_bracket;
    let champ = match aramhex::bracket(&bracket_name).await {
        Ok((info, b)) => aramhex::champion(&info, &bracket_name, &b, champion_id),
        Err(e) => {
            log::warn!("card reader stats: {e:#}");
            return true;
        }
    };
    let o = offer(champion_id, &champ, &xs);
    let changed = OFFER.lock().as_ref() != Some(&o);
    if changed {
        let after = r.seen_at.take().map(|t| t.elapsed().as_millis()).unwrap_or(0);
        log::info!("card win rates shown: {} ({after} ms after the cards were first seen; a read takes {} ms)", describe(&xs), r.read_time.as_millis());
        *OFFER.lock() = Some(o.clone());
        core.show_cards(strip(game, &layout), &o);
        shown(core, card_rects(game, &layout, &xs));
    }
    true
}

pub fn spawn(core: Arc<Core>) {
    watch_clicks();
    tauri::async_runtime::spawn(async move {
        let mut r = Reader::new();
        loop {
            r.next = SEARCH_EVERY;
            if DEMO.load(Ordering::Relaxed) {
                tokio::time::sleep(IDLE).await;
                continue;
            }
            let active = core.settings().card_reader && step(&core, &mut r).await;
            if !active {
                let _ = clear(&core);
                // A new game starts over (its window, language and data are prepared again).
                if r.prepared || r.told {
                    let names = r.names.take();
                    let names_lang = r.names_lang;
                    r = Reader::new();
                    r.names = names;
                    r.names_lang = names_lang;
                }
            }
            let wait = if active { r.next.max(r.read_time * READ_SHARE) } else { IDLE };
            tokio::time::sleep(wait).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_black_capture_is_seen() {
        let black = [0u8, 0, 0, 255].repeat(1000);
        assert!(super::black(&black));
        let mut cards = black.clone();
        for p in cards.as_chunks_mut::<4>().0.iter_mut().step_by(3) {
            p[0] = 200;
        }
        assert!(!super::black(&cards));
    }

    fn names() -> Names {
        let hextech: HashSet<i32> = [1088, 1325, 1225].into();
        Names::new(
            [
                (1088, "Ultimate Revolution"),
                (1325, "Glass Cannon"),
                (1225, "Dual Wield"),
                (9225, "Dual Wield"),
                (1326, "Glass Canon Pro"),
                (1, "Tank"),
                (1225, "双持"),
                (1310, "Clown College"),
                (1004, "Back To Basics"),
                (1388, "Infinite Recursion"),
                (1068, "Recursion"),
            ],
            &hextech,
        )
    }

    /// A line as the OCR gives it: its words side by side (10 px per letter, 6 px apart).
    fn line(text: &str, x: f32) -> Line {
        let mut words = Vec::new();
        let mut at = x;
        for t in text.split(' ') {
            let w = 10.0 * t.chars().count() as f32;
            words.push(Word { text: t.into(), x: at, y: 10.0, w, h: 20.0 });
            at += w + 6.0;
        }
        Line { text: text.into(), x, y: 10.0, w: at - 6.0 - x, h: 20.0, words }
    }

    fn middle(l: &Line) -> f32 {
        l.x + l.w / 2.0
    }

    /// The cards of a real pick (Hecarim, 7 Nov) as the OCR cut them in the game: two titles came
    /// as two lines each. Reading lines, "Clown College" was lost and "Recursion" (another
    /// augment) was shown at the right half of "Infinite Recursion".
    #[test]
    fn a_title_cut_into_two_lines_is_still_one_card() {
        let n = names();
        let lines = [
            line("Clown", 1142.0),
            line("College", 1208.0),
            line("Back To Basics", 1630.0),
            line("Infinite", 2103.0),
            line("Recursion", 2189.0),
        ];
        let found = cards(&lines, &n);
        let ids: Vec<i32> = found.iter().map(|(id, _)| *id).collect();
        assert_eq!(ids, [1310, 1004, 1388]);
        assert_eq!(middle(&found[2].1), (2103.0 + 2279.0) / 2.0, "the whole title's middle");
        assert_eq!(n.find("Recursion"), Some(1068), "the half alone names another augment");
        // Words of a title can sit far apart in a wide font (here 50 px for 20 px high words);
        // titles of neighbouring cards are farther apart.
        let wide = [line("Infinite", 2103.0), line("Recursion", 2233.0), line("Clown College", 2425.0)];
        let ids: Vec<i32> = cards(&wide, &n).iter().map(|(id, _)| *id).collect();
        assert_eq!(ids, [1388, 1310]);
    }

    /// A zh_CN pick (2026-12-03, level 15): HUD numbers at the band's left edge sat a few pixels
    /// higher than the titles. Rows anchored on them cut "屹立不倒" into "屹立倒" and "不", and
    /// "灵魂虹吸" likewise: one card of three was shown.
    #[test]
    fn hud_text_beside_does_not_cut_titles() {
        let n = Names::new([(227, "属性叠属性！"), (3131, "屹立不倒"), (77, "灵魂虹吸")], &HashSet::new());
        let w = |text: &str, x: f32, y: f32, w: f32, h: f32| Word { text: text.into(), x, y, w, h };
        let words = vec![
            w("卜", 84.0, 149.0, 2.0, 12.0),
            w("04", 139.0, 139.0, 35.0, 21.0),
            w("。", 172.0, 153.0, 7.0, 7.0),
            w("0", 180.0, 140.0, 21.0, 23.0),
            w("属", 1156.0, 149.0, 25.0, 25.0),
            w("性", 1184.0, 148.0, 26.0, 26.0),
            w("叠", 1213.0, 148.0, 24.0, 25.0),
            w("属", 1240.0, 149.0, 25.0, 25.0),
            w("性", 1268.0, 148.0, 26.0, 26.0),
            w("！", 1300.0, 153.0, 4.0, 20.0),
            w("屹", 1665.0, 149.0, 25.0, 25.0),
            w("立", 1692.0, 149.0, 26.0, 23.0),
            w("不", 1720.0, 150.0, 26.0, 24.0),
            w("倒", 1748.0, 148.0, 25.0, 26.0),
            w("灵", 2154.0, 149.0, 26.0, 25.0),
            w("魂", 2182.0, 148.0, 26.0, 26.0),
            w("虹", 2210.0, 148.0, 26.0, 25.0),
            w("吸", 2239.0, 150.0, 25.0, 24.0),
        ];
        let lines = [Line { text: String::new(), x: 0.0, y: 0.0, w: 0.0, h: 0.0, words }];
        let ids: Vec<i32> = cards(&lines, &n).iter().map(|(id, _)| *id).collect();
        assert_eq!(ids, [227, 3131, 77]);
    }

    #[test]
    fn junk_around_a_title_is_left_out() {
        let n = names();
        // A card frame and a sparkle read as letters on each side of the title.
        let lines = [line("Il Infinite Recursion x", 2083.0), line("+ Clown College", 1122.0)];
        let found = cards(&lines, &n);
        let ids: Vec<i32> = found.iter().map(|(id, _)| *id).collect();
        assert_eq!(ids, [1310, 1388]);
        assert_eq!(found[1].1.text, "Infinite Recursion");
        assert_eq!(found[1].1.x, 2083.0 + 26.0, "the box starts at the title");
    }

    #[test]
    fn a_name_inside_other_words_is_not_a_card() {
        let n = names();
        let lines = [
            line("Gain Recursion stacks on takedowns", 100.0),
            line("Deal Recursion", 900.0),
        ];
        assert!(cards(&lines, &n).is_empty());
    }

    #[test]
    fn matches_titles_despite_ocr_noise() {
        let n = names();
        assert_eq!(n.find("Ultimate Revolution"), Some(1088));
        assert_eq!(
            n.find("Ultimate Revo1ution"),
            Some(1088),
            "one wrong letter"
        );
        assert_eq!(
            n.find("Dual Wield"),
            Some(1225),
            "the Hextech id wins over an Arena one with the same name"
        );
        assert_eq!(n.find("双 持"), Some(1225), "Chinese with OCR spaces");
        assert_eq!(n.find("Tamk"), None, "short names match exactly only");
        assert_eq!(n.find("Reduce max Health by 30%. Deal an extra"), None);
    }

    #[test]
    fn chinese_titles_are_cards() {
        // What Windows' Chinese OCR read from a real Hextech ARAM pick (1525 px wide): each
        // character a word, with a description line under each title.
        let zh = |text: &str, x: f32, y: f32| {
            let chars: Vec<&str> = text.split(' ').collect();
            let words = chars
                .iter()
                .enumerate()
                .map(|(i, c)| Word { text: (*c).into(), x: x + i as f32 * 19.0, y, w: 16.0, h: 18.0 })
                .collect::<Vec<_>>();
            Line { text: text.into(), x, y, w: chars.len() as f32 * 19.0, h: 18.0, words }
        };
        let names = Names::new(
            [(1375, "吞噬灵魂"), (2116, "威能之追求"), (3116, "将他们放倒倒倒"), (1323, "残忍"), (3, "放倒")],
            &HashSet::new(),
        );
        let lines = [
            zh("吞 噬 灵 魂", 383.0, 99.0),
            zh("定 身 一 个 敌 方 雄 时 会 提 供", 313.0, 166.0),
            // The mouse covered the last character; the "、" is the cursor's edge.
            zh("威 能 之 追 求 、", 700.0, 99.0),
            zh("将 他 们 放 倒 倒 倒", 1028.0, 99.0),
        ];
        let ids: Vec<i32> = cards(&lines, &names).iter().map(|(id, _)| *id).collect();
        assert_eq!(ids, [1375, 2116, 3116]);
        // One wrong character in a long enough name still matches; a short one must be exact.
        assert_eq!(names.find("将他们放到倒倒"), Some(3116));
        assert_eq!(names.find("残恩"), None);
    }

    #[test]
    fn four_cards_are_read() {
        let lines = [
            line("Ultimate Revolution", 100.0),
            line("Glass Cannon", 700.0),
            line("Dual Wield", 1300.0),
            line("Clown College", 1900.0),
        ];
        let ids: Vec<i32> = cards(&lines, &names()).iter().map(|(id, _)| *id).collect();
        assert_eq!(ids, [1088, 1325, 1225, 1310]);
    }

    #[test]
    fn a_close_match_needs_a_clear_winner() {
        let names = Names::new([(1, "Glass Cannon"), (2, "Glass Cannot")], &HashSet::new());
        // One letter from both: a guess, not a match.
        assert_eq!(names.find("Glass Cannox"), None);
        assert_eq!(names.find("Glass Canon"), Some(1));
    }

    #[test]
    fn cards_are_ordered_left_to_right() {
        let mut tooltip = line("Glass Cannon Pro", 1300.0);
        for w in &mut tooltip.words {
            w.y = 60.0;
        }
        let lines = [
            line("Dual Wield", 1600.0),
            line("Speed", 700.0),
            tooltip,
            line("Ultimate Revolution", 100.0),
            line("Glass Cannon", 1100.0),
        ];
        let ids: Vec<i32> = cards(&lines, &names()).iter().map(|(id, _)| *id).collect();
        assert_eq!(
            ids,
            [1088, 1325, 1225],
            "the name on another row is not a card"
        );
    }

    #[test]
    fn shown_only_once_the_cards_stop_moving() {
        let opening = [(1097, 0.40), (1318, 0.55)];
        let open = [(1097, 0.357), (1318, 0.5), (1205, 0.643)];
        assert!(!settled(&[], &opening), "first read");
        assert!(!settled(&opening, &open), "a card more, and moved");
        assert!(settled(&open, &[(1097, 0.358), (1318, 0.5), (1205, 0.642)]), "same places");
        assert!(
            !settled(&open, &[(1097, 0.357), (1318, 0.5), (1088, 0.643)]),
            "the third card was rerolled"
        );
    }

    #[test]
    fn best_card_skips_small_samples() {
        let row = |id, delta: f64, low| AugRow {
            id,
            games: 1000,
            win_rate: 0.5 + delta,
            smoothed: 0.5 + delta,
            delta,
            low_sample: low,
        };
        let champ = aramhex::Champion {
            source: aramhex::Source {
                patch: String::new(),
                snapshot_at: String::new(),
                matches: 0,
                bracket: "all".into(),
            },
            champion: None,
            augments: vec![
                row(1, 0.09, true),
                row(2, 0.005, false),
                row(3, -0.04, false),
            ],
        };
        let o = offer(119, &champ, &[(1, 0.3), (2, 0.5), (3, 0.7), (4, 0.9)]);
        let best: Vec<i32> = o.cards.iter().filter(|c| c.best).map(|c| c.id).collect();
        assert_eq!(best, [2]);
        assert!(o.cards[3].stat.is_none());
        let alone = offer(119, &champ, &[(1, 0.3), (3, 0.5), (4, 0.7)]);
        assert!(
            alone.cards.iter().all(|c| !c.best),
            "one card with enough games has nothing to be best against"
        );
    }

    /// Titles 489 px apart with their middles at y 593 of a 3440x1440 window.
    fn titles(xs: &[(i32, f64)]) -> Vec<(i32, Line)> {
        xs.iter().map(|(id, x)| (*id, Line { text: String::new(), x: *x as f32 - 60.0, y: 583.0, w: 120.0, h: 20.0, words: Vec::new() })).collect()
    }

    #[test]
    fn strip_sits_above_the_cards() {
        let game = os::Rect { x: 0, y: 0, w: 3440, h: 1440 };
        let found = titles(&[(1, 1231.0), (2, 1720.0), (3, 2209.0)]);
        let l = layout(&found, 3440.0, 1440.0);
        assert_eq!((l.title_y, l.unit), (593.0, 489.0));
        let r = strip(game, &l);
        assert_eq!((r.y, r.h), (155, 98), "card top at 259");
        let outer = layout(&[found[0].clone(), found[2].clone()], 3440.0, 1440.0);
        assert_eq!(outer.unit, 489.0, "two outer cards give the same spacing");
        assert_eq!(outer.slots, [1231.0, 1720.0, 2209.0], "and the middle place between them");
    }

    #[test]
    fn a_layout_has_a_place_for_each_card_of_the_offer() {
        // The middle card missed: its place is between the two read.
        let l = layout(&titles(&[(1, 1231.0), (3, 2209.0)]), 3440.0, 1440.0);
        assert_eq!(l.slots.len(), 3);
        // One card read: three places, a guessed spacing apart.
        let l = layout(&titles(&[(1, 1720.0)]), 3440.0, 1440.0);
        assert_eq!(l.slots, [1231.0, 1720.0, 2209.0]);
        // The left two of three.
        let l = layout(&titles(&[(1, 1231.0), (2, 1720.0)]), 3440.0, 1440.0);
        assert_eq!(l.slots, [1231.0, 1720.0, 2209.0]);
        // Four cards (half a spacing off the middle).
        let l = layout(&titles(&[(1, 1475.5), (2, 1964.5)]), 3440.0, 1440.0);
        assert_eq!(l.slots, [986.5, 1475.5, 1964.5, 2453.5]);
        // Not centred: only the cards read.
        let l = layout(&titles(&[(1, 900.0), (2, 1389.0)]), 3440.0, 1440.0);
        assert_eq!(l.slots, [900.0, 1389.0]);
    }

    #[test]
    fn a_pick_is_owed_at_levels_3_7_11_15() {
        assert!(!owed(2, 0));
        assert!(owed(3, 0));
        assert!(!owed(6, 1));
        assert!(owed(7, 1));
        assert!(owed(16, 3));
        assert!(!owed(18, 4));
    }

    #[test]
    fn the_card_clicked_last_is_the_one_taken() {
        // Three cards 489 px apart, titles at y 593 of the screen (band from y 432).
        let found = titles(&[(11, 1231.0), (22, 1720.0), (33, 2209.0)]);
        let game = os::Rect { x: 0, y: 0, w: 3440, h: 1440 };
        let xs: Vec<(i32, f64)> = found.iter().map(|(id, l)| (*id, mid_x(l) / 3440.0)).collect();
        let rects = card_rects(game, &layout(&found, 3440.0, 1440.0), &xs);
        let r = rects[1].1;
        assert_eq!((r.x, r.y, r.w), (1502, 259, 435), "the middle card's face, from its top edge");
        assert_eq!(r.y + r.h, 862, "short of the reroll button under the card");

        let start = Instant::now();
        let at = |ms: u64, x: i32, y: i32| (start + Duration::from_millis(ms), x, y);
        let now = start + Duration::from_secs(3);
        // A reroll under the left card, then a click on the right card.
        let clicks = [at(100, 1231, 900), at(1500, 2209, 600)];
        assert_eq!(clicked(&rects, &clicks, start, now), Some(33));
        assert_eq!(clicked(&rects, &clicks[..1], start, now), None, "a reroll is not a pick");
        // A click between two cards, or from before these cards were shown, picks nothing.
        assert_eq!(clicked(&rects, &[at(100, 1475, 600)], start, now), None);
        assert_eq!(clicked(&rects, &[at(100, 1720, 600)], start + Duration::from_millis(500), now), None);
        // The last click on a card wins.
        assert_eq!(clicked(&rects, &[at(100, 1231, 600), at(200, 1720, 600)], start, now), Some(22));
        // Too long ago.
        assert_eq!(clicked(&rects, &[at(100, 1720, 600)], start, start + Duration::from_secs(30)), None);
    }

    /// The real cards from a Hextech ARAM game: the title row of a 3440x1440 screen (its left
    /// 2752 pixels), English client.
    #[test]
    fn reads_real_cards() {
        if !ocr::available("en") {
            eprintln!("no English OCR on this PC: skipped");
            return;
        }
        let file = std::fs::File::open(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/testdata/cards-en-3440x1440.png"
        ))
        .unwrap();
        let mut dec = png::Decoder::new(std::io::BufReader::new(file));
        dec.set_transformations(png::Transformations::EXPAND | png::Transformations::ALPHA);
        let mut reader = dec.read_info().unwrap();
        let mut buf = vec![0; reader.output_buffer_size()];
        let info = reader.next_frame(&mut buf).unwrap();
        assert_eq!(info.color_type, png::ColorType::Rgba);
        let lines = ocr::read(&buf[..info.buffer_size()], info.width, info.height, "en").unwrap();
        let found = cards(&lines, &names());
        let ids: Vec<i32> = found.iter().map(|(id, _)| *id).collect();
        assert_eq!(ids, [1088, 1325, 1225], "lines read: {lines:?}");
        let xs: Vec<f64> = found
            .iter()
            .map(|(_, l)| ((l.x + l.w / 2.0) / info.width as f32) as f64)
            .collect();
        assert!(
            (xs[0] - 0.447).abs() < 0.02 && (xs[2] - 0.803).abs() < 0.02,
            "{xs:?}"
        );
    }
}

/// Scans saved augment card samples (`MF_SAMPLES` = a capture folder, `MF_AUGMENTS` = CDragon's
/// cherry-augments.json) and prints where cards were found. Run by hand:
/// `cargo test --lib scan_samples -- --ignored --nocapture`.
#[cfg(test)]
mod scan {
    use super::*;

    #[test]
    #[ignore]
    fn scan_samples() {
        let dir = std::env::var("MF_SAMPLES").expect("MF_SAMPLES");
        let raw: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(std::env::var("MF_AUGMENTS").expect("MF_AUGMENTS")).unwrap(),
        )
        .unwrap();
        let augs = crate::augments::parse(&raw);
        let names = Names::new(
            augs.iter().map(|(id, a)| (*id, a.name.as_str())),
            &HashSet::new(),
        );
        let mut files: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|e| e == "png"))
            .collect();
        files.sort();
        let (mut with, mut total) = (0, 0);
        for f in files {
            let mut dec =
                png::Decoder::new(std::io::BufReader::new(std::fs::File::open(&f).unwrap()));
            dec.set_transformations(png::Transformations::EXPAND | png::Transformations::ALPHA);
            let mut reader = dec.read_info().unwrap();
            let mut buf = vec![0; reader.output_buffer_size()];
            let info = reader.next_frame(&mut buf).unwrap();
            // Samples hold 12%-88% of the window height; read the same band the reader does.
            let win_h = info.height as f64 / 0.76;
            let y0 = ((BAND.0 - 0.12) * win_h) as u32;
            let h = ((BAND.1 - BAND.0) * win_h) as u32;
            let row = (info.width * 4) as usize;
            let band = &buf[y0 as usize * row..(y0 + h) as usize * row];
            let lines = ocr::read(band, info.width, h, "en").unwrap();
            // MF_LINES=1 prints every line the OCR read, to see why a title did not match.
            if std::env::var_os("MF_LINES").is_some() {
                for l in &lines {
                    println!("  {:?} x={:.0} y={:.0} w={:.0} h={:.0}", l.text, l.x, l.y, l.w, l.h);
                }
            }
            let found = cards(&lines, &names);
            total += 1;
            if found.len() >= 2 {
                with += 1;
                let desc: Vec<String> = found
                    .iter()
                    .map(|(id, l)| {
                        format!(
                            "{} x={:.3} y={:.3}",
                            augs[id].name,
                            (l.x + l.w / 2.0) / info.width as f32,
                            (y0 as f64 + (l.y + l.h / 2.0) as f64) / win_h + 0.12
                        )
                    })
                    .collect();
                println!(
                    "{}: {}",
                    f.file_name().unwrap().to_string_lossy(),
                    desc.join(" | ")
                );
            }
        }
        println!("cards found in {with} of {total} samples");
    }
    /// Every sample of one game folder (`MF_SAMPLES`) read like the reader does in a game of the
    /// client's language (`MF_LANG`, "zh" by default, then English), with the client's augment
    /// lists as the app caches them (`MF_AUG_EN`, `MF_AUG_ZH`: the "augments:*" values of the kv
    /// table). Prints each frame with cards and, for a frame with fewer cards than its neighbours,
    /// the lines the OCR read (`MF_LINES=1`: for every frame). Run by hand:
    /// `cargo test --lib scan_game -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn scan_game() {
        let list = |var: &str| -> Vec<(i32, String)> {
            let (_, raw): (i64, serde_json::Value) = serde_json::from_str(&std::fs::read_to_string(std::env::var(var).expect(var)).unwrap()).unwrap();
            crate::augments::parse(&raw).into_iter().map(|(id, a)| (id, a.name)).collect()
        };
        let (en, zh) = (list("MF_AUG_EN"), list("MF_AUG_ZH"));
        let names = Names::new(en.iter().chain(zh.iter()).map(|(id, n)| (*id, n.as_str())), &HashSet::new());
        let lang: &'static str = if std::env::var("MF_LANG").as_deref() == Ok("en") { "en" } else { "zh" };
        let dir = std::env::var("MF_SAMPLES").expect("MF_SAMPLES");
        let mut files: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e == "png")).collect();
        files.sort();
        let all_lines = std::env::var_os("MF_LINES").is_some();
        let (mut frames, mut counts) = (0, std::collections::BTreeMap::<usize, u32>::new());
        for f in files {
            let mut dec = png::Decoder::new(std::io::BufReader::new(std::fs::File::open(&f).unwrap()));
            dec.set_transformations(png::Transformations::EXPAND | png::Transformations::ALPHA);
            let mut reader = dec.read_info().unwrap();
            let mut buf = vec![0; reader.output_buffer_size()];
            let info = reader.next_frame(&mut buf).unwrap();
            let win_h = info.height as f64 / 0.76;
            let y0 = ((BAND.0 - 0.12) * win_h) as u32;
            let h = ((BAND.1 - BAND.0) * win_h) as u32;
            let row = (info.width * 4) as usize;
            let band = &buf[y0 as usize * row..(y0 + h) as usize * row];
            let mut best: (Vec<(i32, f64)>, Vec<Line>) = (Vec::new(), Vec::new());
            for l in [lang, "en"] {
                let lines = ocr::read(band, info.width, h, l).unwrap();
                let found: Vec<(i32, f64)> = cards(&lines, &names).iter().map(|(id, ln)| (*id, ((ln.x + ln.w / 2.0) / info.width as f32) as f64)).collect();
                if found.len() > best.0.len() || best.1.is_empty() {
                    best = (found, lines);
                }
            }
            if std::env::var_os("MF_PHRASES").is_some() {
                for p in phrases(&best.1) {
                    let t: Vec<String> = p.iter().map(|w| format!("{}@{:.0},{:.0},w{:.0},h{:.0}", w.text, w.x, w.y, w.w, w.h)).collect();
                    println!("    phrase {:?} -> {:?}", t, title(&p, &names).map(|(id, l)| (id, l.text)));
                }
            }
            frames += 1;
            *counts.entry(best.0.len()).or_default() += 1;
            let name = f.file_name().unwrap().to_string_lossy().to_string();
            if !best.0.is_empty() || all_lines {
                println!("{name}: {}", describe(&best.0));
            }
            if (best.0.len() == 1 || best.0.len() == 2) || all_lines {
                for l in &best.1 {
                    let mid = (l.x + l.w / 2.0) / info.width as f32;
                    if mid > 0.25 && mid < 0.75 {
                        println!("    {:?} mid={mid:.3} y={:.0} h={:.0}", l.text, l.y, l.h);
                    }
                }
            }
        }
        println!("{frames} frames; cards found per frame: {counts:?}");
    }
    /// Every sample of one game folder (`MF_SAMPLES`) read by the old reader (the whole band) and
    /// the new one (a search, then title reads, following the cards from frame to frame), with the
    /// client's augment lists (`MF_AUG_EN`, `MF_AUG_ZH`). Prints the cards each found per frame
    /// where they differ, the counts, and the time the reads took. Run by hand:
    /// `cargo test --lib replay_game -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn replay_game() {
        let list = |var: &str| -> Vec<(i32, String)> {
            let (_, raw): (i64, serde_json::Value) = serde_json::from_str(&std::fs::read_to_string(std::env::var(var).expect(var)).unwrap()).unwrap();
            crate::augments::parse(&raw).into_iter().map(|(id, a)| (id, a.name)).collect()
        };
        let (en, zh) = (list("MF_AUG_EN"), list("MF_AUG_ZH"));
        let names = Names::new(en.iter().chain(zh.iter()).map(|(id, n)| (*id, n.as_str())), &HashSet::new());
        let dir = std::env::var("MF_SAMPLES").expect("MF_SAMPLES");
        let mut files: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e == "png")).collect();
        files.sort();
        let mut track = Tracker::default();
        let (mut old_n, mut new_n, mut fresh_n) = (std::collections::BTreeMap::<usize, u32>::new(), std::collections::BTreeMap::<usize, u32>::new(), std::collections::BTreeMap::<usize, u32>::new());
        let (mut old_ms, mut search_ms, mut title_ms, mut searches, mut title_reads) = (0u128, 0u128, 0u128, 0u32, 0u32);
        let mut prev_t = -1.0;
        for f in files {
            let name = f.file_name().unwrap().to_string_lossy().to_string();
            let t: f64 = name[1..7].parse().unwrap_or(0.0);
            let mut dec = png::Decoder::new(std::io::BufReader::new(std::fs::File::open(&f).unwrap()));
            dec.set_transformations(png::Transformations::EXPAND | png::Transformations::ALPHA);
            let mut reader = dec.read_info().unwrap();
            let mut buf = vec![0; reader.output_buffer_size()];
            let info = reader.next_frame(&mut buf).unwrap();
            buf.truncate(info.buffer_size());
            let img = os::Image { w: info.width, h: info.height, rgba: buf };
            let win_h = img.h as f64 / 0.76;
            let win_w = img.w as f64;
            let top = (0.12 * win_h).round() as i32;
            // The old reader: the whole band, Chinese then English.
            let y0 = ((BAND.0 - 0.12) * win_h) as u32;
            let bh = ((BAND.1 - BAND.0) * win_h) as u32;
            let band = crop(&img, 0, y0, img.w, bh, 1);
            let started = Instant::now();
            let mut old: Vec<i32> = Vec::new();
            for l in ["zh", "en"] {
                let lines = ocr::read(&band.rgba, band.w, band.h, l).unwrap();
                let found: Vec<i32> = cards(&lines, &names).iter().map(|(id, _)| *id).collect();
                if found.len() > old.len() {
                    old = found;
                }
                if old.len() >= 2 {
                    break;
                }
            }
            old_ms += started.elapsed().as_millis();
            let mut grab = |at: os::Rect, _search: bool| -> Option<(os::Image, f32)> {
                let y = (at.y - top).max(0) as u32;
                Some((crop(&img, at.x.max(0) as u32, y, at.w as u32, at.h as u32, 1), 1.0))
            };
            // Frames more than 2 s apart: the reader looked many times between, start over.
            if t - prev_t > 2.0 {
                track = Tracker::default();
            }
            prev_t = t;
            let mut look = |track: &mut Tracker, grab: &mut dyn FnMut(os::Rect, bool) -> Option<(os::Image, f32)>| {
                let searching = track.layout.is_none();
                let started = Instant::now();
                let seen = track.look(grab, win_w, win_h, &names, "zh", &["zh", "en"]);
                let ms = started.elapsed().as_millis();
                match seen {
                    Seen::Cards { cards, lang, .. } => {
                        if lang.is_some() || searching {
                            search_ms += ms;
                            searches += 1;
                        } else {
                            title_ms += ms;
                            title_reads += 1;
                        }
                        cards.iter().map(|(id, _)| *id).collect::<Vec<i32>>()
                    }
                    _ => {
                        search_ms += ms;
                        searches += 1;
                        Vec::new()
                    }
                }
            };
            // The new reader with what it knew from the frames before, then (twice: a search and
            // a title read) as if this frame were its first.
            let mut new = look(&mut track, &mut grab);
            if new.is_empty() && track.layout.is_some() {
                new = look(&mut track, &mut grab);
            }
            let mut fresh_track = Tracker::default();
            let mut fresh = look(&mut fresh_track, &mut grab);
            if fresh_track.layout.is_some() {
                fresh = look(&mut fresh_track, &mut grab);
            }
            *old_n.entry(old.len()).or_default() += 1;
            *new_n.entry(new.len()).or_default() += 1;
            *fresh_n.entry(fresh.len()).or_default() += 1;
            if old != new || new != fresh || std::env::var_os("MF_ALL").is_some() {
                println!("{name}: old {old:?} new {new:?} fresh {fresh:?}");
            }
        }
        println!("cards per frame: old {old_n:?}");
        println!("                 new {new_n:?}");
        println!("               fresh {fresh_n:?}");
        println!("time: old {old_ms} ms; new searches {searches} x {} ms, title reads {title_reads} x {} ms", search_ms / searches.max(1) as u128, title_ms / title_reads.max(1) as u128);
    }
    /// One screenshot (`MF_IMAGE`, a PNG of the whole game window) read in both languages, with
    /// the client's augment lists as the app caches them (`MF_AUG_EN`, `MF_AUG_ZH`: the
    /// "augments:*" values of the kv table). Prints what each step saw. Run by hand:
    /// `cargo test --lib scan_image -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn scan_image() {
        let list = |var: &str| -> Vec<(i32, String)> {
            let (_, raw): (i64, serde_json::Value) = serde_json::from_str(&std::fs::read_to_string(std::env::var(var).expect(var)).unwrap()).unwrap();
            crate::augments::parse(&raw).into_iter().map(|(id, a)| (id, a.name)).collect()
        };
        let (en, zh) = (list("MF_AUG_EN"), list("MF_AUG_ZH"));
        let names = Names::new(en.iter().chain(zh.iter()).map(|(id, n)| (*id, n.as_str())), &HashSet::new());
        let path = std::env::var("MF_IMAGE").expect("MF_IMAGE");
        let mut dec = png::Decoder::new(std::io::BufReader::new(std::fs::File::open(&path).unwrap()));
        dec.set_transformations(png::Transformations::EXPAND | png::Transformations::ALPHA);
        let mut reader = dec.read_info().unwrap();
        let mut buf = vec![0; reader.output_buffer_size()];
        let info = reader.next_frame(&mut buf).unwrap();
        let (w, h) = (info.width, info.height);
        let y0 = (BAND.0 * h as f64) as u32;
        let bh = ((BAND.1 - BAND.0) * h as f64) as u32;
        let row = (w * 4) as usize;
        let band = &buf[y0 as usize * row..(y0 + bh) as usize * row];
        println!("{path}: {w}x{h}, band y {y0}..{}", y0 + bh);
        for lang in ["en", "zh", "zh"] {
            let t = std::time::Instant::now();
            let lines = ocr::read(band, w, bh, lang).unwrap();
            let ms = t.elapsed().as_millis();
            let found = cards(&lines, &names);
            println!("[{lang}] {ms} ms, {} lines, cards: {:?}", lines.len(), found.iter().map(|(id, l)| (*id, l.text.clone(), ((l.x + l.w / 2.0) / w as f32 * 1000.0).round() / 1000.0)).collect::<Vec<_>>());
            if std::env::var_os("MF_LINES").is_some() {
                for l in &lines {
                    println!("  {:?} x={:.0} y={:.0} w={:.0} h={:.0}", l.text, l.x, l.y, l.w, l.h);
                }
            }
        }
    }
}

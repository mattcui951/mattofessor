# Developing Mattofessor

For contributors: how the app is laid out, where its data comes from in detail, how to run, test, build and release it. What players see is in the [README](../README.md).

## Layout

| Path | What |
|---|---|
| `src-tauri/src/lcu.rs` | League client API: lockfile discovery, requests |
| `src-tauri/src/game.rs` | Game flow watcher, champ select / in-game rosters, scouting |
| `src-tauri/src/analysis.rs` | Player summary and tag rules (unit tested) |
| `src/lib/coach.ts`, `src-tauri/src/coach.rs` | Post-game timeline analysis, evidence selection and opt-in model requests |
| `src-tauri/src/positions.rs` | Role inference |
| `src-tauri/src/builds.rs` | Builds from OP.GG, rune page and item set import |
| `src-tauri/src/opgg.rs` | OP.GG public endpoint client, its text format parser, tier lists |
| `src-tauri/src/aramhex.rs` | Hextech ARAM statistics (AramHex open data): download, checks, views, augment picks, item win rates |
| `src-tauri/src/content.rs` | The admin's builds and tier lists: following the `content` branch, editing, publishing with `gh` |
| `src-tauri/src/data.rs` | Refreshed Hextech ARAM modifiers, rules and patch notes: following the `data` branch |
| `src-tauri/src/branch.rs` | Reading a branch of this repository at its latest commit |
| `tools/refresh-data/` | Builds the `data` branch (run by `.github/workflows/refresh-data.yml`) |
| `tools/tft/` | Builds the `tft` branch, Teamfight Tactics comp statistics (run by `.github/workflows/tft-data.yml`, `tft-riot.yml`, both started by `tft-clock.yml`) |
| `src-tauri/src/cards.rs` | Augment card reader: finds the offered cards on screen, places the win rates above them |
| `src-tauri/src/ocr/` | Text recognition: Windows.Media.Ocr on Windows, Vision on macOS |
| `src-tauri/src/os/` | The system: processes, other apps' windows, the in-game windows over the game, screen capture (Win32 on Windows; libproc, Quartz, AppKit panels and ScreenCaptureKit on macOS) |
| `src-tauri/src/hotkeys/` | In-game hotkeys: a keyboard hook on Windows, system hotkeys on macOS |
| `src-tauri/src/augments.rs` | Augment names, rarity and icons |
| `src-tauri/src/tftcard.rs` | The pinned TFT comp card's rules: the stored pin, the snapshot a TFT game starts with, hotkey routing (unit tested); the window is in `core.rs` (`tftcard`), the page `src/overlay/TftCard.svelte`, the snapshot `src/lib/tft-pin.ts` |
| `src-tauri/src/core.rs` | The app's windows (main, overlay, spell timers), hotkeys |
| `src-tauri/src/store.rs` | SQLite cache in `%APPDATA%\Mattofessor\cache.db` (checked at start; a damaged file is rebuilt from its readable rows) |
| `src/` | Svelte UI; `src/lib/i18n.svelte.ts` holds every string in both languages |

Settings and the log live in `%APPDATA%\Mattofessor` (Windows) or
`~/Library/Application Support/Mattofessor` (macOS).

## Develop

```bash
npm install
npm run tauri dev
```

Tests: `cargo test` in `src-tauri`, `npx vitest run`, `npx svelte-check`.

Debug builds keep their data in `%APPDATA%\Mattofessor-dev` (macOS:
`~/Library/Application Support/Mattofessor-dev`; their own WebView data and keychain item too),
so a dev run never opens the installed app's database.

During `tauri dev`, the app serves a JSON bridge on `http://127.0.0.1:17431`. With the dev server running,
`http://localhost:1431/` (`#overlay`, `#spells`) renders the real UI in a browser with live data.
The TFT pages (`#/tft/comps`, `units`, `items`, `traits`, `augments`, `trends`, `builder`, `lists`,
`tables`, `recipes`) read the `tft` branch through the bridge; `?standalone` (no debug app needed)
uses `src/dev/tft-sample.json` and the `tft-stats`, `tft-set` and `tft-history` samples, and `?tftstale`, `?tftoffline`, `?tftempty`, `?tftnoaug` and
`?tftgame` show the other states. Standalone is an admin's copy, so the TFT region picker offers the sample Riot regions
(KR, EUW, NA, KR+EUW+NA); `?noadmin` is a player's copy (no picker), `?noadmin&tftriotflag` a player's copy with the
index's `riotRegions` flag on (only regions with 2,000+ master boards and a comp), `?tftnoriot` an index without Riot regions.
Use `?standalone&tftriotreal` for the published index and matching data files, including the
actual regional match counts. This preview needs a connection to the data feed.

With `npm run dev` running on port 1431, run `node tools/check-tft-ui.cjs` with Playwright and its
Chromium browser installed. For a global Playwright install, first set `$env:NODE_PATH = npm root -g`
in PowerShell or `export NODE_PATH="$(npm root -g)"` in a POSIX shell. The check uses local samples,
blocks external requests and exercises item spacing, rank and patch changes, offline recovery,
search and pins. No League client or API token is needed.

`node tools/check-live-ui.cjs` (same setup, debug app not needed) checks that live-game rows stay inside their team
at every window width. `UI_LANG=zh` picks the language, `SHOTS=<folder>` saves screenshots.

`node tools/check-save-ui.cjs` (same setup) checks that a board, comp list or pin that could not be stored is not reported or
shown as stored.

TFT reference texts (hover cards, "Ability and stats", "What it does", trait steps; format in `docs/tft-ref-format.md`):
`loadRef` in `src/lib/tft.svelte.ts` reads `<patch>/ref/<lang>.json` for the UI language (English when that file is missing),
lookups are in `src/lib/tft-ref.ts`, the card is `src/components/tft/TftRefCard.svelte` drawn by `HoverLayer`, and
`TftIcon`, `TftUnit` and `TftTraitChip` attach it. The index flag `ref: false` hides all of it. The standalone preview serves
`src/dev/tft-ref-sample.json` (zh: the whole set from Tencent; en: hand-written for the top comps only, so other ids show the
plain name tooltip; ko leaves three abilities in Chinese); `?lang=zh|zh-TW|ko|fr|ru` switches the language, `?tftnoref` drops
the ref files from the index and `?tftrefoff` sets the kill switch. The pinned card window has no hover cards.

### Test the post-game review

On your own profile, choose **AI review** beside a completed Summoner's Rift normal or ranked
game. The League client supplies the full match and `/lol-match-history/v1/game-timelines/{gameId}`.
Only the minute gold samples, kills and major monster events are kept in the timeline cache for
this session. Incomplete results have a retry button. Gold markers show the nearest available
sample. The lead change highlights the largest sign change of at least 500 gold over approximately
two minutes. Lane labels can be ambiguous, so the player can select any enemy for comparison.
Check both rosters, your rune paths and final items against the scoreboard. The damage split covers
all sources over the full game. It appears only with all three damage categories and a positive total.
The coach has no purchase history, replay footage or information about player intent.

The desktop app reads the following environment variables at runtime. Restart it after changing them.

- `MATTOFESSOR_OLLAMA_MODEL` chooses an installed model served at `http://127.0.0.1:11434/api/chat`.
  This takes priority. Use a locally hosted model for offline inference. A failed call never falls
  back to OpenAI.
- `OPENAI_API_KEY` enables the [OpenAI Responses API](https://developers.openai.com/api/docs/guides/text).
  `MATTOFESSOR_COACH_MODEL` overrides the default `gpt-5.4-mini`. Calls can incur charges on that account.
- With neither variable set, the charts, death review and practice goal work independently.
  Both providers must support structured output for the initial review.

The provider is shown before generation. Only a click to generate or send a question invokes a model.
The request includes both teams' champions, your runes and damage split, your and the opponents'
final inventories (slots 0–5), enemy damage to champions, involvement in your recorded deaths,
selected match statistics, time-stamped facts, the language, the question and at most three previous
exchanges. When the game and local data patches match, the app supplies alternative keystones from
the same path and alternative secondary runes from the same rows. The first response requires four
nonempty fields for team interactions, runes, item choices and practice. The app reports incomplete
responses without retrying. Follow-ups accept plain text and use the current selection. The summary
excludes player identifiers, game IDs, raw client data and credentials. The provider receives free
text as entered. Answers stay in the mounted match row. Timeline and model requests use desktop IPC
only. The browser preview shows the scoreboard fallback. Packaged debug builds keep the HTTP bridge off.

Run `npm test` and `cargo test --manifest-path src-tauri/Cargo.toml --lib coach::tests` without an API key.
To test the standalone desktop app locally, run `npm run tauri -- build --debug --no-bundle`.

### Test a game without playing

```bash
py -I tools/mock_client.py --champ-select 30 --length 600          # Windows
/usr/bin/python3 -I tools/mock_client.py --champ-select 30 --length 600   # macOS
```

Then run the app with `tools/dev-mock.cmd` (macOS: `tools/dev-mock.sh`). On macOS use a Python
that trusts the system's certificates (`/usr/bin/python3`; the python.org build needs its
"Install Certificates" step first). The mock replays one of your past Summoner's Rift
games as if it were happening now: a stand-in client (real player lookups are forwarded to the
running League client), a Live Client API with a game clock, and a stand-in game window
named `Mattofessor Mock Game(.exe)` (so other League tools ignore it). Rune page and item set
writes are recorded in `tools/.mock/writes.log` instead of changing your account.

`--game <id>` replays a specific game (one of your Hextech ARAM games gives mode `KIWI`),
`--level-every 20` levels up faster and `--deaths` kills you for 15 s of every minute, which
together exercise the augment pick flow. Settings > Augment reader > "Collect augment card
samples" saves the middle of the game window while you are dead, plus the live augment data,
during Hextech ARAM games to `%APPDATA%\Mattofessor\augment-captures` (off by default).
`--screen <image or video>` makes the stand-in game window show it at its own size instead of
a test pattern: a full-size frame with augment cards exercises the card reader, and a video of
saved samples (cards flying in, a reroll) exercises how it follows them. `--at 3440,0` opens the
window there (e.g. on a second monitor). Run the dev app with `MATTOFESSOR_DATA_DIR=<folder>` to
keep a test run's data apart; debug builds log where each card win rate landed (`report:`).
`MATTOFESSOR_DEVTOOLS_PORT=<port>` (debug builds) opens the real WebView2 windows to DevTools on
that port, so a script can send keys and mouse wheel through the browser's own input path and
read the page (e.g. to check zoom). To check the reader against saved samples:
`MF_SAMPLES=<capture folder> MF_AUGMENTS=<cherry-augments.json> cargo test --lib scan_samples -- --ignored --nocapture`
(add `MF_LINES=1` to print every line the OCR read). Frames from a game video work too: cut them
to the same band, e.g. `ffmpeg -i match.mp4 -vf "fps=1,scale=3440:1440,crop=3440:1094:0:172" -pix_fmt rgba frames/t%06d.png`.
`--tft` acts as a Teamfight Tactics game (queue 1100, map 22; Lobby, Matchmaking, InProgress, EndOfGame, no champ select, no Live Client API): the app must show it as a TFT game and look up nobody. Add `--no-client` (TFT only) when no League client is running: a stand-in account and game, nothing forwarded (set `MATTOFESSOR_DEVTOOLS_PORT` for the dev app to drive its pages from a script).
`--summoner-down 60` keeps the signed-in account unanswered for the first 60 s, like a client
that is still starting (e.g. right after switching accounts).
`--history-lag 120` acts like the real client after a game: your match history answers 500 for
the first quarter, leaves the game out until 120 s after it ends, and the full game is readable
from half way (the mock stays up that long). Use it with a fresh `MATTOFESSOR_DATA_DIR`, so the
game is not already saved, to see the profile pick up the finished game by itself.

On Windows the in-game hotkeys use a low-level keyboard hook, because League's game window
blocks ordinary global hotkeys while it has focus (macOS uses system hotkeys).
`py -I tools/nohotkeys_window.py` opens a window that blocks hotkeys the same way and presses Ctrl+Shift+F13 in it (`--check-registerhotkey` shows the
problem with ordinary hotkeys); set that as the overlay hotkey to test during a mock game.
`tools/inspect_windows.py` prints the app's windows (position, topmost, focus).

## Build

```bash
npm run tauri build
```

On Windows this produces an NSIS installer that installs for all users under
`C:\Program Files\Mattofessor`. On macOS it produces `Mattofessor.app` and a dmg
(`src-tauri/tauri.macos.conf.json`; add `--target universal-apple-darwin` for Apple Silicon and
Intel in one, as releases do). It is signed with the Developer ID certificate named in that file
(it must be in your keychain) and notarized when `APPLE_ID`, `APPLE_PASSWORD` (an app-specific
password) and `APPLE_TEAM_ID` are set.

## Releasing a new version

Bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`,
commit, then push an annotated tag; its message becomes the release notes:

```bash
git tag -a v0.2.1 -m "What changed, one line per change"
git push origin v0.2.1
```

GitHub Actions (`.github/workflows/release.yml`) runs the tests and builds on Windows (the
installer) and macOS (a universal app and dmg), attaches both to a draft release, then writes
`latest.json` from both builds' update signatures and publishes it. Installed copies read `releases/latest/download/latest.json`, so they see the new
version as soon as the release is published.

Updates are signed: the app only installs a download whose signature matches the public key in
`src-tauri/tauri.conf.json`. The private key lives outside the repository
(`%USERPROFILE%\.tauri\mattofessor.key`, password in `mattofessor.key.password`) and in the
repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep a
backup of both files: without them, existing installs cannot be updated (friends would have to
reinstall by hand). A local `npm run tauri build` needs the same two values as environment
variables.

## Where the data comes from

Everything comes from the signed-in League client's own local API (the "LCU": the lockfile
in the League folder gives its port and password) and the game's Live Client Data API
(`https://127.0.0.1:2999`). Names and icons come from Riot's public Data Dragon CDN. No server of our
own; a Riot API key is optional (see below).

Meta and builds come from two public sources, cached locally so the app keeps working offline:

- **Summoner's Rift** (and the skill order and starting items of Hextech ARAM builds, from classic ARAM): OP.GG's public endpoint
  (`https://mcp-api.op.gg/mcp`, [opgginc/opgg-mcp](https://github.com/opgginc/opgg-mcp)): lane
  tier lists and per-champion builds. Tier lists are refreshed every 12 hours, builds daily.
- **Hextech ARAM**: 海克斯大乱斗统计数据 ([czgreat/aramhex-data](https://github.com/czgreat/aramhex-data)),
  licensed [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): champion win rates
  and the win rate of every champion × augment pair, from millions of games on the CN servers,
  updated about weekly, plus item statistics from 16.22 on: finished items, boots, summoner
  spells and three-item builds (the Hextech ARAM builds, the champion page, the item win rates).
  Earlier patches come from its `index.json` (patch picker, win rate by patch).
  Downloads are checked against the published SHA-256 sums. The app shows this credit wherever
  these numbers appear, and Mattofessor stays free (non-commercial).
- **Hand-written content**: the admin's Hextech ARAM builds, the item and champion tier lists and
  the TFT comp guides (`tftGuides`: stage-round plan, early boards, difficulty, tips; edited in a
  comp's Guide tab), in `content.json` on this repository's `content` branch. Every app checks it every 3 minutes
  (the branch's latest commit through GitHub's API, then the file at that commit) and starts from
  the copy it shipped with (`src-tauri/data/content.json`). The admin edits it in the app
  (Settings > Admin), which publishes through the GitHub CLI (`gh`). Only a copy whose `gh`
  account can push to this repository shows that section or accepts edits; at start it asks
  GitHub (`repos/<repo>` `.permissions.push`).
- **Refreshed data** (`src-tauri/src/data.rs`), on this repository's `data` branch, written every 6
  hours by `.github/workflows/refresh-data.yml` (`tools/refresh-data`, Node + headless Chromium):
  - `mayhem.json`: each champion's Hextech ARAM modifiers and ability changes from the
    [League of Legends Wiki](https://wiki.leagueoflegends.com/en-us/ARAM:_Mayhem) (CC BY-SA 3.0):
    the ARAM page's mode overrides with the ARAM: Mayhem page's layer on top. The wiki answers
    scripts with a challenge page, hence the browser. Plus the mode's rules and headliner bands,
    written by hand in both languages (`tools/refresh-data/rules.json`); when the wiki's text of
    those sections changes, the run opens an issue labelled `data-rules`. Melee or ranged comes
    from CommunityDragon's per-champion `attackType`. And every augment's description with its
    numbers, in both languages (`tools/refresh-data/augments.mjs`): the text from the game's string
    tables, the values and formulas from the mode's spell data (CommunityDragon's `kiwi.bin.json`).
  - `patch-notes.json`: the latest 5 patches, Summoner's Rift sections (champions, items, ...)
    and ARAM: Mayhem apart, with champion, item and augment ids: Riot's notes for English and
    Tencent's official Chinese notes (lol.qq.com) for Chinese.
  - Chinese never mixes in English. Names come from the game's own Chinese data (Data Dragon,
    CommunityDragon's `cherry-augments.json` and `lol.stringtable.json`, which also give the
    headliners' official names and texts). The wiki's ability lines have no official Chinese:
    `tools/refresh-data/zh-lines.json` holds reviewed translations; new lines are translated by
    Claude (`translate.mjs`) when the `ANTHROPIC_API_KEY` repository secret is set, else the run
    opens a `data-translations` issue and the app leaves those lines out in Chinese.
  Apps check the branch every 30 minutes (`src-tauri/src/branch.rs`, shared with `content`) and
  start from the copy they shipped with (`src-tauri/data/`), whichever was built later. To try
  it: `cd tools/refresh-data && npm ci && npx playwright install chromium && node refresh.mjs`.
- **TFT statistics** (the TFT pages), on this repository's `tft` branch, written
  every 6 hours by `.github/workflows/tft-data.yml` (started by `tft-clock.yml`, a self-re-arming hourly tick, because GitHub drops most scheduled runs here) (`tools/tft`, Node, no dependencies). One
  source so far: Tencent's statistics for the Chinese servers (`POST
  https://mlol.qt.qq.com/go/exploit/proxy`, no login; `tools/tft/cn.mjs` lists the data sets),
  with ids mapped to TFT Data Dragon through Tencent's static data. `index.json` lists the
  patches (the current one and the one before) and `<patch>/cn/<tier>.json` holds one rank
  tier's comps: boards, average placement with a 95% interval, top 1 / top 4, builds, augments,
  items per unit, final level, the component items of each build, stats for each unit of the
  comp (star share, items, top 1 / top 4, change since the last period) and, where Tencent has
  them, the hexes each unit stands on (`positions`, row 1 = front). Next to each tier file, `<tier>.stats.json`
  holds units (best items and builds), items (holders), traits by breakpoint (rolled up from the
  comps' main traits) and augments by pick slot (average place and share only: no win rates);
  units' and items' board counts are estimates (Tencent gives shares of unit appearances).
  `<patch>/set.json` holds the set's units, traits, items with recipes and augments, and
  `history/cn/<tier>.json` a daily summary per comp and unit for up to 90 days (units backfilled
  from Tencent's day window; comps from the first run on). The index lists every file under a
  `file` key, which is how the app's `tft_file` command knows what it may fetch. Index `flags`
  (`units`, `items`, `traits`, `augments`, `trends`, `builder`, `lists`, `tables`, `recipes`) turn
  a page off for every install. Rows under the sample
  floors (`FLOORS` in `tools/tft/build.mjs`) are left out; comps under 0.05% of a tier's
  boards are listed but not ranked. Tencent counts only boards it matches to a comp (about 38% of
  them, placing better than average), and has no round-by-round data. The branch is one commit,
  replaced on each publish (so the `protect-main` ruleset excludes `refs/heads/tft`); a run that
  fails publishes nothing. Try it with
  `cd tools/tft && node --test && node probe-cn.mjs && node build.mjs --out out`.
  Reference texts (`<patch>/ref/<lang>.json`, eight languages, format in `docs/tft-ref-format.md`):
  `tools/tft/ref.mjs` builds them in the same run, from Tencent's static data (Chinese text and numbers),
  Data Dragon (names in every language, augment text), CommunityDragon (item stats) and a translation
  memory, `tools/tft/ref-i18n/<lang>.json`, that holds my translation of each Chinese text with its
  numbers and names taken out (a template). A balance patch needs no translation work; a patch
  with new text leaves it Chinese in the file, counted in the index's `ref.<lang>.missing` and
  in a `::warning::` of the run, never a failure. To fix it: `cd tools/tft && node ref.mjs
  --all-missing <dir>`, write each template's `t` into `ref-i18n/<lang>.json` under its key (the
  language's own client terms; `node --test` checks placeholders and tags), commit. A failure
  building the files is a `::warning::` too and the statistics still publish.
  Riot's regions (KR, EUW1, NA1) are collected hourly by `.github/workflows/tft-riot.yml`
  (`tools/tft/riot-ingest.mjs`): ranked matches of the challenger, grandmaster and master ladders,
  stored as they came from Riot in the private repository `mattcui951/mattofessor-tft-raw`
  (`state/`, `seen/`, `daily/` and `raw/<patch>/<region>/<time>.ndjson.gz`, written with the
  `TFT_RAW_DEPLOY_KEY` deploy key). Since Set 19 a match no longer says its patch (`game_version`
  is "TFT Unreal Version ?.?.?.?"), so games are filed by the Data Dragon patch at their start
  (`state/patches.json`); match payloads also have no augments any more, while unit, trait and item
  ids are Data Dragon's (checked 2026-12-13). The job uses the `RIOT_API_KEY` secret, a Personal key
  from a product registered for TFT (a League-only product's key answers 403 to every TFT call); it
  takes 60% of the rate limit and backs off on 429. The raw payloads
  hold player ids and stay private. Logs contain counts only. To inspect the API's field names, ids and limits,
  run the workflow with mode `probe`, or `cd tools/tft && RIOT_API_KEY=... node probe-riot.mjs`.
  `tools/tft/riot-build.mjs` (run by `tft-data.yml` after the CN build, reading the private store with the
  same deploy key) turns the current patch's raw matches into the CN file shape for `kr`, `euw`, `na`
  and the combined `riot`: `<patch>/<region>/master.json` and `master.stats.json` (exact boards, no
  augments, positions or history), listed in `index.json` as `sources.<region>` (a region needs 50
  matches). A board's comp is its carry (the unit with the most completed items) plus its top two
  non-unique active traits at the breakpoint they reach, so boards one unit apart share a comp. Every
  match was found through Master+ ladder players, so there is one `master` bracket (`bracketBasis`
  says so). Games in the first 24 h after a patch are left out. Each counted match must have
  eight valid boards, one per placement, for the selected set. A repeated item counts once in
  holder statistics and keeps all its slots in builds. The CN build carries forward validated
  regional file pairs with their original dates and the index flags. The optional Riot step
  replaces changed aggregates. Player visibility still depends on `flags.riotRegions` and the
  sample thresholds above.
- **TFT reference tables** (shop odds, pool, XP, gold, augment odds, the set mechanic): kept by
  hand per set in `src/lib/tft-tables/` (one file per set), each with its sources and the date
  they were checked; numbers with a single source are marked less certain in the app.
- Augment names and icons: Riot's game data via [CommunityDragon](https://communitydragon.org).
- Item stats and effects (hover cards): Data Dragon's item descriptions, in the UI language.
- Item roles (the shop's Fighter, Marksman, ... filter, `mItemAttributes`): CommunityDragon's
  `items.cdtb.bin.json` for the patch (about 16 MB, read once per patch; only the roles are kept).

Porofessor itself shows a page from its own servers (`porofessor.gg/overwolf/live...`) built on
a Riot production key; those endpoints are private, so this app does not use them.

Limits of the client API, found by testing against the live client:

- Other players' ranked **losses are hidden** (always 0), so ranked win rates exist only for
  you; win rates for others come from their match history.
- Other players' history returns their **last 40 games** (paging is ignored); the first
  lookup of a player per client session takes about 5 s and lookups run one at a time, so
  a player first shows rank and mastery, then their games.
- **Past ranks**: the client knows only last season's final and peak rank. The app also
  records a rank snapshot (one per player, queue and day) every time it looks someone up,
  which becomes your rank history over time.
- **Lane labels are unreliable**, so roles come from smite, support items and Riot's
  recommended positions per champion (see `src-tauri/src/positions.rs`).

## Adding a language

1. `src/lib/locales.ts` and `src-tauri/src/lang.rs`: one entry each (a test checks they match):
   Data Dragon locale, CommunityDragon folder, OCR tag, League client locales, font.
2. `src/lib/locales/<id>.ts`: the dictionary, every key of `en.ts` (a missing key is a type error,
   a test checks the `{0}` placeholders), added to `dicts` in `src/lib/i18n.svelte.ts`.
3. `tools/refresh-data/`: the language in `LANGS` and `RIOT_LOCALES` (refresh.mjs), its wording in
   `WORDS` and `STATS` (augments.mjs), and its text in every entry of `rules.json`.
4. `README.<id>.md` (`README.zh-CN.md` for Simplified Chinese): the players' part of the README
   in that language, and the language in the bar at the top of every README (imported by name in
   `src/lib/__tests__/readme.test.ts`, which checks there is one per language and each bar lists
   every language in the registry's order).

## Appearance

Zoom lives in `src/lib/zoom.svelte.ts`. Contrast is tested for every built-in theme in `src/lib/__tests__/themes.test.ts`; tokens and themes live in `src/lib/themes.ts`.

## Riot API key storage

The key is stored with Windows DPAPI in
`%APPDATA%\Mattofessor\riot-key.bin`, or in the login keychain on macOS, and never reaches the UI
(`src-tauri/src/riot.rs`, `src-tauri/src/secret.rs`).

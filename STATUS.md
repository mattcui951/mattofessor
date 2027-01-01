# Status

Updated: 2027-01-01
Version: 1.0.50

## In progress

- Live page layout (2026-12-21, released in 1.0.43): on a wide window the teams grid opened a third, empty
  column, and team rows 661-741 px wide spilled the rank over the next team. Now two columns at
  most, fewer recent games when a row is tight, and a long rank wraps. The line under each recent
  game (the top of a hidden game, in that game's win colour) is gone. Verified in the browser
  preview with `tools/check-live-ui.cjs` (760-3440 px, eight languages). Not verified: the
  installed app in a real champ select.

- Windows 10 Alt+Tab icon (2026-12-12, released in 1.0.39): Alt+Tab on Windows 10 showed a blank icon.
  Tauri (tao) sets only a window's small icon (ICON_SMALL); Windows 10's Alt+Tab draws the big
  one (ICON_BIG), which no window had. Windows 11 takes it from the taskbar, so it looked fine
  there. Now `os::prepare_window` (main) and `os::prepare_overlay` subclass the window and set
  both icons from the exe's icon resource (id 32512) at the window's DPI, again on WM_DPICHANGED.
  The in-game windows are also tool windows now (WS_EX_TOOLWINDOW, no WS_EX_APPWINDOW), so they
  can never add Alt+Tab entries, and their WS_EX_NOACTIVATE is enforced on WM_STYLECHANGING:
  tao rewrites the whole extended style when one of its flags changes (click-through), which
  had dropped it on 3 of 4 overlays in 1.0.38. Verified on this Windows 11 PC with the local
  installer (upgrade over 1.0.38 and uninstall + clean install): main window ICON_BIG 40 px /
  small 20 px at 125%, overlays in a mock game are tool windows that keep WS_EX_NOACTIVATE, Task
  View lists one Mattofessor entry with its icon while overlays are shown, Explorer and Start
  menu icons right. Not verified: a real Windows 10 PC's Alt+Tab (no Windows 10 machine here),
  a real game (clicks on the panels keep the game focused).

- Streamer mode keeps its row (2026-12-06, released in 1.0.38): in the 2026-12-06 22:54 game an enemy
  in streamer mode was missing from the client's session (9 puuids), so `game::settle` dropped
  them and the panel showed 5 rows against 4. Now a game player the session does not list gets
  a row of their own (champion and spells from the game, placed in the game's order on their
  side), status `private`, shown as "Streamer mode" (主播模式) with a hint. Champ select's hidden
  enemy names stay `hidden`. Dev: `/demo_game?streamer=1`. Verified: replay test
  (`streamer_left_out_of_the_session_keeps_a_row`), the overlay in the browser preview (5 v 5
  lined up). Not verified: a real game with a streamer (what name, if any, the game reports).

- Card reader rework (2026-12-04, released in 1.0.37): in the 2026-12-03 games the reader often showed
  2 of 3 cards, hid the win rates mid-pick, or showed nothing for a whole pick. Causes, from the
  saved samples (`augment-captures/`, six games replayed by `cards::scan::replay_game`):
  - HUD numbers at the band's left edge cut the titles' row in two ("屹立不倒" read as "屹立倒" +
    "不"). `phrases()` now joins neighbouring words pair by pair.
  - Windows' Chinese OCR drops short titles ("大力", "豪猪", "溢流") in a wide read, and alone it
    reads each only at some sizes. While cards are known the reader now reads each title on its
    own, smoothly enlarged in a black border (`TITLE_SIZES`, `TITLE_BORDER`), and keeps a card
    whose title one read missed.
  - A search reads only the middle of the window (one OCR tile, not two), gives a layout
    (`Layout`: the titles' row, a place per card, the missed ones too), then title reads follow it
    every 300 ms (about 30 ms of CPU). Searches come every 500 ms while a pick is owed at your
    level (3, 7, 11, 15, minus offers closed), every 2 s otherwise (extra theme cards), 700 ms with
    the level unknown. Hidden after 3 reads without cards (each a title read, then a search).
  - Replayed result, frames with all 3 cards (old -> new): 29->52, 29->31, 36->42, 20->21,
    30->43, 32->36. Every frame left with fewer is Mattofessor's own panel (skipped live), and
    the old reader's 1-card matches (chat text, stat-forge shards) are gone.
  - Not verified: a live Hextech game (pacing, hiding after a pick, the click watch), macOS
    (Vision reads the larger title images in 1024 px tiles), other window sizes and HUD scales.
  - The game's "new augment" notification cannot be listened to: the Live Client API has no
    augment events. The level is used instead.

- Card reader load (2026-12-02, not released): a friend's PC (i7-13700KF, RTX 4070 Ti SUPER, Win11,
  Chinese client, ARAM Mayhem) had frame drops in teamfights that went away with Mattofessor and
  Matt Game Recorder closed. Measured a read on a saved 3440 px sample (`examples/read_cost.rs`):
  the copy ~15 ms, Windows OCR ~21 ms (en) / ~27 ms (zh) of CPU, single threaded on Windows' own
  worker threads. A non-English game ran both languages on every read without cards, every
  350 ms all game: ~19% of one core. Now, while no cards are shown, it reads every 700 ms
  (`SEARCH_EVERY`) and tries English only every 4th read (`OTHER_LANG_EVERY`); with cards shown it
  is as before. Estimated ~7% of a core on a Chinese game, ~5% on English. Tried and dropped:
  Windows Graphics Capture of the game window instead of the GDI screen copy, no measurable FPS
  difference in a stand-in game (GPU- or CPU-bound). Not verified: the mock game (needs the real
  client running), a real Mayhem game (labels within a second of the cards opening), and whether
  the friend's drops go with it (the recorder may be the larger part).

- macOS support (2026-11-20, released in 1.0.27). The system code is split per system: `os/`
  (processes via libproc, other windows via the Quartz window list, the in-game windows as
  non-activating AppKit panels at pop-up-menu level on every space, screen captures via
  ScreenCaptureKit without the app's own windows), `ocr/` (Vision, read in 1024 px tiles: a
  wide band lost its titles), `hotkeys/` (system hotkeys through tauri-plugin-global-shortcut, no
  permission needed), `secret.rs` (login keychain). Native window buttons on the main window,
  a template menu bar icon, Command shortcuts (zoom, search, hotkey recorder), macOS strings in
  all eight languages, Dock click reopens the window, the updater restarts the app itself.
  Release: `release.yml` drafts, builds Windows and a universal macOS app in parallel, then
  writes `latest.json` (windows-x86_64, darwin-aarch64, darwin-x86_64) and publishes.
  - Verified on this Mac (macOS 26, real client on an external drive): lockfile, client and game
    found, game.cfg read, profile and live game with real data, a mock game end to end
    (`tools/dev-mock.sh`), overlay and spell timers placed over the screen at the right level,
    window lookup and display bounds, ScreenCaptureKit captures (~60 ms), Vision reads the
    saved 3440 px card sample (`reads_real_cards`), local `tauri build` of the app and dmg.
  - Not verified yet: a click on the panel leaves a real game focused (panel class swap, like
    tauri-nspanel); the hotkeys reach the app while the real game has focus; the panels show
    over League's own Full screen on macOS; the card reader in a real Hextech game, on a Retina
    display (captures at 2x, lines scaled back); the first CI release run (`release.yml` and the
    mac `warm-cache` job are new) and an update from one mac release to the next.
  - Signed with the Developer ID certificate (team 225L3H4Y2X, valid to 2027-12-21) and
    notarized. The certificate's key and .p12 are in `~/Documents/mattofessor-signing` on the
    Mac mini (not in git); notarization uses the keychain profile `mattofessor-notary` locally and
    the APPLE_* secrets in CI.

- Card reader (`cards.rs`, `ocr.rs`, `overlay/Cards.svelte`), fixed in 1.0.1 after the first
  real game showed two labels in the wrong places with stale numbers. Three causes, all fixed:
  - The `cards` window was missing from `capabilities/default.json`, so it could not listen for
    updates: it kept the first offer it loaded for the whole pick (rerolls and later picks too).
  - It read Mattofessor's own in-game panel (open by itself during loading; Hextech's first pick
    comes right at the start). The panel lists augments in three columns 1.25x wider apart than
    the cards. The reader now waits while the panel is open.
  - Labels show only once two reads in a row agree (cards fly in when they open).
  - "Best" needs at least two cards with enough games.
  - Verified with `mock_client.py --screen <video> --at 3440,0`: a replay of two real picks from
    the saved samples (fly-in frames, a reroll), old build reproduces stale labels, new build
    follows the cards. Debug builds log where each label landed (`report:` lines).
  - Real games with 1.0.3: labels follow rerolls when dead (20:27 game). At a first pick (7 Nov,
    Hecarim) Windows OCR cut two titles into two lines each: "Clown College" got no label and
    "Recursion" (another augment) showed at the right half of "Infinite Recursion". Fixed
    (1.0.4): titles are now joined from the OCR's words (same row, gaps under 3 word
    heights), junk of 1-2 letters around a title is left out, and a name inside other words does
    not count. The live split could not be made to happen on recorded frames; the tests rebuild
    it from the numbers shown. Rescanning today's six games' samples gives the same cards.
  - Every change of the shown labels is now logged (`card win rates shown: id@x ...`), every
    read too in debug builds, so the next odd pick can be traced from `app.log`.
  - Not verified: the Chinese client, other HUD scales and window sizes.

- Card reader showed nothing in two zh_CN Hextech games (2026-11-23, 1.0.28): the app asked
  the client its language while it was still starting (connection refused) and never asked
  again, so the reader read English only. Fixed (not released): the language is asked again
  every 5 s until known, and the reader rebuilds its names and OCR language when it changes
  mid-game. Not verified in a real game yet.

- In-game panel, card labels and gold window all failed (2026-11-27 and 28, 1.0.29): Windows
  updated the WebView2 runtime (158.0.4370.45, 27 Nov 10:32) under an app running since 23 Nov,
  and from then on every new window failed with 0x80010108 ("disconnected from its clients").
  The card reader itself kept reading (log shows win rates computed). A manual restart fixes it.
  Fixed in 1.0.30 (2026-11-28): `recover.rs` restarts the app when WebView2 fails to create any window
  ("failed to create webview", any HRESULT), through the normal exit so the single-instance lock
  is freed, at most once per 30 minutes; the new copy starts in the tray (main window only if it
  was open). Verified with a mock game on a debug build pinned to a copied runtime
  (`WEBVIEW2_BROWSER_EXECUTABLE_FOLDER`): close the main window (WebView2's processes exit), hide
  the copy's `msedgewebview2.exe`, the game's panel fails (0x80070002), the app restarts into the
  tray, finds the game, and the panel opens. With the runtime still broken it did not restart
  again. Killing `msedgewebview2` alone does not reproduce it (WebView2 relaunches). Not seen
  with a real runtime update or the release build's single-instance path. Dev bridge now retries
  its port while the old copy exits.

## Next

- Release numbering (decided 2026-12-13): the release that completes TFT mode is 2.0.0, not the
  next 1.0.x.
- TFT mode (planned 2026-12-12). Done: CN pipeline (1b), Comps screen (1c), stat pages (2), tools
  (2b), trends (2c), comp guides (3) and the pinned comp card (5), all 2026-12-13. Riot side
  (R0-R1c) live 2026-12-13.
  Reference texts UI (built 2026-12-13, included in 1.0.42): hover cards for units, traits (active step marked), items
  and augments on every TFT screen, "Ability and stats" on the unit detail, "What it does" on the item detail, trait
  descriptions and step texts on Traits, augment text in its row, search by description; all 8 languages, source note,
  `index.flags.ref === false` kill switch. The published 16.24 index lists all eight reference files
  with zero missing translations. Checked unit and item cards with published Chinese data in the
  Windows debug app. Unit and item rows also show cards on keyboard focus. The pinned overlay
  stays static. A native read of the Taiwan wording is still useful.
  Pinned comp card (5, built 2026-12-13, released in 1.0.40): "Pin for my games" in a comp's
  detail freezes a snapshot (`tft-pin.ts`, ~3 KB; backend `tft_pin_get/set`, store key `tft_pin`, event
  `tft-pin`); a TFT game copies it once when it starts (`Core.tft_card`, `tft_card_get`) and the
  `tftcard` window (`TftCard.svelte`: Board, Items, Plan tabs) shows that copy, never the pin or the
  game. Hotkeys are taken in a TFT game only when a card exists; the panel key toggles the card.
  Setting `tft_card_on_start`, position `tft_card_pos`. Checked in the debug app with
  `mock_client.py --tft --no-client`: card shown on the game window, hotkey toggles it, a comp pinned
  mid-game left it unchanged, it hid and cleared at game end. Unverified: macOS, a real TFT game
  (the card shows when the game window is first found, or after 15 s), Full screen (held back like
  the panel).
  The last recorded Development key expiry was 2026-12-14 17:35 UTC. The user reports that
  "Mattofessor TFT stats" request 922755 was deleted on 2026-12-29; the current request is the
  Production application 932696, Pending Review. After approval, verify the collector
  with a TFT-enabled `RIOT_API_KEY`. Keep public rollout separate from collection.
  Collect (R1): `tools/tft/riot.mjs`, `probe-riot.mjs`, `riot-ingest.mjs` +
  `.github/workflows/tft-riot.yml` (hourly, Master+ ladders of KR/EUW1/NA1, 1,500 new
  matches per region per day) into the private repo `mattcui951/mattofessor-tft-raw` over SSH
  (deploy key, secret `TFT_RAW_DEPLOY_KEY`). First ingest: 957 ranked matches in 12 minutes, no
  429s, ~1.9 KB a match gzipped. Set 19 payloads have no augments and no patch, so games are dated
  by Data Dragon patch (`state/patches.json`); all unit/trait/item ids are Data Dragon's.
  Scheduling: GitHub drops most of this repo's scheduled runs (tft-data and tft-riot never ran on
  schedule; refresh-data, 6-hourly, ran about once a day), so `.github/workflows/tft-clock.yml`
  starts both: a tick waits 60 min in the `tft-clock` environment (wait timer, no runner held),
  starts tft-riot, starts tft-data when its last success is 6 h old, and dispatches the next tick;
  its cron (:07, :37) restarts a stopped chain. Started 2026-12-13 21:02 UTC; the first chained
  tick ran by itself at 22:03 (started tft-riot, armed the next). refresh-data still relies on its own cron.
  Aggregate (R1c): `tools/tft/riot-build.mjs`, run by tft-data.yml after the CN build (continues
  on error), publishes `<patch>/{kr,euw,na,riot}/master.json` + `.stats.json` and
  `sources.kr|euw|na|riot` in index.json; the app shows them only behind the admin switch or the `riotRegions` flag.
  Comps = carry (most completed items) + top two active non-unique traits at their breakpoint.
  The Dec 14 published 16.24 snapshot has 5,316 matches and 42,506 boards, 22 short of eight
  per match. The old build accepted partial lobbies. A local rebuild of the newer private archive
  rejected 21 invalid lobbies and produced 43,448 boards from 5,431 matches. Each region now
  has eight boards per match. Check the next published run and review NA coverage (two comps,
  5.45% of boards locally) before rollout.
  No augments, positions, transitions or history for Riot regions. The local CN build now retains
  validated regional files and dates when aggregation is unavailable.
  Region picker (built 2026-12-13): CN (default) plus KR, EUW, NA, KR+EUW+NA on every bracket screen, hidden from players;
  shown with Settings > Admin on, or when the index has `flags.riotRegions: true` and the region's master bracket has 2,000+ boards and a comp. Riot regions are Master+ only, no augments/positions/history, exact boards, Riot's legal line under the page. Checked in the browser preview (`?standalone`, see header of `src/dev/browser-preview.ts`) and with the real published `16.24/riot` files; not checked in the Tauri app. Next: Riot history files, ship the picker once the Production key is approved (flip the flag).
  R2 (Production key application) waits on the user. R3 (Production key) adds lobby views (counters, contested rate, placement 1-8, Data
  Explorer, leaderboard). Later, needs login: my match history, LP history, stream overlay, postgame
  recap, RSO.
  Rules (Riot TFT policy, decided 2026-12-12): every allowed MetaTFT feature at least as well, none
  of the not-allowed ones (scouting, Win Chance, matchup tracker, live board, shop/augment/item
  hints); augments show average place and share only, never a win rate; each page has a kill switch
  in `index.json` `flags`. Survey and plan: `.lavish/tft-metatft-parity.html`,
  `.lavish/tft-mode-plan.html`.
  Data (`tools/tft/`, 102 fixture tests): per bracket a comp file and a stats file, per patch a set
  file, per bracket a daily history (comps from 2026-12-13, units backfilled 10 days from Tencent's
  day window). Tencent's listed comps cover about 38% of boards and place better than average; the
  app says so. Unit and item board counts are estimates (Tencent gives shares of unit appearances);
  traits are rolled up from the comps' main traits only; below_gold has no Tencent rankings. The
  per-hex and per-board "win_rate" is neither top 1 nor top 4 (shown as "Tencent rate"). No round
  data anywhere. The `tft` branch is one force-pushed commit, so the ruleset protect-main excludes
  `refs/heads/tft`. Set tables are hand-kept in `src/lib/tft-tables/` with sources; the rounds
  table is missing (no reliable Set 19 source) and gold streak numbers have one source.
  Unverified: left-right direction of the hex columns; the guide editor against the real
  `content` branch (tested only in the standalone mock, which never publishes); list PNG export and
  "Copy image" inside the Tauri window; builder keyboard placement by Tab; standard levelling plans
  rest on two community guides (sources in `src/lib/tft-guide.ts`). Trends for comps need a few
  days of history.
  The Chinese data stopped after 2026-12-16 because Tencent's static file named Ahri `DA_Ahri19` where
  Data Dragon has `DA_19_Ahri`, so more than 10% of the comps had an unknown unit and no run published.
  A unit name that is only spelled differently now gets its Data Dragon id, and comps lost to a tier's most
  common unknown id no longer count towards the 10% limit, but a run still fails when more than 25% are lost in all.
  The Riot ingest (`tft-riot.yml`) stays off until a TFT key is approved.

- Code signing, so antivirus stops flagging the installer: apply to SignPath Foundation (free for OSI-licensed projects; the user applies with their own account). Probably no longer possible from the version after 1.0.46: the new licence is not open source, and free code signing for open-source projects asks for an OSI licence. It also needs a "Code signing policy" section in README with their credit line, team roles and a privacy statement (the app contacts Riot, op.gg, Community Dragon, Tencent and GitHub; update checks can be turned off), and every release approved by hand in SignPath. Check first that nothing bundled is non-OSI (the CC BY-SA wiki lines in mayhem.json). Then sign in release.yml. Meanwhile: report the false positive to Huorong and Microsoft per version.

- 1.0.9: the first augment pick of a game took 10+ s on a friend's PC
  (rerolls fast; OCR is ~50 ms a read in release). At the start of a Hextech game the card window is
  now made (hidden) and the bracket numbers loaded (`cards::prepare`); OCR engines are cached; the
  game's language is read first; reads every 350 ms (at least twice a read's time) and new cards
  are confirmed 150 ms later; the loading-screen panel closes at game time 0.5 s. Measured
  2026-11-15 (debug build, the friend's Chinese frame in a stand-in game window): cards on screen
  to win rates ready 0.72-0.87 s, ~0.3 s after first seen. Each shown offer logs that time.
  Dev: `/demo_game` now holds until a restart (`game::DEMO`), so a stand-in game window (the
  mock's ffplay copy with MATTOFESSOR_GAME_EXE) can be read without the client.
- Not verified yet (2026-11-15, needs the real client or a real game):
  - "Switch to Borderless" (`display::set_borderless`: PATCH `/lol-game-settings/v1/game-settings`
    `{"General":{"WindowMode":2}}`, then POST `/lol-game-settings/v1/save`). Reading the mode from
    `Config/game.cfg` was confirmed on a real Full screen game (log line at game start).
  - Ctrl+X during a real champ select (the panel with the ARAM picks), and that the keyboard hook
    there does not get in the way of the client's chat.
  - The Full screen hold-back with a real key press, and the notice after that game.
  - The card reader's new log lines on a Full screen game ("captures as black") and on a PC without
    Chinese OCR. A friend's PC shows no card win rates at all: get his app.log after updating.
  - A rare lane on the Builds page (e.g. Orianna jungle: OP.GG has 1 to 3 games) and its note.
- Off-meta picks below OP.GG's ~10,000-game lane cutoff (Orianna or Aurelion Sol jungle) can only
  be found by asking OP.GG for every champion and lane (~850 calls); not done. The Builds page
  offers every lane on a build instead.
- Watch the card reader in the next games (the log now shows each change). The augment sample
  capture can go once the reader is confirmed (one game made 824 PNGs, 3.4 GB); Matt Game
  Recorder's videos (F:\Matt Game Recorder) are a better source: whole picks, alive too.
- `store.rs`: `rows()` drops read errors, so a damaged database shows an empty history marked
  "updated just now"; return fetched rows even when the cache fails, and rebuild the cache as
  soon as a query reports corruption (not only at start).
- A sandboxed test run (Claude's shell) sees an overlay of the real %APPDATA%, so it shares
  `Mattofessor-dev` with dev runs started by App HQ; set `MATTOFESSOR_DATA_DIR` for test runs.
- Hide the card win rates sooner after a pick (now about 1 s after the cards close).
- Hextech ARAM items from Tencent (101.qq.com). No permission rule or Referer is needed: plain
  GETs to https://mlol.qt.qq.com/go/battle_info/odp_proxy/<name> work.
  `fuwen_hero_rank?championid=N`: one champion's boots, core, full builds, starters, skills (rates
  only, no game counts) and augment pick rates with an S-C grade (no augment win rate).
  `fuwen_aram_hero_rank_v2?dtstatdate=YYYYMMDD`: champion win/pick rates.
  `fuwen_aram_rune_rank_v2?augmentid_level=255`: augment win/pick rates.
  Daily, same population as AramHex (173 champions, Ahri 52.3% vs AramHex 52.2%).
- Recommendations use AramHex (only source with per-champion augment win rates and game counts);
  Tencent is the daily source for items and overall rates.

## Known issues

- Huorong (火绒) blocks the 1.0.15 installer as "TrojanSpy/Stealer.jl" (2026-11-18). A false positive: the installer has no Authenticode signature, and the app reads the League lockfile, captures the screen and runs its own updates. VirusTotal had never seen the file. Fix: code signing (Next).

- Without a Riot API key, other players' ranked losses are unknown (an LCU limit); the UI says so.
- Match history from the LCU is limited to 40 games and the first lookup takes about 5 s.

## Recently done

- Post-game review (2027-01-01, released in 1.0.50). The player's own normal (Swiftplay and Quickplay too) and ranked Rift games have a Review button:
  gold differences, deaths with the events around them, both line-ups, runes, final items and a
  practice goal, from the League client only.
  Checked by unit tests and `tools/check-match-layout.cjs` (browser preview, made-up games). Ten real
  ranked games' timelines loaded complete in a debug build. Not verified: the panel in the installed
  app, a real Swiftplay game, and macOS.

- Ready checks (2026-12-31, released in 1.0.49) are left to the player in every queue. Older settings
  files keep the other preferences. After a debug build, run `python tools/check_ready_check.py`
  to replay repeated checks against a local stand-in with both old options enabled in turn.

- Honest save and pin results (2026-12-31, released in 1.0.49): "Board saved" shows only after the board is
  stored; a failed write leaves boards and comp lists as they were, saved boards or lists that cannot
  be read say so and are read again before the next save, and stored text that is no board or list
  collection, or has damaged entries, is kept under the key's `.bak`. Failed renames,
  deletes and list changes show an error.
  Deleting a saved board works again (its confirm button closed at once in Chromium 159)
  and can be cancelled.
  Pinning reports a failed database write and the earlier pin stays. Checked by unit tests and
  `tools/check-save-ui.cjs` (browser preview, same setup as the other UI checks). Not verified: the
  installed app with a real full or locked disk.
- Match layout preview (2026-12-30, released in 1.0.48): Settings > Appearance > Match layout shows a
  made-up history row and live row (the real components) in the current choice ("Now") and, while
  it differs, in the one the page opened with ("Before"). Each row is as wide as on its own page in
  the same window (width rules shared in `src/app.css`). Checked by `tools/check-match-layout.cjs`
  (scroll bars shown, as in the app) and headless pictures. Not verified: the desktop app, macOS.
  The preview assumes the real page scrolls: a Live page with the teams side by side and no scroll
  bar has rows 5 px wider; a history too short to scroll, 10 px wider.
- Settings regrouped (2026-12-30, released in 1.0.48): the 13 loose sections are now seven panels (General,
  Appearance, Champion select, In game, Augment reader, Data and privacy, About); the list on the left
  shows those seven. No setting added, removed or renamed. At high zoom the page now reflows instead
  of scrolling sideways. Checked in the browser preview (`tools/check-settings-ui.cjs`, same setup as
  the other UI checks). Not verified: the installed app (real zoom, Windows and macOS), a real key.
  The Riot guide's "Go to Settings" opens at the Riot key with the field focused; other ways open at
  the top.
- Match layout (2026-12-30, released in 1.0.48; after the zoom change): text size (small to extra large,
  default medium) and density (compact, detailed, spacious) for the match history, the opened match
  and the Live rows, from Settings > Appearance or the "Aa" button. Rows without augments show a
  larger keystone and keep items on the player's line; the in-game panel is pixel-identical.
  In a very wide window the match card stops growing (the gaps between its columns top out at
  32 / 56 / 96px by density), as do the Live teams when zoomed out.
  Checked in the browser preview (`tools/check-match-layout.cjs`) and the debug app with the mock
  game on made-up client data. Not verified: macOS, the installed app, a real client.
- Zoom 50-200% (2026-12-30, released in 1.0.48): the main window's range was 80-140%; Settings >
  Appearance has a Zoom row. In-game windows stay within 80-140%. At high zoom the page under the
  title bar scrolls (740x440 CSS px minimum), and the Appearance slider zooms on release (live, it
  jumped between the ends). A hover card taller than the window is scaled down to fit, and the
  Riot key banner wraps. Verified in the debug build (keys, wheel, buttons, slider, restart; with
  the TFT mock and dev bridge: spell timers, TFT card, card win rates, gold strip, panel) and in
  the browser preview at emulated zoom. Not verified: macOS (the title bar keeps room for the
  system's buttons below 100%), the in-game windows in a real game.
- Vite 8.3.8 (2026-12-28, released in 1.0.47): development dependency update for GHSA-p4f5-76q4-ffq7.
- New licence (2026-12-28, released in 1.0.47): LICENSE is now the Mattofessor licence (free to use, code not
  for reuse) for every version after 1.0.46; 1.0.46 and older stay MIT. package.json, Cargo.toml (no
  licence field), the Licences page, the README "License" section in eight languages and the Chinese
  title of the Licences page (no longer "open source") follow. Not verified: the page in the installed app.
- Licence texts in the app (2026-12-27, released in 1.0.46): `public/licenses.txt` (about 0.9 MB, written by
  `node tools/licenses.mjs`) under Settings > Licences. Not verified: the page in the installed app,
  the script on macOS.
- Settings > Saved player data (2026-12-27, released in 1.0.46): clears every saved player, game and rank
  snapshot, damaged copies and logs; settings, key, downloaded data, pinned comp and boards stay.
  Tests: Rust, `tools/check-privacy-ui.cjs`. Not verified: a real League client, macOS.
- Uninstall removes the app's data (2026-12-27, released in 1.0.46): with "Delete the application data"
  ticked the uninstaller now deletes `%APPDATA%\Mattofessor`; every real uninstall removes the
  start-at-login values; an update keeps everything (`src-tauri/installer/hooks.nsh`, test
  `tools/check-uninstall.ps1`). Not verified: a real install, update and uninstall (the installer was
  built but not run); an admin password of another account (the data deleted is that account's).
- TFT early boards without finished items (2026-12-26, released in 1.0.46): the statistics only know the items of the
  final boards, so the early boards the app builds itself (pinned card, the guide editor's "Start from the
  measured boards") no longer show any (`earlyFromMeasured`). Items an author adds by hand still show.
  Verified with unit tests and in the browser preview with the live CN Diamond file. The Jax,
  Qiyana and Kobuko guides were published without those items on 2026-12-26. A comp
  pinned before the change keeps them until it is pinned again. Not verified: the desktop app, a real TFT game, macOS.
- First five TFT comp guides (2026-12-25, published to `content` and shipped in 1.0.45): Jax, Qiyana, Ahri,
  Vayne and Kobuko, tips in English and Chinese, for 16.24 (CN Diamond). Published by the app's own
  edit command from a separate test copy; only `tftGuides` and the time changed. All five read back
  from the live content in the browser preview, both languages. Not verified: the guides in an
  installed app, the guide editor's own Save button against the real branch.
- TFT star levels from the CN statistics (2026-12-25, released in 1.0.45): the CN files give only the 3-star share per
  key unit (`stars: [0.987]`), which the app read as the 1-star share. No CN comp was called a reroll
  (23 of 102 in 16.24 Diamond had the wrong standard plan) and 3-star units showed no stars. Fixed in
  the app (`threeStarShare`, `modalStar` in `src/lib/tft.ts`); the units tab shows only the 3-star
  part. Early boards show no stars (Boards tab, and a guide's early board opened in Team Builder): the
  data only knows the final levels. Verified with unit tests, the browser preview on the live file, and on
  Windows the desktop app and the in-game card window with the mock game (before the early-board change).
  Not verified: a real TFT game, macOS. A comp pinned before the fix keeps its old stars and plan until it is pinned again.
- TFT unit page crash (2026-12-24, released in 1.0.44): opening a unit before `set.json` had loaded failed with
  `each_key_duplicate` when its best items repeat in its builds (seen on Ahri). The Item Assistant now
  offers each item once until the set file arrives. Regression check in `tools/check-tft-ui.cjs`,
  verified in the browser preview. Not verified: the desktop app.
- TFT quality pass (2026-12-14, included in 1.0.42). All champions with items come first in
  comp rows, expanded builds and new pins. Keep assigned items, then use up to three common
  items per other champion, labeled on hover. Verified all 895 icons across 84 CN rows in
  the Windows debug app and up to ten item holders in regional previews.
  Fixed rank and patch loading, late name responses,
  filtered pins, guide search, hover cards, offline tables and saved board/list navigation.
  The Riot build now checks complete lobbies, counts repeated items correctly and retains the
  last good data and flags. The collector retries failed fetches. Added `tools/check-tft-ui.cjs`.
  Browser, frontend, fixture and Rust tests passed. Live ingest and real-game behavior on
  Windows and macOS still need checking. Public Riot regions remain gated.
- TFT pinned comp card (5, 2026-12-13, released in 1.0.40): pin a comp, and a TFT game shows a
  card fixed at game start (Board, Items, Plan); details under Next. Also in 1.0.40: the cache stamp
  of each published file follows its own source.
- TFT stat pages, tools, trends and guides (2, 2b, 2c, 3; 2026-12-13, released in 1.0.39):
  Units (item assistant, builds,
  comps, daily chart), Items, Traits, Augments (avg place and share only), Trends (risers, fallers,
  charts), Team Builder (share codes TB1, saved boards, open from a comp), Comp Lists (TL1, PNG),
  Tables, Recipes, and a Guide tab per comp (standard plan when none is written; admin editor).
  Backend `tft_file` serves any file the index lists. Checked in the dev app with live data (units,
  guide tab) and in the standalone preview (every page and state).
- TFT Comps screen (1c, 2026-12-13, released in 1.0.39): League | TFT switch at the top of the rail;
  TFT Comps with
  patch, rank bracket, sort, search, favourites and hidden comps; tier letters only above the
  sample floor; freshness line with stale and offline states; comp detail tabs Boards (levels 3-9,
  final boards), Positioning, Units and items, Traits and stats (all brackets), Augments. A TFT game
  gets no League features (`game.rs` `league_features`): checked with `mock_client.py --tft` in
  the debug app (no lookups, no window, no profile refresh) and a League mock game still scouts.
  Data from `tft.rs` (`tft_index`, `tft_tier`, gzip, disk cache); the dev bridge serves both.
  Fixed on the way: dates like "2026-12-11" showed a day early west of UTC; vitest ran the
  node:test files in `tools/` (macOS CI failed).

- QA pass fixes (2026-12-08, released in 1.0.39): a full QA pass (gstack `/gstack-qa-only` in Codex,
  run output in the untracked `tools/.qa/`) found, and these are now fixed and checked in the dev
  app: a dropped client connection showed the raw request error (URL, "os error 10061"), now
  "League client is not answering" (`[client-unreachable]` in lcu.rs, all 8 languages); counts of
  one read "over 1 games" / "Last 1 games" (`countText` and `.one` keys, as `common.games.one`);
  Russian Settings ran 73 px off a minimum-size window (rows wrap, the size switch's options take
  two lines). Not fixed, mock only: a killed mock leaves its lockfile, so the title keeps saying
  "connected" (the real client counts only while its process runs). The opacity slider sat at
  95 beside a "97%" label (step 5 cannot hold a theme's 97): now steps by 1. Not a bug: card
  labels at 324 px came from the test drawing them in a 900 px tall box; at a real band height
  they sit right. Still unchecked: tray icon, hotkeys, a client restart.

- Refresh data: a run on 2026-12-04 failed on one dropped connection (`fetch failed`); every
  request is now retried up to 4 times on a network error, 429 or 5xx.

- Build templates (2026-11-29, shipped in 1.0.35): a set can be saved as a template ("坦克通用",
  any number, `templates` in content.json) and added to a champion by Link (the set follows it,
  marked with a link icon) or Copy (the champion's own). A template change (save under its title,
  or "更新模板" on a changed linked set) rewrites every linked set; a linked set edited for its
  champion becomes that champion's own when saved (content.rs `check_links`; the editor says so
  and offers revert or update). "选英雄" ticks the champions using a template in one go (class
  tabs, search, tick all shown), adding or removing the linked set. Deleting a template keeps its
  sets as their champions' own. The editor no longer resets its edits when the content changes
  while it is open. The dev bridge takes `edit_content` (and decodes `+` as a space), and the
  Builds page's written count no longer divides by the search's matches. Checked end to end in
  the dev app with publishing pointed at a branch that does not exist; nothing was published.
- Build editor item picker like the game's shop (2026-11-29, shipped in 1.0.34): a column of the
  game's own stat icons (`public/stats/`, CommunityDragon's statsicon set; hover names the stat
  and the items it leaves, a click filters, several combine), a Boots tab (chosen by itself when
  the boots row is picked), results grouped into boots, finished items and the rest with prices
  and item hover cards, and a search with a clear button (Esc too) that looks through every item
  and matches nicknames and pinyin (Data Dragon `colloq`), stat names with their common short
  words (魔抗, 穿甲, 攻速...) and the word for boots (鞋). A search or stat filter ignores the class
  tabs. Items now carry Data Dragon `tags` and `colloq` (static data cache bumped to `-9`).
  Checked in the dev app; not yet used for a saved build.
- Build sets (2026-11-29, shipped in 1.0.33): a champion's hand-written Hextech ARAM build is now
  one or more named sets (styles named in every language: lethality, crit, AP, tank, bruiser...,
  or free text), each with starters, boots to choose from, item steps 1-5 (more can be added)
  where each step lists choices best first, situational items and its own note. The first set is
  recommended. Stored as `sets` in content.json; saving fills the old flat lists from the first
  set so apps before 1.0.33 still show it. The Builds/Live card and the in-game panel have a tab
  per set and show each step's other choices. The client item set import still writes the first
  set only. Checked in the browser preview (editor, and the card and in-game panel mounted with
  a sample); nothing published yet, so not seen with a saved build or in a game.
- Build editor drag and drop (2026-11-29, shipped in 1.0.32): items drag from the list into any
  row at the pointer, and chips drag within a row or to another; a mark shows where it lands and
  a click still adds to the selected row. Pointer events, not HTML drag (the window's file drop
  takes that on Windows). Checked with real mouse drags in the browser preview; not yet in the
  Tauri window itself or on macOS.
- Shipped in 1.0.31 (2026-11-28), the four entries below.
- In-game panel (2026-11-28): the zoom now also fits the game's height, so at the largest size on
  a 3440x1440 (125%) screen all five players per team show instead of four with the fifth
  scrolled off. Hextech ARAM: the item build sits beside the augment columns as labelled rows
  (starters, boots, core, other picks; or the hand-written build's starters, order, situational)
  with item names, filling the empty right side and saving a row. MayhemBuild lost its unused
  one-line `compact` form. A "Defense" column on the right lists the same three items for every
  champion (Randuin's Omen vs physical, Kaenic Rookern vs magic, Zhonya's Hourglass vs both),
  shown only when it fits beside the rows at their natural width. The panel ignores content
  height changes of 2 px or less: with the height deciding the zoom, the page's pixel rounding
  made it shake. Seen in a mock Hextech ARAM game with the mock window at 3440x1440 (125%),
  "xlarge", Chinese: all ten players show, the panel holds still, the defense column shows; not
  yet in a real game or in other languages (longer English names may hide the defense column).
- Hextech ARAM starters (2026-11-28): an AD fighter (Data Dragon's Fighter tag, core items giving
  more attack damage than ability power) always gets Guardian's Blade (3177) first in its
  starters, highlighted in the in-game panel, also on the Builds page (`src/lib/starters.ts`).
  Items now carry their AD and AP (static data cache file `-8`). Hand-written builds and the
  item set import are unchanged. Seen in the mock (Rengar); not yet in a real game.
- Build editor (2026-11-28): a new hand-written build starts from what the Builds page shows
  (starters with the blade rule, boots then core items as the order, the next four as
  situational). The item list has the shop's class tabs (an item under each of its classes, else
  Other), opening on the champion's own class. Quick notes under the note (core damage items
  from the order, anti-mage Kaenic Rookern, anti-physical Randuin's Omen) add a line in the app's
  language, once each. Empty lists no longer stretch each row about 150 px
  (the editor's `.empty` text picked up the app-wide empty state style). Settings now load from a
  file with a byte order mark instead of silently resetting. Seen in the dev app (browser
  preview); nothing saved or published from it.
- README (2026-11-22): players only now, no code files. Developer material (layout, develop, mock game, build, release, data internals, adding a language) moved to `docs/DEVELOPMENT.md`.
- README (2026-11-22): every language's feature list is now sections with screenshots
  (`docs/screenshots/`, Simplified Chinese ones in `zh/`), and lists the 1.0.28 features. Taken
  from the browser preview with the installed app's cache copied into a `MATTOFESSOR_DATA_DIR`;
  player names replaced in the page before each shot. The augment card faces are drawn stand-ins
  (game captures show player and Discord names); the caption says so. To retake: same way.
- 1.0.28 (2026-11-21): ideas from Huya's Hextech ARAM helper (虎牙英雄联盟助手 / 海斗工具,
  installed and read: Electron plus a DirectX hook that draws inside the game; augment cards are
  read on Huya's servers from the uploaded game video). Not copied: injection, cloud reading.
  - Tier letters for augments (`augTier`, the augment board's lift lines 4/2/0/-2; none for a
    small sample): on the card win rates, the in-game panel, Live and the Builds page (`Grade`).
  - Item sets per style (`builds::item_sets`): Hextech ARAM builds with 2+ styles (three-item
    builds by first item) import one set per other style; the main set names its own style; titles
    and blocks in the client's language (`words`, were English only); shares are each route's
    share of players. Re-import replaces this champion's sets only (`ours`).
  - Team gold while Tab is held (`gold.rs`, `overlay/Gold.svelte`, `core::gold_rect`): Tab read
    by polling (no hook), only while the game has focus; items x Data Dragon gold; placed beside
    Hextech ARAM's top timer per Huya's measurements.
  - Augments you took (`cards.rs`): the left button is polled while cards show; the last click on
    a card's face when they close names the pick. Shown in the panel, taken ones dimmed.
  - Champ select: each champion's best build style (`Board.best`), your 3 best augments; tier D
    had no colour.
  - In-game windows' opacity setting over the theme's; spell timers lock (header button too) and
    reset. Mock: `--ready-check`. Dev bridge: `/demo_pick`, `/demo_click`, `/demo_close`,
    `/show_gold`; `/demo_game` also sets the game's live data.
  - Verified with the dev app: item sets written to a stand-in zh_CN client (Jax: 2 sets, Chinese, re-import
    keeps 2), a demo pick taken from a click (a click under the card ignored), every view in the
    browser preview. Not verified: a real game (Tab polling and focus, the gold strip's place
    over the real HUD, a real click on real cards and the card face bounds `CARD_W` /
    `CARD_BELOW_TITLE`), macOS (Quartz key/button state may need Input Monitoring), the real
    shop's item set list.

- 1.0.27 (2026-11-20): macOS support (see In progress for what is still unverified); CI on both
  systems for every push and PR (`ci.yml`). The v1.0.26 tag build uploaded nothing (the
  fresh draft was not in the release list yet, so its id was empty); the draft id now comes from
  the create call.

- 1.0.25 (2026-11-20): a game that just ended shows up in the profile by itself.
  Right after a game the client answers 500 for a while, then lists the game only minutes
  later; the refresh at the end of the game came too early and the app quietly fell back to
  the saved games while still saying "updated just now" (seen in the user's log, 2026-11-20).
  Now the watcher keeps the game id from the session and `players::follow_finished_game` asks
  every 15 s for up to 10 min, adding the row from the full game as soon as that is readable,
  then emits `profile-stale`. When the client does not answer for the games, the profile says
  so ("Games not updated yet, retrying...") and tries again after 30 s. Verified with the new
  mock option `--history-lag 120` and a fresh data folder: 500 at the end of the game, the game
  in the profile 60 s later without a click.
- 1.0.25: augment icons (white art) sit on a dark plate in every theme
  (`Img plate`, `--art-plate`); on light themes they were nearly invisible.

- 1.0.24 (2026-11-19): the in-game panel (Hextech ARAM) shows what to take, not
  what to avoid. Four augments per rarity (the backend already sends four), and an item line for
  your champion under them: `IngameBuild.svelte` asks `build(id, '', 'aram')` (same cache key as
  the Builds page) and shows the hand-written build when there is one, else AramHex's starting
  items, first boots, core items in order and up to four other picks. Before, the item line only
  showed for champions with a hand-written build, so most games had none. Item names show on
  hover (native tooltip; the overlay has no hover layer). The content branch has no hand-written
  builds at all yet, so this is the first time items show in game. Checked in the browser preview
  (`#overlay`, a stand-in KIWI live state): Jinx and Garen, a champion swap updates both lists.
  Not seen in a real game yet.

- 1.0.23 (2026-11-19): augment rarity colors are the game's own in every theme.
  Silver, gold and prismatic used the theme's secondary text, "objective" and "assist" colors,
  so in many themes they blurred together (Rosé Pine: gold and prismatic both peach). Now
  `rarityColors` in `themes.ts` sets `--rar-*`: a neutral silver, a true gold, and a pink, violet,
  blue rainbow for prismatic (gradient text, ring and side bar). Light themes get deeper shades;
  each color only moves in lightness until it reads at 3:1 on the theme's surfaces. Tests check
  every built-in theme. Seen in the browser preview in Rosé Pine, Gruvbox Dark and Light, GitHub
  Light and High Contrast Dark: Meta board and list, ARAM builds labels, tooltips, icon rings.
  Not seen in the real champ select or in-game panel (a real game was running).

- 1.0.22 (2026-11-19): no browser right-click menu (Back, Refresh, Print...). A
  right-click meant to move the champion that landed on an in-game window opened it.
  `src/lib/contextmenu.ts`: in-game windows never show it; the main window shows it only on text
  fields (cut, copy, paste). The spell timers' right-click reset still works. Verified in the real
  WebView2 with a mock game: the installed 1.0.21 opens the menu on a right-click, the new build
  does not on the panel or the spell timers, a running timer resets, and the Profile search field
  still gets its menu.

- 1.0.21 (2026-11-19): faster pages. Measured first: the backend already answered repeat
  calls in 2-20 ms, but every page is rebuilt on each visit and asked again, and the first call of
  a session waited 0.5-1.8 s (AramHex tables from disk, OP.GG over the network).
  - `src/lib/cache.ts`: answers kept for the session per page and parameters. A revisit draws at
    once with no backend call. Answers older than their time to live still show at once and are
    replaced when the new one comes. Times: AramHex 10 min, OP.GG 30 min, finished games and their
    scores forever. Kept builds are dropped when content changes (ARAM builds carry the
    hand-written one).
  - `store::cached` uses `Ttl { fresh, stale }`. Past `fresh`, a saved copy is still answered at
    once and replaced in the background; only past `stale` does a caller wait. TTLs: OP.GG tiers
    12 h / 3 d, builds 1 d / 14 d, augment names 1 d / 30 d, champion keywords 7 d / 90 d.
  - `warm.rs`: 8 s after start, loads the tier list, augment names, keywords, the AramHex
    bracket, both boards and the champion tables in the background (0.8 s in a debug build). After
    that, first calls took 2-9 ms instead of 0.5-1.8 s.
  - Checked in the browser preview: second visits to Meta, Builds (both modes) and Profile made
    no backend calls and showed no loading state. Not yet checked in a release build.

- 1.0.20 app assessment (2026-11-19, main session): checked all eight navigation destinations against
  the existing debug/mock bridge, including champ select and in-game data. Fixed narrow Profile
  and Builds layouts, the Settings appearance control, and localized elapsed-day plurals.
  Browser checks covered search, build loading, empty history filters, expanded matches, combat
  stats and ranking. Profile had no row/main overflow at 743, 901, 1000, 1040, 1041 and 1320 CSS px.
  Checks: 78 frontend tests, 83 Rust tests (2 ignored), clean Svelte checks, production build.
  Native WebView zoom, real-game hotkeys/OCR and imports remain unverified in this pass.
  Build still warns about the 663 KB main JS chunk. Details: `tools/app-assessment-2026-11-19.md`.

- 1.0.19 (2026-11-19): Russian, the eighth language. Registry entries (ru_RU, ru_ru,
  OCR ru-RU, client ru_*), `locales/ru.ts` (game terms from the Russian string tables: "ARAM: Хаос",
  "аугментация"; counts written "Игр: 5" to avoid Russian plural forms), Russian in the refresh job
  (LANGS, RIOT_LOCALES, STATS, WORDS, every rules.json text), README.ru.md and the bar in every
  README. The shipped data gets Russian from the next refresh-data run. The UI in Russian is not yet
  checked in a window (long words may wrap or clip in the rail and tables).
- 1.0.18 (2026-11-19): the sidebar folds to its icons with a round button on its edge
  (Rail.svelte, remembered in localStorage; labels stay as tooltips). Checked in the browser preview.
- 1.0.17, found in a UI review with the mock game (2026-11-18):
  - Hextech ARAM augment picks (Live page and in-game panel) were refetched, and shown as
    "loading", on every live update (about once a second): the effect read a field of the live
    state, which is replaced each update. Now through a `$derived`; the same fix for the
    Full screen notice's window-mode check. Browser preview now forwards `aram_picks`.
  - Meta, Summoner's Rift: OP.GG's best tier (0, "OP") showed an empty badge (Ahri mid). Now "OP".
  - Builds: starting items could show a pick rate over 100% (OP.GG counts them over a larger
    sample than the build); capped at 100%.
  - Seen in the browser preview with the mock, not yet in the real window.
  - UI pass (Taste + Impeccable review), all in the browser preview with the mock:
    - New default theme Graphite (neutral surfaces, `DEFAULT_THEME` in themes.ts, Rust default
      `graphite`); Arcade stays as a theme. Existing installs keep their saved theme.
    - One tier palette everywhere (app.css `--tier-*`): best gold, then green, teal, grey, worst
      red (red was the best tier before). The item tier list uses it too, as tinted bands.
    - Riot key banner: one slim line; "Later" now hides it for a week (localStorage).
    - Player rows (Live, in-game panel): the name column stops at 300px and up to 10 recent games
      fill the rest, instead of an empty middle.
    - Builds opens on your live champion, else the last one viewed; a Recent row (8) in the picker;
      Hextech ARAM stat cards wrap instead of three sideways scrollbars.
    - Profile: unranked queues share one line; match history grouped by day with each day's W/L.
    - Meta, Summoner's Rift: rows grouped under a band per tier when sorted by tier.
    - Patch notes: buff/nerf filter, a jump strip of icons, and Summoner's Rift lines coloured as
      buffs or nerfs (`statBetter`: every number the same way; cooldowns and costs reversed; mixed
      or unpaired lines stay neutral; tests in patchnotes.test.ts).
    - Guide in masonry columns; Settings has a section list that marks the section in view.
    - Skeletons in place of "Loading..." (Profile, Builds, augment picks, Rift tier list); buttons
      press, clickable tiles lift; everything rests under reduced motion.
    - Not verified: the real WebView2 window, light themes, other languages' text widths.
- 1.0.17 (docs): the README in all seven languages (`README.<id>.md`, the
  players' part; development stays in the English one), a language bar on top of each, kept in step
  with the registry by `readme.test.ts`. Each README says what to do when antivirus flags the installer.
- 1.0.16:
  - MIT license (LICENSE; package.json and Cargo.toml say so). Needed to apply for free code signing.
  - Seven languages: English, Simplified and Traditional Chinese, Japanese, Korean, Spanish,
    French. One registry each side (`src/lib/locales.ts`, `src-tauri/src/lang.rs`, a test keeps them
    equal), one dictionary per language (`src/lib/locales/<id>.ts`, English the source, every key
    checked by a test). Game text per language from Riot: Data Dragon, rune shard names (perks.json),
    augment names (cherry-augments), augment descriptions, headliners, ability and spell names
    (string tables), Riot's localized patch notes (the same pages; sections and entries paired with
    the English ones in order, by localized champion/item/augment name, else by structure; Riot's
    other languages skip some one-line entries and the newest patch can lag, and a part a language
    lacks says so instead of "no changes"). Rules (`tools/refresh-data/rules.json`) translated by hand; Traditional Chinese
    dictionary made with OpenCC (Taiwan phrases) plus the Taiwan client's terms, then by hand.
    Search folds accents and always knows English and Chinese names; counts, decimals, short
    numbers and dates follow the UI language, not the system (`format.ts` `num`, `dec`, `compact`,
    `day`: 57.823, 54,7, 5782万, 10.2만); the CJK font follows the language (YaHei, JhengHei, Yu Gothic, Malgun Gothic).
    Card reader: the client's language plus English. Not done: the wiki's ability change lines
    outside English and Chinese (hidden and counted). Not verified: the card reader with a
    Japanese, Korean, Spanish, French or Taiwan client, and installing their Windows OCR packs.
    Gotcha: Vitest's module cache (node_modules/.vitest-cache) keys by file content, so
    `import.meta.glob` over new files went stale in tests; dictionaries are imported by name.
  - Update checks: every 30 minutes (was 6 hours, so a running app missed releases for hours),
    and when the main window opens or comes to the front after 10+ minutes
    (`checkUpdateIfStale`). The update section is first in Settings, with the version shown.
    Seen on the installed 1.0.15 (computer use): its check works, only the timing was the problem.
    To verify on the installed app: install this version, then the next release should show the
    notice by Settings without pressing Check for updates.
- 1.0.15:
  - Refresh job: lol.qq.com articles redirect to themselves while loading, which broke the
    Tencent notes on GitHub's runners (the data branch had dropped to 2 of 5 Chinese patches).
    Now a fresh page per attempt waits for the load; a patch still out of reach keeps its last copy.
  - The job logs "the wiki's rule text changed" (rules hash c40bcbde -> 31615d22): rules.json
    needs a look (no data-rules issue was opened).
  - No junk in any build (user's rule): `builds::JUNK` (potions incl. Refillable, wards,
    elixirs, trinkets, other consumables, plain Boots) is left out of starters, core and later
    items, boots, hand-written builds, the item set import (no Consumables block any more) and
    the Hextech ARAM item and boots rows (plain Boots still count as boots for "no boots").
  - Hover cards say what things do: every augment's description with its numbers (refresh job,
    `augments.mjs`: string tables + `kiwi.bin.json` spell values and formulas, written as the game
    does, "50 - 175 (based on level) (+40% bonus AD)"; 233 augments, 6 with a piece left out, mostly
    live counters), and items' stats and effects (Data Dragon `description`, kept in the static data;
    cache file renamed -6). Markup is parsed (`richtext.ts`), never put in the page as HTML.
    `ItemIcon` replaces the plain title tooltips on the builds page. Needs the data branch refreshed
    (the workflow) before the augment texts reach installed apps.
  - Builds picker: class tabs in Hextech ARAM (lane tabs stay on the Rift); both filters now
    stay put across picks (module state; the page is rebuilt on every pick).
- 1.0.14:
  - Hextech ARAM redesign from the design review (`.lavish/ui-redesign/`, crawled haidoubang.com
    and arammeta.com; data stays AramHex, CN, ~10x their samples). The user picked 17 of 22
    features; skipped the five that need arammeta (TW) data: the companion-item comparison, early
    or late game, augment pools, early data of a new patch, team win estimate in champ select.
    - `hexstats.rs`: champion board, augment board (lift over each champion, augments removed
      since the patch before), champion x augment pairs, one champion's page (augments, items with
      the rate without them, boots incl. none, spells, three-item routes, brackets, patches).
      `aramhex.rs` reads `index.json` for 16.19-16.21 (kept in aramhex/h-<patch>) and caches
      parsed files (40).
    - Hextech ARAM builds (and the item set import) take spells, boots and items from AramHex;
      skill order and starters stay OP.GG classic ARAM (`item_source`).
    - Builds page, Hextech mode: sortable stat card rows (win / Δ / pick), 12 augments per rarity,
      build styles and routes, boots and spells, items plus "common but worse" (4%+ pick, 2.5+
      points under), hover cards (`HoverLayer`), recent changes with the champion's numbers,
      bracket bars, patch line, augment picks by bracket.
    - Meta page, Hextech: 英雄榜 (class x tier board, ▲▼ vs the patch before, by best build,
      list), 海克斯榜 (rarity x lift board, removed list), 组合榜, 装备榜; shared patch and bracket
      filter (`HexFilter`). Champion tiers moved there (user's pick); the tier page keeps items.
    - Search box: augments (open their pairs), Ctrl K. Tier lines 53.5/51.5/50/48 everywhere.
    - Fixed on the way: a data set replaced on GitHub since the app last checked made every file
      not downloaded yet fail its checksum (seen live with `hero_spells.json`); `aramhex::fresh`
      switches to the new set and tries once more.
    - Verified in the browser preview against the debug app (zh and en, 1440 and 1280 wide, 16.22
      and 16.21). Not verified: the Tauri window itself, importing the new item set into a client
      (mock), Ctrl K inside the app window.
  - Lost per-bracket champion tiers: the 1.0.12 app re-published content without the key it did
    not know. Republished (all three brackets, same cut-offs); `Content` now passes unknown
    fields on (`other`, serde flatten), so an older copy can no longer drop newer data.
  - Rail: icon plus a short label per page (rail.* strings), settings labelled at the bottom.
  - Back and forward: title bar buttons, mouse side buttons, Alt + Left / Right
    (`state.svelte.ts` history and future). Picking a champion or mode on the builds page is a
    step. Guide, tier lists, patch notes and Meta keep their tabs and filters across visits
    (module state); the guide also its search, open row and scroll.
  - Champion search everywhere through one index (`champFind.svelte.ts`): both languages,
    pinyin, Tencent's hero list keywords (`keywords.rs`, nicknames like 大嘴, cached a day) and a
    typo fallback for 4+ letters ("cogmo"). Tier pool and guide table now use it too.
  - Guide champion table: class filter, the ability changes split into Hextech ARAM-only and ARAM
    columns that expand to the lines.
- 1.0.13: Hextech ARAM guide, champion adjustments and patch notes, kept
  current by a scheduled job (design reviewed in `.lavish/mayhem-guide-design.html`; the user
  picked the recommended options: two rail pages, ability change lines in English with Chinese
  names, structured patch notes plus a link).
  - Job: `tools/refresh-data/refresh.mjs` (Playwright 1.64.1) + `.github/workflows/refresh-data.yml`
    (every 6 h) write the `data` branch; the app follows it (`data.rs`, `branch.rs`, every 30 min)
    and ships a copy in `src-tauri/data/`. Strict: unknown wiki lines or too few rows fail the run.
  - The Mayhem page's "changed to X from Y" gives the final X; its "from" is often stale (about 20
    differ from today's ARAM list, logged as notes), so the regular ARAM value shown is the ARAM
    list's. A Mayhem ability line replaces the ARAM line about the same thing.
  - Pages: 海克斯大乱斗简介 (rules, bands, champion table), 版本更新 (Rift / Hextech ARAM, 5
    patches, localized champion, item, augment and ability names, buff/nerf tags for modifier
    lines), and a 海克斯大乱斗调整 card on each champion's Hextech ARAM page (own modifiers, the
    ARAM value where Mayhem changed it, melee/ranged bonus from the rules, ability changes).
  - Verified in the dev app with the shipped data (zh). Not verified: the workflow on GitHub (the
    wiki may challenge GitHub's runners harder; fallback is running the same script on this PC),
    and the app reading the `data` branch (it does not exist until the workflow first runs).
  - One language at a time (user's rule: no English in Chinese, official translations first).
    Chinese patch notes are Tencent's (lol.qq.com list API target 24, GBK pages, parsed like
    Riot's; 26.18 to 26.22 now, China lags Riot by a patch). Names and band texts come from the
    game's string tables (Bit Rush 比特狂飙, Debonair 执事乐队 from their voice lines; La Ilusión
    and Maestro have none: 魂蔷薇乐队 and 大师乐队 marked 暂译). Rule terms follow the game's
    wording (连招破坏者, 坚强壁垒, 属性锻造器, 治疗圣物, 外/水晶/枢纽防御塔, 强化符文). The 142
    wiki ability lines are translated by hand in `zh-lines.json`; new ones need the
    ANTHROPIC_API_KEY secret (Claude Opus 5.5, structured output, refusal fallback; untested,
    no key here) or a hand translation. Verified in the dev app: no English words in Chinese
    pages and no Chinese in English pages (DOM scan).
- 1.0.13: champion tiers per skill bracket (娱乐, 中分, 前 5%; AramHex
  bands, no all-players list). Content key `championTiersByBracket` (bracket to class to tiers);
  the old `championTiers` (all players) is passed on untouched for apps before 1.0.13 and can be
  dropped once they are gone. The tier page's champion view has a bracket picker shared with the
  Meta page's (`aramBracket`; "all" shows 中分). Published: every bracket ranked by its own win
  rates with the same cut-offs (53.5% S, 51.5% A, 50% B, 48% C). The Hextech ARAM build page shows
  the champion's win rate in all four brackets (全体, 娱乐, 中分, 前 5%; games on hover; a click
  picks the bracket). Items: AramHex has item stats for all players and 前 5% only, so item tiers
  stay one list.
- 1.0.12: items by class. Every item gets the shop's roles from
  CommunityDragon's game data (`dd.rs` `roles`, cached as `dd/<patch>-roles.json`; Data Dragon
  cache renamed `-5.json`, not written when the roles fail so the next start retries). Tier list
  items have a class bar (all, Fighter, Assassin, Mage, Tank, Support, Marksman, Other) over the
  one ranking; editing in a class keeps the item's place among the hidden ones (verified: drag
  and key 1 in Fighter). Other: `OTHER_ITEMS` (Guardian items, small anti-heal items, the
  augment-only Void Immolation, Ultra Hydra, Wooglet's Witchcap, Golden Spatula), components and
  roleless items. The Meta item win rates have the same filter (no Other: all finished items have
  a role). The page and its rail button say "Hextech ARAM tier lists" (海克斯大乱斗梯队榜).
  Published content: champion tiers for every class ranked by Hextech ARAM win rate (all players,
  16.22): 53.5%+ S, 51.5%+ A, 50%+ B, 48%+ C, below D. The user's "2 Sunfire" item was taken to be
  Void Immolation (223069); unconfirmed.
- 1.0.11: only the admin sees the Admin setting and the editing tools.
  At start the app asks GitHub, through the GitHub CLI, whether its signed-in account can push to
  the repository (`.permissions.push`). No `gh`, signed out (or a token GitHub refuses) or no
  push access: no Admin section in Settings, tier lists and builds are view-only and
  `edit_content` is refused, even with `admin: true` in settings.json. GitHub unreachable: asks
  again every 3 minutes. Verified in the dev app as the admin and with `gh` signed out
  (`GH_CONFIG_DIR` pointing at an empty folder). Not tested: a signed-in account without push
  access (needs a second GitHub account; the same `false` answer path).
- 1.0.11: tier lists in Chinese use the usual Chinese names (夯, 顶级, 人上人, NPC, 拉完了; keys
  1-5 as well as S-D); English keeps S-D. The item pool now matches what Hextech ARAM players
  finish: Data Dragon's `aramLegendary` (sold on map 12 under a base or 12xxxx id, 2200+ gold,
  nothing sold after it) gives exactly AramHex's 108 items, including the ARAM-only ones the old
  Rift-based rule dropped (Rite of Ruin, Sword of Blossoming Dawn, Atma's Reckoning, its Hubris,
  Spectral Cutlass, Whispering Circlet). Also in the pool: the four Guardian items and the small
  anti-heal items (Bramble Vest, Oblivion Orb, Executioner's Calling); a search finds any item
  Hextech ARAM sells. `aram` now excludes other modes' twins (22xxxx, 77xxxx), so the build
  editor needs no id cut-off. The board no longer shrinks its last row when the pool is long.
  Data Dragon cache renamed `-4.json`.
- 1.0.10: the admin's hand-written content, published to every user.
  - Content (`content.rs`): Hextech ARAM builds plus item and champion tier lists in one
    `content.json` on the repo's `content` branch. Apps check every 3 minutes (latest commit via
    the GitHub API, 60 calls an hour per address, else the raw branch file, cached up to 5 min).
    In use: the admin's draft (`content-draft.json`), else the newer of the shipped copy
    (`src-tauri/data/content.json`) and the last fetched one (`%APPDATA%\Mattofessor\content.json`).
    Admin edits publish 4 s after the last one with `gh api` (contents API); a failed publish shows
    "发布失败" with Retry and is retried on the next check. `MATTOFESSOR_CONTENT_BRANCH` points a
    dev build at another branch.
  - Settings > Admin turns on the editors. Builds page (ARAM): starting items, order,
    situational, note; green ring and a count for champions with a build. The build replaces
    OP.GG's items there, shows under the augments in the in-game panel and on Live, and is what
    the item set import writes.
  - Tier lists page (new rail icon): items, and champions by Data Dragon class (战士, 刺客, 法师,
    坦克, 辅助, ADC), tiers S to D. The admin drags icons (pointer events) or clicks one and presses
    S/A/B/C/D; the unranked pool is sorted by win rate. Everyone else sees the ranked rows.
  - Meta page, Hextech ARAM: new Items view (AramHex `hero_items.json` summed over champions: win
    rate, difference from each champion's own win rate, built-by share; "all" and "top 5%" only)
    and a class filter on Champions.
  - Items: Hextech ARAM games record the normal ids; Data Dragon's 77xxxx ARAM twins belong to
    regular ARAM and are left out of the editor. Tier-2 boots count as boots again (they build
    into tier 3 now); Data Dragon cache files are `<patch>-<locale>-3.json`.
  - Tested in a dev build against a `content-dev` branch (deleted after): drags, keys, publish,
    a fresh install receiving it. Not tested: the installed app publishing (needs this release).
- 1.0.9, cleanup: one HTTP client for public data (`net::http`, timeout
  per request; dd, opgg, aramhex, augments and riot each built their own, three per request); one
  cache-with-fallback (`store::cached`, was copied in opgg and augments); window helpers in core
  (`hwnd`, `hide_window`); `Callout` for the notices (RiotKeyBanner, UpdateBanner, FullscreenNotice
  had the same markup and CSS); close buttons use `.icon-btn` / `.icon-btn.sm`; removed the unused
  `live_state` command, `champByKey`, `DEFAULT_THEME`; stale and repeated comments trimmed.
- 1.0.8, from a friend's first install:
  - In-game panel size in Settings: small, medium, regular, large, extra large (fills the game's
    width). The app zooms the panel (`core::overlay_zoom`, layout 1520 CSS px, smaller zoom when
    the game is too narrow); the page reports its unzoomed height.
  - Panel layout: augment rows are as wide as their text (number right after the name, plus the
    win rate) with the augments to avoid beside them; a team alone keeps half the width
    (`auto-fill`); recent game cells fit ARAM scores like 36/21/40 (they overlapped).
  - Full screen: no window can show over a Full screen game; tested 2026-11-15 in a custom game:
    the panel stayed invisible and Ctrl+X minimized the game. Now the panel, spell timers and card
    win rates stay closed while the game runs in Full screen (`display::game_fullscreen`, from
    `Config/game.cfg`, which the game rewrites when its mode changes; the client's setting is
    stale during a game). A key press then is remembered: after the game the main window opens on
    Live with "the panel stayed closed: switch to Borderless or Windowed" and the one-click switch
    (client setting, plus `game.cfg` when no game runs). Overwolf apps (Porofessor) draw inside the
    game by injecting into it; not an option here (Vanguard). Windowed: the panel shows over the
    game (tested).
    Tested 2026-11-15 with a real key press in a Full screen custom game: kept closed, and the
    notice opened on Live after the game. The notice has a close button (until the app restarts;
    it also forgets the kept-closed panel).
  - Panel header: size buttons (A- / size / A+) step through the five sizes at once.
  - Custom games (queue 3100 and on) are labelled Custom (they showed "Other mode").
  - Card reader read no Chinese card ever (a friend's PC, Chinese client): Windows' Chinese OCR
    gives each character as a word, and every word of 2 characters or less around a title was
    dropped as junk, so the whole title went. CJK words are never junk now; CJK names allow one
    wrong character from 4 characters on; a close match needs a clear winner; up to 5 cards
    (a 4-card mode is coming). Checked on two of the friend's real screenshots (3 of 3 each, ~50 ms)
    and live in an English game. `cards::scan::scan_image` reads any screenshot by hand.
  - Card reader: logs its setup once per game (game window, League mode, OCR languages, game
    language) and a black screen capture; Settings warns when Windows cannot read the game's
    language (no OCR pack) with the fix.
  - Ctrl+X works from champ select: the panel shows the Hextech ARAM win rates of your team and the
    bench (click opens the ARAM build in the main window) and opens on the client's monitor. The
    spell timer key still only works in game.
  - Update available: red dot on Settings and a closable card beside it (`UpdateNotice`); the top
    banner now only shows the download.
  - Builds page: lane tabs (All, Top, Jungle, Mid, Bot, Support, Off-meta) from OP.GG's lane lists
    (a lane is regular from 20% of a champion's games); Off-meta groups the rest by lane. A build
    shows every lane: an off-meta lane gets its own game count, a rare one is marked as such.
  - Dev: `/demo_game` on the dev bridge loads a stand-in Hextech game (`?phase=ChampSelect` for
    champ select) from the cache, to check the panel without League.
- 1.0.8: Builds stuck on "Loading..." for many champions, Rift and
  ARAM. OP.GG now lists starter items with repeats (Doran's Ring + 2 Health Potions) and the page
  keyed that list by item id, so Svelte threw `each_key_duplicate` while drawing and the page
  stayed half drawn. The backend was fine (it fetched and cached the build). Build lists are now
  keyed by position. The keystone row was squeezed to 28 px by the skill badges' `.key` style
  (same class name), so the 4th keystone (Conqueror) sat on the secondary tree; renamed to
  `keystone`. Pages now sit in an error boundary (message + Try again, cleared by changing page)
  and page errors go to app.log (`log_error`), which had no trace of this bug.
- Missing or rejected Riot API key: a banner on the Profile and Live pages says losses and win
  rates cannot be loaded and opens the guide ("Later" hides it until the app restarts or the key
  status changes). Wins-only lines show a "?" (tooltip) in player rows and a "Win rate needs a
  Riot API key" link on profile rank cards. Settings and the guide now point to the Personal
  API Key (no expiry) and tell people to skip the 24-hour development key.
- 1.0.7: the main window's close (and minimize) button did nothing.
  The app had two main windows on top of each other: 1.0.6 was installed by the in-app update
  and restarted during champ select, and the setup and the game watcher ("open in champ
  select") each found no main window and opened one. Both had the label "main", so the title
  bar buttons worked the hidden one. Windows are now looked up and created on the main thread
  only, one request after another (`Core::on_main`), for the main window and the in-game ones.
  A page asked for while the main window's page is still loading is kept until the page takes
  it (`take_main_route`), so starting during champ select still opens on the Live page.
  Reproduced with a stand-in client that is in champ select from the start (old build: two
  windows, X dead; fixed build: one window on the Live page, 8 starts); close, minimize,
  reopening on a profile, the panel and the spell tracker buttons checked after the fix.
- 1.0.6: a teammate was missing from the in-game panel and the Live page
  in a ranked game (11 Nov, Seraphine on your team). The game writes Seraphine's name key as
  `Character_Seraphine_Name` (everyone else: `game_character_displayname_X`), it was read as
  "Name", matched no session player (a ranked session has no Riot IDs, so the champion is the
  only link) and the player was dropped as "left over from an earlier game". Fixed in three
  layers: both key shapes are read, champion keys are compared without case, and
  `game::settle` no longer drops anyone on a side where a game player is still unmatched (one
  left over on a side is paired by elimination, which also gives the spell tracker its icon).
  An unknown champion name is logged once per game. Seen on the real game (old build 4 allies,
  fixed build scouted all 10) and on a replay of that game through the mock (panel and Live
  page list 5 + 5). `mock_client.py` now sends the session without Riot IDs and Seraphine's
  real name key, as the real client and game do.
- 1.0.6: "Show in-game panel" / "Enemy summoner spells" on the Live page (and opening a
  profile from the panel while the main window is closed) froze the app when the window had not
  been created yet in that run: a window created inside a plain command deadlocks on Windows.
  Those three commands now run off the main thread.
- Match history, opened game: a second view "Damage and healing" with bars and exact numbers for
  damage dealt, taken, self-mitigated and healing per player (the choice is saved as
  `matchView`); column headings in both views; in narrow windows the rows use a second line
  instead of squeezing the names away. Checked on real games in the dev app (1.0.5)
- Scouting panel and Live page: the two teams share row heights (CSS subgrid), so players line up
  across the teams when tags wrap or details are open (1.0.4)
- Zoom: Ctrl + / Ctrl - / Ctrl + mouse wheel (or pinch) / Ctrl 0 in the main window step the
  saved text size, with a badge showing the size and a reset button (1.0.3)
- Tags: separate rules for ARAM / Hextech ARAM (no Rift role, farming or death tags there; "dies
  a lot" counts Rift games only); new tags: kind of champion played most (40%+), win rate
  (60%+ / 40%- over 15+), strong champion (70%+ over 5+). Checked on 40 saved players (1.0.2)
- Card win rates: update on rerolls and later picks, ignore Mattofessor's own panel, wait for the
  cards to settle (1.0.1)
- Hextech ARAM augment recommendations and win rates on the augment cards (1.0.0)
- Hextech ARAM augments in match history; repair of a damaged cache (0.3.4)
- Profile no longer stuck loading after switching accounts (0.3.3)
- Augment card samples collected by the app (Settings > Augment reader, off by default)
- Champ select: Hextech ARAM win rates for your team and the bench
- Meta page and public builds: OP.GG for the Rift, AramHex for Hextech ARAM (0.3.0)
- Profiles show instantly from a per-account cache

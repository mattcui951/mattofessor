# Mattofessor

**English** · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Русский](README.ru.md)

A local Porofessor replacement for League of Legends on Windows and macOS, without Overwolf,
ads or accounts. In English, Simplified and Traditional Chinese, Japanese, Korean, Spanish, French and
Russian.

<p align="center"><img src="docs/screenshots/ingame-panel.png" alt="In-game panel" width="900"></p>
<p align="center"><sub>Player names in the pictures are made up.</sub></p>

<!-- nav -->
**[Features](#features):** [Profile](#profile) · [Live game](#live-game) · [In-game panel](#in-game-panel) · [Meta](#meta) · [Builds](#builds) · [Hextech ARAM augments](#hextech-aram-augments) · [Patch notes](#patch-notes) · [Scores](#scores) · [Teamfight Tactics](#teamfight-tactics) · [Small things](#small-things)  
[Install](#install) · [Updates](#updates) · [Languages](#languages) · [Appearance](#appearance) · [Optional Riot API key](#optional-riot-api-key) · [Where the data comes from](#where-the-data-comes-from) · [Contributing](#contributing) · [License](#license) · [Legal](#legal)

## Features

### Profile

Your (or any Riot ID's) solo and flex rank, past ranks, tags, most played champions, roles, mastery and match history with full 10-player game details (items and gold, or damage dealt, taken, mitigated and healing).

Open **AI review** on your own normal or ranked Rift games to check gold swings, deaths, runes and items locally. [Optional coaching](docs/DEVELOPMENT.md#test-the-post-game-review) sends a match summary and recent conversation to Ollama or OpenAI only when you ask. OpenAI may charge for requests.

<p align="center"><img src="docs/screenshots/profile.png" alt="Profile and match history" width="900"></p>

### Live game

In champ select it scouts your team; once the game starts, everyone (Arena included). Each player: rank and peak rank, possible smurf, games / win rate / KDA / mastery on their champion, last 5 games' KDA, and tags (one-trick, strong champion, win rate, the kind of champion they play most, premade...). Hextech ARAM and ARAM games are judged on those games alone, without the Summoner's Rift tags (role, farming, deaths).

<p align="center"><img src="docs/screenshots/live-game.png" alt="Live game" width="900"></p>

### In-game panel

`Ctrl+Shift+M` shows / hides it over the game (chosen so it can run beside Porofessor, which uses `Ctrl+X`); it also shows by itself on the loading screen and hides when the match starts. `Ctrl+Shift+N` toggles enemy summoner spell timers (click a spell when it is used). Both hotkeys exist only while a game runs.

### Meta

Summoner's Rift tier lists per lane (win, pick and ban rates) and Hextech ARAM champion and augment win rates, by skill bracket.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/aram-champions.png" alt="Hextech ARAM champion tiers"></td>
    <td width="50%"><img src="docs/screenshots/item-tiers.png" alt="Item tier list"></td>
  </tr>
</table>

### Builds

Runes with stat shards, spells, skill order, starting items, boots and items for Summoner's Rift (per lane) and ARAM, imported into the client in one click (or automatically when you lock in). In Hextech ARAM the Builds page also ranks the champion's augments. Hextech ARAM imports add an item set for each build style, in the client's language. In champ select, every champion on your team and bench shows its best build style, and you see your champion's three best augments.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/builds-aram.png" alt="Hextech ARAM build with augments"></td>
    <td width="50%"><img src="docs/screenshots/builds-rift.png" alt="Summoner's Rift build"></td>
  </tr>
</table>

### Hextech ARAM augments

In champ select and in game, the augments to take and to avoid for your champion, by rarity. When the augment cards are open, your champion's win rate with each card shows above it, the best one marked (read from the screen with the system's own text recognition, in the client's language or English; nothing is saved). Each card also gets a tier letter, S to D, by how much it lifts your champion, and the augment you click is remembered and listed in the in-game panel.

<p align="center"><img src="docs/screenshots/augment-cards.png" alt="Win rates over the augment cards" width="900"></p>
<p align="center"><sub>The card faces are drawn for this picture; in game the win rates sit above League's own cards.</sub></p>

### Patch notes

The latest 5 patches' changes, Summoner's Rift and Hextech ARAM apart, from Riot's own notes in your language (Tencent's in Simplified Chinese).

<p align="center"><img src="docs/screenshots/patch-notes.png" alt="Patch notes" width="900"></p>

### Scores

Every player in every game gets a 0.0-10.0 performance score and a place (1st to 10th); the best on the winning team is MVP, the best on the losing team SVP.

### Teamfight Tactics

Switch the rail from League to TFT for the current patch's comps, from millions of ranked TFT games on the CN servers: tier letters, average place, top 4 and win rates, and how many games each number comes from. Open a comp for its boards at each level, where each unit stands, its units' items and star levels, how it does in each rank bracket and over the last days, and its augments by pick (average place only). Pick a rank bracket, search for a unit, trait, item or augment, and star the comps you like. Comps with too few games are hidden unless you ask for them.

Units, Items, Traits and Augments have their own pages: each unit's best items and full builds, with an item assistant that narrows them to the components you hold, the comps it is in, and how it has done day by day; each item's best holders and recipe; each trait by breakpoint. Trends shows which comps and units are rising or falling. A few comps have a written guide: when to level and roll, example early boards, difficulty and tips, written by us and kept apart from the numbers. The others have a standard plan.

The tools work without an account: a team builder with traits, items and augments that saves boards and shares them as a code, your own tier lists of comps (saved here, shared as a code or a picture), the set's shop odds, pool, XP, gold and augment tables with their sources, and the item recipe grid.

During a TFT game the reference card of the comp you pinned can open; apart from that Mattofessor shows nothing: Riot's TFT rules allow no scouting or live help.

### Small things

Hold Tab in game to see each team's item value and the gap. Set the in-game windows' opacity, and lock the spell timers in place.

## Install

1. Open this repository's **Releases** page (right side of the GitHub page) and download
   `Mattofessor_x.y.z_x64-setup.exe` from the latest release. (Do not use "Download ZIP":
   that is the source code.)
2. Run it. Windows may show "Windows protected your PC" because the installer is not
   code-signed: click **More info**, then **Run anyway**. It asks for administrator rights and
   installs to `C:\Program Files\Mattofessor` with a desktop shortcut.
3. Start League of Legends and sign in; Mattofessor connects by itself and starts with Windows
   (turn that off in Settings).
4. Optional: get your own free Riot API key for exact ranked wins and losses: Settings > Riot
   API key > **Step-by-step guide with pictures**. Each person uses their own key; never share
   yours.

Needs Windows 10 or 11 (WebView2 is installed automatically if missing). League must run in
**Borderless** or **Windowed** mode for the in-game panel to show over the game. Hotkeys:
`Ctrl+Shift+M` panel, `Ctrl+Shift+N` enemy spell timers (changeable in Settings).
Uninstall from Windows Settings > Apps. Tick **Delete the application data** to remove everything the app saved; otherwise it stays in `%APPDATA%\Mattofessor`.

### If your antivirus flags it

**"Windows protected your PC"** appears because the installer is not code-signed. It does not mean a
virus was found. Check that you downloaded it from this repository's Releases page, then click
**More info** > **Run anyway**.

**If your antivirus names a threat (such as a trojan or stealer) or quarantines a file**, do not run
or restore it, and do not add an exclusion. It may be a false positive: the app is not code-signed,
and it reads the League client's local login file (lockfile) and the screen. But please let us check
first. [Open an issue](https://github.com/mattcui951/mattofessor/issues) with the app version, file
name, antivirus name, detection name and, if you can still read the file, its SHA-256
(`Get-FileHash <file>` in PowerShell). You can compare that hash with the one shown on the Releases
page. A match means you have the file we published, not that it is proven safe.

### macOS

1. From the latest release, download `Mattofessor_x.y.z_universal.dmg` (Apple Silicon and
   Intel), open it and drag Mattofessor to Applications.
2. For the win rates on the augment cards, allow Mattofessor in **System Settings > Privacy &
   Security > Screen & System Audio Recording** (Settings > Augment reader has a button for it),
   then restart Mattofessor. Nothing else needs a permission.

Needs macOS 13 or later (the augment card win rates need 14). The in-game hotkeys are the same
(`Ctrl` is the Control key; `Cmd` works too). Mattofessor lives in the menu bar; closing its
window keeps it there, Quit in its menu ends it. Settings and cache live in
`~/Library/Application Support/Mattofessor`, the Riot API key in your login keychain. To uninstall, first
turn off **Open at login** and remove the Riot key in Settings, then move the app to the Trash and
delete `~/Library/Application Support/Mattofessor`, `~/Library/WebKit/com.matt.mattofessor` and
`~/Library/Caches/com.matt.mattofessor`.

## Updates

Mattofessor checks this repository's latest release in the background (no GitHub account
needed), every 30 minutes and when you open the window or bring it back to the front, and shows
a banner when a new version is out. Click **Update now** (on Windows, allow the prompt), and it
restarts on the new version; it never updates during a game. Turn the check off or run it by
hand in Settings > Updates.

## Languages

English, Simplified Chinese, Traditional Chinese (Taiwan), Japanese, Korean, Spanish, French and Russian.
Settings > Language picks one, or follows the League client. Each language shows only its own
text: game names, item and augment descriptions, rules and patch notes come from Riot's data in
that language (Tencent's for Simplified Chinese). Where a text has no translation yet, it is left
out and counted, never shown in another language.

## Appearance

Settings > Appearance: 25 built-in themes (Arcade, Rosé Pine / Moon / Dawn, Catppuccin Mocha /
Macchiato / Frappé / Latte, Tokyo Night / Storm / Day, Dracula, Nord, Gruvbox Dark / Light,
One Dark, Kanagawa, Everforest Dark / Light, Solarized Dark / Light, GitHub Dark / Light,
High Contrast Dark / Light), plus your own: copy any theme and edit every color, the two
fonts, corner roundness, in-game window opacity and light/dark; export / import themes as
text. Zoom (50-200%) sizes the main window: use Settings > Appearance, or Ctrl + / Ctrl - / Ctrl + mouse wheel for 10% steps and Ctrl 0 to reset. The small in-game windows follow it between 80% and 140%; the in-game panel has its own size setting. "Keep text readable"
nudges faint text and accents to WCAG contrast. Match layout sets the text size (small
to extra large) and the density (compact, detailed or spacious) of the match history and live
match pages.

## Optional Riot API key

The League client hides other players' ranked losses. A Riot API key fills that in: exact
ranked wins and losses (and so win rates) for every player, which also sharpens the smurf
check. Get a key at [developer.riotgames.com](https://developer.riotgames.com/) after signing in
with a Riot account and choose Register Product > Personal API Key: personal use only, approved
right away, no expiry. The Development API Key on the dashboard stops after 24 hours, so the
app's guide skips it. The key stays on your computer, encrypted (Windows) or in your login
keychain (macOS), and is never shown in the app.

## Where the data comes from

- The signed-in League client's own local API and the game's Live Client Data API. Names and
  icons come from Riot's public Data Dragon. No server of our own, no account.
- Summoner's Rift tier lists and builds: OP.GG's public endpoint
  ([opgginc/opgg-mcp](https://github.com/opgginc/opgg-mcp)).
- Hextech ARAM win rates: 海克斯大乱斗统计数据 ([czgreat/aramhex-data](https://github.com/czgreat/aramhex-data)),
  licensed [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/), from millions of
  games on the CN servers. The app credits it wherever these numbers appear, and Mattofessor
  stays free (non-commercial).
- Hextech ARAM champion changes: the [League of Legends Wiki](https://wiki.leagueoflegends.com/en-us/ARAM:_Mayhem)
  (CC BY-SA 3.0). Augment names and descriptions: Riot's game data via
  [CommunityDragon](https://communitydragon.org).
- Patch notes: Riot's own notes in each language, Tencent's (lol.qq.com) for Simplified Chinese.
- Teamfight Tactics comps: Tencent's public TFT statistics for the CN servers, checked four times a day.
  Tencent counts only the boards it matches to a comp (about two in five), so the app shows each
  sample size and how fresh the numbers are.
- Teamfight Tactics tables (shop odds, pool, XP, gold, augments): Riot's patch notes and well-known community references, kept by hand for each set; each table names its sources and when they were checked.

Everything is cached on your computer, so the app keeps working offline.

## Contributing

You may change a copy of the code to suggest a change to this project; the [license](LICENSE) has
the terms. Building from source, testing with a mock game and releasing: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## License

Mattofessor is free to use, but its code may not be reused. The [license](LICENSE) covers every
version after 1.0.46; version 1.0.46 and older versions keep the MIT license. The data it
shows keeps its own license (see "Where the data comes from"): the AramHex numbers CC BY-NC 4.0, the League of Legends Wiki lines
CC BY-SA 3.0, Riot's game data and patch notes Riot's.

## Legal

Mattofessor isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games
or anyone officially involved in producing or managing Riot Games properties. Riot Games, and
all associated properties are trademarks or registered trademarks of Riot Games, Inc.

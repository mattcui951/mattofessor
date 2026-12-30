# Teamfight Tactics: KR, EUW and NA statistics (prototype)

This page shows the part of Mattofessor that uses the Riot Games API for Teamfight Tactics. It is
built and working, and it is hidden from players until Riot approves a Production API key. The
screenshots below are from the app itself, with real data collected through the API on a
development key (5,431 ranked matches, 43,448 boards, patch 16.24, collected on 13 and 14
December 2026). The orange line in the screenshots says the data is old because collection
stopped when that development key expired.

## What a player does

1. Opens Mattofessor outside of a game and switches the sidebar from LoL to TFT.
2. Picks a region (KR, EUW, NA, or all three together). The rank bracket is Master and above.
3. Reads which comps, units, items and traits do well on the current patch, with the number of
   games behind every figure, and opens a comp to study its units and items.

Nothing here is tied to the player's own game, lobby or opponents.

## Screens

**Comps.** Average place, top 4 rate, win rate, play rate and the number of boards for each comp.
The header names the source and the exact sample size.

![Comps for KR+EUW+NA](screenshots/tft-riot/tft-riot-comps.png)

**One comp.** The units it is built from, how often each is in the comp, their star levels and
the items that place best on them.

![Detail of one comp](screenshots/tft-riot/tft-riot-comp-detail.png)

**Units.**

![Units](screenshots/tft-riot/tft-riot-units.png)

**Items.**

![Items](screenshots/tft-riot/tft-riot-items.png)

**Traits.**

![Traits](screenshots/tft-riot/tft-riot-traits.png)

**Augments.** The Riot API returns no augments, so the app shows no augment statistics for
these regions. Riot's legal notice sits under every TFT page.

![Augments page for Riot regions](screenshots/tft-riot/tft-riot-augments.png)

## What it does not do

- No scouting, no lobby or opponent information, no reading of the live board, no real-time
  advice.
- No player names, Riot IDs, PUUIDs, match histories or leaderboards. Only anonymous totals are
  published.
- No augment or Legend statistics from the Riot API.
- No MMR or rank estimates.
- During a TFT game the app reads nothing from the game. A player can pin one comp before the
  game and see that card during it. The card is a frozen copy and never changes during the game.

## How the Riot API is used

- `tft-league-v1`: the Challenger, Grandmaster and Master ladders of KR, EUW1 and NA1.
- `tft-match-v1`: recent ranked matches of those players.

A scheduled server-side job runs about once an hour and collects about 1,500 new matches per
region per day. It follows `Retry-After` on a 429. The first full run (957 matches in 12 minutes)
hit no rate limit.

## Data and key handling

- The API key exists only in the job's encrypted secrets. It is not in the app, in this
  repository or in any log. The app never calls the Riot API with this key. It downloads the
  finished totals as static files.
- Raw match data is kept in a private repository and is used only to compute the totals.
- Every page that shows Riot data has a remote switch, so it can be turned off without an app
  update.

Mattofessor isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games
or anyone officially involved in producing or managing Riot Games properties. Riot Games, and
all associated properties are trademarks or registered trademarks of Riot Games, Inc.

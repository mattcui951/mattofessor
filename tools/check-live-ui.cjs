// Run with Vite on localhost:1431 and Playwright on NODE_PATH. The debug app's bridge is stubbed; no League client needed.
// Every live-game row must stay inside its own team, two teams at most side by side, at any window width.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const rank = { queue: 'solo', tier: 'GRANDMASTER', division: 'I', lp: 1058, wins: 210, losses: 193 };
const champ = { championId: 1, games: 120, wins: 70, kills: 12.5, deaths: 10.1, assists: 14.2, masteryLevel: 7, masteryPoints: 1234567 };
const card = {
  summoner: { puuid: '', gameName: 'A Rather Long Name', tagLine: 'EUW', level: 1101, icon: 1, summonerId: 1 },
  ranked: { solo: null, flex: rank, seasonPeak: { tier: 'CHALLENGER', division: 'I' }, prevPeak: null, prevEnd: null, exact: true },
  games: 20, wins: 11, kills: 5, deaths: 5, assists: 5,
  recent: Array.from({ length: 10 }, (_, i) => ({ gameId: i, championId: 1, kills: 15, deaths: 10, assists: 20, win: i % 2 === 0, remake: false, queueId: 440, created: 0, placement: 0 })),
  champ, topChamps: [champ], roles: [], tags: [], lastGame: null, smurf: false, fresh: true,
};
const slot = (id, hidden) => ({
  puuid: hidden ? '' : id, championId: hidden ? 0 : 1, position: '', spells: [4, 14], me: id === '0-0',
  name: hidden ? '' : 'A Rather Long Name#EUW', status: hidden ? 'hidden' : 'ready', error: null, card: hidden ? null : card,
});
const teams = (count, size, hideEnemies) =>
  Array.from({ length: count }, (_, i) => ({ id: i, ally: i === 0, players: Array.from({ length: size }, (_, j) => slot(`${i}-${j}`, hideEnemies && i > 0)) }));

async function check() {
  const browser = await chromium.launch();
  try {
    for (const [name, list] of [['champ select', teams(2, 5, true)], ['in game', teams(2, 5)], ['arena', teams(6, 3)]]) {
      const live = { phase: 'ChampSelect', connected: true, queueId: 440, mode: 'CLASSIC', mapId: 11, teams: list, bench: [] };
      const page = await browser.newPage({ viewport: { width: 1040, height: 900 } });
      page.setDefaultTimeout(10000);
      await page.route('https://**/*', (route) => route.abort());
      await page.route('http://127.0.0.1:17431/**', (route) => {
        const path = new URL(route.request().url()).pathname.slice(1);
        const settings = { language: process.env.UI_LANG ?? 'en', hotkeyOverlay: '', hotkeySpells: '', theme: 'graphite', customThemes: [], uiScale: 1, overlaySize: 'regular', aramBracket: 'all', matchView: 'overview', matchText: process.env.MATCH_TEXT ?? 'medium', matchDensity: process.env.MATCH_DENSITY ?? 'detailed', autoAccept: 'off', overlayOpacity: 0 };
        const boot = { version: '0.0.0', connected: true, me: null, language: 'en', riotStatus: 'ok', update: { phase: 'idle' }, updatedFrom: null, ingame: null, live, settings };
        const body = { bootstrap: boot, live_state: { live, ingame: null } }[path];
        return route.fulfill({ status: body ? 200 : 500, headers: { 'access-control-allow-origin': '*' }, json: body ?? { error: 'stub' } });
      });
      await page.goto('http://localhost:1431/');
      await page.locator('nav button:has(.dot)').click();
      await page.locator('.team').first().waitFor();
      for (let width = 760; width <= 3440; width += 20) {
        await page.setViewportSize({ width, height: 900 });
        const at = await page.evaluate(() => {
          const boxes = [...document.querySelectorAll('.team')].map((team) => ({ team, box: team.getBoundingClientRect() }));
          const spills = boxes.flatMap(({ team, box }) =>
            [...team.querySelectorAll('.main > *, .rank *, .champ *')].filter((el) => el.getBoundingClientRect().right > box.right + 0.5).map((el) => el.className));
          const columns = getComputedStyle(document.querySelector('.teams')).gridTemplateColumns.split(' ').length;
          // Games that wrapped out of sight must not show their coloured top line under the visible ones.
          const leaks = [...document.querySelectorAll('.recent')].some((el) => {
            const { top, bottom } = el.getBoundingClientRect();
            return [...el.querySelectorAll('.g')].some((g) => { const y = g.getBoundingClientRect().top; return y > top + 1 && y < bottom; });
          });
          return { spills: [...new Set(spills)], columns, leaks };
        });
        assert.deepEqual(at.spills, [], `${name}, ${width}px: outside the team`);
        assert.ok(!at.leaks, `${name}, ${width}px: hidden recent games show through`);
        if (list.length === 2) assert.ok(at.columns <= 2, `${name}, ${width}px: ${at.columns} columns for 2 teams`);
        if (process.env.SHOTS && [1000, 1560, 1640, 2300].includes(width)) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` });
      }
      await page.close();
      console.log(`${name} passed`);
    }
  } finally {
    await browser.close();
  }
}

check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

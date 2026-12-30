// Run with Vite on localhost:1431 and Playwright on NODE_PATH. The debug app's bridge is stubbed; no League client needed.
// History rows, the opened match and the live rows at every text size and density: nothing may leave its cell
// or overlap a neighbour, a mixed Rift / Mayhem list keeps its columns, no text under 12px from medium up.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const BASE = process.env.BASE ?? 'http://localhost:1431';
const TEXTS = ['small', 'medium', 'large', 'xlarge'];
const DENSITIES = ['compact', 'detailed', 'spacious'];
const WIDTHS = [740, 880, 1040, 1180, 1320, 1600, 1920, 2560, 2752, 5504];

const summoner = { puuid: 'p0', gameName: 'A Rather Long Name', tagLine: 'EUW', level: 1101, icon: 1, summonerId: 1 };
const rank = { queue: 'solo', tier: 'GRANDMASTER', division: 'I', lp: 1058, wins: 210, losses: 193 };
const champ = { championId: 1, games: 120, wins: 70, kills: 12.5, deaths: 10.1, assists: 14.2, masteryLevel: 7, masteryPoints: 1234567 };
const tags = [{ key: 'oneTrick', tone: 'info', arg: 1 }, { key: 'winStreak', tone: 'pos', arg: 14 }];
const card = {
  summoner, ranked: { solo: rank, flex: null, seasonPeak: { tier: 'CHALLENGER', division: 'I' }, prevPeak: null, prevEnd: null, exact: true },
  games: 20, wins: 11, kills: 5, deaths: 5, assists: 5,
  recent: Array.from({ length: 10 }, (_, i) => ({ gameId: i, championId: 1, kills: 15, deaths: 10, assists: 20, win: i % 2 === 0, remake: false, queueId: 420, created: 0, placement: 0 })),
  champ, topChamps: [champ], roles: [{ role: 'mid', games: 12 }], tags, lastGame: null, smurf: false, fresh: true,
};
const ITEMS = [3031, 3006, 3072, 3036, 3094, 3026, 3340];
// Rift (runes), Mayhem with four and six augments, a game without rune data.
const history = [[0, [8008]], [4, [8008]], [0, [8008]], [6, [8008]], [0, [0]]].map(([augs, perks], n) => ({
  gameId: n + 1, created: Date.now() - 86_400_000 * 40, duration: 2399, queueId: augs ? 2400 : 440, mapId: 11, mode: augs ? 'KIWI' : 'CLASSIC', championId: 1, teamId: 100,
  win: n % 2 === 0, remake: false, kills: 22, deaths: 13, assists: 35, cs: 312, gold: 24000, damage: 128400, taken: 24000, vision: 20, champLevel: 18,
  items: ITEMS, spells: [4, 14], perks, perkPrimary: 8000, perkSub: 8200, lane: '', placement: 0, augments: Array.from({ length: augs }, (_, i) => i + 1), largestMultikill: 2,
}));
const full = (augs) => ({
  gameId: 1, gameDuration: 2399, queueId: augs ? 2400 : 440, gameMode: augs ? 'KIWI' : 'CLASSIC',
  participantIdentities: Array.from({ length: 10 }, (_, n) => ({ participantId: n + 1, player: { puuid: `p${n}`, gameName: 'A Rather Long Name', tagLine: 'EUW' } })),
  participants: Array.from({ length: 10 }, (_, n) => {
    const stats = { kills: 22, deaths: 13, assists: 35, totalDamageDealtToChampions: 128400, totalDamageTaken: 91000, damageSelfMitigated: 99000, totalHeal: 44000, totalMinionsKilled: 312, neutralMinionsKilled: 0, goldEarned: 24000, win: n < 5 };
    ITEMS.forEach((id, k) => (stats[`item${k}`] = id));
    for (let k = 1; k <= augs; k++) stats[`playerAugment${k}`] = k;
    return { participantId: n + 1, championId: 1, teamId: n < 5 ? 100 : 200, spell1Id: 4, spell2Id: 14, stats };
  }),
  teams: [{ teamId: 100, win: 'Win' }, { teamId: 200, win: 'Fail' }],
});
const scores = Array.from({ length: 10 }, (_, n) => ({ participantId: n + 1, puuid: `p${n}`, score: 9.1, badge: n === 0 ? 'mvp' : '', place: n + 1 }));
const live = {
  phase: 'InProgress', connected: true, queueId: 440, mode: 'CLASSIC', mapId: 11, bench: [],
  teams: [0, 1].map((t) => ({ id: t, ally: t === 0, players: Array.from({ length: 5 }, (_, j) => ({ puuid: `p${t * 5 + j}`, championId: 1, position: '', spells: [4, 14], me: t + j === 0, name: 'A Rather Long Name#EUW', status: 'ready', error: null, card })) })),
};

/** What is wrong with every `row` on the page: children outside it, outside their cell or on top of each other. */
function faults({ row, floor }) {
  const name = (el) => el.tagName.toLowerCase() + [...el.classList].filter((c) => !c.startsWith('svelte-')).map((c) => `.${c}`).join('');
  const out = new Set();
  const inside = (a, b) => a.left >= b.left - 0.6 && a.right <= b.right + 0.6 && a.top >= b.top - 0.6 && a.bottom <= b.bottom + 0.6;
  const shown = (el) => el.getBoundingClientRect().width > 0 && getComputedStyle(el).position !== 'absolute';
  for (const line of document.querySelectorAll(row)) {
    const box = line.getBoundingClientRect();
    const scroller = line.closest('.match, .team');
    if (scroller && box.right > scroller.getBoundingClientRect().right + 0.6) out.add(`${name(line)} wider than its card`);
    const cells = [...line.children].filter(shown);
    for (const cell of cells) {
      const c = cell.getBoundingClientRect();
      if (!inside(c, box)) out.add(`${name(cell)} outside the row`);
      for (const el of cell.querySelectorAll('*')) {
        // Clipped on purpose: ellipses, the one line of recent games and of tags.
        let clipped = false;
        for (let p = el; p && p !== line; p = p.parentElement) if (p !== el && getComputedStyle(p).overflow !== 'visible') clipped = true;
        if (!clipped && shown(el) && !inside(el.getBoundingClientRect(), c)) out.add(`${name(el)} outside ${name(cell)}`);
      }
      // Text that runs past its own box without an ellipsis.
      if (getComputedStyle(cell).overflowX === 'visible' && cell.scrollWidth > cell.clientWidth + 1 && cell.clientWidth) out.add(`${name(cell)} content is wider than the cell`);
    }
    for (let i = 0; i < cells.length; i++) {
      for (let j = i + 1; j < cells.length; j++) {
        const a = cells[i].getBoundingClientRect(), b = cells[j].getBoundingClientRect();
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.6 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.6) out.add(`${name(cells[i])} overlaps ${name(cells[j])}`);
      }
    }
  }
  if (floor) {
    for (const el of document.querySelectorAll('.list *, .teams *')) {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || !el.getBoundingClientRect().width) continue;
      if (parseFloat(getComputedStyle(el).fontSize) < 12) out.add(`${name(el)} text is ${getComputedStyle(el).fontSize}`);
    }
  }
  for (const el of document.querySelectorAll('.team .name b')) {
    if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth < 90) out.add(`player name cut to ${el.clientWidth}px`);
  }
  for (const tags of document.querySelectorAll('.team .tags')) {
    const right = tags.getBoundingClientRect().right;
    if ([...tags.children].some((t) => t.getBoundingClientRect().right > right + 0.6)) out.add('a tag is cut off');
  }
  // The recent games show one line: nothing of a wrapped one may reach into the strip.
  for (const strip of document.querySelectorAll('.team .recent')) {
    const games = [...strip.querySelectorAll('.g')].map((g) => g.getBoundingClientRect());
    if (games.some((g) => g.top > games[0].top + 1 && g.top < strip.getBoundingClientRect().bottom)) out.add('a wrapped line of games shows');
  }
  const main = document.querySelector('.page .main, .page .body');
  if (main && main.scrollWidth > main.clientWidth + 1) out.add('the page scrolls sideways');
  return [...out];
}

async function open(browser, settings, augs, phase) {
  const page = await browser.newPage({ viewport: { width: 1320, height: 900 } });
  page.setDefaultTimeout(10000);
  await page.route('https://**/*', (route) => route.abort());
  await page.route('http://127.0.0.1:17431/**', (route) => {
    const path = new URL(route.request().url()).pathname.slice(1);
    const all = { language: process.env.UI_LANG ?? 'en', hotkeyOverlay: 'Ctrl+Shift+M', hotkeySpells: '', theme: 'graphite', customThemes: [], uiScale: 1, overlaySize: 'regular', aramBracket: 'all', matchView: 'overview', autoAccept: 'off', overlayOpacity: 0, ...settings };
    const state = phase ? live : { phase: 'None', connected: true, queueId: 0, mode: '', mapId: 0, teams: [], bench: [] };
    const profile = { card, history, rankHistory: [], masteries: [], isMe: true, updatedAt: Date.now(), historySaved: false };
    const body = {
      bootstrap: { version: '0.0.0', connected: true, me: summoner, language: all.language, riotStatus: 'ok', update: { phase: 'idle' }, updatedFrom: null, ingame: null, live: state, settings: all },
      live_state: { live: state, ingame: null },
      profile, profile_saved: profile, profile_quick: profile,
      game: full(augs), scores, player_scores: history.map((g) => ({ gameId: g.gameId, score: 8.4, badge: 'mvp', place: 10, players: 10 })),
    }[path];
    return route.fulfill({ status: body ? 200 : 500, headers: { 'access-control-allow-origin': '*' }, json: body ?? { error: 'stub' } });
  });
  await page.goto(`${BASE}/`);
  return page;
}

async function sweep(page, label, row, floor, ...extras) {
  const bad = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const found = await page.evaluate(faults, { row, floor });
    for (const extra of extras) found.push(...(await page.evaluate(extra)));
    if (found.length) bad.push(`${label}, ${width}px: ${found.slice(0, 6).join('; ')}`);
  }
  return bad;
}

/** Every history row puts its parts at the same left edges. */
function columns() {
  const edges = [...document.querySelectorAll('.line')].map((l) => [...l.children].map((c) => `${c.className.split(' ')[0]}:${c.getBoundingClientRect().width ? Math.round(c.getBoundingClientRect().left) : '-'}`).join(' '));
  return new Set(edges).size > 1 ? [`columns differ: ${[...new Set(edges)].join(' | ')}`] : [];
}

/** A very wide window: the card stops growing, so the columns stay close and CS / damage stays. */
function wide() {
  if (innerWidth < 2752) return [];
  const list = document.querySelector('[data-density]');
  const most = { compact: 40, detailed: 62, spacious: 102 }[list.dataset.density];
  const medium = list.style.getPropertyValue('--mt').trim() === '1.15';
  const out = new Set();
  for (const line of document.querySelectorAll('.line')) {
    if (!line.querySelector('.stats').getBoundingClientRect().width) out.add('the CS / damage column is gone');
    // The cells stretch to their grid tracks, so the boxes are the columns.
    const boxes = ['.res', '.loadout', '.kda', '.perf', '.stats', '.items'].map((c) => line.querySelector(c).getBoundingClientRect()).filter((b) => b.width);
    const gap = Math.max(...boxes.slice(1).map((b, i) => b.left - boxes[i].right));
    if (medium && gap > most) out.add(`${Math.round(gap)}px between history columns (at most ${most})`);
  }
  return [...out];
}

/** The "Aa" popover: applies at once; Escape and a click outside close it and focus comes back. */
async function popover(browser) {
  for (const phase of [false, true]) {
    const page = await open(browser, {}, 0, phase);
    if (phase) await page.locator('nav button:has(.dot)').click();
    const button = page.getByRole('button', { name: 'Match layout' });
    const pop = page.locator('.pop');
    const focused = () => button.evaluate((el) => el === document.activeElement);
    await button.focus();
    await page.keyboard.press('Enter');
    const xl = pop.getByRole('button', { name: 'Extra large' });
    await xl.focus();
    await page.keyboard.press('Space');
    assert.equal(await xl.getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('[data-density]').getAttribute('style'), /--mt: ?1\.5;/);
    for (const width of [660, 740, 1320]) {
      await page.keyboard.press('Escape');
      await pop.waitFor({ state: 'detached' });
      await page.setViewportSize({ width, height: 900 });
      await button.click();
      const box = await pop.boundingBox();
      // Left of the page column is the sidebar, which would cover it.
      const column = await page.locator('.content > .view').boundingBox();
      assert.ok(box.x >= column.x && box.x + box.width <= width, `popover outside the page at ${width}px (${phase ? 'live' : 'history'})`);
    }
    await page.keyboard.press('Escape');
    await pop.waitFor({ state: 'detached' });
    await page.waitForTimeout(50);
    assert.ok(await focused(), 'focus did not come back after Escape');
    await button.click();
    await page.mouse.click(600, 880);
    await pop.waitFor({ state: 'detached' });
    await page.waitForTimeout(50);
    assert.ok(await focused(), 'focus did not come back after a click outside');
    await page.close();
  }
  console.log('popover passed');
}

async function check() {
  const browser = await chromium.launch();
  const bad = [];
  try {
    await popover(browser);
    const combos = TEXTS.flatMap((matchText) => DENSITIES.map((matchDensity) => ({ matchText, matchDensity })));
    const measure = async (settings) => {
      const floor = settings.matchText !== 'small';
      const at = `${settings.matchText} ${settings.matchDensity}`;
      for (const augs of [0, 4, 6]) {
        const page = await open(browser, settings, augs, false);
        await page.locator('.match .line').nth(4).waitFor();
        if (augs === 0) bad.push(...(await sweep(page, `history ${at}`, '.line', floor, columns, wide)));
        await page.locator('.match .line').first().click();
        await page.locator('.detail .pl').nth(3).waitFor();
        bad.push(...(await sweep(page, `opened ${at} ${augs} augments`, '.detail .pl', floor)));
        await page.locator('.detail .views .view button').nth(1).click();
        if (augs === 0) bad.push(...(await sweep(page, `damage ${at}`, '.detail .pl', floor)));
        await page.close();
      }
      const page = await open(browser, settings, 0, true);
      await page.locator('nav button:has(.dot)').click();
      await page.locator('.team .row').nth(4).waitFor();
      bad.push(...(await sweep(page, `live ${at}`, '.team .main', floor)));
      await page.locator('.team .main').first().click();
      await page.locator('.more').first().waitFor();
      bad.push(...(await sweep(page, `live expanded ${at}`, '.more', floor)));
      await page.close();
      console.log(`${at} measured`);
    };
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (combos.length) await measure(combos.shift());
    }));
  } finally {
    await browser.close();
  }
  assert.equal(bad.length, 0, `\n${bad.join('\n')}`);
}

check().catch((error) => {
  console.error(error.message ?? error);
  process.exitCode = 1;
});

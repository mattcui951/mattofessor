// Run with Vite on localhost:1431 and Playwright on NODE_PATH. The debug app's bridge is stubbed; no League client needed.
// The Appearance page's preview follows the two controls and draws its sample as the real pages do.
// History rows, the opened match and the live rows at every text size and density: nothing may leave its cell
// or overlap a neighbour, a mixed Rift / Mayhem list keeps its columns, no text under 12px from medium up.
// The post-game review: only on the player's own Rift games, one timeline request and only after a click, retry works.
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
// Two deaths, one of them beside a dragon.
const timeline = { frames: Array.from({ length: 41 }, (_, m) => ({
  timestamp: m * 60_000,
  participantFrames: Object.fromEntries(Array.from({ length: 10 }, (_, n) => [n + 1, { totalGold: 500 + m * (n < 5 ? 400 : 380) }])),
  events: m === 12 ? [
    { type: 'CHAMPION_KILL', timestamp: 700_000, killerId: 7, victimId: 1, assistingParticipantIds: [6, 8] },
    { type: 'ELITE_MONSTER_KILL', timestamp: 715_000, killerId: 8, monsterType: 'DRAGON' },
  ] : m === 20 ? [{ type: 'CHAMPION_KILL', timestamp: 1_190_000, killerId: 9, victimId: 1, assistingParticipantIds: [] }] : [],
})) };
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

async function open(browser, settings, augs, phase, { hash = '', data = {}, calls } = {}) {
  const page = await browser.newPage({ viewport: { width: 1320, height: 900 } });
  page.setDefaultTimeout(10000);
  await page.route('https://**/*', (route) => route.abort());
  await page.route('http://127.0.0.1:17431/**', (route) => {
    const path = new URL(route.request().url()).pathname.slice(1);
    calls?.push(path);
    const all = { language: process.env.UI_LANG ?? 'en', hotkeyOverlay: 'Ctrl+Shift+M', hotkeySpells: '', theme: 'graphite', customThemes: [], uiScale: 1, overlaySize: 'regular', aramBracket: 'all', matchView: 'overview', overlayOpacity: 0, ...settings };
    const state = phase ? live : { phase: 'None', connected: true, queueId: 0, mode: '', mapId: 0, teams: [], bench: [] };
    const profile = { card, history, rankHistory: [], masteries: [], isMe: true, updatedAt: Date.now(), historySaved: false };
    const body = {
      bootstrap: { version: '0.0.0', connected: true, me: summoner, language: all.language, riotStatus: 'ok', update: { phase: 'idle' }, updatedFrom: null, ingame: null, live: state, settings: all },
      live_state: { live: state, ingame: null },
      profile, profile_saved: profile, profile_quick: profile,
      save_settings: {}, game: full(augs), timeline, scores, player_scores: history.map((g) => ({ gameId: g.gameId, score: 8.4, badge: 'mvp', place: 10, players: 10 })),
      ...data,
    }[path];
    return route.fulfill({ status: body ? 200 : 500, headers: { 'access-control-allow-origin': '*' }, json: body ?? { error: 'stub' } });
  });
  await page.goto(`${BASE}/${hash}`);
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

/** Text size and height of the history row and the live row under `root`. */
const rows = (root) => root.evaluate((el) => {
  const px = (s) => parseFloat(getComputedStyle(el.querySelector(s)).fontSize);
  const box = (s) => el.querySelector(s).getBoundingClientRect();
  return { line: px('.line'), main: px('.row .main'), match: box('.match').height, row: box('.row').height, width: box('.match').width, live: box('.row').width };
});

/** The Appearance page: "Now" follows every click, "Before" keeps the layout the page opened with. */
async function preview(browser) {
  const calls = [];
  const opened = { matchText: 'large', matchDensity: 'detailed' };
  const page = await open(browser, opened, 0, false, { hash: '#/appearance', calls });
  const now = page.locator('[data-state="now"]');
  const before = page.locator('[data-state="before"]');
  await now.waitFor();
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  const names = { small: 'Small', medium: 'Medium', large: 'Large', xlarge: 'Extra large', compact: 'Compact', detailed: 'Detailed', spacious: 'Spacious' };
  const first = await rows(now);
  assert.equal(await before.count(), 0, '"Before" shows before anything changed');
  await page.waitForTimeout(500);
  calls.length = 0;

  let last = first;
  for (const text of ['xlarge', 'small', 'medium', 'large']) {
    await click(names[text]);
    const m = await rows(now);
    assert.ok(m.line !== last.line && m.main !== last.main, `text size ${text}: "Now" did not change`);
    assert.equal(await now.locator('h4').textContent(), `Now: ${names[text]}, Detailed`);
    last = m;
  }
  for (const density of ['compact', 'spacious', 'detailed']) {
    await click(names[density]);
    const m = await rows(now);
    assert.ok(m.match !== last.match && m.row !== last.row, `density ${density}: "Now" rows kept their height`);
    assert.equal(await now.locator('h4').textContent(), `Now: Large, ${names[density]}`);
    last = m;
  }
  assert.equal(await before.count(), 0, '"Before" stayed after returning');

  const top = (await now.boundingBox()).y;
  await click('Extra large');
  assert.equal(await before.locator('h4').textContent(), 'Before: Large, Detailed');
  assert.deepEqual(await rows(before), first, '"Before" does not show the old layout');
  await click('Compact');
  assert.equal(await before.locator('h4').textContent(), 'Before: Large, Detailed');
  assert.deepEqual(await rows(before), first, '"Before" moved on a second click');
  assert.ok((await before.boundingBox()).y > (await now.boundingBox()).y, '"Before" is not under "Now"');
  await click('Large');
  await click('Detailed');
  await before.waitFor({ state: 'detached' });
  assert.equal((await now.boundingBox()).y, top, '"Now" jumped');
  // The app itself reloads static data and the live state; no match or player is asked for.
  assert.deepEqual(calls.filter((c) => /^(profile|game|player_scores|search)/.test(c)), [], 'the preview asked for a match or player');

  // Only for looking, and never a horizontal scroll bar.
  assert.equal(await page.locator('.match-preview button').first().evaluate((el) => (el.focus(), el === document.activeElement)), false, 'the preview takes focus');
  await click('Extra large');
  for (const width of [660, 1040, 1280, 2293, 2752]) {
    await page.setViewportSize({ width, height: 900 });
    const sideways = await page.evaluate(() => {
      const view = document.querySelector('.match-preview').closest('.page');
      return view.scrollWidth - view.clientWidth;
    });
    assert.ok(sideways <= 0, `the page scrolls sideways at ${width}px`);
  }
  await page.close();
  console.log('preview follows the controls');
  await samePages(browser);
}

/** A row's width, height and where everything in it sits, so a different wrap shows. */
const layout = (row) => row.evaluate((el) => {
  const o = el.getBoundingClientRect();
  return [o, ...[...el.querySelectorAll('*')].map((c) => c.getBoundingClientRect())]
    .map((r, i) => (r.width ? [i ? r.left - o.left : 0, i ? r.top - o.top : 0, r.width, r.height] : null));
});

/** What differs by more than 2px between two rows. */
function differs(look, real) {
  if (Math.abs(look[0][2] - real[0][2]) > 2) return `preview ${Math.round(look[0][2])}px wide, the page ${Math.round(real[0][2])}px`;
  if (look.length !== real.length) return `${look.length} parts, the page has ${real.length}`;
  const n = look.findIndex((a, i) => !a !== !real[i] || a?.some((v, k) => Math.abs(v - real[i][k]) > 2));
  return n < 0 ? '' : `wraps differently (part ${n}: ${look[n]?.map(Math.round)} against ${real[n]?.map(Math.round)})`;
}

// Window sizes in CSS px; 2293x917 is 2752x1100 at 120% zoom. 1040 is where the Profile side column stacks.
const WINDOWS = [[1040, 860], [1041, 860], [1280, 860], [1920, 1080], [2752, 1100], [2293, 917]];

/** The preview's rows are the real pages' rows in the same window: same width, same wrapping. */
async function samePages(browser) {
  const bare = await browser.newPage();
  await bare.goto(`${BASE}/`);
  const sample = await bare.evaluate(() => import('/src/lib/matchSample.ts').then((m) => ({ ...m })));
  await bare.close();
  const { sampleGame, samplePerf, sampleSlot } = sample;
  const games = Array.from({ length: 30 }, (_, i) => i + 1); // enough to scroll, as a real history does
  const profile = { card: sampleSlot.card, history: games.map((gameId) => ({ ...sampleGame, gameId })), rankHistory: [], masteries: [], isMe: true, updatedAt: Date.now(), historySaved: false };
  const team = (id) => ({ id, ally: id === 0, players: Array.from({ length: 5 }, (_, j) => ({ ...sampleSlot, puuid: `s${id}${j}` })) });
  const state = { ...live, teams: [team(0), team(1)] };
  const bad = [];
  for (const matchText of TEXTS) {
    for (const matchDensity of DENSITIES) {
      const settings = { matchText, matchDensity };
      const look = await open(browser, settings, 0, false, { hash: '#/appearance' });
      // The sample is the signed-in player's own game, so the page shows the review button too.
      const boot = { version: '0.0.0', connected: true, me: summoner, language: 'en', riotStatus: 'ok', update: { phase: 'idle' }, updatedFrom: null, ingame: null, live: state, settings: { language: 'en', hotkeyOverlay: 'Ctrl+Shift+M', hotkeySpells: '', theme: 'graphite', customThemes: [], uiScale: 1, overlaySize: 'regular', aramBracket: 'all', matchView: 'overview', overlayOpacity: 0, ...settings } };
      const idle = { phase: 'None', connected: true, queueId: 0, mode: '', mapId: 0, teams: [], bench: [] };
      const history = await open(browser, settings, 0, false, { data: { bootstrap: { ...boot, me: sampleSlot.card.summoner, live: idle }, profile, profile_saved: profile, profile_quick: profile, player_scores: games.map((gameId) => ({ ...samplePerf, gameId })) } });
      // The page's bootstrap carries the live state.
      const game = await open(browser, settings, 0, true, { data: { bootstrap: boot, live_state: { live: state, ingame: null } } });
      await game.locator('nav button:has(.dot)').click();
      await history.locator('.match .score').first().waitFor();
      await game.locator('.team .row').nth(9).waitFor();
      // The preview stands for pages that scroll; ten short rows in a tall window may not.
      await game.addStyleTag({ content: '.body:has(> .teams-limit) { overflow-y: scroll !important; }' });
      for (const [width, height] of WINDOWS) {
        for (const page of [look, history, game]) await page.setViewportSize({ width, height });
        for (const [name, row, page, real] of [['history', '.match', history, '.match'], ['live', '.row', game, '.team .row']]) {
          const why = differs(await layout(look.locator(`[data-state="now"] ${row}`)), await layout(page.locator(real).first()));
          if (why) bad.push(`${name} ${matchText} ${matchDensity}, ${width}px window: ${why}`);
        }
      }
      await Promise.all([look.close(), history.close(), game.close()]);
    }
  }
  assert.equal(bad.length, 0, `${bad.length} rows differ from their pages\n${bad.join('\n')}`);
  console.log('preview rows match the real pages');
}

/** The post-game review: only on your own Rift games, asks for a timeline on a click only, keeps the scoreboard. */
async function review(browser) {
  const calls = [];
  const page = await open(browser, {}, 0, false, { calls });
  await page.locator('.match .score').first().waitFor();
  // Rows 1, 3 and 5 are Rift games, the other two Mayhem.
  assert.deepEqual(await page.locator('.match').evaluateAll((all) => all.map((m) => !!m.querySelector('.review-btn'))), [true, false, true, false, true]);
  assert.ok(!calls.includes('timeline'), 'a timeline was asked for before a click');
  const button = page.locator('.review-btn').first();
  await button.click();
  const panel = page.locator('section.review');
  await panel.locator('.times button').nth(1).waitFor();
  assert.equal(await page.locator('.detail .pl').count(), 0, 'the scoreboard shows under the review');
  await panel.locator('.times button').nth(1).click();
  assert.equal(await panel.locator('.times button').nth(1).getAttribute('aria-pressed'), 'true');
  const gold = panel.locator('.value strong');
  const team = await gold.textContent();
  await panel.locator('select').selectOption({ index: 2 });
  assert.notEqual(await gold.textContent(), team, 'comparing with an enemy left the team gold');
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const spill = await panel.evaluate((el) => [...el.querySelectorAll('*')].filter((c) => c.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).length);
    assert.equal(spill, 0, `the review is wider than its card at ${width}px`);
  }
  await page.locator('.match .line').first().click();
  await page.locator('.detail .pl').nth(3).waitFor();
  assert.equal(await panel.isVisible(), false, 'the review stays beside the scoreboard');
  await button.click();
  assert.equal(await panel.locator('.times button').nth(1).getAttribute('aria-pressed'), 'true', 'the review lost its place');
  assert.equal(calls.filter((c) => c === 'timeline').length, 1);
  await page.close();

  // Someone else's history has no button, and an unreachable timeline leaves the final numbers.
  const other = { card: { ...card, summoner: { ...summoner, puuid: 'p3' } }, history, rankHistory: [], masteries: [], isMe: false, updatedAt: Date.now(), historySaved: false };
  const theirs = await open(browser, {}, 0, false, { data: { profile: other, profile_saved: other, profile_quick: other } });
  await theirs.locator('.match .line').nth(4).waitFor();
  assert.equal(await theirs.locator('.review-btn').count(), 0, 'a review button on another player');
  await theirs.close();
  const offline = await open(browser, {}, 0, false, { data: { timeline: null } });
  await offline.locator('.review-btn').first().click();
  await offline.locator('section.review .notice button').waitFor();
  assert.ok(await offline.locator('section.review .setup').isVisible());
  await offline.close();

  // Retry asks again (a finished game is otherwise kept for the session) and a failed retry keeps the chart.
  const data = { timeline: { ...timeline, skipped: true } };
  const asked = [];
  const patchy = await open(browser, {}, 0, false, { data, calls: asked });
  await patchy.locator('.review-btn').first().click();
  const notice = patchy.locator('section.review .notice');
  await notice.waitFor();
  const incomplete = await notice.textContent();
  data.timeline = null;
  await notice.locator('button').click();
  await patchy.waitForFunction((was) => { const n = document.querySelector('section.review .notice'); return n && n.textContent !== was; }, incomplete);
  assert.equal(asked.filter((c) => c === 'timeline').length, 2, 'retry did not ask for the timeline again');
  assert.ok(await patchy.locator('section.review .plot').isVisible(), 'a failed retry took the chart away');
  assert.ok(await patchy.evaluate(() => !!document.activeElement.closest('section.review')), 'retry lost the keyboard focus');
  await patchy.close();

  // Deaths after the last gold sample keep their own place, and the cursor follows the pointer to the sample under it.
  const late = [2_341_000, 2_395_000].map((timestamp) => ({ type: 'CHAMPION_KILL', timestamp, killerId: 7, victimId: 1, assistingParticipantIds: [] }));
  const cut = { frames: timeline.frames.slice(0, 40).map((f, m) => (m === 39 ? { ...f, events: late } : f)) };
  const ending = await open(browser, {}, 0, false, { data: { timeline: cut } });
  await ending.locator('.review-btn').first().click();
  await ending.locator('section.review .plot').waitFor();
  const lines = await ending.locator('section.review .plot line[stroke="var(--death)"]').evaluateAll((all) => all.map((l) => Number(l.getAttribute('x1'))));
  assert.deepEqual(lines.slice(-2).map(Math.round), late.map((e) => Math.round(e.timestamp / 2_399_000 * 600)), 'a late death is at the wrong time');
  await ending.close();

  // A real game's last sample comes at its end, not a full minute after the one before. The pointer, a click and the keys agree.
  const short = { frames: [...timeline.frames.slice(0, 31), { ...timeline.frames[31], timestamp: 1_805_000 }] };
  const clicked = await open(browser, {}, 0, false, { data: { timeline: short } });
  await clicked.locator('.review-btn').first().click();
  const range = clicked.locator('section.review .plot input');
  const box = await range.boundingBox();
  const time = async () => (await range.getAttribute('aria-valuetext')).slice(0, 5);
  await clicked.mouse.move(box.x + box.width * 1200 / 1805, box.y + 20);
  assert.equal(await time(), '20:00');
  await clicked.mouse.down();
  await clicked.mouse.up();
  assert.equal(await time(), '20:00', 'a click shows another minute than the one under the pointer');
  await clicked.keyboard.press('ArrowRight');
  assert.equal(await time(), '21:00', 'the arrow key does not go on from the clicked minute');
  await clicked.close();

  // The game itself cannot be loaded: the opened row says so.
  const lost = await open(browser, {}, 0, false, { data: { game: null } });
  await lost.locator('.review-btn').first().click();
  await lost.locator('.detail .err').waitFor();
  await lost.close();
  console.log('review passed');
}

async function check() {
  // Headless hides scroll bars; the app shows them, and they take width from the pages.
  const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  const bad = [];
  try {
    await preview(browser);
    await popover(browser);
    await review(browser);
    const combos = TEXTS.flatMap((matchText) => DENSITIES.map((matchDensity) => ({ matchText, matchDensity })));
    const measure = async (settings) => {
      const floor = settings.matchText !== 'small';
      const at = `${settings.matchText} ${settings.matchDensity}`;
      for (const augs of [0, 4, 6]) {
        const page = await open(browser, settings, augs, false);
        await page.locator('.match .line').nth(4).waitFor();
        if (augs === 0) bad.push(...(await sweep(page, `history ${at}`, '.line', floor, columns, wide)), ...(await sweep(page, `summary ${at}`, '.summary', floor)));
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

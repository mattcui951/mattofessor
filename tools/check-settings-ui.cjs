// Run with Vite (APP_URL, default localhost:1431) and Playwright on NODE_PATH. No League client needed.
// SHOTS=<folder> also saves pictures of the whole page (SHOT_NAME prefixes them).
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const app = process.env.APP_URL ?? 'http://localhost:1431';
const shots = process.env.SHOTS;

// Every control of the page as an admin with a Riot key sees it, by the locale key that names it.
const CONTROLS = [
  // General
  'settings.language', 'settings.startWithWindows', 'update.check', 'update.auto',
  // Appearance
  'themeCard', 'appearance.open', 'zoom.out', 'zoom.in', 'zoom.reset',
  // Champion select
  'settings.openInChampSelect', 'settings.autoAccept', 'settings.autoRunes', 'settings.autoItems',
  // In game
  'settings.hotkeyOverlay', 'settings.hotkeySpells', 'settings.showDuringLoading', 'panel.size', 'panel.opacity', 'panel.opacityTheme',
  'panel.goldDiff', 'settings.spellsOnStart', 'panel.lockSpells', 'panel.resetSpells', 'settings.tftCardOnStart',
  // Augment reader
  'cards.toggle', 'capture.toggle', 'capture.open', 'capture.delete',
  // Data and privacy
  'riot.title:input', 'riot.save', 'riot.remove', 'guide.open', 'riot.open', 'playerData.clear',
  // About
  'licences.open', 'settings.admin', 'settings.quit',
];
const GROUPS = ['settings.general', 'appearance.title', 'live.champSelect', 'settings.ingame', 'capture.title', 'settings.privacy', 'settings.aboutTitle'];

const open = async (browser, query, width = 1280, height = 800) => {
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(5000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.route('https://**/*', (r) => r.abort());
  await page.goto(`${app}/?standalone&${query}#/settings`);
  await page.locator('.page .toc').waitFor();
  return page;
};

async function check(browser) {
  const page = await open(browser, 'lang=en');
  // A saved key, so that the Remove button shows.
  await page.evaluate(async () => {
    const { app } = await import('/src/lib/state.svelte.ts');
    app.riotStatus = 'ok';
  });
  const text = await page.evaluate(async () => (await import('/src/lib/locales/en.ts')).en);
  const nav = page.locator('.toc button');
  assert.deepEqual(await nav.allTextContents(), GROUPS.map((k) => text[k]), 'the list shows the seven groups');
  assert.deepEqual(await page.locator('.col section h3').allTextContents(), GROUPS.map((k) => text[k]), 'the groups in order');

  // Each control once, and no other.
  const names = await page.locator('.col').evaluate((col) =>
    [...col.querySelectorAll('button, input, select')].map((el) => {
      if (el.closest('.current')) return 'themeCard';
      // A segmented choice counts once, by its group's name.
      const name = el.closest('[role=radiogroup]')?.getAttribute('aria-label') || el.getAttribute('aria-label') || el.textContent.trim();
      return name + (el.matches('input[type=password]') ? ':input' : '');
    }),
  );
  const found = [...new Set(names)];
  for (const key of CONTROLS) {
    if (key === 'themeCard') continue;
    const [k, kind] = key.split(':');
    const want = text[k] + (kind ? ':' + kind : '');
    assert.equal(found.filter((n) => n === want).length, 1, `${key} present`);
  }
  assert.equal(found.length, CONTROLS.length, `no other control: ${found.join(' | ')}`);
  const controls = await page.locator('.col button:not([role=radio]), .col input, .col select, .col [role=radiogroup]').count();
  assert.equal(controls, CONTROLS.length, 'each control exactly once');

  // The list marks the group that was jumped to, and the one scrolled to.
  const marked = () => page.locator('.toc button[aria-current=true]').textContent();
  const inView = (sel) =>
    page.locator(sel).evaluate((el) => {
      const r = el.getBoundingClientRect();
      const p = el.closest('.page').getBoundingClientRect();
      return r.top >= p.top - 1 && r.bottom <= p.bottom + 1;
    });
  const settle = () => page.waitForTimeout(900);
  for (const [i, k] of GROUPS.entries()) {
    await nav.nth(i).click();
    await settle();
    assert.equal(await marked(), text[k], `jumped to ${k}`);
  }
  await nav.nth(0).click();
  await settle();
  for (const [i, id] of ['general', 'appearance', 'champ', 'game', 'augments', 'data', 'about'].entries()) {
    await page.mouse.move(600, 400);
    // A wheel step first: the player is moving.
    await page.mouse.wheel(0, 1);
    await settle();
    await page.locator(`#s-${id}`).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(100);
    const end = await page.locator('.page').evaluate((p) => p.scrollTop + p.clientHeight >= p.scrollHeight - 2);
    assert.equal(await marked(), text[GROUPS[end ? 6 : i]], `scrolled to ${id}`);
  }
  // Scrolled all the way down, the last group.
  await page.mouse.wheel(0, 5000);
  await settle();
  assert.equal(await marked(), text['settings.aboutTitle']);

  // The key guide's button opens the page at the Riot key, ready to paste into.
  await page.evaluate(async () => (await import('/src/lib/state.svelte.ts')).go({ name: 'riotGuide' }));
  await page.getByRole('button', { name: text['guide.toSettings'] }).click();
  await page.locator('.page .toc').waitFor();
  await settle();
  const head = page.locator('#s-data h4').first();
  assert.equal(await head.textContent(), text['riot.title']);
  assert.ok(await inView('#s-data h4 >> nth=0'), 'the Riot key subheading is in view');
  assert.ok(await inView('.key-row'), 'the Riot key is in view');
  const scrolled = () => page.locator('.page').evaluate((p) => p.scrollTop);
  assert.ok((await scrolled()) > 0);
  assert.equal(await marked(), text['settings.privacy']);
  assert.ok(await page.locator('.key-row .field').evaluate((el) => el === document.activeElement), 'the key field has the focus');

  // Asked once: every other way in opens at the top, going back to the page included.
  const rail = page.locator('.rail .item');
  for (const way of ['rail', 'back']) {
    await rail.first().click();
    if (way === 'rail') await rail.last().click();
    else await page.keyboard.press('Alt+ArrowLeft');
    await page.locator('.page .toc').waitFor();
    await settle();
    assert.equal(await scrolled(), 0, `${way}: at the top`);
    assert.equal(await marked(), text['settings.general'], way);
  }

  assert.deepEqual(page.errors, []);
  await page.close();

  // A player's copy has no Admin block; nothing scrolls sideways at 200% of 1280 (640 CSS px).
  for (const lang of ['en', 'fr', 'ru']) {
    const narrow = await open(browser, `noadmin&lang=${lang}`, 640, 400);
    assert.equal(await narrow.locator('#s-about h4').count(), 0, 'no Admin for players');
    const wide = await narrow.evaluate(() =>
      [...document.querySelectorAll('.body, .page')].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className),
    );
    assert.deepEqual(wide, [], `${lang}: no horizontal scrolling`);
    await narrow.close();
  }
  console.log('passed');
}

async function main() {
  // The headless shell only (no channel, no full browser).
  const browser = await chromium.launch();
  try {
    await check(browser);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

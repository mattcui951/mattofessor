// Run with Vite on localhost:1431 and Playwright on NODE_PATH. No League client or API key needed.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const setSample = require('../src/dev/tft-set-sample.json');

async function check() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1040, height: 680 } });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    // The published files and icon CDN must not be needed to exercise layout and navigation.
    await page.route('https://**/*', (route) => route.abort());
    const base = 'http://localhost:1431/?standalone&noadmin&lang=en';
    const open = async (name, flags = '') => {
      await page.goto(`${base}&test=${name}${flags}#/tft/${name}/${name === 'trends' ? 'all' : '16.24/all'}`);
      await page.locator('.fresh').waitFor();
    };
    await page.addInitScript(() => localStorage.setItem('tft-pick', 'null'));
    await open('comps', '&tftstale');
    const row = page.locator('.row .units').first();
    for (const width of [743, 1040, 1320]) {
      await page.setViewportSize({ width, height: 680 });
      const groups = await page.locator('.row .units').evaluateAll((lineups) => lineups.map((lineup) => {
        let last, empty = false;
        return [...lineup.querySelectorAll('.u')].map((unit) => {
          const items = unit.querySelectorAll('.items .ti');
          if (!items.length) empty = true;
          else if (empty) throw Error('An equipped champion follows an empty one');
          const slot = unit.getBoundingClientRect();
          for (const icon of items) {
            const rect = icon.getBoundingClientRect();
            if (rect.left < slot.left || rect.right > slot.right) throw Error('An item extends outside its champion slot');
            if (last && rect.top < last.bottom && rect.left <= last.right) throw Error('Overlapping items');
            last = rect;
          }
          return items.length;
        });
      }));
      // Kobuko and Teemo have build items. Lulu and Ziggs have common items later in the source lineup.
      assert.deepEqual(groups[0].filter(Boolean), [3, 3, 3, 3]);
    }
    // Retry after an offline start, then let an old patch finish loading last.
    await row.locator('.fb').first().waitFor();
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    await page.route('**/data/*/tft-champion.json', async (route) => {
      const old = route.request().url().includes('/16.23.1/');
      if (old) await pending;
      await route.fulfill({ json: { data: { DA_Kobuko19: { name: old ? 'Old carry' : 'Current carry', image: { full: 'unit.png' } } } } });
    });
    await page.locator('.fresh button').click();
    const first = page.locator('.row .name').first();
    await first.filter({ hasText: 'Current carry' }).waitFor();
    const patch = page.getByLabel('Patch', { exact: true });
    const late = page.waitForRequest('**/16.23.1/data/*/tft-champion.json');
    await patch.selectOption('16.23');
    const request = await late;
    await patch.selectOption('16.24');
    await page.locator('.fresh').waitFor();
    release();
    await (await request.response()).finished();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.match(await first.innerText(), /Current carry/);
    const search = page.locator('.search input');
    await search.fill('Sona Rainbow');
    assert.equal(await page.locator('.row .main').count(), 1);
    await search.clear();
    await page.locator('.row .chev').first().click();
    // The star shares are those of the final boards, so the early boards draw none.
    const stars = async (title) => {
      const drawn = page.locator('.detail .tft-sect').filter({ has: page.getByRole('heading', { name: title }) }).locator('.boards .stars');
      await drawn.first().waitFor({ state: 'attached' });
      return (await drawn.allTextContents()).join('');
    };
    assert.match(await stars('Final boards'), /★★★/);
    assert.equal(await stars('Early and mid game'), '');
    console.log('early boards without stars passed');
    await page.getByRole('button', { name: 'Pin for my games' }).click();
    await search.fill('no matches');
    await page.getByRole('button', { name: 'Open comp' }).click();
    await page.locator('.row.open').waitFor();
    assert.equal(await search.inputValue(), '');
    for (const name of ['comps', 'units', 'items', 'traits', 'augments', 'trends']) {
      if (name !== 'comps') await open(name);
      await page.getByLabel('Rank bracket').selectOption('diamond');
      await page.waitForURL(/\/diamond(\/|$)/);
      await page.locator('.fresh').waitFor({ timeout: 5000 });
      if (name !== 'trends') {
        await page.getByLabel('Patch', { exact: true }).selectOption('16.23');
        await page.waitForURL(/\/16\.23\/diamond/);
        await page.locator('.fresh').waitFor({ timeout: 5000 });
      }
      console.log(`${name} passed`);
    }
    await page.goto(`${base}&tftoffline#/tft/tables`);
    await page.locator('.tb').first().waitFor();
    assert.equal(await page.locator('.tb').count(), 6);
    // Open a unit whose best items repeat in its builds before the set file has arrived.
    // Augments does not read that file, so the preview's calls can be held back from there.
    await open('augments');
    await page.evaluate(() => {
      const tauri = window.__TAURI_INTERNALS__;
      const invoke = tauri.invoke;
      const pending = new Promise((resolve) => { window.releaseSet = resolve; });
      tauri.invoke = async (cmd, args, options) => {
        if (cmd === 'tft_file' && args.path.endsWith('/set.json')) await pending;
        return invoke(cmd, args, options);
      };
    });
    await page.getByTitle('TFT units', { exact: true }).click();
    await page.getByRole('button', { name: 'DA_19_Ahri', exact: true }).click();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    // The app shows a page that fails while drawing as an error, not as a page error event.
    assert.deepEqual(await page.locator('.view .err').allInnerTexts(), []);
    assert.deepEqual(errors, []);
    const assistant = page.getByRole('region', { name: 'Item Assistant' });
    const offered = () => assistant.locator('option:not([value=""])').evaluateAll((options) => options.map((option) => option.value));
    assert.deepEqual(await offered(), ['DA_ArchangelsStaff', 'DA_BlueBuff', 'DA_JeweledGauntlet', 'DA_RabadonsDeathcap', 'DA_SpearOfShojin', 'DA_StrikersFlail']);
    await page.evaluate(() => window.releaseSet());
    await assistant.locator('.comp').first().waitFor();
    const completed = setSample.items.filter((item) => item.kind !== 'component').map((item) => item.item);
    assert.deepEqual((await offered()).sort(), completed.sort());
    console.log('unit before set data passed');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

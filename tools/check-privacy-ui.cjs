// Run with Vite on localhost:1431 and Playwright on NODE_PATH. No League client needed.
// SHOTS=<folder> also saves pictures in English and Simplified Chinese. All names are made up.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const shots = process.env.SHOTS;

const profile = {
  card: {
    summoner: { puuid: 'made-up', gameName: 'Test Summoner', tagLine: '0000', level: 30, icon: 1, summonerId: 1 },
    ranked: { solo: null, flex: null, seasonPeak: null, prevPeak: null, prevEnd: null, exact: false },
    games: 0, wins: 0, kills: 0, deaths: 0, assists: 0, recent: [], champ: null, topChamps: [], roles: [], tags: [], lastGame: null, smurf: false, fresh: false,
  },
  history: [], rankHistory: [], masteries: [], isMe: true, updatedAt: Date.now(), historySaved: false,
};

async function check(browser, lang) {
  const page = await browser.newPage({ viewport: { width: 1040, height: 680 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('https://**/*', (route) => route.abort());
  await page.goto(`http://localhost:1431/?standalone&noadmin&lang=${lang}#/settings`);
  await page.locator('#s-data').waitFor();
  // A saved profile until the backend is told to clear it.
  await page.evaluate((saved) => {
    const tauri = window.__TAURI_INTERNALS__;
    const invoke = tauri.invoke;
    window.calls = [];
    window.failClear = true;
    let cleared = false;
    tauri.invoke = async (cmd, args, options) => {
      window.calls.push(cmd);
      if (cmd === 'profile_saved') return cleared ? null : saved;
      if (cmd === 'clear_player_data') {
        if (window.failClear) throw 'could not delete the saved data';
        cleared = true;
        return null;
      }
      return invoke(cmd, args, options);
    };
  }, profile);
  const count = (cmd) => page.evaluate((c) => window.calls.filter((x) => x === c).length, cmd);
  const rail = (n) => page.locator('.rail .item').nth(n);
  const settings = () => page.locator('.rail .item').last().click();
  const shot = async (name) => shots && page.screenshot({ path: `${shots}/${name}-${lang === 'zh' ? 'zh-CN' : lang}.png` });

  await rail(0).click();
  await page.getByText('Test Summoner').first().waitFor();
  await settings();

  const section = page.locator('#s-data');
  const scroll = () => section.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await scroll();
  await shot('1-section');
  await section.locator('.btn.danger').click();
  assert.equal(await count('clear_player_data'), 0, 'the first press only asks');
  await section.locator('.btn.ghost').click();
  assert.equal(await section.locator('.btn.solid').count(), 0, 'Cancel puts it back');

  await section.locator('.btn.danger').click();
  await scroll();
  await shot('2-confirm');
  await section.locator('.btn.solid').click();
  await page.getByText('could not delete the saved data').waitFor();
  assert.equal(await section.getByRole('status').count(), 0, 'no success after an error');
  assert.equal(await section.locator('.btn.solid').count(), 1, 'still asking, to try again');

  await page.evaluate(() => (window.failClear = false));
  // The error notice is gone before the next picture.
  await page.getByText('could not delete the saved data').waitFor({ state: 'detached', timeout: 15000 });
  await section.locator('.btn.solid').click();
  await section.getByRole('status').waitFor();
  await scroll();
  await shot('3-cleared');

  const before = await count('profile_saved');
  await rail(0).click();
  await page.waitForFunction((n) => window.calls.filter((x) => x === 'profile_saved').length > n, before);
  assert.equal(await page.getByText('Test Summoner').count(), 0, 'nothing cleared is shown from memory');

  // The licence texts, a page of the app, and back.
  await settings();
  const open = page.getByRole('button', { name: lang === 'zh' ? '开源许可' : 'Licences' });
  await open.click();
  await page.locator('.view pre').filter({ hasText: 'Mattofessor: licences' }).waitFor();
  await shot('4-licences');
  await page.locator('.view .btn.ghost').click();
  await open.waitFor();

  assert.deepEqual(errors, []);
  await page.close();
  console.log(`${lang} passed`);
}

async function main() {
  // The headless shell only (no channel, no full browser).
  const browser = await chromium.launch();
  try {
    for (const lang of ['en', 'zh']) await check(browser, lang);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

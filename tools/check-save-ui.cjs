// Run with Vite on localhost:1431 and Playwright on NODE_PATH. No League client or API key needed.
// A board or a pin that could not be stored must never be reported as stored.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function check() {
  const browser = await chromium.launch();
  const failed = [];
  const step = async (name, run) => {
    const page = await browser.newPage({ viewport: { width: 1320, height: 900 } });
    page.setDefaultTimeout(5000);
    await page.route('https://**/*', (route) => route.abort());
    await page.addInitScript(() => {
      const { getItem, setItem } = Storage.prototype;
      const ours = (key) => /^tft-(boards|lists)-/.test(key);
      Storage.prototype.setItem = function (key, value) {
        if (window.failWrite && ours(key)) throw new Error('full');
        return setItem.call(this, key, value);
      };
      Storage.prototype.getItem = function (key) {
        if (ours(key) && getItem.call(sessionStorage, 'failRead')) throw new Error('unreadable');
        return getItem.call(this, key);
      };
    });
    try {
      await run(page);
      console.log(`${name} passed`);
    } catch (error) {
      failed.push(name);
      console.error(`${name} FAILED: ${error.message}`);
    } finally {
      await page.close();
    }
  };
  const base = 'http://localhost:1431/?standalone&noadmin&lang=en';
  const text = (page, words) => page.getByText(words, { exact: true }).first().waitFor();
  const failWrites = (page) => page.evaluate(() => {
    window.failWrite = true;
    // Every message stays, so each failure can be counted.
    window.failures = 0;
    new MutationObserver((list) => {
      for (const { addedNodes } of list) for (const node of addedNodes) if (node.textContent.includes("Couldn't save the change. Try again.")) window.failures++;
    }).observe(document.body, { childList: true, subtree: true });
  });
  const toasts = (page, count) => page.waitForFunction((n) => window.failures === n, count);
  const save = (page) => page.getByRole('button', { name: 'Save as new' }).click();
  const builder = async (page) => {
    await page.goto(`${base}#/tft/builder`);
    await page.locator('.pool .tile').first().click();
  };
  try {
    await step('board write failure', async (page) => {
      await builder(page);
      await save(page);
      await text(page, 'Board saved');
      await page.evaluate(() => (window.failWrite = true));
      const code = await page.getByLabel('Board code', { exact: true }).inputValue();
      await save(page);
      await text(page, "Couldn't save the board. It is still open here, try again.");
      assert.equal(await page.locator('.saved li').count(), 1);
      await page.getByRole('button', { name: 'Update' }).click();
      await page.getByText("Couldn't save the board.").nth(1).waitFor();
      assert.equal(await page.getByLabel('Board code', { exact: true }).inputValue(), code);
      await page.evaluate(() => (window.failWrite = false));
      await save(page);
      await page.locator('.saved li').nth(1).waitFor();
    });
    await step('board read failure', async (page) => {
      await builder(page);
      await save(page);
      await page.evaluate(() => sessionStorage.setItem('failRead', '1'));
      await page.reload();
      await text(page, "Saved boards couldn't be read.");
      await save(page);
      await text(page, "Couldn't save the board. It is still open here, try again.");
      await page.evaluate(() => sessionStorage.removeItem('failRead'));
      await save(page);
      await page.locator('.saved li').nth(1).waitFor();
    });
    await step('board rename and delete failure', async (page) => {
      await builder(page);
      await save(page);
      await page.locator('.saved li').waitFor();
      await failWrites(page);
      await page.locator('.saved').getByRole('button', { name: 'Rename' }).click();
      const box = page.locator('.saved input');
      await box.fill('My new name');
      await box.press('Enter');
      await toasts(page, 1);
      await page.locator('.saved .icon-btn').click();
      await toasts(page, 2);
      assert.equal(await box.inputValue(), 'My new name');
      await box.press('Escape');
      await page.locator('.saved').getByRole('button', { name: 'Delete' }).click();
      await page.locator('.saved .danger').click();
      await toasts(page, 3);
      assert.equal(await page.locator('.saved .danger').count(), 0);
      assert.equal(await page.locator('.saved li').count(), 1);
      await page.evaluate(() => (window.failWrite = false));
      await page.locator('.saved').getByRole('button', { name: 'Delete' }).click();
      await page.locator('.saved .danger').click();
      await text(page, 'No saved boards yet.');
    });
    await step('board delete cancel', async (page) => {
      await builder(page);
      await save(page);
      await page.locator('.saved').getByRole('button', { name: 'Delete' }).click();
      await page.locator('.saved').getByRole('button', { name: 'Cancel' }).click();
      assert.equal(await page.locator('.saved .danger').count(), 0);
      assert.equal(await page.locator('.saved li').count(), 1);
    });
    await step('list change failures', async (page) => {
      const button = (name) => page.getByRole('button', { name, exact: true }).first();
      await page.goto(`${base}#/tft/lists`);
      await button('New list').click();
      const namer = page.locator('.namer input');
      await namer.press('Enter');
      const code = await page.evaluate(async () => {
        let text = '';
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (x) => { text = x; } } });
        document.querySelector('.toolbar .grow + button').click();
        await new Promise((r) => setTimeout(r));
        return text;
      });
      await page.locator('.pool .chip').first().click();
      await page.locator('.tbtn').first().click();
      const inTiers = () => page.locator('.tier .chip').count();
      assert.equal(await inTiers(), 1);
      await failWrites(page);
      await page.locator('.tbtn').nth(1).click();
      await toasts(page, 1);
      assert.equal(await page.locator('.tier').first().locator('.chip').count(), 1);
      const note = page.locator('textarea');
      await note.fill('My note');
      await note.blur();
      await toasts(page, 2);
      assert.equal(await note.inputValue(), 'My note');
      const tier = page.locator('.tname').first();
      await tier.fill('Best');
      await tier.blur();
      await toasts(page, 3);
      assert.equal(await tier.inputValue(), 'Best');
      await button('Rename').click();
      await namer.fill('My list');
      await namer.press('Enter');
      await toasts(page, 4);
      await page.locator('.namer .primary').click();
      await toasts(page, 5);
      assert.equal(await namer.inputValue(), 'My list');
      await namer.press('Escape');
      await button('New list').click();
      await toasts(page, 6);
      assert.equal(await page.locator('.namer').count(), 0);
      const paste = page.locator('.import input');
      await paste.fill(code);
      await paste.press('Enter');
      await toasts(page, 7);
      assert.equal(await page.getByText(/^Imported/).count(), 0);
      assert.equal(await paste.inputValue(), code);
      await button('Delete').click();
      await page.locator('.toolbar .danger').click();
      await toasts(page, 8);
      assert.equal(await inTiers(), 1);
    });
    await step('list read failure', async (page) => {
      await page.goto(`${base}#/tft/lists`);
      await page.evaluate(() => sessionStorage.setItem('failRead', '1'));
      await page.reload();
      await text(page, "Saved lists couldn't be read.");
      assert.equal(await page.getByText('No lists yet').count(), 0);
    });
    await step('pin failure', async (page) => {
      await page.goto(`${base}#/tft/comps/16.24/all`);
      const failPins = (on) =>
        page.evaluate((fail) => {
          const tauri = window.__TAURI_INTERNALS__;
          window.realInvoke ??= tauri.invoke;
          tauri.invoke = async (cmd, ...rest) => {
            if (fail && cmd === 'tft_pin_set') throw 'attempt to write a readonly database';
            return window.realInvoke(cmd, ...rest);
          };
        }, on);
      const pin = () => page.getByRole('button', { name: 'Pin for my games' }).click();
      await page.locator('.row .chev').first().click();
      await failPins(true);
      await pin();
      await text(page, "Couldn't pin this comp. Try again.");
      assert.equal(await page.locator('.pinbar').count(), 0);
      await failPins(false);
      await pin();
      await page.locator('.pinbar').waitFor();
      await failPins(true);
      await page.locator('.detail').getByRole('button', { name: 'Unpin' }).click();
      await text(page, "Couldn't remove the pin. Try again.");
      await page.locator('.pinbar').getByRole('button', { name: 'Unpin' }).click();
      await page.getByText("Couldn't remove the pin. Try again.").nth(1).waitFor();
      assert.equal(await page.locator('.pinbar').count(), 1);
    });
  } finally {
    await browser.close();
  }
  assert.deepEqual(failed, []);
}

check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

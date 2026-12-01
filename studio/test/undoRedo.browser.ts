// Goal: Undo and Redo are in the title bar for a hand with no keyboard (issue 111): a client sees them, they are at least 44px
// on a touch screen, they stay on a phone screen beside the page switcher and Publish, and they are disabled while there is no
// step to take. With a mouse they are not shown: the keys do the same.
// Method: the real Studio fixture in a touch context (a tablet, then a phone) as Client, reading each button's box and state.
// Taking a step with them is checked in clientRole.browser.ts, with the edit and the source it reads back.
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';

const browser = await chromium.launch({
  executablePath:
    process.env['CHROME_PATH'] ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : chromium.executablePath()),
  headless: true,
});
const url = process.env['STUDIO_URL'] ?? 'http://localhost:4350/studio';
const context = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });
const page = await context.newPage();
page.setDefaultTimeout(20_000);
const errors: string[] = [];
page.on('pageerror', (error) => errors.push(error.message));
try {
  await page.goto(url);
  await saved(page);
  await page.getByLabel('Stacki account menu', { exact: true }).click();
  await page.getByRole('menuitemradio', { name: /Client/ }).click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  for (const button of [undo, redo]) {
    const box = await button.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, `a touch screen gets a 44px target: ${JSON.stringify(box)}`);
  }
  assert.equal(await undo.isDisabled(), true, 'nothing to undo yet');
  assert.equal(await redo.isDisabled(), true, 'nothing to redo yet');
  await page.setViewportSize({ width: 390, height: 844 });
  for (const button of [undo, redo]) {
    const box = await button.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390, 'both stay on a phone screen');
  }
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await desktop.goto(url);
  await saved(desktop);
  assert.equal(await desktop.getByRole('button', { name: 'Undo', exact: true }).count(), 0, 'a mouse user gets no Undo button');
  assert.equal(await desktop.getByRole('button', { name: 'Redo', exact: true }).count(), 0, 'a mouse user gets no Redo button');
  assert.deepEqual(errors, []);
  console.log('Undo and Redo: shown to a client, 44px on touch, on a phone screen, hidden with a mouse.');
} finally {
  await browser.close();
}
async function saved(on: Page) {
  await on.locator('.save-state').filter({ hasText: 'Saved' }).waitFor();
}

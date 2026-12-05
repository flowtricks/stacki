// Goal: the Style panel scrolls while a component canvas is open. The report: on a Lumos Card's own canvas (variants
// default, cover and stacked), with the Img inside the stacked frame's .card_visual selected, the Style panel did not
// scroll at all. Cause: the canvas's Frame settings popover is a `role="dialog"` that stays open as long as the canvas
// does, and the panel's scroll lock (usePopupOpen.ts) counted it as a popup over one of the panel's fields. Since
// f56343b28 the owner's rule is that Frame settings stand open only while a box (a frame's or a group's) or the canvas
// root is selected, never while the component inside a frame is, so the test checks both: the stacked frame selected,
// with Frame settings standing beside the panel (the lock this test is about), then the reported Img inside its Card,
// where Frame settings are not drawn.
//   node test/electron/app/stylePanelScroll.test.js
// Method: the built app (Playwright from studio/node_modules, mock keychain, temporary user data, hidden window,
// stand-in claude and codex commands, classic scrollbars so a bar can be dragged) on a temporary copy of Studio's Lumos
// fixture site, never a real project. Card defaults give every frame an image. Input is real: the wheel over the
// panel, the scrollbar dragged, keys. At the owner's window height and at a short one the test checks that the panel
// scrolls, that nothing lies over any Size control (elementFromPoint at its centre lands on the control) and that the
// panel's last control can be scrolled into view and pressed. Every wait is for a stated condition (waitFor.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor, waitForSteady } = require('../../helpers/waitFor.js');
const { linkPackages, missingRequirement } = require('../../helpers/canvasSelectionApp.js');
const { classicScrollbarArguments } = require('../../helpers/classicScrollbars.js');

const SITE = repoPath('studio/test/fixtures/site');
const CARD = 'src/components/item/Card.astro';
// The owner's window (1170 logical pixels tall), then one short enough that the Size section starts below the fold.
const HEIGHTS_PX = [1170, 760];
const WIDTH_PX = 1800;
// The dev server starts cold: 1800 polls of 50 ms and more per poll.
const START_POLLS_MAX = 1_800;
const WHEEL_PX = 400;
// A scroll to the end takes at most this many wheel turns; the panel is a few thousand pixels tall.
const WHEEL_TURNS_MAX = 40;
const SCROLLER = '.style-panel-host > .embed-editor_root';
// The site's own config less its sitemap integration: a site URL and the font are kept, since BaseHead reads both.
const ASTRO_CONFIG = `import { defineConfig, fontProviders } from 'astro/config';

export default defineConfig({
  site: 'https://example.com',
  fonts: [
    {
      name: 'Inter',
      cssVariable: '--font-inter',
      provider: fontProviders.local(),
      options: { variants: [{ weight: 400, style: 'normal', src: ['./src/assets/fonts/inter-regular.woff2'] }] },
    },
  ],
});
`;

function writeProject(root) {
  const project = path.join(root, 'site');
  fs.mkdirSync(project);
  for (const folder of ['src', 'public']) {
    fs.cpSync(path.join(SITE, folder), path.join(project, folder), { recursive: true });
  }
  fs.copyFileSync(path.join(SITE, 'tsconfig.json'), path.join(project, 'tsconfig.json'));
  // Studio's own packages stand in for the site's (no install, no network), so the site asks only for Astro: the
  // sitemap integration its own config adds is not among them.
  fs.writeFileSync(
    path.join(project, 'package.json'),
    `${JSON.stringify({ name: 'style-scroll-fixture', private: true, type: 'module', dependencies: { astro: '*' } }, undefined, 2)}\n`,
  );
  fs.writeFileSync(path.join(project, 'astro.config.mjs'), ASTRO_CONFIG);
  linkPackages(path.join(project, 'node_modules'));
  // Component defaults: every Card frame starts with an image, so the cover and stacked variants draw their .card_visual.
  fs.mkdirSync(path.join(project, '.stacki'));
  const defaults = { heading: 'Card heading', text: 'Card body.', buttonLabel: 'Open', image: '/og-image.jpg', imageAlt: 'Sample' };
  fs.writeFileSync(
    path.join(project, '.stacki/components.json'),
    `${JSON.stringify({ version: 1, components: { [CARD]: { props: defaults } } }, undefined, 2)}\n`,
  );
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  for (const name of ['claude', 'codex']) {
    fs.writeFileSync(path.join(bin, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  }
  return { project, bin };
}

async function launch(root) {
  const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));
  const { project, bin } = writeProject(root);
  const environment = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, ASTRO_TELEMETRY_DISABLED: '1' };
  // Deleted, not emptied: Electron runs as plain Node when the name is set at all.
  delete environment.ELECTRON_RUN_AS_NODE;
  return electron.launch({
    args: [
      '-r',
      repoPath('test/helpers/hiddenFlowPreload.js'),
      repoPath('dist/electron/main.js'),
      ...classicScrollbarArguments(),
      '--use-mock-keychain',
      `--user-data-dir=${path.join(root, 'user-data')}`,
      project,
    ],
    env: environment,
  });
}

// Open in canvas from the Components panel and select the stacked frame from the Navigator: Frame settings stand open.
async function selectStackedFrame(window) {
  const canvas = window.frameLocator('.preview-frame-wrap iframe').first();
  await canvas.locator('body').waitFor({ timeout: 90_000 });
  await window.locator('[data-rail-id="components"]').click();
  const options = window.locator('button[aria-label="Options for Card"]').first();
  await options.waitFor({ timeout: 60_000 });
  await options.click({ force: true });
  await window.getByRole('menuitem', { name: 'Open in canvas' }).click();
  await canvas.locator('stacki-frame[data-frame="variant=stacked"] .card_visual img').first().waitFor({ timeout: 90_000 });
  // The rail toggles its panel: open the Navigator only when it is not showing already.
  if ((await window.locator('[data-node-id]').count()) === 0) {
    await window.locator('[data-rail-id="navigator"]').click();
  }
  await window.locator('[data-node-id]', { hasText: /^variant: stacked$/ }).click();
  await window.locator('[data-right-tab="style"]').click();
  await waitFor({
    what: 'the Style panel shows the stacked frame',
    read: () => window.evaluate(() => document.querySelector('.embed-editor_element-id')?.textContent ?? ''),
    until: (text) => text.includes('variant=stacked'),
    pollCountMax: START_POLLS_MAX,
  });
  // The Frame settings popover stands open beside the panel: the case this test is about.
  assert.equal(await window.locator('.component-canvas-popup[role="dialog"]').count(), 1, 'Frame settings are open');
}

// Go inside the stacked frame's Card and select its Img from the Navigator: the reported selection.
async function selectStackedImage(window) {
  // The canvas page's Navigator: a row per frame holding its closed Card; the third Card is the stacked frame's.
  const stackedCard = window.locator('[data-node-id]', { hasText: /^Card$/ }).nth(2);
  await stackedCard.dblclick();
  // The title bar shows one way back, for the top of the stack: inside the Card its own back replaces Close Card canvas.
  await waitFor({
    what: 'inside the stacked Card',
    read: async () => `${await window.locator('.titlebar .comp-back').count()}|${await window.getByRole('button', { name: 'Close Card canvas' }).count()}`,
    until: (counts) => counts === '1|0',
  });
  await window.getByRole('button', { name: 'Expand all' }).click();
  await window
    .locator('.structure-node', { hasText: /^\s*Img\s*$/ })
    .first()
    .click();
  await window.locator('[data-right-tab="style"]').click();
  await waitFor({
    what: 'the Style panel shows the Img',
    read: () => window.evaluate(() => document.querySelector('.embed-editor_element-id')?.textContent ?? ''),
    until: (text) => text.includes('img'),
    pollCountMax: START_POLLS_MAX,
  });
  // The component inside a frame is selected, so Frame settings are not offered (frameSettingsShown).
  assert.equal(await window.locator('.component-canvas-popup[role="dialog"]').count(), 0, 'Frame settings are not drawn inside the Card');
}

// Runs in the app window: each Size control that misses its own centre, with what lies there instead.
function coveredSizeControls() {
  const block = [...document.querySelectorAll('.embed-editor_section-block')].find(
    (candidate) => candidate.querySelector('.embed-editor_section-title')?.textContent?.trim() === 'Size',
  );
  if (block === undefined) {
    return ['no Size section'];
  }
  const covered = [];
  for (const control of block.querySelectorAll('input, button')) {
    control.scrollIntoView({ block: 'center', behavior: 'instant' });
    const box = control.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) {
      continue;
    }
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    const own = hit !== null && (control.contains(hit) || hit.contains(control) || control.parentElement?.contains(hit) === true);
    if (!own) {
      covered.push(`${control.outerHTML.slice(0, 80)} under ${hit === null ? 'nothing' : `${hit.tagName}.${String(hit.className)}`}`);
    }
  }
  return covered;
}

async function scrollTop(window) {
  return window.locator(SCROLLER).evaluate((element) => element.scrollTop);
}

async function checkHeight(app, window, heightPx) {
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size.width, size.height), { width: WIDTH_PX, height: heightPx });
  const scroller = window.locator(SCROLLER);
  await waitForSteady({ what: `the panel at ${heightPx} px`, read: () => scroller.evaluate((element) => element.clientHeight), until: (value) => value > 0 });
  assert.equal(await window.locator('.style-panel-host.is-locked').count(), 0, 'the panel is unlocked, with or without Frame settings standing');
  const extent = await scroller.evaluate((element) => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }));
  assert.ok(extent.scrollHeight > extent.clientHeight, `the panel has more than fits (${JSON.stringify(extent)})`);
  await scroller.evaluate((element) => element.scrollTo({ top: 0, behavior: 'instant' }));

  // The wheel, over the panel.
  const box = await scroller.boundingBox();
  assert.ok(box !== null, 'the panel is on screen');
  await window.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await window.mouse.wheel(0, WHEEL_PX);
  const wheeled = await waitFor({ what: 'the wheel scrolls the panel', read: () => scrollTop(window), until: (top) => top > 0 });
  assert.ok(wheeled > 0, `the wheel scrolled the panel at ${heightPx} px`);

  // The scrollbar, dragged by its thumb at the panel's right edge (classic bars take width).
  await scroller.evaluate((element) => element.scrollTo({ top: 0, behavior: 'instant' }));
  const gutterPx = await scroller.evaluate((element) => element.offsetWidth - element.clientWidth);
  if (gutterPx > 0) {
    const thumbX = box.x + box.width - gutterPx / 2;
    await window.mouse.move(thumbX, box.y + 12);
    await window.mouse.down();
    await window.mouse.move(thumbX, box.y + 12 + Math.round(box.height / 4), { steps: 8 });
    await window.mouse.up();
    const dragged = await waitFor({ what: 'the scrollbar drag scrolls the panel', read: () => scrollTop(window), until: (top) => top > 0 });
    assert.ok(dragged > 0, `the scrollbar drag scrolled the panel at ${heightPx} px`);
  }

  // Nothing lies over a Size control.
  assert.deepEqual(await window.evaluate(coveredSizeControls), [], `every Size control is under the pointer at its centre (${heightPx} px)`);

  // The end is reachable by wheel alone, and the last control there can be pressed.
  await scroller.evaluate((element) => element.scrollTo({ top: 0, behavior: 'instant' }));
  await window.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  let turns = 0;
  while (turns < WHEEL_TURNS_MAX) {
    const before = await scrollTop(window);
    await window.mouse.wheel(0, WHEEL_PX);
    const after = await waitForSteady({ what: 'the wheel settles', read: () => scrollTop(window), until: () => true });
    if (after === before) {
      break;
    }
    turns += 1;
  }
  assert.ok(turns < WHEEL_TURNS_MAX, 'the wheel reached the end within its bound');
  const last = await scroller.evaluate((element) => {
    const controls = [...element.querySelectorAll('input, button')].filter((control) => control.getBoundingClientRect().height > 0);
    const control = controls.at(-1);
    if (control === undefined) {
      return { found: false, inside: false, hitOwn: false };
    }
    const panel = element.getBoundingClientRect();
    const rect = control.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return { found: true, inside: rect.bottom <= panel.bottom + 1, hitOwn: hit !== null && (control === hit || control.contains(hit)) };
  });
  assert.ok(last.found, 'the panel has controls');
  assert.ok(last.inside, `the last control is not clipped at the bottom (${heightPx} px)`);
  assert.ok(last.hitOwn, `nothing lies over the last control (${heightPx} px)`);
}

const missing = missingRequirement();

test('the Style panel scrolls on a component canvas', { skip: missing ?? false, timeout: 300_000 }, async (context) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-style-scroll-')));
  const app = await launch(root);
  context.after(async () => {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const window = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size.width, size.height), {
    width: WIDTH_PX,
    height: HEIGHTS_PX[0],
  });
  await selectStackedFrame(window);
  for (const heightPx of HEIGHTS_PX) {
    await context.test(`the stacked frame, Frame settings open, ${heightPx} px tall`, () => checkHeight(app, window, heightPx));
  }
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size.width, size.height), {
    width: WIDTH_PX,
    height: HEIGHTS_PX[0],
  });
  await selectStackedImage(window);
  for (const heightPx of HEIGHTS_PX) {
    await context.test(`the Img inside the stacked Card, ${heightPx} px tall`, () => checkHeight(app, window, heightPx));
  }
});

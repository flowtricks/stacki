// Goal: the preview restarts by itself after a change a running dev server never loads, and the person can always
// restart, stop and start it (docs/preview-restart.md). In the real app on a real Astro dev server:
//   1. the server status dot is hidden by default;
//   2. an astro.config edit restarts the preview once, with the quiet toast and the placeholder over the canvas, and it
//      comes back on the same page, at the same scroll, with the same selection, serving the new config;
//   3. a stand-in install (packages appearing in node_modules for a few seconds, then the lockfile and npm's marker)
//      restarts nothing until it has finished, then restarts once;
//   4. typing in a field holds a restart back; the field keeps its focus and its text;
//   5. past three automatic restarts in a minute, the next is offered ("Restart needed", one button) instead of made;
//   6. View › Restart Preview restarts it, whatever else is going on;
//   7. with "Show server status" on, the dot's menu stops the preview and starts it again;
//   8. with it off again, the dot shows itself when the server dies, and hides once it is back.
// Method: one launch of the built app on a temporary copy of test/fixtures/preview-restart (test/helpers/
// previewRestartApp.js). Real keyboard and mouse input for what a person does; files written to disk for what another
// tool does. Main's restart notices are recorded in the window as they arrive. Every wait is for a stated condition.
// STACKI_PREVIEW_RESTART_SHOTS=<folder> saves screenshots of the dot hidden and shown, its menu, the restart
// placeholder and the offer.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { missingRequirement, openPreviewRestartApp } = require('../../helpers/previewRestartApp.js');
const { waitFor, waitForSteady } = require('../../helpers/waitFor.js');

const skip = missingRequirement();
const SHOTS = process.env.STACKI_PREVIEW_RESTART_SHOTS;
const SCROLL_PX = 1_600;
let app;

const config = (redirects) => `import { defineConfig } from 'astro/config';\n\nexport default defineConfig({ redirects: ${JSON.stringify(redirects)} });\n`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function shot(name, take) {
  if (SHOTS === undefined) {
    return;
  }
  fs.mkdirSync(SHOTS, { recursive: true });
  await sleep(600); // Popups and toasts scale and fade in; the picture is of them at rest.
  await take(path.join(SHOTS, `${name}.png`));
}

async function clickMenuItem(label) {
  await app.app.evaluate(({ Menu }, wanted) => {
    const items = Menu.getApplicationMenu().items.flatMap((item) => item.submenu?.items ?? []);
    const item = items.find((each) => each.label === wanted);
    if (item === undefined) {
      throw new Error(`No menu item ${wanted}`);
    }
    item.click();
  }, label);
}

async function setServerStatusShown(shown) {
  await clickMenuItem('Settings…').catch(() => clickMenuItem('Settings'));
  const toggle = app.window.getByRole('switch', { name: 'Show server status' });
  await toggle.waitFor({ timeout: 30_000 });
  if ((await toggle.getAttribute('aria-checked')) !== String(shown)) {
    await toggle.click();
  }
  await waitFor({ what: 'the switch saved', read: () => toggle.getAttribute('aria-checked'), until: (value) => value === String(shown) });
  await app.window.keyboard.press('Escape');
  await waitFor({ what: 'Settings closed', read: () => toggle.count(), until: (count) => count === 0 });
}

const frameScroll = () => app.inFrame(() => window.scrollY).catch(() => -1);
const crumb = () => app.window.evaluate(() => document.querySelector('.crumbs .crumb.last')?.textContent ?? '');
const origin = async () => new URL(await app.address()).origin;

before(async () => {
  if (skip === undefined) {
    app = await openPreviewRestartApp();
  }
});

after(async () => {
  await app?.close();
});

test('the server status dot is hidden by default', { skip }, async () => {
  await sleep(500);
  assert.equal(await app.dot().count(), 0);
  await shot('dot-hidden', (file) => app.shotTitlebar(file));
});

test('an astro.config edit restarts the preview once, back on the same page, scroll and selection', { skip }, async () => {
  const { window } = app;
  const site = await origin();
  await window.locator('.titlebar .url').click();
  await window.keyboard.press('Meta+A');
  await window.keyboard.type(`${site}/about`);
  await window.keyboard.press('Enter');
  await waitFor({
    what: 'the about page',
    read: () => app.inFrame(() => document.getElementById('title')?.textContent ?? '').catch(() => ''),
    until: (text) => text === 'About',
    pollCountMax: app.START_POLLS_MAX,
  });
  await app.canvas().locator('#band-5 h2').click();
  const selected = await waitFor({ what: 'the heading selected', read: crumb, until: (text) => text === 'h2' });
  await app.inFrame((top) => window.scrollTo(0, top), SCROLL_PX);
  await waitFor({ what: 'the page scrolled', read: frameScroll, until: (top) => Math.abs(top - SCROLL_PX) <= 2 });
  await sleep(300); // The frame's scroll report reaches the app on its next frame.
  const before = await app.begunCount();

  app.writeFile('astro.config.mjs', config({ '/old': '/about' }));
  await waitFor({ what: 'the restart began', read: app.begunCount, until: (count) => count === before + 1, pollCountMax: app.RESTART_POLLS_MAX });
  const covered = await window.locator('.preview-frame-wrap .preview-cover, .preview-frame-wrap .ui-skeleton').count();
  const shown = await window.evaluate(
    () => [...document.querySelectorAll('.preview-frame-wrap iframe')].filter((frame) => getComputedStyle(frame).visibility !== 'hidden').length,
  );
  const toasts = await app.toastTexts();
  await shot('restarting-previous-page', (file) => app.shot(file));
  assert.equal(covered, 0, 'nothing covers the canvas while the server restarts: no skeleton, never a spinner');
  assert.equal(shown, 1, 'the page last drawn stays on show until the new one paints');
  assert.ok(
    toasts.some((text) => text.includes('Restarting the preview')),
    'the quiet toast',
  );
  await app.restartDone(before);

  await waitFor({
    what: 'the same page',
    read: () => app.inFrame(() => document.getElementById('title')?.textContent ?? '').catch(() => ''),
    until: (text) => text === 'About',
    pollCountMax: app.START_POLLS_MAX,
  });
  await waitFor({ what: 'the same scroll', read: frameScroll, until: (top) => Math.abs(top - SCROLL_PX) <= 2 });
  assert.match(await app.address(), /\/about$/);
  assert.equal(await crumb(), selected, 'the same selection');
  assert.equal(await window.locator('.preview-frame-wrap .preview-cover, .preview-frame-wrap .ui-skeleton').count(), 0, 'no placeholder after it either');
  const redirect = await fetch(`${await origin()}/old`, { redirect: 'manual' });
  assert.ok(redirect.status >= 300 && redirect.status < 400, `the new config is served (${redirect.status})`);
  await sleep(3_000);
  assert.equal(await app.begunCount(), before + 1, 'exactly one restart');
});

test('a stand-in install restarts nothing until it finishes, then restarts once', { skip }, async () => {
  const before = await app.begunCount();
  const modules = path.join(app.project, 'node_modules');
  for (let step = 0; step < 10; step++) {
    fs.mkdirSync(path.join(modules, `stand-in-${step}`));
    fs.writeFileSync(path.join(modules, `stand-in-${step}`, 'package.json'), JSON.stringify({ name: `stand-in-${step}`, version: '1.0.0' }));
    await sleep(400);
    assert.equal(await app.begunCount(), before, `no restart while the install runs (step ${step})`);
  }
  fs.writeFileSync(path.join(modules, '.package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/stand-in-0': {} } }));
  fs.writeFileSync(path.join(app.project, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/stand-in-0': {} } }));
  const finishedMs = Date.now();
  await waitFor({ what: 'the restart after the install', read: app.begunCount, until: (count) => count === before + 1, pollCountMax: app.RESTART_POLLS_MAX });
  const begun = (await app.restarts()).filter((notice) => notice.kind === 'begun').at(-1);
  assert.ok(begun.atMs >= finishedMs + 800, 'a debounce after the install’s last file');
  await app.restartDone(before);
  await sleep(3_000);
  assert.equal(await app.begunCount(), before + 1, 'one restart for the whole install');
});

test('typing in a field holds the restart back, and the field keeps its focus and text', { skip }, async () => {
  const { window } = app;
  // A minute after the restarts above, so the cap (three a minute) does not decide this one.
  await sleep(60_000);
  const before = await app.begunCount();
  const field = window.locator('.titlebar .url');
  await field.click();
  await window.keyboard.press('Meta+A');
  await window.keyboard.type('/', { delay: 20 });
  app.writeFile('astro.config.mjs', config({ '/old': '/about', '/typed': '/' }));
  let typed = '/';
  for (let key = 0; key < 14; key++) {
    await window.keyboard.type('a');
    typed += 'a';
    await sleep(350);
    assert.equal(await app.begunCount(), before, `no restart while typing (key ${key})`);
  }
  const lastKeyMs = Date.now();
  await waitFor({ what: 'the restart once typing stopped', read: app.begunCount, until: (count) => count === before + 1, pollCountMax: app.RESTART_POLLS_MAX });
  const begun = (await app.restarts()).filter((notice) => notice.kind === 'begun').at(-1);
  assert.ok(begun.atMs >= lastKeyMs + 1_000, 'after a pause in typing');
  await app.restartDone(before);
  assert.equal(await window.evaluate(() => document.activeElement?.classList.contains('url') ?? false), true, 'the field kept its focus');
  assert.equal(await field.inputValue(), typed, 'and its text');
  await window.keyboard.press('Escape');
});

test('past three automatic restarts in a minute, the next is offered instead of made', { skip }, async () => {
  const { window } = app;
  const offer = window.locator('.toast', { hasText: 'Restart needed' });
  let promptMs;
  for (let change = 0; change < 6 && promptMs === undefined; change++) {
    const before = await app.begunCount();
    app.writeFile('astro.config.mjs', config({ '/old': '/about', [`/loop-${change}`]: '/' }));
    const outcome = await waitFor({
      what: 'a restart or the offer',
      read: async () => ((await offer.count()) > 0 ? 'offer' : (await app.begunCount()) > before ? 'restart' : 'waiting'),
      until: (value) => value !== 'waiting',
      pollCountMax: app.RESTART_POLLS_MAX,
    });
    if (outcome === 'offer') {
      promptMs = Date.now();
    } else {
      await app.restartDone(before);
    }
  }
  assert.ok(promptMs !== undefined, 'the offer came');
  const recent = (await app.restarts()).filter((notice) => notice.kind === 'begun' && notice.atMs > promptMs - 60_000);
  assert.equal(recent.length, 3, 'three restarts in the minute before it');
  await shot('restart-needed-prompt', (file) => app.shot(file));
  const before = await app.begunCount();
  await offer.getByRole('button', { name: 'Restart preview' }).click();
  await waitFor({ what: 'the offered restart', read: app.begunCount, until: (count) => count === before + 1, pollCountMax: app.RESTART_POLLS_MAX });
  await app.restartDone(before);
  await waitFor({ what: 'the offer gone', read: () => offer.count(), until: (count) => count === 0 });
});

test('View › Restart Preview is always there and restarts the preview', { skip }, async () => {
  const before = await app.begunCount();
  await clickMenuItem('Restart Preview');
  await waitFor({ what: 'the restart from the menu', read: app.begunCount, until: (count) => count === before + 1, pollCountMax: app.RESTART_POLLS_MAX });
  await app.restartDone(before);
});

test('with the setting on, the dot stops the preview and starts it again', { skip }, async () => {
  const { window } = app;
  await setServerStatusShown(true);
  await app.dot().waitFor({ timeout: 10_000 });
  assert.equal(await app.dot().getAttribute('data-server-status'), 'running');
  await shot('dot-visible', (file) => app.shotTitlebar(file));
  const site = await origin();
  await app.dot().click();
  const menu = window.getByRole('menu');
  await menu.waitFor();
  await shot('dot-menu', (file) => app.shot(file));
  assert.equal(await menu.getByRole('menuitem', { name: 'Start preview', exact: true }).count(), 0, 'no Start while running');
  await menu.getByRole('menuitem', { name: 'Stop preview', exact: true }).click();
  await waitFor({ what: 'stopped', read: () => app.dot().getAttribute('data-server-status'), until: (value) => value === 'stopped-asked' });
  await waitFor({
    what: 'the server gone',
    read: () =>
      fetch(site).then(
        () => 'answers',
        () => 'gone',
      ),
    until: (value) => value === 'gone',
  });
  await app.dot().click();
  await shot('dot-menu-stopped', (file) => app.shot(file));
  const start = window.getByRole('menu').getByRole('menuitem', { name: 'Start preview', exact: true });
  // The menu holds still once open: a row that keeps moving cannot be pressed.
  await waitForSteady({ what: 'the menu at rest', read: async () => JSON.stringify(await start.boundingBox()), until: (box) => box !== 'null' });
  await start.click();
  await waitFor({
    what: 'running again',
    read: () => app.dot().getAttribute('data-server-status'),
    until: (value) => value === 'running',
    pollCountMax: app.START_POLLS_MAX,
  });
  await waitFor({
    what: 'the canvas page',
    read: () => app.inFrame(() => document.getElementById('title')?.textContent ?? '').catch(() => ''),
    until: (text) => text.length > 0,
    pollCountMax: app.START_POLLS_MAX,
  });
});

test('with the setting off, the dot shows itself when the server dies and hides once it is back', { skip }, async () => {
  await setServerStatusShown(false);
  await waitFor({ what: 'the dot hidden', read: () => app.dot().count(), until: (count) => count === 0 });
  const port = new URL(await app.address()).port;
  const listener = execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8' })
    .trim()
    .split('\n')[0];
  assert.match(listener, /^\d+$/, 'the fixture’s own dev server, started by this test’s app');
  process.kill(Number(listener), 'SIGKILL');
  await waitFor({ what: 'the dot shown', read: () => app.dot().count(), until: (count) => count === 1, pollCountMax: app.RESTART_POLLS_MAX });
  await shot('dot-after-crash', (file) => app.shotTitlebar(file));
  await waitFor({ what: 'the dot hidden again', read: () => app.dot().count(), until: (count) => count === 0, pollCountMax: app.START_POLLS_MAX });
});

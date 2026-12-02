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
// tool does. Main's restart notices and change reports are recorded in the window as they arrive. Every wait is for a
// stated condition: "nothing more happened" is shown with an ordering barrier (a later change main must report after
// any earlier one), and "a minute later" by moving the window's clock on, which the restart cap reads.
// STACKI_PREVIEW_RESTART_SHOTS=<folder> saves screenshots of the dot hidden and shown, its menu, the restart
// placeholder and the offer.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { missingRequirement, openPreviewRestartApp } = require('../../helpers/previewRestartApp.js');
const { MOTION_SETTLED_EXPRESSION, waitFor, waitForSteady } = require('../../helpers/waitFor.js');

const skip = missingRequirement();
const SHOTS = process.env.STACKI_PREVIEW_RESTART_SHOTS;
const SCROLL_PX = 1_600;
let app;

const config = (redirects) => `import { defineConfig } from 'astro/config';\n\nexport default defineConfig({ redirects: ${JSON.stringify(redirects)} });\n`;
// The restart scheduler's own times (src/features/preview/server/restartScheduler.ts, typingWatch.ts).
const SCHEDULE = { debounceMs: 1_000, holdPollMs: 1_000, autoRestartWindowMs: 60_000 };
// A bound on keys typed while the restart is held: at a key per few round trips, far past the seconds needed.
const TYPED_KEYS_MAX = 2_000;

async function shot(name, take) {
  if (SHOTS === undefined) {
    return;
  }
  fs.mkdirSync(SHOTS, { recursive: true });
  // Popups and toasts scale and fade in; the picture is of them at rest.
  await waitFor({ what: 'motion settled', read: () => app.window.evaluate(MOTION_SETTLED_EXPRESSION), until: (settled) => settled === true });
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

// After a restart: nothing that main reported later asks for another. Every report up to a barrier is in, and none of
// them is a trigger (a trigger is the only thing that restarts by itself), so no restart is pending.
async function assertNoTriggerSince(begunAtMs) {
  await app.barrier();
  const later = (await app.changes()).filter((report) => report.kind === 'trigger' && report.arrivedAtMs > begunAtMs);
  assert.deepEqual(later, [], 'no trigger after the restart began');
}
const lastBegun = async () => (await app.restarts()).filter((notice) => notice.kind === 'begun').at(-1);

before(async () => {
  if (skip === undefined) {
    app = await openPreviewRestartApp();
  }
});

after(async () => {
  await app?.close();
});

test('the server status dot is hidden by default', { skip }, async () => {
  await waitForSteady({ what: 'the titlebar at rest without the dot', read: () => app.dot().count(), until: (count) => count === 0 });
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
  // The frame's scroll report reaches the app on its next frame: the restart brings back the scroll last reported.
  await waitFor({ what: 'the scroll reported to the app', read: app.pageScrolls, until: (tops) => tops.length > 0 && Math.abs(tops.at(-1) - SCROLL_PX) <= 2 });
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
  await assertNoTriggerSince((await lastBegun()).atMs);
  assert.equal(await app.begunCount(), before + 1, 'exactly one restart');
});

test('a stand-in install restarts nothing until it finishes, then restarts once', { skip }, async () => {
  const before = await app.begunCount();
  const modules = path.join(app.project, 'node_modules');
  for (let step = 0; step < 10; step++) {
    const seen = (await app.changes()).length;
    fs.mkdirSync(path.join(modules, `stand-in-${step}`));
    fs.writeFileSync(path.join(modules, `stand-in-${step}`, 'package.json'), JSON.stringify({ name: `stand-in-${step}`, version: '1.0.0' }));
    // Each package is seen by the app as install activity before the next one lands.
    await waitFor({
      what: `install activity for step ${step}`,
      read: app.changes,
      until: (reports) => reports.slice(seen).some((report) => report.kind === 'activity'),
      pollCountMax: app.RESTART_POLLS_MAX,
    });
    assert.equal(await app.begunCount(), before, `no restart while the install runs (step ${step})`);
  }
  fs.writeFileSync(path.join(modules, '.package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/stand-in-0': {} } }));
  fs.writeFileSync(path.join(app.project, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/stand-in-0': {} } }));
  const finishedMs = await app.now();
  await waitFor({ what: 'the restart after the install', read: app.begunCount, until: (count) => count === before + 1, pollCountMax: app.RESTART_POLLS_MAX });
  const begun = await lastBegun();
  assert.ok(begun.atMs >= finishedMs + 800, 'a debounce after the install’s last file');
  await app.restartDone(before);
  await assertNoTriggerSince(begun.atMs);
  assert.equal(await app.begunCount(), before + 1, 'one restart for the whole install');
});

test('typing in a field holds the restart back, and the field keeps its focus and text', { skip }, async () => {
  const { window } = app;
  // The two automatic restarts above leave room under the cap (three a minute), so the cap does not decide this one.
  assert.ok((await app.begunCount()) <= 2, 'at most two restarts so far');
  const before = await app.begunCount();
  const field = window.locator('.titlebar .url');
  await field.click();
  await window.keyboard.press('Meta+A');
  await window.keyboard.type('/');
  const seen = (await app.changes()).length;
  app.writeFile('astro.config.mjs', config({ '/old': '/about', '/typed': '/' }));
  const trigger = await waitFor({
    what: 'the config edit reported',
    read: async () => (await app.changes()).slice(seen).find((report) => report.kind === 'trigger'),
    until: (report) => report !== undefined,
    pollCountMax: app.RESTART_POLLS_MAX,
  });
  // Typing goes on past the moment the restart fell due and through two of the scheduler's asks after it, each key
  // shown in the field before the next, so the restart is held while a person types, not merely delayed.
  const heldUntilMs = trigger.arrivedAtMs + SCHEDULE.debounceMs + 2 * SCHEDULE.holdPollMs;
  let typed = '/';
  for (let key = 0; key < TYPED_KEYS_MAX && (await app.now()) < heldUntilMs; key++) {
    await window.keyboard.type('a');
    typed += 'a';
    await waitFor({ what: `key ${key} in the field`, read: () => field.inputValue(), until: (value) => value === typed });
    assert.equal(await app.begunCount(), before, `no restart while typing (key ${key})`);
  }
  assert.ok((await app.now()) >= heldUntilMs, 'typing outlasted the restart’s due time');
  const lastKeyMs = await app.now();
  await waitFor({ what: 'the restart once typing stopped', read: app.begunCount, until: (count) => count === before + 1, pollCountMax: app.RESTART_POLLS_MAX });
  const begun = await lastBegun();
  assert.ok(begun.atMs >= lastKeyMs + 1_000, 'after a pause in typing');
  await app.restartDone(before);
  assert.equal(await window.evaluate(() => document.activeElement?.classList.contains('url') ?? false), true, 'the field kept its focus');
  assert.equal(await field.inputValue(), typed, 'and its text');
  await window.keyboard.press('Escape');
});

test('past three automatic restarts in a minute, the next is offered instead of made', { skip }, async () => {
  const { window } = app;
  const offer = window.locator('.toast', { hasText: 'Restart needed' });
  // A minute on, by the window's clock, which the cap reads: the restarts above fall out of its window, so the three
  // counted here are this test's own.
  await window.evaluate((shiftMs) => {
    const realNow = Date.now.bind(Date);
    Date.now = () => realNow() + shiftMs;
  }, SCHEDULE.autoRestartWindowMs);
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
      promptMs = await app.now();
    } else {
      await app.restartDone(before);
    }
  }
  assert.ok(promptMs !== undefined, 'the offer came');
  const recent = (await app.restarts()).filter((notice) => notice.kind === 'begun' && notice.atMs > promptMs - SCHEDULE.autoRestartWindowMs);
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

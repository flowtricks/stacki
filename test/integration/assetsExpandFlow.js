// Goal: in the real app, the Assets panel fills the editor and returns at the width it had, its All assets grid lists
// every asset of nested folders, searches across them, sorts and selects, a tile dragged from the flat grid inserts
// into the page, and a project past the grid's bound gets a toast saying so, live, when files arrive on disk.
//
// Method: a copy of the Studio fixture's site in a temporary directory (never the owner's projects) with nested asset
// folders added (public/images/team, src/assets/images, an equal name in two folders); the built app launched by
// Playwright with a mock keychain, a temporary user data directory, the real HOME, hidden windows
// (test/helpers/hiddenFlowPreload.js) and stand-in `claude` and `codex` commands first on PATH, so no real agent CLI
// runs. Every step reads the DOM; screenshots go to the directory named on the command line. Outside the gate (it
// starts the dev server): `node test/integration/assetsExpandFlow.js <screenshot directory>`.
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../helpers/sources.js');
const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));

const SHOTS = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'stacki-assets-expand'));
// The fixture's packages live only in the main checkout; they are copied (cloned), never changed.
const SITE = repoPath('studio/test/fixtures/site');
const SITE_PACKAGES = fs.existsSync(path.join(SITE, 'node_modules')) ? path.join(SITE, 'node_modules') : process.env.STACKI_FIXTURE_MODULES;
const WAIT_MS = 60_000;
const POLL_MS = 100;
const BULK_COUNT = 5001;

const PIXEL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

function writeFixture(project) {
  fs.mkdirSync(project, { recursive: true });
  fs.cpSync(path.join(SITE, 'src'), path.join(project, 'src'), { recursive: true });
  fs.cpSync(path.join(SITE, 'public'), path.join(project, 'public'), { recursive: true });
  for (const file of ['package.json', 'astro.config.mjs', 'tsconfig.json']) {
    fs.copyFileSync(path.join(SITE, file), path.join(project, file));
  }
  assert.ok(SITE_PACKAGES && fs.existsSync(SITE_PACKAGES), 'the fixture packages exist (set STACKI_FIXTURE_MODULES)');
  const cloned = childProcess.spawnSync('cp', ['-c', '-R', SITE_PACKAGES, path.join(project, 'node_modules')], { stdio: 'inherit' });
  assert.equal(cloned.status, 0, 'the fixture packages were cloned');
  // Nested asset folders, and one name in two of them.
  for (const rel of [
    'public/images/team/ana.png',
    'public/images/team/ben.png',
    'public/images/logo-mark.png',
    'src/assets/images/hero.png',
    'src/assets/images/logo-mark.png',
  ]) {
    fs.mkdirSync(path.dirname(path.join(project, rel)), { recursive: true });
    fs.writeFileSync(path.join(project, rel), PIXEL_PNG);
  }
}

// Stand-ins for the agent CLIs: present on PATH so nothing looks further, and doing nothing.
function standInCommands(root) {
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const name of ['claude', 'codex']) {
    fs.writeFileSync(path.join(bin, name), '#!/bin/sh\necho "stand-in 0.0.0"\nexit 0\n', { mode: 0o755 });
  }
  return bin;
}

function electronEnvironment(bin) {
  const environment = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}` };
  delete environment.ELECTRON_RUN_AS_NODE;
  return environment;
}

// A menu row by its exact words, whatever its role (a checked row is a menuitemradio).
function menuRow(window, label) {
  return window
    .locator('[role^="menuitem"]')
    .filter({ hasText: new RegExp(`^${label}$`) })
    .first();
}

// Boxes of the header's buttons, the switch and the search box inside one panel root, as the real layout draws them.
function measureHeader(window, rootSelector) {
  return window.evaluate((selector) => {
    const root = document.querySelector(selector);
    const box = (element) => {
      const rect = element?.getBoundingClientRect();
      return rect === undefined ? undefined : { top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height, start: rect.left, end: rect.right };
    };
    const header = root?.querySelector('.panel-header');
    const expand = root?.querySelector('.asset-panel-expand');
    const buttons = [...(header?.querySelectorAll('button.ghost') ?? [])].map(box);
    const toggle = root?.querySelector('.asset-search-row .asset-scope');
    const input = root?.querySelector('.asset-search-row input');
    return {
      expand: box(expand),
      expandLabel: expand?.getAttribute('aria-label') ?? '',
      expandPressed: expand?.getAttribute('aria-pressed') ?? '',
      headerButtons: buttons,
      moreMenus: root?.querySelectorAll('.asset-panel-more').length ?? -1,
      toggle: box(toggle),
      searchInput: box(input),
      toggleChecked: [...(toggle?.querySelectorAll('[role="radio"]') ?? [])].map(
        (radio) => `${radio.getAttribute('aria-label')}:${radio.getAttribute('aria-checked')}`,
      ),
      toggleBackground: toggle === null || toggle === undefined ? '' : getComputedStyle(toggle).backgroundColor,
      toggleBorder: toggle === null || toggle === undefined ? '' : getComputedStyle(toggle).borderTopWidth,
      expandBorder: expand === null || expand === undefined ? '' : getComputedStyle(expand).borderTopColor,
    };
  }, rootSelector);
}

function checkHeader(where, geometry, check) {
  const expand = geometry.expand;
  check(`${where}: the expand icon button exists`, expand !== undefined);
  check(`${where}: no "⋯" menu`, geometry.moreMenus === 0, String(geometry.moreMenus));
  if (expand === undefined || geometry.toggle === undefined || geometry.searchInput === undefined) {
    return;
  }
  for (const other of geometry.headerButtons) {
    check(`${where}: header icon buttons share one height`, Math.abs(other.height - expand.height) <= 0.5, `${other.height} vs ${expand.height}`);
    check(
      `${where}: header icon buttons share one row`,
      Math.abs(other.top - expand.top) <= 0.5 && Math.abs(other.bottom - expand.bottom) <= 0.5,
      `${other.top} vs ${expand.top}`,
    );
  }
  const upload = geometry.headerButtons.at(-2);
  check(
    `${where}: the expand icon follows upload at the end`,
    upload !== undefined && expand.start > upload.start && geometry.headerButtons.at(-1)?.start === expand.start,
  );
  check(
    `${where}: the switch is as tall as a header icon button`,
    Math.abs(geometry.toggle.height - expand.height) <= 0.5,
    `${geometry.toggle.height} vs ${expand.height}`,
  );
  check(
    `${where}: the switch shares the search row`,
    Math.abs((geometry.toggle.top + geometry.toggle.bottom) / 2 - (geometry.searchInput.top + geometry.searchInput.bottom) / 2) <= 0.5,
    JSON.stringify([geometry.toggle, geometry.searchInput]),
  );
  check(
    `${where}: the search box keeps the width beside the switch`,
    geometry.searchInput.end <= geometry.toggle.start + 0.5 || geometry.searchInput.start >= geometry.toggle.end - 0.5,
  );
  check(
    `${where}: no borders on the switch or the icon`,
    geometry.toggleBorder === '0px' && /rgba\(\d+, \d+, \d+, 0\)|transparent/.test(geometry.expandBorder),
    `${geometry.toggleBorder} ${geometry.expandBorder}`,
  );
}

async function waitFor(read, what, timeoutMs = WAIT_MS) {
  const started = Date.now();
  for (let attempt = 0; attempt < Math.ceil(timeoutMs / POLL_MS); attempt++) {
    const value = await read();
    if (value) {
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error(`Timed out after ${Date.now() - started} ms waiting for ${what}`);
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-assets-expand-')));
  const project = path.join(root, 'site');
  writeFixture(project);
  const bin = standInCommands(root);
  const app = await electron.launch({
    args: [
      '-r',
      repoPath('test/helpers/hiddenFlowPreload.js'),
      repoPath('dist/electron/main.js'),
      '--use-mock-keychain',
      `--user-data-dir=${path.join(root, 'user-data')}`,
      project,
    ],
    env: electronEnvironment(bin),
  });
  const results = {};
  const failures = [];
  const check = (what, condition, detail) => {
    if (!condition) {
      failures.push(`${what}${detail === undefined ? '' : `: ${detail}`}`);
    }
  };
  // The page's own capture: the window's capture of a hidden window shows only the canvas frame, not the panels.
  const shot = async (name) => {
    const page = await app.firstWindow();
    await page.screenshot({ path: path.join(SHOTS, name) });
  };
  try {
    const window = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
    await window.frameLocator('.preview-frame-wrap iframe').first().locator('body').waitFor({ timeout: WAIT_MS });
    const names = () => window.locator('.asset-tile .asset-name').allTextContents();
    const leftWidth = () => window.evaluate(() => document.querySelector('.panel.left')?.getBoundingClientRect().width ?? 0);

    // The side panel, By folder.
    await window.locator('[data-rail-id="assets"]').click();
    await window.locator('.asset-scope').waitFor({ timeout: WAIT_MS });
    await waitFor(async () => (await names()).length > 0, 'the folder view lists files');
    results.widthBefore = await leftWidth();
    await shot('01-panel-normal.png');

    // The header's own icon button and the compact switch, measured in Chromium: the expand icon is the same size
    // as its neighbours in one row, there is no "⋯" menu, and the switch is one icon-pair track in the search row.
    results.sideGeometry = await measureHeader(window, '.panel.left');
    checkHeader('side panel', results.sideGeometry, check);
    check(
      'the expand icon says what it does',
      results.sideGeometry.expandLabel === 'Expand to fill the editor' && results.sideGeometry.expandPressed === 'false',
    );

    // Fill the editor from the icon button: the left panel closes, the cover is the editor's width, tiles grow.
    await window.locator('.asset-panel-expand').click();
    await window.locator('.expanded-panel-cover').waitFor({ timeout: WAIT_MS });
    results.expanded = await window.evaluate(() => ({
      coverWidth: document.querySelector('.expanded-panel-cover')?.getBoundingClientRect().width ?? 0,
      leftPanel: document.querySelector('.panel.left') !== null,
      railLit: document.querySelector('[data-rail-id="assets"]')?.className ?? '',
      tileWidth: document.querySelector('.asset-items-grid .asset-tile')?.getBoundingClientRect().width ?? 0,
    }));
    check('the cover is wider than the side panel', results.expanded.coverWidth > results.widthBefore * 2, JSON.stringify(results.expanded));
    check('the left panel closed', results.expanded.leftPanel === false);
    check('expanded tiles are at least 128px', results.expanded.tileWidth >= 128, String(results.expanded.tileWidth));
    results.expandedGeometry = await measureHeader(window, '.expanded-panel-cover');
    checkHeader('expanded editor', results.expandedGeometry, check);
    check(
      'the return icon says what it does',
      results.expandedGeometry.expandLabel === 'Return to the side panel' && results.expandedGeometry.expandPressed === 'true',
    );
    await shot('02-panel-expanded.png');

    // Another rail tab gets its own layout: the CMS list in the left panel, and no Assets cover over the editor. The
    // expansion is the Assets panel's, so opening Assets again finds it filling the editor.
    await window.locator('[data-rail-id="cms"]').click();
    await window.locator('.panel.left').waitFor({ timeout: WAIT_MS });
    results.otherTab = await window.evaluate(() => ({
      cover: document.querySelectorAll('.expanded-panel-cover').length,
      leftAssets: document.querySelector('.panel.left .asset-scope') !== null,
    }));
    check('the CMS tab leaves no Assets cover', results.otherTab.cover === 0, JSON.stringify(results.otherTab));
    check('the left panel shows the CMS, not Assets', results.otherTab.leftAssets === false);
    await shot('02b-cms-after-expanded-assets.png');
    await window.locator('[data-rail-id="assets"]').click();
    await window.locator('.expanded-panel-cover').waitFor({ timeout: WAIT_MS });
    check('Assets returns expanded', (await window.locator('.panel.left').count()) === 0);

    // Escape returns it, at the width the left panel had.
    await window.locator('.expanded-panel-cover .asset-tile').first().focus();
    await window.keyboard.press('Escape');
    await window.locator('.panel.left .asset-scope').waitFor({ timeout: WAIT_MS });
    results.widthAfter = await leftWidth();
    check('the side panel width is restored', results.widthAfter === results.widthBefore, `${results.widthBefore} -> ${results.widthAfter}`);
    check('no cover is left', (await window.locator('.expanded-panel-cover').count()) === 0);

    // All assets in the side panel: every nested file, equal names told apart.
    await window.locator('.asset-scope button[aria-label="All assets"]').click();
    await waitFor(async () => (await names()).includes('ana.png'), 'the flat grid lists a nested file');
    const flatNames = await names();
    results.flatCount = flatNames.length;
    check('both logo-mark.png files are listed', flatNames.filter((name) => name === 'logo-mark.png').length === 2, flatNames.join());
    check('no folder rows in the flat grid', (await window.locator('.asset-folder').count()) === 0);
    await shot('03-flat-grid.png');

    // Search across folders, by folder name.
    await window.locator('.panel.left input[placeholder="Search assets"]').fill('team');
    await waitFor(async () => (await names()).join() === 'ana.png,ben.png' || (await names()).join() === 'ben.png,ana.png', 'the search finds the team folder');
    await window.locator('.panel.left input[placeholder="Search assets"]').fill('');

    // Sort by folder.
    await window.locator('.asset-footer-sort').click();
    await menuRow(window, 'Folder').click();
    results.sortLabel = await window.locator('.asset-footer-sort-label').textContent();
    check('the Folder sort is chosen', results.sortLabel === 'Folder', results.sortLabel);

    // Select: Space on a tile starts a selection with it.
    await window.locator('.asset-tile').first().focus();
    await window.keyboard.press(' ');
    results.selected = await window.locator('.asset-selectable.selected').count();
    check('Space selected a tile', results.selected === 1, String(results.selected));
    await window
      .getByRole('button', { name: /^(Cancel|Done)$/ })
      .first()
      .click()
      .catch(() => undefined);
    await window.keyboard.press('Escape');

    // A tile dragged from the flat grid carries its path the same way a folder view tile does, so every place that
    // takes a dragged asset (an image field, the AI composer) takes it. The page canvas itself takes elements,
    // components and Navigator rows, not assets, in this build, so no drop onto the page is checked here.
    results.dragPayload = await window.evaluate(() => {
      const tile = [...document.querySelectorAll('.asset-tile')].find((candidate) => candidate.querySelector('.asset-name')?.textContent === 'hero.png');
      const transfer = new DataTransfer();
      tile?.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }));
      return transfer.getData('avb/asset');
    });
    check('a flat tile drags its path', results.dragPayload === 'src/assets/images/hero.png', results.dragPayload);

    // Fill the editor again, flat, with the sort menu open.
    await window.locator('.asset-panel-expand').click();
    await window.locator('.expanded-panel-cover .asset-footer-sort').click();
    await menuRow(window, 'Type').waitFor({ timeout: WAIT_MS });
    await new Promise((resolve) => setTimeout(resolve, 400)); // The menu's fade-in.
    await shot('04-flat-expanded-sort-menu.png');
    await window.keyboard.press('Escape');

    // The bound, live: 5,001 more files arrive on disk; the grid lists 5,000 and a toast says so.
    const bulk = path.join(project, 'public/bulk');
    fs.mkdirSync(bulk, { recursive: true });
    for (let index = 0; index < BULK_COUNT; index++) {
      fs.writeFileSync(path.join(bulk, `b${index}.png`), PIXEL_PNG);
    }
    results.toast = await waitFor(
      () =>
        window.evaluate(
          () =>
            [...document.querySelectorAll('[role="status"], [role="alert"], .toast, .notice-toast')]
              .map((node) => node.textContent)
              .find((text) => /Showing the first 5,000/.test(text ?? '')) ?? '',
        ),
      'the truncation toast',
    ).catch(() => '');
    check('a toast says the grid is cut', /Showing the first 5,000 of/.test(results.toast), results.toast);
    results.setSize = await window.evaluate(() => document.querySelector('.asset-tile')?.getAttribute('aria-setsize'));
    check('the grid lists 5,000', results.setSize === '5000', results.setSize);
    await shot('05-truncation-toast.png');

    // Narrow window: return to the side panel and shrink the window.
    await window.locator('.asset-panel-expand').click();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1024, 700));
    await new Promise((resolve) => setTimeout(resolve, 600));
    results.narrowOverflow = await window.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    check('no sideways scroll at a narrow width', results.narrowOverflow === false);
    results.narrowPanel = await window.evaluate(() => ({
      panel: document.querySelector('.panel.left')?.getBoundingClientRect().width ?? 0,
      columns: getComputedStyle(document.querySelector('.asset-items-window') ?? document.body).gridTemplateColumns,
    }));
    // The window's own capture of a hidden window just resized returns only the canvas frame; the page's is whole.
    await window.screenshot({ path: path.join(SHOTS, '06-narrow.png') });
  } catch (error) {
    failures.push(String(error && error.stack ? error.stack : error));
    await shot('error.png').catch(() => undefined);
  } finally {
    await app.close().catch(() => undefined);
    fs.rmSync(root, { recursive: true, force: true });
  }
  console.log(`RESULT ${JSON.stringify(results, undefined, 2)}`);
  console.log(`Screenshots: ${SHOTS}`);
  console.log(failures.length === 0 ? 'PASS the Assets panel fills the editor and lists every asset' : `FAIL\n${failures.join('\n')}`);
  process.exitCode = failures.length === 0 ? 0 : 1;
})();

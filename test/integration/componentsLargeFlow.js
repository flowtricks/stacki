// Goal: in the real app, the Components panel opens and works on a project far past the old limit (issue 152: more than
// about 220 components failed with "Role listeners are bounded"): every component is reachable by scrolling, search
// finds one past the first batch, and the panel shows no error. Screenshots go to the directory named on the command line.
//
// Method: a throwaway project generated in a temporary directory (the Studio fixture's site plus COMPONENTS generated
// components, never the owner's projects); the built app launched by Playwright with a mock keychain, a temporary user
// data directory and hidden windows (test/helpers/hiddenFlowPreload.js). Outside the gate (it starts the dev server):
// `node test/integration/componentsLargeFlow.js <screenshot directory>`.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../helpers/sources.js');
const { waitFor: pollWait } = require('../helpers/waitFor.js');
const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));

const SHOTS = path.resolve(process.argv[2] ?? path.join(fs.realpathSync.native(os.tmpdir()), 'stacki-components-large'));
const SITE = repoPath('studio/test/fixtures/site');
const SITE_PACKAGES = fs.existsSync(path.join(SITE, 'node_modules')) ? path.join(SITE, 'node_modules') : process.env.STACKI_FIXTURE_MODULES;
const COMPONENTS = Number(process.env.COMPONENTS ?? 1500);
const WAIT_MS = 90_000;

function writeFixture(project) {
  fs.mkdirSync(project, { recursive: true });
  fs.cpSync(path.join(SITE, 'src'), path.join(project, 'src'), { recursive: true });
  fs.cpSync(path.join(SITE, 'public'), path.join(project, 'public'), { recursive: true });
  for (const file of ['package.json', 'astro.config.mjs', 'tsconfig.json']) {
    fs.copyFileSync(path.join(SITE, file), path.join(project, file));
  }
  assert.ok(SITE_PACKAGES && fs.existsSync(SITE_PACKAGES), 'the fixture packages exist (set STACKI_FIXTURE_MODULES)');
  // A link, not a copy: the packages are read, never changed.
  fs.symlinkSync(SITE_PACKAGES, path.join(project, 'node_modules'));
  for (let at = 0; at < COMPONENTS; at += 1) {
    const folder = path.join(project, 'src/components/generated', `group${at % 60}`);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, `Generated${at}.astro`), `---\n---\n<section class="generated-${at}"><h2>Generated ${at}</h2></section>\n`);
  }
}

function standInCommands(root) {
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const name of ['claude', 'codex']) {
    fs.writeFileSync(path.join(bin, name), '#!/bin/sh\necho "stand-in 0.0.0"\nexit 0\n', { mode: 0o755 });
  }
  return bin;
}

// Polls the page until `read` is truthy (test/helpers/waitFor.js: a stated poll count, never a fixed pause).
const waitFor = (read, what) => pollWait({ what, read, until: Boolean, pollIntervalMs: 100, pollCountMax: 900 });

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-components-large-')));
  const project = path.join(root, 'site');
  writeFixture(project);
  const environment = { ...process.env, PATH: `${standInCommands(root)}${path.delimiter}${process.env.PATH ?? ''}` };
  delete environment.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    args: [
      '-r',
      repoPath('test/helpers/hiddenFlowPreload.js'),
      repoPath('dist/electron/main.js'),
      '--use-mock-keychain',
      `--user-data-dir=${path.join(root, 'user-data')}`,
      project,
    ],
    env: environment,
  });
  const failures = [];
  const check = (what, condition, detail) => {
    if (!condition) {
      failures.push(`${what}${detail === undefined ? '' : `: ${detail}`}`);
    }
  };
  try {
    const window = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
    await window.frameLocator('.preview-frame-wrap iframe').first().locator('body').waitFor({ timeout: WAIT_MS });
    await window.locator('[data-rail-id="components"]').click();
    await window.locator('.palette-item').first().waitFor({ timeout: WAIT_MS });
    const drawn = () => window.locator('.palette-item').count();
    const first = await drawn();
    check('the first batch is drawn, not every row', first > 0 && first < COMPONENTS, String(first));
    check('no error panel', (await window.getByText('This panel hit an error').count()) === 0);
    await window.screenshot({ path: path.join(SHOTS, '01-components-first-batch.png') });
    // Scroll to the end until every generated component is drawn.
    await waitFor(async () => {
      await window.evaluate(() => {
        const body = document.querySelector('.panel.left .panel-body');
        body?.scrollTo(0, body.scrollHeight);
      });
      return (
        (await window
          .locator('.palette-item')
          .filter({ hasText: `Generated${COMPONENTS - 1}` })
          .count()) > 0
      );
    }, 'the last component to be drawn by scrolling');
    await waitFor(async () => (await drawn()) >= COMPONENTS, 'every component to be drawn');
    await window.screenshot({ path: path.join(SHOTS, '02-components-scrolled-to-end.png') });
    // Search covers the whole list, not the drawn slice.
    await window.locator('.panel.left .panel-search input, .panel.left input[type="search"], .panel.left input').first().fill('Generated7');
    await waitFor(async () => (await window.locator('.palette-item').filter({ hasText: 'Generated7' }).count()) > 0, 'a search result');
    await window
      .locator('.panel.left input')
      .first()
      .fill(`Generated${COMPONENTS - 2}`);
    await waitFor(
      async () =>
        (await window
          .locator('.palette-item')
          .filter({ hasText: `Generated${COMPONENTS - 2}` })
          .count()) > 0,
      'a late component by search',
    );
    await window.screenshot({ path: path.join(SHOTS, '03-search-late-component.png') });
    check('no error panel after search', (await window.getByText('This panel hit an error').count()) === 0);
  } finally {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
  assert.deepEqual(failures, [], failures.join('\n'));
  console.log('componentsLargeFlow: ok');
})();

// Goal: in the real app, a loop whose callback declares names before its markup shows a Code row in the Navigator;
// a click on it selects that code, the Settings tab shows it highlighted with what it declares, Edit code opens the
// Code panel on exactly those lines, and the canvas still selects the loop's markup afterwards. A function the
// template calls after a condition is a Code block: its own Code row, then the markup it returns, which a click on
// the canvas selects (row and Code panel line) without writing anything. Screenshots of the selected rows are kept
// for review (their absolute paths are printed).
//   node test/electron/app/templateCodeNavigator.test.js     (STACKI_TEMPLATE_CODE_SHOT=<file.png> names the shot)
// Method: one launch of the built app (Playwright from studio/node_modules, mock keychain, temporary user data, hidden
// window, stand-in claude and codex commands on PATH) on a temporary copy of test/fixtures/template-code that borrows
// Studio's Astro, the way canvasSelectionApp.js opens its fixture. Real mouse input; every wait is for a stated state.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor } = require('../../helpers/waitFor.js');

const FIXTURE = repoPath('test/fixtures/template-code');
const WINDOW_PX = { width: 1600, height: 1000 };
const START_POLLS_MAX = 1_800;
const DECLARED = 'const label: string = faq.title.toUpperCase();\nconst href = `/faq/${faq.slug}`;';

function missingRequirement() {
  if (process.platform !== 'darwin') {
    return 'real pointer input in a hidden window runs on macOS only (docs/release-runbook.md)';
  }
  for (const dependency of ['studio/node_modules/playwright', 'studio/node_modules/astro']) {
    if (!fs.existsSync(repoPath(dependency))) {
      return `${dependency} is not installed (npm --prefix studio ci)`;
    }
  }
  return undefined;
}

// The fixture, with Studio's packages linked into a node_modules of its own and stand-in AI commands beside it.
function writeProject(root) {
  const project = path.join(root, 'site');
  fs.cpSync(FIXTURE, project, { recursive: true });
  const modules = path.join(project, 'node_modules');
  fs.mkdirSync(modules);
  const source = repoPath('studio/node_modules');
  for (const name of fs.readdirSync(source)) {
    if (!name.startsWith('.') || name === '.bin') {
      fs.symlinkSync(path.join(source, name), path.join(modules, name));
    }
  }
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  for (const name of ['claude', 'codex']) {
    fs.writeFileSync(path.join(bin, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  }
  return { project, bin };
}

const missing = missingRequirement();

test('the Navigator Code row selects a loop’s code in the real app', { skip: missing ?? false, timeout: 240_000 }, async (context) => {
  const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-template-code-')));
  const { project, bin } = writeProject(root);
  const environment = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, ASTRO_TELEMETRY_DISABLED: '1' };
  // Deleted, not emptied: Electron runs as plain Node when the name is set at all.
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
  context.after(async () => {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const window = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size.width, size.height), WINDOW_PX);
  const canvas = window.frameLocator('.preview-frame-wrap iframe').first();
  await canvas.locator('.faq-link').first().waitFor({ timeout: 120_000, state: 'visible' });

  // Every loop open, then the Code row: the first row inside the declaring loop, naming what it declares.
  const navigator = window
    .locator('.structure-panel, .panel-section')
    .filter({ has: window.locator('.structure-node') })
    .first();
  await waitFor({
    what: 'the Navigator draws the page',
    read: () => window.locator('.structure-node').count(),
    until: (count) => count > 3,
    pollCountMax: START_POLLS_MAX,
  });
  await window.locator('button[aria-label="Expand all"], button[data-tooltip="Expand all"]').first().click();
  const rows = window.locator('.structure-node.is-code');
  await waitFor({ what: 'two Code rows', read: () => rows.count(), until: (count) => count === 2 });
  const row = rows.first();
  assert.equal(await row.locator('.label').textContent(), 'Code');
  assert.equal(await row.locator('.prop-preview').textContent(), 'label: string, href');
  assert.equal(await row.locator('.template-code-type').textContent(), ': string');
  assert.equal(await row.getAttribute('data-tooltip'), 'Code that runs before this loop’s items are drawn');
  // The function after `render &&` is a Code block whose first row is its code.
  assert.equal(await navigator.locator('.structure-node .label', { hasText: 'Code block' }).count(), 1);
  // Found by what it names: reopening the Navigator later folds the loops, which changes the rows' order.
  const functionRow = rows.filter({ has: window.locator('.prop-preview', { hasText: /^count$/ }) });
  assert.equal(await functionRow.locator('.prop-preview').textContent(), 'count');
  assert.equal(await functionRow.getAttribute('data-tooltip'), 'Code that runs before this markup is drawn');

  await row.click();
  await waitFor({ what: 'the Code row is selected', read: () => row.getAttribute('class'), until: (name) => / selected/.test(name ?? '') });
  await window.locator('.right-tabs button', { hasText: 'Settings' }).first().click();
  const panel = window.locator('.template-code-panel');
  await panel.waitFor({ state: 'visible' });
  assert.equal(await panel.locator('.template-code-names code').textContent(), 'label: string, href');
  assert.equal(await panel.locator('pre.code-block').textContent(), DECLARED);
  // Highlighted: the shared CodeBlock colours its tokens.
  assert.ok((await panel.locator('pre.code-block .code-token').count()) > 0, 'the code is syntax highlighted');

  const shot = process.env.STACKI_TEMPLATE_CODE_SHOT ?? path.join(os.tmpdir(), 'stacki-template-code-row.png');
  await window.screenshot({ path: shot });
  context.diagnostic(`screenshot: ${shot}`);

  // Edit code: the Code panel, on the declarations' lines of the file.
  await panel.locator('button.primary').click();
  const lines = window.locator('.code-panel-lines');
  await lines.waitFor({ state: 'visible' });
  const source = fs.readFileSync(path.join(project, 'src/pages/index.astro'), 'utf8');
  const first = source.slice(0, source.indexOf('const label')).split('\n').length;
  assert.equal(await lines.textContent(), `L${first}–${first + 1}`);
  const codeShot = shot.replace(/\.png$/, '-code-panel.png');
  await window.screenshot({ path: codeShot });
  context.diagnostic(`screenshot: ${codeShot}`);

  // The canvas still selects the loop's markup: a click on the link moves the Code panel to the link's line.
  const linkLine = source.slice(0, source.indexOf('<a class="faq-link"')).split('\n').length;
  await canvas.locator('.faq-link').first().click();
  await waitFor({ what: 'the Code panel shows the link', read: () => lines.textContent(), until: (label) => label === `L${linkLine}` });
  assert.equal(fs.readFileSync(path.join(project, 'src/pages/index.astro'), 'utf8'), source, 'selecting writes nothing');

  // The markup the function returns is the page's: a canvas click selects its row and its line.
  const countLine = source.slice(0, source.indexOf('<p class="count"')).split('\n').length;
  await canvas.locator('.count').first().click();
  await waitFor({ what: 'the Code panel shows the count', read: () => lines.textContent(), until: (label) => label === `L${countLine}` });
  // Back to the Navigator, which Edit code had swapped for the Code panel.
  await window.locator('[data-rail-id="navigator"]').first().click();
  const selectedRow = window.locator('.structure-node.selected');
  await waitFor({
    what: 'the count’s row is selected',
    read: () => selectedRow.locator('.label').first().textContent(),
    until: (label) => /\.count$/.test(label ?? ''),
  });
  const countShot = shot.replace(/\.png$/, '-function-markup.png');
  await window.screenshot({ path: countShot });
  context.diagnostic(`screenshot: ${countShot}`);
  // Its Code row selects the function's code: the Settings tab shows it, the Code panel its line.
  await functionRow.click();
  await waitFor({ what: 'the function’s Code row is selected', read: () => functionRow.getAttribute('class'), until: (name) => / selected/.test(name ?? '') });
  await window.locator('.right-tabs button', { hasText: 'Settings' }).first().click();
  await panel.waitFor({ state: 'visible' });
  assert.equal(await panel.locator('pre.code-block').textContent(), 'const count = faqs.length;');
  assert.equal(await panel.locator('.template-code-names code').textContent(), 'count');
  const functionShot = shot.replace(/\.png$/, '-function-code.png');
  await window.screenshot({ path: functionShot });
  context.diagnostic(`screenshot: ${functionShot}`);
  assert.equal(fs.readFileSync(path.join(project, 'src/pages/index.astro'), 'utf8'), source, 'selecting writes nothing');
});

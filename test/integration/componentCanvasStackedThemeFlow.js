// Goal: the owner's two reports on the component canvas, in the running app. (1) With the canvas root (<html>)
// selected, Layout said Stacked while each variant's frames sat side by side, and choosing Stacked changed nothing. The
// root's Layout now lays out the whole canvas: it says Mixed until a choice is made, and Stacked, Side by side and Wrap
// each reach the top level and every group; the choice survives closing and reopening the canvas and reloading the
// app, and a group arranged on its own still changes only itself. (2) With theme-dark on the canvas root, frames of a
// component that sat in a light section on its page were still drawn light. The root's class now re-themes them, and
// with the class removed they go back to the section's theme, as on the page.
//
// Method: a copy of the Studio fixture's Lumos site in a temporary directory, never the owner's projects, whose home
// page gets a Button in a light section; its canvas settings are the owner's shape (Button split by variant and
// emphasis: nine frames in five variant groups; theme-dark on every canvas root). The built app is launched by
// Playwright with a mock keychain, a temporary user data directory, hidden windows (test/helpers/hiddenFlowPreload.js)
// and stand-in `claude` and `codex` commands first on PATH, and closed at the end. The canvas is opened with that
// Button selected, so its section's values are carried. Every check is collected rather than thrown, so a run against
// a build without the fixes still takes every screenshot. Outside the gate (it starts the dev server):
// `node test/integration/componentCanvasStackedThemeFlow.js <screenshot directory>`.
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../helpers/sources.js');
const { waitFor: waitForState } = require('../helpers/waitFor.js');
const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));

const SHOTS = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'stacki-canvas-stacked-theme'));
const SITE = repoPath('studio/test/fixtures/site');
const WAIT_MS = 60_000;
const POLLS_MAX = 200;
const BUTTON = 'src/components/Button.astro';
const GROUPS_SEVERAL = ['variant: main', 'variant: play', 'variant: close', 'variant: arrow'];
const WHITE = 'rgb(255, 255, 255)';

function writeFixture(root) {
  const project = path.join(root, 'site');
  fs.mkdirSync(project, { recursive: true });
  fs.cpSync(path.join(SITE, 'src'), path.join(project, 'src'), { recursive: true });
  fs.cpSync(path.join(SITE, 'public'), path.join(project, 'public'), { recursive: true });
  for (const file of ['package.json', 'astro.config.mjs', 'tsconfig.json']) {
    fs.copyFileSync(path.join(SITE, file), path.join(project, file));
  }
  const cloned = childProcess.spawnSync('cp', ['-c', '-R', path.join(SITE, 'node_modules'), path.join(project, 'node_modules')], { stdio: 'inherit' });
  assert.equal(cloned.status, 0, 'the fixture packages were cloned');
  const index = path.join(project, 'src/pages/index.astro');
  const home = fs.readFileSync(index, 'utf8');
  assert.ok(home.includes('<Layout theme="dark">'), 'the home page is dark');
  const lit = home
    .replace('import Img', 'import Button from "@/components/Button.astro";\nimport Img')
    .replace('<Layout theme="dark">', '<Layout theme="dark">\n  <Section theme="light"><div class="light-band"><Button>Light band</Button></div></Section>');
  fs.writeFileSync(index, lit);
  fs.mkdirSync(path.join(project, '.stacki'), { recursive: true });
  const settings = { version: 1, classes: ['theme-dark'], components: { [BUTTON]: { split: ['variant', 'emphasis'] } } };
  fs.writeFileSync(path.join(project, '.stacki/component-canvas.json'), `${JSON.stringify(settings, undefined, 2)}\n`);
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  for (const name of ['claude', 'codex']) {
    fs.writeFileSync(path.join(bin, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  }
  return { project, bin };
}

function electronEnvironment(bin) {
  const environment = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}` };
  delete environment.ELECTRON_RUN_AS_NODE;
  return environment;
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-canvas-stacked-theme-')));
  const { project, bin } = writeFixture(root);
  const read = () => JSON.parse(fs.readFileSync(path.join(project, '.stacki/component-canvas.json'), 'utf8'));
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
  const failures = [];
  const results = {};
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(`${name} ${JSON.stringify(detail)}`);
    }
  };
  const shot = async (name) => {
    const png = await app.evaluate(async ({ BrowserWindow }) => {
      const target = BrowserWindow.getAllWindows()[0];
      return target === undefined ? '' : (await target.capturePage()).toPNG().toString('base64');
    });
    fs.writeFileSync(path.join(SHOTS, name), Buffer.from(png, 'base64'));
  };
  try {
    const window = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1600, 1000));
    const frame = window.frameLocator('.preview-frame-wrap iframe').first();
    // How the canvas is laid out and themed, read from its own document.
    const drawn = () =>
      frame.locator('html').evaluate(() => {
        const link = document.querySelector('stacki-frame[data-frame*="variant=link"] > *');
        const main = document.querySelector('stacki-frame[data-frame="emphasis=secondary&variant=main"] > *');
        return {
          top: getComputedStyle(document.body).flexDirection,
          topWrap: getComputedStyle(document.body).flexWrap,
          groups: Object.fromEntries(
            [...document.querySelectorAll('stacki-group[data-depth="0"]')].map((group) => [
              group.getAttribute('data-label'),
              `${getComputedStyle(group).flexDirection} ${getComputedStyle(group).flexWrap}`,
            ]),
          ),
          linkText: link === null ? 'none' : getComputedStyle(link).color,
          secondaryText: main === null ? 'none' : getComputedStyle(main).color,
          rootClass: document.documentElement.className,
        };
      });
    const open = async () => {
      await window.locator('[data-rail-id="components"]').click();
      await window.locator('button[aria-label="Options for Button"]').first().click({ force: true });
      await window.getByRole('menuitem', { name: 'Open in canvas' }).click();
      await frame.locator('stacki-frame').nth(8).waitFor({ timeout: WAIT_MS });
      if ((await window.locator('[data-node-id]').count()) === 0) {
        await window.locator('[data-rail-id="navigator"]').click();
      }
      await waitFor(async () => (await window.locator('[data-node-id]').count()) > 0, 'the Navigator shows');
    };
    const selectRoot = async () => {
      await window.locator('[data-node-id]', { hasText: 'html' }).first().click();
      await waitFor(async () => (await window.locator('[data-testid="component-canvas-panel"]').innerText()).includes('Canvas'), 'the root is selected');
    };
    const layout = () => window.locator('section[aria-label="Layout"]');
    const checked = async () =>
      (await layout().locator('[role="radio"][aria-checked="true"]').count()) === 0
        ? 'mixed'
        : await layout().locator('[role="radio"][aria-checked="true"]').getAttribute('aria-label');
    const choose = async (name, settled) => {
      await layout().locator(`[role="radio"][aria-label="${name}"]`).click();
      await waitFor(async () => settled(await drawn()), `the canvas is laid out ${name}`).catch(() => undefined);
      return drawn();
    };
    const every = (state, value) =>
      Object.values(state.groups)
        .filter((_, index) => index !== 1)
        .every((group) => group === value);

    await frame.locator('.light-band .button_wrap').waitFor({ timeout: WAIT_MS });
    await window.waitForTimeout(1_500);
    await frame.locator('.light-band .button_wrap').click();
    await waitFor(async () => (await window.locator('.crumbs').innerText()).includes('Button'), 'the light band’s Button is selected');
    await open();
    await window.waitForTimeout(1_500);
    results.opened = await drawn();
    await shot('01-opened-theme.png');
    expect('theme-dark on the root draws the link variant’s text light', results.opened.linkText === WHITE, results.opened);

    await selectRoot();
    results.rootShown = await checked();
    await shot('02-root-layout-default.png');
    expect('the root’s Layout says Mixed while groups sit side by side under a stacked top', results.rootShown === 'mixed', results.rootShown);

    results.stacked = await choose('Stacked', (state) => every(state, 'column nowrap'));
    await shot('03-root-stacked.png');
    expect('Stacked stacks every variant group’s frames', every(results.stacked, 'column nowrap'), results.stacked);
    expect('and the top level', results.stacked.top === 'column', results.stacked);
    results.sideBySide = await choose('Side by side', (state) => state.top === 'row' && every(state, 'row nowrap'));
    expect('Side by side lays out every level in a row', results.sideBySide.top === 'row' && every(results.sideBySide, 'row nowrap'), results.sideBySide);
    results.wrap = await choose('Wrap', (state) => state.topWrap === 'wrap' && every(state, 'row wrap'));
    await shot('04-root-wrap.png');
    expect('Wrap wraps every level', results.wrap.topWrap === 'wrap' && every(results.wrap, 'row wrap'), results.wrap);
    results.stackedAgain = await choose('Stacked', (state) => every(state, 'column nowrap'));
    const savedStacked = () => {
      const saved = read().levelLayouts?.[BUTTON];
      return saved !== undefined && GROUPS_SEVERAL.every((label) => saved[label.replace(': ', '=')] === 'column');
    };
    // The file is written a moment after the edit.
    await waitFor(async () => savedStacked(), 'the stacked layout is saved').catch(() => undefined);
    results.savedLayouts = read().levelLayouts?.[BUTTON];
    expect(
      'the choice is saved for every level',
      results.savedLayouts !== undefined && GROUPS_SEVERAL.every((label) => results.savedLayouts[label.replace(': ', '=')] === 'column'),
      read(),
    );

    await window.getByRole('button', { name: 'Close Button canvas' }).click();
    await waitFor(async () => (await frame.locator('stacki-frame').count()) === 0, 'the canvas closed');
    await open();
    await window.waitForTimeout(1_000);
    results.reopened = await drawn();
    expect(
      'closed and reopened, every group is still stacked',
      every(results.reopened, 'column nowrap') && results.reopened.top === 'column',
      results.reopened,
    );
    await shot('05-reopened.png');

    await window.getByRole('button', { name: 'Close Button canvas' }).click();
    await waitFor(async () => (await frame.locator('stacki-frame').count()) === 0, 'the canvas closed');
    // A reload comes back to the welcome screen: the project is opened again from its recent card.
    await window.reload();
    await window.getByText('site', { exact: true }).first().click({ timeout: WAIT_MS });
    await frame.locator('.light-band .button_wrap').waitFor({ timeout: WAIT_MS });
    await window.waitForTimeout(1_500);
    await frame.locator('.light-band .button_wrap').click();
    await open();
    await window.waitForTimeout(1_000);
    results.reloaded = await drawn();
    expect('after a reload, every group is still stacked', every(results.reloaded, 'column nowrap'), results.reloaded);
    expect('and the root’s theme still reaches the frames', results.reloaded.linkText === WHITE, results.reloaded);
    await selectRoot();
    results.rootAfterReload = await checked();
    expect('and the root’s Layout says Stacked', results.rootAfterReload === 'Stacked', results.rootAfterReload);
    await shot('06-reloaded-root.png');

    // A group arranged on its own changes only itself, and makes the whole canvas Mixed.
    await window.locator('[data-node-id]', { hasText: 'variant: play' }).first().click();
    await waitFor(async () => (await layout().count()) === 1, 'the group’s Layout shows');
    results.groupOnly = await choose('Side by side', (state) => state.groups['variant: play'] === 'row nowrap');
    expect(
      'a group’s own choice changes it alone',
      results.groupOnly.groups['variant: play'] === 'row nowrap' && results.groupOnly.groups['variant: main'] === 'column nowrap',
      results.groupOnly,
    );
    await selectRoot();
    results.rootMixed = await checked();
    expect('and the root says Mixed again', results.rootMixed === 'mixed', results.rootMixed);

    // The root's class off at this component: the frames go back to their section's light theme, live.
    const settingsGroup = window.locator('.props-group-head', { hasText: 'Settings' }).first();
    if ((await settingsGroup.getAttribute('aria-expanded')) !== 'true') {
      await settingsGroup.click();
    }
    const field = window.locator('.props-field', { hasText: 'class' }).first();
    // Clicking a tag puts the caret after it; Backspace then takes it (ClassInput.tsx).
    await field.getByText('theme-dark', { exact: true }).first().click();
    await window.keyboard.press('Backspace');
    await window.keyboard.press('Tab');
    await waitFor(async () => read().components[BUTTON]?.root?.classes?.length === 0, 'the class is removed at this component').catch(() => undefined);
    await waitFor(async () => (await drawn()).linkText !== WHITE, 'the frames take the section’s theme again').catch(() => undefined);
    results.unthemed = await drawn();
    await shot('07-root-class-removed.png');
    expect('with no class on the root, the frames show the section’s light theme, as on the page', results.unthemed.linkText !== WHITE, results.unthemed);
  } catch (error) {
    failures.push(String(error && error.stack ? error.stack : error));
    await shot('error.png').catch(() => undefined);
  } finally {
    await app.close().catch(() => undefined);
  }
  console.log(`RESULT ${JSON.stringify(results, undefined, 2)}`);
  console.log(failures.length === 0 ? 'componentCanvasStackedThemeFlow: passed' : `FAILURES\n  ${failures.join('\n  ')}`);
  console.log(`Screenshots: ${SHOTS}`);
  process.exitCode = failures.length === 0 ? 0 : 1;
})();

async function waitFor(check, what) {
  await waitForState({ what, read: check, until: (value) => value === true, pollCountMax: POLLS_MAX });
}

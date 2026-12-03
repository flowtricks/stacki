// Goal: the owner's report on the component canvas, in the running app, with the canvas root (<html>) selected and
// Frame settings open. (1) Theme classes on the root reach every frame and the canvas surface: no class, theme-light and
// theme-dark each draw the frames and the surface with that theme's tokens, live as the class field changes, on a page
// that has a theme of its own on <html> as well as one that has none. (2) The three Layout choices (row, column, wrap)
// arrange the frames on the canvas as they say, show which one is chosen, survive a reload of the app, and Fit frames
// what they lay out.
//
// Method: a copy of the Studio fixture's Lumos site in a temporary directory, never the owner's projects. Its home page
// gets a Button and its layout the theme given as the first argument (`inherit` or `dark`); the canvas settings are the
// owner's shape (Button split by variant and emphasis, theme-dark on the root). The built app is launched by Playwright
// with a mock keychain, a temporary user data directory, hidden windows (test/helpers/hiddenFlowPreload.js) and stand-in
// `claude` and `codex` commands first on PATH. Every check is collected rather than thrown, so a run against a build
// without the fixes still takes every screenshot. Outside the gate (it starts the dev server):
// `node test/integration/componentCanvasThemeLayoutFlow.js <inherit|dark> <screenshot directory>`.
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../helpers/sources.js');
const { waitFor: waitForState } = require('../helpers/waitFor.js');
const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));

const PAGE_THEME = process.argv[2] === 'dark' ? 'dark' : 'inherit';
const SHOTS = path.resolve(process.argv[3] ?? path.join(os.tmpdir(), `stacki-canvas-theme-layout-${PAGE_THEME}`));
const SITE = repoPath('studio/test/fixtures/site');
const WAIT_MS = 60_000;
const POLLS_MAX = 200;
const BUTTON = 'src/components/Button.astro';
// The fixture's theme tokens (studio/test/fixtures/site/src/styles/base.css): the page background each theme paints.
const THEME_BACKGROUND = { light: 'rgb(217, 217, 217)', dark: 'rgb(31, 29, 30)' };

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
  assert.ok(home.includes('<Layout theme="dark">'), 'the home page names its theme');
  const lit = home
    .replace('import Img', 'import Button from "@/components/Button.astro";\nimport Img')
    .replace('<Layout theme="dark">', `<Layout theme="${PAGE_THEME}">\n  <Section><div class="band"><Button>Band</Button></div></Section>`);
  fs.writeFileSync(index, lit);
  fs.mkdirSync(path.join(project, '.stacki'), { recursive: true });
  const settings = {
    version: 1,
    classes: ['theme-dark'],
    components: { [BUTTON]: { split: ['variant', 'emphasis'], root: { classes: ['theme-dark'] } } },
  };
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
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-canvas-theme-layout-')));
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
    // The canvas as drawn: the root's classes, the surface and a theme token, each frame's text colour, and where each
    // level's boxes sit, read from the canvas's own document.
    const drawn = () =>
      frame.locator('html').evaluate(() => {
        const rect = (element) => {
          const box = element.getBoundingClientRect();
          return [Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height)];
        };
        const frames = [...document.querySelectorAll('stacki-frame')];
        const main = document.querySelector('stacki-group[data-depth="0"]');
        return {
          rootClass: document.documentElement.className,
          surface: getComputedStyle(document.documentElement).backgroundColor,
          token: getComputedStyle(document.documentElement).getPropertyValue('--background').trim(),
          frameTokens: [...new Set(frames.map((box) => getComputedStyle(box).getPropertyValue('--background').trim()))],
          frameText: [...new Set(frames.map((box) => getComputedStyle(box).color))],
          top: [...document.body.children].filter((child) => /^stacki-/i.test(child.tagName)).map(rect),
          firstGroup: main === null ? [] : [...main.children].map(rect),
          bodyFlow: `${getComputedStyle(document.body).flexDirection} ${getComputedStyle(document.body).flexWrap}`,
        };
      });
    const open = async () => {
      // The rail button toggles its panel: pressed only while the panel is not already showing.
      const options = window.locator('button[aria-label="Options for Button"]').first();
      if ((await options.count()) === 0) {
        await window.locator('[data-rail-id="components"]').click();
      }
      await options.click({ force: true });
      await window.getByRole('menuitem', { name: 'Open in canvas' }).click();
      await frame.locator('stacki-frame').nth(8).waitFor({ timeout: WAIT_MS });
      if ((await window.locator('[data-node-id]').count()) === 0) {
        await window.locator('[data-rail-id="navigator"]').click();
      }
      await waitFor(async () => (await window.locator('[data-node-id]').count()) > 0, 'the Navigator shows');
    };
    const selectRoot = async () => {
      const panelSaysCanvas = async () => (await window.locator('[data-testid="component-canvas-panel"]').innerText()).includes('Canvas');
      // A press on <html> while the canvas still settles can leave Frame settings on the frame: pressed again, bounded.
      for (let attempt = 0; attempt < 3 && !(await panelSaysCanvas()); attempt++) {
        await window.locator('[data-node-id]', { hasText: 'variant: link' }).first().click();
        await window.waitForTimeout(300);
        await window.locator('[data-node-id]', { hasText: 'html' }).first().click();
        await waitFor(panelSaysCanvas, 'the root is selected').catch(() => undefined);
      }
      results.rootAttempts = (results.rootAttempts ?? 0) + 1;
      await waitFor(panelSaysCanvas, 'the root is selected');
    };
    const layout = () => window.locator('section[aria-label="Layout"]');
    const checked = async () =>
      (await layout().locator('[role="radio"][aria-checked="true"]').count()) === 0
        ? 'mixed'
        : await layout().locator('[role="radio"][aria-checked="true"]').getAttribute('aria-label');
    const classField = async () => {
      const settingsGroup = window.locator('.props-group-head', { hasText: 'Settings' }).first();
      if ((await settingsGroup.getAttribute('aria-expanded')) !== 'true') {
        await settingsGroup.click();
      }
      return window.locator('.props-field', { hasText: 'class' }).first();
    };
    const removeClass = async (name) => {
      const field = await classField();
      // Clicking a tag puts the caret after it; Backspace then takes it (ClassInput.tsx).
      await field.getByText(name, { exact: true }).first().click();
      await window.keyboard.press('Backspace');
      await window.keyboard.press('Tab');
    };
    const addClass = async (name) => {
      const field = await classField();
      await field.locator('input.class-input-field').click();
      await window.keyboard.type(name);
      await window.keyboard.press('Escape').catch(() => undefined);
      await field.locator('input.class-input-field').fill(name);
      await window.keyboard.press('Tab');
    };
    // The canvas page on disk: the <html> it writes and the page context's <html> attributes it carries.
    const writtenRoot = () => {
      const folder = path.join(project, '.stacki/canvas');
      const pages = fs.existsSync(folder) ? fs.readdirSync(folder).filter((name) => name.endsWith('.astro')) : [];
      return pages.map((name) => {
        const text = fs.readFileSync(path.join(folder, name), 'utf8');
        const context = /const pageContext = (\{.*\});/.exec(text);
        return { html: (/<html [^\n]*/.exec(text) ?? [''])[0].slice(0, 300), context: context === null ? '' : JSON.stringify(JSON.parse(context[1]).html) };
      });
    };
    const themed = async (theme, file) => {
      const want = THEME_BACKGROUND[theme];
      await waitFor(async () => (await drawn()).surface === want, `the canvas draws ${theme}`).catch(() => undefined);
      await window.waitForTimeout(400);
      const served = await frame.locator('html').evaluate(async () => {
        const text = await (await fetch(location.href)).text();
        return (/<html[^>]*>/.exec(text) ?? [''])[0];
      });
      const state = { ...(await drawn()), page: writtenRoot(), served };
      await shot(file);
      expect(`${theme}: the surface is the theme's background`, state.surface === want, state);
      expect(`${theme}: every frame has one theme token`, state.frameTokens.length === 1, state);
      expect(`${theme}: the frames' token is the root's`, state.frameTokens[0] === state.token, state);
      return state;
    };

    await frame.locator('.band .button_wrap').waitFor({ timeout: WAIT_MS });
    await window.waitForTimeout(1_500);
    // The canvas opens from the Components panel; the Button pressed first only gives it its page's context.
    await frame.locator('.band .button_wrap').click();
    await open();
    await window.waitForTimeout(1_500);
    await selectRoot();
    await window.waitForTimeout(500);
    results.openedDark = await themed('dark', '01-theme-dark-opened.png');

    await removeClass('theme-dark');
    await waitFor(async () => read().components[BUTTON]?.root?.classes?.length === 0, 'the class is removed').catch(() => undefined);
    // With no class on the root the canvas is the page's own theme: the fixture's :root is light, a dark page's dark.
    results.none = await themed(PAGE_THEME === 'dark' ? 'dark' : 'light', '02-theme-none.png');

    await addClass('theme-light');
    await waitFor(async () => (read().components[BUTTON]?.root?.classes ?? []).includes('theme-light'), 'theme-light is saved').catch(() => undefined);
    results.light = await themed('light', '03-theme-light.png');

    await removeClass('theme-light');
    await addClass('theme-dark');
    await waitFor(async () => (read().components[BUTTON]?.root?.classes ?? []).includes('theme-dark'), 'theme-dark is saved').catch(() => undefined);
    results.dark = await themed('dark', '04-theme-dark-live.png');

    // Layout: each choice arranges the canvas as it says and shows as chosen.
    const arrangements = [
      { name: 'Side by side', file: '05-layout-row.png', flow: 'row nowrap' },
      { name: 'Stacked', file: '06-layout-column.png', flow: 'column nowrap' },
      { name: 'Wrap', file: '07-layout-wrap.png', flow: 'row wrap' },
    ];
    // What the canvas page on disk says about its arrangement, to tell a write that never happened from one never drawn.
    const written = () => {
      const folder = path.join(project, '.stacki/canvas');
      const pages = fs.existsSync(folder) ? fs.readdirSync(folder).filter((name) => name.endsWith('.astro')) : [];
      return pages.map((name) => {
        const text = fs.readFileSync(path.join(folder, name), 'utf8');
        return [...new Set(text.match(/data-(?:stacki-)?arrange="[a-z]+"/g) ?? [])].join(' ');
      });
    };
    for (const { name, file, flow } of arrangements) {
      const started = Date.now();
      await layout().locator(`[role="radio"][aria-label="${name}"]`).click();
      await waitFor(async () => (await drawn()).bodyFlow === flow, `the canvas is laid out ${name}`).catch(() => undefined);
      const settledMs = Date.now() - started;
      await window.waitForTimeout(600);
      const state = await drawn();
      results[name] = { state, checked: await checked(), settledMs, written: written() };
      await shot(file);
      expect(`${name} shows as chosen`, results[name].checked === name, results[name].checked);
      const rects = state.firstGroup;
      const rowLike = rects.length > 1 && rects.every((box) => Math.abs(box[1] - rects[0][1]) <= 2);
      const columnLike = rects.length > 1 && rects.every((box) => Math.abs(box[0] - rects[0][0]) <= 2);
      if (name === 'Side by side') {
        expect('Side by side puts a group’s frames in a row', rowLike, state);
        expect('and the top level too', state.bodyFlow === 'row nowrap', state);
      }
      if (name === 'Stacked') {
        expect('Stacked puts a group’s frames in a column', columnLike, state);
        expect('and the top level too', state.bodyFlow === 'column nowrap', state);
      }
      if (name === 'Wrap') {
        expect('Wrap wraps the top level', state.bodyFlow === 'row wrap', state);
      }
    }
    // Fit frames what the layout drew: every frame inside the canvas pane after it.
    await window.getByRole('button', { name: 'Zoom to fit every frame' }).click();
    await window.waitForTimeout(800);
    results.fit = await frame.locator('html').evaluate(() => {
      const boxes = [...document.querySelectorAll('stacki-frame')].map((box) => box.getBoundingClientRect());
      return {
        inside: boxes.every((box) => box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight),
        width: innerWidth,
        height: innerHeight,
      };
    });
    expect('Fit frames every frame of the wrapped canvas', results.fit.inside, results.fit);
    await shot('08-layout-wrap-fit.png');
    results.saved = read().levelLayouts?.[BUTTON];
    expect('the choice is saved', results.saved !== undefined && Object.values(results.saved).every((value) => value === 'wrap'), read());

    await window.getByRole('button', { name: 'Close Button canvas' }).click();
    await waitFor(async () => (await frame.locator('stacki-frame').count()) === 0, 'the canvas closed');
    await window.reload();
    await window.getByText('site', { exact: true }).first().click({ timeout: WAIT_MS });
    await frame.locator('.band .button_wrap').waitFor({ timeout: WAIT_MS });
    await window.waitForTimeout(1_500);
    await frame.locator('.band .button_wrap').click();
    await open();
    await window.waitForTimeout(1_500);
    await selectRoot();
    results.reloaded = { state: await drawn(), checked: await checked() };
    await shot('09-reloaded.png');
    expect('after a reload the canvas is still wrapped', results.reloaded.state.bodyFlow === 'row wrap', results.reloaded);
    expect('and Wrap shows as chosen', results.reloaded.checked === 'Wrap', results.reloaded);
    expect('and the theme is still dark', results.reloaded.state.surface === THEME_BACKGROUND.dark, results.reloaded);
  } catch (error) {
    failures.push(String(error && error.stack ? error.stack : error));
    await shot('error.png').catch(() => undefined);
  } finally {
    await app.close().catch(() => undefined);
  }
  console.log(`RESULT ${JSON.stringify(results, undefined, 2)}`);
  console.log(failures.length === 0 ? 'componentCanvasThemeLayoutFlow: passed' : `FAILURES\n  ${failures.join('\n  ')}`);
  console.log(`Screenshots: ${SHOTS}`);
  process.exitCode = failures.length === 0 ? 0 : 1;
})();

async function waitFor(check, what) {
  await waitForState({ what, read: check, until: (value) => value === true, pollCountMax: POLLS_MAX });
}

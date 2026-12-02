// Goal: the title bar shows one way back at a time, for the top of the navigation stack, at any nesting: a component
// opened from a page shows its own back; a component canvas shows Close canvas; a component opened inside the canvas
// shows its own back and not Close canvas beside it, and Close canvas comes back once that is closed. The component
// canvas also draws its instances in their page's theme and font (canvasPageContext.ts), on its own route
// (canvasRoute.ts), so the flow checks the canvas's Button against the page's.
//
// Method: a copy of the Studio fixture's Lumos site in a temporary directory (packages cloned copy-on-write), never the
// owner's projects; the built app (`npm run build:electron`, `npx vite build`) launched by Playwright with its own
// user data, a mock keychain and hidden windows (test/helpers/hiddenFlowPreload.js), stand-in `claude` and `codex`
// commands first on PATH. Screenshots of each level go to the directory given. Outside the gate (it starts the dev
// server): `node test/integration/singleBackFlow.js <screenshot directory>`.
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../helpers/sources.js');
const { waitFor: waitForState } = require('../helpers/waitFor.js');
const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));

const SHOTS = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'stacki-single-back-shots'));
const SITE = repoPath('studio/test/fixtures/site');
const WAIT_MS = 60_000;
const POLLS_MAX = 600;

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
  // The homepage gets a Button in a ButtonWrapper; its layout sets the theme from a prop (`theme-dark`).
  const index = path.join(project, 'src/pages/index.astro');
  const text = fs
    .readFileSync(index, 'utf8')
    .replace(
      '---\n<Layout',
      'import ButtonWrapper from "@/components/wrapper/ButtonWrapper.astro";\nimport Button from "@/components/Button.astro";\n---\n<Layout',
    )
    .replace('</ContentWrapper>', '<ButtonWrapper><Button>Book a visit</Button></ButtonWrapper>\n    </ContentWrapper>');
  fs.writeFileSync(index, text);
  // Stand-ins for the agent commands the app looks for, so no real one is ever run.
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  for (const name of ['claude', 'codex']) {
    fs.writeFileSync(path.join(bin, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  }
  return { project, bin };
}

// The instance's own menu on the canvas, then one of its rows. The first press selects it; a menu opened while the page
// is still settling after load can miss, so it is opened again, a bounded number of times.
async function menuItem(canvas, window, name) {
  const button = canvas.locator('.button-wrapper .button_wrap').first();
  const row = window.getByRole('menuitem', { name });
  for (let attempt = 0; attempt < 5; attempt++) {
    await button.click();
    await window.waitForTimeout(400);
    await button.click({ button: 'right' });
    if (
      await row.waitFor({ timeout: 3_000 }).then(
        () => true,
        () => false,
      )
    ) {
      await row.click();
      return;
    }
    await window.keyboard.press('Escape');
  }
  throw new Error(`The instance's menu never offered ${name}`);
}

function electronEnvironment(bin) {
  const environment = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}` };
  delete environment.ELECTRON_RUN_AS_NODE;
  return environment;
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-single-back-')));
  const { project, bin } = writeFixture(root);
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
  const shot = async (name) => {
    const png = await app.evaluate(async ({ BrowserWindow }) => {
      // The editor's own window (its renderer's page), not a preview or a helper window.
      const windows = BrowserWindow.getAllWindows();
      const target = windows.find((candidate) => /index\.html/.test(candidate.webContents.getURL())) ?? windows[0];
      return target === undefined ? '' : (await target.capturePage()).toPNG().toString('base64');
    });
    const file = path.join(SHOTS, name);
    fs.writeFileSync(file, Buffer.from(png, 'base64'));
    console.log(`shot ${file}`);
  };
  const results = {};
  try {
    const window = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1600, 1000));
    const canvas = window.frameLocator('.preview-frame-wrap iframe').first();
    const backs = () => window.locator('.titlebar .comp-back').allInnerTexts();
    const backsAre = async (what, expected) => {
      await waitForState({
        what,
        read: async () => JSON.stringify((await backs()).map((label) => label.trim())),
        until: (labels) => labels === JSON.stringify(expected),
        pollCountMax: POLLS_MAX,
      });
      return expected;
    };
    const style = (frame, selector) =>
      frame
        .locator(selector)
        .first()
        .evaluate((node) => {
          const computed = getComputedStyle(node);
          return {
            font: computed.fontFamily,
            background: computed.backgroundColor,
            color: computed.color,
            radius: computed.borderRadius,
            padding: computed.padding,
          };
        });
    await canvas.locator('.button-wrapper .button_wrap').first().waitFor({ timeout: WAIT_MS });
    results.page = await backsAre('the page has no back', []);
    const onPage = await style(canvas, '.button-wrapper .button_wrap');

    // Level 1: Open in canvas from the instance's own menu on the canvas: Close canvas, alone.
    await menuItem(canvas, window, 'Open in canvas');
    await canvas.locator('html[data-stacki-ready] stacki-frame[data-frame="variant=main"] .button_wrap').waitFor({ timeout: WAIT_MS });
    results.canvas = await backsAre('the canvas shows Close canvas alone', ['Close Button canvas']);
    const onCanvas = await style(canvas, 'stacki-frame[data-frame="variant=main"] .button_wrap');
    // The frame's text differs from the page's instance; what the page gives every component must not.
    assert.deepEqual(onCanvas, onPage, 'the canvas draws the Button in its page’s theme, font and shape');
    results.sameStyle = true;
    await shot('1-level-canvas.png');

    // Level 2: inside the instance (the component itself): its own back, alone; Close canvas waits beneath it.
    await window
      .locator('[data-node-id]', { hasText: /^Button$/ })
      .first()
      .dblclick();
    results.inside = await backsAre('inside the instance, only its own back', ['Button']);
    await shot('2-level-inside-instance.png');

    // Closing the inner level shows the next one's back: Close canvas again.
    await window.locator('.titlebar .comp-back').click();
    results.afterInner = await backsAre('out of the instance, Close canvas is back', ['Close Button canvas']);
    await window.getByRole('button', { name: 'Close Button canvas' }).click();
    results.afterCanvas = await backsAre('the canvas closed, the page has no back', []);

    // Without a canvas: page → Button (Open component from its menu on the canvas), one back, then none.
    await menuItem(canvas, window, 'Open component');
    results.component = await backsAre('inside Button opened from the page, its back alone', ['Button']);
    await shot('1-level-component.png');
    await window.locator('.titlebar .comp-back').click();
    results.componentOut = await backsAre('back on the page, no back', []);
    console.log(JSON.stringify(results, undefined, 2));
  } finally {
    await app.close().catch(() => undefined);
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

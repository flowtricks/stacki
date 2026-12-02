// Goal: closing a component canvas puts the page back where the person left it. Open in canvas from a page scrolled
// far down, close it (the title bar's Close canvas, after Escape out of an instance in the nested case), and the page's frame is scrolled to the same place again,
// also after going inside an instance on the canvas first; the instance the canvas was opened from stays selected.
//
// Method: a copy of the Studio fixture's Lumos site made tall (sixteen 400px paragraphs around a Button) in a temporary
// directory, never the owner's projects; the built app launched by Playwright with its own user data, a mock keychain,
// hidden windows and stand-in `claude` and `codex` commands. The page frame's scrollY is read before and after; the
// screenshots of the page before opening and after closing go to the directory given. Outside the gate (it starts the
// dev server): `node test/integration/canvasScrollReturnFlow.js <screenshot directory>`.
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../helpers/sources.js');
const { waitFor: waitForState } = require('../helpers/waitFor.js');
const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));

const SHOTS = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'stacki-canvas-scroll-shots'));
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
    .replace(
      '</ContentWrapper>',
      `</ContentWrapper>\n${'<p style="height: 400px">A tall page.</p>\n'.repeat(8)}<ButtonWrapper><Button>Book a visit</Button></ButtonWrapper>\n${'<p style="height: 400px">More of it.</p>\n'.repeat(8)}`,
    );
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
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-canvas-scroll-')));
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
    const button = canvas.locator('.button-wrapper .button_wrap').first();
    await button.waitFor({ timeout: WAIT_MS });
    const pageFrame = () => window.frames().find((frame) => /^http:\/\/127\.0\.0\.1:\d+\/(#|$)/.test(frame.url()));
    const scrollY = async () => {
      const frame = pageFrame();
      return frame === undefined ? -1 : frame.evaluate(() => Math.round(window.scrollY)).catch(() => -1);
    };
    const scrollTo = async (y) => {
      const frame = pageFrame();
      assert.ok(frame, 'the page frame is there');
      await frame.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
      // The frame keeps its scroll on the next animation frame; give it a few.
      await window.waitForTimeout(300);
      return frame.evaluate(() => Math.round(window.scrollY));
    };
    const backAt = async (what, expected) => {
      await waitForState({ what, read: scrollY, until: (y) => Math.abs(y - expected) <= 1, pollCountMax: POLLS_MAX });
      // Held, not passed through: nothing (a selection reveal, a late image) moves it afterwards.
      await window.waitForTimeout(800);
      const settled = await scrollY();
      assert.ok(Math.abs(settled - expected) <= 1, `${what}: ${settled} stays ${expected}`);
      return settled;
    };
    const closed = async () => {
      await waitForState({
        what: 'the canvas closed',
        read: () => window.getByRole('button', { name: 'Close Button canvas' }).count(),
        until: (count) => count === 0,
        pollCountMax: POLLS_MAX,
      });
      await button.waitFor({ timeout: WAIT_MS });
    };

    // 1. Scrolled down, Open in canvas, Close canvas: the same place.
    await button.scrollIntoViewIfNeeded();
    const saved = await scrollTo((await scrollY()) + 40);
    assert.ok(saved > 1000, `the page is scrolled far down (${saved})`);
    results.saved = saved;
    await shot('1-before-open.png');
    await menuItem(canvas, window, 'Open in canvas');
    await canvas.locator('html[data-stacki-ready] stacki-frame .button_wrap').first().waitFor({ timeout: WAIT_MS });
    await window.getByRole('button', { name: 'Close Button canvas' }).click();
    await closed();
    results.afterClose = await backAt('back where it was after Close canvas', saved);
    await shot('2-after-close.png');
    results.selected = await window
      .locator('[data-node-id].selected, .tree-row.selected')
      .first()
      .innerText()
      .catch(() => '');

    // 2. Another place, inside an instance on the canvas, out of it with Escape, then Close canvas: the same place.
    const second = await scrollTo(saved - 300);
    await menuItem(canvas, window, 'Open in canvas');
    await canvas.locator('html[data-stacki-ready] stacki-frame .button_wrap').first().waitFor({ timeout: WAIT_MS });
    await window
      .locator('[data-node-id]', { hasText: /^Button$/ })
      .first()
      .dblclick();
    await waitForState({
      what: 'inside the instance',
      read: () => window.getByRole('button', { name: 'Close Button canvas' }).count(),
      until: (count) => count === 0,
      pollCountMax: POLLS_MAX,
    });
    await window.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
    await window.keyboard.press('Escape');
    await window.getByRole('button', { name: 'Close Button canvas' }).waitFor({ timeout: WAIT_MS });
    await window.getByRole('button', { name: 'Close Button canvas' }).click();
    await closed();
    results.second = second;
    results.afterNested = await backAt('back where it was after the instance, Escape and Close canvas', second);
    await shot('3-after-nested-escape.png');
    console.log(JSON.stringify(results, undefined, 2));
  } finally {
    await app.close().catch(() => undefined);
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

// The real app on a copy of test/fixtures/preview-restart, for test/electron/app/previewAutoRestart.test.js.
//
// Why the real app: the restart is a chain across processes: main's watcher sees a file, the renderer's scheduler waits
// and asks, main stops and starts a real Astro dev server, and the canvas comes back to its page and scroll. Each link
// has its own suite; this is the one that holds them together on a real server.
//
// Method: one launch of the built app (Playwright from studio/node_modules, mock keychain, temporary user data in the
// temporary folder, hidden window, stand-in claude and codex commands first on PATH, the real HOME) on a temporary copy
// of the fixture that borrows Studio's Astro. Never the person's own projects. What is observed is what a person sees,
// plus main's restart notices, recorded in the window as they arrive. Every wait is for a stated condition (waitFor.js).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('./sources.js');
const { waitFor } = require('./waitFor.js');

const FIXTURE = repoPath('test/fixtures/preview-restart');
const WINDOW_PX = { width: 1400, height: 900 };
// A cold dev server and a loaded runner: up to 90 seconds.
const START_POLLS_MAX = 1_800;
// A restart is a stop and a start of the same server: up to 60 seconds.
const RESTART_POLLS_MAX = 1_200;

/** Why the suite cannot run here, or undefined. */
function missingRequirement() {
  if (process.platform !== 'darwin') {
    return 'the hidden-window app probes run on macOS only (docs/release-runbook.md)';
  }
  for (const dependency of ['studio/node_modules/playwright', 'studio/node_modules/astro', 'dist/electron/main.js']) {
    if (!fs.existsSync(repoPath(dependency))) {
      return `${dependency} is missing (npm --prefix studio ci; npm run build)`;
    }
  }
  return undefined;
}

// Studio's packages, each linked into a real node_modules of the fixture's own: the watcher sees that folder, and an
// install stand-in can add to it without touching Studio's.
function linkPackages(destination) {
  const source = repoPath('studio/node_modules');
  fs.mkdirSync(destination);
  for (const name of fs.readdirSync(source)) {
    if (!name.startsWith('.') || name === '.bin') {
      fs.symlinkSync(path.join(source, name), path.join(destination, name));
    }
  }
}

function writeProject(root) {
  const project = path.join(root, 'site');
  fs.cpSync(FIXTURE, project, { recursive: true });
  linkPackages(path.join(project, 'node_modules'));
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  for (const name of ['claude', 'codex']) {
    fs.writeFileSync(path.join(bin, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  }
  return { project, bin };
}

async function openPreviewRestartApp() {
  assert.equal(missingRequirement(), undefined);
  const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-preview-restart-')));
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
  const close = async () => {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  try {
    const window = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size.width, size.height), WINDOW_PX);
    return { ...(await driver({ app, window, project })), close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function driver({ app, window, project }) {
  const canvas = () => window.frameLocator('.preview-frame-wrap iframe:not([aria-hidden="true"])').first();
  const inFrame = (run, argument) =>
    canvas()
      .locator('body')
      .evaluate((_body, input) => (0, eval)(`(${input.source})`)(input.argument), { source: run.toString(), argument });
  await canvas().locator('#title').waitFor({ timeout: 90_000, state: 'attached' });
  // Main's restart notices and project-change reports, and the canvas frames' scroll reports, in the window, with the
  // time each arrived on the window's own clock. The scroll listener is added after the app's own (it starts listening
  // when the project opens), so a report seen here has already been taken by the app.
  await window.evaluate(() => {
    window.__restarts = [];
    window.__changes = [];
    window.__pageScrolls = [];
    window.avb.onDevRestart((notice) => window.__restarts.push({ ...notice, atMs: Date.now() }));
    window.avb.onDevProjectChange((change) => window.__changes.push({ ...change, arrivedAtMs: Date.now() }));
    window.addEventListener('message', (event) => {
      if (typeof event.data === 'object' && event.data !== null && event.data.type === 'avb:page-scroll') {
        window.__pageScrolls.push(event.data.topPx);
      }
    });
  });
  const restarts = () => window.evaluate(() => window.__restarts);
  const changes = () => window.evaluate(() => window.__changes);
  const pageScrolls = () => window.evaluate(() => window.__pageScrolls);
  // The window's clock: the one the restart scheduler and the notices above are timed by.
  const now = () => window.evaluate(() => Date.now());
  const begunCount = async () => (await restarts()).filter((notice) => notice.kind === 'begun').length;
  const address = () => window.evaluate(() => document.querySelector('.titlebar .url')?.value ?? '');
  const writeFile = (relative, text) => fs.writeFileSync(path.join(project, relative), text);

  // Waits for the restart after `count` notices: begun, then done, then the canvas has its page again.
  const restartDone = async (count) => {
    await waitFor({
      what: `restart ${count + 1} done`,
      read: restarts,
      until: (notices) => notices.filter((notice) => notice.kind === 'done').length > count,
      pollCountMax: RESTART_POLLS_MAX,
    });
    await waitFor({
      what: 'the canvas page again',
      read: () => inFrame(() => document.getElementById('title')?.textContent ?? '').catch(() => ''),
      until: (text) => text.length > 0,
      pollCountMax: START_POLLS_MAX,
    });
  };
  // An ordering barrier: a new package folder is install activity, which main reports after every change its
  // watchers saw before it. Once its report is in the window, so is any report of an earlier change. Activity with
  // no restart pending restarts nothing (restartScheduler.ts, rule 1).
  let barrierCount = 0;
  const barrier = async () => {
    const seen = (await changes()).length;
    barrierCount += 1;
    fs.mkdirSync(path.join(project, 'node_modules', `barrier-${barrierCount}`));
    await waitFor({
      what: `barrier ${barrierCount} reported`,
      read: changes,
      until: (reports) => reports.slice(seen).some((report) => report.kind === 'activity'),
      pollCountMax: RESTART_POLLS_MAX,
    });
  };
  const toastTexts = () =>
    window.evaluate(() =>
      [...document.querySelectorAll('.toast, [class*="toast"]')].map((element) => element.textContent ?? '').filter((text) => text.length > 0),
    );
  const dot = () => window.locator('.server-status');
  const shot = async (file) => {
    await window.screenshot({ path: file });
    return file;
  };
  const shotTitlebar = async (file) => {
    await window.locator('.titlebar').screenshot({ path: file });
    return file;
  };
  return {
    app,
    window,
    project,
    canvas,
    inFrame,
    restarts,
    changes,
    pageScrolls,
    now,
    barrier,
    begunCount,
    address,
    writeFile,
    restartDone,
    toastTexts,
    dot,
    shot,
    shotTitlebar,
    START_POLLS_MAX,
    RESTART_POLLS_MAX,
  };
}

module.exports = { missingRequirement, openPreviewRestartApp };

// The Fonts screen and its "Add a font" window, drawn by Chromium with the app's own stylesheets.
//
//   node test/renderer/fonts/fontsScreen.test.js
//
// Goal: in real layout at the Settings panel's width, the screen shows the mismatch finder's problems first
// (Astro's FontFamilyNotFound among them, with its fix), the site's fonts with the roles they play, and a
// look-only reason when the role or the installed Astro allows no change; the Add window takes checked files,
// shows each face with its weight and style, and previews every change, as highlighted code, before anything is
// written. Nothing on these screens draws a border: blocks are set apart by fills.
// Methodology: a copy of the Lumos test site (studio/test/fixtures/site) with a page asking for a font that is
// not set up is described by the real service in Node; the states, a real inspection of dropped files and a real
// plan are handed to a host page (test/helpers/fontsScreenHost.tsx), bundled fresh from source and served from
// 127.0.0.1 to a hidden Electron window. Set FONTS_SHOTS to a folder to keep a screenshot of each step. Every
// wait is a bounded poll. Nothing touches a real project and nothing leaves the computer.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const esbuild = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const failures = [];
const check = (what, condition, detail) => {
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

async function states() {
  const { FontService } = await import(pathToFileURL(repoPath('dist/electron/project/fonts/fontService.js')).href);
  const { plainFontPort } = await import(pathToFileURL(repoPath('dist/electron/project/fonts/fontFiles.js')).href);
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-fonts-screen-')));
  const site = path.join(parent, 'site');
  fs.cpSync(repoPath('studio/test/fixtures/site'), site, { recursive: true });
  fs.mkdirSync(path.join(site, 'node_modules/astro'), { recursive: true });
  fs.writeFileSync(path.join(site, 'node_modules/astro/package.json'), '{ "version": "7.4.13" }\n');
  const head = path.join(site, 'src/components/utility/BaseHead.astro');
  fs.writeFileSync(
    head,
    fs
      .readFileSync(head, 'utf8')
      .replace('<Font cssVariable="--font-inter" preload />', '<Font cssVariable="--font-inter" preload />\n<Font cssVariable="--font-clash" />'),
  );
  const service = new FontService({ port: plainFontPort });
  const all = { fonts: true, code: true, assets: true };
  const main = service.read(site, all);
  const dropped = path.join(parent, 'dropped');
  fs.mkdirSync(dropped);
  // The synthetic fonts of the service tests (test/helpers/fontFiles.ts), bundled for this script.
  const helper = repoPath('node_modules/.stacki-test/font-files.cjs');
  esbuild.buildSync({
    entryPoints: [repoPath('test/helpers/fontFiles.ts')],
    outfile: helper,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent',
  });
  const { sfnt, woff2 } = require(helper);
  const files = [
    ['Clash-Regular.woff2', woff2({ family: 'Clash Display', weight: 400, license: 'Licensed for web use by the foundry.' })],
    ['Clash-Bold.woff2', woff2({ family: 'Clash Display', weight: 700 })],
    ['Clash-Bold.ttf', sfnt({ family: 'Clash Display', weight: 700 })],
    ['Clash-Variable.ttf', sfnt({ family: 'Clash Display', weightRange: [200, 700], italic: true })],
    ['readme.woff2', Buffer.from('not a font')],
  ];
  for (const [name, bytes] of files) {
    fs.writeFileSync(path.join(dropped, name), bytes);
  }
  const inspection = service.inspect(site, { paths: files.map(([name]) => path.join(dropped, name)) }, all);
  const ready = inspection.value.files[0];
  const plan = service.preview(
    site,
    {
      revision: main.value.revision,
      family: 'Clash Display',
      cssVariable: '--font-clash',
      fallback: 'sans-serif',
      preload: true,
      head: 'src/layouts/BaseLayout.astro',
      source: { kind: 'upload', faces: [{ token: ready.token, weight: '400', style: 'normal' }] },
    },
    all,
  );
  fs.writeFileSync(path.join(site, 'node_modules/astro/package.json'), '{ "version": "6.1.0" }\n');
  const old = service.read(site, all);
  fs.rmSync(parent, { recursive: true, force: true });
  check('the fixture describes', main.ok && old.ok && inspection.ok && plan.ok, JSON.stringify([main.ok, old.ok, inspection.ok, plan.ok]));
  return {
    panels: [
      { name: 'main', state: main.value, look: false },
      { name: 'look', state: old.value, look: true },
    ],
    inspection: inspection.value,
    plan: plan.value,
  };
}

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const SHOTS = ${JSON.stringify(process.env.FONTS_SHOTS ?? '')};
app.on('window-all-closed', () => {});
const logs = [];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
app.whenReady().then(async () => { try {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const file = path.join(DIRECTORY, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(DIRECTORY) || !fs.existsSync(file)) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' });
    response.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const win = new BrowserWindow({ show: false, width: 1100, height: 1300, backgroundColor: '#1e1e1e', webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }, paintWhenInitiallyHidden: true });
  win.webContents.on('console-message', (event, level, message) => { logs.push(message); });
  await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (code) => { for (let attempt = 0; attempt < 100; attempt++) { const value = await js(code); if (value) { return value; } await wait(50); } return undefined; };
  const shot = async (name, selector) => {
    if (SHOTS === '') { return; }
    fs.mkdirSync(SHOTS, { recursive: true });
    const box = selector === undefined ? undefined : await js('(() => { const r = document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect(); return { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height) }; })()');
    fs.writeFileSync(path.join(SHOTS, name + '.png'), (await win.webContents.capturePage(box)).toPNG());
  };
  await until('document.querySelectorAll("[data-fonts-screen]").length === 2');
  await wait(200);
  const screen = await js('(() => { const main = document.querySelector("[data-panel=main]"); const look = document.querySelector("[data-panel=look]"); return { problems: [...main.querySelectorAll("[data-problem]")].map((p) => p.dataset.problem), fix: !!main.querySelector(".fonts-finding button"), cards: [...main.querySelectorAll("[data-font]")].map((c) => c.dataset.font), roles: main.querySelector(".fonts-card") ? main.querySelector(".fonts-card").textContent : "", add: !!main.querySelector(".seo-wide-button"), lookAdd: !!look.querySelector(".seo-wide-button"), lookText: look.textContent }; })()');
  await shot('fonts-screen', '[data-panel=main]');
  await shot('fonts-screen-look-only', '[data-panel=look]');
  await js('document.querySelector("[data-panel=main] .fonts-card-head").click()');
  await until('document.querySelector("[data-panel=main] .fonts-uses")');
  await shot('fonts-card-open', '[data-panel=main]');
  await js('document.querySelector("[data-panel=main] .seo-wide-button").click()');
  await until('document.querySelector(".fonts-dialog .fonts-drop")');
  await js('document.querySelector(".fonts-dialog .fonts-drop button").click()');
  const faces = await until('document.querySelectorAll(".fonts-dialog .fonts-face[data-face]").length >= 4 && [...document.querySelectorAll(".fonts-dialog .fonts-face[data-face]")].map((f) => f.dataset.face)');
  await wait(600);
  await shot('fonts-add-upload', '.fonts-dialog');
  await js('document.querySelector(".fonts-dialog .modal-footer .primary").click()');
  const review = await until('document.querySelector(".fonts-dialog .fonts-review") && [...document.querySelectorAll(".fonts-dialog .fonts-change")].map((c) => c.dataset.change)');
  const highlighted = await js('document.querySelectorAll(".fonts-dialog .fonts-review .code-token").length');
  await wait(600);
  await shot('fonts-add-review', '.fonts-dialog');
  await js('document.querySelector(".fonts-dialog .modal-footer button").click()');
  await until('document.querySelector(".fonts-dialog .fonts-drop")');
  await js('[...document.querySelectorAll(".fonts-dialog .u-segmented-button, .fonts-dialog [role=tab], .fonts-dialog button")].find((b) => b.textContent === "Online font").click()');
  await until('document.querySelector(".fonts-dialog .fonts-toggles")');
  await wait(600);
  await shot('fonts-add-online', '.fonts-dialog');
  // Fills, not borders: no box of the screen or the window's body draws one. The app's shared controls (buttons,
  // fields, dropdown triggers) keep their own look and are not this screen's to change.
  const borders = await js('[...document.querySelectorAll("[data-fonts-screen] *, .fonts-dialog-body *")].filter((e) => !e.closest("button, input, .dd-trigger")).filter((e) => { const s = getComputedStyle(e); return ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(s["border" + side + "Width"]) > 0 && s["border" + side + "Style"] !== "none"); }).map((e) => e.className).slice(0, 10)');
  console.log('RESULT ' + JSON.stringify({ screen, faces, review, highlighted, borders }));
  win.destroy();
  app.exit(0);
  } catch (error) { console.log('RESULT ' + JSON.stringify({ error: String(error), logs })); app.exit(0); }
});`;

(async () => {
  const electronPath = (() => {
    try {
      return require('electron');
    } catch {
      return undefined;
    }
  })();
  if (typeof electronPath !== 'string') {
    console.log('fonts-screen: skipped  [needs the Electron binary]');
    return;
  }
  const input = await states();
  const directory = repoPath('node_modules/.stacki-test/fonts-screen');
  fs.mkdirSync(directory, { recursive: true });
  esbuild.buildSync({
    entryPoints: [repoPath('test/helpers/fontsScreenHost.tsx')],
    outfile: path.join(directory, 'host.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    loader: { '.svg': 'text', '.png': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
    absWorkingDir: ROOT,
  });
  const sheets = [
    'src/features/style/tokens.css',
    'src/app/styles.css',
    ...fs
      .readdirSync(repoPath('src/ui'))
      .filter((name) => name.endsWith('.css'))
      .map((name) => `src/ui/${name}`),
  ];
  fs.writeFileSync(path.join(directory, 'app.css'), sheets.map((file) => fs.readFileSync(path.join(ROOT, file), 'utf8')).join('\n'));
  fs.writeFileSync(
    path.join(directory, 'index.html'),
    `<!doctype html><html data-theme="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/host.css"><style>html,body{margin:0;background:var(--bg)}</style></head><body><div id="root"></div><script>window.fontsHostInput = ${JSON.stringify(input).replace(/</g, '\\u003c')};</script><script src="/host.js"></script></body></html>`,
  );
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [probe], { encoding: 'utf8', timeout: 120_000, env: environment });
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 2000));
  } else {
    const seen = JSON.parse(line.slice('RESULT '.length));
    if (seen.error !== undefined) {
      check('the host page drew', false, `${seen.error}\n${seen.logs.join('\n').slice(0, 2000)}`);
    } else {
      check('the page asking for a missing font is listed first', seen.screen.problems[0] === 'tag-not-configured', JSON.stringify(seen.screen.problems));
      check('it can be fixed from here', seen.screen.fix);
      check('the configured font has a card', seen.screen.cards.includes('--font-inter'), JSON.stringify(seen.screen.cards));
      check('the card says what the font is used as', seen.screen.roles.includes('--primary-family'), seen.screen.roles.slice(0, 300));
      check('a role that may change sees Add a font', seen.screen.add);
      check('a look-only role does not', !seen.screen.lookAdd);
      check('and is told why', seen.screen.lookText.includes('Look only'), seen.screen.lookText.slice(0, 300));
      check(
        'checked files become faces; the refused one does not',
        JSON.stringify(seen.faces) === JSON.stringify(['Clash-Regular.woff2', 'Clash-Bold.woff2', 'Clash-Bold.ttf', 'Clash-Variable.ttf']),
        JSON.stringify(seen.faces),
      );
      check(
        'the review lists every change',
        JSON.stringify(seen.review) === JSON.stringify(['add-file', 'edit-config', 'edit-head']),
        JSON.stringify(seen.review),
      );
      check('the added code is highlighted', seen.highlighted > 0, String(seen.highlighted));
      check('nothing draws a border', seen.borders.length === 0, JSON.stringify(seen.borders));
    }
  }
  if (failures.length > 0) {
    console.error(`fonts-screen: ${failures.length} failed\n${failures.join('\n')}`);
    process.exitCode = 1;
    return;
  }
  console.log('fonts-screen: ok');
})();

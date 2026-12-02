// The Fonts screen and its windows, drawn by Chromium with the app's own stylesheets.
//
//   node test/renderer/fonts/fontsScreen.test.js
//
// Goal: in real layout at the Settings panel's width, the redesigned screen shows a site's three fonts in plain
// words, each card's name and "Aa" drawn in the font itself (from bytes the host checked, through FontFace, never
// a remote stylesheet), no "Needs attention" section when nothing needs it (`font-family: inherit` is not a
// problem), a quiet add button; an opened card shows a live sample, weight chips each drawn in its own weight
// with the loaded ones filled, and Replace, Use for and Remove; Replace opens the add window in replace mode with
// online search (asked once, in the app's own dialog), a picked family drawn in itself, and Review changes listing
// every file; the add window still takes checked files and previews every change as highlighted code; a
// look-only role and an untested Astro see no change buttons and are told why. Nothing draws a border.
// Methodology: copies of the Lumos test site (studio/test/fixtures/site) are described by the real service in
// Node: one with Fraunces, DM Mono and Instrument Sans set up through Google Fonts and Lumos roles pointing at
// them, one asking for a font that is not set up. The states, a real inspection, a real setup plan and a real
// replace plan are handed to a host page (test/helpers/fontsScreenHost.tsx), bundled fresh from source and
// served from 127.0.0.1 to a hidden Electron window. The cards are drawn from local font files (macOS's own
// Georgia and Courier New stand in for Fraunces and DM Mono when present, the fixture's Inter otherwise), so
// nothing contacts a provider. Set FONTS_SHOTS to a folder to keep a screenshot of each step. Every wait is a
// bounded poll. Nothing touches a real project and nothing leaves the computer.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const esbuild = require('esbuild');
const { spawnSync } = require('node:child_process');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const failures = [];
const check = (what, condition, detail) => {
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

const THREE_FONTS = `import { defineConfig, fontProviders } from "astro/config";

export default defineConfig({
  site: "https://example.com",
  fonts: [
    { name: "Fraunces", cssVariable: "--font-fraunces", provider: fontProviders.google(), weights: [400, 600], styles: ["normal", "italic"], subsets: ["latin"], fallbacks: ["serif"] },
    { name: "DM Mono", cssVariable: "--font-dm-mono", provider: fontProviders.google(), weights: [400, 500], styles: ["normal"], subsets: ["latin"], fallbacks: ["monospace"] },
    { name: "Instrument Sans", cssVariable: "--font-instrument-sans", provider: fontProviders.google(), weights: [400, 500, 700], styles: ["normal"], subsets: ["latin"], fallbacks: ["sans-serif"] },
  ],
});
`;

function copySite(parent, name) {
  const site = path.join(parent, name);
  fs.cpSync(repoPath('studio/test/fixtures/site'), site, { recursive: true });
  fs.mkdirSync(path.join(site, 'node_modules/astro'), { recursive: true });
  fs.writeFileSync(path.join(site, 'node_modules/astro/package.json'), '{ "version": "7.4.13" }\n');
  return site;
}

function edit(file, change) {
  fs.writeFileSync(file, change(fs.readFileSync(file, 'utf8')));
}

function fontBase64(candidates) {
  const found = candidates.find((file) => fs.existsSync(file));
  return fs.readFileSync(found).toString('base64');
}

async function states() {
  const { FontService } = await import(pathToFileURL(repoPath('dist/electron/project/fonts/fontService.js')).href);
  const { plainFontPort } = await import(pathToFileURL(repoPath('dist/electron/project/fonts/fontFiles.js')).href);
  const { NO_JOURNAL } = await import(pathToFileURL(repoPath('dist/electron/project/fonts/fontJournal.js')).href);
  const { inProcessFontReader } = await import(pathToFileURL(repoPath('dist/electron/project/fonts/fontReader.js')).href);
  const { parseCatalog } = await import(pathToFileURL(repoPath('dist/shared/properties/fonts/fontCatalog.js')).href);
  const offline = {
    catalog: async () => ({ ok: false, error: { code: 'online-unreachable' } }),
    preview: async () => ({ ok: false, error: { code: 'online-unreachable' } }),
  };
  const service = new FontService({ port: plainFontPort, reader: inProcessFontReader, journal: NO_JOURNAL, online: offline });
  const all = { fonts: true, code: true, assets: true };
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-fonts-screen-')));

  // The owner's shape: three Google fonts, Lumos roles pointing at them, and a footer whose font is `inherit`.
  const three = copySite(parent, 'three');
  fs.writeFileSync(path.join(three, 'astro.config.mjs'), THREE_FONTS);
  edit(path.join(three, 'src/components/utility/BaseHead.astro'), (text) =>
    text.replace(
      '<Font cssVariable="--font-inter" preload />',
      '<Font cssVariable="--font-instrument-sans" preload />\n<Font cssVariable="--font-fraunces" />\n<Font cssVariable="--font-dm-mono" />',
    ),
  );
  edit(path.join(three, 'src/styles/base.css'), (text) =>
    text
      .replace(
        '--primary-family: var(--font-inter, system-ui, sans-serif);',
        '--primary-family: var(--font-instrument-sans, system-ui, sans-serif);\n  --mono-family: var(--font-dm-mono), monospace;',
      )
      .replace('--display-font-family: var(--primary-family);', '--display-font-family: var(--font-fraunces), serif;')
      .replace('--h1-font-family: var(--primary-family);', '--h1-font-family: var(--display-font-family);')
      .replace('--h2-font-family: var(--primary-family);', '--h2-font-family: var(--display-font-family);'),
  );
  fs.appendFileSync(path.join(three, 'src/styles/base.css'), '\n.footer { font-family: inherit; }\ncode { font-family: var(--mono-family); }\n');
  const main = service.read(three, all);
  const replacePlan = service.previewChange(
    three,
    {
      kind: 'replace',
      revision: main.value.revision,
      cssVariable: '--font-fraunces',
      family: 'Inter',
      fallback: 'serif',
      source: { kind: 'online', provider: 'fontsource', weights: [400, 600], italic: false, subsets: ['latin'] },
      deleteFiles: false,
    },
    all,
  );

  // A page asking for a font that is not set up, for the add window and its review.
  const site = copySite(parent, 'site');
  edit(path.join(site, 'src/components/utility/BaseHead.astro'), (text) =>
    text.replace('<Font cssVariable="--font-inter" preload />', '<Font cssVariable="--font-inter" preload />\n<Font cssVariable="--font-clash" />'),
  );
  const broken = service.read(site, all);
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
  const inspection = await service.inspect(site, { paths: files.map(([name]) => path.join(dropped, name)), projectFiles: [] }, all);
  const ready = inspection.value.files[0];
  const plan = service.preview(
    site,
    {
      revision: broken.value.revision,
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
  check(
    'the fixtures describe',
    main.ok && broken.ok && old.ok && inspection.ok && plan.ok && replacePlan.ok,
    JSON.stringify([main.ok, broken.ok, old.ok, inspection.ok, plan.ok, replacePlan.ok, replacePlan.ok ? '' : replacePlan.error]),
  );
  const catalog = parseCatalog(JSON.parse(fs.readFileSync(repoPath('test/fixtures/fonts/fontsourceCatalog.json'), 'utf8')));
  const inter = repoPath('studio/test/fixtures/site/src/assets/fonts/inter-regular.woff2');
  return {
    panels: [
      { name: 'main', state: main.value, look: false },
      { name: 'broken', state: broken.value, look: false },
      { name: 'look', state: old.value, look: true },
    ],
    inspection: inspection.value,
    plan: plan.value,
    changePlan: replacePlan.value,
    catalog: { fetchedMs: Date.UTC(2026, 10, 30), families: catalog.families },
    preview: fontBase64([inter]),
    samples: {
      '--font-fraunces': fontBase64(['/System/Library/Fonts/Supplemental/Georgia.ttf', inter]),
      '--font-dm-mono': fontBase64(['/System/Library/Fonts/Supplemental/Courier New.ttf', inter]),
      '--font-instrument-sans': fontBase64([inter]),
      '--font-inter': fontBase64([inter]),
    },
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
  // A failing step names itself, so a failure says where the probe stopped.
  const js = async (code) => { try { return await win.webContents.executeJavaScript(code); } catch (error) { throw new Error(code.slice(0, 160) + ' :: ' + error); } };
  const until = async (code) => { for (let attempt = 0; attempt < 100; attempt++) { const value = await js(code); if (value) { return value; } await wait(50); } return undefined; };
  const shot = async (name, selector) => {
    if (SHOTS === '') { return; }
    fs.mkdirSync(SHOTS, { recursive: true });
    const box = selector === undefined ? undefined : await js('(() => { const r = document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect(); return { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height) }; })()');
    fs.writeFileSync(path.join(SHOTS, name + '.png'), (await win.webContents.capturePage(box)).toPNG());
  };
  await until('document.querySelectorAll("[data-fonts-screen]").length === 3');
  const main = '[data-panel=main]';
  const q = (selector) => JSON.stringify(selector);
  await until('[...document.querySelectorAll(' + q(main + ' [data-font]') + ')].every((card) => card.dataset.sample === "ready")');
  await wait(300);
  const screen = await js('(() => { const panel = document.querySelector(' + q(main) + '); const broken = document.querySelector("[data-panel=broken]"); const look = document.querySelector("[data-panel=look]"); const cards = [...panel.querySelectorAll("[data-font]")]; return { cards: cards.map((card) => card.dataset.font), names: cards.map((card) => getComputedStyle(card.querySelector(".fonts-card-name")).fontFamily), drawn: cards.map((card) => document.fonts.check("16px " + getComputedStyle(card.querySelector(".fonts-card-name")).fontFamily.split(",")[0])), facts: cards.map((card) => card.querySelector(".fonts-card-title").textContent), problems: [...panel.querySelectorAll("[data-problem]")].map((each) => each.dataset.problem), attention: panel.textContent.includes("Needs attention"), primaryButtons: panel.querySelectorAll("button.primary").length, add: !!panel.querySelector("[data-action=add]"), brokenProblems: [...broken.querySelectorAll("[data-problem]")].map((each) => each.dataset.problem), brokenFix: !!broken.querySelector(".fonts-finding button"), lookAdd: !!look.querySelector("[data-action=add]"), lookText: look.textContent }; })()');
  await shot('fonts-screen-three-fonts', main);
  await shot('fonts-screen-look-only', '[data-panel=look]');
  await js('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] .fonts-card-head') + ').click()');
  await until('document.querySelector(' + q(main + ' .fonts-weights') + ')');
  await wait(300);
  const opened = await js('(() => { const card = document.querySelector(' + q(main + ' [data-font="--font-fraunces"]') + '); const chips = [...card.querySelectorAll(".fonts-weight")]; return { chips: chips.map((chip) => [chip.textContent, chip.getAttribute("aria-pressed"), getComputedStyle(chip).fontWeight]), sample: getComputedStyle(card.querySelector("[data-sample-text]")).fontFamily, actions: [...card.querySelectorAll("[data-action]")].map((each) => each.dataset.action) }; })()');
  await js('document.querySelector(' + q(main + ' .fonts-sample-input') + ').focus()');
  await win.webContents.insertText('Spring collection, now in store');
  await wait(300);
  const typed = await js('document.querySelector(' + q(main + ' [data-sample-text]') + ').textContent');
  await shot('fonts-card-weights-and-sample', main);
  // Replace: the add window in replace mode, online search after the one-time notice, a picked family drawn in itself.
  await js('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-action=replace]') + ').click()');
  await until('document.querySelector(".fonts-dialog")');
  const replaceTitle = await js('document.querySelector(".fonts-dialog .modal-header").textContent');
  await js('[...document.querySelectorAll(".fonts-dialog button")].find((b) => b.textContent === "Online font").click()');
  await until('document.querySelector(".fonts-dialog .fonts-search-on")');
  await js('document.querySelector(".fonts-dialog .fonts-search-on").click()');
  const notice = await until('[...document.querySelectorAll("dialog, [role=dialog], [role=alertdialog]")].map((d) => d.textContent).find((text) => text.includes("Fontsource") && text.includes("network address"))');
  await wait(400);
  await shot('fonts-online-notice');
  await js('[...document.querySelectorAll("button")].find((b) => b.textContent === "Search Fontsource" && !b.classList.contains("fonts-search-on")).click()');
  await until('document.querySelector(".fonts-dialog input[type=search]")');
  await js('document.querySelector(".fonts-dialog input[type=search]").focus()');
  await win.webContents.insertText('inter');
  const results = await until('document.querySelectorAll(".fonts-dialog [data-result]").length > 0 && [...document.querySelectorAll(".fonts-dialog [data-result]")].map((r) => r.dataset.result)');
  await js('document.querySelector(".fonts-dialog [data-result=inter]").click()');
  await until('document.querySelector(".fonts-dialog [data-online-preview=ready]")');
  await wait(300);
  const pickedFont = await js('getComputedStyle(document.querySelector(".fonts-dialog .fonts-online-name")).fontFamily');
  await shot('fonts-replace-search', '.fonts-dialog');
  await js('[...document.querySelectorAll(".fonts-dialog .modal-footer button")].find((b) => b.textContent === "Review changes").click()');
  const replaceReview = await until('document.querySelector(".fonts-dialog .fonts-review") && [...document.querySelectorAll(".fonts-dialog .fonts-change")].map((c) => c.dataset.change)');
  const replaceConfirm = await js('[...document.querySelectorAll(".fonts-dialog .modal-footer button.primary")].map((b) => b.textContent)');
  await wait(500);
  await shot('fonts-replace-review', '.fonts-dialog');
  await js('document.querySelector(".fonts-dialog .modal-footer button").click()');
  await js('[...document.querySelectorAll(".fonts-dialog .modal-footer button")].find((b) => b.textContent === "Cancel").click()');
  await until('!document.querySelector(".fonts-dialog")');
  // Add a font, from the page that asks for a font that is not set up: its fix, files, review and online search.
  await js('document.querySelector("[data-panel=broken] .fonts-finding button").click()');
  await until('document.querySelector(".fonts-dialog .fonts-drop")');
  await js('document.querySelector(".fonts-dialog .fonts-drop button").click()');
  const faces = await until('document.querySelectorAll(".fonts-dialog .fonts-face[data-face]").length >= 4 && [...document.querySelectorAll(".fonts-dialog .fonts-face[data-face]")].map((f) => f.dataset.face)');
  await wait(600);
  await shot('fonts-add-upload', '.fonts-dialog');
  await js('[...document.querySelectorAll(".fonts-dialog .modal-footer button")].find((b) => b.textContent === "Review changes").click()');
  const review = await until('document.querySelector(".fonts-dialog .fonts-review") && [...document.querySelectorAll(".fonts-dialog .fonts-change")].map((c) => c.dataset.change)');
  const highlighted = await js('document.querySelectorAll(".fonts-dialog .fonts-review .code-token").length');
  await wait(600);
  await shot('fonts-add-review', '.fonts-dialog');
  await js('document.querySelector(".fonts-dialog .modal-footer button").click()');
  await until('document.querySelector(".fonts-dialog .fonts-drop")');
  await js('[...document.querySelectorAll(".fonts-dialog button")].find((b) => b.textContent === "Online font").click()');
  // This panel's screen opened before search was turned on: one click turns it on, with no second notice.
  await until('document.querySelector(".fonts-dialog .fonts-search-on")');
  await js('document.querySelector(".fonts-dialog .fonts-search-on").click()');
  const noticeAgain = await js('[...document.querySelectorAll("dialog, [role=dialog], [role=alertdialog]")].some((d) => d.textContent.includes("network address"))');
  await until('document.querySelector(".fonts-dialog input[type=search]")');
  // The search starts from the name the dropped files gave; typing over it searches anew.
  await js('document.querySelector(".fonts-dialog input[type=search]").select()');
  await win.webContents.insertText('sans');
  const found = await until('document.querySelectorAll(".fonts-dialog [data-result]").length > 0');
  if (!found) { throw new Error('no results: ' + (await js('document.querySelector(".fonts-dialog").textContent.slice(0, 400) + " | " + document.querySelector(".fonts-dialog input[type=search]").value'))); }
  await js('document.querySelector(".fonts-dialog [data-result]").click()');
  await until('document.querySelector(".fonts-dialog [data-online-preview=ready]")');
  await wait(500);
  await shot('fonts-add-online', '.fonts-dialog');
  // Fills, not borders: no box of the screen or the window's body draws one. The app's shared controls (buttons,
  // fields, dropdown triggers) keep their own look and are not this screen's to change.
  const borders = await js('[...document.querySelectorAll("[data-fonts-screen] *, .fonts-dialog-body *")].filter((e) => !e.closest("button, input, .dd-trigger, .ui-search")).filter((e) => { const s = getComputedStyle(e); return ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(s["border" + side + "Width"]) > 0 && s["border" + side + "Style"] !== "none"); }).map((e) => e.className).slice(0, 10)');
  console.log('RESULT ' + JSON.stringify({ noticeAgain, screen, opened, typed, replaceTitle, notice: !!notice, results, pickedFont, replaceReview, replaceConfirm, faces, review, highlighted, borders }));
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
  // A throwaway profile and the mock keychain: the probe never reads the person's app data or their keychain.
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-fonts-screen-profile-'));
  const run = spawnSync(electronPath, [probe, '--use-mock-keychain', `--user-data-dir=${profile}`], { encoding: 'utf8', timeout: 120_000, env: environment });
  fs.rmSync(profile, { recursive: true, force: true });
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 2000));
  } else {
    const seen = JSON.parse(line.slice('RESULT '.length));
    if (seen.error !== undefined) {
      check('the host page drew', false, `${seen.error}\n${seen.logs.join('\n').slice(0, 2000)}`);
    } else {
      const { screen, opened } = seen;
      check(
        'three cards, one per font',
        JSON.stringify(screen.cards) === JSON.stringify(['--font-fraunces', '--font-dm-mono', '--font-instrument-sans']),
        JSON.stringify(screen.cards),
      );
      check(
        'each name is drawn in its own font',
        screen.names.every((name) => name.replace(/^"/, '').startsWith('stacki-preview-')) && screen.drawn.every(Boolean),
        JSON.stringify([screen.names, screen.drawn]),
      );
      check(
        'weights read as words',
        screen.facts[0].includes('Regular') && screen.facts[0].includes('Semibold') && screen.facts[0].includes('Italic'),
        screen.facts[0],
      );
      check(
        'roles read as plain uses',
        screen.facts[0].includes('Used for headings') && screen.facts[2].includes('body text') && screen.facts[1].includes('code'),
        JSON.stringify(screen.facts),
      );
      check(
        'no technical variable on a closed card',
        screen.facts.every((text) => !text.includes('--font')),
        JSON.stringify(screen.facts),
      );
      check('inherit is not a problem, and no empty section shows', screen.problems.length === 0 && !screen.attention, JSON.stringify(screen.problems));
      check('the add button is a quiet one and no blue button shows on the screen', screen.add && screen.primaryButtons === 0, String(screen.primaryButtons));
      check(
        'a page asking for a missing font is listed first, with its fix',
        screen.brokenProblems[0] === 'tag-not-configured' && screen.brokenFix,
        JSON.stringify(screen.brokenProblems),
      );
      check('a look-only role sees no add button', !screen.lookAdd);
      check('and is told why', screen.lookText.includes('Look only'), screen.lookText.slice(0, 300));
      check(
        'the opened card shows the nine weights and italic, loaded ones pressed',
        opened.chips.length === 10 &&
          opened.chips
            .filter((chip) => chip[1] === 'true')
            .map((chip) => chip[0])
            .join(',') === 'Regular,Semibold,Italic',
        JSON.stringify(opened.chips),
      );
      check(
        'each weight chip is drawn in its weight',
        opened.chips.slice(0, 9).every((chip, index) => chip[2] === String((index + 1) * 100)),
        JSON.stringify(opened.chips.map((chip) => chip[2])),
      );
      check(
        'the sample is drawn in the font, with the person’s text',
        opened.sample.replace(/^"/, '').startsWith('stacki-preview-') && seen.typed === 'Spring collection, now in store',
        `${opened.sample} ${seen.typed}`,
      );
      check('the card offers replace and remove', opened.actions.includes('replace') && opened.actions.includes('remove'), JSON.stringify(opened.actions));
      check('replace opens the add window in replace mode', seen.replaceTitle === 'Replace Fraunces', seen.replaceTitle);
      check('online search asks first, in the app’s own dialog', seen.notice);
      check('and only once', !seen.noticeAgain);
      check('search filters the stored list', JSON.stringify(seen.results) === JSON.stringify(['inter', 'inter-tight']), JSON.stringify(seen.results));
      check('a picked family is drawn in itself', seen.pickedFont.replace(/^"/, '').startsWith('stacki-preview-'), seen.pickedFont);
      check(
        'the replace review lists the config change',
        JSON.stringify(seen.replaceReview) === JSON.stringify(['edit-config']),
        JSON.stringify(seen.replaceReview),
      );
      check('only the review’s confirm is blue', seen.replaceConfirm.length === 1, JSON.stringify(seen.replaceConfirm));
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

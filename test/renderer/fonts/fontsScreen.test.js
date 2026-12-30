// The Fonts screen and its windows, drawn by Chromium with the app's own stylesheets.
//
//   node test/renderer/fonts/fontsScreen.test.js
//
// Goal: in real layout at the Settings panel's width (and a wide one), the screen lists a site's fonts as one
// row each (closed by default): the "Aa" and the name drawn in the font itself (bytes the host checked, through
// FontFace, never a remote stylesheet), one quiet summary line and role chips. Each row is one surface: hovering
// it lights the row edge to edge, the trigger inside draws no fill of its own, no text is clipped, and the "Aa"
// tile stays distinct from the hover fill. One card opens at a time, and the card is ONE surface: its details continue
// under the header on the same fill with no nested filled container and no sample text or size slider anywhere. The
// details open with the Props panel's fields (label above, full-width filled input): Name, Variable, Weights and
// Styles as multi-selects listing only what the font comes in, Provider; then where it is used (closed to a count,
// grouped by file, growing as it scrolls, a row opens the file), Advanced (closed; the fallbacks field and flat
// groups shown in place, each field with its "?", subsets and features as multi-selects, the owner's variable axes as
// friendly-named number fields), and Replace with the rest in a menu. The `{}` button shows the entry's code highlighted and switching back keeps what was open.
// Font files nothing sets up are grouped by family into one row with its files' faces drawn in themselves (a
// damaged one stays a plain "Aa"), a visible "Set up" that opens Add a font with those files, and a Google link
// row with "Move to Astro fonts" and its code. A look-only role sees every button off with the reason in a tip.
// Replace, online search and the add window still work as before. Nothing draws a border.
// Methodology: copies of the Lumos test site (studio/test/fixtures/site) are described by the real service in
// Node: one with Fraunces (the owner's entry: a weight range, fallbacks and Google's variable axes), DM Mono and
// Instrument Sans set up through Google Fonts with Lumos roles pointing at them, loose Inter files and a Google
// link; one asking for a font that is not set up. The states, the loose files' samples as the service read them,
// a real inspection, a real setup plan and a real replace plan are handed to a host page
// (test/helpers/fontsScreenHost.tsx), bundled fresh from source and served from 127.0.0.1 to a hidden Electron
// window with a throwaway profile. Hover is a real pointer move through the DevTools protocol. The cards are
// drawn from local font files (macOS's Georgia and Courier New stand in for Fraunces and DM Mono when present,
// the fixture's Inter otherwise), so nothing contacts a provider. Set FONTS_SHOTS to a folder to keep a
// screenshot of each step. Every wait is a bounded poll. Nothing touches a real project.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const esbuild = require('esbuild');
const { spawnSync } = require('node:child_process');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { hostsIn } = require('../../helpers/urlHosts.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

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
    {
      name: "Fraunces",
      cssVariable: "--font-fraunces",
      provider: fontProviders.google(),
      weights: ["300 700"],
      styles: ["normal", "italic"],
      subsets: ["latin"],
      // The owner's fallbacks and axes: optical size, softness and wonk.
      fallbacks: ["Georgia", "serif"],
      options: { experimental: { variableAxis: { opsz: [[9, 144]], SOFT: [[0, 100]], WONK: [[0, 1]] } } },
    },
    { name: "DM Mono", cssVariable: "--font-dm-mono", provider: fontProviders.google(), weights: [400, 500], styles: ["normal"], subsets: ["latin"], fallbacks: ["monospace"] },
    { name: "Instrument Sans", cssVariable: "--font-instrument-sans", provider: fontProviders.google(), weights: [400, 500, 700], styles: ["normal"], subsets: ["latin"], fallbacks: ["sans-serif"] },
  ],
});
`;

function copySite(parent, name) {
  const site = path.join(parent, name);
  // Never its packages: where node_modules is a link (a worktree borrowing another checkout's), the copy would keep the
  // link, and the Astro version written below would overwrite the real package.
  fs.cpSync(repoPath('studio/test/fixtures/site'), site, { recursive: true, filter: (from) => path.basename(from) !== 'node_modules' });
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
    variableAxes: async () => ({ ok: false, error: { code: 'online-unreachable' } }),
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
  // A Google Fonts stylesheet the site imports, and Inter files nothing sets up: a bold copy and a damaged italic.
  edit(path.join(three, 'src/styles/base.css'), (text) => `@import url("https://fonts.googleapis.com/css2?family=Roboto:wght@400;700&display=swap");\n${text}`);
  const fontsFolder = path.join(three, 'src/assets/fonts');
  fs.copyFileSync(path.join(fontsFolder, 'inter-regular.woff2'), path.join(fontsFolder, 'inter-bold.woff2'));
  fs.writeFileSync(path.join(fontsFolder, 'inter-italic.woff2'), Buffer.from('wOF2 but not really a font file at all'));
  const main = service.read(three, all);
  const fileSamples = {};
  for (const other of main.value?.other ?? []) {
    if (other.kind !== 'loose-file') {
      continue;
    }
    const sample = await service.fileSample(three, { file: other.file }, all);
    const face = sample.ok && sample.value.kind === 'faces' ? sample.value.faces[0] : undefined;
    fileSamples[other.file] =
      face === undefined
        ? { reason: sample.ok && sample.value.kind === 'missing' ? sample.value.reason : 'unreadable' }
        : { weight: face.weight, style: face.style, bytes: Buffer.from(face.bytes).toString('base64') };
  }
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
  removeFolder(parent);
  check(
    'the fixtures describe',
    main.ok && broken.ok && old.ok && inspection.ok && plan.ok && replacePlan.ok,
    JSON.stringify([main.ok, broken.ok, old.ok, inspection.ok, plan.ok, replacePlan.ok, replacePlan.ok ? '' : replacePlan.error]),
  );
  const catalog = parseCatalog(JSON.parse(fs.readFileSync(repoPath('test/fixtures/fonts/fontsourceCatalog.json'), 'utf8')));
  const inter = repoPath('studio/test/fixtures/site/src/assets/fonts/inter-regular.woff2');
  return {
    panels: [
      // FONTS_PANEL_WIDTH draws the main panel at another width (280, 340, 380) for screenshots; 320 is the Settings panel's.
      { name: 'main', state: main.value, look: false, width: Number(process.env.FONTS_PANEL_WIDTH ?? 320) },
      { name: 'wide', state: main.value, look: false, width: 560 },
      { name: 'broken', state: broken.value, look: false },
      { name: 'look', state: old.value, look: true },
      { name: 'lookMain', state: main.value, look: true },
    ],
    fileSamples,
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
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const SHOTS = ${JSON.stringify(process.env.FONTS_SHOTS ?? '')};
app.on('window-all-closed', () => {});
const logs = [];
const { MOTION_SETTLED_EXPRESSION, pollUntil, waitForSteady } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
app.whenReady().then(async () => { try {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const file = path.join(DIRECTORY, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(DIRECTORY) || !fs.existsSync(file)) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' });
    response.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const win = new BrowserWindow({ show: false, width: 1500, height: 2600, backgroundColor: '#1e1e1e', webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true }, paintWhenInitiallyHidden: true });
  win.webContents.on('console-message', (event, level, message) => { logs.push(message); });
  await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
  // The DevTools protocol moves a real pointer, so :hover applies as it does under a mouse.
  win.webContents.debugger.attach('1.3');
  // A failing step names itself, so a failure says where the probe stopped.
  const js = async (code) => { try { return await win.webContents.executeJavaScript(code); } catch (error) { throw new Error(code.slice(0, 160) + ' :: ' + error); } };
  const until = async (code) => { const outcome = await pollUntil({ what: code.slice(0, 120), read: () => js(code), until: Boolean }); return outcome.kind === 'reached' ? outcome.value : undefined; };
  // Polls until the expected state holds and returns the last value seen either way, so the
  // check that follows reports what was drawn instead of the probe stopping at a thrown wait.
  const seek = async (code, expected) => (await pollUntil({ what: code.slice(0, 120), read: () => js(code), until: expected })).value;
  // Reads a value once it has stopped changing: samples drawn, a highlight applied, a layout after a click.
  const steady = (code) => waitForSteady({ what: code.slice(0, 120), read: () => js(code), until: () => true });
  // No popup still opening and no finite transition still running: a hover fill or a dialog drawn in full.
  const motionSettled = () => pollUntil({ what: 'motion settled', read: () => js(MOTION_SETTLED_EXPRESSION), until: Boolean });
  const shot = async (name, selector) => {
    if (SHOTS === '') { return; }
    fs.mkdirSync(SHOTS, { recursive: true });
    const box = selector === undefined ? undefined : await js('(() => { const e = document.querySelector(' + JSON.stringify(selector) + '); e.scrollIntoView({ block: "start" }); const r = e.getBoundingClientRect(); const top = Math.max(0, Math.floor(r.y)); return { x: Math.floor(r.x), y: top, width: Math.ceil(r.width), height: Math.min(Math.ceil(r.height), innerHeight - top) }; })()');
    // A screenshot that cannot be taken (an area outside the window) is noted, never the test's failure.
    try { fs.writeFileSync(path.join(SHOTS, name + '.png'), (await capturePageRetrying(win.webContents, box)).toPNG()); } catch (error) { logs.push('shot ' + name + ': ' + error); }
  };
  await until('document.querySelectorAll("[data-fonts-screen]").length === 5');
  const main = '[data-panel=main]';
  const q = (selector) => JSON.stringify(selector);
  await until('[...document.querySelectorAll(' + q(main + ' [data-font]') + ')].every((card) => card.dataset.sample === "ready")');
  await until('[...document.querySelectorAll(' + q(main + ' [data-loose]') + ')].every((row) => row.dataset.sample !== "loading")');
  await motionSettled();
  const screen = await steady('(() => { const panel = document.querySelector(' + q(main) + '); const broken = document.querySelector("[data-panel=broken]"); const look = document.querySelector("[data-panel=look]"); const cards = [...panel.querySelectorAll("[data-font]")]; return { cards: cards.map((card) => card.dataset.font), open: cards.filter((card) => card.dataset.open === "true").length, details: panel.querySelectorAll("[data-details]").length, names: cards.map((card) => getComputedStyle(card.querySelector(".fonts-card-name")).fontFamily), drawn: cards.map((card) => document.fonts.check("16px " + getComputedStyle(card.querySelector(".fonts-card-name")).fontFamily.split(",")[0])), facts: cards.map((card) => card.querySelector("[data-summary]").textContent), roles: cards.map((card) => [...card.querySelectorAll(".fonts-role-chip")].map((chip) => chip.textContent)), problems: [...panel.querySelectorAll("[data-problem]")].map((each) => each.dataset.problem), attention: panel.textContent.includes("Needs attention"), primaryButtons: panel.querySelectorAll("button.primary").length, add: !!panel.querySelector("[data-action=add]"), brokenProblems: [...broken.querySelectorAll("[data-problem]")].map((each) => each.dataset.problem), brokenFix: !!broken.querySelector(".fonts-finding button"), lookAdd: !!look.querySelector("[data-action=add]"), lookText: look.textContent, otherInfoIcons: panel.querySelectorAll("[data-other-section] .seo-section-head .settings-info").length }; })()');
  await shot('after-collapsed-narrow', main);
  await shot('after-collapsed-wide', '[data-panel=wide]');
  // One surface per row: a real pointer over the first row, then the row, its trigger and its tile are measured.
  const measureRow = async (selector) => {
    const box = await js('(() => { const r = document.querySelector(' + q(selector) + ').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()');
    const before = await js('getComputedStyle(document.querySelector(' + q(selector) + ')).backgroundColor');
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
    // The hover fill is a transition: wait until it has run and the row's fill has stopped changing.
    await motionSettled();
    await steady('getComputedStyle(document.querySelector(' + q(selector) + ')).backgroundColor');
    const seen = await js('(() => { const row = document.querySelector(' + q(selector) + '); const rect = row.getBoundingClientRect(); const style = getComputedStyle(row); const trigger = row.querySelector(".ui-row-trigger") ?? row; const triggerRect = trigger.getBoundingClientRect(); const inner = [...row.querySelectorAll("*")].filter((each) => !each.closest(".ui-row-tile, .fonts-role-chip, .prop-expr-toggle, .fonts-setup, .more-menu-button, input, .fonts-loose-face, .skeleton")).filter((each) => { const fill = getComputedStyle(each).backgroundColor; return fill !== "rgba(0, 0, 0, 0)" && fill !== "transparent"; }).map((each) => each.className); const texts = [...row.querySelectorAll(".fonts-card-name, [data-summary], .fonts-loose-names")]; const clipped = texts.filter((each) => { const r = each.getBoundingClientRect(); return r.bottom > rect.bottom - 2 || r.top < rect.top + 2 || each.scrollHeight > each.clientHeight + 1; }).map((each) => each.className); const tile = row.querySelector(".ui-row-tile"); return { hover: style.backgroundColor, radius: style.borderTopLeftRadius, rect: [rect.left, rect.top, rect.width, rect.height], trigger: [triggerRect.left, triggerRect.top, triggerRect.width, triggerRect.height], triggerFill: getComputedStyle(trigger).backgroundColor, triggerRadius: getComputedStyle(trigger).borderTopLeftRadius, inner, clipped, tile: tile === null ? undefined : getComputedStyle(tile).backgroundColor, panel: getComputedStyle(document.querySelector(' + q(main) + ')).backgroundColor }; })()');
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
    await motionSettled();
    await seek('getComputedStyle(document.querySelector(' + q(selector) + ')).backgroundColor', (fill) => fill === before);
    return { before, ...seen };
  };
  const hoverFont = await measureRow(main + ' [data-font="--font-dm-mono"]');
  const hoverLoose = await measureRow(main + ' [data-loose]');
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
  await js('document.querySelector(' + q(main + ' [data-font="--font-dm-mono"] [data-row-trigger]') + ').focus()');
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 });
  // Open Fraunces, then DM Mono: one card open at a time.
  await js('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-row-trigger]') + ').click()');
  await until('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-weights-fields]') + ')');
  await js('document.querySelector(' + q(main + ' [data-font="--font-dm-mono"] [data-row-trigger]') + ').click()');
  await until('document.querySelector(' + q(main + ' [data-font="--font-dm-mono"] [data-weights-fields]') + ')');
  const oneOpen = await js('document.querySelectorAll(' + q(main + ' [data-font][data-open=true]') + ').length');
  await js('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-row-trigger]') + ').click()');
  await until('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-weights-fields]') + ')');
  await motionSettled();
  const opened = await steady('(() => { const card = document.querySelector(' + q(main + ' [data-font="--font-fraunces"]') + '); const rect = (e) => e === null ? undefined : e.getBoundingClientRect(); const fieldOf = (name) => { const field = card.querySelector("[data-choice-field=" + name + "], [data-name-row=" + name + "]"); if (field === null) { return undefined; } const label = field.querySelector(":scope > label"); const control = field.querySelector(":scope > .dd-trigger, :scope input, :scope > .dd-trigger"); return { text: field.querySelector(".dd-label")?.textContent, value: field.querySelector("input")?.value, stacked: rect(label).bottom <= rect(control).top + 1, fullWidth: Math.abs(rect(control).width - rect(field).width) < 2, fill: getComputedStyle(control).backgroundColor, help: !!label.querySelector("[data-field-help]"), icon: !!label.querySelector(".prop-label-icon") }; }; const surface = card.querySelector(".fonts-item-body"); const nested = [...card.querySelectorAll(".fonts-item-slot, .fonts-item-clip, .fonts-item-body, .fonts-details, [data-section], .fonts-settings, .fonts-group, .fonts-name-fields, .fonts-choice-fields")].filter((e) => { const fill = getComputedStyle(e).backgroundColor; return fill !== "rgba(0, 0, 0, 0)" && fill !== "transparent"; }).map((e) => e.className); return { name: fieldOf("name"), variable: fieldOf("variable"), weights: fieldOf("weights"), styles: fieldOf("styles"), provider: fieldOf("provider"), nested, cardFill: getComputedStyle(card).backgroundColor, bodyTop: rect(surface).top - rect(card.querySelector(".fonts-row")).bottom, sample: card.querySelectorAll("[data-sample-text], .fonts-preview, .fonts-size, [role=slider]").length, chips: card.querySelectorAll(".fonts-strip-chip, [data-weights-summary], [data-roles-list], [data-more-roles]").length, namesTitle: !!card.querySelector("[data-detail-section]"), sections: [...card.querySelectorAll("[data-section]")].map((each) => each.dataset.section), actions: [...card.querySelectorAll("[data-action]")].map((each) => each.dataset.action), removeButton: !!card.querySelector("[data-action=remove]"), usageList: !!card.querySelector("[data-usage-list]"), usageToggle: card.querySelector("[data-usage-toggle]")?.textContent, advancedRows: !!card.querySelector("[data-advanced-rows]"), overflow: [...card.querySelectorAll("*")].filter((e) => e.getClientRects().length > 0 && e.getBoundingClientRect().right > rect(card).right + 1).map((e) => e.className).slice(0, 6) }; })()');
  // The Weights menu, on DM Mono (Fraunces loads a variable range, so its field is off): only the weights the font
  // comes in, the loaded ones checked.
  await js('document.querySelector(' + q('[data-panel=wide] [data-font="--font-dm-mono"] [data-row-trigger]') + ').click()');
  await until('document.querySelector(' + q('[data-panel=wide] [data-font="--font-dm-mono"] [data-weights-fields]') + ')');
  await motionSettled();
  await js('document.querySelector(' + q('[data-panel=wide] [data-font="--font-dm-mono"] [data-choice-field=weights] .dd-trigger') + ').click()');
  const weightMenu = await until('document.querySelector(".dd-popup [aria-multiselectable]") && [...document.querySelectorAll(".dd-popup [role=option]")].map((row) => [row.querySelector(".dd-option-label")?.textContent, row.getAttribute("aria-selected")])');
  await motionSettled();
  await shot('after-weights-menu');
  await js('document.querySelector(' + q('[data-panel=wide] [data-font="--font-dm-mono"] [data-choice-field=weights] .dd-trigger') + ').dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');
  await until('!document.querySelector(".dd-popup [aria-multiselectable]") || getComputedStyle(document.querySelector(".dd-popup")).opacity === "0"');
  await shot('after-expanded-narrow', main);
  // Where it is used: grouped by file, a line opens the file there.
  await js('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-usage-toggle]') + ').click()');
  await until('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-usage-list]') + ')');
  const usage = await js('(() => { const list = document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-usage-list]') + '); const style = getComputedStyle(list); const files = [...list.querySelectorAll("[data-usage-file]")].map((each) => each.dataset.usageFile); const rows = [...list.querySelectorAll(".fonts-usage-row")].map((row) => ({ icon: !!row.querySelector(".fonts-usage-icon svg, .fonts-usage-icon .file-type-icon"), name: row.querySelector(".fonts-usage-file-name")?.textContent, kind: row.querySelector(".fonts-usage-kind")?.textContent, columns: getComputedStyle(row).gridTemplateColumns.split(" ").length, border: getComputedStyle(row).borderTopWidth })); list.querySelector("button.fonts-usage-row").click(); return { files, rows, text: list.textContent, gutter: style.scrollbarGutter, overflow: style.overflowY, opened: window.fontsOpenedFiles.slice() }; })()');
  await shot('after-usage', main + ' [data-font="--font-fraunces"]');
  // Advanced: the owner's fallbacks, subsets and variable axes.
  await js('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-advanced-toggle]') + ').click()');
  await until('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-advanced-rows]') + ')');
  // Every group holds fewer than four fields, so none hides behind a disclosure: each is shown in place.
  await until('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-group-body=axes] [data-axis]') + ')');
  const groups = await steady('(() => { const card = document.querySelector(' + q(main + ' [data-font="--font-fraunces"]') + '); return [...card.querySelectorAll("[data-group]")].map((each) => ({ id: each.dataset.group, headings: each.querySelectorAll("h5, .fonts-group-heading, .fonts-group-head").length, marked: [...each.querySelectorAll("[data-setting]")].filter((setting) => setting.querySelector(".fonts-setting-head [data-group-mark]")).map((setting) => setting.dataset.setting), resets: [...each.querySelectorAll("[data-setting]")].filter((setting) => setting.querySelector(".fonts-setting-head [data-group-reset]")).map((setting) => setting.dataset.setting), fill: getComputedStyle(each).backgroundColor, border: getComputedStyle(each).borderTopWidth, toggles: each.querySelectorAll("[data-group-toggle]").length, settings: each.querySelectorAll("[data-setting]").length })); })()');
  const helps = await steady('(() => { const card = document.querySelector(' + q(main + ' [data-font="--font-fraunces"]') + '); return [...card.querySelectorAll(".props-field")].map((field) => (field.dataset.setting ?? field.dataset.choiceField ?? field.dataset.nameRow) + "=" + !!field.querySelector("[data-field-help]")); })()');
  const advanced = await steady('(() => { const card = document.querySelector(' + q(main + ' [data-font="--font-fraunces"]') + '); const rows = [...card.querySelectorAll("[data-setting]")]; return { rows: rows.map((row) => row.dataset.setting + ":" + (row.dataset.status ?? "")), fallbacks: [...card.querySelectorAll("[data-fallback]")].map((each) => each.dataset.fallback), subsets: card.querySelector("[data-setting=subsets] .dd-multi .dd-label")?.textContent, axes: [...card.querySelectorAll("[data-axis]")].map((row) => row.dataset.axis + ":" + [...row.querySelectorAll("input[type=number]")].map((input) => input.value).join("-")), axisNames: [...card.querySelectorAll("[data-axis] .fonts-axis-label")].map((each) => each.textContent), features: card.querySelector("[data-setting=featureSettings] .dd-multi .dd-label")?.textContent, presets: !!card.querySelector("[data-setting=unicodeRange] .dd-multi"), provider: card.querySelector("[data-setting=provider] .code-inline")?.textContent, previews: card.querySelectorAll("[data-fallback-preview], [data-axis-preview], [role=slider]").length, chips: card.querySelectorAll(".fonts-toggle, [data-feature], [data-unicode-preset]").length }; })()');
  await shot('after-advanced', main + ' [data-font="--font-fraunces"]');
  await shot('after-advanced-languages', main + ' [data-font="--font-fraunces"] [data-group=files]');
  await shot('after-advanced-axes', main + ' [data-font="--font-fraunces"] [data-group=axes]');
  await js('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-setting=featureSettings] .dd-trigger') + ').click()');
  await until('document.querySelector(".dd-popup [aria-multiselectable]")');
  await motionSettled();
  await shot('after-features-menu');
  await js('document.querySelector(".dd-popup .dd-search").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');
  await until('!document.querySelector(".dd-popup [aria-multiselectable]") || getComputedStyle(document.querySelector(".dd-popup")).opacity === "0"');
  await js('document.querySelector(' + q('[data-panel=wide] [data-font="--font-fraunces"] [data-row-trigger]') + ').click()');
  await until('document.querySelector(' + q('[data-panel=wide] [data-font="--font-fraunces"] [data-advanced-toggle]') + ')');
  await js('document.querySelector(' + q('[data-panel=wide] [data-font="--font-fraunces"] [data-advanced-toggle]') + ').click()');
  await until('document.querySelector(' + q('[data-panel=wide] [data-font="--font-fraunces"] [data-advanced-rows]') + ')');
  await motionSettled();
  await shot('after-advanced-wide-panel', '[data-panel=wide] [data-font="--font-fraunces"] [data-advanced-rows]');
  // An advanced edit opens Review changes for that one key.
  // The lowest optical size is typed into its number field, as a person would.
  await js('(() => { const input = document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-axis="opsz"] input[data-axis-end=min]') + '); input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "6"); input.dispatchEvent(new Event("input", { bubbles: true })); })()');
  await seek('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-axis="opsz"] input[data-axis-end=min]') + ').value', (value) => value === '6');
  const axisInvalid = await steady('(() => { const row = document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-axis="opsz"]') + '); const button = document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-setting=variableAxis] [data-draft-review]') + '); return { values: [...row.querySelectorAll("input[type=number]")].map((input) => input.value).join("–"), disabled: button?.disabled }; })()');
  await until('!document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-setting=variableAxis] [data-draft-review]') + ').disabled');
  await js('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-setting=variableAxis] [data-draft-review]') + ').click()');
  const advancedReview = await until('document.querySelector(".fonts-dialog, .modal") && document.querySelector(".modal .modal-header")?.textContent');
  await motionSettled();
  await shot('after-advanced-review');
  await js('[...document.querySelectorAll(".modal button")].find((b) => b.textContent === "Cancel")?.click()');
  await until('!document.querySelector(".modal")');
  // The {} view: the entry's code, highlighted; switching back keeps the open sections.
  await js('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-code-toggle]') + ').click()');
  await until('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-code-view]') + ')');
  await until('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] .cm-content') + ')');
  const codeView = await steady('(() => { const card = document.querySelector(' + q(main + ' [data-font="--font-fraunces"]') + '); const content = card.querySelector(".cm-content"); return { kind: card.querySelector("[data-code-view]").dataset.codeView, text: content?.textContent ?? "", colored: [...card.querySelectorAll(".cm-content span")].filter((span) => getComputedStyle(span).color !== getComputedStyle(content).color).length, detailsHidden: card.querySelector("[data-details]")?.closest(".fonts-item-body")?.hidden }; })()');
  await shot('after-code-view', main + ' [data-font="--font-fraunces"]');
  await js('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-code-toggle]') + ').click()');
  await until('!document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-code-view]') + ')');
  const kept = await js('(() => { const card = document.querySelector(' + q(main + ' [data-font="--font-fraunces"]') + '); return { advanced: !!card.querySelector("[data-advanced-rows]"), usage: !!card.querySelector("[data-usage-list]"), axis: card.querySelector("[data-axis=opsz] input[data-axis-end=min]")?.value }; })()');
  // Fonts not set up: one Inter row, each face drawn in itself, the damaged one plain, Set up visible.
  const loose = await js('(() => { const panel = document.querySelector(' + q(main) + '); const rows = [...panel.querySelectorAll("[data-loose]")]; const google = panel.querySelector("[data-other=google-link]"); return { rows: rows.map((row) => row.dataset.loose), faces: [...panel.querySelectorAll("[data-face-file]")].map((each) => each.dataset.faceFile.split("/").at(-1) + "=" + each.dataset.faceSample), names: rows[0]?.querySelector("[data-file-names]")?.textContent, setUp: rows[0]?.querySelector("[data-action=set-up]")?.disabled, samples: panel.querySelectorAll("[data-sample-text], [data-loose-sample]").length, google: google === null ? undefined : { move: google.querySelector("[data-action=move]")?.disabled, code: !!google.querySelector("[data-code-toggle]") } }; })()');
  await js('document.querySelector(' + q(main + ' [data-other=google-link] [data-code-toggle]') + ')?.click()');
  const googleCode = await steady('document.querySelector(' + q(main + ' [data-other=google-link] .code-block') + ')?.textContent ?? ""');
  await shot('after-not-set-up', main + ' [data-other-section]');
  const lookLoose = await js('(() => { const row = document.querySelector("[data-panel=lookMain] [data-loose]"); const wrap = row?.querySelector("[data-action=set-up]")?.closest(".tip-anchor"); return { disabled: row?.querySelector("[data-action=set-up]")?.disabled, reason: wrap?.querySelector(".info-hint-text")?.textContent ?? "" }; })()');
  await shot('after-look-only', '[data-panel=lookMain]');
  await js('document.querySelector(' + q(main + ' [data-loose] [data-action=set-up]') + ').click()');
  const setUpFaces = await until('document.querySelectorAll(".fonts-dialog .fonts-face[data-face]").length > 0 && [...document.querySelectorAll(".fonts-dialog .fonts-face[data-face]")].map((f) => f.dataset.face)');
  await motionSettled();
  await shot('after-set-up-dialog', '.fonts-dialog');
  await js('[...document.querySelectorAll(".fonts-dialog .modal-footer button")].find((b) => b.textContent === "Cancel").click()');
  await until('!document.querySelector(".fonts-dialog")');
  // Replace: the add window in replace mode, online search after the one-time notice, a picked family drawn in itself.
  await js('document.querySelector(' + q(main + ' [data-font="--font-fraunces"] [data-action=replace]') + ').click()');
  await until('document.querySelector(".fonts-dialog")');
  const replaceTitle = await js('document.querySelector(".fonts-dialog .modal-header").textContent');
  await js('[...document.querySelectorAll(".fonts-dialog button")].find((b) => b.textContent === "Online font").click()');
  await until('document.querySelector(".fonts-dialog .fonts-search-on")');
  await js('document.querySelector(".fonts-dialog .fonts-search-on").click()');
  const notice = await until('[...document.querySelectorAll("dialog, [role=dialog], [role=alertdialog]")].map((d) => d.textContent).find((text) => text.includes("Fontsource") && text.includes("network address"))');
  await motionSettled();
  await shot('fonts-online-notice');
  await js('[...document.querySelectorAll("button")].find((b) => b.textContent === "Search Fontsource" && !b.classList.contains("fonts-search-on")).click()');
  await until('document.querySelector(".fonts-dialog input[type=search]")');
  await js('document.querySelector(".fonts-dialog input[type=search]").focus()');
  await win.webContents.insertText('inter');
  const results = await until('document.querySelectorAll(".fonts-dialog [data-result]").length > 0 && [...document.querySelectorAll(".fonts-dialog [data-result]")].map((r) => r.dataset.result)');
  await js('document.querySelector(".fonts-dialog [data-result=inter]").click()');
  await until('document.querySelector(".fonts-dialog [data-online-preview=ready]")');
  await motionSettled();
  const pickedFont = await steady('getComputedStyle(document.querySelector(".fonts-dialog .fonts-online-name")).fontFamily');
  await shot('fonts-replace-search', '.fonts-dialog');
  await js('[...document.querySelectorAll(".fonts-dialog .modal-footer button")].find((b) => b.textContent === "Review changes").click()');
  const replaceReview = await until('document.querySelector(".fonts-dialog .fonts-review") && [...document.querySelectorAll(".fonts-dialog .fonts-change")].map((c) => c.dataset.change)');
  const replaceConfirm = await js('[...document.querySelectorAll(".fonts-dialog .modal-footer button.primary")].map((b) => b.textContent)');
  await motionSettled();
  await shot('fonts-replace-review', '.fonts-dialog');
  await js('document.querySelector(".fonts-dialog .modal-footer button").click()');
  await js('[...document.querySelectorAll(".fonts-dialog .modal-footer button")].find((b) => b.textContent === "Cancel").click()');
  await until('!document.querySelector(".fonts-dialog")');
  // Add a font, from the page that asks for a font that is not set up: its fix, files, review and online search.
  await js('document.querySelector("[data-panel=broken] .fonts-finding button").click()');
  await until('document.querySelector(".fonts-dialog .fonts-drop")');
  await js('document.querySelector(".fonts-dialog .fonts-drop button").click()');
  const faces = await until('document.querySelectorAll(".fonts-dialog .fonts-face[data-face]").length >= 4 && [...document.querySelectorAll(".fonts-dialog .fonts-face[data-face]")].map((f) => f.dataset.face)');
  await motionSettled();
  await shot('fonts-add-upload', '.fonts-dialog');
  await js('[...document.querySelectorAll(".fonts-dialog .modal-footer button")].find((b) => b.textContent === "Review changes").click()');
  const review = await until('document.querySelector(".fonts-dialog .fonts-review") && [...document.querySelectorAll(".fonts-dialog .fonts-change")].map((c) => c.dataset.change)');
  const highlighted = await js('document.querySelectorAll(".fonts-dialog .fonts-review .code-token").length');
  await motionSettled();
  await shot('fonts-add-review', '.fonts-dialog');
  await js('document.querySelector(".fonts-dialog .modal-footer button").click()');
  await until('document.querySelector(".fonts-dialog .fonts-drop")');
  await js('[...document.querySelectorAll(".fonts-dialog button")].find((b) => b.textContent === "Online font").click()');
  // Search was turned on in the other window: this one searches at once (or after one click), with no second notice.
  await until('document.querySelector(".fonts-dialog .fonts-search-on, .fonts-dialog input[type=search]")');
  await js('document.querySelector(".fonts-dialog .fonts-search-on")?.click()');
  const noticeAgain = await js('[...document.querySelectorAll("dialog, [role=dialog], [role=alertdialog]")].some((d) => d.textContent.includes("network address"))');
  await until('document.querySelector(".fonts-dialog input[type=search]")');
  // The search starts from the name the dropped files gave; typing over it searches anew.
  await js('document.querySelector(".fonts-dialog input[type=search]").select()');
  await win.webContents.insertText('sans');
  const found = await until('document.querySelectorAll(".fonts-dialog [data-result]").length > 0');
  if (!found) { throw new Error('no results: ' + (await js('document.querySelector(".fonts-dialog").textContent.slice(0, 400) + " | " + document.querySelector(".fonts-dialog input[type=search]").value'))); }
  await js('document.querySelector(".fonts-dialog [data-result]").click()');
  await until('document.querySelector(".fonts-dialog [data-online-preview=ready]")');
  await motionSettled();
  await shot('fonts-add-online', '.fonts-dialog');
  // Fills, not borders: no box of the screen or the window's body draws one. The app's shared controls (buttons,
  // fields, dropdown triggers) keep their own look and are not this screen's to change.
  const borders = await js('[...document.querySelectorAll("[data-fonts-screen] *, .fonts-dialog-body *")].filter((e) => !e.closest("button, input, .dd-trigger, .ui-search")).filter((e) => { const s = getComputedStyle(e); return ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(s["border" + side + "Width"]) > 0 && s["border" + side + "Style"] !== "none"); }).map((e) => e.className).slice(0, 10)');
  console.log('RESULT ' + JSON.stringify({ noticeAgain, screen, hoverFont, hoverLoose, oneOpen, usage, groups, helps, weightMenu, advanced, axisInvalid, advancedReview, codeView, kept, loose, googleCode, lookLoose, setUpFaces, opened, replaceTitle, notice: !!notice, results, pickedFont, replaceReview, replaceConfirm, faces, review, highlighted, borders }));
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
  removeFolder(profile);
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
        'three rows, one per font, all closed at first',
        JSON.stringify(screen.cards) === JSON.stringify(['--font-fraunces', '--font-dm-mono', '--font-instrument-sans']) &&
          screen.open === 0 &&
          screen.details === 0,
        JSON.stringify([screen.cards, screen.open, screen.details]),
      );
      check(
        'each name is drawn in its own font',
        screen.names.every((name) => name.replace(/^"/, '').startsWith('stacki-preview-')) && screen.drawn.every(Boolean),
        JSON.stringify([screen.names, screen.drawn]),
      );
      check(
        'a row says weights, styles and provider in one line',
        screen.facts[0].includes('Light to Bold') && screen.facts[0].includes('Italic') && screen.facts[0].includes('Google'),
        screen.facts[0],
      );
      check(
        'roles are chips',
        screen.roles[0].includes('Display') && screen.roles[1].includes('Code') && screen.roles[2].includes('Body'),
        JSON.stringify(screen.roles),
      );
      check(
        'no technical variable on a closed row',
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
      check('the not-set-up heading has no info icon', screen.otherInfoIcons === 0, String(screen.otherInfoIcons));
      // One surface per row (the owner's hover report).
      const channels = (color) => (color.match(/[\d.]+/g) ?? []).map(Number);
      // A color over another, as the screen composites them: each channel mixed by the top color's alpha.
      const over = (top, bottom) => {
        const [red, green, blue, alpha = 1] = channels(top);
        return [red, green, blue].map((channel, index) => channel * alpha + (bottom[index] ?? 0) * (1 - alpha));
      };
      const luminance = (color) =>
        color
          .map((value) => {
            const linear = value / 255;
            return linear <= 0.03928 ? linear / 12.92 : ((linear + 0.055) / 1.055) ** 2.4;
          })
          .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
      for (const [name, hover] of [
        ['font row', seen.hoverFont],
        ['not-set-up row', seen.hoverLoose],
      ]) {
        // A font row opens on a click, so it lights; a "not set up" row does nothing itself (its buttons do), so it does not.
        const opens = name === 'font row';
        check(
          `${name}: hovering lights the row itself only when it opens`,
          (hover.before !== hover.hover) === opens,
          JSON.stringify([hover.before, hover.hover]),
        );
        check(
          `${name}: nothing inside draws a second fill`,
          hover.inner.length === 0 && (!opens || hover.triggerFill === 'rgba(0, 0, 0, 0)'),
          JSON.stringify([hover.inner, hover.triggerFill]),
        );
        if (opens) {
          check(
            `${name}: the trigger spans the row's full height at the row's radius`,
            Math.abs(hover.trigger[1] - hover.rect[1]) < 1 && Math.abs(hover.trigger[3] - hover.rect[3]) < 1 && hover.triggerRadius === hover.radius,
            JSON.stringify([hover.rect, hover.trigger, hover.radius, hover.triggerRadius]),
          );
        }
        check(`${name}: no text is clipped`, hover.clipped.length === 0, JSON.stringify(hover.clipped));
        const panel = over(hover.panel, [0, 0, 0]);
        const row = over(hover.hover, panel);
        const tile = over(hover.tile, row);
        const ratio = (luminance(row) + 0.05) / (luminance(tile) + 0.05);
        check(
          `${name}: the tile stays distinct from the hover fill`,
          ratio >= 1.08,
          `contrast ${ratio.toFixed(3)} ${JSON.stringify([hover.hover, hover.tile])}`,
        );
      }
      check('one card open at a time', seen.oneOpen === 1, String(seen.oneOpen));
      check(
        'an opened card is one surface: no filled container nests inside it, and the details start right under the header',
        opened.nested.length === 0 && opened.cardFill !== 'rgba(0, 0, 0, 0)' && opened.bodyTop >= 0 && opened.bodyTop < 1,
        JSON.stringify([opened.nested, opened.cardFill, opened.bodyTop]),
      );
      check('nothing in the opened card runs past its edge', opened.overflow.length === 0, JSON.stringify(opened.overflow));
      check('no sample text, size slider, weight chips, summary line or role chips remain', opened.sample === 0 && opened.chips === 0, JSON.stringify(opened));
      for (const name of ['name', 'variable', 'weights', 'styles', 'provider']) {
        const field = opened[name];
        check(
          `${name} is a Props-panel field: label with its icon and "?" above a full-width filled control`,
          field !== undefined && field.stacked && field.fullWidth && field.help && field.icon && field.fill !== 'rgba(0, 0, 0, 0)',
          JSON.stringify(field),
        );
      }
      check(
        'the name and variable fields hold the font’s names',
        opened.name?.value === 'Fraunces' && opened.variable?.value === '--font-fraunces',
        JSON.stringify([opened.name, opened.variable]),
      );
      check('a variable range shows its span in the closed Weights field', opened.weights?.text === 'Light to Bold', String(opened.weights?.text));
      check('styles name what loads', opened.styles?.text === 'Normal, Italic', String(opened.styles?.text));
      check(
        'the Weights menu lists only the weights the font comes in, the loaded ones checked',
        Array.isArray(seen.weightMenu) &&
          seen.weightMenu.length > 0 &&
          seen.weightMenu.some((row) => row[1] === 'true') &&
          seen.weightMenu.every((row) => typeof row[0] === 'string'),
        JSON.stringify(seen.weightMenu),
      );
      check(
        'the opened card is its fields and sections in reading order, with no "Name and variable" heading and no "Used for"',
        JSON.stringify(opened.sections) === JSON.stringify(['names', 'usage', 'advanced', 'actions']) && !opened.namesTitle,
        JSON.stringify(opened.sections),
      );
      check('replace is visible and remove is in the menu only', opened.actions.includes('replace') && !opened.removeButton, JSON.stringify(opened.actions));
      check(
        'usage and advanced start closed',
        !opened.usageList && !opened.advancedRows && /Used in \d+ places/.test(opened.usageToggle ?? ''),
        JSON.stringify(opened),
      );
      check(
        'usage is one aligned row per file (icon, name, plain kind, no line numbers), scrolls with a stable gutter, and a row opens its file',
        seen.usage.files.length > 0 &&
          seen.usage.rows.length === seen.usage.files.length &&
          seen.usage.rows.every((row) => row.icon && row.columns === 3 && row.border === '0px' && /^(Loaded here|Style)( · Style)?$/.test(row.kind ?? '')) &&
          !/line \d/i.test(seen.usage.text) &&
          seen.usage.gutter === 'stable' &&
          seen.usage.overflow === 'auto' &&
          /:\d+$/.test(seen.usage.opened[0] ?? ''),
        JSON.stringify(seen.usage),
      );
      check(
        'advanced lists the owner’s settings',
        ['fallbacks:value', 'subsets:value', 'variableAxis:value', 'display:unset', 'provider:'].every((row) => seen.advanced.rows.includes(row)),
        JSON.stringify(seen.advanced.rows),
      );
      check('fallbacks are ordered rows', JSON.stringify(seen.advanced.fallbacks) === JSON.stringify(['Georgia', 'serif']), JSON.stringify(seen.advanced));
      check('subsets are a multi-select naming latin', String(seen.advanced.subsets).includes('latin'), JSON.stringify(seen.advanced.subsets));
      check(
        'the groups are shown in place with no heading, flat (no fill, no border); each changed field wears its own mark and undo',
        JSON.stringify(seen.groups.map((each) => each.id)) === JSON.stringify(['fallbacks', 'loading', 'files', 'axes', 'features', 'width']) &&
          seen.groups.every(
            (each) => each.toggles === 0 && each.headings === 0 && each.settings > 0 && each.fill === 'rgba(0, 0, 0, 0)' && (each.border ?? '0px') === '0px',
          ) &&
          JSON.stringify(seen.groups.find((each) => each.id === 'fallbacks')?.marked) === JSON.stringify(['fallbacks']) &&
          JSON.stringify(seen.groups.find((each) => each.id === 'fallbacks')?.resets) === JSON.stringify(['fallbacks']) &&
          JSON.stringify(seen.groups.find((each) => each.id === 'files')?.marked) === JSON.stringify(['subsets']) &&
          seen.groups.find((each) => each.id === 'loading')?.marked.length === 0,
        JSON.stringify(seen.groups),
      );
      check('every field in the card has its "?"', seen.helps.length > 8 && seen.helps.every((each) => each.endsWith('=true')), JSON.stringify(seen.helps));
      check(
        'the variable axes are friendly named rows of number fields with their ranges, no sliders',
        JSON.stringify(seen.advanced.axes) === JSON.stringify(['opsz:9-144', 'SOFT:0-100', 'WONK:0-1']) &&
          JSON.stringify(seen.advanced.axisNames) === JSON.stringify(['Optical size', 'Softness', 'Wonk']) &&
          seen.advanced.previews === 0,
        JSON.stringify(seen.advanced),
      );
      check(
        'features and unicode presets are multi-selects, not chip walls',
        typeof seen.advanced.features === 'string' && seen.advanced.features.length > 0 && seen.advanced.presets && seen.advanced.chips === 0,
        JSON.stringify(seen.advanced),
      );
      check('the provider is shown as its call', seen.advanced.provider === 'fontProviders.google()', String(seen.advanced.provider));
      check(
        'a typed axis end offers Review changes',
        seen.axisInvalid.values === '6–144' && seen.axisInvalid.disabled === false,
        JSON.stringify(seen.axisInvalid),
      );
      check('an axis edit opens Review changes for that setting', String(seen.advancedReview).includes('Variable axes'), String(seen.advancedReview));
      check(
        'the code view shows the entry, highlighted and editable',
        seen.codeView.kind === 'edit' && seen.codeView.text.includes('variableAxis') && seen.codeView.colored > 0 && seen.codeView.detailsHidden === true,
        JSON.stringify(seen.codeView),
      );
      check('switching back keeps what was open and drafted', seen.kept.advanced && seen.kept.usage && seen.kept.axis === '6', JSON.stringify(seen.kept));
      check('loose Inter files are one row', JSON.stringify(seen.loose.rows) === JSON.stringify(['Inter']), JSON.stringify(seen.loose.rows));
      check(
        'each loose file is drawn in itself, the damaged one plain',
        seen.loose.faces.includes('inter-regular.woff2=ready') &&
          seen.loose.faces.includes('inter-bold.woff2=ready') &&
          seen.loose.faces.includes('inter-italic.woff2=missing'),
        JSON.stringify(seen.loose.faces),
      );
      check('a not-set-up row has no sample text line', seen.loose.samples === 0, String(seen.loose.samples));
      check('Set up is a visible, working button', seen.loose.setUp === false, String(seen.loose.setUp));
      check(
        'the Google link row can move and shows its code',
        seen.loose.google?.move === false && seen.loose.google?.code === true && hostsIn(seen.googleCode).some((host) => host === 'fonts.googleapis.com'),
        JSON.stringify([seen.loose.google, seen.googleCode]),
      );
      check('a look-only role sees Set up off, and why', seen.lookLoose.disabled === true && seen.lookLoose.reason.length > 0, JSON.stringify(seen.lookLoose));
      check('Set up opens Add a font with the files checked', Array.isArray(seen.setUpFaces) && seen.setUpFaces.length > 0, JSON.stringify(seen.setUpFaces));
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

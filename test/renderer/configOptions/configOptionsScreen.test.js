// The Config screen (Settings > Config), drawn by Chromium with the app's own stylesheets.
//
//   node test/renderer/configOptions/configOptionsScreen.test.js
//
// Goal: the Config screen is drawn in Site settings' design (docs/config-options.md, docs/site-settings-screen.md):
// groups as small-caps headings set apart by whitespace (no cards, no fills, no borders), one distinct Central icon
// per group heading and none on rows, dropdowns showing the value in effect (never "Default:"), a dot after a changed
// option's label, and one row layout measured in Chromium: at 380px every field control shares one left edge and one
// width under its label (a switch beside it), and at 720px labels and controls are two aligned columns;
// at 240px (the app's own panel) no label is squeezed below its longest word by its cues and actions. Site and URLs
// and Build and output start open and every other group folded; a fold is remembered per project under Config's own
// key, and the Site settings link opens Config at "Site and URLs" even where the person folded it. The search finds
// an option by its key as well as its label, marks the match and opens a folded group that holds one; "Changed"
// leaves only what the config decides, with its count. A row set in code shows a "Set in code" cue, the code as
// written read-only in the control's place and a way to the file; an option newer than the project's Astro shows
// "Needs Astro x" after its label. A row's and a group's `{}` show their code, a change opens "Review changes", and
// nothing scrolls sideways.
// Methodology: a temporary project (a stand-in installed Astro 7.1.0, no network) is described by the real Config and
// Site settings services in Node; the states and a real plan are handed to a host page
// (test/helpers/configOptionsScreenHost.tsx), bundled fresh from source and served from 127.0.0.1 to a hidden
// Electron window with its own temporary user data. Set CONFIG_SHOTS to a folder to keep a screenshot of each step.
// Every wait is a bounded poll. Nothing touches a real project and nothing leaves the computer.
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

const CONFIG = [
  "import { defineConfig } from 'astro/config';",
  "import tailwindcss from '@tailwindcss/vite';",
  '',
  'const SITE_URL = process.env.SITE ?? "https://example.com";',
  '',
  'export default defineConfig({',
  '  site: SITE_URL,',
  "  compressHTML: 'jsx',",
  "  trailingSlash: 'always',",
  '  server: { allowedHosts: true },',
  '  vite: {',
  '    plugins: [tailwindcss()],',
  "    resolve: { alias: { '@components': '/src/components' } },",
  '  },',
  '});',
  '',
].join('\n');

async function states() {
  const load = async (file) => import(pathToFileURL(repoPath(`dist/electron/project/${file}`)).href);
  const { ConfigOptionsService } = await load('configOptions/configOptionsService.js');
  const { SiteSettingsService } = await load('siteSettings/siteSettingsService.js');
  const { plainTextPort } = await load('changeSteps/textFiles.js');
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-config-screen-')));
  const files = {
    'package.json': '{ "dependencies": { "astro": "^7" } }\n',
    'node_modules/astro/package.json': '{ "name": "astro", "version": "7.1.0" }\n',
    'astro.config.mjs': CONFIG,
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  const caller = { config: true, siteSettings: true, code: true };
  const service = new ConfigOptionsService({ port: plainTextPort });
  const config = service.read(root, caller);
  const plan = config.ok ? service.preview(root, { revision: config.value.revision, changes: [{ id: 'devToolbar.enabled', value: false }] }, caller) : config;
  const site = new SiteSettingsService({ port: plainTextPort }).read(root, caller);
  fs.rmSync(root, { recursive: true, force: true });
  check('the project describes', config.ok && plan.ok && site.ok, JSON.stringify([config, plan, site].map((each) => (each.ok ? 'ok' : each.error.code))));
  return {
    panels: [
      { name: 'config-focus', kind: 'config', state: config.value, look: false },
      { name: 'config', kind: 'config', state: config.value, look: false },
      { name: 'config-look', kind: 'config', state: config.value, look: true },
      { name: 'site', kind: 'site', state: site.value },
    ],
    configPlan: plan.value,
  };
}

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const SHOTS = ${JSON.stringify(process.env.CONFIG_SHOTS ?? '')};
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
  const win = new BrowserWindow({ show: false, width: 2200, height: 2400, backgroundColor: '#1e1e1e', webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }, paintWhenInitiallyHidden: true });
  win.webContents.on('console-message', (event, level, message) => { logs.push(message); });
  await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (code) => { const outcome = await pollUntil({ what: code.slice(0, 120), read: () => js(code), until: Boolean }); return outcome.kind === 'reached' ? outcome.value : undefined; };
  // Polls until the expected state holds and returns the last value seen either way, so the
  // check that follows reports what was drawn instead of the probe stopping at a thrown wait.
  const seek = async (code, expected) => (await pollUntil({ what: code.slice(0, 120), read: () => js(code), until: expected })).value;
  // Reads a value once it has stopped changing: a layout after a width change, a list after a search.
  const steady = (code) => waitForSteady({ what: code.slice(0, 120), read: () => js(code), until: () => true });
  const motionSettled = () => pollUntil({ what: 'motion settled', read: () => js(MOTION_SETTLED_EXPRESSION), until: Boolean });
  const shot = async (name, selector) => {
    if (SHOTS === '') { return; }
    fs.mkdirSync(SHOTS, { recursive: true });
    // The link's scroll to its group moves the page; a shot starts at the panel's top.
    await js('document.querySelector(' + JSON.stringify(selector) + ').scrollIntoView(); true');
    await motionSettled();
    await steady('(() => { const r = document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()');
    const box = await js('(() => { const r = document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect(); return { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.min(innerHeight - Math.max(0, Math.floor(r.y)), Math.ceil(r.height)) }; })()');
    // A panel past the window's edge cannot be captured; the screenshots are a convenience, never a check.
    try { fs.writeFileSync(path.join(SHOTS, name + '.png'), (await win.webContents.capturePage(box)).toPNG()); } catch (error) { logs.push('shot ' + name + ': ' + String(error)); }
  };
  const type = (selector, text) => js('(() => { const input = document.querySelector(' + JSON.stringify(selector) + '); input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ' + JSON.stringify(text) + '); input.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
  const P = '[data-panel=config]';
  const groupsOf = (panel) => 'Object.fromEntries([...document.querySelectorAll("[data-panel=' + panel + '] [data-settings-group]")].map((g) => [g.dataset.settingsGroup, g.dataset.open + ":" + g.querySelectorAll(".settings-row").length]))';
  await until('document.querySelectorAll("[data-config-screen]").length === 3 && document.querySelectorAll("[data-site-screen]").length === 1');
  const folded = await steady(groupsOf('config'));
  const focus = await steady(groupsOf('config-focus'));
  await shot('config-narrow', P);
  const design = await js('(() => { const panel = document.querySelector("' + P + '"); const groups = [...panel.querySelectorAll("[data-settings-group]")]; const row = (id) => [...panel.querySelectorAll("[data-option]")].find((r) => r.dataset.option === id); const text = (e) => e ? e.textContent : ""; return { groups: groups.map((g) => g.dataset.settingsGroup), headingIcons: groups.map((g) => { const icon = g.querySelector(".settings-group-heading svg[data-central-icon]"); return icon ? icon.dataset.centralIcon : ""; }), rowIcons: panel.querySelectorAll(".settings-row-head svg:not(.settings-icon-action svg), .settings-row > svg").length, cards: panel.querySelectorAll(".seo-card, .seo-section").length, groupFills: groups.filter((g) => g.querySelector(".settings-group-body") && getComputedStyle(g.querySelector(".settings-group-body")).backgroundColor !== "rgba(0, 0, 0, 0)").length, defaultPrefix: panel.textContent.includes("Default:"), truncated: [...panel.querySelectorAll(".dd-label")].filter((l) => l.scrollWidth > l.clientWidth + 1).map((l) => l.textContent), siteCode: { cue: text(row("site") && row("site").querySelector(".settings-row-cues")), value: text(row("site") && row("site").querySelector(".settings-row-control .settings-read-only[data-tone=code]")), open: text(row("site") && row("site").querySelector(".settings-row-actions .settings-row-action")), input: !!(row("site") && row("site").querySelector(".settings-row-control input")) }, changedDot: !!(row("compressHTML") && row("compressHTML").querySelector(".settings-row-cues .settings-changed-dot")), unchangedDot: !!(row("base") && row("base").querySelector(".settings-changed-dot")), shownDefault: text(row("build.format") && row("build.format").querySelector(".dd-label")), siteCount: text(panel.querySelector("[data-settings-group=site] .settings-group-count")), changedCount: text(panel.querySelector(".config-filter-count")) }; })()');
  const LAYOUT = '(() => { const panel = document.querySelector("' + P + '"); const box = (e) => e.getBoundingClientRect(); const fields = [...panel.querySelectorAll(".settings-row[data-control=field]")]; const switches = [...panel.querySelectorAll(".settings-row[data-control=switch]")]; return { fields: fields.length, switches: switches.length, fieldLefts: [...new Set(fields.map((r) => Math.round(box(r.querySelector(".settings-row-control")).left)))], fieldWidths: [...new Set(fields.map((r) => Math.round(box(r.querySelector(".settings-row-control")).width)))], labelLefts: [...new Set([...fields, ...switches].map((r) => Math.round(box(r.querySelector(".settings-row-label")).left)))], switchLefts: [...new Set(switches.map((r) => Math.round(box(r.querySelector(".settings-row-control")).left)))], switchesBeside: switches.every((r) => Math.abs(box(r.querySelector(".settings-row-control")).top - box(r.querySelector(".settings-row-head")).top) < 8), fieldsBelow: fields.every((r) => box(r.querySelector(".settings-row-control")).top >= box(r.querySelector(".settings-row-head")).bottom - 1), fieldsBeside: fields.every((r) => Math.abs(box(r.querySelector(".settings-row-control")).top - box(r.querySelector(".settings-row-head")).top) < 8), sideways: [...document.querySelectorAll("[data-panel]")].filter((p) => p.scrollWidth > p.clientWidth + 1).map((p) => p.dataset.panel) }; })()';
  // Open every group, then measure the one layout at the panel's narrow width and at a wide one.
  await js('document.querySelectorAll("' + P + ' .settings-group-fold[aria-expanded=false]").forEach((b) => b.click())');
  await seek(groupsOf('config'), (groups) => Object.values(groups).every((shape) => shape.startsWith('true:') && shape !== 'true:0'));
  const remembered = await steady('(() => { const raw = localStorage.getItem("stacki.config.openGroups"); const stored = JSON.parse(raw || "[]"); const mine = stored.find((entry) => entry[0] === "project-config"); return { open: mine ? mine[1] : [], site: localStorage.getItem("stacki.site.openGroups") }; })()');
  const version = await js('(() => { const row = [...document.querySelectorAll("' + P + ' [data-option]")].find((r) => r.dataset.option === "experimental.incrementalBuild"); return row ? { cue: row.querySelector(".settings-row-cues").textContent, disabled: !!row.querySelector(".ui-switch:disabled, .ui-switch[aria-disabled=true]") } : undefined; })()');
  const written = await js('(() => { const row = [...document.querySelectorAll("' + P + ' [data-option]")].find((r) => r.dataset.option === "server.allowedHosts"); return row ? { cue: row.querySelector(".settings-row-cues").textContent, value: row.querySelector(".settings-row-control .settings-read-only").textContent } : undefined; })()');
  const narrow = await js(LAYOUT);
  await shot('config-narrow-open', P);
  await js('document.querySelector("' + P + '").style.width = "720px"');
  const wide = await steady(LAYOUT);
  await shot('config-wide', P);
  // The app's own Settings panel is narrower still: no label may be squeezed below its longest word by its cues.
  await js('document.querySelector("' + P + '").style.width = "240px"');
  const squeezed = await steady('(() => { const context = document.createElement("canvas").getContext("2d"); return [...document.querySelectorAll("' + P + ' .settings-row-label")].filter((label) => { context.font = getComputedStyle(label).font; const longest = Math.max(...label.textContent.split(" ").map((word) => context.measureText(word).width)); return label.getBoundingClientRect().width + 1 < Math.min(longest, label.parentElement.getBoundingClientRect().width); }).map((label) => label.textContent); })()');
  await shot('config-panel-width', P);
  await js('document.querySelector("' + P + '").style.width = "380px"');
  // Fold everything again, then find: a key finds its option, marks nothing it does not show, and opens its group.
  await js('document.querySelectorAll("' + P + ' .settings-group-fold[aria-expanded=true]").forEach((b) => b.click())');
  await seek(groupsOf('config'), (groups) => Object.values(groups).every((shape) => shape === 'false:0'));
  await type(P + ' .config-search input', 'csstarget');
  const byKey = await steady('(() => { const panel = document.querySelector("' + P + '"); return { rows: [...panel.querySelectorAll(".settings-row")].map((r) => r.dataset.option), groups: [...panel.querySelectorAll("[data-settings-group]")].map((g) => g.dataset.settingsGroup + ":" + g.dataset.open) }; })()');
  await type(P + ' .config-search input', 'compress');
  const byLabel = await steady('(() => { const panel = document.querySelector("' + P + '"); return { rows: [...panel.querySelectorAll(".settings-row")].map((r) => r.dataset.option), marks: [...panel.querySelectorAll("mark.settings-match")].map((m) => m.textContent.toLowerCase()) }; })()');
  await type(P + ' .config-search input', 'zzzz');
  const none = await steady('document.querySelector("' + P + ' .config-no-match") && document.querySelector("' + P + ' .config-no-match").textContent');
  await type(P + ' .config-search input', '');
  await steady('[...document.querySelectorAll("' + P + ' .settings-row")].map((r) => r.dataset.option)');
  await js('document.querySelector("' + P + ' .config-filter").click()');
  const changedOnly = await steady('[...document.querySelectorAll("' + P + ' .settings-row")].map((r) => r.dataset.state)');
  await shot('config-changed', P);
  await js('document.querySelector("' + P + ' .config-filter").click()');
  await steady('[...document.querySelectorAll("' + P + ' .settings-row")].map((r) => r.dataset.state)');
  // The "{}" of a row and of a group show their code.
  await js('document.querySelector("' + P + ' [data-settings-group=site] .settings-group-fold[aria-expanded=false]") && document.querySelector("' + P + ' [data-settings-group=site] .settings-group-fold").click()');
  await seek('document.querySelector("' + P + ' [data-settings-group=site]").dataset.open', (open) => open === 'true');
  await js('[...document.querySelectorAll("' + P + ' [data-option=compressHTML] .settings-row-actions .settings-icon-action")].pop().click()');
  const rowCode = await until('(() => { const c = document.querySelector("' + P + ' [data-option=compressHTML] .settings-row-control .config-code"); return c && c.textContent; })()');
  await js('[...document.querySelectorAll("' + P + ' [data-option=compressHTML] .settings-row-actions .settings-icon-action")].pop().click()');
  await js('document.querySelector("' + P + ' [data-settings-group=site] .settings-group-head .settings-icon-action").click()');
  const groupCode = await until('(() => { const c = document.querySelector("' + P + ' [data-settings-group=site] .config-group-code"); return c && c.textContent; })()');
  await js('document.querySelector("' + P + ' [data-settings-group=site] .settings-group-head .settings-icon-action").click()');
  await until('!document.querySelector("' + P + ' [data-settings-group=site] .config-group-code")');
  // A change opens its review before anything is written.
  await js('document.querySelector("' + P + ' [data-settings-group=build] .settings-group-fold[aria-expanded=false]") && document.querySelector("' + P + ' [data-settings-group=build] .settings-group-fold").click()');
  await js('document.querySelector("' + P + ' [data-settings-group=server] .settings-group-fold[aria-expanded=false]") && document.querySelector("' + P + ' [data-settings-group=server] .settings-group-fold").click()');
  await seek('["build", "server"].map((group) => document.querySelector("' + P + ' [data-settings-group=" + group + "]").dataset.open)', (open) => open.every((each) => each === 'true'));
  const toolbar = await js('(() => { const toolbarRow = [...document.querySelectorAll("[data-panel=config] [data-option]")].find((r) => r.dataset.option === "devToolbar.enabled"); const s = toolbarRow && toolbarRow.querySelector(".ui-switch"); if (!s) { return false; } s.click(); return true; })()');
  const review = await until('document.querySelector(".config-review-dialog .source-lines-added") && document.querySelectorAll(".config-review-dialog .source-lines-added, .config-review-dialog .source-lines-removed").length');
  await shot('config-review', '.config-review-dialog');
  await js('[...document.querySelectorAll(".config-review-dialog .modal-footer button")].find((b) => !b.classList.contains("primary")).click()');
  await until('!document.querySelector(".config-review-dialog")');
  const look = await js('(() => { const panel = document.querySelector("[data-panel=config-look]"); return { disabled: [...panel.querySelectorAll(".settings-row input, .ui-switch")].every((e) => e.disabled), resets: [...panel.querySelectorAll(".settings-icon-action")].filter((b) => b.getAttribute("aria-label") === "Use Astro’s default").length }; })()');
  const borders = await js('[...document.querySelectorAll("[data-config-screen] *")].filter((e) => !e.closest("button, input, .dd-trigger, .search-field")).filter((e) => { const s = getComputedStyle(e); return ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(s["border" + side + "Width"]) > 0 && s["border" + side + "Style"] !== "none"); }).map((e) => e.className).slice(0, 10)');
  await js('document.querySelector("[data-panel=site] .site-all-options").click()');
  const link = await js('window.configOpened.slice()');
  console.log('RESULT ' + JSON.stringify({ folded, focus, design, remembered, version, written, narrow, wide, squeezed, byKey, byLabel, none, changedOnly, rowCode, groupCode, toolbar, review, look, borders, link }));
  win.destroy();
  app.exit(0);
  } catch (error) { console.log('RESULT ' + JSON.stringify({ error: String(error && error.stack || error), logs })); app.exit(0); }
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
    console.log('config-options-screen: skipped  [needs the Electron binary]');
    return;
  }
  const input = await states();
  const directory = repoPath('node_modules/.stacki-test/config-options-screen');
  fs.mkdirSync(directory, { recursive: true });
  esbuild.buildSync({
    entryPoints: [repoPath('test/helpers/configOptionsScreenHost.tsx')],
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
    `<!doctype html><html data-theme="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/host.css"><style>html,body{margin:0;background:var(--bg)}</style></head><body><div id="root"></div><script>window.configHostInput = ${JSON.stringify(input).replace(/</g, '\\u003c')};</script><script src="/host.js"></script></body></html>`,
  );
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-config-screen-data-'));
  const run = spawnSync(electronPath, [probe, '--use-mock-keychain', `--user-data-dir=${userData}`], {
    encoding: 'utf8',
    timeout: 120_000,
    env: environment,
  });
  fs.rmSync(userData, { recursive: true, force: true });
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 2000));
  } else {
    const seen = JSON.parse(line.slice('RESULT '.length));
    if (seen.error !== undefined) {
      check('the host page drew', false, `${seen.error}\n${seen.logs.join('\n').slice(0, 2000)}`);
    } else {
      const folded = seen.folded;
      check(
        'Site and URLs and Build and output start open, every other group folded',
        Object.entries(folded).every(([group, shape]) =>
          group === 'site' || group === 'build' ? shape.startsWith('true:') && shape !== 'true:0' : shape === 'false:0',
        ),
        JSON.stringify(folded),
      );
      check(
        'the Site settings link opens "Site and URLs" though it was folded',
        seen.focus.site.startsWith('true:') && seen.focus.build === 'false:0',
        JSON.stringify(seen.focus),
      );
      const design = seen.design;
      check('twelve groups', design.groups.length === 12, JSON.stringify(design.groups));
      check(
        'each group heading has its own distinct icon',
        design.headingIcons.every((icon) => icon !== '') && new Set(design.headingIcons).size === design.headingIcons.length,
        JSON.stringify(design.headingIcons),
      );
      check('rows carry no icons', design.rowIcons === 0, String(design.rowIcons));
      check('no card per group, no fill behind a group', design.cards === 0 && design.groupFills === 0, JSON.stringify([design.cards, design.groupFills]));
      check('no dropdown reads "Default:"', !design.defaultPrefix);
      check('no dropdown value is cut short at 380px', design.truncated.length === 0, JSON.stringify(design.truncated));
      check(
        'an option not set shows the value in effect as plain words',
        design.shownDefault !== '' && !design.shownDefault.includes(':'),
        design.shownDefault,
      );
      check('a changed option is marked, an unchanged one is not', design.changedDot && !design.unchangedDot, JSON.stringify(design));
      check('a group counts what the config decides in it', design.siteCount === '3', design.siteCount);
      check('"Changed" says how many', Number(design.changedCount) >= 5, design.changedCount);
      const code = design.siteCode;
      check(
        'a row set in code: a "Set in code" cue, the code read-only in the control’s place, a way to the file',
        code.cue.includes('Set in code') && code.value === 'site: SITE_URL' && code.open.length > 0 && !code.input,
        JSON.stringify(code),
      );
      check(
        'a row written another way is shown as written',
        seen.written && seen.written.cue.includes('Written another way') && seen.written.value.includes('allowedHosts: true'),
        JSON.stringify(seen.written),
      );
      check(
        'an option newer than the project’s Astro says so after its label',
        seen.version && seen.version.cue.includes('Needs Astro 7.2') && seen.version.disabled,
        JSON.stringify(seen.version),
      );
      check(
        'a fold is remembered per project under Config’s own key',
        seen.remembered.open.length === 12 && seen.remembered.site === null,
        JSON.stringify(seen.remembered),
      );
      const narrow = seen.narrow;
      check('at 380px there are field and switch rows', narrow.fields > 20 && narrow.switches > 5, JSON.stringify([narrow.fields, narrow.switches]));
      check('at 380px every control shares one left edge', narrow.fieldLefts.length === 1, JSON.stringify(narrow));
      check('at 380px every control has one width', narrow.fieldWidths.length === 1, JSON.stringify(narrow));
      check(
        'at 380px labels share one left edge, the controls’ own',
        narrow.labelLefts.length === 1 && narrow.labelLefts[0] === narrow.fieldLefts[0],
        JSON.stringify(narrow),
      );
      check('at 380px a field sits under its label, a switch beside it', narrow.fieldsBelow && narrow.switchesBeside, JSON.stringify(narrow));
      check('at 240px no label is squeezed below its longest word', seen.squeezed.length === 0, JSON.stringify(seen.squeezed));
      const wide = seen.wide;
      check(
        'at 720px labels and controls are two aligned columns',
        wide.fieldsBeside &&
          wide.fieldLefts.length === 1 &&
          wide.fieldWidths.length === 1 &&
          wide.switchLefts.length === 1 &&
          wide.switchLefts[0] === wide.fieldLefts[0] &&
          wide.labelLefts.length === 1,
        JSON.stringify(wide),
      );
      check('nothing scrolls sideways', narrow.sideways.length === 0 && wide.sideways.length === 0, JSON.stringify([narrow.sideways, wide.sideways]));
      check(
        'a search finds an option by its key and opens its folded group',
        JSON.stringify(seen.byKey.rows) === JSON.stringify(['vite.build.cssTarget']) && JSON.stringify(seen.byKey.groups) === JSON.stringify(['vite:true']),
        JSON.stringify(seen.byKey),
      );
      check(
        'a search by label marks the match',
        seen.byLabel.rows.includes('compressHTML') && seen.byLabel.marks.length > 0 && seen.byLabel.marks.every((mark) => mark === 'compress'),
        JSON.stringify(seen.byLabel),
      );
      check('no match is one quiet line', typeof seen.none === 'string' && seen.none.includes('zzzz'), String(seen.none));
      check(
        '"Changed" leaves only what the config decides',
        seen.changedOnly.length === Number(design.changedCount) && seen.changedOnly.every((state) => state !== 'unset'),
        JSON.stringify(seen.changedOnly),
      );
      check('a row’s {} shows its code', typeof seen.rowCode === 'string' && seen.rowCode.includes("compressHTML: 'jsx'"), String(seen.rowCode));
      check('a group’s {} shows its code', typeof seen.groupCode === 'string' && seen.groupCode.includes('site: SITE_URL'), String(seen.groupCode));
      check('a change opens its review', seen.toolbar === true && Number(seen.review) > 0, JSON.stringify([seen.toolbar, seen.review]));
      check('a look-only role gets disabled controls and no reset', seen.look.disabled && seen.look.resets === 0, JSON.stringify(seen.look));
      check('the Config screen draws no border', seen.borders.length === 0, JSON.stringify(seen.borders));
      check('Site settings’ "All config options" opens Config at "Site and URLs"', seen.link.includes('config:site'), JSON.stringify(seen.link));
    }
  }
  if (failures.length > 0) {
    console.error(`config-options-screen: ${failures.length} failed\n${failures.join('\n')}`);
    process.exitCode = 1;
    return;
  }
  console.log('config-options-screen: ok');
})();

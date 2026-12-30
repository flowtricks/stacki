// The Config screen (Settings > Config), drawn by Chromium with the app's own stylesheets.
//
//   node test/renderer/configOptions/configOptionsScreen.test.js
//
// Goal: the Config screen is the calm index the owner asked for (docs/config-options.md): one row per section (eleven,
// each its own Central icon, name, one-line summary of what the config sets in words or "Default", a changed dot only
// where something is set, a chevron), no borders, nothing scrolled sideways, each summary one line even at the app's
// 240px panel. A row opens the section in the app's own dialog (never native), focus inside it: the dialog leads with
// at most five rows (Images: "Remote images" and "Layout and fit" as one row each, with a preview in words), folds the
// rest under "More options" (an option at its default a muted line until opened), and from 560px draws label left,
// control right. Edits are drafted: two edits in one dialog make no review until Done, then ONE review whose request
// carries both; a row's reset drops its edit; "Reset section" drafts every plainly set option back to the default
// and drops the edits made to options that were at it;
// Cancel on the review keeps the draft; closing the dialog drops it. "Open as code" opens astro.config at the
// section's first written option, at the lines the setting trace finds. "Find a setting" finds an option by key, label or section, folded ones too, and a
// result opens its section's dialog with the cluster or fold that holds it open and the row marked; "Changed" lists
// only what the config decides. A row set in code shows "Set in code" and its code highlighted, read-only; an option
// newer than the project's Astro says "Needs Astro x" and is disabled; a look-only role gets disabled controls and no
// resets; a request for "Site and URLs" (robots.txt's "Set address", an old link to Site settings) opens that dialog;
// "Find a setting" also finds a setting another panel owns (fonts) and opens that panel, never a row here. A row's
// and a section's `{}` show their code.
// Methodology: a temporary project (a stand-in installed Astro 7.1.0, no network) is described by the real Config
// service in Node; the states, the file's text and a real plan are handed to a host page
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
const { removeFolder } = require('../../helpers/removeFolder.ts');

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
  "  image: { domains: ['images.example.com', 'cdn.example.com'], layout: 'constrained' },",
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
  const { plainTextPort } = await load('changeSteps/textFiles.js');
  const { projectTraceFiles, traceSetting } = await load('settingTrace/settingTraceService.js');
  const { CONFIG_OPTIONS } = await import(pathToFileURL(repoPath('dist/shared/properties/configOptions/configCatalog.js')).href);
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
  // Every option's trace, by the real resolver, so "Open as code" and the rows read the lines Desktop would.
  const traceFiles = projectTraceFiles(root);
  const traces = Object.fromEntries(
    CONFIG_OPTIONS.map((option) => [option.path.join('.'), traceSetting(traceFiles, { path: option.path })]).filter(([, trace]) => trace.ok),
  );
  removeFolder(root);
  check('the project describes', config.ok && plan.ok, JSON.stringify([config, plan].map((each) => (each.ok ? 'ok' : each.error.code))));
  return {
    panels: [
      { name: 'config-focus', kind: 'config', state: config.value, look: false },
      { name: 'config', kind: 'config', state: config.value, look: false },
      { name: 'config-look', kind: 'config', state: config.value, look: true },
    ],
    configPlan: plan.value,
    configSource: CONFIG,
    traces,
  };
}

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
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
  const win = new BrowserWindow({ show: false, width: 2200, height: 2400, backgroundColor: '#1e1e1e', webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true }, paintWhenInitiallyHidden: true });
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
    try { fs.writeFileSync(path.join(SHOTS, name + '.png'), (await capturePageRetrying(win.webContents, box)).toPNG()); } catch (error) { logs.push('shot ' + name + ': ' + String(error)); }
  };
  const type = (selector, text) => js('(() => { const input = document.querySelector(' + JSON.stringify(selector) + '); input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ' + JSON.stringify(text) + '); input.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
  const P = '[data-panel=config]';
  const D = '.config-section-dialog';
  const click = (selector) => js('(() => { const e = document.querySelector(' + JSON.stringify(selector) + '); if (!e) { return false; } e.click(); return true; })()');
  const dialogOpen = (group) => seek('(() => { const d = document.querySelector("' + D + ' [data-config-section]"); return d ? d.dataset.configSection : ""; })()', (open) => open === group);
  const closeDialog = async () => { await js('[...document.querySelectorAll("' + D + ' .config-section-head .settings-icon-action")].find((b) => b.getAttribute("aria-label") === "Close").click()'); await until('!document.querySelector("' + D + '")'); };
  // A set value's blue label opens its reset menu; a press outside the menu closes it, choosing nothing.
  const labelMenu = async (row) => {
    await js('(() => { const r = ' + row + '; r.querySelector(".config-set-label .prop-label").click(); return true; })()');
    const items = await until('document.querySelector(".prop-menu") && [...document.querySelectorAll(".prop-menu .prop-menu-item")].map((i) => ({ text: i.textContent, disabled: i.classList.contains("disabled"), reason: i.dataset.tooltip || "" }))');
    return items;
  };
  const closeLabelMenu = async (row) => {
    await js('(() => { const r = ' + row + '; r.querySelector(".config-set-label .prop-label").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); return true; })()');
    await until('!document.querySelector(".prop-menu")');
  };
  const optionRow = (id) => '[...document.querySelectorAll("' + D + ' [data-option]")].find((r) => r.dataset.option === ' + JSON.stringify(id) + ')';
  await until('document.querySelectorAll("[data-config-screen]").length === 3');
  // A request asked for "Site and URLs" (robots.txt's "Set address"): the first panel opened that section's dialog.
  const linked = await dialogOpen('site');
  await motionSettled();
  const focusInside = await js('!!document.activeElement && !!document.activeElement.closest("' + D + '")');
  await shot('config-linked-dialog', D);
  await closeDialog();
  // A dialog's first control takes focus quietly: a dropdown focused as the dialog opens draws no ring.
  await click(P + ' .config-index-row[data-section=building]');
  await dialogOpen('building');
  await motionSettled();
  const quietFirst = await js('(() => { const a = document.activeElement; const s = getComputedStyle(a); const other = getComputedStyle(document.querySelectorAll("' + D + ' .dd-trigger")[1]); return { trigger: a.classList.contains("dd-trigger"), border: s.borderColor, rest: other.borderColor, outline: s.outlineStyle }; })()');
  await closeDialog();
  // The index.
  const index = await steady('(() => { const panel = document.querySelector("' + P + '"); const rows = [...panel.querySelectorAll(".config-index-row")]; return rows.map((r) => ({ section: r.dataset.section, icon: (r.querySelector("svg[data-central-icon]") || {}).dataset ? r.querySelector("svg[data-central-icon]").dataset.centralIcon : "", name: r.querySelector(".config-index-name").textContent, summary: r.querySelector(".config-index-summary").textContent, dot: !!r.querySelector(".config-index-dot"), dotTip: (r.querySelector(".config-index-dot") || { dataset: {} }).dataset.tooltip || "", chevron: !!r.querySelector(".config-index-chevron svg"), oneLine: r.querySelector(".config-index-summary").getBoundingClientRect().height < 20 })); })()');
  await shot('config-index', P);
  const BORDERS = '[...document.querySelectorAll("[data-config-screen] *, ' + D + ' *")].filter((e) => !e.closest("button, input, .dd-trigger, .search-field, .ui-switch")).filter((e) => { const s = getComputedStyle(e); return ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(s["border" + side + "Width"]) > 0 && s["border" + side + "Style"] !== "none"); }).map((e) => e.className).slice(0, 10)';
  const indexBorders = await js(BORDERS);
  // Images: a calm dialog that leads with two rows.
  await click(P + ' .config-index-row[data-section=images]');
  await dialogOpen('images');
  await motionSettled();
  const images = await steady('(() => { const d = document.querySelector("' + D + '"); const body = d.querySelector(".config-section-body"); return { lead: [...body.children].filter((c) => c.matches(".settings-row, .config-disclosure")).map((c) => c.dataset.cluster || c.dataset.option), previews: [...body.querySelectorAll(":scope > .config-disclosure .config-disclosure-preview")].map((p) => p.textContent), more: (d.querySelector(".config-more-head") || {}).ariaExpanded, controls: body.querySelectorAll("input, .ui-switch, .dd-trigger").length, native: d.querySelectorAll("select").length + document.querySelectorAll("dialog:not(.popup-dialog)").length, foot: [...d.querySelectorAll(".config-section-foot button")].map((b) => b.textContent), role: d.closest("dialog").getAttribute("role"), label: d.closest("dialog").getAttribute("aria-label"), gutter: getComputedStyle(body).scrollbarGutter }; })()');
  await shot('config-images', D);
  // Set labels: blue (the props panel's set chip) where the config sets a value, plain at Astro's default.
  const labels = await steady('[...document.querySelectorAll("' + D + ' [data-option]")].map((r) => { const l = r.querySelector(".settings-row-label .prop-label"); return { id: r.dataset.option, state: r.dataset.state, set: !!(l && l.classList.contains("set")), color: getComputedStyle(l || r.querySelector(".settings-row-label")).color }; })');
  // Opening every menu and every set label's menu without choosing writes nothing: no draft, no preview, same rows.
  const untouchedBefore = await js('({ previews: window.configPreviews.length, states: [...document.querySelectorAll("' + D + ' [data-option]")].map((r) => r.dataset.option + "=" + r.dataset.state).join(",") })');
  const triggers = await js('document.querySelectorAll("' + D + ' .dd-trigger").length');
  for (let i = 0; i < triggers; i += 1) {
    await js('document.querySelectorAll("' + D + ' .dd-trigger")[' + i + '].click(); true');
    await until('document.querySelector(".dd-popup") && true');
    await js('(document.querySelector(".dd-popup .dd-search") || document.querySelector(".dd-popup")).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true');
    await until('!document.querySelector(".dd-popup")');
  }
  for (const id of await js('[...document.querySelectorAll("' + D + ' [data-option]")].filter((r) => r.querySelector(".config-set-label")).map((r) => r.dataset.option)')) {
    await labelMenu(optionRow(id));
    await closeLabelMenu(optionRow(id));
  }
  const untouched = { triggers, before: untouchedBefore, after: await js('({ previews: window.configPreviews.length, states: [...document.querySelectorAll("' + D + ' [data-option]")].map((r) => r.dataset.option + "=" + r.dataset.state).join(","), pending: (document.querySelector("' + D + ' .config-foot-pending") || {}).textContent || "", dialog: !!document.querySelector("' + D + '") })') };
  // Every row: label above a full-width control (a switch beside its label).
  const columns = await steady('(() => { const rows = [...document.querySelectorAll("' + D + ' .config-section-body > .settings-row")].slice(0, 4); const box = (e) => e.getBoundingClientRect(); return rows.map((r) => { const label = box(r.querySelector(".settings-row-label")); const control = box(r.querySelector(".settings-row-control")); return r.dataset.control === "switch" ? control.left > label.right : control.top >= label.bottom - 1 && Math.abs(control.left - label.left) < 12; }); })()');
  await shot('config-images-layout', D);
  // Two edits, no review yet.
  await js('(() => { const r = ' + optionRow('image.responsiveStyles') + '; r.querySelector(".ui-switch").click(); return true; })()');
  await click(D + ' .config-more-head');
  await until(optionRow('image.dangerouslyProcessSVG'));
  await js('(() => { const r = ' + optionRow('image.dangerouslyProcessSVG') + '; r.querySelector(".ui-switch").click(); return true; })()');
  const drafted = await seek('(() => { const p = document.querySelector("' + D + ' .config-foot-pending"); return { pending: p ? p.textContent : "", review: !!document.querySelector(".config-review-dialog"), previews: window.configPreviews.length }; })()', (seen) => seen.pending.startsWith('2'));
  await shot('config-images-drafted', D);
  // Done: one review whose request carries both.
  await click(D + ' .config-section-foot button.primary');
  const review = await until('document.querySelector(".config-review-dialog .source-lines-added") && document.querySelectorAll(".config-review-dialog .source-lines-added, .config-review-dialog .source-lines-removed").length');
  const batch = await js('JSON.stringify(window.configPreviews[window.configPreviews.length - 1].changes)');
  await shot('config-review', '.config-review-dialog');
  await js('[...document.querySelectorAll(".config-review-dialog .modal-footer button")].find((b) => !b.classList.contains("primary")).click()');
  await until('!document.querySelector(".config-review-dialog")');
  const kept = await js('(() => { const p = document.querySelector("' + D + ' .config-foot-pending"); return p ? p.textContent : ""; })()');
  // A row's reset drops its edit.
  const resetMenu = await labelMenu(optionRow('image.responsiveStyles'));
  await js('[...document.querySelectorAll(".prop-menu .prop-menu-item")].find((i) => i.textContent.startsWith("Reset to default")).click(); true');
  const afterReset = await seek('(() => { const p = document.querySelector("' + D + ' .config-foot-pending"); return p ? p.textContent : ""; })()', (text) => text.startsWith('1'));
  // Reset section drafts the plainly set options back.
  await js('[...document.querySelectorAll("' + D + ' .config-section-foot button")].find((b) => b.textContent === "Reset section").click()');
  await seek('(() => { const p = document.querySelector("' + D + ' .config-foot-pending"); return p ? p.textContent : ""; })()', (text) => text.startsWith('2'));
  await click(D + ' .config-section-foot button.primary');
  await until('document.querySelector(".config-review-dialog .source-lines-added")');
  const resetBatch = await js('JSON.stringify(window.configPreviews[window.configPreviews.length - 1].changes)');
  await js('[...document.querySelectorAll(".config-review-dialog .modal-footer button")].find((b) => !b.classList.contains("primary")).click()');
  await until('!document.querySelector(".config-review-dialog")');
  const dialogBorders = await js(BORDERS);
  // No ring on the dialog itself, no box around a value set in code.
  const surface = await js('(() => { const dialog = document.querySelector("dialog.popup-dialog"); const box = document.querySelector("' + D + '"); return { dialog: getComputedStyle(dialog).outlineStyle, surface: getComputedStyle(box).outlineStyle, header: [...document.querySelectorAll("' + D + ' .config-section-head .prop-expr-toggle")].length }; })()');
  // Open as code with edits drafted: they are applied first through Done's review. A cancelled or refused review keeps
  // the dialog and its edits and opens nothing; a saved one closes the dialog, then opens astro.config at its line.
  const openFromFooter = () => js('[...document.querySelectorAll("' + D + ' .config-section-foot button")].find((b) => b.textContent.includes("Open as code")).click()');
  const openedBefore = await js('window.configOpened.length');
  await openFromFooter();
  await until('document.querySelector(".config-review-dialog .source-lines-added") && true');
  await js('[...document.querySelectorAll(".config-review-dialog .modal-footer button")].find((b) => !b.classList.contains("primary")).click()');
  await until('!document.querySelector(".config-review-dialog")');
  const afterCancel = await js('({ dialog: !!document.querySelector("' + D + '"), opened: window.configOpened.length, pending: (document.querySelector("' + D + ' .config-foot-pending") || {}).textContent || "" })');
  await js('window.configChangeFails = true; true');
  await openFromFooter();
  await until('document.querySelector(".config-review-dialog .source-lines-added") && true');
  await motionSettled();
  await js('document.querySelector(".config-review-dialog .modal-footer button.primary").click()');
  // The refused save hands the review back, ready again.
  await until('(() => { const b = document.querySelector(".config-review-dialog .modal-footer button.primary"); return b && !b.disabled; })()');
  const afterRefusal = await js('({ dialog: !!document.querySelector("' + D + '"), opened: window.configOpened.length, review: !!document.querySelector(".config-review-dialog") })');
  await js('[...document.querySelectorAll(".config-review-dialog .modal-footer button")].find((b) => !b.classList.contains("primary")).click()');
  await until('!document.querySelector(".config-review-dialog")');
  await js('window.configChangeFails = false; true');
  await openFromFooter();
  await until('document.querySelector(".config-review-dialog .source-lines-added") && true');
  await motionSettled();
  await js('document.querySelector(".config-review-dialog .modal-footer button.primary").click()');
  const closedFirst = await until('!document.querySelector("' + D + '") && !document.querySelector(".config-review-dialog")');
  const openedAt = await seek('window.configOpened.slice()', (list) => list.some((entry) => entry.startsWith('file:astro.config.mjs@')));
  const keptEdits = { openedBefore, afterCancel, afterRefusal };
  // Closing dropped the draft.
  await click(P + ' .config-index-row[data-section=images]');
  await dialogOpen('images');
  const reopened = await js('!document.querySelector("' + D + ' .config-foot-pending")');
  await closeDialog();
  // Site and URLs: a row set in code, a changed row's and the section's {}.
  await click(P + ' .config-index-row[data-section=site]');
  await dialogOpen('site');
  const siteCode = await seek('(() => { const r = ' + optionRow('site') + '; return r ? { cue: (r.querySelector(".settings-row-cues") || { textContent: "" }).textContent, brace: !!r.querySelector(".settings-row-control .prop-expr-toggle"), chips: r.querySelectorAll(".setting-trace-hops[data-look=chips]").length, value: (r.querySelector(".settings-row-control .settings-read-only[data-tone=code] .config-read-only-code") || {}).textContent, highlighted: r.querySelectorAll(".settings-row-control .code-inline span").length > 0, open: [...r.querySelectorAll(".settings-row-actions .settings-row-action")].map((b) => b.textContent).join(), input: !!r.querySelector(".settings-row-control input") } : undefined; })()', (code) => code !== undefined && code.highlighted);
  await js('[...' + optionRow('trailingSlash') + '.querySelectorAll(".settings-row-actions .prop-expr-toggle")].pop().click()');
  const rowCode = await until('(() => { const r = ' + optionRow('trailingSlash') + '; const c = r && r.querySelector(".config-code"); return c && c.textContent; })()');
  const quiet = await js('(() => ({ tips: document.querySelectorAll(".prop-tip").length, focusOnHelp: !!(document.activeElement && document.activeElement.closest(".prop-tip-icon")), codeBox: getComputedStyle(document.querySelector("' + D + ' .setting-trace > .settings-read-only")).backgroundColor }))()');
  // The row never fills behind its label and control when a field inside it has focus.
  const rowFill = await js('(() => { const row = ' + optionRow('base') + '; const before = getComputedStyle(row).backgroundColor; row.querySelector("input").focus(); const after = getComputedStyle(row).backgroundColor; return { before, after }; })()');
  // And when the pointer rests on it: only the control under the pointer shows hover.
  const rowBox = await js('(() => { const r = ' + optionRow('trailingSlash') + '.getBoundingClientRect(); return { x: Math.round(r.left + 12), y: Math.round(r.top + 8), before: getComputedStyle(' + optionRow('trailingSlash') + ').backgroundColor }; })()');
  try { win.webContents.debugger.attach('1.3'); } catch { /* already attached */ }
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rowBox.x, y: rowBox.y });
  const rowHover = { before: rowBox.before, after: await js('getComputedStyle(' + optionRow('trailingSlash') + ').backgroundColor'), hovered: await js(optionRow('trailingSlash') + '.matches(":hover")') };
  // A key press, then focus on a "?": keyboard focus (:focus-visible), so its tip shows. A hidden window takes no
  // Tab from the system, so the key press is sent and focus moved the way Tab would.
  // The hidden window is told it has focus (DevTools' focus emulation), so a sent key is a real keyboard press.
  try { win.webContents.debugger.attach('1.3'); } catch { /* already attached */ }
  await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  await js('(() => { const icon = document.querySelector("' + D + ' .prop-tip-icon"); const before = [...document.querySelectorAll("' + D + ' button, ' + D + ' input, ' + D + ' [tabindex]")].filter((e) => e.tabIndex >= 0 && (icon.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_PRECEDING)).pop(); (before || document.querySelector("' + D + ' .config-section-title")).focus(); return true; })()');
  await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  const keyboardTip = (await pollUntil({ what: 'keyboard tip', read: () => js('document.querySelectorAll(".prop-tip").length > 0'), until: Boolean })).kind === 'reached';
  await js('document.activeElement && document.activeElement.blur(); true');
  // A value from a constant: its label's menu opens the code; reset is disabled with the reason (code is never rewritten).
  const constantMenu = await labelMenu('document.querySelector("' + D + ' [data-option=site]")');
  await closeLabelMenu('document.querySelector("' + D + ' [data-option=site]")');
  // The source line under the web address opens its file at the line, the dialog closed first.
  const beforeLink = await js('window.configOpened.length');
  await click(D + ' [data-option=site] .setting-trace-chip');
  const sourceOpened = await seek('window.configOpened.slice(' + beforeLink + ')', (list) => list.length > 0);
  const sourceClosed = await until('!document.querySelector("' + D + '")');
  // Server and preview: written another way; Experimental: a version gate.
  await click(P + ' .config-index-row[data-section=server]');
  await dialogOpen('server');
  await click(D + ' .config-more-head');
  const written = await until('(() => { const r = ' + optionRow('server.allowedHosts') + '; return r && { brace: !!r.querySelector(".settings-row-control .prop-expr-toggle"), value: r.querySelector(".settings-row-control .settings-read-only").textContent }; })()');
  await closeDialog();
  await click(P + ' .config-index-row[data-section=experimental]');
  await dialogOpen('experimental');
  const version = await until('(() => { const r = ' + optionRow('experimental.incrementalBuild') + '; return r && { cue: r.querySelector(".settings-row-cues").textContent, disabled: !!r.querySelector(".ui-switch:disabled") }; })()');
  await closeDialog();
  // Find a setting: a folded option opens its dialog at the row, marked.
  await type(P + ' .config-search input', 'svg');
  const svgResults = await steady('[...document.querySelectorAll("' + P + ' .config-result")].map((r) => r.dataset.result)');
  await shot('config-find', P);
  await click(P + ' .config-result[data-result="image.dangerouslyProcessSVG"]');
  await dialogOpen('images');
  const found = await until('(() => { const r = ' + optionRow('image.dangerouslyProcessSVG') + '; return r && { found: r.dataset.found, more: (document.querySelector("' + D + ' .config-more-head") || { ariaExpanded: "none" }).ariaExpanded }; })()');
  await shot('config-found', D);
  await closeDialog();
  await type(P + ' .config-search input', 'csstarget');
  const byKey = await steady('[...document.querySelectorAll("' + P + ' .config-result")].map((r) => r.dataset.result)');
  await click(P + ' .config-result[data-result="vite.build.cssTarget"]');
  await dialogOpen('vite');
  const byKeyOpen = await until('(() => { const r = ' + optionRow('vite.build.cssTarget') + '; return r && r.dataset.found; })()');
  await closeDialog();
  await type(P + ' .config-search input', 'compress');
  const marks = await steady('[...document.querySelectorAll("' + P + ' mark.settings-match")].map((m) => m.textContent.toLowerCase())');
  await type(P + ' .config-search input', 'zzzz');
  const none = await steady('document.querySelector("' + P + ' .config-no-match") && document.querySelector("' + P + ' .config-no-match").textContent');
  await type(P + ' .config-search input', '');
  await until('document.querySelector("' + P + ' .config-index")');
  await click(P + ' .config-filter');
  const changedOnly = await steady('[...document.querySelectorAll("' + P + ' .config-result")].map((r) => r.dataset.state)');
  const changedCount = await js('document.querySelector("' + P + ' .config-filter-count").textContent');
  await click(P + ' .config-filter');
  // A look-only role: disabled controls, no reset.
  await click('[data-panel=config-look] .config-index-row[data-section=site]');
  await dialogOpen('site');
  const look = await js('(() => { const d = document.querySelector("' + D + '"); return { disabled: [...d.querySelectorAll(".settings-row input, .ui-switch, .dd-trigger")].every((e) => e.disabled), setLabels: d.querySelectorAll(".config-set-label").length, resetSection: [...d.querySelectorAll(".config-section-foot button")].some((b) => b.textContent === "Reset section"), openCode: [...d.querySelectorAll(".config-section-foot button")].some((b) => b.textContent.includes("Open as code")) }; })()');
  const lookMenu = await labelMenu('document.querySelector("' + D + ' .config-set-label").closest("[data-option]")');
  await closeLabelMenu('document.querySelector("' + D + ' .config-set-label").closest("[data-option]")');
  await closeDialog();
  // The app's 240px panel: summaries stay one line, nothing scrolls sideways.
  await js('document.querySelector("' + P + '").style.width = "240px"');
  const narrow = await steady('(() => ({ oneLine: [...document.querySelectorAll("' + P + ' .config-index-summary")].every((s) => s.getBoundingClientRect().height < 20), sideways: [...document.querySelectorAll("[data-panel]")].filter((p) => p.scrollWidth > p.clientWidth + 1).map((p) => p.dataset.panel) }))()');
  await shot('config-panel-width', P);
  // A setting another panel owns: found by the search, listed by that panel's name, opening it.
  await type(P + ' .config-search input', 'font');
  const fontResult = await steady('(() => { const r = document.querySelector("' + P + ' .config-result[data-result=fonts]"); return r && { home: r.dataset.home, label: r.querySelector(".config-result-label").textContent }; })()');
  await click(P + ' .config-result[data-result=fonts]');
  const link = await js('window.configOpened.slice()');
  await type(P + ' .config-search input', '');
  // No Config dialog has a row that drills in (a chevron that opens a sub-panel, a nested group or a fold of one).
  const drillIns = {};
  const openTips = {};
  const firstFocus = {};
  const dimmed = {};
  // The disabled text color, read from the theme; then each enabled control (and a value inside a menu's trigger) whose
  // own color is that, and every quiet read-only box.
  const DIMMED =
    '(() => { const d = document.querySelector("' + D + '"); const probe = document.createElement("span"); probe.style.color = "var(--text-faint)"; d.appendChild(probe); const faint = getComputedStyle(probe).color; probe.remove(); const enabled = [...d.querySelectorAll("input:not(:disabled), .dd-trigger:not(:disabled), .dd-trigger:not(:disabled) > span:not(.dd-chevron), button.config-chip-remove, button.config-record-remove, button.config-records-add")]; return { faint: enabled.filter((e) => getComputedStyle(e).color === faint).map((e) => (e.closest("[data-option]") || {}).dataset ? e.closest("[data-option]").dataset.option + " " + e.className : e.className), boxes: d.querySelectorAll(".settings-read-only[data-tone=quiet]").length, notes: [...d.querySelectorAll(".settings-read-only[data-tone=note]")].map((n) => n.textContent) }; })()';
  for (const group of await js('[...document.querySelectorAll("' + P + ' .config-index-row")].map((r) => r.dataset.section)')) {
    await click(P + ' .config-index-row[data-section=' + group + ']');
    await dialogOpen(group);
    // Opened after keyboard use (the Tab above), no tip shows with the dialog: first focus is a real control.
    openTips[group] = await js('document.querySelectorAll(".prop-tip, .rail-tooltip").length');
    drillIns[group] = await js('[...document.querySelectorAll("' + D + ' .config-section-body [aria-expanded], ' + D + ' .config-section-body .config-disclosure")].filter((e) => !e.matches(".config-more-head, .dd-trigger")).length');
    firstFocus[group] = await js('(() => { const a = document.activeElement; return !a || !a.closest(".prop-label, [data-no-first-focus]"); })()');
    // Every row shown, "More options" too: an enabled control never wears the disabled text color, and nothing
    // stands in for a control as a dimmed empty box.
    await js('(() => { const more = document.querySelector("' + D + ' .config-more-head[aria-expanded=false]"); if (more) { more.click(); } return true; })()');
    dimmed[group] = await steady(DIMMED);
    await closeDialog();
  }
  // Images: an address pattern typed into the empty row (a refused host says why as its tip, nothing drafted), then a
  // valid one drafted; a refused image domain says why on its field and never becomes a chip.
  await click(P + ' .config-index-row[data-section=images]');
  await dialogOpen('images');
  const R = '[data-option$=remotePatterns]';
  const patternsEmpty = await steady('(() => { const r = document.querySelector("' + D + ' ' + R + '"); return { rows: r.querySelectorAll(".config-record").length, placeholders: [...r.querySelectorAll(".config-record input")].map((i) => i.placeholder), protocol: (r.querySelector(".config-record-protocol") || {}).textContent, add: !!r.querySelector(".config-records-add"), disabled: [...r.querySelectorAll("input")].some((i) => i.disabled) }; })()');
  const commitIn = async (selector, text) => {
    await type(selector, text);
    await js('document.querySelector(' + JSON.stringify(selector) + ').dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); true');
  };
  const hostField = D + ' ' + R + ' input.config-record-hostPattern';
  await commitIn(hostField, 'bad host!');
  const patternRefused = await until('(() => { const e = document.querySelector("' + hostField + '"); return e && e.getAttribute("aria-invalid") === "true" && { tip: e.dataset.tooltip, pending: (document.querySelector("' + D + ' .config-foot-pending") || {}).textContent || "" }; })()');
  await commitIn(hostField, '**.cdn.example.com');
  await seek('(() => { const p = document.querySelector("' + D + ' .config-foot-pending"); return p ? p.textContent : ""; })()', (text) => text.startsWith('1'));
  await commitIn(D + ' ' + R + ' .config-record input.config-record-pathPattern', '/images/**');
  const patternRows = await steady('(() => { const r = document.querySelector("' + D + ' ' + R + '"); return { rows: r.querySelectorAll(".config-record").length, add: !!r.querySelector(".config-records-add"), label: !!r.querySelector(".config-set-label") }; })()');
  const chipField = D + ' [data-option^=image][data-option$=domains] input.config-chip-input';
  await commitIn(chipField, 'not a host!');
  const domainRefused = await until('(() => { const e = document.querySelector("' + chipField + '"); return e && e.getAttribute("aria-invalid") === "true" && { tip: e.dataset.tooltip, chips: e.closest("[data-option]").querySelectorAll(".config-chip").length }; })()');
  // Image widths: a number tag input; a word or a fraction is refused on the field, a width becomes a tag.
  await js('(() => { const more = document.querySelector("' + D + ' .config-more-head[aria-expanded=false]"); if (more) { more.click(); } return true; })()');
  const widthField = D + ' [data-option$=breakpoints] input.config-chip-input';
  await until('document.querySelector("' + widthField + '") && true');
  const widthPlaceholder = await js('document.querySelector("' + widthField + '").placeholder');
  await commitIn(widthField, '64.5');
  const widthRefused = await until('(() => { const e = document.querySelector("' + widthField + '"); return e && e.getAttribute("aria-invalid") === "true" && e.dataset.tooltip; })()');
  await commitIn(widthField, '1280');
  await commitIn(widthField, '640');
  const widthTags = await steady('[...document.querySelectorAll("' + D + ' [data-option$=breakpoints] .config-chip")].map((c) => c.textContent)');
  await click(D + ' .config-section-foot button.primary');
  await until('document.querySelector(".config-review-dialog .source-lines-added") && true');
  const patternBatch = await js('JSON.stringify(window.configPreviews[window.configPreviews.length - 1].changes)');
  await js('[...document.querySelectorAll(".config-review-dialog .modal-footer button")].find((b) => !b.classList.contains("primary")).click()');
  await until('!document.querySelector(".config-review-dialog")');
  await closeDialog();
  const patterns = { widths: { placeholder: widthPlaceholder, refused: widthRefused, tags: widthTags }, empty: patternsEmpty, refused: patternRefused, rows: patternRows, domain: domainRefused, batch: patternBatch };
  // Languages: pick by native name, remove a tag, a custom code checked as a language tag.
  await click(P + ' .config-index-row[data-section=i18n]');
  await dialogOpen('i18n');
  // One open menu: three languages checked, one unchecked, the search keeping its text between them; the tags
  // follow once the menu closes.
  await click(D + ' .config-locale-add');
  await until('document.querySelector(".dd-popup .dd-search") && true');
  const rowOf = (code) => '[...document.querySelectorAll(".dd-popup .dd-option")].find((o) => (o.querySelector(".dd-hint") || {}).textContent === "' + code + '")';
  const toggleRow = (code) => js('(() => { const row = ' + rowOf(code) + '; row.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); row.click(); return true; })()');
  await type('.dd-popup .dd-search', 'français');
  const byNative = await steady('[...document.querySelectorAll(".dd-popup .dd-option .dd-hint")].map((h) => h.textContent)');
  await toggleRow('fr');
  await type('.dd-popup .dd-search', 'pt-br');
  const byCode = await steady('[...document.querySelectorAll(".dd-popup .dd-option .dd-hint")].map((h) => h.textContent)');
  await toggleRow('pt-BR');
  await type('.dd-popup .dd-search', 'amharic');
  await toggleRow('am');
  await type('.dd-popup .dd-search', '');
  const whileOpen = await js('({ open: !!document.querySelector(".dd-popup"), checked: [...document.querySelectorAll(".dd-popup .dd-option.selected .dd-hint")].map((h) => h.textContent), placeholderRow: [...document.querySelectorAll(".dd-popup .dd-option")].some((o) => o.textContent.includes("Add a language")) })');
  await toggleRow('fr');
  await js('document.querySelector(".dd-popup .dd-search").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true');
  await until('!document.querySelector(".dd-popup")');
  const tags = await steady('[...document.querySelectorAll("' + D + ' .config-locale-tag")].map((t) => t.dataset.locale)');
  await js('document.querySelector("' + D + ' .config-locale-tag[data-locale=am] .config-chip-remove").click()');
  const afterRemove = await steady('[...document.querySelectorAll("' + D + ' .config-locale-tag")].map((t) => t.dataset.locale)');
  // A code the list lacks: "Custom code…" at the end of the menu opens a field under the tags.
  await click(D + ' .config-locale-add');
  await until('document.querySelector(".dd-popup .dd-multi-action") && true');
  await js('document.querySelector(".dd-popup .dd-multi-action").click(); true');
  await until('document.querySelector("' + D + ' .config-locale-custom") && true');
  await type(D + ' .config-locale-custom', 'english');
  await js('document.querySelector("' + D + ' .config-locale-custom").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); true');
  const customError = await until('(() => { const e = document.querySelector("' + D + ' .config-locale-custom"); return e && e.getAttribute("aria-invalid") === "true" && e.dataset.tooltip; })()');
  await type(D + ' .config-locale-custom', 'gsw');
  await js('document.querySelector("' + D + ' .config-locale-custom").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); true');
  const withCustom = await steady('[...document.querySelectorAll("' + D + ' .config-locale-tag")].map((t) => t.dataset.locale)');
  const defaultOffered = await (async () => {
    await click(D + ' [data-option="i18n.defaultLocale"] .dd-trigger');
    await until('document.querySelector(".dd-popup .dd-option") && true');
    const offered = await js('[...document.querySelectorAll(".dd-popup .dd-option")].map((o) => (o.querySelector(".dd-hint") || {}).textContent).filter(Boolean)');
    await js('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true');
    return offered;
  })();
  await shot('config-languages', D);
  const locales = { byNative, byCode, whileOpen, tags, afterRemove, customError, withCustom, defaultOffered, pending: await js('(() => { const p = document.querySelector("' + D + ' .config-foot-pending"); return p ? p.textContent : ""; })()') };
  await closeDialog();
  // The panel at the owner's three widths (280px the smallest): nothing scrolls sideways and no index summary wraps.
  // With CONFIG_SHOTS set, each width is kept, with every section's dialog, a search and a dropdown (the app has one,
  // dark theme: src/app/styles.css).
  const widths = {};
  for (const theme of ['dark']) {
    await js('document.documentElement.dataset.theme = ' + JSON.stringify(theme) + '; true');
    for (const width of [280, 340, 380]) {
      await js('document.querySelector("' + P + '").style.width = "' + width + 'px"');
      widths[width] = await steady('(() => ({ sideways: [...document.querySelectorAll("' + P + ', ' + P + ' *")].filter((e) => e.scrollWidth > e.clientWidth + 1 && ["auto", "scroll"].includes(getComputedStyle(e).overflowX)).map((e) => e.className).slice(0, 5), panel: document.querySelector("' + P + '").scrollWidth <= document.querySelector("' + P + '").clientWidth + 1, oneLine: [...document.querySelectorAll("' + P + ' .config-index-summary")].every((s) => s.getBoundingClientRect().height < 20) }))()');
      await shot('width-' + width + '-' + theme + '-index', P);
      await type(P + ' .config-search input', 'address');
      await steady('document.querySelectorAll("' + P + ' .config-result").length');
      await shot('width-' + width + '-' + theme + '-search', P);
      await type(P + ' .config-search input', '');
    }
    if (SHOTS !== '') {
      // The dialogs at a 380px-wide dialog (a narrow window: the dialog is the window's width less its margins).
      win.setContentSize(412, 1400);
      await steady('innerWidth');
      for (const group of await js('[...document.querySelectorAll("' + P + ' .config-index-row")].map((r) => r.dataset.section)')) {
        await click(P + ' .config-index-row[data-section=' + group + ']');
        await dialogOpen(group);
        // Every fold opened, so the shot shows what each hides.
        await js('document.querySelectorAll("' + D + ' .config-more-head[aria-expanded=false], ' + D + ' .config-disclosure-head[aria-expanded=false]").forEach((b) => b.click()); true');
        await motionSettled();
        await shot('dialog-' + theme + '-' + group, D + ' .modal-body');
        if (group === 'site') {
          await click(D + ' [data-option=trailingSlash] .dd-trigger');
          await until('document.querySelector(".dd-popup .dd-option") && true');
          await shot('dialog-' + theme + '-site-dropdown', D);
          await js('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true');
          await until('!document.querySelector(".dd-popup")');
        }
        await closeDialog();
      }
    }
  }
  await js('document.documentElement.dataset.theme = "dark"; true');
  console.log('RESULT ' + JSON.stringify({ patterns, firstFocus, dimmed, labels, untouched, resetMenu, constantMenu, lookMenu, linked, focusInside, index, indexBorders, images, columns, drafted, review, batch, kept, afterReset, resetBatch, openedAt, dialogBorders, reopened, siteCode, rowCode, written, version, svgResults, found, byKey, byKeyOpen, marks, none, changedOnly, changedCount, look, narrow, link, fontResult, widths, surface, closedFirst, quiet, rowFill, rowHover, keyboardTip, sourceOpened, sourceClosed, drillIns, openTips, quietFirst, keptEdits, locales }));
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
  removeFolder(userData);
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 2000));
  } else {
    const seen = JSON.parse(line.slice('RESULT '.length));
    if (seen.error !== undefined) {
      check('the host page drew', false, `${seen.error}\n${seen.logs.join('\n').slice(0, 2000)}`);
    } else {
      check(
        'a request for "Site and URLs" opened that dialog, focus inside it',
        seen.linked === 'site' && seen.focusInside,
        JSON.stringify([seen.linked, seen.focusInside]),
      );
      const index = seen.index;
      check(
        'the index: thirteen small topics, one row each',
        index.length === 13 && index.some((row) => row.section === 'i18n') && !index.some((row) => row.section === 'env'),
        JSON.stringify(index.map((row) => row.section)),
      );
      check(
        'each section row has its own distinct Central icon and a chevron',
        index.every((row) => row.icon !== '' && row.chevron) && new Set(index.map((row) => row.icon)).size === 13,
        JSON.stringify(index.map((row) => row.icon)),
      );
      const row = (section) => index.find((each) => each.section === section) || {};
      check(
        'a section the config leaves alone reads "Default", no dot',
        row('prefetch').summary === 'Default' && !row('prefetch').dot,
        JSON.stringify(row('prefetch')),
      );
      check(
        'Images summarises in words, with a dot',
        row('images').summary === 'Remote images from 2 sites · Image layout: Constrained' &&
          row('images').dot &&
          /^\d+ settings? set in your config$/.test(row('images').dotTip),
        JSON.stringify(row('images')),
      );
      check('code is summarised as "set in code"', row('site').summary.includes('set in code') && row('site').dot, JSON.stringify(row('site')));
      check(
        'every summary is one line',
        index.every((each) => each.oneLine),
        JSON.stringify(index.filter((each) => !each.oneLine)),
      );
      check('the index draws no border', seen.indexBorders.length === 0, JSON.stringify(seen.indexBorders));
      const images = seen.images;
      check(
        'Images leads with its five common settings, each its own row, nothing to drill into',
        JSON.stringify(images.lead) === JSON.stringify(['image.domains', 'image.remotePatterns', 'image.layout', 'image.responsiveStyles', 'image.objectFit']),
        JSON.stringify(images.lead),
      );
      check('its four rarer settings fold under More options', images.more === 'false', JSON.stringify(images));
      check(
        'the app’s own dialog, named, no native select',
        images.role === 'dialog' && images.label === 'Images' && images.native === 0,
        JSON.stringify(images),
      );
      check('the dialog body keeps a stable scrollbar gutter', images.gutter === 'stable', images.gutter);
      check(
        'the footer: Open as code, Reset section, Done',
        ['Open as code', 'Reset section', 'Done'].every((label) => images.foot.some((text) => text.includes(label))),
        JSON.stringify(images.foot),
      );
      check(
        'a cluster opens into rows, label above a full-width control (a switch beside its label)',
        seen.columns.length === 4 && seen.columns.every(Boolean),
        JSON.stringify(seen.columns),
      );
      check(
        'two edits make no review until Done',
        seen.drafted.pending.startsWith('2') && !seen.drafted.review && seen.drafted.previews === 0,
        JSON.stringify(seen.drafted),
      );
      check('Done opens one review', Number(seen.review) > 0, String(seen.review));
      check(
        'the one review carries both edits',
        seen.batch ===
          JSON.stringify([
            { id: 'image.responsiveStyles', value: true },
            { id: 'image.dangerouslyProcessSVG', value: true },
          ]),
        seen.batch,
      );
      check('Cancel on the review keeps the draft', seen.kept.startsWith('2'), seen.kept);
      check(
        'a row’s reset is its blue label’s menu, "Reset to default (Astro’s default)", and drops its edit',
        seen.resetMenu.length === 1 &&
          /^Reset to default \(.+\)$/.test(seen.resetMenu[0].text) &&
          !seen.resetMenu[0].disabled &&
          seen.afterReset.startsWith('1'),
        JSON.stringify({ menu: seen.resetMenu, pending: seen.afterReset }),
      );
      {
        const set = seen.labels.filter((label) => label.state !== 'unset');
        const unset = seen.labels.filter((label) => label.state === 'unset');
        check(
          'a set value’s label is blue, a default one grey: never a dot',
          set.length > 0 &&
            unset.length > 0 &&
            set.every((label) => label.set) &&
            unset.every((label) => !label.set) &&
            set.every((label) => unset.every((plain) => plain.color !== label.color)),
          JSON.stringify(seen.labels),
        );
      }
      check(
        'opening every menu and set label without choosing writes nothing',
        seen.untouched.triggers > 0 &&
          seen.untouched.after.dialog &&
          seen.untouched.after.pending === '' &&
          seen.untouched.after.previews === seen.untouched.before.previews &&
          seen.untouched.after.states === seen.untouched.before.states,
        JSON.stringify(seen.untouched),
      );
      check(
        'a value from a constant offers its code; reset is disabled with the reason',
        seen.constantMenu.length === 2 &&
          seen.constantMenu[0].text.includes('Open as code') &&
          seen.constantMenu[1].disabled &&
          seen.constantMenu[1].reason.length > 0,
        JSON.stringify(seen.constantMenu),
      );
      const resetBatch = JSON.parse(seen.resetBatch);
      check(
        'Reset section drafts every plainly set option back to the default and drops edits to default ones',
        resetBatch.length === 2 && ['image.domains', 'image.layout'].every((id) => resetBatch.some((change) => change.id === id && change.value === undefined)),
        seen.resetBatch,
      );
      check(
        'Open as code opens astro.config at the section’s first written line',
        seen.openedAt.includes('file:astro.config.mjs@11'),
        JSON.stringify(seen.openedAt),
      );
      check('the dialog draws no border', seen.dialogBorders.length === 0, JSON.stringify(seen.dialogBorders));
      check('closing the dialog drops its draft', seen.reopened === true);
      const code = seen.siteCode;
      check(
        'a row set in code: one read-only field with the code highlighted and {} at its end, no chip, no row action',
        code && code.cue === '' && code.brace && code.chips === 0 && code.value === 'site: SITE_URL' && code.highlighted && code.open === '' && !code.input,
        JSON.stringify(code),
      );
      check('a row’s {} shows its code', typeof seen.rowCode === 'string' && seen.rowCode.includes("trailingSlash: 'always'"), String(seen.rowCode));
      check('one way to the section’s code: the footer’s, no {} in the header', seen.surface.header === 0, JSON.stringify(seen.surface));
      check('the dialog draws no focus ring of its own', seen.surface.dialog === 'none' && seen.surface.surface === 'none', JSON.stringify(seen.surface));
      check(
        'Open as code closes the dialog first, then opens the file at its line',
        seen.closedFirst === true && seen.openedAt.some((entry) => entry.startsWith('file:astro.config.mjs@')),
        JSON.stringify([seen.closedFirst, seen.openedAt]),
      );
      check(
        'a dialog opens with no tip showing and focus not on a "?"; a value set in code has no box',
        seen.quiet.tips === 0 && !seen.quiet.focusOnHelp && seen.quiet.codeBox === 'rgba(0, 0, 0, 0)',
        JSON.stringify(seen.quiet),
      );
      check('a row keeps its background when a field in it has focus', seen.rowFill.before === seen.rowFill.after, JSON.stringify(seen.rowFill));
      check(
        'a row keeps its background under the pointer',
        seen.rowHover.hovered && seen.rowHover.before === seen.rowHover.after,
        JSON.stringify(seen.rowHover),
      );
      check('Tab to a "?" shows its tip', seen.keyboardTip === true);
      check(
        'the web address’s source line opens its file at the line, the dialog closed first',
        seen.sourceClosed === true && seen.sourceOpened.some((entry) => /@\d/.test(entry)),
        JSON.stringify(seen.sourceOpened),
      );
      check(
        'no Config dialog has a row that drills in',
        Object.values(seen.drillIns).every((count) => count === 0) && Object.keys(seen.drillIns).length === 13,
        JSON.stringify(seen.drillIns),
      );
      check(
        'no dialog opens focused on a set label, a chip or a remove button',
        Object.values(seen.firstFocus).every(Boolean),
        JSON.stringify(seen.firstFocus),
      );
      check(
        'an enabled control never wears the disabled color; no dimmed empty box stands in for a control',
        Object.values(seen.dimmed).every((each) => each.faint.length === 0 && each.boxes === 0),
        JSON.stringify(seen.dimmed),
      );
      check(
        'only code can set Image service: it says so in plain words, with {} to write it',
        seen.dimmed.images.notes.length === 1 && seen.dimmed.images.notes[0] === 'Not set. Only code can set this.',
        JSON.stringify(seen.dimmed.images),
      );
      {
        const patterns = seen.patterns;
        check(
          'Image address patterns: an empty list is one row ready to type, examples as placeholders, never disabled',
          patterns.empty.rows === 1 &&
            !patterns.empty.disabled &&
            !patterns.empty.add &&
            patterns.empty.protocol === 'Any protocol' &&
            JSON.stringify(patterns.empty.placeholders) === JSON.stringify(['e.g. **.example.com', 'Any port', 'e.g. /images/**']),
          JSON.stringify(patterns.empty),
        );
        check(
          'a refused host says why as its tip and drafts nothing; a valid pattern is drafted and its path joins it',
          typeof patterns.refused.tip === 'string' &&
            patterns.refused.tip.length > 0 &&
            patterns.refused.pending === '' &&
            patterns.rows.rows === 1 &&
            patterns.rows.add &&
            patterns.rows.label,
          JSON.stringify(patterns),
        );
        check(
          'Done writes the pattern as Astro takes it, fields in a web address’s order',
          patterns.batch ===
            JSON.stringify([
              { id: 'image.remotePatterns', value: [{ hostname: '**.cdn.example.com', pathname: '/images/**' }] },
              { id: 'image.breakpoints', value: [1280, 640] },
            ]),
          patterns.batch,
        );
        check(
          'Image widths is a number tag input: Enter adds a width, a fraction is refused with its reason',
          patterns.widths.placeholder === 'e.g. 640, 1280, 1920' &&
            typeof patterns.widths.refused === 'string' &&
            patterns.widths.refused.length > 0 &&
            JSON.stringify(patterns.widths.tags) === JSON.stringify(['1280', '640']),
          JSON.stringify(patterns.widths),
        );
        check(
          'a refused image domain says why on its field and never becomes a chip',
          typeof patterns.domain.tip === 'string' && patterns.domain.tip.includes('not a host!') && patterns.domain.chips === 2,
          JSON.stringify(patterns.domain),
        );
      }
      check(
        'no dialog opens with a tip showing, even after keyboard use',
        Object.values(seen.openTips).every((count) => count === 0),
        JSON.stringify(seen.openTips),
      );
      check(
        'a dropdown focused as a dialog opens draws no ring',
        seen.quietFirst.trigger && seen.quietFirst.border === seen.quietFirst.rest && seen.quietFirst.outline === 'none',
        JSON.stringify(seen.quietFirst),
      );
      check(
        'opening code never drops edits: a cancelled or refused apply keeps the dialog and opens nothing',
        seen.keptEdits.afterCancel.dialog &&
          seen.keptEdits.afterCancel.opened === seen.keptEdits.openedBefore &&
          seen.keptEdits.afterCancel.pending.startsWith('2') &&
          seen.keptEdits.afterRefusal.dialog &&
          seen.keptEdits.afterRefusal.opened === seen.keptEdits.openedBefore,
        JSON.stringify(seen.keptEdits),
      );
      const locales = seen.locales;
      check(
        'a language is found by its own name and by its code',
        locales.byNative.includes('fr') && locales.byCode.includes('pt-BR'),
        JSON.stringify(locales),
      );
      check(
        'one open menu: checks stay, the menu stays open, no placeholder row; tags follow on close in code order',
        locales.whileOpen.open &&
          JSON.stringify(locales.whileOpen.checked) === JSON.stringify(['am', 'fr', 'pt-BR']) &&
          !locales.whileOpen.placeholderRow &&
          JSON.stringify(locales.tags) === JSON.stringify(['am', 'pt-BR']) &&
          JSON.stringify(locales.afterRemove) === JSON.stringify(['pt-BR']),
        JSON.stringify(locales),
      );
      check(
        'a custom code is checked: a word is refused with its reason as the tip, a valid code is kept',
        typeof locales.customError === 'string' && locales.customError.length > 0 && locales.withCustom.includes('gsw'),
        JSON.stringify(locales),
      );
      check(
        'the default language is chosen among the site’s languages',
        JSON.stringify(locales.defaultOffered) === JSON.stringify(['gsw', 'pt-BR']),
        JSON.stringify(locales.defaultOffered),
      );
      check(
        'a row written another way is shown as written',
        seen.written && seen.written.brace && seen.written.value.includes('allowedHosts: true'),
        JSON.stringify(seen.written),
      );
      check(
        'an option newer than the project’s Astro says so and is disabled',
        seen.version && seen.version.cue.includes('Needs Astro 7.2') && seen.version.disabled,
        JSON.stringify(seen.version),
      );
      check('Find a setting finds a rarer option', seen.svgResults.includes('image.dangerouslyProcessSVG'), JSON.stringify(seen.svgResults));
      check(
        'a result opens its dialog with More options open at the row, marked',
        seen.found && seen.found.found === 'true' && seen.found.more === 'true',
        JSON.stringify(seen.found),
      );
      check('a search finds an option by its key', JSON.stringify(seen.byKey) === JSON.stringify(['vite.build.cssTarget']), JSON.stringify(seen.byKey));
      check('a result inside a cluster opens the cluster at the row', seen.byKeyOpen === 'true', String(seen.byKeyOpen));
      check('a search by label marks the match', seen.marks.length > 0 && seen.marks.every((mark) => mark === 'compress'), JSON.stringify(seen.marks));
      check('no match is one quiet line', typeof seen.none === 'string' && seen.none.includes('zzzz'), String(seen.none));
      check(
        '"Changed" lists only what the config decides, with its count',
        seen.changedOnly.length === Number(seen.changedCount) && seen.changedOnly.length >= 6 && seen.changedOnly.every((state) => state !== 'unset'),
        JSON.stringify([seen.changedOnly, seen.changedCount]),
      );
      check(
        'a look-only role gets disabled controls, no reset and no code',
        seen.look.disabled && seen.lookMenu.every((item) => item.disabled || !item.text.startsWith('Reset')) && !seen.look.resetSection && !seen.look.openCode,
        JSON.stringify(seen.look),
      );
      check(
        'at 240px every summary stays one line and nothing scrolls sideways',
        seen.narrow.oneLine && seen.narrow.sideways.length === 0,
        JSON.stringify(seen.narrow),
      );
      for (const width of [280, 340, 380]) {
        const at = (seen.widths ?? {})[width];
        check(
          `at ${width}px nothing overflows sideways and summaries stay one line`,
          at && at.panel && at.oneLine && at.sideways.length === 0,
          JSON.stringify(at),
        );
      }
      check(
        '"Find a setting" lists fonts by the panel that owns them and opens it',
        seen.fontResult && seen.fontResult.home === 'fonts' && seen.fontResult.label === 'Fonts' && seen.link.includes('view:fonts'),
        JSON.stringify([seen.fontResult, seen.link]),
      );
    }
  }
  if (failures.length > 0) {
    console.error(`config-options-screen: ${failures.length} failed\n${failures.join('\n')}`);
    process.exitCode = 1;
    return;
  }
  console.log('config-options-screen: ok');
})();

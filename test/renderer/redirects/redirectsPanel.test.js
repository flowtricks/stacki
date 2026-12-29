// The Redirects screen and its windows, drawn by Chromium with the app's own stylesheets, measured at the Settings
// panel's narrowest widths.
//
//   node test/renderer/redirects/redirectsPanel.test.js
//
// Goal: the screen leads with what a designer does and is one calm list that holds at 280, 322 and 380px: nothing
// scrolls sideways, every redirect is one 28px line whose addresses end in an ellipsis instead of wrapping, the marks
// and addresses on a row share one centre line, the toolbar and the lead's buttons never wrap, and every "?" sits on its
// label's centre line. A warning mark shows only on a rule with a problem and a chip only when the screen's own state
// needs a look; an empty list is one card with one blue Add. Every control is named in redirectHelp.ts and has a "?" or
// a tip, or a stated reason it needs none; no control carries the browser's own `title`; nothing draws a border; the
// list's text meets AA contrast. The search filters and says when nothing matches. The add window checks as it is typed
// (a missing leading slash is one press to fix, then the page it would hide is flagged), the paste window reads a list
// line by line, and "Test an address" traces a visit to its end. A 40,000-line list is never cut: it is drawn a window
// at a time, scrolls to any row and is searched whole.
// Methodology: copies of the Lumos test site (studio/test/fixtures/site) with added pages and a `_redirects` file are
// described by the real RedirectsService in Node; the states are handed to a host page
// (test/helpers/redirectsPanelHost.tsx) bundled fresh from source and served from 127.0.0.1 to a hidden Electron window.
// Set REDIRECTS_SHOTS to a folder to keep a screenshot of each state. Every wait is a bounded poll. Nothing touches a
// real project and nothing leaves the computer.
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

const WIDTHS = [280, 322, 380];
const LONG = '/resources/guides/2024/how-to-plan-a-website-redesign-without-losing-search-traffic';
const PAGES = {
  'src/pages/about.astro': '<h1>About</h1>\n',
  'src/pages/pricing.astro': '<h1>Pricing</h1>\n',
  'src/pages/contact.astro': '<h1>Contact</h1>\n',
  'src/pages/blog/[slug].astro': '<h1>Post</h1>\n',
  [`src/pages${LONG}.astro`]: '<h1>Guide</h1>\n',
};
const REDIRECTS = [
  '# Moved pages',
  '/old-pricing  /pricing  301',
  `/guide  ${LONG}  301`,
  '/team  /people  301',
  '/people  /about  301',
  '/loop-a  /loop-b  301',
  '/loop-b  /loop-a  301',
  '/about  /contact  301',
  '/sale  /pricing  302',
  '/news/*  /blog/:splat  301',
  '/gone  /nowhere  301',
  '/fr/*  /fr/index.html  200  Country=fr',
  '',
].join('\n');

function copySite(parent, name, extra, config = (text) => text) {
  const site = path.join(parent, name);
  // Never its packages: where node_modules is a link (a worktree borrowing another checkout's), the copy would keep the
  // link, and the Astro version written below would overwrite the real package.
  fs.cpSync(repoPath('studio/test/fixtures/site'), site, { recursive: true, filter: (from) => path.basename(from) !== 'node_modules' });
  fs.mkdirSync(path.join(site, 'node_modules/astro'), { recursive: true });
  fs.writeFileSync(path.join(site, 'node_modules/astro/package.json'), '{ "version": "7.4.13" }\n');
  const file = path.join(site, 'astro.config.mjs');
  fs.writeFileSync(file, config(fs.readFileSync(file, 'utf8')));
  for (const [relative, text] of Object.entries({ ...PAGES, ...extra })) {
    fs.mkdirSync(path.dirname(path.join(site, relative)), { recursive: true });
    fs.writeFileSync(path.join(site, relative), text);
  }
  return site;
}

async function states() {
  const load = async (file) => import(pathToFileURL(repoPath(`dist/electron/project/${file}`)).href);
  const { RedirectsService } = await load('redirects/redirectsService.js');
  const { plainTextPort } = await load('changeSteps/textFiles.js');
  const parent = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-redirects-panel-')));
  const all = { siteSettings: true, code: true };
  const service = new RedirectsService({ port: plainTextPort });
  const empty = service.read(copySite(parent, 'empty', {}), all);
  const list = service.read(
    copySite(parent, 'list', {
      'wrangler.toml': 'name = "site"\n',
      'public/_redirects': REDIRECTS,
      'vercel.json': '{ "redirects": [{ "source": "/v/:slug", "destination": "/blog/:slug", "permanent": true }] }\n',
    }),
    all,
  );
  const config = service.read(
    copySite(parent, 'config', {}, (text) =>
      text.replace('site: SITE_URL,', "site: SITE_URL,\n  redirects: { '/posts/[slug]': '/blog/[slug]', '/home': '/' },"),
    ),
    all,
  );
  // A 2 MB, 40,000-line list: never cut, drawn a window at a time.
  const bigLines = Array.from({ length: 40_000 }, (_, index) => `/archive/2019/posts/old-article-number-${index}  /blog/article-number-${index}  301`);
  const big = service.read(copySite(parent, 'big', { 'public/_redirects': `${bigLines.join('\n')}\n` }), all);
  fs.rmSync(parent, { recursive: true, force: true });
  check(
    'the fixtures describe',
    empty.ok && list.ok && config.ok && big.ok,
    JSON.stringify([empty, list, config].map((each) => (each.ok ? 'ok' : each.error.code))),
  );
  return {
    panels: [
      ...WIDTHS.map((width) => ({ name: `list-${width}`, width, state: list.value, look: false })),
      { name: 'config-322', width: 322, state: config.value, look: false },
      ...WIDTHS.map((width) => ({ name: `empty-${width}`, width, state: empty.value, look: false })),
      { name: 'big-322', width: 322, state: big.value, look: false },
    ],
  };
}

// Runs in the page: what the screen draws at one panel, measured.
const MEASURE = `(name) => {
  const panel = document.querySelector('[data-panel="' + name + '"]');
  const box = (element) => element.getBoundingClientRect();
  // Inside a box that clips it (an address cut with an ellipsis): what shows ends at that box's edge.
  const clipped = (element) => { for (let e = element.parentElement; e && e !== panel; e = e.parentElement) { if (getComputedStyle(e).overflowX !== 'visible') { return true; } } return false; };
  const centre = (element) => { const r = box(element); return r.top + r.height / 2; };
  const rows = [...panel.querySelectorAll('[data-list=mine] .redirects-row')];
  const addresses = [...panel.querySelectorAll('[data-list=mine] .redirects-address')];
  const lineOf = (row) => [...row.querySelectorAll('.redirects-address, .redirects-arrow, .redirects-mark, .redirects-problem')].map(centre);
  const toolbar = panel.querySelector('.redirects-toolbar');
  const lead = panel.querySelector('.redirects-lead-actions');
  // Lines of controls: centres more than 2px apart are on different lines.
  const tops = (parent) => parent === null ? [] : [...parent.querySelectorAll('button, input')].map(centre).sort((a, b) => a - b).filter((value, index, all) => index === 0 || value - all[index - 1] > 2);
  const helpOff = [...panel.querySelectorAll('[data-help-for]')].map((label) => {
    const icon = label.querySelector('.prop-tip-icon');
    if (icon === null) { return label.dataset.helpFor + ':missing'; }
    // The last line of the label's own words (its text, not the icons beside it): the "?" sits on it.
    const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT, { acceptNode: (node) => node.textContent.trim() && !node.parentElement.closest('.prop-tip-icon, .info-hint-text, .redirects-issue-anchor') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP });
    const rects = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) { const range = document.createRange(); range.selectNodeContents(node); rects.push(...range.getClientRects()); }
    const text = rects.sort((a, b) => a.top - b.top)[rects.length - 1];
    return text && Math.abs(centre(icon) - (text.top + text.height / 2)) > 2 ? label.dataset.helpFor + ':' + Math.round(centre(icon) - (text.top + text.height / 2)) : '';
  }).filter(Boolean);
  return {
    // What reaches past the panel's edge (visually hidden description text aside): nothing, at any width.
    sideways: [...panel.querySelectorAll('*')].filter((element) => !element.closest('.info-hint-text') && !clipped(element) && box(element).width > 1 && box(element).right > box(panel).right + 0.5).map((element) => element.className.baseVal ?? element.className).concat(panel.scrollWidth > panel.clientWidth + 1 ? ['panel'] : []),
    rowHeights: [...new Set(rows.map((row) => Math.round(box(row).height)))],
    wrapped: addresses.filter((address) => address.scrollHeight > address.clientHeight + 1).length,
    ellipsized: addresses.filter((address) => address.scrollWidth > address.clientWidth + 1 && getComputedStyle(address).textOverflow !== 'ellipsis').length,
    cut: addresses.filter((address) => address.scrollWidth > address.clientWidth + 1).length,
    offCentre: rows.filter((row) => { const centres = lineOf(row); return Math.max(...centres) - Math.min(...centres) > 1; }).map((row) => row.dataset.rule),
    toolbarLines: tops(toolbar).length,
    leadLines: tops(lead).length,
    helpOff,
    marked: rows.filter((row) => row.querySelector('.redirects-problem') !== null).map((row) => row.dataset.rule),
    temporary: rows.filter((row) => row.querySelector('[data-status=temporary]') !== null).map((row) => row.dataset.rule),
    chips: [...panel.querySelectorAll('.redirects-chip')].map((chip) => chip.dataset.control),
    empty: panel.querySelector('.ui-empty-state') === null ? undefined : { title: panel.querySelector('.ui-empty-state-title').textContent, buttons: [...panel.querySelectorAll('.ui-empty-state button')].map((button) => button.className + '|' + button.textContent) },
    lead: (panel.querySelector('.redirects-lead-text') || { textContent: '' }).textContent,
    footer: (panel.querySelector('.redirects-footer') || { textContent: '' }).textContent,
  };
}`;

// Runs in the page: every control inside the given roots against redirectHelp.ts, native titles, borders and contrast.
const AUDIT = `(selectors) => {
  const help = window.redirectControls;
  const roots = selectors.flatMap((selector) => [...document.querySelectorAll(selector)]);
  const controls = roots.flatMap((root) => [...root.querySelectorAll('button, input, textarea, [role=radiogroup], .dd-trigger, [tabindex="0"]')]);
  const unnamed = [];
  const unknown = [];
  const unhelped = [];
  for (const control of controls) {
    const owner = control.closest('[data-control]');
    if (owner === null) {
      if (!control.closest('.prop-tip-icon, .ui-search-clear, .dd-menu, .ui-segmented, .u-segmented') && !control.classList.contains('prop-tip-icon')) { unnamed.push(control.outerHTML.slice(0, 90)); }
      continue;
    }
    const name = owner.dataset.control;
    const entry = help[name];
    if (entry === undefined) { unknown.push(name); continue; }
    if (entry.kind === 'help' && document.querySelector('[data-help-for="' + name + '"] .prop-tip-icon') === null) { unhelped.push(name); }
    if (entry.kind === 'tip' && owner.closest('.tip-anchor') === null && owner.closest('[aria-describedby]') === null && control.closest('[data-tooltip]:not([data-tooltip=""])') === null) { unhelped.push(name + ':tip'); }
    if (entry.kind === 'self' && entry.reason.length < 10) { unhelped.push(name + ':reason'); }
  }
  const titled = roots.flatMap((root) => [...root.querySelectorAll('[title]')]).filter((element) => element.getAttribute('title') !== '').map((element) => element.outerHTML.slice(0, 80));
  const borders = roots.flatMap((root) => [...root.querySelectorAll('*')]).filter((element) => !element.closest('button, input, textarea, .dd-trigger, .u-segmented, .ui-segmented, .modal-footer')).filter((element) => { const s = getComputedStyle(element); return ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(s['border' + side + 'Width']) > 0 && s['border' + side + 'Style'] !== 'none'); }).map((element) => element.className);
  const rgb = (text) => (text.match(/[\\d.]+/g) || []).map(Number);
  const luminance = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const backdrop = (element) => { for (let e = element; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length === 3 || (c.length === 4 && c[3] > 0.5)) { return c.slice(0, 3); } } return [30, 30, 30]; };
  const lowContrast = roots.flatMap((root) => [...root.querySelectorAll('.redirects-lead-text, .redirects-address .code-inline, .redirects-quiet, .redirects-saved-label, .redirects-order, .redirects-label-text, .redirects-trace-text, .redirects-other-title')]).map((element) => {
    const a = luminance(rgb(getComputedStyle(element).color).slice(0, 3));
    const b = luminance(backdrop(element));
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    return ratio < 4.5 ? element.className + ':' + ratio.toFixed(2) : '';
  }).filter(Boolean);
  return { controls: controls.length, unnamed, unknown: [...new Set(unknown)], unhelped: [...new Set(unhelped)], titled, borders, lowContrast };
}`;

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const SHOTS = ${JSON.stringify(process.env.REDIRECTS_SHOTS ?? '')};
const WIDTHS = ${JSON.stringify(WIDTHS)};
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
  const win = new BrowserWindow({ show: false, width: 3000, height: 1100, backgroundColor: '#1e1e1e', webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }, paintWhenInitiallyHidden: true });
  win.webContents.on('console-message', (event, level, message) => { logs.push(message); });
  await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (code) => { const outcome = await pollUntil({ what: code.slice(0, 120), read: () => js(code), until: Boolean }); return outcome.kind === 'reached' ? outcome.value : undefined; };
  const steady = (code) => waitForSteady({ what: code.slice(0, 120), read: () => js(code), until: () => true });
  const motionSettled = () => pollUntil({ what: 'motion settled', read: () => js(MOTION_SETTLED_EXPRESSION), until: Boolean });
  const shot = async (name, selector) => {
    if (SHOTS === '') { return; }
    fs.mkdirSync(SHOTS, { recursive: true });
    const box = await js('(() => { const r = document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect(); return { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height) }; })()');
    try { fs.writeFileSync(path.join(SHOTS, name + '.png'), (await capturePageRetrying(win.webContents, box)).toPNG()); } catch (error) { logs.push('shot ' + name + ': ' + String(error)); }
  };
  const type = (selector, text) => js('(() => { const input = document.querySelector(' + JSON.stringify(selector) + '); input.focus(); const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value").set.call(input, ' + JSON.stringify(text) + '); input.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
  const hover = async (selector) => { const p = await js('(() => { const r = document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()'); win.webContents.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y }); };
  await until('document.querySelectorAll("[data-redirects-screen]").length === 8 && document.querySelectorAll("[data-list=mine] .redirects-row").length > 20');
  const measured = {};
  for (const name of ['list-280', 'list-322', 'list-380', 'empty-280', 'empty-322', 'empty-380', 'config-322']) {
    measured[name] = await steady('(' + ${JSON.stringify(MEASURE)} + ')(' + JSON.stringify(name) + ')');
    await shot('panel-' + name, '[data-panel="' + name + '"]');
  }
  const audit = await js('(' + ${JSON.stringify(AUDIT)} + ')(["[data-redirects-screen]"])');
  // Hover: Edit and Remove appear over the row's end; the warning mark's tip says what and how it is fixed.
  await hover('[data-panel=list-280] [data-rule="/team"] .redirects-arrow');
  const hovered = await until('(() => { const a = document.querySelector("[data-panel=list-280] [data-rule=\\'/team\\'] .redirects-row-actions"); return a && getComputedStyle(a).display !== "none" && a.querySelectorAll("button").length; })()');
  await shot('hover-row-280', '[data-panel=list-280]');
  await hover('[data-panel=list-280] [data-rule="/team"] .redirects-problem');
  const problemTip = await until('document.querySelector(".settings-info-tip") && document.querySelector(".settings-info-tip").textContent');
  await shot('problem-tip-280', '[data-panel=list-280]');
  win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 1090 });
  // Search: a match narrows the list, nothing found is one quiet line.
  await type('[data-panel=list-322] .ui-search input', 'loop');
  const searched = await steady('[...document.querySelectorAll("[data-panel=list-322] [data-list=mine] .redirects-row")].map((r) => r.dataset.rule)');
  await type('[data-panel=list-322] .ui-search input', 'zzzz');
  const none = await until('document.querySelector("[data-panel=list-322] [data-no-match]") && document.querySelector("[data-panel=list-322] [data-no-match]").textContent');
  await shot('search-none-322', '[data-panel=list-322]');
  await type('[data-panel=list-322] .ui-search input', '');
  // The add window: a missing leading slash is one press to fix; the address it then names hides a page.
  await js('document.querySelector("[data-panel=list-322] .redirects-add-icon").click()');
  await until('document.querySelector(".redirects-dialog [data-control=dialog-from]")');
  // The window opens on its first field, never on a "?" whose tip would pop up at once.
  const focusFirst = await until('document.activeElement && document.activeElement.dataset.control === "dialog-from" && !document.querySelector(".settings-info-tip, .prop-tip") && true');
  await type('.redirects-dialog input[data-control=dialog-from]', 'pricing');
  const slashIssue = await until('document.querySelector(".redirects-dialog [data-help-for=dialog-from] [data-control=dialog-issue]") && true');
  await motionSettled();
  await shot('add-dialog-slash', '.redirects-dialog');
  await js('document.querySelector(".redirects-dialog [data-help-for=dialog-from] [data-control=dialog-issue]").click()');
  const fixedFrom = await until('document.querySelector(".redirects-dialog input[data-control=dialog-from]").value === "/pricing" && document.querySelector(".redirects-dialog [data-help-for=dialog-from] [data-control=dialog-issue]") && document.querySelector(".redirects-dialog input[data-control=dialog-from]").value');
  await shot('add-dialog-hides-page', '.redirects-dialog');
  const dialogAudit = await js('(' + ${JSON.stringify(AUDIT)} + ')([".redirects-dialog"])');
  const dialogHelp = await js('[...document.querySelectorAll(".redirects-dialog [data-help-for]")].map((l) => l.dataset.helpFor)');
  await js('document.querySelector(".redirects-dialog [data-control=dialog-cancel]").click()');
  await until('!document.querySelector(".redirects-dialog")');
  // Paste a list.
  await js('document.querySelector("[data-panel=list-322] .redirects-menu .more-menu-button").click()');
  const menu = await until('document.querySelector(".more-menu") && [...document.querySelectorAll(".more-menu [role=menuitem], .more-menu button")].map((b) => b.textContent)');
  await js('[...document.querySelectorAll(".more-menu [role=menuitem], .more-menu button")].find((b) => b.textContent.includes("Import")).click()');
  await until('document.querySelector(".redirects-dialog textarea")');
  await type('.redirects-dialog textarea', 'from,to,status\\nold-blog, /blog/hello, permanent\\n/summer /pricing temporary\\n/old-pricing /x\\n/only-one');
  const imported = await until('document.querySelectorAll(".redirects-dialog [data-import]").length === 4 && [...document.querySelectorAll(".redirects-dialog [data-import]")].map((r) => r.dataset.import)');
  const importButton = await js('document.querySelector(".redirects-dialog [data-control=import-add]").textContent');
  await motionSettled();
  await shot('import-dialog', '.redirects-dialog');
  const importAudit = await js('(' + ${JSON.stringify(AUDIT)} + ')([".redirects-dialog"])');
  await js('document.querySelector(".redirects-dialog [data-control=import-cancel]").click()');
  await until('!document.querySelector(".redirects-dialog")');
  // Test an address.
  await js('document.querySelector("[data-panel=list-322] .redirects-menu .more-menu-button").click()');
  await until('document.querySelector(".more-menu")');
  await js('[...document.querySelectorAll(".more-menu [role=menuitem], .more-menu button")].find((b) => b.textContent.includes("Test")).click()');
  await until('document.querySelector(".redirects-dialog input[data-control=test-address]")');
  await type('.redirects-dialog input[data-control=test-address]', '/team');
  const traced = await until('document.querySelector(".redirects-dialog [data-trace]") && { end: document.querySelector(".redirects-dialog [data-trace]").dataset.trace, steps: document.querySelectorAll(".redirects-dialog .redirects-trace-step").length, text: document.querySelector(".redirects-trace-text").textContent }');
  await motionSettled();
  await shot('test-dialog', '.redirects-dialog');
  await type('.redirects-dialog input[data-control=test-address]', '/loop-a');
  const loop = await until('document.querySelector(".redirects-dialog [data-trace=loop]") && true');
  await shot('test-dialog-loop', '.redirects-dialog');
  const testAudit = await js('(' + ${JSON.stringify(AUDIT)} + ')([".redirects-dialog"])');
  // The long list: 40,000 rules, a window of them drawn; scrolling draws the ones come into view; search finds one.
  const BIG = '[data-panel=big-322]';
  const bigOpen = await until('(() => { const l = document.querySelector("' + BIG + ' [data-list=mine]"); return l && { rows: Number(l.dataset.rows), drawn: l.querySelectorAll(".redirects-row").length, height: Math.round(l.getBoundingClientRect().height) }; })()');
  await js('(() => { const l = document.querySelector("' + BIG + ' [data-list=mine]"); window.scrollTo(0, l.getBoundingClientRect().top + window.scrollY + 20000 * 28); return true; })()');
  const bigScrolled = await until('!!document.querySelector("' + BIG + ' [data-rule$=number-20000]")');
  await js('window.scrollTo(0, 0)');
  await type(BIG + ' .ui-search input', 'number-39999');
  const bigFound = await until('(() => { const rows = [...document.querySelectorAll("' + BIG + ' [data-list=mine] .redirects-row")]; return rows.length === 1 && rows[0].dataset.rule; })()');
  await type(BIG + ' .ui-search input', '');
  console.log('RESULT ' + JSON.stringify({ measured, bigOpen, bigScrolled, bigFound, focusFirst, audit, hovered, problemTip, searched, none, slashIssue, fixedFrom, dialogAudit, dialogHelp, menu, imported, importButton, importAudit, traced, loop, testAudit }));
  win.destroy();
  app.exit(0);
  } catch (error) { console.log('RESULT ' + JSON.stringify({ error: String(error && error.stack || error), logs })); app.exit(0); }
});`;

function auditChecks(where, audit) {
  check(`${where}: every control is named in redirectHelp.ts`, audit.unnamed.length === 0, JSON.stringify(audit.unnamed));
  check(`${where}: every name is a known control`, audit.unknown.length === 0, JSON.stringify(audit.unknown));
  check(`${where}: every control has its "?", its tip, or a reason`, audit.unhelped.length === 0, JSON.stringify(audit.unhelped));
  check(`${where}: no browser title boxes`, audit.titled.length === 0, JSON.stringify(audit.titled));
  check(`${where}: no borders`, audit.borders.length === 0, JSON.stringify(audit.borders));
  check(`${where}: text meets AA contrast`, audit.lowContrast.length === 0, JSON.stringify(audit.lowContrast));
}

(async () => {
  const electronPath = (() => {
    try {
      return require('electron');
    } catch {
      return undefined;
    }
  })();
  if (typeof electronPath !== 'string') {
    console.log('redirects-panel: skipped  [needs the Electron binary]');
    return;
  }
  const input = await states();
  const directory = repoPath('node_modules/.stacki-test/redirects-panel');
  fs.mkdirSync(directory, { recursive: true });
  esbuild.buildSync({
    entryPoints: [repoPath('test/helpers/redirectsPanelHost.tsx')],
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
    `<!doctype html><html data-theme="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/host.css"><style>html,body{margin:0;background:var(--bg)}</style></head><body><div id="root"></div><script>window.redirectsHostInput = ${JSON.stringify(input).replace(/</g, '\\u003c')};</script><script src="/host.js"></script></body></html>`,
  );
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(
    electronPath,
    [probe, '--use-mock-keychain', `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-redirects-panel-data-'))}`],
    {
      encoding: 'utf8',
      timeout: 120_000,
      env: environment,
    },
  );
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 2000));
  } else {
    const seen = JSON.parse(line.slice('RESULT '.length));
    if (seen.error !== undefined) {
      check('the host page drew', false, `${seen.error}\n${seen.logs.join('\n').slice(0, 2000)}`);
    } else {
      for (const width of WIDTHS) {
        const list = seen.measured[`list-${width}`];
        const empty = seen.measured[`empty-${width}`];
        check(
          `${width}px: nothing scrolls sideways`,
          list.sideways.length === 0 && empty.sideways.length === 0,
          JSON.stringify({ list: list.sideways, empty: empty.sideways }),
        );
        check(`${width}px: every redirect is one 28px line`, JSON.stringify(list.rowHeights) === '[28]', JSON.stringify(list.rowHeights));
        check(`${width}px: no address wraps`, list.wrapped === 0, String(list.wrapped));
        check(`${width}px: a cut address ends in an ellipsis`, list.ellipsized === 0, String(list.ellipsized));
        check(`${width}px: marks and addresses share one centre line`, list.offCentre.length === 0, JSON.stringify(list.offCentre));
        check(`${width}px: the toolbar and the lead’s buttons never wrap`, list.toolbarLines === 1 && list.leadLines === 1, JSON.stringify(list));
        check(
          `${width}px: every "?" sits on its label’s centre line`,
          list.helpOff.length === 0 && empty.helpOff.length === 0,
          JSON.stringify([list.helpOff, empty.helpOff]),
        );
        check(
          `${width}px: the empty list is one card with one blue Add`,
          empty.empty?.buttons.length === 1 && empty.empty.buttons[0].includes('primary') && empty.empty.buttons[0].includes('Add redirect'),
          JSON.stringify(empty.empty),
        );
      }
      const list = seen.measured['list-280'];
      check('the long address is cut, not wrapped, at 280px', list.cut > 0, String(list.cut));
      check('it leads with what a designer does', list.lead.startsWith('Send visitors from one page to another'), list.lead);
      check(
        'a warning mark only on the rules with a problem',
        JSON.stringify([...list.marked].sort()) === JSON.stringify(['/about', '/gone', '/loop-a', '/loop-b', '/people', '/team'].sort()),
        JSON.stringify(list.marked),
      );
      check('a temporary redirect is marked with a clock', JSON.stringify(list.temporary) === JSON.stringify(['/sale']), JSON.stringify(list.temporary));
      check('no chip when all is well', list.chips.length === 0, JSON.stringify(list.chips));
      check('it says where the list is kept', list.footer.includes('public/_redirects') && list.footer.includes('First match wins'), list.footer);
      check(
        'astro.config without an adapter says forwarding pages',
        JSON.stringify(seen.measured['config-322'].chips) === '["forwarding"]' && seen.measured['empty-322'].chips.length === 0,
        JSON.stringify(seen.measured['config-322'].chips),
      );
      check('the screen has controls to audit', seen.audit.controls > 30, String(seen.audit.controls));
      auditChecks('screen', seen.audit);
      check('hovering a row shows Edit and Remove', seen.hovered === 2, String(seen.hovered));
      check(
        'the warning tip says what and how it is fixed',
        typeof seen.problemTip === 'string' && seen.problemTip.includes('point it straight at /contact'),
        String(seen.problemTip),
      );
      check('search narrows the list', JSON.stringify(seen.searched) === JSON.stringify(['/loop-a', '/loop-b']), JSON.stringify(seen.searched));
      check('search with nothing found is one quiet line', seen.none === 'No redirects match', String(seen.none));
      check('the add window opens on its first field, with no tip popping up', seen.focusFirst === true);
      check(
        'a 40,000-line list is listed whole but drawn a window at a time',
        seen.bigOpen?.rows === 40_000 && seen.bigOpen.drawn < 200 && seen.bigOpen.height >= 40_000 * 28,
        JSON.stringify(seen.bigOpen),
      );
      check('scrolling a long list draws the rows come into view', seen.bigScrolled === true);
      check('search finds one rule in 40,000', seen.bigFound === '/archive/2019/posts/old-article-number-39999', String(seen.bigFound));
      check('a missing leading slash is flagged as typed', seen.slashIssue === true);
      check('one press adds it, and the page it would hide is flagged', seen.fixedFrom === '/pricing', String(seen.fixedFrom));
      check(
        'the add window explains each idea',
        ['dialog-from', 'dialog-to-kind', 'dialog-status'].every((name) => seen.dialogHelp.includes(name)),
        JSON.stringify(seen.dialogHelp),
      );
      auditChecks('add window', seen.dialogAudit);
      check(
        'the menu offers paste, test, code and Astro’s options',
        ['Import a list', 'Test an address', 'Open as code', 'Astro redirect options'].every((label) => seen.menu.some((row) => row.includes(label))),
        JSON.stringify(seen.menu),
      );
      check(
        'a pasted list is read line by line',
        JSON.stringify(seen.imported) === JSON.stringify(['ok', 'ok', 'exists', 'columns']),
        JSON.stringify(seen.imported),
      );
      check('the paste button counts what it adds', seen.importButton === 'Add 2 redirects', seen.importButton);
      auditChecks('paste window', seen.importAudit);
      check(
        'testing an address follows the chain to the page',
        seen.traced?.end === 'page' && seen.traced.steps === 3 && seen.traced.text.includes('/contact'),
        JSON.stringify(seen.traced),
      );
      check('testing a loop says so', seen.loop === true);
      auditChecks('test window', seen.testAudit);
    }
  }
  if (failures.length > 0) {
    console.error(`redirects-panel: ${failures.length} failed\n${failures.join('\n')}`);
    process.exitCode = 1;
    return;
  }
  console.log('redirects-panel: ok');
})();

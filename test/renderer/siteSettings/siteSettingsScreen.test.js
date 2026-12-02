// The Site settings and Redirects screens and their "Review changes" windows, drawn by Chromium with the app's own
// stylesheets.
//
//   node test/renderer/siteSettings/siteSettingsScreen.test.js
//
// Goal: in real layout at the Settings panel's width, the Site screen shows each setting in its state (a value set
// by code is read-only with "Open as code", a plain one editable, one written another way shown as written), a
// look-only role gets disabled controls and says why, and a change opens a review of the exact lines and example
// addresses before anything is written. The screen is drawn as calm lists (docs/site-settings-screen.md): every
// group heading and row has its Central icon, each row ends with the right control (dropdown, switch, small input, a
// wide input for lists), help is a tip on the label (no info marks, no card per row, one shared fill per group), the
// Hosting and add-ons rows use the same design (Page settings' mode words, the adapter's mark, counted variables,
// quiet chips, one quiet line when empty), and the keyboard walks the rows in order, shows the focused row's tip and
// turns a switch with Space. The Redirects screen lists the rules with their problems (a loop, a page
// with no page behind it), says honestly that astro.config's redirects are forwarding pages, lists another hosting
// file's rules read-only, and its add window reviews the change before saving. Nothing on these screens draws a
// border (blocks are set apart by fills), and nothing scrolls sideways.
// Methodology: copies of the Lumos test site (studio/test/fixtures/site) are described by the real services in
// Node (a stand-in installed Astro, no network); the states and real plans are handed to a host page
// (test/helpers/siteSettingsScreenHost.tsx), bundled fresh from source and served from 127.0.0.1 to a hidden
// Electron window. Set SITE_SHOTS to a folder to keep a screenshot of each step. Every wait is a bounded poll.
// Nothing touches a real project and nothing leaves the computer.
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

const EXTRA_CONFIG = [
  'site: SITE_URL,',
  "  trailingSlash: 'always',",
  '  prefetch: true,',
  "  server: { host: '0.0.0.0' },",
  "  i18n: { defaultLocale: 'en', locales: ['en', 'fr'] },",
  "  redirects: { '/old-home': '/', '/team': '/nowhere/', '/loop-a/': '/loop-b/', '/loop-b/': '/loop-a/' },",
].join('\n');

// A site built on each visit: an adapter with a host mark, two declared environment variables, no redirects.
const HOSTING_CONFIG = (text) =>
  text
    .replace(
      'import sitemap from "@astrojs/sitemap";',
      'import sitemap from "@astrojs/sitemap";\nimport vercel from "@astrojs/vercel";\nimport { envField } from "astro/config";',
    )
    .replace(
      'site: SITE_URL,',
      [
        "output: 'server',",
        'adapter: vercel(),',
        "env: { schema: { PUBLIC_API_URL: envField.string({ context: 'client', access: 'public' }), API_SECRET: envField.string({ context: 'server', access: 'secret' }) } },",
      ].join('\n  '),
    );

function copySite(parent, name, extra, configOf = (text) => text.replace('site: SITE_URL,', EXTRA_CONFIG)) {
  const site = path.join(parent, name);
  fs.cpSync(repoPath('studio/test/fixtures/site'), site, { recursive: true });
  fs.mkdirSync(path.join(site, 'node_modules/astro'), { recursive: true });
  fs.writeFileSync(path.join(site, 'node_modules/astro/package.json'), '{ "version": "7.4.13" }\n');
  const config = path.join(site, 'astro.config.mjs');
  fs.writeFileSync(config, configOf(fs.readFileSync(config, 'utf8')));
  for (const [file, text] of Object.entries(extra)) {
    fs.mkdirSync(path.dirname(path.join(site, file)), { recursive: true });
    fs.writeFileSync(path.join(site, file), text);
  }
  return site;
}

async function states() {
  const load = async (file) => import(pathToFileURL(repoPath(`dist/electron/project/${file}`)).href);
  const { SiteSettingsService } = await load('siteSettings/siteSettingsService.js');
  const { RedirectsService } = await load('redirects/redirectsService.js');
  const { plainTextPort } = await load('changeSteps/textFiles.js');
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-site-screen-')));
  const all = { siteSettings: true, code: true };
  const main = copySite(parent, 'main', { 'vercel.json': '{ "redirects": [{ "source": "/blog/:slug", "destination": "/news/:slug", "permanent": true }] }\n' });
  const hosted = copySite(parent, 'hosted', {
    'wrangler.toml': 'name = "site"\n',
    'public/_redirects': '# Moved pages\n/old-pricing   /   301\n/docs/*  /guides/:splat  302\n/fr/*  /fr/index.html  200  Country=fr\n',
  });
  const hosting = copySite(parent, 'hosting', {}, HOSTING_CONFIG);
  const site = new SiteSettingsService({ port: plainTextPort });
  const redirects = new RedirectsService({ port: plainTextPort });
  const siteState = site.read(main, all);
  const hostingState = site.read(hosting, all);
  const sitePlan = site.preview(main, { revision: siteState.value.revision, changes: [{ field: 'base', value: '/docs' }] }, all);
  const configRedirects = redirects.read(main, all);
  const fileRedirects = redirects.read(hosted, all);
  const redirectsPlan = redirects.preview(
    main,
    { revision: configRedirects.value.revision, edit: { kind: 'add', rule: { from: '/pricing', to: '/', status: 301 } } },
    all,
  );
  fs.rmSync(parent, { recursive: true, force: true });
  check(
    'the fixtures describe',
    siteState.ok && hostingState.ok && sitePlan.ok && configRedirects.ok && fileRedirects.ok && redirectsPlan.ok,
    JSON.stringify([siteState, hostingState, sitePlan, configRedirects, fileRedirects, redirectsPlan].map((each) => (each.ok ? 'ok' : each.error.code))),
  );
  return {
    panels: [
      { name: 'site', kind: 'site', state: siteState.value, look: false },
      { name: 'site-look', kind: 'site', state: siteState.value, look: true },
      { name: 'site-hosting', kind: 'site', state: hostingState.value, look: false },
      { name: 'redirects-config', kind: 'redirects', state: configRedirects.value, look: false },
      { name: 'redirects-file', kind: 'redirects', state: fileRedirects.value, look: true },
    ],
    sitePlan: sitePlan.value,
    redirectsPlan: redirectsPlan.value,
  };
}

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const SHOTS = ${JSON.stringify(process.env.SITE_SHOTS ?? '')};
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
  const win = new BrowserWindow({ show: false, width: 1400, height: 1900, backgroundColor: '#1e1e1e', webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }, paintWhenInitiallyHidden: true });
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
  const type = (selector, text) => js('(() => { const input = document.querySelector(' + JSON.stringify(selector) + '); input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ' + JSON.stringify(text) + '); input.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
  await until('document.querySelectorAll("[data-site-screen]").length === 3 && document.querySelectorAll("[data-redirects-screen]").length === 2');
  await wait(300);
  const screen = await js('(() => { const site = document.querySelector("[data-panel=site]"); const look = document.querySelector("[data-panel=site-look]"); const states = Object.fromEntries([...site.querySelectorAll("[data-field]")].map((f) => [f.dataset.field, f.dataset.state])); return { states, openCode: !!site.querySelector("[data-field=site] .settings-icon-action[data-presence=always]"), lookDisabled: [...look.querySelectorAll("input, .ui-switch")].every((e) => e.disabled), lookText: look.querySelector(".seo-chips").textContent, sideways: [...document.querySelectorAll("[data-panel]")].filter((p) => p.scrollWidth > p.clientWidth + 1).map((p) => p.dataset.panel) }; })()');
  await shot('site-settings', '[data-panel=site]');
  await shot('site-settings-look-only', '[data-panel=site-look]');
  await shot('site-settings-hosting', '[data-panel=site-hosting]');
  const design = await js('(() => { const site = document.querySelector("[data-panel=site]"); const groups = [...site.querySelectorAll("[data-settings-group]")]; const rows = [...site.querySelectorAll(".settings-row:not([data-tone=follow])")]; const control = (field, selector) => !!site.querySelector("[data-field=" + field + "] " + selector); return { groups: groups.map((g) => g.dataset.settingsGroup), groupIcons: groups.filter((g) => g.querySelector(".settings-group-icon svg[data-central-icon]")).length, rowsWithoutIcon: rows.filter((r) => !r.querySelector(".settings-row-icon svg[data-central-icon]")).map((r) => r.textContent), rowsWithoutHelp: rows.filter((r) => !r.getAttribute("aria-describedby")).map((r) => r.textContent), infoMarks: site.querySelectorAll(".settings-info").length, cards: site.querySelectorAll(".site-field, .seo-card, .seo-section").length, rowFills: [...site.querySelectorAll(".settings-row")].filter((r) => getComputedStyle(r).backgroundColor !== "rgba(0, 0, 0, 0)").length, groupFills: groups.filter((g) => getComputedStyle(g.querySelector(".settings-group-body")).backgroundColor !== "rgba(0, 0, 0, 0)").length, controls: { choice: control("trailingSlash", ".settings-row-control .dd-trigger"), toggle: control("devToolbar", ".settings-row-control .ui-switch"), port: control("serverPort", ".settings-row-control input"), domains: control("imageDomains", ".settings-row-wide input"), codeChip: control("site", ".settings-row-control .settings-chip"), written: control("serverHost", ".settings-row-below .code-inline, .settings-row-below code"), strategy: !!site.querySelector("[data-part=prefetchStrategy] .dd-trigger") }, unsetQuiet: !!site.querySelector("[data-field=buildFormat] .dd-label.dim"), redirects: site.querySelector("[data-fact=redirects]").textContent }; })()');
  const hosting = await js('(() => { const h = document.querySelector("[data-panel=site-hosting] [data-settings-group=hosting]"); const text = (fact) => h.querySelector("[data-fact=" + fact + "]").textContent; return { output: text("output"), adapter: text("adapter"), adapterIcon: h.querySelector("[data-fact=adapter] .settings-row-icon svg").dataset.centralIcon, env: text("env"), envChips: h.querySelectorAll("[data-fact=env] .settings-chip").length, addOns: h.querySelectorAll("[data-fact=integrations] .settings-row-below .settings-chip").length, packages: !!h.querySelector("[data-fact=integrations] .settings-row-control [data-open=packages]"), redirects: text("redirects"), paragraphs: h.querySelectorAll("p").length }; })()');
  // The label's tip: a resting pointer on "Ending slash" shows its explanation.
  const labelBox = await js('(() => { const r = document.querySelector("[data-panel=site] [data-field=trailingSlash] .settings-help-anchor").getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()');
  win.webContents.sendInputEvent({ type: 'mouseMove', x: labelBox.x, y: labelBox.y });
  const hoverTip = await until('document.querySelector(".settings-info-tip") && document.querySelector(".settings-info-tip").textContent');
  win.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 });
  await until('!document.querySelector(".settings-info-tip")');
  await type('[data-panel=site] [data-field=base] input', '/docs');
  await js('document.querySelector("[data-panel=site] [data-field=base] input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))');
  const review = await until('document.querySelector(".site-review-dialog [data-review]") && { removed: document.querySelectorAll(".site-review-dialog .source-lines-removed").length, added: document.querySelectorAll(".site-review-dialog .source-lines-added").length, examples: [...document.querySelectorAll(".site-review-dialog [data-impact=examples] .source-impact-row")].map((r) => r.textContent), highlighted: document.querySelectorAll(".site-review-dialog .code-token").length }');
  await wait(600);
  await shot('site-settings-review', '.site-review-dialog');
  const siteBorders = await js('[...document.querySelectorAll("[data-site-screen] *, .site-review-body *")].filter((e) => !e.closest("button, input, .dd-trigger")).filter((e) => { const s = getComputedStyle(e); return ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(s["border" + side + "Width"]) > 0 && s["border" + side + "Style"] !== "none"); }).map((e) => e.className).slice(0, 10)');
  await js('[...document.querySelectorAll(".site-review-dialog .modal-footer button")][0].click()');
  await until('!document.querySelector(".site-review-dialog")');
  // The keyboard: Tab walks the rows in order and shows the focused row's tip; Space turns a switch, which proposes
  // the change and opens its review.
  // Through the DevTools protocol, because a hidden window has no keyboard focus for ordinary input events.
  win.webContents.debugger.attach('1.3');
  const KEYS = { Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }, Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' } };
  const key = async (name) => {
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', ...KEYS[name] });
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', ...KEYS[name] });
  };
  await js('document.querySelector("[data-panel=site] [data-field=buildFormat] .dd-trigger").focus()');
  const walk = [];
  for (let step = 0; step < 6; step++) {
    await key('Tab');
    await wait(60);
    walk.push(await js('(() => { const row = document.activeElement.closest(".settings-row"); return row ? (row.dataset.field || row.dataset.part || row.dataset.fact || "") : "none"; })()'));
  }
  const focusTip = await until('document.querySelector(".settings-info-tip") && document.querySelector(".settings-info-tip").textContent');
  await js('document.querySelector("[data-panel=site] [data-field=devToolbar] .ui-switch").focus()');
  await key('Space');
  const spaceReview = await until('document.querySelector(".site-review-dialog [data-review]") && true');
  await js('[...document.querySelectorAll(".site-review-dialog .modal-footer button")][0].click()');
  await until('!document.querySelector(".site-review-dialog")');
  const order = await js('[...document.querySelectorAll("[data-panel=site] .settings-row")].map((row) => row.dataset.field || row.dataset.part || row.dataset.fact || "")');
  const redirects = await js('(() => { const config = document.querySelector("[data-panel=redirects-config]"); const file = document.querySelector("[data-panel=redirects-file]"); return { rules: [...config.querySelectorAll("[data-list=mine] [data-rule]")].map((r) => r.dataset.rule), configChips: config.querySelector(".seo-chips").textContent, problems: [...config.querySelectorAll("[data-rule]")].find((r) => r.dataset.rule === "/loop-a/").textContent, others: [...config.querySelectorAll("[data-other]")].map((o) => o.dataset.other), fileRules: [...file.querySelectorAll("[data-list=mine] [data-rule]")].map((r) => r.dataset.rule + ":" + r.dataset.lock), fileMade: file.querySelector(".seo-made").textContent, fileEdit: file.querySelectorAll(".redirects-actions").length, fileAdd: !!file.querySelector(".seo-wide-button") }; })()');
  await shot('redirects-config', '[data-panel=redirects-config]');
  await shot('redirects-file', '[data-panel=redirects-file]');
  await js('document.querySelector("[data-panel=redirects-config] .seo-wide-button").click()');
  await until('document.querySelector(".redirects-dialog input")');
  await type('.redirects-dialog .redirects-field:nth-of-type(1) input', '/pricing');
  await type('.redirects-dialog .redirects-field:nth-of-type(2) input', '/');
  await wait(400);
  await shot('redirects-add', '.redirects-dialog');
  await js('[...document.querySelectorAll(".redirects-dialog .modal-footer button")].find((b) => b.classList.contains("primary")).click()');
  const redirectReview = await until('document.querySelector(".redirects-dialog [data-review]") && document.querySelectorAll(".redirects-dialog .source-lines-added").length');
  await wait(600);
  await shot('redirects-review', '.redirects-dialog');
  const redirectBorders = await js('[...document.querySelectorAll("[data-redirects-screen] *, .redirects-dialog-body *")].filter((e) => !e.closest("button, input, .dd-trigger, .u-segmented")).filter((e) => { const s = getComputedStyle(e); return ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(s["border" + side + "Width"]) > 0 && s["border" + side + "Style"] !== "none"); }).map((e) => e.className).slice(0, 10)');
  console.log('RESULT ' + JSON.stringify({ screen, design, hosting, hoverTip, walk, order, focusTip, spaceReview, review, siteBorders, redirects, redirectReview, redirectBorders }));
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
    console.log('site-settings-screen: skipped  [needs the Electron binary]');
    return;
  }
  const input = await states();
  const directory = repoPath('node_modules/.stacki-test/site-settings-screen');
  fs.mkdirSync(directory, { recursive: true });
  esbuild.buildSync({
    entryPoints: [repoPath('test/helpers/siteSettingsScreenHost.tsx')],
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
    `<!doctype html><html data-theme="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/host.css"><style>html,body{margin:0;background:var(--bg)}</style></head><body><div id="root"></div><script>window.siteHostInput = ${JSON.stringify(input).replace(/</g, '\\u003c')};</script><script src="/host.js"></script></body></html>`,
  );
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [probe, '--use-mock-keychain', `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-site-screen-data-'))}`], {
    encoding: 'utf8',
    timeout: 120_000,
    env: environment,
  });
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 2000));
  } else {
    const seen = JSON.parse(line.slice('RESULT '.length));
    if (seen.error !== undefined) {
      check('the host page drew', false, `${seen.error}\n${seen.logs.join('\n').slice(0, 2000)}`);
    } else {
      const states = seen.screen.states;
      check('the address set by code reads as code', states.site === 'code', JSON.stringify(states));
      check('…with a way to the file', seen.screen.openCode);
      check('a plain setting is editable', states.trailingSlash === 'value' && states.prefetch === 'value', JSON.stringify(states));
      check('a host name is shown as written', states.serverHost === 'unsupported', JSON.stringify(states));
      check('a setting not written is Astro’s default', states.base === 'unset' && states.devToolbar === 'unset', JSON.stringify(states));
      const design = seen.design;
      check(
        'every group is there, the hosting one last',
        JSON.stringify(design.groups) === JSON.stringify(['address', 'urls', 'languages', 'images', 'speed', 'preview', 'security', 'hosting']),
        JSON.stringify(design.groups),
      );
      check('every group heading has its icon', design.groupIcons === design.groups.length, String(design.groupIcons));
      check('every row has its icon', design.rowsWithoutIcon.length === 0, JSON.stringify(design.rowsWithoutIcon));
      check('every row carries its explanation as a tip', design.rowsWithoutHelp.length === 0, JSON.stringify(design.rowsWithoutHelp));
      check('no info mark is drawn', design.infoMarks === 0, String(design.infoMarks));
      check('no card per setting', design.cards === 0, String(design.cards));
      check('rows are not filled one by one', design.rowFills === 0, String(design.rowFills));
      check('each group shares one fill', design.groupFills === design.groups.length, String(design.groupFills));
      check(
        'each row ends with the right control',
        Object.values(design.controls).every((present) => present === true),
        JSON.stringify(design.controls),
      );
      check('a setting not written shows Astro’s default quietly', design.unsetQuiet);
      check('the redirects row counts and opens', design.redirects.includes('4 in astro.config') && design.redirects.includes('Open'), design.redirects);
      const hosting = seen.hosting;
      check('the hosting mode reads in Page settings’ words', hosting.output.includes('Build on each visit (SSR)'), hosting.output);
      check(
        'the adapter shows its host’s mark',
        hosting.adapterIcon === 'brand-vercel' && hosting.adapter.includes('@astrojs/vercel'),
        JSON.stringify(hosting),
      );
      check('declared variables are counted and named', hosting.env.includes('2 declared') && hosting.envChips === 2, JSON.stringify(hosting));
      check('add-ons are quiet chips with the way to Packages', hosting.addOns === 1 && hosting.packages, JSON.stringify(hosting));
      check('no redirects is one quiet line', hosting.redirects.includes('None in astro.config') && hosting.paragraphs === 0, JSON.stringify(hosting));
      check('a resting pointer on a label shows its tip', typeof seen.hoverTip === 'string' && seen.hoverTip.length > 0, String(seen.hoverTip));
      const walked = seen.walk.filter((row) => row !== 'none' && row !== '');
      check(
        'Tab walks the rows in order',
        walked.length > 2 && walked.every((row, index) => index === 0 || seen.order.indexOf(row) >= seen.order.indexOf(walked[index - 1])),
        JSON.stringify(seen.walk),
      );
      check('keyboard focus shows the row’s tip', typeof seen.focusTip === 'string' && seen.focusTip.length > 0, String(seen.focusTip));
      check('Space turns a switch and reviews the change', seen.spaceReview === true, String(seen.spaceReview));
      check('a look-only role gets disabled controls', seen.screen.lookDisabled);
      check('and is told why', seen.screen.lookText.includes('Look only'), seen.screen.lookText);
      check('nothing scrolls sideways', seen.screen.sideways.length === 0, JSON.stringify(seen.screen.sideways));
      check('a change opens a review of the lines it adds', seen.review && seen.review.added === 1, JSON.stringify(seen.review));
      check(
        'the review shows addresses before and after',
        seen.review && seen.review.examples.some((row) => row.includes('/docs/')),
        JSON.stringify(seen.review),
      );
      check('the review’s code is highlighted', seen.review && seen.review.highlighted > 0, JSON.stringify(seen.review));
      check('the Site screen draws no border', seen.siteBorders.length === 0, JSON.stringify(seen.siteBorders));
      check(
        'the config’s redirects are listed',
        JSON.stringify(seen.redirects.rules) === JSON.stringify(['/old-home', '/team', '/loop-a/', '/loop-b/']),
        JSON.stringify(seen.redirects.rules),
      );
      check('it says they are forwarding pages', seen.redirects.configChips.includes('Forwarding pages'), seen.redirects.configChips);
      check('a loop is flagged on its rule', seen.redirects.problems.includes('Loop'), seen.redirects.problems);
      check('vercel.json’s rules are shown beside them', seen.redirects.others.includes('vercel'), JSON.stringify(seen.redirects.others));
      check(
        'a _redirects list keeps rules it cannot edit, marked',
        JSON.stringify(seen.redirects.fileRules) === JSON.stringify(['/old-pricing:', '/docs/*:', '/fr/*:conditions']),
        JSON.stringify(seen.redirects.fileRules),
      );
      check('it says where the list is kept', seen.redirects.fileMade.includes('public/_redirects'), seen.redirects.fileMade);
      check('a designer without Code may still edit _redirects', seen.redirects.fileAdd && seen.redirects.fileEdit === 2, JSON.stringify(seen.redirects));
      check('adding a redirect reviews the change first', Boolean(seen.redirectReview), String(seen.redirectReview));
      check('the Redirects screen draws no border', seen.redirectBorders.length === 0, JSON.stringify(seen.redirectBorders));
    }
  }
  if (failures.length > 0) {
    console.error(`site-settings-screen: ${failures.length} failed\n${failures.join('\n')}`);
    process.exitCode = 1;
    return;
  }
  console.log('site-settings-screen: ok');
})();

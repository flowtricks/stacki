// Goal: Settings > Config's Hosting dialog (hosting mode, adapter and add-ons, the old Site screen's) reads and behaves right
// in real Chromium. The hosting mode and the
// adapter are custom dropdowns (never a native select) in Page settings' words with the adapters' brand marks, the
// host's adapter first; a look-only role gets them disabled with the reason as a tip. Choosing None opens Review
// changes with the package kept by default, and Cancel calls nothing that writes; Save writes once. Choosing "Build on
// each visit" in a site with no adapter opens the same "Add a server adapter" dialog the Pages panel does. The add-ons
// are read option by option: code is syntax highlighted, read-only and marked "Set in code", with its value when the
// file says it; a plain option is a real control whose change opens a review; the sitemap's options are Sitemap's
// (one home per setting), read-only here with "Open Sitemap". Nothing new draws a border.
//
//   node test/renderer/configOptions/configHostingChromium.test.js
//
// Method: copies of the Lumos test site (studio/test/fixtures/site, a stand-in installed Astro 7, no network) are read
// by the real services in Node: the screen states, the hosting plans and the add-ons view and plan. A harness
// (test/helpers/configHostingHarness.tsx) bundles the real screen and AdapterDialog over stand-in hosts that record every
// call, and is loaded from 127.0.0.1 in one hidden Electron window (mock keychain, a temporary profile), driven by
// clicks, and closed. Every wait is a bounded poll. Nothing touches a real project and nothing leaves the computer.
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

const SERVER_CONFIG = (text) =>
  text
    .replace('import sitemap from "@astrojs/sitemap";', 'import sitemap from "@astrojs/sitemap";\nimport vercel from "@astrojs/vercel";')
    .replace('site: SITE_URL,', "site: SITE_URL,\n  output: 'server',\n  adapter: vercel(),")
    .replace('import sitemap from "@astrojs/sitemap";', 'import sitemap from "@astrojs/sitemap";\nimport mdx from "@astrojs/mdx";')
    .replace('integrations: [', "integrations: [\n    mdx({\n      syntaxHighlight: 'shiki',\n    }),")
    .replace('filter: (page) =>', "changefreq: 'weekly',\n      filter: (page) =>");

function copySite(parent, name, configOf) {
  const site = path.join(parent, name);
  // Never its packages: where node_modules is a link (a worktree borrowing another checkout's), the copy would keep the
  // link, and the Astro version written below would overwrite the real package.
  fs.cpSync(repoPath('studio/test/fixtures/site'), site, { recursive: true, filter: (from) => path.basename(from) !== 'node_modules' });
  fs.mkdirSync(path.join(site, 'node_modules/astro'), { recursive: true });
  fs.writeFileSync(path.join(site, 'node_modules/astro/package.json'), '{ "version": "7.4.13" }\n');
  const config = path.join(site, 'astro.config.mjs');
  fs.writeFileSync(config, configOf(fs.readFileSync(config, 'utf8')));
  return fs.realpathSync(site);
}

async function inputs() {
  const load = async (file) => import(pathToFileURL(repoPath(`dist/electron/${file}`)).href);
  const { ConfigOptionsService } = await load('project/configOptions/configOptionsService.js');
  const { plainTextPort } = await load('project/changeSteps/textFiles.js');
  const { planHosting } = await load('project/rendering/siteHosting.js');
  const { planIntegration, readIntegrationsView } = await load('handlers/siteIntegrationsHandlers.js');
  const parent = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-site-hosting-')));
  try {
    const server = copySite(parent, 'server', SERVER_CONFIG);
    const plain = copySite(parent, 'static', (text) => text);
    const config = new ConfigOptionsService({ port: plainTextPort });
    const all = { config: true, code: true };
    const serverState = config.read(server, all);
    const staticState = config.read(plain, all);
    const none = planHosting(server, { kind: 'no-adapter' }, 'vercel');
    const mode = planHosting(server, { kind: 'mode', mode: 'static' }, 'vercel');
    const add = planHosting(plain, { kind: 'adapter', adapter: 'vercel', then: 'server' }, 'vercel');
    const view = readIntegrationsView(server);
    const option = planIntegration(server, { kind: 'set', index: 0, path: ['syntaxHighlight'], value: 'prism' });
    check(
      'the fixtures plan',
      [serverState, staticState, none, mode, add, option].every((each) => each.ok),
      JSON.stringify([serverState, staticState, none, mode, add, option].map((each) => (each.ok ? 'ok' : each.error.code))),
    );
    return {
      panels: [
        { name: 'server', state: serverState.value, look: false },
        { name: 'static', state: staticState.value, look: false },
        { name: 'look', state: serverState.value, look: true },
      ],
      hostingPlans: { 'no-adapter': none.value, mode: mode.value, adapter: add.value },
      integrations: view,
      integrationPlan: option.value,
    };
  } finally {
    removeFolder(parent);
  }
}

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const { MOTION_SETTLED_EXPRESSION, pollUntil } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
app.on('window-all-closed', () => {});
const logs = [];
app.whenReady().then(async () => { try {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const file = path.join(DIRECTORY, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(DIRECTORY) || !fs.existsSync(file)) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' });
    response.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const win = new BrowserWindow({ show: false, width: 1400, height: 1900, backgroundColor: '#1e1e1e', webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true }, paintWhenInitiallyHidden: true });
  win.webContents.on('console-message', (event, level, message) => { logs.push(message); });
  await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (code) => { const outcome = await pollUntil({ what: code.slice(0, 120), read: () => js(code), until: Boolean }); return outcome.kind === 'reached' ? outcome.value : undefined; };
  const settled = () => pollUntil({ what: 'motion settled', read: () => js(MOTION_SETTLED_EXPRESSION), until: Boolean });
  // CONFIG_SHOTS names a folder to keep a picture of each step in; without it nothing is written.
  const SHOTS = process.env.CONFIG_SHOTS;
  const shot = async (name) => { if (!SHOTS) { return; } await settled(); const image = await capturePageRetrying(win.webContents); fs.writeFileSync(path.join(SHOTS, name + '.png'), image.toPNG()); };
  const pick = (panel, trigger, label) => js('(() => { document.querySelector("[data-panel=' + panel + '] ' + trigger + '").click(); return true; })()')
    .then(() => until('document.querySelector(".dd-popup .dd-option") && true'))
    .then(() => js('(() => { const option = [...document.querySelectorAll(".dd-popup .dd-option")].find((o) => o.querySelector(".dd-option-label").textContent === ' + JSON.stringify(label) + '); option.click(); return true; })()'));
  const cancel = async (dialog) => { await settled(); await js('[...document.querySelectorAll("' + dialog + ' .modal-footer button, ' + dialog + ' .page-settings-confirm-buttons button")][0].click()'); await until('!document.querySelector("' + dialog + '")'); };
  const D = '.config-section-dialog';
  const openBuild = async (panel) => {
    await js('(() => { document.querySelector("[data-panel=' + panel + '] .config-index-row[data-section=hosting]").click(); return true; })()');
    await until('document.querySelector("' + D + ' [data-option=output]") && true');
    await settled();
  };
  const closeSection = async () => {
    await js('[...document.querySelectorAll("' + D + ' .modal-header button")].find((b) => b.getAttribute("aria-label") === "Close").click()');
    await until('!document.querySelector("' + D + '")');
  };
  const pickIn = (trigger, label) => js('(() => { document.querySelector("' + D + ' ' + trigger + '").click(); return true; })()')
    .then(() => until('document.querySelector(".dd-popup .dd-option") && true'))
    .then(() => js('(() => { const option = [...document.querySelectorAll(".dd-popup .dd-option")].find((o) => o.querySelector(".dd-option-label").textContent === ' + JSON.stringify(label) + '); option.click(); return true; })()'));
  const result = {};
  await until('document.querySelectorAll("[data-config-screen]").length === 3 && document.querySelectorAll(".config-index-row").length > 0');
  // A look-only role: the hosting dropdowns disabled with the reason as a tip, no add-on option editable.
  await openBuild('look');
  result.look = await until('(() => { const d = document.querySelector("' + D + '"); const mode = d.querySelector(".site-hosting-mode"); if (!mode || !d.querySelector(".site-addon")) { return undefined; } return { disabled: mode.disabled && d.querySelector(".site-hosting-adapter").disabled, tip: !!d.querySelector("[data-option=output] .tip-anchor[aria-describedby]"), inputs: [...d.querySelectorAll(".site-addon input")].every((i) => i.disabled) }; })()');
  await closeSection();
  await openBuild('server');
  result.rows = await until('(() => { const d = document.querySelector("' + D + '"); const mode = d.querySelector(".site-hosting-mode"); const adapter = d.querySelector(".site-hosting-adapter"); const sitemap = d.querySelector(".site-addon[data-addon$=sitemap]"); const mdx = d.querySelector(".site-addon[data-addon$=mdx]"); if (!mode || !adapter || !sitemap || !mdx) { return undefined; } return { mode: mode.textContent, adapter: adapter.textContent, logo: (adapter.querySelector(".brand-logo") || { dataset: {} }).dataset.logo, selects: document.querySelectorAll("select").length, order: [...d.querySelectorAll("[data-option]")].map((r) => r.dataset.option).filter((id) => ["output", "adapter", "integrations"].includes(id)), filterTokens: sitemap.querySelectorAll("[data-option=filter] .code-inline .code-token").length, filterMark: !!sitemap.querySelector("[data-option=filter] .prop-expr-toggle") && !sitemap.querySelector("[data-option=filter] .settings-chip"), changefreqDisabled: (sitemap.querySelector("[data-option=changefreq] input") || { disabled: false }).disabled, openSitemap: !!sitemap.querySelector("[data-open=sitemap]"), mdxValue: (mdx.querySelector("[data-option=syntaxHighlight] input") || {}).value }; })()');
  await shot('config-hosting-build');
  // The adapter list: None first, then the host's adapter, each with its mark.
  await js('document.querySelector("' + D + ' .site-hosting-adapter").click()');
  result.options = await until('(() => { const options = [...document.querySelectorAll(".dd-popup .dd-option")]; return options.length > 0 ? options.map((o) => [o.querySelector(".dd-option-label").textContent, (o.querySelector(".brand-logo") || { dataset: {} }).dataset.logo, (o.querySelector(".dd-hint") || {}).textContent || ""]) : undefined; })()');
  await shot('config-hosting-adapters');
  await js('[...document.querySelectorAll(".dd-popup .dd-option")].find((o) => o.querySelector(".dd-option-label").textContent === "None").click()');
  result.noneReview = await until('(() => { const d = document.querySelector("[data-hosting-review]"); const sw = d && d.querySelector("[data-remove-package]"); return sw ? { remove: sw.dataset.removePackage, removed: d.querySelectorAll(".source-lines-removed .code-token").length, text: d.textContent } : undefined; })()');
  result.bordersInReview = await js('[...document.querySelectorAll(".config-review-body *")].filter((e) => !e.closest("button, input")).filter((e) => { const s = getComputedStyle(e); return ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(s["border" + side + "Width"]) > 0 && s["border" + side + "Style"] !== "none"); }).map((e) => e.className).slice(0, 10)');
  await shot('config-hosting-review');
  await cancel('.config-review-dialog');
  result.afterCancel = await js('window.siteHostingCalls.slice()');
  await pickIn('.site-hosting-adapter', 'None');
  await until('document.querySelector("[data-hosting-review] [data-remove-package]") && true');
  await settled();
  await js('document.querySelector(".config-review-dialog .modal-footer button.primary").click()');
  await until('!document.querySelector(".config-review-dialog")');
  result.afterSave = await js('window.siteHostingCalls.slice()');
  // A plain add-on option: a real control whose change opens a review.
  await js('(() => { const input = document.querySelector("' + D + ' .site-addon[data-addon$=mdx] [data-option=syntaxHighlight] input"); input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "prism"); input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true; })()');
  result.optionReview = await until('(() => { const d = document.querySelector("[data-integration-review]"); return d && d.querySelector(".source-lines-added") ? d.querySelector(".source-lines-added").textContent : undefined; })()');
  await cancel('.config-review-dialog');
  // The sitemap's options are Sitemap's: its action opens that panel.
  await js('(() => { document.querySelector("' + D + ' [data-open=sitemap]").click(); return true; })()');
  result.borders = await js('[...document.querySelectorAll("' + D + ' [data-option=integrations] *, ' + D + ' [data-option=output] *, ' + D + ' [data-option=adapter] *")].filter((e) => !e.closest("button, input, .dd-trigger")).filter((e) => { const s = getComputedStyle(e); return ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(s["border" + side + "Width"]) > 0 && s["border" + side + "Style"] !== "none"); }).map((e) => e.className).slice(0, 10)');
  // The add-on's {} action: the dialog closes first, then astro.config opens at the block's lines, first through last.
  await js('(() => { document.querySelector("' + D + ' .site-addon[data-addon$=mdx] .site-addon-head button").click(); return true; })()');
  result.closedFirst = Boolean(await until('!document.querySelector("' + D + '")'));
  result.calls = await until('(() => { const calls = window.siteHostingCalls.slice(); return calls.some((call) => call.startsWith("open:")) ? calls : undefined; })()');
  // "Build on each visit" in a site with no adapter: the Pages panel's own dialog.
  await openBuild('static');
  await pickIn('.site-hosting-mode', 'Build on each visit (SSR)');
  result.adapterDialog = await until('(() => { const d = document.querySelector(".page-rendering-adapter"); return d && d.querySelector(".harness-diff") ? { title: d.querySelector(".page-settings-title").textContent, install: d.querySelector(".page-rendering-package").textContent } : undefined; })()');
  await cancel('.page-rendering-adapter');
  console.log('RESULT ' + JSON.stringify(result));
  win.destroy();
  server.close();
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
    console.log('site-hosting: skipped  [needs the Electron binary]');
    return;
  }
  const input = await inputs();
  const directory = repoPath('node_modules/.stacki-test/config-hosting');
  fs.mkdirSync(directory, { recursive: true });
  esbuild.buildSync({
    entryPoints: [repoPath('test/helpers/configHostingHarness.tsx')],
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
    `<!doctype html><html data-theme="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/host.css"><style>html,body{margin:0;background:var(--bg)}</style></head><body><div id="root"></div><script>window.siteHostingInput = ${JSON.stringify(input).replace(/</g, '\\u003c')};</script><script src="/host.js"></script></body></html>`,
  );
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-site-hosting-data-'));
  const run = spawnSync(electronPath, [probe, '--use-mock-keychain', `--user-data-dir=${profile}`], { encoding: 'utf8', timeout: 120_000, env: environment });
  removeFolder(profile);
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 2000));
  } else {
    const seen = JSON.parse(line.slice('RESULT '.length));
    if (seen.error !== undefined) {
      check('the harness drew', false, `${seen.error}\n${seen.logs.join('\n').slice(0, 2000)}`);
    } else {
      const rows = seen.rows ?? {};
      const look = seen.look ?? {};
      check(
        'hosting mode, adapter and add-ons are the Hosting dialog',
        JSON.stringify(rows.order) === JSON.stringify(['output', 'adapter', 'integrations']),
        JSON.stringify(rows),
      );
      check('the mode reads in Page settings’ words', rows.mode === 'Build on each visit (SSR)', JSON.stringify(rows));
      check('the adapter shows its brand mark', rows.adapter === 'Vercel' && rows.logo === 'vercel', JSON.stringify(rows));
      check('no native select anywhere', rows.selects === 0, JSON.stringify(rows));
      check('a look-only role gets disabled dropdowns, with the reason as a tip', look.disabled && look.tip, JSON.stringify(look));
      check('a code option is one highlighted helper line with one {}, no chip', rows.filterTokens > 0 && rows.filterMark, JSON.stringify(rows));
      check('a plain option is a real control holding its value', rows.mdxValue === 'shiki', JSON.stringify(rows));
      check('the sitemap’s options are Sitemap’s: read-only here, with "Open Sitemap"', rows.changefreqDisabled && rows.openSitemap, JSON.stringify(rows));
      check('a look-only role cannot change add-on options', look.inputs, JSON.stringify(look));
      const options = seen.options ?? [];
      check(
        'the adapter list: None, then the host’s adapter (marked), each with its mark',
        JSON.stringify(options.map((each) => each[0])) === JSON.stringify(['None', 'Vercel', 'Netlify', 'Cloudflare', 'Node.js']) &&
          options[1][1] === 'vercel' &&
          options[1][2] !== '' &&
          options[4][1] === 'nodedotjs',
        JSON.stringify(options),
      );
      check(
        'choosing None reviews the change, package kept by default',
        seen.noneReview && seen.noneReview.remove === 'no' && seen.noneReview.removed > 0,
        JSON.stringify(seen.noneReview),
      );
      check('nothing in the review draws a border', (seen.bordersInReview ?? ['?']).length === 0, JSON.stringify(seen.bordersInReview));
      check('Cancel writes nothing', !(seen.afterCancel ?? ['apply']).some((call) => call.startsWith('apply')), JSON.stringify(seen.afterCancel));
      const applies = (seen.afterSave ?? []).filter((call) => call.startsWith('apply:'));
      check('Save writes once, keeping the package', applies.length === 1 && applies[0].includes('"removePackage":false'), JSON.stringify(seen.afterSave));
      check(
        '"each visit" with no adapter opens "Add a server adapter"',
        seen.adapterDialog && seen.adapterDialog.title === 'Add a server adapter' && seen.adapterDialog.install.includes('@astrojs/vercel'),
        JSON.stringify(seen.adapterDialog),
      );
      check(
        'a changed option opens its review with the new literal',
        typeof seen.optionReview === 'string' && seen.optionReview.includes("'prism'"),
        JSON.stringify(seen.optionReview),
      );
      const calls = seen.calls ?? [];
      const opened = calls.find((call) => call.startsWith('open:'));
      const lines = opened === undefined ? [] : opened.split(':').at(-1).split('-').map(Number);
      check(
        'the add-on’s {} opens astro.config at its lines, first through last',
        opened !== undefined && opened.startsWith('open:astro.config.') && lines.length === 2 && lines[0] >= 1 && lines[1] > lines[0],
        JSON.stringify(calls),
      );
      check(
        'the option edit names its add-on and key',
        calls.some((call) => call.startsWith('planIntegration:') && call.includes('"syntaxHighlight"')),
        JSON.stringify(calls),
      );
      check(
        'no dialog was confirmed but the one Save',
        calls.filter((call) => call.startsWith('apply') || call.startsWith('addAdapter')).length === 1,
        JSON.stringify(calls),
      );
      check('"Open Sitemap" opens the Sitemap panel', calls.includes('view:sitemap'), JSON.stringify(calls));
      check('opening code from the dialog closes the dialog first', seen.closedFirst === true, JSON.stringify(seen.closedFirst));
      check('the hosting and add-on rows draw no borders', (seen.borders ?? ['?']).length === 0, JSON.stringify(seen.borders));
    }
  }
  if (failures.length > 0) {
    console.error(`site-hosting: ${failures.length} failed\n${failures.join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('site-hosting: passed');
  }
})();

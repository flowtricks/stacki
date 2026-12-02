// The Packages screen, its "Review changes" window and "Add a package", drawn by Chromium with the app's own stylesheets.
//
//   node test/renderer/packages/packagesScreen.test.js
//
// Goal: in real layout at the Settings panel's width, Project health shows short plain rows when something needs a
// look (a security warning first, Node.js too old for Astro with how to fix it, a newer Astro said without arrows,
// updates counted) and one calm line when all is up to date; the list groups packages in plain words and opens one to
// its details; Update opens a review of the exact command and package.json lines before anything runs, with install
// scripts blocked unless switched on; Add a package offers Astro's integrations, searches, shows a package's facts in
// plain words and reviews before installing; a project on another package manager, or a role without Code, only
// looks and says why; the first online check asks first. Nothing draws a border; nothing scrolls sideways.
// Methodology: stand-in sites in the OS temp folder are described by the real packages service in Node (no network,
// no package manager run: the checks' results are put in its memory directly), and the states and a real plan are
// handed to a host page (test/helpers/packagesScreenHost.tsx), bundled fresh from source and served from 127.0.0.1 to
// a hidden Electron window. Set PACKAGES_SHOTS to a folder to keep a screenshot of each step. Every wait is a bounded
// poll. Nothing touches a real project and nothing leaves the computer.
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

const ALL = { packages: true, code: true };

function writeSite(parent, name, { manager }) {
  const root = path.join(parent, name);
  const files = {
    'package.json': JSON.stringify(
      {
        name: 'site',
        private: true,
        dependencies: { astro: '^7.4.13', '@astrojs/mdx': '^4.2.0', 'tiny-lib': '^1.0.0', 'needs-react': '^1.0.0' },
        devDependencies: { prettier: '3.6.2' },
        scripts: { format: 'prettier --write .' },
      },
      null,
      2,
    ),
    'astro.config.mjs':
      "import { defineConfig } from 'astro/config';\nimport mdx from '@astrojs/mdx';\n\nexport default defineConfig({\n  integrations: [mdx()],\n});\n",
    'src/pages/index.astro': "---\nimport { hello } from 'tiny-lib';\n---\n<h1>{hello()}</h1>\n",
    'node_modules/astro/package.json': JSON.stringify({ name: 'astro', version: '7.4.13', engines: { node: '>=22.12.0' }, bin: { astro: 'bin/astro.mjs' } }),
    'node_modules/@astrojs/mdx/package.json': JSON.stringify({ name: '@astrojs/mdx', version: '4.2.1', keywords: ['astro-integration'] }),
    'node_modules/tiny-lib/package.json': JSON.stringify({ name: 'tiny-lib', version: '1.0.0', description: 'Small helpers for strings and dates.' }),
    'node_modules/needs-react/package.json': JSON.stringify({
      name: 'needs-react',
      version: '1.0.0',
      description: 'A widget.',
      peerDependencies: { react: '^18' },
    }),
    'node_modules/prettier/package.json': JSON.stringify({ name: 'prettier', version: '3.6.2', bin: { prettier: 'bin/prettier.cjs' } }),
  };
  const lock = {};
  for (const [package_, version] of [
    ['astro', '7.4.13'],
    ['@astrojs/mdx', '4.2.1'],
    ['tiny-lib', '1.0.0'],
    ['needs-react', '1.0.0'],
    ['prettier', '3.6.2'],
  ]) {
    lock[`node_modules/${package_}`] = { version, resolved: `https://registry.npmjs.org/${package_}/-/x-${version}.tgz` };
  }
  if (manager === 'npm') {
    files['package-lock.json'] = JSON.stringify({ name: 'site', lockfileVersion: 3, packages: { '': {}, ...lock } });
  } else {
    files['pnpm-lock.yaml'] = "lockfileVersion: '9.0'\n";
  }
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

async function states() {
  const load = async (file) => import(pathToFileURL(repoPath(`dist/electron/project/${file}`)).href);
  const { PackagesService } = await load('packages/packagesService.js');
  const { memoryOnly } = await load('packages/packagesMemory.js');
  const { plainTextPort } = await load('changeSteps/textFiles.js');
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-packages-screen-')));
  const service = (nodeVersion, memory) =>
    new PackagesService({
      run: async () => {
        throw new Error('Nothing runs in a render test');
      },
      cli: (bin, args) => [bin, args],
      fetch: async () => {
        throw new Error('No render test reaches the network');
      },
      memory,
      textPort: plainTextPort,
      nodeVersion: async () => nodeVersion,
      managerVersion: async () => '10.9.9',
      history: { packageFiles: async () => 'clean', unsaved: async () => true, savePoint: async () => undefined },
      restartPreview: () => undefined,
      now: Date.now,
      homePath: undefined,
    });
  const latest = (entries) => new Map(entries.map(([name, version, description]) => [name, { version, deprecated: false, description }]));
  const record = (fields) => ({
    updates: 'allowed',
    security: 'allowed',
    updatesCheckedAt: Date.now() - 3 * 3600_000,
    updatesFailed: false,
    latest: new Map(),
    securityCheckedAt: Date.now() - 3 * 3600_000,
    securityFailed: false,
    advisories: [],
    advisoriesMore: 0,
    securitySkipped: 0,
    ...fields,
  });
  // Something to look at: Node.js too old for this Astro, a newer Astro, updates, a security warning, a missing peer.
  const attention = writeSite(parent, 'attention', { manager: 'npm' });
  const attentionMemory = memoryOnly();
  attentionMemory.write(
    attention,
    record({
      latest: latest([
        ['astro', '7.5.0', 'Astro is a website build tool.'],
        ['@astrojs/mdx', '5.0.1'],
        ['tiny-lib', '1.2.0'],
        ['needs-react', '1.0.0'],
        ['prettier', '3.6.2'],
      ]),
      advisories: [
        {
          id: 1,
          package: 'tiny-lib',
          version: '1.0.0',
          title: 'Prototype pollution in merge()',
          severity: 'high',
          range: '<1.1.0',
          direct: true,
          fixKnown: true,
        },
      ],
    }),
  );
  const attentionService = service('20.11.0', attentionMemory);
  const attentionState = await attentionService.read(attention, ALL);
  const plan = await attentionService.plan(
    attention,
    { revision: attentionState.value.revision, change: { kind: 'update', name: 'astro', version: '7.5.0' }, scripts: 'blocked' },
    ALL,
  );
  // All well and checked: the calm line.
  const calm = writeSite(parent, 'calm', { manager: 'npm' });
  fs.mkdirSync(path.join(calm, 'node_modules/react'), { recursive: true });
  fs.writeFileSync(path.join(calm, 'node_modules/react/package.json'), JSON.stringify({ name: 'react', version: '18.3.1' }));
  const calmMemory = memoryOnly();
  calmMemory.write(
    calm,
    record({
      latest: latest([
        ['astro', '7.4.13'],
        ['@astrojs/mdx', '4.2.1'],
        ['tiny-lib', '1.0.0'],
        ['needs-react', '1.0.0'],
        ['prettier', '3.6.2'],
      ]),
    }),
  );
  const calmState = await service('22.23.4', calmMemory).read(calm, ALL);
  // Another package manager, and nothing allowed online yet.
  const pnpm = writeSite(parent, 'pnpm', { manager: 'pnpm' });
  const pnpmState = await service('22.23.4', memoryOnly()).read(pnpm, ALL);
  fs.rmSync(parent, { recursive: true, force: true });
  check(
    'the fixtures describe',
    attentionState.ok && calmState.ok && pnpmState.ok && plan.ok,
    JSON.stringify([attentionState, calmState, pnpmState, plan].map((each) => (each.ok ? 'ok' : each.error.code))),
  );
  return {
    panels: [
      { name: 'attention', state: attentionState.value, look: false },
      { name: 'calm', state: calmState.value, look: false },
      { name: 'pnpm', state: pnpmState.value, look: true },
    ],
    plan: plan.value,
    hits: [
      {
        name: 'astro-icon',
        version: '1.1.5',
        description: 'Inline SVG icons for Astro.',
        published: '2025-06-01T00:00:00.000Z',
        publisher: 'natemoo-re',
        maintainers: 2,
        downloadsWeekly: 182000,
        license: 'MIT',
        integration: true,
      },
      {
        name: 'astro-seo',
        version: '0.8.4',
        description: 'SEO tags for Astro pages.',
        published: '2024-11-12T00:00:00.000Z',
        publisher: 'jonasmerlin',
        maintainers: 1,
        downloadsWeekly: 64000,
        license: 'MIT',
        integration: false,
      },
    ],
    details: {
      name: 'astro-icon',
      version: '1.1.5',
      description: 'Inline SVG icons for Astro.',
      license: 'MIT',
      unpackedBytes: 48211,
      maintainers: ['natemoo-re', 'stramel'],
      maintainersCount: 2,
      published: '2025-06-01T00:00:00.000Z',
      downloadsWeekly: 182000,
      installScripts: true,
      deprecated: false,
      integration: true,
      nodeRange: undefined,
      peers: [{ name: 'astro', range: '^4 || ^5 || ^6 || ^7' }],
    },
  };
}

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const SHOTS = ${JSON.stringify(process.env.PACKAGES_SHOTS ?? '')};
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
  const win = new BrowserWindow({ show: false, width: 1100, height: 1700, backgroundColor: '#1e1e1e', webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }, paintWhenInitiallyHidden: true });
  win.webContents.on('console-message', (event, level, message) => { logs.push(message); });
  await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (code) => { for (let attempt = 0; attempt < 100; attempt++) { const value = await js(code); if (value) { return value; } await wait(50); } return undefined; };
  const shot = async (name, selector) => {
    if (SHOTS === '') { return; }
    fs.mkdirSync(SHOTS, { recursive: true });
    if (selector !== undefined && !(await js('!!document.querySelector(' + JSON.stringify(selector) + ')'))) { throw new Error('nothing to photograph for ' + name + ': ' + selector); }
    const box = selector === undefined ? undefined : await js('(() => { const r = document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect(); return { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height) }; })()');
    fs.writeFileSync(path.join(SHOTS, name + '.png'), (await win.webContents.capturePage(box)).toPNG());
  };
  const type = (selector, text) => js('(() => { const input = document.querySelector(' + JSON.stringify(selector) + '); input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ' + JSON.stringify(text) + '); input.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
  const borders = (selector) => js('[...document.querySelectorAll(' + JSON.stringify(selector) + ')].filter((e) => !e.closest("button, input, .dd-trigger, .ui-switch, .ui-search")).filter((e) => { const s = getComputedStyle(e); return ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(s["border" + side + "Width"]) > 0 && s["border" + side + "Style"] !== "none"); }).map((e) => e.className).slice(0, 10)');
  await until('document.querySelectorAll("[data-packages-screen]").length === 3');
  await wait(400);
  const health = await js('(() => { const rows = (name) => [...document.querySelectorAll("[data-panel=" + name + "] [data-health-row]")].map((r) => r.dataset.healthRow + "|" + r.dataset.tone + "|" + r.textContent); return { attention: rows("attention"), calm: rows("calm"), pnpm: rows("pnpm"), pnpmChips: document.querySelector("[data-panel=pnpm] .seo-chips").textContent, groups: [...document.querySelectorAll("[data-panel=attention] [data-group]")].map((g) => g.dataset.group + ":" + [...g.querySelectorAll("[data-package]")].map((p) => p.dataset.package).join(",")), sideways: [...document.querySelectorAll("[data-panel]")].filter((p) => p.scrollWidth > p.clientWidth + 1).map((p) => p.dataset.panel) }; })()');
  await shot('packages-health', '[data-panel=attention]');
  await shot('packages-calm', '[data-panel=calm]');
  await shot('packages-look-only', '[data-panel=pnpm]');
  await js('document.querySelector("[data-panel=attention] [data-package=tiny-lib] .packages-row-head").click()');
  const detail = await until('document.querySelector("[data-panel=attention] [data-package=tiny-lib] [data-detail]") && document.querySelector("[data-panel=attention] [data-package=tiny-lib]").textContent');
  await wait(200);
  await shot('packages-list', '[data-panel=attention] .packages-list');
  const screenBorders = await borders("[data-packages-screen] *");
  await js('document.querySelector("[data-panel=attention] [data-health-row=astro-update] button.primary").click()');
  const review = await until('document.querySelector(".packages-review-dialog [data-steps]") && { command: document.querySelector(".packages-review-dialog .packages-review-command").textContent, steps: document.querySelectorAll(".packages-review-dialog [data-steps] li").length, scripts: document.querySelector(".packages-review-dialog [data-scripts]").dataset.scripts, primary: document.querySelector(".packages-review-dialog .modal-footer .primary").textContent, highlighted: document.querySelectorAll(".packages-review-dialog .code-token").length, files: [...document.querySelectorAll(".packages-review-dialog [data-file]")].map((f) => f.dataset.file), sideways: [...document.querySelectorAll(".packages-review-body, .packages-review-command")].some((e) => e.scrollWidth > e.clientWidth + 1) }');
  await wait(600);
  await shot('packages-update-review', '.packages-review-dialog');
  const reviewBorders = await borders(".packages-review-body *");
  await js('[...document.querySelectorAll(".packages-review-dialog .modal-footer button")][0].click()');
  await until('!document.querySelector(".packages-review-dialog")');
  await js('[...document.querySelectorAll("[data-panel=attention] .seo-section-head button")].find((b) => b.textContent.includes("Add")).click()');
  const integrations = await until('document.querySelector(".packages-add-dialog [data-results=integrations]") && [...document.querySelectorAll(".packages-add-dialog [data-results=integrations] .packages-result")].map((b) => b.textContent + (b.disabled ? "|added" : ""))');
  await wait(300);
  await shot('packages-add', '.packages-add-dialog');
  await type('.packages-add-dialog input[type=search]', 'astro icon');
  const results = await until('document.querySelector(".packages-add-dialog [data-results=search]") && [...document.querySelectorAll(".packages-add-dialog [data-result]")].map((r) => r.textContent)');
  await wait(300);
  await shot('packages-add-search', '.packages-add-dialog');
  await js('document.querySelector(".packages-add-dialog [data-result=astro-icon]").click()');
  const facts = await until('document.querySelector(".packages-add-dialog [data-facts]") && { facts: document.querySelector(".packages-add-dialog [data-facts]").textContent, chips: document.querySelector(".packages-add-dialog .seo-chips").textContent }');
  await wait(300);
  await shot('packages-add-details', '.packages-add-dialog');
  const addBorders = await borders(".packages-add-body *");
  await js('document.querySelector(".packages-add-dialog .modal-footer .primary").click()');
  const addReview = await until('document.querySelector(".packages-review-dialog [data-steps]") && document.querySelector(".packages-review-dialog .modal-header").textContent');
  await wait(400);
  await shot('packages-add-review', '.packages-review-dialog');
  await js('[...document.querySelectorAll(".packages-review-dialog .modal-footer button")][0].click()');
  await until('!document.querySelector(".packages-review-dialog")');
  await js('document.querySelector("[data-panel=pnpm] [data-health-row=updates-unchecked] button.site-link").click()');
  const consent = await until('(() => { const body = document.querySelector("[data-consent=updates]"); if (!body) { return undefined; } const window_ = body.closest(".modal") || body.parentElement; window_.setAttribute("data-shot", "consent"); return window_.textContent; })()');
  await wait(300);
  await shot('packages-consent', '[data-shot=consent]');
  const asked = await js('window.packagesAsked');
  console.log('RESULT ' + JSON.stringify({ health, detail, screenBorders, review, reviewBorders, integrations, results, facts, addBorders, addReview, consent, asked }));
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
    console.log('packages-screen: skipped  [needs the Electron binary]');
    return;
  }
  const input = await states();
  const directory = repoPath('node_modules/.stacki-test/packages-screen');
  fs.mkdirSync(directory, { recursive: true });
  esbuild.buildSync({
    entryPoints: [repoPath('test/helpers/packagesScreenHost.tsx')],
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
    `<!doctype html><html data-theme="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/host.css"><style>html,body{margin:0;background:var(--bg)}</style></head><body><div id="root"></div><script>window.packagesHostInput = ${JSON.stringify(input).replace(/</g, '\\u003c')};</script><script src="/host.js"></script></body></html>`,
  );
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(
    electronPath,
    [probe, '--use-mock-keychain', `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-packages-screen-data-'))}`],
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
      const attention = seen.health.attention;
      const kinds = attention.map((row) => row.split('|')[0]);
      check('security comes first', kinds[0] === 'security', JSON.stringify(attention));
      check(
        'Node.js too old for Astro is said plainly',
        attention.some((row) => row.startsWith('node-old|problem|Your computer has Node.js 20.11. Astro needs 22.12 or newer.')),
        JSON.stringify(attention),
      );
      check(
        '…with how to fix it',
        attention.some((row) => row.startsWith('node-old') && row.includes('How to fix')),
        JSON.stringify(attention),
      );
      check(
        'a newer Astro is said without arrows',
        attention.some((row) => row.includes('Your site runs on Astro 7.4.13. A newer version, 7.5, is available.') && !row.includes('→')),
        JSON.stringify(attention),
      );
      check(
        'other updates are counted',
        attention.some((row) => row.startsWith('updates|update|2 packages can be updated')),
        JSON.stringify(attention),
      );
      check('a missing peer is a row', kinds.includes('package-warnings'), JSON.stringify(attention));
      check(
        'all well: one calm line',
        JSON.stringify(seen.health.calm) === JSON.stringify(['calm|undefined|Everything is up to date']),
        JSON.stringify(seen.health.calm),
      );
      check(
        'another manager is look only and says why',
        seen.health.pnpmChips.includes('Look only') &&
          seen.health.pnpmChips.includes('pnpm') === false &&
          seen.health.pnpm.some((row) => row.startsWith('changes-other-manager')),
        JSON.stringify(seen.health),
      );
      check(
        'nothing checked online yet: offers to check, never an all-clear',
        seen.health.pnpm.some((row) => row.startsWith('updates-unchecked|offer')) && !seen.health.pnpm.some((row) => row.includes('up to date')),
        JSON.stringify(seen.health.pnpm),
      );
      check(
        'packages are grouped in plain words',
        JSON.stringify(seen.health.groups) === JSON.stringify(['site:astro,@astrojs/mdx,tiny-lib', 'build:prettier', 'unknown:needs-react']),
        JSON.stringify(seen.health.groups),
      );
      check('nothing scrolls sideways', seen.health.sideways.length === 0, JSON.stringify(seen.health.sideways));
      check(
        'an opened package shows its security warning and where it is used',
        seen.detail.includes('Prototype pollution') && seen.detail.includes('src/pages/index.astro'),
        seen.detail,
      );
      check('the screen draws no border', seen.screenBorders.length === 0, JSON.stringify(seen.screenBorders));
      check(
        'Update reviews the exact command first, scripts blocked',
        seen.review && seen.review.command.includes('npm install astro@7.5.0') && seen.review.scripts === 'blocked',
        JSON.stringify(seen.review),
      );
      check('…the save point, the run, the build and the way back are steps', seen.review && seen.review.steps === 4, JSON.stringify(seen.review));
      check(
        '…package.json’s lines are shown, highlighted',
        seen.review && seen.review.files.includes('package.json') && seen.review.highlighted > 0,
        JSON.stringify(seen.review),
      );
      check('the review draws no border', seen.reviewBorders.length === 0, JSON.stringify(seen.reviewBorders));
      check('the command wraps rather than scrolling sideways', seen.review && seen.review.sideways === false, JSON.stringify(seen.review));
      check(
        'Add offers Astro’s integrations first, marking those already added',
        seen.integrations && seen.integrations.some((row) => row.includes('@astrojs/mdx') && row.endsWith('|added')),
        JSON.stringify(seen.integrations),
      );
      check('a search lists results with plain facts', seen.results && seen.results[0].includes('downloads a week'), JSON.stringify(seen.results));
      check(
        'a package’s facts are in plain words, and a setup step is flagged',
        seen.facts && seen.facts.facts.includes('Looked after by') && seen.facts.chips.includes('Runs a setup step'),
        JSON.stringify(seen.facts),
      );
      check('the add window draws no border', seen.addBorders.length === 0, JSON.stringify(seen.addBorders));
      check('adding reviews before installing', seen.addReview === 'Add astro-icon', String(seen.addReview));
      check('the first online check asks first, saying what is sent', seen.consent && seen.consent.includes('See what will be sent'), String(seen.consent));
      check(
        'only typed text and a chosen name were asked for',
        JSON.stringify(seen.asked) === JSON.stringify(['plan:update:astro:blocked', 'search:astro icon', 'details:astro-icon', 'plan:add:astro-icon:blocked']),
        JSON.stringify(seen.asked),
      );
    }
  }
  if (failures.length > 0) {
    console.error(`packages-screen: ${failures.length} failed\n${failures.join('\n')}`);
    process.exitCode = 1;
    return;
  }
  console.log('packages-screen: ok');
})();

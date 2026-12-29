// The Packages panel, its windows and its toast, drawn by Chromium with the app's own stylesheets, and measured.
//
//   node test/renderer/packages/packagesScreen.test.js      (PACKAGES_SHOTS=<folder> keeps a screenshot of each)
//
// Goal: at the panel widths the redesign is held to (280px, its minimum; 340px; 380px, the Settings panel's usual
// width) and in every state a designer meets (things to look at, all up to date, another package manager that only
// looks, a long list, an empty project, offline, a change running, a change whose build failed), the panel leads with Add
// package and "Keep things up to date", groups packages by purpose with Other last, and holds the layout rules:
// nothing runs past the panel's padding or scrolls sideways, no control or label wraps to a second line, a long name
// is cut with an ellipsis, every "?" sits on its label's middle, text reads at WCAG AA (4.5:1) against what is drawn
// under it, nothing draws a border, and every control carries a help topic or a stated plain reason (the help check,
// helpTopics.ts). The windows hold the same help and gutter rules: Update packages ticks small updates and lists major
// ones apart, unticked; a package's details show the README summary, its links and a still-used Remove; Add a package
// keeps each result's whole name with its version, downloads and integration mark; the output highlights the commands;
// a failed build's output leads with the error to fix, then what each build printed, each with Copy.
// Negative space: an offline check says offline (never an all-clear), a project that only looks never offers a
// change, a failed change is a toast, never a paragraph.
// Methodology: stand-in sites in the OS temp folder are described by the real packages service in Node (no network,
// no package manager run: the checks' results are put in its memory directly), and the states, a real plan, search
// hits and a package's details are handed to a host page (test/helpers/packagesScreenHost.tsx) whose stand-in host
// answers offline, mid-run or failed on cue. The page is bundled fresh from source, served from 127.0.0.1 to a hidden
// Electron window, measured in the page and photographed. Every wait is a bounded poll. Nothing touches a real
// project and nothing leaves the computer. The app's UI has one (dark) theme, so that is the one measured. Blue
// (primary) buttons use the app's one accent token for every panel; their contrast is that token's, not this panel's,
// so the text check leaves them out.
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
const GSAP_DESCRIPTION =
  'GSAP is a **framework-agnostic** JavaScript animation library that turns developers into animation superheroes. Build high-performance animations that work in **every** major browser. Animate CSS, SVG, canvas, React, Vue, WebGL, colors, strings, motion paths, generic objects...anything JavaScript can touch! The ScrollTrigger plugin lets you create jaw-dropping scroll-based animations with minimal code. See [the docs](https://gsap.com).';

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
    files['yarn.lock'] = '# yarn lockfile v1\n';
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
  const yarn = writeSite(parent, 'yarn', { manager: 'yarn' });
  const yarnState = await service('22.23.4', memoryOnly()).read(yarn, ALL);
  // A long list: 32 packages, gsap's own long Markdown description, a leftover with no use found, a few updates,
  // security on with nothing found.
  const big = writeSite(parent, 'big', { manager: 'npm' });
  const bigManifest = JSON.parse(fs.readFileSync(path.join(big, 'package.json'), 'utf8'));
  const extra = [
    'gsap',
    'leftover-lib',
    'lenis',
    'zod',
    'sharp',
    'tailwindcss',
    '@tailwindcss/vite',
    'react',
    'react-dom',
    'vue',
    'svelte',
    'three',
    'swiper',
    '@fontsource/inter',
    'an-extremely-long-package-name-that-must-cut-with-an-ellipsis',
  ];
  for (let index = 0; index < 13; index++) {
    extra.push(`helper-${index}`);
  }
  const bigLock = JSON.parse(fs.readFileSync(path.join(big, 'package-lock.json'), 'utf8'));
  for (const name of extra) {
    bigManifest.dependencies[name] = '^1.0.0';
    const own = { name, version: '1.0.0' };
    if (name === 'gsap') {
      own.version = '3.12.5';
      own.description = GSAP_DESCRIPTION;
    }
    fs.mkdirSync(path.join(big, 'node_modules', name), { recursive: true });
    fs.writeFileSync(path.join(big, 'node_modules', name, 'package.json'), JSON.stringify(own));
    bigLock.packages[`node_modules/${name}`] = { version: own.version, resolved: `https://registry.npmjs.org/${name}/-/x-${own.version}.tgz` };
  }
  bigManifest.dependencies.gsap = '^3.12.5';
  fs.writeFileSync(path.join(big, 'package.json'), JSON.stringify(bigManifest, null, 2));
  fs.writeFileSync(path.join(big, 'package-lock.json'), JSON.stringify(bigLock));
  fs.writeFileSync(
    path.join(big, 'src/pages/index.astro'),
    `---\nimport { hello } from 'tiny-lib';\n${extra
      .filter((name) => name !== 'leftover-lib')
      .map((name, index) => `import x${index} from '${name}';`)
      .join('\n')}\n---\n<h1>{hello()}</h1>\n`,
  );
  // The expanded rows the owner looked at: gsap with SplitText (shipped) and MorphSVGPlugin (not in this copy), the
  // sitemap integration in astro.config, and swiper used in 32 section components (two of them sharing a name).
  fs.writeFileSync(path.join(big, 'node_modules/gsap/SplitText.js'), 'export const SplitText = {};\n');
  fs.mkdirSync(path.join(big, 'node_modules/@astrojs/sitemap'), { recursive: true });
  fs.writeFileSync(
    path.join(big, 'node_modules/@astrojs/sitemap/package.json'),
    JSON.stringify({ name: '@astrojs/sitemap', version: '3.7.6', keywords: ['astro-integration'] }),
  );
  bigManifest.dependencies['@astrojs/sitemap'] = '^3.7.6';
  bigLock.packages['node_modules/@astrojs/sitemap'] = { version: '3.7.6', resolved: 'https://registry.npmjs.org/@astrojs/sitemap/-/x-3.7.6.tgz' };
  fs.writeFileSync(path.join(big, 'package.json'), JSON.stringify(bigManifest, null, 2));
  fs.writeFileSync(path.join(big, 'package-lock.json'), JSON.stringify(bigLock));
  fs.writeFileSync(
    path.join(big, 'astro.config.mjs'),
    "import { defineConfig } from 'astro/config';\nimport mdx from '@astrojs/mdx';\nimport sitemap from '@astrojs/sitemap';\n\nexport default defineConfig({\n  site: 'https://example.com',\n  integrations: [mdx(), sitemap()],\n});\n",
  );
  const motion =
    "---\nimport { gsap } from 'gsap';\nimport { SplitText } from 'gsap/SplitText';\nimport { MorphSVGPlugin } from 'gsap/MorphSVGPlugin';\ngsap.registerPlugin(SplitText, MorphSVGPlugin);\n---\n<div />\n";
  for (const folder of ['global', 'content']) {
    fs.mkdirSync(path.join(big, 'src/components', folder), { recursive: true });
    fs.writeFileSync(path.join(big, 'src/components', folder, 'Motion.astro'), motion);
  }
  fs.mkdirSync(path.join(big, 'src/components/sections/about'), { recursive: true });
  for (let index = 0; index < 32; index++) {
    const folder = index === 31 ? 'src/components/sections/about' : 'src/components/sections';
    const name = index === 31 ? 'SectionWithAVeryLongDescriptiveComponentName0' : `SectionWithAVeryLongDescriptiveComponentName${index}`;
    fs.writeFileSync(path.join(big, folder, `${name}.astro`), "---\nimport { Swiper } from 'swiper';\nimport 'swiper/css';\n---\n<div />\n");
  }
  const bigMemory = memoryOnly();
  bigMemory.write(
    big,
    record({
      latest: latest([
        ['astro', '7.4.13'],
        ['@astrojs/mdx', '4.2.1'],
        ['tiny-lib', '1.0.0'],
        ['needs-react', '1.0.0'],
        ['prettier', '3.6.2'],
        ['gsap', '3.13.0'],
        ['zod', '1.4.0'],
        ['lenis', '2.0.0'],
        ...extra.filter((name) => name !== 'gsap' && name !== 'zod' && name !== 'lenis').map((name) => [name, '1.0.0']),
      ]),
    }),
  );
  const bigState = await service('22.23.4', bigMemory).read(big, ALL);
  fs.rmSync(parent, { recursive: true, force: true });
  check(
    'the fixtures describe',
    attentionState.ok && calmState.ok && yarnState.ok && bigState.ok && plan.ok,
    JSON.stringify([attentionState, calmState, yarnState, bigState, plan].map((each) => (each.ok ? 'ok' : each.error.code))),
  );
  const panels = [];
  for (const width of WIDTHS) {
    panels.push(
      { name: `attention-${width}`, state: attentionState.value, mode: 'normal', width },
      { name: `calm-${width}`, state: calmState.value, mode: 'normal', width },
      {
        name: `unchecked-${width}`,
        state: { ...calmState.value, online: { ...calmState.value.online, updates: 'unasked', updatesCheckedAt: undefined } },
        mode: 'normal',
        width,
      },
      { name: `astro-${width}`, state: { ...calmState.value, astro: { ...calmState.value.astro, latest: '7.4.14' } }, mode: 'normal', width },
      { name: `yarn-${width}`, state: yarnState.value, mode: 'look', width },
      { name: `big-${width}`, state: bigState.value, mode: 'normal', width },
      { name: `empty-${width}`, state: { ...calmState.value, packages: [], packagesMore: 0 }, mode: 'normal', width },
      { name: `offline-${width}`, state: calmState.value, mode: 'offline', width },
      { name: `running-${width}`, state: calmState.value, mode: 'running', width },
    );
  }
  // A site on a Cloudflare adapter that reads cloudflare.config.ts, with only a Wrangler file.
  for (const width of WIDTHS) {
    panels.push({
      name: `cloudflare-${width}`,
      state: { ...calmState.value, cloudflare: { wranglerFile: 'wrangler.jsonc', cfVersion: '1.4.0' } },
      mode: 'normal',
      width,
    });
  }
  panels.push({ name: 'failed-380', state: calmState.value, mode: 'failed', width: 380 });
  return {
    panels,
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
      homepage: 'https://gsap.com/',
      repository: 'https://github.com/greensock/GSAP',
      readme: 'Animate anything JavaScript can touch: CSS, SVG, canvas and more, in every major browser.',
    },
  };
}

/** The panel widths the redesign is held to: the left panel's 260px, the right panel's 322px, and the Settings panel's usual 380px. */
const WIDTHS = [260, 322, 380];

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const SHOTS = ${JSON.stringify(process.env.PACKAGES_SHOTS ?? '')};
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
  const win = new BrowserWindow({ show: false, width: 1500, height: 2400, backgroundColor: '#1e1e1e', webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }, paintWhenInitiallyHidden: true });
  win.webContents.on('console-message', (event, level, message) => { logs.push(message); });
  await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (code) => { const outcome = await pollUntil({ what: code.slice(0, 120), read: () => js(code), until: Boolean }); return outcome.kind === 'reached' ? outcome.value : undefined; };
  const steady = (code) => waitForSteady({ what: code.slice(0, 120), read: () => js(code), until: () => true });
  const motionSettled = () => pollUntil({ what: 'motion settled', read: () => js(MOTION_SETTLED_EXPRESSION), until: Boolean });
  const shots = [];
  const shot = async (name, selector) => {
    if (SHOTS === '') { return; }
    fs.mkdirSync(SHOTS, { recursive: true });
    const box = await js('(() => { const e = document.querySelector(' + JSON.stringify(selector) + '); if (!e) { return undefined; } const r = e.getBoundingClientRect(); return { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height) }; })()');
    if (box === undefined) { throw new Error('nothing to photograph for ' + name + ': ' + selector); }
    const file = path.join(SHOTS, name + '.png');
    try { fs.writeFileSync(file, (await capturePageRetrying(win.webContents, box)).toPNG()); } catch (error) { throw new Error("capturing " + name + " " + JSON.stringify(box) + ": " + error); }
    shots.push(file);
  };
  const panelCount = await until('window.packagesHostInput && window.packagesHostInput.panels.length');
  await until('document.querySelectorAll("[data-packages-screen]").length === ' + panelCount);
  // The failed panel's run ends at once: its toast is the failure toast, read once it is up.
  const toast = await until('(() => { const t = [...document.querySelectorAll(".toast-stack [data-toast-kind=error], .toast-stack .toast")].map((e) => e.textContent).find((text) => text.includes("put back")); return t; })()');
  await motionSettled();
  if (toast !== undefined) {
    await shot('toast-failure', '.toast-stack');
  }
  // The toast is fixed to the window: hidden once photographed, so it covers no panel or window in later shots.
  await js('(() => { const style = document.createElement("style"); style.textContent = ".toast-stack { display: none !important; }"; document.head.append(style); return true; })()');
  await steady('document.querySelectorAll("[data-panel] .brand-logo img").length');
  // Offline panels: Check runs and comes back offline.
  await js('[...document.querySelectorAll("[data-panel^=offline] [data-keep=all-current] button, [data-panel^=offline] [data-card=security] .packages-keep-small")].forEach((b) => b.click()); true');
  await until('[...document.querySelectorAll("[data-panel^=offline] [data-keep]")].every((k) => k.dataset.keep === "offline")');
  await motionSettled();

  // Measurements, per panel: nothing past the panel's edge, no control on two lines, help on every control, every "?"
  // on its text's middle, the text contrast, borders, and the long name cut with an ellipsis.
  const MEASURE = '(' + function measure() {
    const parse = (c) => (c.match(/[0-9.]+/g) || []).map(Number);
    const over = (top, under) => { const a = top[3] === undefined ? 1 : top[3]; return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)); };
    const lum = (rgb) => { const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const backdrop = (element) => { const layers = []; for (let e = element; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.length >= 3 && (c[3] === undefined || c[3] > 0)) { layers.push(c); if (c[3] === undefined || c[3] === 1) { break; } } } let base = [27, 27, 27]; for (const layer of layers.reverse()) { base = over(layer, base); } return base; };
    const contrast = (element) => { const text = parse(getComputedStyle(element).color); const fill = backdrop(element); const shown = over(text, fill); const [a, b] = [lum(shown), lum(fill)]; return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
    const lines = (element) => { const range = document.createRange(); range.selectNodeContents(element); const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5); if (rects.length === 0) { return 0; } const firstBottom = Math.min(...rects.map((r) => r.bottom)); return rects.some((r) => r.top > firstBottom - 1) ? 2 : 1; };
    const help = window.packagesHelp;
    const controls = (root) => [...root.querySelectorAll('button, input, a[href], [role=switch], [tabindex="0"]')].filter((e) => !e.closest('.prop-tip-icon') && !e.classList.contains('prop-tip-icon') && e.getClientRects().length > 0);
    const unexplained = (root) => controls(root).filter((e) => { const marked = e.closest('[data-help], [data-plain]'); if (marked) { const topic = marked.getAttribute('data-help'); const reason = marked.getAttribute('data-plain'); return !(topic !== null ? help.topics.includes(topic) : help.plain.includes(reason)); } return !e.closest('.tip-anchor[aria-describedby], .ui-search, .dd-trigger, label:has(.prop-tip-icon), .packages-scripts, .packages-choice, .packages-pick'); }).map((e) => (e.className || e.tagName) + ':' + (e.textContent || e.getAttribute('aria-label') || '').slice(0, 30));
    const misaligned = (root) => [...root.querySelectorAll('.packages-help .prop-tip-icon')].filter((icon) => icon.getClientRects().length > 0).map((icon) => { const host = icon.closest('.packages-help').parentElement; const label = [...host.childNodes].find((n) => n !== icon.closest('.packages-help') && (n.nodeType === 3 ? n.textContent.trim() : n.getClientRects && n.getClientRects().length > 0 && !n.classList.contains('packages-keep-icon'))); if (!label) { return undefined; } let r; if (label.nodeType === 3) { const range = document.createRange(); range.selectNodeContents(label); r = range.getBoundingClientRect(); } else { r = label.getBoundingClientRect(); } const i = icon.getBoundingClientRect(); return Math.abs((i.top + i.bottom) / 2 - (r.top + r.bottom) / 2) > 2 ? host.className + ': ' + ((i.top + i.bottom) / 2 - (r.top + r.bottom) / 2).toFixed(1) : undefined; }).filter(Boolean);
    const out = {};
    for (const panel of document.querySelectorAll('[data-panel]')) {
      const box = panel.getBoundingClientRect();
      const past = [...panel.querySelectorAll('*')].filter((e) => { if (e.closest('.brand-logo') || e.getClientRects().length === 0) { return false; } const clip = e.parentElement && e.parentElement.closest('*'); const r = e.getBoundingClientRect(); if (r.width === 0) { return false; } let hidden = false; for (let p = e.parentElement; p && p !== panel; p = p.parentElement) { if (getComputedStyle(p).overflowX !== 'visible') { hidden = true; break; } } return !hidden && (r.right > box.right - 12 + 0.5 || r.left < box.left + 12 - 0.5); }).map((e) => e.className + ':' + Math.round(e.getBoundingClientRect().right - box.right));
      const wrapped = [...panel.querySelectorAll('button, .packages-section-label, .packages-name, .packages-version, .packages-foot-made, .packages-progress-title, .packages-progress-step')].filter((e) => e.getClientRects().length > 0 && e.textContent.trim() !== '' && lines(e) > 1).map((e) => e.className + ':' + e.textContent.slice(0, 40));
      const lowContrast = [...panel.querySelectorAll('.packages-card-title, .packages-card-muted, .packages-calm-words, .packages-keep-words, .packages-section-label, .packages-name, .packages-version, .packages-foot-made, .packages-badge, .packages-add, .packages-keep-action, .packages-progress-title, .packages-progress-step, .ui-empty-state-title, .ui-empty-state-description')].filter((e) => e.getClientRects().length > 0 && e.textContent.trim() !== '' && !e.classList.contains('primary')).map((e) => [e.className.split(' ').find((c) => c.startsWith('packages') || c.startsWith('ui-')) || e.className, contrast(e)]).filter(([, ratio]) => ratio < 4.5).map(([name, ratio]) => name + ':' + ratio.toFixed(2));
      const borders = [...panel.querySelectorAll('*')].filter((e) => !e.closest('button, input, .ui-search, .prop-tip-icon')).filter((e) => { const s = getComputedStyle(e); return ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(s['border' + side + 'Width']) > 0 && s['border' + side + 'Style'] !== 'none'); }).map((e) => e.className).slice(0, 10);
      const longName = panel.querySelector('[data-package^="@studio-freight"] .packages-name, [data-package^="an-extremely"] .packages-name');
      out[panel.dataset.panel] = { width: Math.round(box.width), sideways: panel.scrollWidth > panel.clientWidth + 1, past, wrapped, lowContrast, borders, unexplained: unexplained(panel), misaligned: misaligned(panel), longName: longName ? { cut: longName.scrollWidth > longName.clientWidth, ellipsis: getComputedStyle(longName).textOverflow } : undefined, keep: panel.querySelector('[data-keep]')?.dataset.keep, cards: [...panel.querySelectorAll('[data-card]')].map((c) => c.dataset.card), cardRows: [...panel.querySelectorAll('[data-card]')].map((c) => { const r = c.getBoundingClientRect(); const title = c.querySelector('.packages-card-title').getBoundingClientRect(); const actions = [...c.querySelectorAll(':scope > button, :scope > .tip-anchor > button')]; return { card: c.dataset.card, height: Math.round(r.height), sameRow: actions.every((b) => { const box = b.getBoundingClientRect(); return box.top < title.bottom && box.bottom > title.top - 12 && box.width < r.width / 2; }) }; }), setup: (() => { const c = panel.querySelector('[data-card=setup], [data-card=updates]'); if (!c) { return undefined; } const b = c.querySelector('.packages-card-action').getBoundingClientRect(); const w = c.querySelector('.packages-card-words').getBoundingClientRect(); return { kind: c.dataset.setup ?? c.dataset.card, buttons: [...c.querySelectorAll('.packages-card-action')].map((x) => x.textContent), below: b.top >= w.bottom - 1, fullWidth: Math.abs(b.width - (c.clientWidth - 20)) <= 2, sameRow: Math.abs((b.top + b.bottom) / 2 - (w.top + w.bottom) / 2) <= 2 }; })(), problems: [...panel.querySelectorAll('[data-problems] [data-line]')].map((l) => l.dataset.line), nested: [...panel.querySelectorAll('[data-card] *, [data-problems] *')].filter((e) => { const c = getComputedStyle(e).backgroundColor; return c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent' && !e.closest('button, .brand-logo, .skeleton, .prop-tip-icon'); }).map((e) => e.className), words: panel.querySelector('[data-keep-words]')?.textContent, sections: [...panel.querySelectorAll('[data-section]')].map((s) => s.dataset.section), progress: panel.querySelector('.packages-progress [role=progressbar]')?.getAttribute('aria-valuenow'), empty: panel.querySelector('.ui-empty-state-title')?.textContent };
    }
    return out;
  } + ')()';
  const DIALOG = '(' + function dialog() {
    const help = window.packagesHelp;
    const d = document.querySelector('dialog[open] .modal, dialog[open] [role=dialog], dialog[open] > *');
    if (!d) { return undefined; }
    const controls = [...d.querySelectorAll('button, input, a[href], [role=switch], [tabindex="0"]')].filter((e) => !e.closest('.prop-tip-icon') && !e.classList.contains('prop-tip-icon') && e.getClientRects().length > 0);
    const unexplained = controls.filter((e) => { const marked = e.closest('[data-help], [data-plain]'); if (marked) { const topic = marked.getAttribute('data-help'); const reason = marked.getAttribute('data-plain'); return !(topic !== null ? help.topics.includes(topic) : help.plain.includes(reason)); } return !e.closest('.tip-anchor[aria-describedby], .ui-search, .dd-trigger, label:has(.prop-tip-icon), .packages-scripts, .packages-choice, .packages-pick, .code-block, .log-block'); }).map((e) => (e.className || e.tagName) + ':' + (e.textContent || e.getAttribute('aria-label') || '').slice(0, 30));
    const scrollers = [...d.querySelectorAll('*')].filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY) && getComputedStyle(e).scrollbarGutter !== 'stable').map((e) => e.className);
    return { text: d.textContent.slice(0, 600), unexplained, scrollers, sideways: [...d.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible' && getComputedStyle(e).textOverflow !== 'ellipsis' && !e.closest('.code-block, .log-block, .info-hint-text')).map((e) => e.className), helps: d.querySelectorAll('.prop-tip-icon').length };
  } + ')()';
  await js('[...document.querySelectorAll(".packages-section-toggle[aria-expanded=false]")].forEach((b) => b.click()); true');
  await until('document.querySelectorAll(".packages-section-toggle[aria-expanded=false]").length === 0');
  await motionSettled();
  const measured = await steady(MEASURE);
  const names = await js('[...document.querySelectorAll("[data-panel]")].map((p) => p.dataset.panel)');
  for (const name of names) {
    await js('document.querySelector("[data-panel=' + JSON.stringify(name).slice(1, -1) + ']").scrollIntoView()');
    await shot('panel-' + name, '[data-panel="' + name + '"]');
  }
  const failureToast = toast;
  // The dialogs, each opened from the 380px panel of its state, read, photographed and closed.
  const close = async () => { await js('(() => { const d = document.querySelector("dialog[open]"); d && d.dispatchEvent(new Event("cancel", { cancelable: true })); return true; })()'); await until('!document.querySelector("dialog[open] .modal")'); await motionSettled(); };
  win.setContentSize(1100, 760);
  await until('innerHeight === 760');
  const dialogs = {};
  await js('document.querySelector("[data-panel=big-380] [data-card=updates] .packages-card-action").click()');
  await until('document.querySelector("dialog[open] [data-update-all]")');
  await motionSettled();
  dialogs.updateAll = await steady(DIALOG);
  dialogs.updateAllPicks = await js('[...document.querySelectorAll("[data-pick]")].map((p) => p.dataset.pick + ":" + p.dataset.kind + ":" + p.querySelector("input").checked)');
  dialogs.updateAllButton = await js('document.querySelector("[data-action=update-all]").textContent');
  await shot('dialog-update-all', 'dialog[open] .modal');
  await js('document.querySelector("[data-pick][data-kind=major] input").click()');
  dialogs.updateAllButtonMajor = await until('document.querySelector("[data-action=update-all]").textContent.startsWith("Review") && document.querySelector("[data-action=update-all]").textContent');
  // The review behind it: label, "?" and switch of "Allow install scripts" share one centre line, with room between.
  await js('document.querySelector("[data-action=update-all]").click()');
  await until('document.querySelector("dialog[open] [data-review] .packages-scripts .ui-switch")');
  await motionSettled();
  dialogs.review = await steady(DIALOG);
  dialogs.scriptsRow = await steady('(() => { const row = document.querySelector("dialog[open] .packages-scripts"); const label = row.querySelector(".packages-scripts-label"); const range = document.createRange(); range.selectNode(label.firstChild); const middle = (r) => r.top + r.height / 2; const box = row.getBoundingClientRect(); const text = range.getBoundingClientRect(); const help = label.querySelector(".prop-tip-icon").getBoundingClientRect(); const toggle = row.querySelector(".ui-switch").getBoundingClientRect(); return { middles: [box, text, help, toggle].map(middle), gap: toggle.left - help.right, end: box.right - toggle.right, border: getComputedStyle(row).borderTopWidth }; })()');
  await shot('dialog-review', 'dialog[open] .modal');
  await close();
  await js('document.querySelector("[data-panel=big-380] [data-package=lenis] .packages-row-head").click()');
  await until('document.querySelector("dialog[open] [data-links] [data-link=homepage]") && document.querySelector("dialog[open] [data-fact=license]")');
  win.setContentSize(380, 760);
  await until('innerWidth === 380');
  await motionSettled();
  dialogs.details = await steady(DIALOG);
  dialogs.detailsLinks = await js('[...document.querySelectorAll("[data-links] [data-link]")].map((a) => a.dataset.link + "=" + a.getAttribute("href"))');
  dialogs.removeStillUsed = await js('document.querySelector("[data-action=remove]").dataset.stillUsed');
  // Every fact's value starts at one x (a single label column), and nothing in the window draws a fill inside a fill.
  dialogs.detailsLayout = await js('(() => { const d = document.querySelector("dialog[open] .modal"); const lefts = [...d.querySelectorAll("[data-fact] > dd")].map((v) => Math.round(v.getBoundingClientRect().left)); const clear = (e) => { const c = getComputedStyle(e).backgroundColor; return c === "rgba(0, 0, 0, 0)" || c === "transparent"; }; const filled = [...d.querySelectorAll(".packages-details-body *")].filter((e) => !clear(e) && !e.closest("button, a, input, .brand-logo, .packages-fact-chip, .packages-use-chip, .packages-flag, .code-inline, .packages-files-tabs, .ui-search, .packages-mark, .packages-badge, [role=tab], .skeleton")); const nested = filled.filter((e) => filled.some((other) => other !== e && other.contains(e))).map((e) => e.className); return { lefts, facts: [...d.querySelectorAll("[data-fact]")].map((f) => f.dataset.fact), nested, filled: filled.map((e) => e.className), callout: d.querySelector("[data-callout=major]")?.textContent, calloutInFoot: !!d.querySelector("[data-details-foot] [data-callout=major]"), changes: d.querySelector("[data-link=changes]")?.getAttribute("href"), major: !!d.querySelector("[data-fact=version] [data-chip=major]"), helps: d.querySelectorAll("[data-facts] .prop-tip-icon").length }; })()');
  await shot('dialog-details', 'dialog[open] .modal');
  await close();
  win.setContentSize(1100, 760);
  await until('innerWidth === 1100');
  await js('document.querySelector("[data-panel=big-380] .packages-add").click()');
  await until('document.querySelector("dialog[open] .packages-add-dialog [data-results=integrations]")');
  await js('(() => { const input = document.querySelector("dialog[open] input[type=search]"); input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "astro icon"); input.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
  await until('document.querySelector("dialog[open] [data-results=search]") && document.querySelector("dialog[open] [data-result=astro-seo] .packages-caution")');
  await motionSettled();
  dialogs.add = await steady(DIALOG);
  dialogs.addResults = await js('[...document.querySelectorAll("dialog[open] [data-results=search] [data-result]")].map((r) => ({ name: r.dataset.result, nameCut: r.querySelector(".packages-name").scrollWidth > r.querySelector(".packages-name").clientWidth, tag: r.querySelector(".packages-tag")?.textContent, meta: r.querySelector(".packages-result-meta")?.textContent }))');
  await shot('dialog-add-results', 'dialog[open] .modal');
  await close();
  await js('document.querySelector("[data-panel=running-380] .packages-progress-details").click()');
  await until('document.querySelector("dialog[open] [data-output]")');
  await motionSettled();
  dialogs.output = await steady(DIALOG);
  dialogs.outputHighlighted = await js('document.querySelectorAll("dialog[open] [data-output] .code-token").length');
  await shot('dialog-output', 'dialog[open] .modal');
  await close();
  // A failed build's output, from the toast: why first, then what each build printed.
  await js('[...document.querySelectorAll(".toast button")].find((button) => button.textContent === "Show output").click()');
  await until('document.querySelector("dialog[open] [data-build-error]")');
  await motionSettled();
  const failedDialog = await steady(DIALOG);
  const failedOutput = await js('({ why: document.querySelector("dialog[open] .packages-output-why").textContent, error: document.querySelector("dialog[open] [data-build-error]").textContent, builds: [...document.querySelectorAll("dialog[open] section[data-build]")].map((b) => ({ site: b.dataset.build, text: b.querySelector(".log-block").textContent, copy: b.querySelector("button").textContent })) })');
  await shot('dialog-failed-build', 'dialog[open] .modal');
  await close();
  // The question on a site that was already broken: said in a toast when the screen was left, asked when it is opened,
  // still there after leaving and coming back, and answered by Undo or Keep.
  const question = {};
  const TOASTS = '[...document.querySelectorAll(".toast")].map((toast) => toast.textContent)';
  await js('window.packagesQuestion.open()');
  await until('document.querySelector("[data-question] [data-job=checking]")');
  await js('window.packagesQuestion.close(); window.packagesQuestion.ask()');
  question.away = await until(TOASTS + '.find((text) => text.includes("Open Packages"))');
  await js('window.packagesQuestion.open()');
  await until('document.querySelector("dialog[open] [data-keep-question]")');
  await motionSettled();
  question.dialog = await steady(DIALOG);
  question.builds = await js('[...document.querySelectorAll("dialog[open] section[data-build]")].map((b) => ({ site: b.dataset.build, text: b.querySelector(".log-block").textContent }))');
  question.borders = await js('[...document.querySelectorAll("dialog[open] .modal-body *")].filter((e) => !e.closest("button, .prop-tip-icon")).filter((e) => parseFloat(getComputedStyle(e).borderTopWidth) > 0).map((e) => e.className)');
  await shot('dialog-already-broken', 'dialog[open] .modal');
  await js('[...document.querySelectorAll("dialog[open] button")].find((b) => b.textContent === "Show output").click()');
  question.output = await until('(() => { const text = document.querySelector("dialog[open] section[data-build=unchanged] .log-block").textContent; return text.includes("Stack trace") && text; })()');
  await js('window.packagesQuestion.close()');
  await until('!document.querySelector("dialog[open]")');
  await js('window.packagesQuestion.open()');
  question.back = await until('document.querySelector("dialog[open] [data-keep-question]")?.dataset.keepQuestion');
  await motionSettled();
  await js('document.querySelector("dialog[open] [data-action=undo-broken]").click()');
  question.closed = await until('!document.querySelector("dialog[open]")');
  await motionSettled();
  // A change with something to say first opens its review, on the card that otherwise updates at once.
  await js('document.querySelector("[data-question] [data-card=astro] .packages-card-action").click()');
  question.reviewed = await until('document.querySelector("dialog[open] [data-review]") !== null');
  await until('document.querySelectorAll("dialog[open] [data-notice]").length === 2');
  question.notices = await js('[...document.querySelectorAll("dialog[open] [data-notice]")].map((n) => ({ kind: n.dataset.notice, text: n.textContent, borders: [n, ...n.querySelectorAll("*")].some((e) => parseFloat(getComputedStyle(e).borderTopWidth) > 0) }))');
  question.review = await steady(DIALOG);
  await motionSettled();
  await shot('dialog-review-notices', 'dialog[open] .modal');
  question.startedAlone = await js('window.packagesAsked.some((entry) => entry.startsWith("start:"))');
  await motionSettled();
  await close();
  await js('window.packagesQuestion.close(); window.packagesQuestion.ask(); window.packagesQuestion.open()');
  await until('document.querySelector("dialog[open] [data-keep-question]")');
  await motionSettled();
  await js('document.querySelector("dialog[open] [data-action=keep-broken]").click()');
  question.kept = await until(TOASTS + '.find((text) => text.includes("kept"))');
  question.gone = await until('!document.querySelector("dialog[open]")');
  await js('window.packagesQuestion.close(); true');
  await until('!document.querySelector("dialog[open]")');
  await js('document.querySelector("[data-panel=cloudflare-380] [data-line=cloudflare-config] button").click()');
  question.cloudflare = await until('document.querySelector("dialog[open] [data-review]") !== null');
  await close();
  const asked = await js('window.packagesAsked');
  console.log('RESULT ' + JSON.stringify({ measured, dialogs, question, failedDialog, failedOutput, failureToast, asked, shots }));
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
  await esbuild.build({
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
    { encoding: 'utf8', timeout: 180_000, env: environment },
  );
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 2000));
  } else {
    const seen = JSON.parse(line.slice('RESULT '.length));
    if (seen.error !== undefined) {
      check('the host page drew', false, `${seen.error}\n${seen.logs.join('\n').slice(0, 2000)}`);
    } else {
      for (const [name, panel] of Object.entries(seen.measured)) {
        check(
          `${name}: nothing scrolls sideways or runs past the panel's padding`,
          panel.sideways === false && panel.past.length === 0,
          JSON.stringify(panel.past),
        );
        check(`${name}: no control or label wraps to a second line`, panel.wrapped.length === 0, JSON.stringify(panel.wrapped));
        check(`${name}: every control has a help topic or a stated plain reason`, panel.unexplained.length === 0, JSON.stringify(panel.unexplained));
        check(`${name}: every "?" sits on its label's middle`, panel.misaligned.length === 0, JSON.stringify(panel.misaligned));
        check(`${name}: text reads at 4.5:1 or better`, panel.lowContrast.length === 0, JSON.stringify(panel.lowContrast));
        check(`${name}: nothing draws a border`, panel.borders.length === 0, JSON.stringify(panel.borders));
      }
      for (const width of WIDTHS) {
        const big = seen.measured[`big-${width}`];
        check(
          `big-${width}: groups by purpose, Other last`,
          JSON.stringify(big.sections) === JSON.stringify(['astro', 'design', 'fonts', 'tools', 'other']),
          JSON.stringify(big.sections),
        );
        check(
          `big-${width}: a long name is cut with an ellipsis`,
          big.longName && big.longName.cut && big.longName.ellipsis === 'ellipsis',
          JSON.stringify(big.longName),
        );
        check(`big-${width}: updates are counted in one line`, big.keep === 'found' && /updates?/.test(big.words), String(big.words));
        const at = (name) => seen.measured[`${name}-${width}`];
        check(
          `calm-${width}: nothing to do is one calm line, no cards`,
          at('calm').keep === 'all-current' && at('calm').cards.length === 0,
          JSON.stringify(at('calm')),
        );
        check(
          `astro-${width}: an Astro update only: its card, then the security card`,
          JSON.stringify(at('astro').cards) === JSON.stringify(['astro', 'security']),
          JSON.stringify(at('astro').cards),
        );
        check(
          `big-${width}: package updates: the updates card, then the security card`,
          JSON.stringify(at('big').cards) === JSON.stringify(['updates', 'security']),
          JSON.stringify(at('big').cards),
        );
        check(
          `attention-${width}: all three cards, and the problems as rows of their own`,
          JSON.stringify(at('attention').cards) === JSON.stringify(['astro', 'updates', 'security']) &&
            JSON.stringify(at('attention').problems) === JSON.stringify(['node-old', 'package-warnings']),
          JSON.stringify([at('attention').cards, at('attention').problems]),
        );
        check(
          `yarn-${width}: nothing checked, security off: one shield card with Turn on only`,
          at('yarn').setup?.kind === 'security' && JSON.stringify(at('yarn').setup.buttons) === JSON.stringify(['Turn on']),
          JSON.stringify(at('yarn').setup),
        );
        check(
          `unchecked-${width}: security on, updates not checked: Not checked yet with Check now only`,
          at('unchecked').setup?.kind === 'updates' && JSON.stringify(at('unchecked').setup.buttons) === JSON.stringify(['Check now']),
          JSON.stringify(at('unchecked').setup),
        );
        for (const name of ['attention', 'astro', 'big', 'yarn', 'unchecked', 'offline']) {
          const rows = at(name).cardRows;
          check(
            `${name}-${width}: every card is one compact row, at most 56px tall, its short button beside the title`,
            rows.length > 0 && rows.every((row) => row.height <= 56 && row.sameRow),
            JSON.stringify(rows),
          );
        }
        for (const name of ['calm', 'astro', 'big', 'attention', 'yarn', 'offline', 'unchecked']) {
          check(`${name}-${width}: no fill inside a card or a problem row`, at(name).nested.length === 0, JSON.stringify(at(name).nested));
        }
        check(
          `yarn-${width}: nothing checked yet, never an all-clear`,
          seen.measured[`yarn-${width}`].keep === 'unchecked',
          String(seen.measured[`yarn-${width}`].keep),
        );
        check(
          `offline-${width}: offline is said where checks are`,
          seen.measured[`offline-${width}`].keep === 'offline',
          String(seen.measured[`offline-${width}`].words),
        );
        check(
          `running-${width}: a change shows a determinate bar`,
          seen.measured[`running-${width}`].progress === '40',
          String(seen.measured[`running-${width}`].progress),
        );
        check(
          `empty-${width}: an empty project is a card`,
          seen.measured[`empty-${width}`].empty === 'No packages yet',
          String(seen.measured[`empty-${width}`].empty),
        );
      }
      const { dialogs } = seen;
      for (const [name, dialog] of Object.entries({
        updateAll: dialogs.updateAll,
        review: dialogs.review,
        details: dialogs.details,
        add: dialogs.add,
        output: dialogs.output,
        failedBuild: seen.failedDialog,
        alreadyBroken: seen.question.dialog,
      })) {
        check(`${name} window: every control has a help topic or a plain reason`, dialog.unexplained.length === 0, JSON.stringify(dialog.unexplained));
        check(`${name} window: every scroll box keeps a stable gutter`, dialog.scrollers.length === 0, JSON.stringify(dialog.scrollers));
        check(`${name} window: nothing scrolls sideways`, dialog.sideways.length === 0, JSON.stringify(dialog.sideways));
      }
      check(
        'Update packages: small updates ticked, major ones listed apart and not ticked',
        JSON.stringify(dialogs.updateAllPicks) === JSON.stringify(['gsap:small:true', 'zod:small:true', 'lenis:major:false']),
        JSON.stringify(dialogs.updateAllPicks),
      );
      check(
        '…small ones run at once; ticking a major one leads to the review',
        dialogs.updateAllButton === 'Update 2 packages' && dialogs.updateAllButtonMajor === 'Review 3 updates',
        JSON.stringify([dialogs.updateAllButton, dialogs.updateAllButtonMajor]),
      );
      const { scriptsRow } = dialogs;
      check(
        'review: "Allow install scripts", its "?" and its switch sit on one centre line, the switch at the row’s end',
        Math.max(...scriptsRow.middles) - Math.min(...scriptsRow.middles) <= 1 && scriptsRow.gap >= 10 && scriptsRow.end <= 10 && scriptsRow.border === '0px',
        JSON.stringify(scriptsRow),
      );
      check(
        'details: the README summary leads, three link buttons, a still-used Remove',
        dialogs.details.text.includes('Animate anything') && dialogs.detailsLinks.length === 3 && dialogs.removeStillUsed === 'true',
        JSON.stringify([dialogs.detailsLinks, dialogs.removeStillUsed]),
      );
      const layout = dialogs.detailsLayout;
      check('details: one aligned value column for every fact', layout.lefts.length >= 6 && new Set(layout.lefts).size === 1, JSON.stringify(layout));
      check(
        'details: one surface, no fill inside a fill',
        layout.nested.length === 0 && layout.filled.length === 0,
        JSON.stringify([layout.nested, layout.filled]),
      );
      check(
        'details: facts in order',
        JSON.stringify(layout.facts) === JSON.stringify(['version', 'range', 'used-by', 'security', 'license', 'size', 'downloads']),
        JSON.stringify(layout.facts),
      );
      check(
        'details: a major update has its chip, and a calm callout by Update with the releases link',
        layout.major && layout.calloutInFoot && layout.changes === 'https://github.com/greensock/GSAP/releases',
        JSON.stringify(layout),
      );
      check('details: a "?" only on the range and the Major chip', layout.helps === 2, String(layout.helps));
      check(
        'Add: results keep the whole name, mark integrations and show version and downloads',
        dialogs.addResults.every((hit) => !hit.nameCut) &&
          dialogs.addResults[0].tag === 'Astro integration' &&
          /1\.1\.5.*downloads a week/.test(dialogs.addResults[0].meta),
        JSON.stringify(dialogs.addResults),
      );
      check('output: the command is highlighted apart from the log', dialogs.outputHighlighted > 0, String(dialogs.outputHighlighted));
      check(
        'failed build: the error the site already had leads, without progress or stack',
        /already had this error/.test(seen.failedOutput.why) &&
          /^\[CompilerError\]/.test(seen.failedOutput.error) &&
          !/Stack trace|\[build\]/.test(seen.failedOutput.error),
        JSON.stringify(seen.failedOutput),
      );
      check(
        'failed build: both builds’ output is shown, each with Copy',
        JSON.stringify(seen.failedOutput.builds.map((build) => [build.site, build.copy, /Stack trace/.test(build.text)])) ===
          JSON.stringify([
            ['changed', 'Copy', true],
            ['unchanged', 'Copy', true],
          ]),
        JSON.stringify(seen.failedOutput.builds),
      );
      const { question } = seen;
      check('already broken: a toast says so when the screen was left', typeof question.away === 'string', String(question.away));
      check(
        'already broken: the error it had comes first, then the one with the change, said to differ',
        JSON.stringify(question.builds.map((build) => build.site)) === JSON.stringify(['unchanged', 'changed']) &&
          question.builds[0].text.startsWith('[CompilerError]') &&
          question.builds[1].text === "Cannot find module 'gsap/all'" &&
          question.dialog.text.includes('already broken before') &&
          question.dialog.text.includes('A different error'),
        JSON.stringify(question),
      );
      check(
        'already broken: the whole output is a click away, and nothing draws a border',
        typeof question.output === 'string' && question.borders.length === 0,
        JSON.stringify(question.borders),
      );
      check('already broken: coming back to the screen asks again', question.back === 'different', String(question.back));
      check('already broken: Undo closes it', question.closed === true && seen.asked.includes('undo-broken'), JSON.stringify(seen.asked));
      check(
        'a change with a notice opens its review and starts nothing',
        question.reviewed === true && question.startedAlone === false,
        JSON.stringify(question),
      );
      check(
        'one review says the untested version and the new settings file, with what is not carried over, and draws no border',
        JSON.stringify(question.notices.map((notice) => notice.kind)) === JSON.stringify(['untested-version', 'cloudflare-config']) &&
          question.notices[0].text.includes('16.0.0') &&
          question.notices[1].text.includes('vars.STRIPE_SECRET_KEY') &&
          question.notices[1].text.includes('alias, define, dev') &&
          !question.notices[1].text.includes('`') &&
          question.notices.every((notice) => !notice.borders) &&
          question.review.scrollers.length === 0 &&
          question.review.sideways.length === 0,
        JSON.stringify([question.notices, question.review]),
      );
      check(
        'a site with only a Wrangler file is told so, and one click opens the review of the new file',
        WIDTHS.every((width) => seen.measured[`cloudflare-${width}`].problems.includes('cloudflare-config')) &&
          question.cloudflare === true &&
          seen.asked.includes('plan:add:cf:blocked'),
        JSON.stringify([WIDTHS.map((width) => seen.measured[`cloudflare-${width}`].problems), question.cloudflare, seen.asked]),
      );
      check(
        'already broken: Keep starts the change by its offer, and never says that the site builds',
        seen.asked.includes('start:keep:offer-1') && /still doesn’t build/.test(question.kept ?? '') && question.gone === true,
        JSON.stringify([seen.asked, question.kept]),
      );
      check('a failed change is a toast that says everything was put back', typeof seen.failureToast === 'string', String(seen.failureToast));
      if (seen.shots.length > 0) {
        console.log(`packages-screen: ${seen.shots.length} screenshots in ${process.env.PACKAGES_SHOTS}`);
      }
    }
  }
  if (failures.length > 0) {
    console.error(`packages-screen: ${failures.length} failed\n${failures.join('\n')}`);
    process.exitCode = 1;
    return;
  }
  console.log('packages-screen: ok');
})();

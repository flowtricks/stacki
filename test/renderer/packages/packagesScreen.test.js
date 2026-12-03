// The Packages screen, its "Review changes" window and "Add a package", drawn by Chromium with the app's own stylesheets.
//
//   node test/renderer/packages/packagesScreen.test.js
//
// Goal: in real layout at the Settings panel's width (380px) and a wide one (760px), the screen is one status pill
// ("1 security issue · 2 problems · 3 updates", "All good" only when both checks ran clean) whose detail lists
// problems first (Node.js too old for Astro, with how to fix it), then Astro, package updates and security, each with
// its own state and time; the packages are one-line rows with logos in "Needs attention" first, a long list gets a
// filter and closed sections, gsap's Markdown description is stripped and only a description, no (i) mark remains;
// a package opens a details window (its body scrolls with a stable gutter while the foot with Update and Remove stays
// in view; "Where it's used" is tabs over a list that scrolls, never "Show more"); Update opens a review of the exact command and package.json lines before anything runs, with install
// scripts blocked unless switched on; Add a package offers Astro's integrations, searches, shows a package's facts in
// plain words and reviews before installing; a project on another package manager, or a role without Code, only
// looks and says why; the first online check asks first. Nothing draws a border; nothing scrolls sideways.
// Methodology: stand-in sites in the OS temp folder are described by the real packages service in Node (no network,
// no package manager run: the checks' results are put in its memory directly), and the states and a real plan are
// handed to a host page (test/helpers/packagesScreenHost.tsx), bundled fresh from source and served from 127.0.0.1 to
// a hidden Electron window. Set PACKAGES_SHOTS to a folder to keep a screenshot of each step. Every wait is a bounded
// poll. Nothing touches a real project and nothing leaves the computer.
//
// A pill counts as cut when its text's laid-out width (a Range over it) is wider than its box, to the 1/64 px Blink
// lays out in: scrollWidth and clientWidth round, and a 1.3 px cut on Linux (where the system font is wider, and the
// manager chip took the pill's room) passed under them on one panel and failed on another. The pnpm panel is also
// squeezed to SQUEEZED_PX, where the row is short of room in any font: the chip must give way, never the pill.
// A hover waits until the element matches :hover before it reads the fill: a synthesized pointer move lands a few
// hundred milliseconds late under Xvfb, after the fill had already read steady as no fill at all.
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
/** The Settings side panel's usual width, and a wide layout. */
const NARROW_PX = 380;
const WIDE_PX = 760;
/** The pnpm panel squeezed so its top row is short of room whatever the font: the chip gives way, not the pill. */
const SQUEEZED_PX = 300;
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
        ...extra.filter((name) => name !== 'gsap' && name !== 'zod').map((name) => [name, '1.0.0']),
      ]),
    }),
  );
  const bigState = await service('22.23.4', bigMemory).read(big, ALL);
  fs.rmSync(parent, { recursive: true, force: true });
  check(
    'the fixtures describe',
    attentionState.ok && calmState.ok && pnpmState.ok && bigState.ok && plan.ok,
    JSON.stringify([attentionState, calmState, pnpmState, bigState, plan].map((each) => (each.ok ? 'ok' : each.error.code))),
  );
  return {
    panels: [
      { name: 'attention', state: attentionState.value, look: false, width: NARROW_PX },
      { name: 'calm', state: calmState.value, look: false, width: NARROW_PX },
      { name: 'pnpm', state: pnpmState.value, look: true, width: NARROW_PX },
      { name: 'big', state: bigState.value, look: false, width: NARROW_PX },
      { name: 'attention-wide', state: attentionState.value, look: false, width: WIDE_PX },
      { name: 'big-wide', state: bigState.value, look: false, width: WIDE_PX },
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
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const SHOTS = ${JSON.stringify(process.env.PACKAGES_SHOTS ?? '')};
const SQUEEZED = ${JSON.stringify(SQUEEZED_PX)};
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
  const win = new BrowserWindow({ show: false, width: 1700, height: 2600, backgroundColor: '#1e1e1e', webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }, paintWhenInitiallyHidden: true });
  win.webContents.on('console-message', (event, level, message) => { logs.push(message); });
  await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (code) => { const outcome = await pollUntil({ what: code.slice(0, 120), read: () => js(code), until: Boolean }); return outcome.kind === 'reached' ? outcome.value : undefined; };
  // Polls until the expected state holds and returns the last value seen either way, so the
  // check that follows reports what was drawn instead of the probe stopping at a thrown wait.
  const seek = async (code, expected) => (await pollUntil({ what: code.slice(0, 120), read: () => js(code), until: expected })).value;
  // Reads a value once it has stopped changing: logos loaded, rows laid out, a hover fill run.
  const steady = (code) => waitForSteady({ what: code.slice(0, 120), read: () => js(code), until: () => true });
  // No popup still opening and no finite transition still running: a popover or dialog drawn in full.
  const motionSettled = () => pollUntil({ what: 'motion settled', read: () => js(MOTION_SETTLED_EXPRESSION), until: Boolean });
  const shot = async (name, selector) => {
    if (SHOTS === '') { return; }
    fs.mkdirSync(SHOTS, { recursive: true });
    if (selector !== undefined && !(await js('!!document.querySelector(' + JSON.stringify(selector) + ')'))) { throw new Error('nothing to photograph for ' + name + ': ' + selector); }
    const box = selector === undefined ? undefined : await js('(() => { const r = document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect(); return { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height) }; })()');
    fs.writeFileSync(path.join(SHOTS, name + '.png'), (await capturePageRetrying(win.webContents, box)).toPNG());
  };
  const type = (selector, text) => js('(() => { const input = document.querySelector(' + JSON.stringify(selector) + '); input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ' + JSON.stringify(text) + '); input.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
  const borders = (selector) => js('[...document.querySelectorAll(' + JSON.stringify(selector) + ')].filter((e) => !e.closest("button, input, .dd-trigger, .ui-switch, .ui-search")).filter((e) => { const s = getComputedStyle(e); return ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(s["border" + side + "Width"]) > 0 && s["border" + side + "Style"] !== "none"); }).map((e) => e.className).slice(0, 10)');
  await until('document.querySelectorAll("[data-packages-screen]").length === 6');
  await motionSettled();
  const panelShot = async (name) => { await js('document.querySelector("[data-panel=' + name + ']").scrollIntoView()'); await shot('panel-' + name, '[data-panel=' + name + ']'); };
  // Opens a panel's health detail, reads its lines, photographs it with the panel, and closes it.
  const detailOf = async (name) => {
    await js('document.querySelector("[data-panel=' + name + '] .packages-pill").click()');
    const lines = await until('document.querySelector(".packages-health-popover [data-line]") && [...document.querySelectorAll(".packages-health-popover [data-line]")].map((l) => l.dataset.line + "|" + l.dataset.tone + "|" + l.textContent)');
    await motionSettled();
    if (SHOTS !== '') {
      const box = await js('(() => { const a = document.querySelector("[data-panel=' + name + ']").getBoundingClientRect(); const b = document.querySelector(".packages-health-popover").getBoundingClientRect(); const x = Math.floor(Math.min(a.x, b.x)); const y = Math.floor(Math.min(a.y, b.y)); return { x, y, width: Math.ceil(Math.max(a.right, b.right) - x), height: Math.ceil(Math.min(Math.max(a.bottom, b.bottom), a.y + 640) - y) }; })()');
      fs.mkdirSync(SHOTS, { recursive: true });
      fs.writeFileSync(path.join(SHOTS, 'detail-' + name + '.png'), (await capturePageRetrying(win.webContents, box)).toPNG());
    }
    await js('document.querySelector("[data-panel=' + name + '] .packages-pill").click()');
    await until('!document.querySelector(".packages-health-popover")');
    return lines;
  };
  // Whether an element's text is laid out wider than the element's box, to Blink's 1/64 px (see the method above).
  const TEXT_CUT = '((t) => { const range = document.createRange(); range.selectNodeContents(t); return range.getBoundingClientRect().width > t.getBoundingClientRect().width + 1 / 64; })';
  const read = await steady('(() => { const panel = (name) => document.querySelector("[data-panel=" + name + "]"); const sections = (name) => [...panel(name).querySelectorAll("[data-section]")].map((g) => g.dataset.section + ":" + [...g.querySelectorAll("[data-package]")].map((p) => p.dataset.package).join(",")); return { headings: (() => { const probe = document.createElement("span"); probe.style.color = "var(--text-faint)"; document.body.append(probe); const neutral = getComputedStyle(probe).color; probe.remove(); const labels = [...document.querySelectorAll("[data-packages-screen] .packages-section-label")]; return { neutral, colors: [...new Set(labels.map((l) => getComputedStyle(l).color))], weights: [...new Set(labels.map((l) => getComputedStyle(l).fontWeight))], sections: [...new Set(labels.map((l) => l.closest("[data-section]").dataset.section))] }; })(), pillFill: (() => { const pills = [...document.querySelectorAll(".packages-pill")]; return [...new Set(pills.filter((p) => p.dataset.tone !== "update").map((p) => getComputedStyle(p).backgroundColor))]; })(), breakdown: document.getElementById(panel("attention").querySelector(".packages-pill").getAttribute("aria-describedby"))?.textContent, pillCuts: [...document.querySelectorAll(".packages-pill-text")].filter(' + TEXT_CUT + ').map((t) => t.closest("[data-panel]").dataset.panel + ": " + t.textContent), pills: ["attention", "calm", "pnpm", "big"].map((name) => name + "|" + panel(name).querySelector(".packages-pill").dataset.tone + "|" + panel(name).querySelector(".packages-pill").textContent), chip: panel("pnpm").querySelector("[data-chip]")?.textContent, sections: sections("attention"), bigSections: sections("big"), bigSearch: !!panel("big").querySelector(".packages-search"), smallSearch: !!panel("attention").querySelector(".packages-search"), rowHeights: [...document.querySelectorAll("[data-panel=big] .packages-row-head, [data-panel=attention] .packages-row-head")].map((r) => Math.round(r.getBoundingClientRect().height)), infoMarks: document.querySelectorAll("[data-packages-screen] .settings-info").length, sideways: [...document.querySelectorAll("[data-panel]")].filter((p) => p.scrollWidth > p.clientWidth + 1).map((p) => p.dataset.panel), logos: [...document.querySelectorAll("[data-panel=big] .brand-logo")].map((l) => l.dataset.logo), brokenLogos: [...document.querySelectorAll("[data-panel=big] .brand-logo img")].filter((i) => !i.complete || i.naturalWidth === 0).length, gsapPurpose: (() => { const head = panel("big").querySelector("[data-package=gsap] .packages-row-head"); return head ? document.getElementById(head.getAttribute("aria-describedby"))?.textContent : undefined; })(), gsapHead: panel("big").querySelector("[data-package=gsap] .packages-row-head")?.textContent }; })()');
  for (const name of ['attention', 'calm', 'pnpm', 'big', 'attention-wide', 'big-wide']) {
    await panelShot(name);
  }
  // The pnpm panel squeezed, its top row short of room: which of the pill and the chip gave way. Its width is put back.
  const pnpmWidth = await js('document.querySelector("[data-panel=pnpm]").style.width');
  await js('document.querySelector("[data-panel=pnpm]").style.width = "' + SQUEEZED + 'px"');
  const squeezed = await steady('(() => { const panel = document.querySelector("[data-panel=pnpm]"); const chip = panel.querySelector("[data-chip]"); return { width: panel.getBoundingClientRect().width, pillCut: ' + TEXT_CUT + '(panel.querySelector(".packages-pill-text")), chipCut: ' + TEXT_CUT + '(chip), sideways: panel.scrollWidth > panel.clientWidth + 1 }; })()');
  await js('document.querySelector("[data-panel=pnpm]").style.width = ' + JSON.stringify(pnpmWidth));
  await until('document.querySelector("[data-panel=pnpm]").style.width === ' + JSON.stringify(pnpmWidth));
  // Rests the real pointer on an element's middle, so :hover applies as it does for a person.
  const hover = async (selector) => {
    const box = await js('(() => { const r = document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + Math.min(r.height / 2, 14)) }; })()');
    win.webContents.sendInputEvent({ type: 'mouseMove', x: box.x, y: box.y });
    // The move is delivered asynchronously (late under Xvfb): wait until the element is hovered before reading it.
    await until('document.querySelector(' + JSON.stringify(selector) + ').matches(":hover")');
    // The hover fill is a transition: wait until it has run and the element's fill has stopped changing.
    await motionSettled();
    await steady('getComputedStyle(document.querySelector(' + JSON.stringify(selector) + ')).backgroundColor');
  };
  // What fills a row on hover, which element draws it, and whether anything inside is cut off.
  const SURFACE = '((row) => { const fill = (e) => getComputedStyle(e).backgroundColor; const clear = (c) => c === "rgba(0, 0, 0, 0)" || c === "transparent"; const drawn = [row, ...row.querySelectorAll("*")].filter((e) => !clear(fill(e)) && !e.closest(".brand-logo, .packages-tag, .packages-use-chip, .packages-flag, .packages-file, .packages-actions, .site-tag, .code-inline, code")).map((e) => { const r = e.getBoundingClientRect(); return { cls: e.className, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; }); const r = row.getBoundingClientRect(); const last = row.lastElementChild.getBoundingClientRect(); return { row: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, fill: fill(row), drawn, clipped: row.scrollHeight > row.clientHeight + 1 || last.bottom > r.bottom + 0.5 }; })';
  const details = { attention: await detailOf('attention'), calm: await detailOf('calm'), pnpm: await detailOf('pnpm'), big: await detailOf('big') };
  await detailOf('attention-wide');
  await js('document.querySelector("[data-panel=big] [data-section=site] .packages-section-head") && [...document.querySelectorAll("[data-panel=big] [data-section] .packages-section-head")].forEach((head) => { if (head.getAttribute("aria-expanded") === "false") { head.click(); } })');
  await seek('[...document.querySelectorAll("[data-panel=big] [data-section] .packages-section-head")].every((head) => head.getAttribute("aria-expanded") === "true")', Boolean);
  const logos = await steady('[...document.querySelectorAll("[data-panel=big] .brand-logo")].map((l) => l.dataset.logo)');
  const brokenLogos = await steady('[...document.querySelectorAll("[data-panel=big] .brand-logo img")].filter((i) => !i.complete || i.naturalWidth === 0).length');
  // A package's details window: opened from its row, read, photographed, closed. The window is made short first, so
  // the details' body scrolls and the foot has to stay in view on its own.
  const DETAILS = '(() => { const d = document.querySelector(".packages-details-dialog"); const body = d.querySelector("[data-details-body]"); const foot = d.querySelector("[data-details-foot]"); const list = d.querySelector(".packages-files-list"); const box = (e) => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; }; return { name: d.querySelector(".packages-details-name").textContent, text: body.textContent, sections: [...d.querySelectorAll("[data-details-section]")].map((e) => e.dataset.detailsSection), tabs: [...d.querySelectorAll(".packages-files-tabs [role=tab]")].map((t) => t.textContent), files: [...d.querySelectorAll(".packages-files-list .packages-file-row")].map((r) => ({ file: r.dataset.file, text: r.querySelector(".packages-file-name").textContent, height: Math.round(r.getBoundingClientRect().height), cut: r.querySelector(".packages-file-name").scrollWidth > r.querySelector(".packages-file-name").clientWidth })), more: !!d.querySelector(".packages-files-more"), parts: [...d.querySelectorAll("[data-part]")].map((c) => c.dataset.part + ":" + c.dataset.missing), uses: [...d.querySelectorAll("[data-use]")].map((c) => c.dataset.use), listScrolls: list ? list.scrollHeight > list.clientHeight + 1 : false, listGutter: list ? getComputedStyle(list).scrollbarGutter : undefined, bodyScrolls: body.scrollHeight > body.clientHeight + 1, bodyGutter: getComputedStyle(body).scrollbarGutter, dialog: box(d), foot: box(foot), viewport: innerHeight, footButtons: [...foot.querySelectorAll("button")].map((b) => b.dataset.action + ":" + b.textContent + ":" + !!b.querySelector("[data-central-icon]") + ":" + b.disabled), registry: foot.querySelector("[data-registry-link]")?.getAttribute("href"), sideways: [d, body, list].filter(Boolean).some((e) => e.scrollWidth > e.clientWidth + 1), focusInside: d.contains(document.activeElement) }; })()';
  const rowHead = (panel, name) => 'document.querySelector(' + JSON.stringify('[data-panel=' + panel + '] [data-package="' + name + '"] .packages-row-head') + ')';
  const openDetails = async (panel, name) => {
    await js(rowHead(panel, name) + '.focus()');
    await js(rowHead(panel, name) + '.click()');
    await until('document.querySelector("dialog[open] .packages-details-dialog [data-details-body]")');
    await motionSettled();
    return steady(DETAILS);
  };
  const closeDetails = async () => {
    await js('document.querySelector("dialog[open] .packages-details-dialog button.packages-details-close").click()');
    await until('!document.querySelector(".packages-details-dialog")');
    await motionSettled();
  };
  win.setContentSize(1100, 640);
  await until('innerHeight === 640');
  const gsapDetails = await openDetails('big', 'gsap');
  await shot('details-gsap', '.packages-details-dialog');
  await closeDetails();
  const sitemapDetails = await openDetails('big', '@astrojs/sitemap');
  await closeDetails();
  const swiperDetails = await openDetails('big', 'swiper');
  await shot('details-swiper', '.packages-details-dialog');
  // Scrolled to its end, the body moves; the foot does not.
  await js('(() => { const body = document.querySelector("[data-details-body]"); body.scrollTop = body.scrollHeight; return true; })()');
  await motionSettled();
  const swiperScrolled = await steady(DETAILS);
  await shot('details-swiper-scrolled', '.packages-details-dialog');
  const detailsBorders = await borders(".packages-details-body *");
  await closeDetails();
  const focusBack = await js('document.activeElement && document.activeElement.closest("[data-package]")?.dataset.package');
  const tinyDetails = await openDetails('attention', 'tiny-lib');
  await shot('details-tiny-lib', '.packages-details-dialog');
  await closeDetails();
  const lookDetails = await openDetails('pnpm', await js('document.querySelector("[data-panel=pnpm] [data-package]").dataset.package'));
  await closeDetails();
  win.setContentSize(1700, 2600);
  await until('innerHeight === 2600');
  await motionSettled();
  await hover('[data-panel=big] [data-package=zod] .packages-row-head');
  const hoverClosed = await js(SURFACE + '(document.querySelector("[data-panel=big] [data-package=zod]"))');
  await hover('[data-panel=big] [data-section=attention] .packages-section-head');
  const hoverHeading = await js('(() => { const head = document.querySelector("[data-panel=big] [data-section=attention] .packages-section-head"); return getComputedStyle(head).backgroundColor; })()');
  const screenBorders = await borders("[data-packages-screen] *");
  await js('document.querySelector("[data-panel=attention] .packages-pill").click()');
  await until('document.querySelector(".packages-health-popover [data-line=astro] button")');
  await js('document.querySelector(".packages-health-popover [data-line=astro] button").click()');
  const review = await until('document.querySelector(".packages-review-dialog [data-steps]") && { command: document.querySelector(".packages-review-dialog .packages-review-command").textContent, steps: document.querySelectorAll(".packages-review-dialog [data-steps] li").length, scripts: document.querySelector(".packages-review-dialog [data-scripts]").dataset.scripts, primary: document.querySelector(".packages-review-dialog .modal-footer .primary").textContent, highlighted: document.querySelectorAll(".packages-review-dialog .code-token").length, files: [...document.querySelectorAll(".packages-review-dialog [data-file]")].map((f) => f.dataset.file), sideways: [...document.querySelectorAll(".packages-review-body, .packages-review-command")].some((e) => e.scrollWidth > e.clientWidth + 1) }');
  await motionSettled();
  await shot('packages-update-review', '.packages-review-dialog');
  const reviewBorders = await borders(".packages-review-body *");
  await js('[...document.querySelectorAll(".packages-review-dialog .modal-footer button")][0].click()');
  await until('!document.querySelector(".packages-review-dialog")');
  await js('document.querySelector("[data-panel=attention] .packages-add").click()');
  const integrations = await until('document.querySelector(".packages-add-dialog [data-results=integrations]") && [...document.querySelectorAll(".packages-add-dialog [data-results=integrations] .packages-result")].map((b) => b.textContent + (b.dataset.added === "true" ? "|added" : ""))');
  const suggested = await js('[...document.querySelectorAll(".packages-add-dialog [data-results]")].map((g) => g.dataset.results + ":" + [...g.querySelectorAll("[data-result]")].map((r) => r.dataset.result).join(","))');
  await motionSettled();
  await shot('packages-add', '.packages-add-dialog');
  await type('.packages-add-dialog input[type=search]', 'astro icon');
  const results = await until('document.querySelector(".packages-add-dialog [data-results=search]") && [...document.querySelectorAll(".packages-add-dialog [data-result]")].map((r) => r.textContent)');
  const deprecated = await until('[...document.querySelectorAll(".packages-add-dialog [data-result] .packages-caution")].map((c) => c.closest("[data-result]").dataset.result + ":" + c.textContent).join(",") || undefined');
  await motionSettled();
  await shot('packages-add-search', '.packages-add-dialog');
  await hover('.packages-add-dialog [data-result=astro-icon]');
  const hoverResult = await js(SURFACE + '(document.querySelector(".packages-add-dialog [data-result=astro-icon]"))');
  // The badge's text against its own fill laid over the hovered row, over the dialog: WCAG contrast.
  const badge = await js('(() => { const parse = (c) => (c.match(/[0-9.]+/g) || []).map(Number); const over = (top, under) => { const a = top[3] === undefined ? 1 : top[3]; return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)); }; const lum = (rgb) => { const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }; const tag = document.querySelector(".packages-add-dialog [data-result=astro-icon] .packages-tag"); const row = tag.closest(".packages-result"); const dialog = parse(getComputedStyle(row.closest(".modal") || document.body).backgroundColor); const base = over(parse(getComputedStyle(row).backgroundColor), dialog.length >= 3 ? dialog : [30, 30, 30]); const fill = over(parse(getComputedStyle(tag).backgroundColor), base); const text = parse(getComputedStyle(tag).color); const [a, b] = [lum(text), lum(fill)]; return { ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), distinct: getComputedStyle(tag).backgroundColor !== getComputedStyle(row).backgroundColor }; })()');
  await js('document.querySelector(".packages-add-dialog [data-result=astro-icon]").click()');
  const facts = await until('document.querySelector(".packages-add-dialog [data-facts]") && { facts: document.querySelector(".packages-add-dialog [data-facts]").textContent, cautions: document.querySelector(".packages-add-dialog .packages-cautions").textContent }');
  await motionSettled();
  await shot('packages-add-details', '.packages-add-dialog');
  const addBorders = await borders(".packages-add-body *");
  await js('document.querySelector(".packages-add-dialog .modal-footer .primary").click()');
  const addReview = await until('document.querySelector(".packages-review-dialog [data-steps]") && document.querySelector(".packages-review-dialog .modal-header").textContent');
  await motionSettled();
  await shot('packages-add-review', '.packages-review-dialog');
  await js('[...document.querySelectorAll(".packages-review-dialog .modal-footer button")][0].click()');
  await until('!document.querySelector(".packages-review-dialog")');
  await js('document.querySelector("[data-panel=pnpm] .packages-pill").click()');
  await until('document.querySelector(".packages-health-popover [data-line=updates] button")');
  await js('document.querySelector(".packages-health-popover [data-line=updates] button").click()');
  const consent = await until('(() => { const body = document.querySelector("[data-consent=updates]"); if (!body) { return undefined; } const window_ = body.closest(".modal") || body.parentElement; window_.setAttribute("data-shot", "consent"); return window_.textContent; })()');
  await motionSettled();
  await shot('packages-consent', '[data-shot=consent]');
  await js('[...document.querySelectorAll("[data-shot=consent] button")].find((b) => b.textContent === "Allow").click()');
  const reopened = await until('(() => { const line = document.querySelector(".packages-health-popover [data-line=updates]"); return line && line.textContent.includes("Checked") ? line.textContent : undefined; })()');
  await motionSettled();
  await shot('packages-consent-result', '.packages-health-popover');
  const asked = await js('window.packagesAsked');
  const extra = { deprecated, reopened };
  const health = { ...read, squeezed, details, logos, brokenLogos, hoverClosed, hoverHeading, hoverResult, badge };
  const packageDetails = { gsap: gsapDetails, sitemap: sitemapDetails, swiper: swiperDetails, swiperScrolled, tiny: tinyDetails, look: lookDetails, borders: detailsBorders, focusBack };
  console.log('RESULT ' + JSON.stringify({ extra, health, packageDetails, screenBorders, review, reviewBorders, integrations, suggested, results, facts, addBorders, addReview, consent, asked }));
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
      const lines = (name) => seen.health.details[name];
      const kinds = lines('attention').map((line) => line.split('|')[0]);
      check(
        'the pill is one short count of everything to look at',
        seen.health.pills[0] === 'attention|problem|6 to look at',
        JSON.stringify(seen.health.pills),
      );
      check(
        'every section heading, "Needs attention" included, draws in the one neutral heading colour and weight',
        seen.health.headings.sections.includes('attention') &&
          seen.health.headings.colors.length === 1 &&
          seen.health.headings.colors[0] === seen.health.headings.neutral &&
          seen.health.headings.weights.length === 1,
        JSON.stringify(seen.health.headings),
      );
      check('a problem pill keeps the neutral fill; only its icon is coloured', seen.health.pillFill.length === 1, JSON.stringify(seen.health.pillFill));
      check('the breakdown names every count', seen.health.breakdown === '1 security issue · 2 problems · 3 updates', String(seen.health.breakdown));
      check('no pill is cut off at the narrow width', seen.health.pillCuts.length === 0, JSON.stringify(seen.health.pillCuts));
      check(
        `squeezed to ${SQUEEZED_PX}px, the chip gives way and the pill keeps its words`,
        seen.health.squeezed.width === SQUEEZED_PX &&
          seen.health.squeezed.chipCut === true &&
          seen.health.squeezed.pillCut === false &&
          seen.health.squeezed.sideways === false,
        JSON.stringify(seen.health.squeezed),
      );
      check('all well and both checked: "All good"', seen.health.pills[1] === 'calm|calm|All good', JSON.stringify(seen.health.pills));
      check(
        'nothing checked yet: never an all-clear, only the missing peer',
        seen.health.pills[2] === 'pnpm|problem|1 to look at',
        JSON.stringify(seen.health.pills),
      );
      check('a long list sums up too', seen.health.pills[3] === 'big|problem|3 to look at', JSON.stringify(seen.health.pills));
      check(
        'problems come first in the detail, then Astro, updates and security',
        JSON.stringify(kinds) === JSON.stringify(['node-old', 'package-warnings', 'astro', 'updates', 'security']),
        JSON.stringify(lines('attention')),
      );
      check(
        'Node.js too old for Astro is said plainly, with how to fix it',
        lines('attention').some((line) => line.startsWith('node-old|problem|Your computer has Node.js 20.11. Astro needs 22.12 or newer.How to fix')),
        JSON.stringify(lines('attention')),
      );
      check(
        'a newer Astro is its own line, with Update, without arrows',
        lines('attention').some((line) => line === 'astro|update|Astro 7.4.137.5 is availableUpdate'),
        JSON.stringify(lines('attention')),
      );
      check(
        'updates are counted with their own time',
        lines('attention').some((line) => /^updates\|update\|Package updates2 packages can be updated · Checked 3 hours agoShow$/.test(line)),
        JSON.stringify(lines('attention')),
      );
      check(
        'security has its own line and time',
        lines('attention').some((line) => /^security\|danger\|Security1 security issue · Checked 3 hours agoShow$/.test(line)),
        JSON.stringify(lines('attention')),
      );
      check(
        'security on with nothing found says so, with a tick',
        lines('calm').some((line) => /^security\|calm\|SecurityNo known security issues · Checked 3 hours ago$/.test(line)),
        JSON.stringify(lines('calm')),
      );
      check(
        'security off says so, with Turn on',
        lines('pnpm').some((line) => line === 'security|off|SecuritySecurity check is offTurn on'),
        JSON.stringify(lines('pnpm')),
      );
      check(
        'another manager is look only and says why',
        seen.health.chip === 'Look only for this package manager' && lines('pnpm').some((line) => line.startsWith('changes-other-manager')),
        JSON.stringify([seen.health.chip, lines('pnpm')]),
      );
      check(
        '"Needs attention" comes first, then the plain-word groups, each row once',
        JSON.stringify(seen.health.sections) === JSON.stringify(['attention:astro,@astrojs/mdx,tiny-lib,needs-react', 'build:prettier']),
        JSON.stringify(seen.health.sections),
      );
      check(
        'a long list gets the filter field; a short one does not',
        seen.health.bigSearch === true && seen.health.smallSearch === false,
        JSON.stringify(seen.health),
      );
      check(
        'a long section starts closed',
        seen.health.bigSections.some((section) => /^site:$/.test(section)),
        JSON.stringify(seen.health.bigSections),
      );
      check(
        'every row is one line',
        seen.health.rowHeights.length > 0 && seen.health.rowHeights.every((height) => height === 30),
        JSON.stringify(seen.health.rowHeights),
      );
      check('no (i) marks on the screen', seen.health.infoMarks === 0, String(seen.health.infoMarks));
      check('nothing scrolls sideways', seen.health.sideways.length === 0, JSON.stringify(seen.health.sideways));
      check(
        'logos: brand marks for known names, the font and box icons otherwise',
        ['astro', 'react', 'tailwindcss', 'gsap', 'font', 'box'].every((logo) => seen.health.logos.includes(logo)),
        JSON.stringify(seen.health.logos),
      );
      const shown = seen.packageDetails;
      check(
        'gsap: SplitText is a part, MorphSVGPlugin is marked missing, files named by their shortest unique suffix',
        shown.gsap.parts.includes('SplitText:false') &&
          shown.gsap.parts.includes('MorphSVGPlugin:true') &&
          shown.gsap.files.some((file) => file.text === 'global/Motion') &&
          shown.gsap.files.some((file) => file.text === 'content/Motion'),
        JSON.stringify(shown.gsap),
      );
      check(
        'gsap’s details: the purpose, what it is used for, and the sections in order',
        shown.gsap.text.includes('framework-agnostic JavaScript animation library') &&
          shown.gsap.uses.includes('code') &&
          JSON.stringify(shown.gsap.sections) === JSON.stringify(['about', 'versions', 'security', 'used-in', 'parts']),
        JSON.stringify([shown.gsap.sections, shown.gsap.text.slice(0, 200)]),
      );
      check(
        'the sitemap integration is used in astro.config, shown by its own name',
        shown.sitemap.files.some((file) => file.text === 'astro.config.mjs') && shown.sitemap.uses.includes('integration'),
        JSON.stringify(shown.sitemap),
      );
      check(
        'a package in 33 files: Components 32 and Pages 1, the 32 in a list that scrolls inside the window, with no "Show more"',
        JSON.stringify(shown.swiper.tabs) === JSON.stringify(['Components32', 'Pages1']) &&
          shown.swiper.files.length === 32 &&
          shown.swiper.more === false &&
          shown.swiper.listScrolls === true &&
          shown.swiper.listGutter === 'stable',
        JSON.stringify([shown.swiper.files.length, shown.swiper.more, shown.swiper.listScrolls, shown.swiper.listGutter, shown.swiper.tabs]),
      );
      check(
        'every file is one line, never wrapped',
        [...shown.gsap.files, ...shown.sitemap.files, ...shown.swiper.files].every((file) => file.height === 24),
        JSON.stringify(shown.swiper.files.slice(0, 3)),
      );
      check(
        'two files with one name get the folder that tells them apart',
        shown.swiper.files.some((file) => file.text === 'about/SectionWithAVeryLongDescriptiveComponentName0') &&
          shown.swiper.files.some((file) => file.text === 'sections/SectionWithAVeryLongDescriptiveComponentName0'),
        JSON.stringify(shown.swiper.files.slice(0, 3)),
      );
      check(
        'the details body scrolls with a stable gutter; the foot stays in view, in the same place, while it scrolls',
        shown.swiper.bodyScrolls === true &&
          shown.swiper.bodyGutter === 'stable' &&
          shown.swiper.foot.bottom <= shown.swiper.viewport &&
          shown.swiper.foot.bottom <= shown.swiper.dialog.bottom &&
          JSON.stringify(shown.swiperScrolled.foot) === JSON.stringify(shown.swiper.foot),
        JSON.stringify([
          shown.swiper.bodyScrolls,
          shown.swiper.bodyGutter,
          shown.swiper.foot,
          shown.swiperScrolled.foot,
          shown.swiper.dialog,
          shown.swiper.viewport,
        ]),
      );
      check(
        'the foot: Remove and Update with their icons; Update names the newer version; Open on npm',
        shown.gsap.footButtons.includes('remove:Remove:true:false') &&
          shown.gsap.footButtons.includes('update:Update to 3.13:true:false') &&
          shown.gsap.registry === 'https://www.npmjs.com/package/gsap',
        JSON.stringify([shown.gsap.footButtons, shown.gsap.registry]),
      );
      check(
        'a project that only looks: Update and Remove stay, disabled',
        shown.look.footButtons.length === 2 && shown.look.footButtons.every((button) => button.endsWith(':true')),
        JSON.stringify(shown.look.footButtons),
      );
      check(
        'an opened package shows its security warning and where it is used',
        shown.tiny.text.includes('Prototype pollution') && shown.tiny.files.some((file) => file.file === 'src/pages/index.astro'),
        JSON.stringify([shown.tiny.text.slice(0, 300), shown.tiny.files]),
      );
      check('the details window draws no borders', shown.borders.length === 0, JSON.stringify(shown.borders));
      check(
        'the details window scrolls nothing sideways',
        [shown.gsap, shown.swiper, shown.tiny].every((each) => each.sideways === false),
      );
      check(
        'focus is in the window while it is open, and back on the row after',
        shown.gsap.focusInside === true && shown.focusBack === 'swiper',
        String(shown.focusBack),
      );
      const onlyRow = (surface) =>
        (surface && surface.drawn.length === 1 && surface.drawn[0].cls === 'packages-row') ||
        (surface && surface.drawn.length === 1 && surface.drawn[0].cls.startsWith('packages-result'));
      const sameBox = (surface) =>
        surface && surface.drawn[0] && JSON.stringify(surface.drawn[0]) === JSON.stringify({ cls: surface.drawn[0].cls, ...surface.row });
      check(
        'a hovered closed row: one surface, the whole row',
        onlyRow(seen.health.hoverClosed) && sameBox(seen.health.hoverClosed),
        JSON.stringify(seen.health.hoverClosed),
      );
      check('a section heading takes no fill on hover', seen.health.hoverHeading === 'rgba(0, 0, 0, 0)', seen.health.hoverHeading);
      check(
        'a hovered search result: one surface, the whole result',
        onlyRow(seen.health.hoverResult) && sameBox(seen.health.hoverResult),
        JSON.stringify(seen.health.hoverResult),
      );
      check(
        'a badge keeps its own fill on a hovered result and reads at 4.5:1',
        seen.health.badge.distinct && seen.health.badge.ratio >= 4.5,
        JSON.stringify(seen.health.badge),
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
        'Add offers Astro’s integrations, marking those already added',
        seen.integrations && seen.integrations.some((row) => row.includes('@astrojs/mdx') && row.endsWith('|added')),
        JSON.stringify(seen.integrations),
      );
      check(
        'Add suggests what designers add, grouped, before anything is typed',
        JSON.stringify(seen.suggested.slice(0, 5)) ===
          JSON.stringify(['animation:gsap,motion,lenis', 'ui:tailwindcss,sass', 'icons:lucide,fonts', 'forms:zod', 'images:sharp']),
        JSON.stringify(seen.suggested),
      );
      check('a search lists results with plain facts', seen.results && seen.results[0].includes('downloads a week'), JSON.stringify(seen.results));
      check(
        'a package’s facts are in plain words, and a setup step is flagged',
        seen.facts && seen.facts.facts.includes('Looked after by') && seen.facts.cautions.includes('Runs a setup step'),
        JSON.stringify(seen.facts),
      );
      check('the add window draws no border', seen.addBorders.length === 0, JSON.stringify(seen.addBorders));
      check('adding reviews before installing', seen.addReview === 'Add astro-icon', String(seen.addReview));
      check('a deprecated search result is flagged once looked up', seen.extra.deprecated === 'astro-seo:No longer maintained', String(seen.extra.deprecated));
      check(
        'after Allow, the health detail opens again with the check’s answer',
        typeof seen.extra.reopened === 'string' && /^Package updates.+Checked /.test(seen.extra.reopened),
        String(seen.extra.reopened),
      );
      check('the first online check asks first, saying what is sent', seen.consent && seen.consent.includes('See what will be sent'), String(seen.consent));
      check(
        'only typed text and a chosen name were asked for',
        JSON.stringify(seen.asked) ===
          JSON.stringify(['plan:update:astro:blocked', 'search:astro icon', 'flags:2', 'details:astro-icon', 'plan:add:astro-icon:blocked', 'consent:updates']),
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

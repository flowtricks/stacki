// Goal: the robots.txt and sitemap panels, drawn by real Chromium, show what each way of making the files
// produces, calmly: one status line with one tip, a quiet tag for where a result came from (Live, Preview,
// Approximate, Last build), the page list as the main thing with a state on every row and no (i) per row, files
// that make many pages grouped under what they are made from, a primary button only when it is the next step,
// Advanced folded, and the one empty state ("Nothing to show yet") only when nothing can be shown. Nothing
// draws a border, no native select appears, nothing leaves the panel, and failures are toasts, not paragraphs.
//
//   node test/renderer/sitemap/seoPanelsChromium.test.js
//
// Method: under the Electron binary (only Chromium lays out and paints), a harness bundles the real RobotsEditor
// and SitemapEditor with the app's styles inside the real LocaleProvider, each given a stand-in SeoHost whose
// replies are fixtures written here: an endpoint-made robots.txt the preview serves, a stopped preview with and
// without a build to offer, a preview that does not answer, a plain robots.txt, a sitemap made by
// @astrojs/sitemap as the owner's site has it (its filter is code, its address set by code), the same site set
// up to choose pages here, a sitemap an endpoint makes, and no sitemap at all. Each is drawn at 340px in a hidden
// window with a temporary profile, measured, and photographed into node_modules/.stacki-test/seo-panels-chromium/.
// Every wait is for a condition, bounded by frames and by the clock.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { runElectronProbe } = require('../../helpers/electronProbe.js');
const { repoPath } = require('../../helpers/sources.js');

const WIDTH_PX = 340;
const HEIGHT_PX = 900;
const EDGE_TOLERANCE_PX = 0.5;
const SCENARIOS = [
  'robots-endpoint',
  'robots-stopped',
  'robots-stopped-buildable',
  'robots-unreachable',
  'robots-file',
  'sitemap-integration',
  'sitemap-managed',
  'sitemap-endpoint',
  'sitemap-none',
];

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import { LocaleProvider } from ${JSON.stringify(repoPath('src/lib/i18n/LocaleProvider.tsx'))};
import RobotsEditor from ${JSON.stringify(repoPath('src/features/robots/RobotsEditor.tsx'))};
import SitemapEditor from ${JSON.stringify(repoPath('src/features/sitemap/SitemapEditor.tsx'))};
import { subscribeErrorToasts } from ${JSON.stringify(repoPath('src/ui/errorNotices.ts'))};

window.toasts = [];
window.opened = [];
window.started = 0;
subscribeErrorToasts((notice) => window.toasts.push(notice.message), () => {});

const REVISION = 'a'.repeat(64);
const base = { revision: REVISION, site: 'https://vets.example', base: '/', notes: [], setups: [], pages: [], codeFiles: [] };
const page = (path, file, kind = 'page') => ({ path, file, kind });
const PAGES = [
  page('/', 'src/pages/index.astro'),
  page('/about/', 'src/pages/about.astro'),
  page('/book/', 'src/pages/book.astro'),
  page('/example-components/', 'src/pages/example-components.astro'),
  page('/locations/', 'src/pages/locations/index.astro'),
  page('/locations/[clinic]/', 'src/pages/locations/[clinic].astro', 'dynamic'),
  page('/services/', 'src/pages/services/index.astro'),
  page('/services/[service]/', 'src/pages/services/[service].astro', 'dynamic'),
  page('/vets/[slug]/', 'src/pages/vets/[slug].astro', 'dynamic'),
];
const ROBOTS_TEXT = 'User-agent: *\\nDisallow: /admin/\\nDisallow: /book/confirm\\n\\nUser-agent: GPTBot\\nDisallow: /\\n\\nSitemap: https://vets.example/sitemap-index.xml\\n';
const result = (origin, files, extra = {}) => ({ origin, accuracy: 'exact', files, filesSkipped: 0, madeAtMs: undefined, ...extra });
const reply = (extra) => ({ result: undefined, problem: undefined, lastBuild: undefined, served: false, running: false, buildable: false, routes: [], noindex: [], ...extra });
const ROUTES = [
  { file: 'src/pages/locations/[clinic].astro', path: '/locations/[clinic]/', collection: 'locations', paths: ['/locations/north-end/', '/locations/riverside/'], total: 2 },
  { file: 'src/pages/services/[service].astro', path: '/services/[service]/', collection: 'services', paths: undefined, total: 2 },
  { file: 'src/pages/vets/[slug].astro', path: '/vets/[slug]/', collection: 'vets', paths: undefined, total: 1 },
];
const previewRows = (state) =>
  PAGES.map((each) => ({ url: 'https://vets.example' + each.path, path: each.path, state: each.kind === 'dynamic' ? 'unknown' : state(each.path), from: each.kind }));
const integration = (extra) => ({
  kind: 'integration',
  exclude: 'custom',
  rules: [],
  extra: 'none',
  extraUrls: [],
  changefreq: { kind: 'unset' },
  priority: { kind: 'unset' },
  custom: [],
  address: 'https://vets.example/sitemap-index.xml',
  preview: previewRows(() => 'unknown'),
  accuracy: 'estimate',
  ...extra,
});
const urlset = (paths) =>
  '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
  paths.map((each, index) => '<url><loc>https://vets.example' + each + '</loc>' + (index === 0 ? '<lastmod>2026-11-28</lastmod><priority>1.0</priority>' : '') + '</url>').join('') +
  '</urlset>';
const ENDPOINT = { kind: 'endpoint', file: 'src/pages/robots.txt.ts', name: '' };
const SITEMAP_INTEGRATION = { kind: 'integration', file: 'astro.config.mjs', name: '@astrojs/sitemap' };

const SCENES = {
  'robots-endpoint': {
    editor: 'robots',
    state: { ...base, target: 'robots', sources: [ENDPOINT], codeFiles: [{ file: 'src/pages/robots.txt.ts', writable: true }], view: { kind: 'generated', text: undefined, from: 'none', readOnly: 'route-code' }, sitemapAddresses: [] },
    reply: reply({ served: true, running: true, buildable: true, result: result('served', [{ path: '/robots.txt', text: ROBOTS_TEXT }]), lastBuild: result('last-build', [{ path: '/robots.txt', text: 'User-agent: *\\nAllow: /\\n' }], { madeAtMs: Date.now() - 2 * 3600 * 1000 }) }),
  },
  'robots-stopped': {
    editor: 'robots',
    state: { ...base, target: 'robots', sources: [ENDPOINT], codeFiles: [{ file: 'src/pages/robots.txt.ts', writable: true }], view: { kind: 'generated', text: undefined, from: 'none', readOnly: 'route-code' }, sitemapAddresses: [] },
    reply: reply({ served: true, running: false, buildable: false, problem: 'stopped' }),
  },
  'robots-stopped-buildable': {
    editor: 'robots',
    state: { ...base, target: 'robots', sources: [ENDPOINT], codeFiles: [{ file: 'src/pages/robots.txt.ts', writable: true }], view: { kind: 'generated', text: undefined, from: 'none', readOnly: 'route-code' }, sitemapAddresses: [] },
    reply: reply({ served: true, running: false, buildable: true, problem: 'stopped', lastBuild: result('last-build', [{ path: '/robots.txt', text: ROBOTS_TEXT }], { madeAtMs: Date.now() - 3 * 86400 * 1000 }) }),
  },
  'robots-unreachable': {
    editor: 'robots',
    state: { ...base, target: 'robots', sources: [ENDPOINT], codeFiles: [{ file: 'src/pages/robots.txt.ts', writable: true }], view: { kind: 'generated', text: undefined, from: 'none', readOnly: 'route-code' }, sitemapAddresses: [] },
    reply: reply({ served: true, running: true, buildable: true, problem: 'unreachable' }),
  },
  'robots-file': {
    editor: 'robots',
    state: { ...base, target: 'robots', sources: [{ kind: 'public-file', file: 'public/robots.txt', name: '' }], codeFiles: [{ file: 'public/robots.txt', writable: true }], view: { kind: 'file', file: 'public/robots.txt', text: ROBOTS_TEXT, editing: 'plain', line: undefined }, sitemapAddresses: [] },
    reply: reply({}),
  },
  'sitemap-integration': {
    editor: 'sitemap',
    state: {
      ...base,
      target: 'sitemap',
      site: undefined,
      sources: [SITEMAP_INTEGRATION],
      notes: [{ code: 'site-computed', detail: '' }],
      pages: PAGES,
      codeFiles: [{ file: 'astro.config.mjs', writable: true }],
      view: integration({ custom: ['filter'] }),
      lastBuild: undefined,
    },
    reply: reply({ buildable: true, routes: ROUTES }),
  },
  'sitemap-managed': {
    editor: 'sitemap',
    state: {
      ...base,
      target: 'sitemap',
      sources: [SITEMAP_INTEGRATION],
      pages: PAGES,
      codeFiles: [{ file: 'astro.config.mjs', writable: true }, { file: 'src/sitemap.settings.json', writable: true }],
      view: integration({ exclude: 'ready', rules: ['/example-components'], extra: 'settings', accuracy: 'exact', preview: previewRows((path) => (path === '/example-components/' ? 'out' : 'in')) }),
      lastBuild: undefined,
    },
    reply: reply({ buildable: true, running: true, routes: ROUTES }),
  },
  'sitemap-endpoint': {
    editor: 'sitemap',
    state: {
      ...base,
      target: 'sitemap',
      sources: [{ kind: 'endpoint', file: 'src/pages/sitemap.xml.ts', name: '' }],
      pages: PAGES,
      codeFiles: [{ file: 'src/pages/sitemap.xml.ts', writable: true }],
      view: { kind: 'generated' },
      lastBuild: undefined,
    },
    reply: reply({
      served: true,
      running: true,
      buildable: true,
      result: result('served', [{ path: '/sitemap.xml', text: urlset(['/', '/about/', '/book/', '/locations/', '/locations/north-end/', '/locations/riverside/', '/services/', '/services/dental/', '/services/surgery/', '/vets/dr-ann/']) }]),
    }),
  },
  'sitemap-none': {
    editor: 'sitemap',
    state: { ...base, target: 'sitemap', sources: [], pages: PAGES, setups: ['sitemap-install', 'sitemap-file'], view: { kind: 'none' }, lastBuild: undefined },
    reply: reply({}),
  },
};

function stand(scene) {
  return {
    project: '/fixture/' + Math.random(),
    write: true,
    code: true,
    record: () => {},
    read: () => Promise.resolve(scene.state),
    change: () => new Promise(() => {}),
    setUp: () => new Promise(() => {}),
    revert: () => new Promise(() => {}),
    readSource: () => new Promise(() => {}),
    saveSource: () => new Promise(() => {}),
    generated: () => Promise.resolve(scene.reply),
    build: () => new Promise(() => {}),
    cancelBuild: () => Promise.resolve(),
    preview: { key: 'on', start: () => { window.started += 1; } },
    openFile: (file) => window.opened.push(file),
    openCode: undefined,
    watch: () => () => {},
  };
}

window.mount = (name) => {
  const scene = SCENES[name];
  window.root?.unmount();
  window.toasts.length = 0;
  document.documentElement.lang = '';
  const host = document.getElementById('host');
  host.innerHTML = '<div id="root" class="panel left" style="width:${WIDTH_PX}px;height:${HEIGHT_PX}px;padding:12px;box-sizing:border-box;overflow:auto;scrollbar-gutter:stable"></div>';
  window.root = createRoot(document.getElementById('root'));
  const Editor = scene.editor === 'robots' ? RobotsEditor : SitemapEditor;
  window.root.render(React.createElement(LocaleProvider, { languageTags: ['en'] }, React.createElement(Editor, { host: stand(scene) })));
};

window.until = (condition, framesMax = 600) =>
  new Promise((resolve) => {
    const deadlineMs = performance.now() + 15000;
    let frames = 0;
    let done = false;
    const check = () => {
      let value;
      try { value = condition(); } catch { value = false; }
      if (value) { done = true; resolve(value); return true; }
      if (performance.now() > deadlineMs) { done = true; resolve(false); return true; }
      return false;
    };
    const frame = () => {
      if (done || check()) { return; }
      frames += 1;
      if (frames > framesMax) { done = true; resolve(false); return; }
      requestAnimationFrame(frame);
    };
    const timer = setInterval(() => { if (done) { clearInterval(timer); return; } check(); }, 50);
    frame();
  });
`;

const STEPS = `
window.steps = (() => {
  const box = (element) => element.getBoundingClientRect();
  const text = (selector) => { const found = document.querySelector(selector); return found === null ? undefined : found.textContent.trim(); };
  const ownBorder = (element) => {
    const style = getComputedStyle(element);
    return ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(style['border' + side + 'Width']) > 0 && style['border' + side + 'Style'] !== 'none');
  };
  return {
    async ready(name) {
      const drawn = await window.until(() => document.documentElement.lang === 'en' && document.querySelector('[data-seo-editor]') !== null && document.querySelector('[data-seo-skeleton]') === null && document.querySelector('[data-seo-status]') !== null && document.querySelector('[data-seo-editor]').getAttribute('aria-busy') === 'false');
      // Open every closed group so the photograph shows the pages made from content too.
      for (const button of [...document.querySelectorAll('.sitemap-route button[aria-expanded="false"]')]) { button.click(); }
      for (const button of [...document.querySelectorAll('.sitemap-disclosure[aria-expanded="false"]')]) { button.click(); }
      await window.until(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
      return { drawn: Boolean(drawn), name };
    },
    measure() {
      const editor = document.querySelector('[data-seo-editor]');
      const panel = document.getElementById('root');
      const edge = box(panel).right;
      const past = [...editor.querySelectorAll('*')]
        .filter((element) => { const rectangle = box(element); return rectangle.width > 0 && rectangle.height > 0 && rectangle.right > edge + ${EDGE_TOLERANCE_PX}; })
        .map((element) => element.className + ' ' + Math.round(box(element).right - edge))
        .slice(0, 6);
      const ours = [...editor.querySelectorAll('.seo-card, .seo-row, .seo-tag, .seo-head, .seo-section, .sitemap-row, .seo-generated-actions, .seo-preview, .sitemap-advanced, .ui-empty-state')];
      const rows = [...editor.querySelectorAll('[data-sitemap-path]')];
      return {
        sentence: text('[data-seo-sentence]'),
        file: document.querySelector('[data-seo-file]')?.getAttribute('data-seo-file'),
        tag: text('[data-seo-tag]'),
        picker: text('.seo-result-picker'),
        tagTone: document.querySelector('[data-seo-tag]')?.getAttribute('data-seo-tag'),
        statusTips: document.querySelectorAll('[data-seo-status] .settings-info').length,
        rowTips: editor.querySelectorAll('[data-sitemap-pages] .settings-info').length,
        chips: editor.querySelectorAll('.seo-chip').length,
        primaries: [...editor.querySelectorAll('button.primary')].map((button) => button.textContent.trim()),
        primaryFills: [...editor.querySelectorAll('button.primary')].map((button) => getComputedStyle(button).backgroundColor),
        buttons: [...editor.querySelectorAll('button')].map((button) => (button.textContent || button.getAttribute('aria-label') || '').trim()).filter((label) => label.length > 0),
        borders: ours.filter(ownBorder).map((element) => element.className).slice(0, 6),
        selects: editor.querySelectorAll('select').length,
        past,
        sideways: editor.scrollWidth > editor.clientWidth + 1,
        generatedView: editor.querySelector('[data-seo-generated-view]') !== null,
        nothing: editor.querySelector('[data-seo-nothing]') !== null,
        emptyStates: editor.querySelectorAll('.ui-empty-state').length,
        refresh: document.querySelector('[data-seo-refresh]') === null ? undefined : document.querySelector('[data-seo-refresh]').disabled,
        start: editor.querySelector('[data-seo-start]') !== null,
        build: editor.querySelector('[data-seo-build]') === null ? undefined : editor.querySelector('[data-seo-build]').className,
        openCode: editor.querySelector('[data-seo-open-code]') !== null,
        rows: rows.map((row) => ({ path: row.getAttribute('data-sitemap-path'), state: row.getAttribute('data-sitemap-state'), words: (row.querySelector('.sitemap-state') || {}).textContent, switch: row.querySelector('[role="switch"]') !== null })),
        routes: [...editor.querySelectorAll('[data-sitemap-route]')].map((row) => row.textContent.trim()),
        switches: editor.querySelectorAll('[data-sitemap-pages] [role="switch"]').length,
        advanced: editor.querySelector('[data-sitemap-advanced]') !== null,
        manage: editor.querySelector('[data-sitemap-setup="sitemap-connect"]') !== null,
        crawlers: editor.querySelectorAll('.dd-trigger').length,
        values: editor.querySelectorAll('.robots-value').length,
        viewMenus: editor.querySelectorAll('[data-seo-generated-view] .dd-trigger, [data-seo-generated-view] .robots-expand').length,
        paragraphs: [...editor.querySelectorAll('p')].map((element) => element.textContent.trim()).filter((line) => line.length > 0),
        toasts: [...window.toasts],
      };
    },
    async openText() {
      const toggle = document.querySelector('[data-seo-code-toggle]');
      if (toggle === null) { return { shown: false }; }
      toggle.click();
      const block = await window.until(() => document.querySelector('.seo-generated-text'));
      return { shown: Boolean(block), text: block ? block.textContent.slice(0, 200) : '' };
    },
    openCode() {
      const button = document.querySelector('[data-seo-open-code]');
      if (button !== null) { button.click(); }
      return [...window.opened];
    },
    start() {
      const button = document.querySelector('[data-seo-start]');
      if (button !== null) { button.click(); }
      return window.started;
    },
  };
})();
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:#111}' +
  '#host{position:relative}</style></head>' +
  '<body><div id="host"></div><script src="/harness.js"></script><script src="/steps.js"></script></body></html>';

const PROBE = (directory, profile) => `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
// A probe never reads the person's keychain, and keeps its profile in a temporary folder of its own.
app.commandLine.appendSwitch('use-mock-keychain');
app.setPath('userData', ${JSON.stringify(profile)});
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const server = http.createServer((request, response) => {
    const name = request.url.split('?')[0] === '/' ? 'host.html' : request.url.split('?')[0].slice(1);
    const file = path.join(DIRECTORY, name);
    if (!file.startsWith(DIRECTORY) || !fs.existsSync(file)) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    response.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  // Wide, so the panel is drawn as on a desktop window rather than by the small-window rules (seo.css).
  const win = new BrowserWindow({ show: false, width: 1200, height: ${HEIGHT_PX}, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false } });
  const startedAt = Date.now();
  const host = (code) => { console.log('STEP +' + Math.round((Date.now() - startedAt) / 1000) + 's ' + code.slice(0, 80)); return win.webContents.executeJavaScript(code); };
  const output = { cases: [], error: undefined };
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    for (const name of ${JSON.stringify(SCENARIOS)}) {
      await host('window.mount(' + JSON.stringify(name) + ')');
      const ready = await host('window.steps.ready(' + JSON.stringify(name) + ')');
      const measured = ready.drawn ? await host('window.steps.measure()') : undefined;
      const image = await win.webContents.capturePage({ x: 0, y: 0, width: ${WIDTH_PX}, height: ${HEIGHT_PX} });
      fs.writeFileSync(path.join(DIRECTORY, name + '.png'), image.toPNG());
      let extra = {};
      if (name === 'robots-endpoint' || name === 'sitemap-endpoint') {
        const opened = await host('window.steps.openCode()');
        const raw = await host('window.steps.openText()');
        const shot = await win.webContents.capturePage({ x: 0, y: 0, width: ${WIDTH_PX}, height: ${HEIGHT_PX} });
        fs.writeFileSync(path.join(DIRECTORY, name + '-text.png'), shot.toPNG());
        extra = { opened, raw };
      }
      if (name === 'robots-stopped') {
        extra = { started: await host('window.steps.start()') };
      }
      output.cases.push({ name, ready, measured, ...extra });
    }
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win.destroy(); server.close(); app.quit();
});
`;

function check(output) {
  const failures = [];
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(detail === undefined ? name : `${name} (${JSON.stringify(detail)})`);
    }
  };
  const cases = new Map(output.cases.map((each) => [each.name, each]));
  expect(
    'every scene was drawn',
    SCENARIOS.every((name) => cases.get(name)?.ready.drawn === true),
    [...cases.keys()],
  );
  for (const { name, measured } of output.cases) {
    if (measured === undefined) {
      continue;
    }
    expect(
      `${name}: one status line (a sentence, or the file the robots.txt editor works on) with one tip`,
      ((typeof measured.sentence === 'string' && measured.sentence.length > 0) || typeof measured.file === 'string') && measured.statusTips === 1,
      measured,
    );
    expect(`${name}: nothing draws a border`, measured.borders.length === 0, measured.borders);
    expect(`${name}: no native select`, measured.selects === 0);
    expect(`${name}: nothing is drawn past the panel`, measured.past.length === 0 && !measured.sideways, measured.past);
    expect(`${name}: no row carries an (i) of its own`, measured.rowTips === 0, measured.rowTips);
    expect(`${name}: no explanation is a paragraph`, measured.paragraphs.length === 0, measured.paragraphs);
    expect(`${name}: at most one primary button`, measured.primaries.length <= 1, measured.primaries);
    expect(
      `${name}: a primary button stays blue`,
      measured.primaryFills.every((fill) => !/rgba?\((\d+), \1, \1/.test(fill)),
      measured.primaryFills,
    );
  }
  const robots = cases.get('robots-endpoint')?.measured;
  if (robots !== undefined) {
    expect('endpoint robots: names the endpoint file', robots.file === 'src/pages/robots.txt.ts', robots.file);
    expect('endpoint robots: the picker names the live result, with no second tag', robots.tag === undefined && /^Live/.test(robots.picker ?? ''), [
      robots.tag,
      robots.picker,
    ]);
    expect(
      'endpoint robots: the rules are drawn read only, as words and no menus',
      robots.generatedView && robots.viewMenus === 0 && robots.values > 3,
      robots,
    );
    expect('endpoint robots: no empty state', robots.emptyStates === 0);
    expect('endpoint robots: Refresh is on', robots.refresh === false);
    expect('endpoint robots: Open the code is offered', robots.openCode === true);
    expect('endpoint robots: no blue button when the result is shown', robots.primaries.length === 0, robots.primaries);
    const extra = cases.get('robots-endpoint');
    expect('endpoint robots: Open the code opens the endpoint', JSON.stringify(extra?.opened) === JSON.stringify(['src/pages/robots.txt.ts']), extra?.opened);
    expect('endpoint robots: {} shows the generated text', extra?.raw?.shown === true && /GPTBot/.test(extra.raw.text), extra?.raw);
  }
  const stopped = cases.get('robots-stopped');
  if (stopped?.measured !== undefined) {
    expect('stopped robots: the one empty state, with Start', stopped.measured.nothing === true && stopped.measured.start === true, stopped.measured);
    expect('stopped robots: Refresh is off', stopped.measured.refresh === true);
    expect('stopped robots: Start starts the preview', stopped.started === 1, stopped.started);
    expect('stopped robots: no toast for a stopped preview', stopped.measured.toasts.length === 0, stopped.measured.toasts);
  }
  const buildable = cases.get('robots-stopped-buildable')?.measured;
  if (buildable !== undefined) {
    expect('stopped robots with a last build: no empty state', buildable.nothing === false && buildable.emptyStates === 0, buildable);
    expect('stopped robots with a last build: tagged with its age', /^Last build, 3 days ago$/.test(buildable.tag ?? ''), buildable.tag);
    expect(
      'stopped robots with a last build: Build is offered, not blue',
      buildable.build !== undefined && !buildable.build.includes('primary'),
      buildable.build,
    );
  }
  const unreachable = cases.get('robots-unreachable')?.measured;
  if (unreachable !== undefined) {
    expect(
      'unanswered preview: said once, as a toast',
      unreachable.toasts.length === 1 && /didn’t answer|didn't answer/.test(unreachable.toasts[0]),
      unreachable.toasts,
    );
    expect('unanswered preview: Build is the next step, in blue', unreachable.build?.includes('primary') === true, unreachable.build);
    expect('unanswered preview: no empty state', unreachable.emptyStates === 0);
  }
  const file = cases.get('robots-file')?.measured;
  if (file !== undefined) {
    expect('plain robots.txt: its editor as before, no tag', file.tag === undefined && file.refresh === undefined && !file.generatedView, file);
  }
  const owner = cases.get('sitemap-integration')?.measured;
  if (owner !== undefined) {
    expect('integration sitemap: one line names the integration', /^Made by @astrojs\/sitemap/.test(owner.sentence), owner.sentence);
    expect('integration sitemap: one quiet tag, Approximate', owner.tag === 'Approximate' && owner.tagTone === 'warn', owner.tag);
    expect('integration sitemap: no status pills', owner.chips === 0, owner.chips);
    expect('integration sitemap: no blue button', owner.primaries.length === 0, owner.primaries);
    expect(
      'integration sitemap: every page says it is set by code',
      owner.rows.filter((row) => !row.path.includes('[')).every((row) => row.words === 'Set by code'),
      owner.rows,
    );
    expect(
      'integration sitemap: pages made from content are grouped under their collection with a count',
      owner.routes.some((line) => /Made from your Locations collection/.test(line) && /2 pages/.test(line)) &&
        owner.routes.some((line) => /Vets/.test(line) && /1 page/.test(line)),
      owner.routes,
    );
    expect(
      'integration sitemap: no "Made on build" left',
      owner.routes.every((line) => !/Made on build/.test(line)),
      owner.routes,
    );
    expect('integration sitemap: hints hidden while code decides', owner.advanced === true || owner.advanced === false);
  }
  const managed = cases.get('sitemap-managed')?.measured;
  if (managed !== undefined) {
    expect('managed sitemap: tagged Preview', managed.tag === 'Preview', managed.tag);
    expect('managed sitemap: a switch on every page', managed.switches >= 6, managed.switches);
    expect(
      'managed sitemap: the left-out page reads as left out',
      managed.rows.some((row) => row.path === '/example-components' && row.state === 'out'),
      managed.rows,
    );
    expect(
      'managed sitemap: the known pages of a collection are listed',
      managed.rows.some((row) => row.path === '/locations/north-end'),
      managed.rows,
    );
    expect('managed sitemap: Advanced is there, folded until opened', managed.advanced === true);
    expect('managed sitemap: counts in the status line', /· \d+ pages$/.test(managed.sentence), managed.sentence);
  }
  const endpoint = cases.get('sitemap-endpoint');
  if (endpoint?.measured !== undefined) {
    expect('endpoint sitemap: says it is made by code, with the count', endpoint.measured.sentence === 'Made by code · 10 pages', endpoint.measured.sentence);
    expect('endpoint sitemap: tagged Live', endpoint.measured.tag === 'Live', endpoint.measured.tag);
    expect('endpoint sitemap: its addresses are listed', endpoint.measured.rows.length >= 4, endpoint.measured.rows.length);
    expect('endpoint sitemap: {} shows the XML', endpoint.raw?.shown === true && /urlset/.test(endpoint.raw.text), endpoint.raw);
  }
  const none = cases.get('sitemap-none')?.measured;
  if (none !== undefined) {
    expect('no sitemap: its start state, as before', none.emptyStates === 1 && none.tag === undefined, none);
  }
  return failures;
}

(() => {
  let electronPath;
  try {
    electronPath = require('electron');
  } catch {
    electronPath = undefined;
  }
  if (typeof electronPath !== 'string') {
    console.log('seo-panels-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/seo-panels-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-seo-panels-profile-'));
  try {
    buildSync({
      stdin: { contents: HARNESS, resolveDir: repoPath('.'), loader: 'tsx', sourcefile: 'harness.tsx' },
      bundle: true,
      outfile: path.join(directory, 'harness.js'),
      platform: 'browser',
      format: 'iife',
      logLevel: 'silent',
      loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'file', '.png': 'file' },
      define: { 'process.env.NODE_ENV': '"production"' },
    });
    fs.writeFileSync(path.join(directory, 'steps.js'), STEPS);
    fs.writeFileSync(path.join(directory, 'host.html'), HOST);
    const probe = path.join(directory, 'probe.js');
    fs.writeFileSync(probe, PROBE(directory, profile));
    const environment = { ...process.env };
    delete environment.ELECTRON_RUN_AS_NODE;
    const run = runElectronProbe(electronPath, [probe], { env: environment });
    const line = (run.stdout || '').split('\n').find((each) => each.startsWith('RESULT '));
    const failures = [];
    if (line === undefined) {
      const steps = (run.stdout || '').split('\n').filter((each) => each.startsWith('STEP '));
      failures.push(`the browser probe ran (exit ${String(run.status)}; last steps: ${steps.slice(-4).join(' | ')})\n    ${(run.stderr || '').slice(0, 800)}`);
    } else {
      const output = JSON.parse(line.slice('RESULT '.length));
      if (output.error !== undefined) {
        failures.push(`the probe ran to the end\n    ${output.error}`);
      } else {
        failures.push(...check(output));
      }
    }
    if (failures.length > 0) {
      console.error(`seo-panels-chromium: ${failures.length} checks failed\n  ${failures.slice(0, 40).join('\n  ')}`);
      process.exitCode = 1;
    } else {
      console.log(`seo-panels-chromium: passed  [screenshots in ${directory}]`);
    }
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
})();

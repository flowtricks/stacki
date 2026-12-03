// Goal: the robots.txt and sitemap panels, drawn by real Chromium, show what each way of making the files
// produces, calmly: one status line with one tip, its icon, `{}` and a `⋯` of quiet tools (Refresh, Start the
// preview, Open the code); under it one pill saying what is shown (Live, Preview, Approximate, Built result with
// its age, Last build) that also switches versions, and one build button whose words follow the state (Build to
// see the exact result, Building…, Rebuild; blue only when it is the next step, and when a build is out of date).
// The sitemap's page list is the main thing: a summary line of counts that filter it, rows named as the Pages
// panel names them with the icon of their kind (page, homepage, folder, content, address added by hand), a mark
// only where a row differs (built on each visit, not in the sitemap, set by code once in the heading), content
// groups folded, a big site drawn a step at a time, and the one empty state only when nothing can be shown.
// Nothing draws a border, no native select appears, nothing leaves the panel, and failures are toasts.
//
//   node test/renderer/sitemap/seoPanelsChromium.test.js
//
// Method: under the Electron binary (only Chromium lays out and paints), a harness bundles the real RobotsEditor
// and SitemapEditor with the app's styles inside the real LocaleProvider, each given a stand-in SeoHost whose
// replies are fixtures written here: an endpoint-made robots.txt the preview serves, a stopped preview with and
// without a build to offer, a preview that does not answer, a plain robots.txt, a sitemap made by
// @astrojs/sitemap as the owner's site has it (its filter is code, its address set by code), the same site set
// up to choose pages here (with the Pages panel's scan: titles, a page built on each visit, an address added by
// hand), a sitemap an endpoint makes, one that lists 500 addresses, one that lists none, and no sitemap at all.
// One scene walks a build: building, built, out of date once the project changes, rebuilt, and a build that fails.
// Each is drawn at 340px in a hidden window with a temporary profile, measured, and photographed into
// node_modules/.stacki-test/seo-panels-chromium/. Every wait is for a condition, bounded by frames and by the clock.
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
  'sitemap-list',
  'sitemap-endpoint',
  'sitemap-big',
  'sitemap-empty',
  'sitemap-none',
  'sitemap-build-fails',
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
window.selected = [];
window.revision = 0;
window.watchers = new Set();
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
const scanPage = (name, title, rendering = 'static') => ({ path: '/vets/src/pages/' + name, name, route: '', title, rendering });
const SCAN = [
  scanPage('index.astro', undefined),
  scanPage('about.astro', 'About us'),
  scanPage('book.astro', 'Book a visit', 'server'),
  scanPage('example-components.astro', undefined),
  scanPage('locations/index.astro', 'Locations'),
  scanPage('locations/[clinic].astro', undefined),
  scanPage('services/index.astro', 'Services'),
  scanPage('services/[service].astro', undefined),
  scanPage('vets/[slug].astro', undefined),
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
  hiding: { file: undefined, list: undefined, readers: [] },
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
    state: { ...base, target: 'robots', sources: [ENDPOINT], codeFiles: [{ file: 'src/pages/robots.txt.ts', writable: true }], view: { kind: 'generated', text: undefined, from: 'none', readOnly: 'route-code' }, sitemap: { kind: 'none' } },
    reply: reply({ served: true, running: true, buildable: true, result: result('served', [{ path: '/robots.txt', text: ROBOTS_TEXT }]), lastBuild: result('last-build', [{ path: '/robots.txt', text: 'User-agent: *\\nAllow: /\\n' }], { madeAtMs: Date.now() - 2 * 3600 * 1000 }) }),
  },
  'robots-stopped': {
    editor: 'robots',
    state: { ...base, target: 'robots', sources: [ENDPOINT], codeFiles: [{ file: 'src/pages/robots.txt.ts', writable: true }], view: { kind: 'generated', text: undefined, from: 'none', readOnly: 'route-code' }, sitemap: { kind: 'none' } },
    reply: reply({ served: true, running: false, buildable: false, problem: 'stopped' }),
  },
  'robots-stopped-buildable': {
    editor: 'robots',
    state: { ...base, target: 'robots', sources: [ENDPOINT], codeFiles: [{ file: 'src/pages/robots.txt.ts', writable: true }], view: { kind: 'generated', text: undefined, from: 'none', readOnly: 'route-code' }, sitemap: { kind: 'none' } },
    reply: reply({ served: true, running: false, buildable: true, problem: 'stopped', lastBuild: result('last-build', [{ path: '/robots.txt', text: ROBOTS_TEXT }], { madeAtMs: Date.now() - 3 * 86400 * 1000 }) }),
  },
  'robots-unreachable': {
    editor: 'robots',
    state: { ...base, target: 'robots', sources: [ENDPOINT], codeFiles: [{ file: 'src/pages/robots.txt.ts', writable: true }], view: { kind: 'generated', text: undefined, from: 'none', readOnly: 'route-code' }, sitemap: { kind: 'none' } },
    reply: reply({ served: true, running: true, buildable: true, problem: 'unreachable' }),
  },
  'robots-file': {
    editor: 'robots',
    state: { ...base, target: 'robots', sources: [{ kind: 'public-file', file: 'public/robots.txt', name: '' }], codeFiles: [{ file: 'public/robots.txt', writable: true }], view: { kind: 'file', file: 'public/robots.txt', text: ROBOTS_TEXT, editing: 'plain', line: undefined }, sitemap: { kind: 'none' } },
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
      view: integration({
        exclude: 'ready',
        rules: ['/example-components'],
        hiding: { file: 'src/sitemap.settings.json', list: undefined, readers: [] },
        extra: 'settings',
        extraUrls: ['https://vets.example/press-kit.pdf'],
        accuracy: 'exact',
        preview: previewRows((path) => (path === '/example-components/' ? 'out' : 'in')).concat([{ url: 'https://vets.example/press-kit.pdf', path: '/press-kit.pdf', state: 'in', from: 'extra' }]),
      }),
      lastBuild: undefined,
    },
    reply: reply({ buildable: true, running: true, routes: ROUTES }),
  },
  // The owner's starter: the filter reads NOINDEX_ROUTES in src/consts.ts, which BaseHead also reads.
  'sitemap-list': {
    editor: 'sitemap',
    plan: { file: 'src/consts.ts', before: 'export const NOINDEX_ROUTES = ["/404"];\\n', after: 'export const NOINDEX_ROUTES = ["/404", "/about"];\\n' },
    state: {
      ...base,
      target: 'sitemap',
      sources: [SITEMAP_INTEGRATION],
      pages: PAGES,
      codeFiles: [{ file: 'astro.config.mjs', writable: true }, { file: 'src/consts.ts', writable: true }],
      view: integration({
        exclude: 'list',
        rules: ['/404', '/example-components'],
        hiding: { file: 'src/consts.ts', list: 'NOINDEX_ROUTES', readers: ['src/layouts/BaseHead.astro'] },
        extra: 'settings',
        custom: ['filter'],
        preview: previewRows((path) => (path === '/example-components/' ? 'out' : 'in')),
      }),
      lastBuild: undefined,
    },
    reply: reply({ buildable: true, routes: ROUTES }),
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
  'sitemap-big': {
    editor: 'sitemap',
    state: { ...base, target: 'sitemap', sources: [{ kind: 'endpoint', file: 'src/pages/sitemap.xml.ts', name: '' }], codeFiles: [{ file: 'src/pages/sitemap.xml.ts', writable: true }], view: { kind: 'generated' }, lastBuild: undefined },
    reply: reply({ served: true, running: true, result: result('served', [{ path: '/sitemap.xml', text: urlset(Array.from({ length: 500 }, (_, index) => '/item-' + index + '/')) }]) }),
  },
  'sitemap-empty': {
    editor: 'sitemap',
    state: { ...base, target: 'sitemap', sources: [{ kind: 'endpoint', file: 'src/pages/sitemap.xml.ts', name: '' }], codeFiles: [{ file: 'src/pages/sitemap.xml.ts', writable: true }], view: { kind: 'generated' }, lastBuild: undefined },
    reply: reply({ served: true, running: true, result: result('served', [{ path: '/sitemap.xml', text: urlset([]) }]) }),
  },
  'sitemap-build-fails': {
    editor: 'sitemap',
    failBuild: true,
    state: { ...base, target: 'sitemap', sources: [SITEMAP_INTEGRATION], pages: PAGES, codeFiles: [{ file: 'astro.config.mjs', writable: true }], view: integration({}), lastBuild: undefined },
    reply: reply({ buildable: true, routes: ROUTES }),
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
    read: () => Promise.resolve({ ...scene.state, revision: String(window.revision).padStart(64, '0') }),
    // A dry run answers what it would write, for Review changes; a write is never answered (nothing is written here).
    change: (request) =>
      request.dryRun && scene.plan !== undefined
        ? Promise.resolve({ ok: true, value: { state: { ...scene.state, revision: String(window.revision).padStart(64, '0') }, undo: undefined, planned: scene.plan } })
        : new Promise(() => {}),
    setUp: () => new Promise(() => {}),
    revert: () => new Promise(() => {}),
    readSource: () => new Promise(() => {}),
    saveSource: () => new Promise(() => {}),
    generated: () => Promise.resolve(scene.reply),
    build: () =>
      new Promise((resolve, reject) => {
        window.builds = (window.builds || 0) + 1;
        window.finishBuild = () => (scene.failBuild ? reject(new Error('stand-in build failed')) : resolve({ ...scene.reply, result: result('built', [{ path: '/sitemap-0.xml', text: urlset(['/', '/about/', '/locations/north-end/', '/old-page/']) }]) }));
      }),
    cancelBuild: () => Promise.resolve(),
    preview: { key: 'on', start: () => { window.started += 1; } },
    openFile: (file) => window.opened.push(file),
    openCode: undefined,
    watch: (changed) => { window.watchers.add(changed); return () => window.watchers.delete(changed); },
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
  const pages = { scan: SCAN, open: (page) => window.selected.push(page.name) };
  window.root.render(React.createElement(LocaleProvider, { languageTags: ['en'] }, React.createElement(Editor, scene.editor === 'robots' ? { host: stand(scene) } : { host: stand(scene), pages })));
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
      // The generated read starts in an effect after the first frame: wait until the editor has been idle and
      // unchanged for six drawn frames in a row (at most 600 frames), so a read that began and finished is over and
      // one about to begin has begun. It waits on the editor itself, not a guessed pause.
      const steady = await new Promise((resolve) => {
        let last;
        let same = 0;
        let frames = 0;
        const frame = () => {
          const editor = document.querySelector('[data-seo-editor]');
          const now = editor === null ? undefined : editor.getAttribute('aria-busy') + editor.innerHTML;
          if (editor !== null && editor.getAttribute('aria-busy') === 'false' && now === last) { same += 1; } else { same = 0; }
          last = now;
          frames += 1;
          if (same >= 6) { resolve(true); return; }
          if (frames > 600) { resolve(false); return; }
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
      window.foldedAtStart = document.querySelectorAll('.sitemap-route button[aria-expanded="false"]').length;
      // Open every closed group so the photograph shows the pages made from content too.
      for (const button of [...document.querySelectorAll('.sitemap-route button[aria-expanded="false"]')]) { button.click(); }
      for (const button of [...document.querySelectorAll('.sitemap-disclosure[aria-expanded="false"]')]) { button.click(); }
      await window.until(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
      return { drawn: Boolean(drawn) && steady, name };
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
        file: document.querySelector('[data-file-chip]')?.getAttribute('data-file-chip'),
        tag: text('[data-seo-tag]'),
        tagKind: document.querySelector('[data-seo-tag]')?.getAttribute('data-seo-tag'),
        switchable: document.querySelector('[data-seo-tag][aria-haspopup="menu"]') !== null,
        stale: document.querySelector('[data-seo-stale]') !== null,
        buildWords: text('[data-seo-build]'),
        buildKind: document.querySelector('[data-seo-build]')?.getAttribute('data-seo-build'),
        menu: document.querySelector('[data-seo-menu]') !== null,
        chips: [...editor.querySelectorAll('[data-sitemap-chip]')].map((chip) => chip.getAttribute('data-sitemap-chip') + ':' + chip.textContent.trim()),
        icons: Object.fromEntries([...editor.querySelectorAll('[data-sitemap-path], [data-sitemap-route]')].map((row) => [row.getAttribute('data-sitemap-path') || row.getAttribute('data-sitemap-route'), row.querySelector('[data-sitemap-icon]')?.getAttribute('data-sitemap-icon')])),
        titles: Object.fromEntries([...editor.querySelectorAll('[data-sitemap-path]')].map((row) => [row.getAttribute('data-sitemap-path'), row.querySelector('[data-sitemap-title]')?.getAttribute('data-sitemap-title')])),
        marks: Object.fromEntries([...editor.querySelectorAll('[data-sitemap-path]')].map((row) => [row.getAttribute('data-sitemap-path'), [...row.querySelectorAll('[data-sitemap-mark]')].map((mark) => mark.getAttribute('data-sitemap-mark'))])),
        sectionNote: text('[data-seo-section-note]'),
        drawnRows: editor.querySelectorAll('[data-sitemap-pages] .sitemap-row').length,
        showMore: editor.querySelector('[data-sitemap-more]') !== null,
        foldedAtStart: window.foldedAtStart,
        pagesEmpty: editor.querySelector('[data-sitemap-pages-empty]') !== null,
        statusTips: document.querySelectorAll('[data-seo-status] .settings-info').length,
        rowTips: editor.querySelectorAll('[data-sitemap-pages] .settings-info').length,
        seoChips: editor.querySelectorAll('.seo-chip').length,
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
        rows: rows.map((row) => ({ path: row.getAttribute('data-sitemap-path'), state: row.getAttribute('data-sitemap-state'), choose: row.querySelector('[data-sitemap-action="leave-out"], [data-sitemap-action="list"]') !== null })),
        routes: [...editor.querySelectorAll('[data-sitemap-route]')].map((row) => row.textContent.trim()),
        chooseActions: editor.querySelectorAll('[data-sitemap-pages] [data-sitemap-action="leave-out"], [data-sitemap-pages] [data-sitemap-action="list"]').length,
        advanced: editor.querySelector('[data-sitemap-advanced]') !== null,
        choosePages: editor.querySelector('[data-sitemap-setup="sitemap-connect"]') !== null,
        crawlers: editor.querySelectorAll('.dd-trigger').length,
        values: editor.querySelectorAll('.robots-value').length,
        viewMenus: editor.querySelectorAll('[data-seo-generated-view] .dd-trigger, [data-seo-generated-view] .robots-expand').length,
        paragraphs: [...editor.querySelectorAll('p')].map((element) => element.textContent.trim()).filter((line) => line.length > 0),
        toasts: [...window.toasts],
        folders: [...editor.querySelectorAll('[data-sitemap-folder]')].map((row) => ({ path: row.getAttribute('data-sitemap-folder'), index: row.getAttribute('data-sitemap-index'), icon: row.querySelector('[data-sitemap-icon]')?.getAttribute('data-sitemap-icon'), count: row.querySelector('[data-sitemap-count]')?.textContent.trim() })),
        hiddenWords: [...editor.querySelectorAll('[data-sitemap-mark="hidden"]')].map((mark) => mark.textContent.trim()),
        hideActions: [...editor.querySelectorAll('[data-sitemap-pages] [data-sitemap-path] [data-sitemap-action="leave-out"], [data-sitemap-pages] [data-sitemap-path] [data-sitemap-action="list"]')].map((button) => button.closest('[data-sitemap-path]').getAttribute('data-sitemap-path') + ':' + (button.disabled ? 'off' : 'on')),
        openAsCode: editor.querySelector('[data-sitemap-open-code]') !== null,
        viewFile: document.querySelector('[data-sitemap-view-file]') !== null,
        addPicker: editor.querySelector('[data-sitemap-add] ~ .sitemap-add-pick .dd-trigger, .sitemap-add-pick .dd-trigger') !== null,
      };
    },
    async hideAbout() {
      document.querySelector('[data-sitemap-path="/about"] [data-sitemap-action="leave-out"]')?.click();
      const dialog = await window.until(() => document.querySelector('[data-sitemap-review]'));
      const files = dialog ? dialog.getAttribute('data-sitemap-review') : undefined;
      const added = dialog ? [...dialog.querySelectorAll('.source-lines-added')].map((block) => block.textContent).join('\\n') : '';
      [...document.querySelectorAll('.modal-footer button')].find((button) => button.textContent.trim() === 'Cancel')?.click();
      await window.until(() => document.querySelector('[data-sitemap-review]') === null);
      return { files, added, closed: document.querySelector('[data-sitemap-review]') === null };
    },
    async viewFile() {
      const toggle = document.querySelector('[data-sitemap-view-file]');
      if (toggle === null) { return { shown: false }; }
      toggle.click();
      const view = await window.until(() => document.querySelector('[data-file-view], [data-file-view-empty]'));
      const found = {
        shown: Boolean(view),
        file: document.querySelector('[data-file-view]')?.getAttribute('data-file-view'),
        text: document.querySelector('[data-file-view-text]')?.textContent ?? '',
        size: document.querySelector('[data-file-view-size]')?.textContent.trim(),
        empty: document.querySelector('[data-file-view-empty]')?.getAttribute('data-file-view-empty'),
        build: document.querySelector('[data-file-view-build]') !== null,
        gutter: (() => { const box = document.querySelector('.seo-file-view-scroll'); return box === null ? undefined : getComputedStyle(box).scrollbarGutter; })(),
        copy: document.querySelector('[data-file-view-copy]') !== null,
      };
      document.querySelector('[data-sitemap-view-file]')?.click();
      await window.until(() => document.querySelector('[data-file-view], [data-file-view-empty]') === null);
      return found;
    },
    async openText() {
      const toggle = document.querySelector('[data-seo-code-toggle]');
      if (toggle === null) { return { shown: false }; }
      toggle.click();
      const block = await window.until(() => document.querySelector('.seo-generated-text'));
      return { shown: Boolean(block), text: block ? block.textContent.slice(0, 200) : '' };
    },
    async menuItem(label) {
      document.querySelector('[data-seo-menu]')?.click();
      const item = await window.until(() => [...document.querySelectorAll('[role="menuitem"]')].find((each) => each.textContent.includes(label)));
      if (item) { item.click(); }
      return Boolean(item);
    },
    async refreshOff() {
      document.querySelector('[data-seo-menu]')?.click();
      const item = await window.until(() => [...document.querySelectorAll('[role="menuitem"]')].find((each) => each.textContent.includes('Refresh')));
      const off = item ? item.disabled === true || item.getAttribute('aria-disabled') === 'true' : undefined;
      document.querySelector('[data-seo-menu]')?.click();
      await window.until(() => document.querySelector('[role="menuitem"]') === null);
      return off;
    },
    async openCode() {
      await this.menuItem('Open the code');
      return [...window.opened];
    },
    async chip(name) {
      document.querySelector('[data-sitemap-chip="' + name + '"]')?.click();
      await window.until(() => document.querySelector('[data-sitemap-chip="' + name + '"][aria-pressed="true"]'));
      const shown = [...document.querySelectorAll('[data-sitemap-pages] [data-sitemap-path], [data-sitemap-pages] [data-sitemap-route]')].map((row) => row.getAttribute('data-sitemap-path') || row.getAttribute('data-sitemap-route'));
      document.querySelector('[data-sitemap-chip="all"]')?.click();
      return shown;
    },
    async names() {
      document.querySelector('[data-sitemap-names]')?.click();
      await window.until(() => document.querySelector('[data-sitemap-names][aria-pressed="true"]'));
      const titled = document.querySelectorAll('[data-sitemap-pages] [data-sitemap-title]').length;
      document.querySelector('[data-sitemap-names]')?.click();
      await window.until(() => document.querySelector('[data-sitemap-names][aria-pressed="false"]'));
      return { titledWithPaths: titled, titledAgain: document.querySelectorAll('[data-sitemap-pages] [data-sitemap-title]').length };
    },
    openPage() {
      const row = document.querySelector('[data-sitemap-path="/book"] [data-sitemap-action="open"]');
      if (row !== null) { row.click(); }
      return [...window.selected];
    },
    async buildFlow() {
      const build = () => document.querySelector('[data-seo-build]');
      const snap = () => ({ words: build()?.textContent.trim(), kind: build()?.getAttribute('data-seo-build'), primary: build()?.classList.contains('primary') === true, disabled: build()?.disabled === true, tag: document.querySelector('[data-seo-tag]')?.textContent.trim(), stale: document.querySelector('[data-seo-stale]') !== null, rows: document.querySelectorAll('[data-sitemap-pages] .sitemap-row').length });
      const steps = { idle: snap() };
      build()?.click();
      await window.until(() => build()?.getAttribute('data-seo-build') === 'building');
      steps.building = snap();
      window.finishBuild();
      await window.until(() => build()?.getAttribute('data-seo-build') !== 'building');
      await window.until(() => document.querySelector('[data-seo-tag="built"]') || document.querySelector('[data-seo-build="build"]'));
      steps.after = snap();
      steps.toasts = [...window.toasts];
      steps.oldPage = document.querySelector('[data-sitemap-path="/old-page"] [data-sitemap-mark]')?.getAttribute('data-sitemap-mark');
      if (steps.after.kind === 'rebuild') {
        window.revision += 1;
        for (const each of window.watchers) { each(); }
        await window.until(() => document.querySelector('[data-seo-stale]'));
        steps.stale = snap();
        build()?.click();
        await window.until(() => build()?.getAttribute('data-seo-build') === 'building');
        window.finishBuild();
        await window.until(() => build()?.getAttribute('data-seo-build') === 'rebuild' && document.querySelector('[data-seo-stale]') === null);
        steps.rebuilt = snap();
      }
      return steps;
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
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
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
      const image = await capturePageRetrying(win.webContents, { x: 0, y: 0, width: ${WIDTH_PX}, height: ${HEIGHT_PX} });
      fs.writeFileSync(path.join(DIRECTORY, name + '.png'), image.toPNG());
      let extra = {};
      if (name === 'sitemap-integration' || name === 'sitemap-build-fails') {
        const before = name === 'sitemap-integration' ? await host('window.steps.viewFile()') : undefined;
        extra = { flow: await host('window.steps.buildFlow()'), fileBefore: before };
        if (name === 'sitemap-integration') {
          extra = { ...extra, fileAfter: await host('window.steps.viewFile()') };
        }
        const shot = await capturePageRetrying(win.webContents, { x: 0, y: 0, width: ${WIDTH_PX}, height: ${HEIGHT_PX} });
        fs.writeFileSync(path.join(DIRECTORY, name + '-after-build.png'), shot.toPNG());
      }
      if (name === 'sitemap-managed') {
        extra = { content: await host('window.steps.chip("content")'), out: await host('window.steps.chip("out")'), server: await host('window.steps.chip("server")'), handAdded: await host('window.steps.chip("extra")'), names: await host('window.steps.names()'), selected: await host('window.steps.openPage()') };
      }
      if (name === 'sitemap-list') {
        extra = { hide: await host('window.steps.hideAbout()') };
      }
      if (name === 'robots-endpoint' || name === 'sitemap-endpoint') {
        const opened = await host('window.steps.openCode()');
        const raw = name === 'sitemap-endpoint' ? await host('window.steps.viewFile()') : await host('window.steps.openText()');
        const shot = await capturePageRetrying(win.webContents, { x: 0, y: 0, width: ${WIDTH_PX}, height: ${HEIGHT_PX} });
        fs.writeFileSync(path.join(DIRECTORY, name + '-text.png'), shot.toPNG());
        extra = { opened, raw };
      }
      if (name === 'robots-endpoint') {
        extra = { ...extra, refreshOff: await host('window.steps.refreshOff()') };
      }
      if (name === 'robots-stopped') {
        extra = { refreshOff: await host('window.steps.refreshOff()'), started: await host('window.steps.start()') };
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
    expect('endpoint robots: the pill says Live and switches to the last build', robots.tag === 'Live' && robots.switchable === true, [
      robots.tag,
      robots.switchable,
    ]);
    expect(
      'endpoint robots: the rules are drawn read only, as words and no menus',
      robots.generatedView && robots.viewMenus === 0 && robots.values > 3,
      robots,
    );
    expect('endpoint robots: no empty state', robots.emptyStates === 0);
    expect('endpoint robots: Refresh is on', cases.get('robots-endpoint')?.refreshOff === false, cases.get('robots-endpoint')?.refreshOff);
    expect('endpoint robots: the quiet tools are one menu', robots.menu === true);
    expect('endpoint robots: no blue button when the result is shown', robots.primaries.length === 0, robots.primaries);
    const extra = cases.get('robots-endpoint');
    expect('endpoint robots: Open the code opens the endpoint', JSON.stringify(extra?.opened) === JSON.stringify(['src/pages/robots.txt.ts']), extra?.opened);
    expect('endpoint robots: {} shows the generated text', extra?.raw?.shown === true && /GPTBot/.test(extra.raw.text), extra?.raw);
  }
  const stopped = cases.get('robots-stopped');
  if (stopped?.measured !== undefined) {
    expect('stopped robots: the one empty state, with Start', stopped.measured.nothing === true && stopped.measured.start === true, stopped.measured);
    expect('stopped robots: Refresh is off', stopped.refreshOff === true, stopped.refreshOff);
    expect('stopped robots: Start starts the preview', stopped.started === 1, stopped.started);
    expect('stopped robots: no toast for a stopped preview', stopped.measured.toasts.length === 0, stopped.measured.toasts);
  }
  const buildable = cases.get('robots-stopped-buildable')?.measured;
  if (buildable !== undefined) {
    expect('stopped robots with a last build: no empty state', buildable.nothing === false && buildable.emptyStates === 0, buildable);
    expect('stopped robots with a last build: tagged with its age', /^Last build, 3 days ago$/.test(buildable.tag ?? ''), buildable.tag);
    expect(
      'stopped robots with a last build: Build is offered, not blue',
      buildable.build !== undefined && !buildable.build.includes('primary') && buildable.buildWords === 'Build to see the exact result',
      [buildable.build, buildable.buildWords],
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
    expect('plain robots.txt: its editor as before, no pill, no menu', file.tag === undefined && file.menu === false && !file.generatedView, file);
  }
  const owner = cases.get('sitemap-integration')?.measured;
  if (owner !== undefined) {
    expect('integration sitemap: one line names the integration', /^Made by @astrojs\/sitemap/.test(owner.sentence), owner.sentence);
    expect('integration sitemap: one pill, Approximate', owner.tag === 'Approximate' && owner.tagKind === 'approximate', owner.tag);
    expect('integration sitemap: no status chips', owner.seoChips === 0, owner.seoChips);
    expect(
      'integration sitemap: the one blue button builds to see the exact result',
      owner.primaries.length === 1 && owner.buildWords === 'Build to see the exact result',
      [owner.primaries, owner.buildWords],
    );
    expect('integration sitemap: "Set by code" is said once, by the heading', owner.sectionNote === 'Set by code', owner.sectionNote);
    expect(
      'integration sitemap: no row says "Set by code" again',
      Object.values(owner.marks).every((marks) => !marks.includes('seo.sitemap.state.code')),
      owner.marks,
    );
    expect(
      'integration sitemap: pages made from content are grouped under their collection with a count',
      owner.routes.some((line) => /Locations \(from content\)/.test(line) && /2 pages/.test(line)) &&
        owner.routes.some((line) => /Vets/.test(line) && /1 page/.test(line)),
      owner.routes,
    );
    expect('integration sitemap: content groups start folded', owner.foldedAtStart >= 1, owner.foldedAtStart);
    expect(
      'integration sitemap: each row leads with its kind’s icon',
      owner.icons['/'] === 'home' && owner.icons['/about'] === 'page' && owner.icons['/locations/[clinic]'] === 'content',
      owner.icons,
    );
    expect(
      'integration sitemap: rows are named as the Pages panel names them',
      owner.titles['/about'] === 'About us' && owner.titles['/'] === 'Home',
      owner.titles,
    );
    expect('integration sitemap: a page built on each visit is marked', owner.marks['/book']?.includes('server') === true, owner.marks);
    expect(
      'integration sitemap: a page the scan does not title falls back to its file’s name',
      owner.titles['/example-components'] === 'example-components',
      owner.titles,
    );
    expect(
      'integration sitemap: no "Made on build" left',
      owner.routes.every((line) => !/Made on build/.test(line)),
      owner.routes,
    );
    expect('integration sitemap: hints hidden while code decides', owner.advanced === true || owner.advanced === false);
    expect(
      'integration sitemap: code decides, so every hide is off with its reason, and Open as code is offered',
      owner.openAsCode && owner.hideActions.length > 0 && owner.hideActions.every((each) => each.endsWith(':off')),
      [owner.openAsCode, owner.hideActions],
    );
    expect(
      'integration sitemap: a folder with its own page is one row, the page, never /services/services',
      owner.folders.some((folder) => folder.path === '/services' && folder.index === '/services' && folder.icon === 'folder-page') &&
        !owner.rows.some((row) => row.path === '/services' || row.path === '/locations'),
      [owner.folders, owner.rows.map((row) => row.path)],
    );
    expect('integration sitemap: View file is in the header', owner.viewFile === true);
  }
  const ownerFiles = cases.get('sitemap-integration');
  if (ownerFiles?.fileBefore !== undefined) {
    expect(
      'View file before a build: Build is offered, no file made up',
      ownerFiles.fileBefore.empty === 'build' && ownerFiles.fileBefore.build,
      ownerFiles.fileBefore,
    );
    expect(
      'View file after the build: the built file exactly, updated',
      ownerFiles.fileAfter?.file === '/sitemap-0.xml' && ownerFiles.fileAfter.text.includes('<loc>https://vets.example/old-page/</loc>'),
      ownerFiles.fileAfter,
    );
  }
  const list = cases.get('sitemap-list');
  if (list?.measured !== undefined) {
    const measured = list.measured;
    expect(
      'list sitemap: the hidden page says "Hidden"',
      measured.hiddenWords.includes('Hidden') && measured.marks['/example-components']?.includes('hidden'),
      measured.marks,
    );
    expect('list sitemap: the filter chip reads Hidden (1)', measured.chips.includes('out:Hidden (1)'), measured.chips);
    expect(
      'list sitemap: pages can be hidden and shown',
      measured.hideActions.includes('/about:on') && measured.hideActions.includes('/example-components:on'),
      measured.hideActions,
    );
    expect('list sitemap: still approximate until a build', measured.tag === 'Approximate', measured.tag);
    expect('list sitemap: Other addresses offers a picker of pages it leaves out', measured.addPicker === true, measured.addPicker);
    expect(
      'list sitemap: hiding a page opens Review changes with the one file and the one entry',
      list.hide?.files === 'src/consts.ts' && /"\/about"/.test(list.hide.added) && list.hide.closed,
      list.hide,
    );
    expect('list sitemap: no toast', measured.toasts.length === 0, measured.toasts);
  }
  const flow = cases.get('sitemap-integration')?.flow;
  if (flow !== undefined) {
    expect(
      'build: before, blue "Build to see the exact result"',
      flow.idle.kind === 'build' && flow.idle.primary && flow.idle.words === 'Build to see the exact result',
      flow.idle,
    );
    expect(
      'build: while it runs, "Building…", off, the list kept',
      flow.building.kind === 'building' && flow.building.disabled && flow.building.words === 'Building…' && flow.building.rows > 0,
      flow.building,
    );
    expect(
      'build: after, "Rebuild" in plain, the pill "Built result · just now"',
      flow.after.kind === 'rebuild' && !flow.after.primary && flow.after.tag === 'Built result · just now',
      flow.after,
    );
    expect('build: an address no page makes is marked', flow.oldPage === 'seo.sitemap.mark.resultOnly', flow.oldPage);
    expect(
      'build: out of date once the project changes, and Rebuild turns blue',
      flow.stale?.stale === true && flow.stale.primary === true && flow.stale.tag === 'Built result · just now',
      flow.stale,
    );
    expect('build: rebuilt, current again', flow.rebuilt?.stale === false && flow.rebuilt.kind === 'rebuild' && !flow.rebuilt.primary, flow.rebuilt);
  }
  const failed = cases.get('sitemap-build-fails')?.flow;
  if (failed !== undefined) {
    expect('failed build: said once, as a toast', failed.toasts.filter((toast) => /couldn.t be built/.test(toast)).length === 1, failed.toasts);
    expect('failed build: the button goes back to where it was', failed.after.kind === 'build' && failed.after.primary && !failed.after.disabled, failed.after);
  }
  const managed = cases.get('sitemap-managed')?.measured;
  if (managed !== undefined) {
    expect('managed sitemap: tagged Preview', managed.tag === 'Preview', managed.tag);
    expect('managed sitemap: every page can be left out or listed again', managed.chooseActions >= 6, managed.chooseActions);
    expect(
      'managed sitemap: the hidden page is dimmed with its "Hidden" mark',
      managed.rows.some((row) => row.path === '/example-components' && row.state === 'out') &&
        managed.marks['/example-components']?.includes('hidden') === true,
      [managed.rows, managed.marks],
    );
    expect('managed sitemap: an address added by hand leads with the link icon', managed.icons['/press-kit.pdf'] === 'link', managed.icons);
    expect(
      'managed sitemap: the summary counts every kind',
      JSON.stringify(managed.chips) ===
        JSON.stringify(['all:12 pages', 'content:5 from content', 'server:1 built on each visit', 'out:Hidden (1)', 'extra:1 added by hand']),
      managed.chips,
    );
    expect('managed sitemap: no "Set by code" anywhere', managed.sectionNote === undefined, managed.sectionNote);
    expect(
      'managed sitemap: the known pages of a collection are listed',
      managed.rows.some((row) => row.path === '/locations/north-end'),
      managed.rows,
    );
    expect('managed sitemap: Advanced is there, folded until opened', managed.advanced === true);
    expect('managed sitemap: counts in the status line', /· \d+ pages$/.test(managed.sentence), managed.sentence);
  }
  const chips = cases.get('sitemap-managed');
  if (chips?.content !== undefined) {
    expect(
      'chips: From content keeps the collections and nothing else',
      chips.content.filter((path) => path.includes('[')).length === 3 && !chips.content.includes('/about'),
      chips.content,
    );
    expect('chips: Left out keeps the left-out page', JSON.stringify(chips.out) === JSON.stringify(['/example-components']), chips.out);
    expect('chips: Built on each visit keeps that page', JSON.stringify(chips.server) === JSON.stringify(['/book']), chips.server);
    expect('chips: Added by hand keeps the address', JSON.stringify(chips.handAdded) === JSON.stringify(['/press-kit.pdf']), chips.handAdded);
    expect('names: Paths shows addresses only, and back', chips.names.titledWithPaths === 0 && chips.names.titledAgain > 0, chips.names);
    expect('open page: shows it in the Pages panel', JSON.stringify(chips.selected) === JSON.stringify(['book.astro']), chips.selected);
  }
  const big = cases.get('sitemap-big')?.measured;
  if (big !== undefined) {
    expect('500 addresses: drawn a step at a time, with Show more', big.drawnRows <= 201 && big.showMore === true, [big.drawnRows, big.showMore]);
    expect('500 addresses: the summary counts them all', big.chips[0] === 'all:500 pages', big.chips);
  }
  const empty = cases.get('sitemap-empty')?.measured;
  if (empty !== undefined) {
    expect('empty sitemap: its own empty state, no list', empty.pagesEmpty === true && empty.drawnRows === 0, empty);
  }
  const endpoint = cases.get('sitemap-endpoint');
  if (endpoint?.measured !== undefined) {
    expect('endpoint sitemap: says it is made by code, with the count', endpoint.measured.sentence === 'Made by code · 10 pages', endpoint.measured.sentence);
    expect('endpoint sitemap: tagged Live', endpoint.measured.tag === 'Live', endpoint.measured.tag);
    expect('endpoint sitemap: Open the code opens the endpoint', endpoint.opened?.at(-1) === 'src/pages/sitemap.xml.ts', endpoint.opened);
    expect('endpoint sitemap: its addresses are listed', endpoint.measured.rows.length >= 4, endpoint.measured.rows.length);
    expect(
      'endpoint sitemap: View file shows the XML exactly as served, with its size and Copy',
      endpoint.raw?.shown === true &&
        endpoint.raw.file === '/sitemap.xml' &&
        endpoint.raw.text.startsWith('<?xml version="1.0" encoding="UTF-8"?><urlset') &&
        endpoint.raw.copy &&
        /\d/.test(endpoint.raw.size ?? ''),
      endpoint.raw,
    );
    expect('endpoint sitemap: the file scrolls with a stable gutter', endpoint.raw?.gutter === 'stable', endpoint.raw?.gutter);
    expect(
      'endpoint sitemap: its rows cannot be hidden here, and Open as code is beside the heading',
      endpoint.measured.openAsCode && endpoint.measured.hideActions.every((each) => each.endsWith(':off')),
      endpoint.measured.hideActions,
    );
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

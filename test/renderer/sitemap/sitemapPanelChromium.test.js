// Goal: the redesigned Sitemap panel, drawn by real Chromium, is calm and honest at the right panel's widths (322px,
// its minimum, 340px and 380px). It shows a page list, a count or a file only from a real sitemap: with no build it
// is one empty card with a blue "Build sitemap"; while the first build runs the card keeps its words and a busy
// button; once built the header says "Up to date" with a blue Rebuild, "Out of date" once the project changes, and a
// failed build is one toast with its words in a warning mark's tip. Hosted Studio, which cannot build, says building
// is in Desktop. The list is a flat tree on the panel's background (tabs with counts, a search by name or path that
// says when nothing matches, rows whose icon and name share a centre, long paths that ellipsize, folders whose open
// state is remembered, arrows that move through rows), each row's `⋯` holds its actions, and Sitemap settings and
// View sitemap.xml open as dialogs, the file highlighted. Nothing draws a border, no control wraps, nothing leaves the
// panel, muted text meets AA contrast, no blue button turns grey, and no native `title` tip is drawn by the panel
// (the shared CodeBraceButton's own is the one exception, owned by that component).
//
//   node test/renderer/sitemap/sitemapPanelChromium.test.js
//
// Method: under the Electron binary (only Chromium lays out and paints), a harness bundles the real SitemapEditor with
// the app's styles inside the real LocaleProvider, given a stand-in SeoHost whose replies are fixtures written here
// (a vets site made by @astrojs/sitemap with a page built on each visit and a page whose path is very long). Each
// scene is drawn at each width in a hidden window with a temporary profile, measured, and photographed into
// node_modules/.stacki-test/sitemap-panel-chromium/<scene>-<width>.png. Every wait is for a condition, bounded by
// frames and by the clock. The app has one (dark) theme, so there is no light photograph to take.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { runElectronProbe } = require('../../helpers/electronProbe.js');
const { repoPath } = require('../../helpers/sources.js');

const WIDTHS_PX = [322, 340, 380];
const HEIGHT_PX = 760;
const EDGE_TOLERANCE_PX = 0.5;
/** Small text (under 18px) needs 4.5:1 against what is behind it (WCAG 2.2 AA). */
const CONTRAST_MIN = 4.5;
/** A one-line control or header row is never taller than this; taller means something wrapped. */
const LINE_HEIGHT_PX_MAX = 30;
const SCENES = [
  'no-build',
  'building',
  'rebuilding',
  'built',
  'stale',
  'build-failed',
  'studio',
  'earlier-long',
  'search-none',
  'row-menu',
  'settings',
  'file',
  'endpoint-live',
  'static-file',
];

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import { LocaleProvider } from ${JSON.stringify(repoPath('src/lib/i18n/LocaleProvider.tsx'))};
import SitemapEditor from ${JSON.stringify(repoPath('src/features/sitemap/SitemapEditor.tsx'))};
import { subscribeErrorToasts } from ${JSON.stringify(repoPath('src/ui/errorNotices.ts'))};

window.toasts = [];
window.revision = 0;
window.watchers = new Set();
subscribeErrorToasts((notice) => window.toasts.push(notice.message), () => {});

const base = { site: 'https://vets.example', base: '/', notes: [], setups: [], codeFiles: [], lastBuild: undefined };
const page = (path, file, kind = 'page') => ({ path, file, kind });
const LONG = '/services/emergency-and-critical-care/after-hours-small-animal-surgery-and-recovery/';
const PAGES = [
  page('/', 'src/pages/index.astro'),
  page('/about/', 'src/pages/about.astro'),
  page('/book/', 'src/pages/book.astro'),
  page('/locations/', 'src/pages/locations/index.astro'),
  page('/locations/[clinic]/', 'src/pages/locations/[clinic].astro', 'dynamic'),
  page('/services/', 'src/pages/services/index.astro'),
  page('/team/', 'src/pages/team.astro'),
  page('/draft-page/', 'src/pages/draft-page.astro'),
];
const scanPage = (name, title, rendering = 'static') => ({ path: '/vets/src/pages/' + name, name, route: '', title, rendering });
const SCAN = [
  scanPage('index.astro', undefined),
  scanPage('about.astro', 'About our practice and the people who run it'),
  scanPage('book.astro', 'Book a visit', 'server'),
  scanPage('locations/index.astro', 'Locations'),
  scanPage('locations/[clinic].astro', undefined),
  scanPage('services/index.astro', 'Services'),
  scanPage('team.astro', 'Team'),
  scanPage('draft-page.astro', 'Draft'),
];
const urlset = (paths) =>
  '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
  paths.map((each) => '<url><loc>https://vets.example' + each + '</loc></url>').join('') +
  '</urlset>';
const BUILT_PATHS = ['/', '/about/', '/book/', '/locations/', '/locations/east-austin/', '/locations/north-end/', '/locations/riverside/', '/locations/south-congress/', '/services/', LONG, '/team/'];
const result = (origin, paths, extra = {}) => ({ origin, accuracy: 'exact', files: [{ path: '/sitemap-0.xml', text: urlset(paths) }], filesSkipped: 0, madeAtMs: undefined, ...extra });
const reply = (extra) => ({ result: undefined, problem: undefined, lastBuild: undefined, served: false, running: false, buildable: true, routes: [], noindex: [], ...extra });
const INTEGRATION = {
  kind: 'integration',
  exclude: 'ready',
  rules: ['/draft-page'],
  hiding: { file: 'src/sitemap.settings.json', list: undefined, readers: [] },
  extra: 'settings',
  extraUrls: [],
  changefreq: { kind: 'unset' },
  priority: { kind: 'unset' },
  custom: [],
  address: 'https://vets.example/sitemap-index.xml',
  preview: [],
  accuracy: 'exact',
};
const integrationState = {
  ...base,
  target: 'sitemap',
  sources: [{ kind: 'integration', file: 'astro.config.mjs', name: '@astrojs/sitemap' }],
  pages: PAGES,
  codeFiles: [{ file: 'astro.config.mjs', writable: true }, { file: 'src/sitemap.settings.json', writable: true }],
  view: INTEGRATION,
};
const endpointState = { ...base, target: 'sitemap', sources: [{ kind: 'endpoint', file: 'src/pages/sitemap.xml.ts', name: '' }], pages: PAGES, codeFiles: [{ file: 'src/pages/sitemap.xml.ts', writable: true }], view: { kind: 'generated' } };
const STATIC_ENTRIES = ['/', '/about/', '/book/', '/team/'].map((path) => ({ url: 'https://vets.example' + path, lastmod: undefined, changefreq: undefined, priority: undefined }));
const staticState = {
  ...base,
  target: 'sitemap',
  sources: [{ kind: 'public-file', file: 'public/sitemap.xml', name: '' }],
  pages: PAGES,
  codeFiles: [{ file: 'public/sitemap.xml', writable: true }],
  view: { kind: 'file', file: 'public/sitemap.xml', root: 'urlset', entries: STATIC_ENTRIES, total: STATIC_ENTRIES.length, files: ['public/sitemap.xml'] },
};

const SETUPS = {
  'no-build': { state: integrationState, reply: reply({}) },
  building: { state: integrationState, reply: reply({}) },
  // A sitemap built earlier, rebuilt: the last one stays while the build runs.
  rebuilding: { state: integrationState, reply: reply({ lastBuild: result('last-build', BUILT_PATHS, { madeAtMs: Date.now() - 4 * 3600 * 1000 }) }) },
  built: { state: integrationState, reply: reply({}) },
  stale: { state: integrationState, reply: reply({}) },
  'build-failed': { state: integrationState, reply: reply({}), failBuild: true },
  studio: { state: integrationState, reply: reply({ buildable: false }), studio: true },
  'earlier-long': { state: integrationState, reply: reply({ lastBuild: result('last-build', BUILT_PATHS, { madeAtMs: Date.now() - 4 * 3600 * 1000 }) }) },
  'search-none': { state: integrationState, reply: reply({ lastBuild: result('last-build', BUILT_PATHS, { madeAtMs: Date.now() - 4 * 3600 * 1000 }) }) },
  'row-menu': { state: integrationState, reply: reply({ lastBuild: result('last-build', BUILT_PATHS, { madeAtMs: Date.now() - 4 * 3600 * 1000 }) }) },
  settings: { state: integrationState, reply: reply({ lastBuild: result('last-build', BUILT_PATHS, { madeAtMs: Date.now() - 4 * 3600 * 1000 }) }) },
  file: { state: integrationState, reply: reply({ lastBuild: result('last-build', BUILT_PATHS, { madeAtMs: Date.now() - 4 * 3600 * 1000 }) }) },
  'endpoint-live': { state: endpointState, reply: reply({ served: true, running: true, result: result('served', BUILT_PATHS) }) },
  'static-file': { state: staticState, reply: reply({ buildable: false }) },
};

function stand(setup) {
  return {
    project: '/fixture/' + Math.random(),
    write: true,
    code: true,
    record: () => {},
    read: () => Promise.resolve({ ...setup.state, revision: String(window.revision).padStart(64, '0') }),
    change: () => new Promise(() => {}),
    setUp: () => new Promise(() => {}),
    revert: () => new Promise(() => {}),
    readSource: () => new Promise(() => {}),
    saveSource: () => new Promise(() => {}),
    generated: () => Promise.resolve(setup.reply),
    build: setup.studio
      ? undefined
      : () =>
          new Promise((resolve, reject) => {
            window.finishBuild = () => (setup.failBuild ? reject(new Error('Astro stopped: src/pages/book.astro has an error.')) : resolve({ ...setup.reply, result: result('built', BUILT_PATHS) }));
          }),
    cancelBuild: setup.studio ? undefined : () => Promise.resolve(),
    preview: setup.studio ? undefined : { key: 'on', start: () => {} },
    openFile: setup.studio ? undefined : () => {},
    openCode: undefined,
    openSitemapSettings: undefined,
    openRobotsSettings: setup.studio ? undefined : () => {},
    openWebAddress: undefined,
    watch: (changed) => { window.watchers.add(changed); return () => window.watchers.delete(changed); },
  };
}

window.mount = (scene, width) => {
  const setup = SETUPS[scene];
  window.root?.unmount();
  window.toasts.length = 0;
  window.revision = 0;
  window.finishBuild = undefined;
  try { window.localStorage.clear(); } catch {}
  document.documentElement.lang = '';
  const host = document.getElementById('host');
  host.innerHTML = '<div id="root" class="panel left" style="width:' + width + 'px;height:${HEIGHT_PX}px;padding:12px;box-sizing:border-box;overflow:auto;scrollbar-gutter:stable;background:var(--bg-panel)"></div>';
  window.root = createRoot(document.getElementById('root'));
  const pages = { scan: SCAN, open: () => {} };
  window.root.render(React.createElement(LocaleProvider, { languageTags: ['en'] }, React.createElement(SitemapEditor, { host: stand(setup), pages })));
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
  const editor = () => document.querySelector('[data-seo-editor]');
  const ownBorder = (element) => {
    const style = getComputedStyle(element);
    return ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(style['border' + side + 'Width']) > 0 && style['border' + side + 'Style'] !== 'none');
  };
  const rgb = (text) => { const m = text.match(/[\\d.]+/g); return m === null ? [0, 0, 0, 1] : m.map(Number).concat(m.length === 3 ? [1] : []); };
  const lum = ([r, g, b]) => { const c = [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  // What is painted behind an element: its own and its ancestors' fills, blended from the page up.
  const behind = (element) => {
    const layers = [];
    for (let node = element; node !== null && node !== document.documentElement; node = node.parentElement) {
      const fill = rgb(getComputedStyle(node).backgroundColor);
      if (fill[3] > 0) { layers.push(fill); }
      if (fill[3] === 1) { break; }
    }
    let colour = [17, 17, 17];
    for (const [r, g, b, a] of layers.reverse()) { colour = [r * a + colour[0] * (1 - a), g * a + colour[1] * (1 - a), b * a + colour[2] * (1 - a)]; }
    return colour;
  };
  const contrast = (element) => {
    const [r, g, b, a] = rgb(getComputedStyle(element).color);
    const back = behind(element);
    const fore = [r * a + back[0] * (1 - a), g * a + back[1] * (1 - a), b * a + back[2] * (1 - a)];
    const [high, low] = [lum(fore), lum(back)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
  };
  const steady = () => new Promise((resolve) => {
    let last; let same = 0; let frames = 0;
    const frame = () => {
      const now = editor() === null ? undefined : editor().getAttribute('aria-busy') + editor().innerHTML;
      if (editor() !== null && editor().getAttribute('aria-busy') === 'false' && now === last) { same += 1; } else { same = 0; }
      last = now; frames += 1;
      if (same >= 6) { resolve(true); return; }
      if (frames > 600) { resolve(false); return; }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  const clickMenu = async (label) => {
    document.querySelector('[data-seo-menu]')?.click();
    const item = await window.until(() => [...document.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"]')].find((each) => each.textContent.includes(label)));
    if (item) { item.click(); }
    return Boolean(item);
  };
  return {
    async ready() {
      const drawn = await window.until(() => document.documentElement.lang === 'en' && editor() !== null && document.querySelector('[data-seo-status]') !== null);
      return Boolean(drawn) && (await steady());
    },
    async act(scene) {
      const build = () => document.querySelector('[data-seo-build]');
      if (scene === 'building' || scene === 'built' || scene === 'stale' || scene === 'build-failed') {
        build()?.click();
        await window.until(() => document.querySelector('[data-sitemap-empty="building"]'));
        if (scene === 'building') { return { building: true }; }
        window.finishBuild();
        await window.until(() => document.querySelector('[data-sitemap-state-chip]') || document.querySelector('[data-sitemap-failed]'));
        if (scene === 'stale') {
          window.revision += 1;
          for (const each of window.watchers) { each(); }
          await window.until(() => document.querySelector('[data-sitemap-state-chip="stale"]'));
        }
        await steady();
        return {};
      }
      if (scene === 'rebuilding') {
        await window.until(() => document.querySelector('[data-seo-build="build"]'));
        build()?.click();
        await window.until(() => document.querySelector('[data-seo-build="building"]'));
        return { rebuilding: true };
      }
      if (scene === 'earlier-long') {
        for (const twisty of [...document.querySelectorAll('[data-sitemap-pages] .sitemap-twisty-button[aria-expanded="false"]')]) { twisty.click(); }
        await window.until(() => document.querySelector('[data-sitemap-path="/locations/east-austin"]'));
        // Closing and opening a folder writes the remembered open rows.
        const folder = () => document.querySelector('[data-sitemap-folder="/locations"] .sitemap-twisty-button');
        folder()?.click();
        await window.until(() => document.querySelector('[data-sitemap-path="/locations/east-austin"]') === null);
        folder()?.click();
        await window.until(() => document.querySelector('[data-sitemap-path="/locations/east-austin"]'));
        // Keyboard: Tab lands on the tree's first row; the arrows move.
        const tree = document.querySelector('[data-sitemap-pages]');
        tree.focus();
        const first = document.activeElement?.getAttribute('data-sitemap-path') ?? document.activeElement?.getAttribute('data-sitemap-folder');
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        const second = document.activeElement?.getAttribute('data-sitemap-path') ?? document.activeElement?.getAttribute('data-sitemap-folder');
        document.activeElement.blur();
        let remembered;
        try { remembered = Object.keys(localStorage).some((key) => key.startsWith('stacki.sitemap.open:')); } catch { remembered = false; }
        return { keys: { first, second }, remembered };
      }
      if (scene === 'search-none') {
        const input = document.querySelector('.sitemap-search input');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, 'about our');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const byName = await window.until(() => document.querySelector('[data-sitemap-path="/about"]') && document.querySelectorAll('[data-sitemap-pages] [data-sitemap-path]').length === 1);
        setter.call(input, 'zebra-crossing');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await window.until(() => document.querySelector('[data-sitemap-no-match]'));
        return { byName: Boolean(byName), none: document.querySelector('[data-sitemap-no-match]')?.textContent.trim() };
      }
      if (scene === 'row-menu') {
        const row = document.querySelector('[data-sitemap-path="/book"]');
        row.querySelector('[data-sitemap-row-menu]').click();
        const items = await window.until(() => { const found = [...document.querySelectorAll('[role="menuitem"]')]; return found.length > 0 ? found : undefined; });
        return { entries: items ? items.map((each) => each.textContent.trim()) : [] };
      }
      if (scene === 'settings') {
        const opened = await clickMenu('Sitemap settings');
        await window.until(() => document.querySelector('[data-sitemap-settings]'));
        return { opened, rules: [...document.querySelectorAll('[data-sitemap-rule]')].map((each) => each.getAttribute('data-sitemap-rule')) };
      }
      if (scene === 'file') {
        const opened = await clickMenu('View sitemap.xml');
        const code = await window.until(() => document.querySelector('[data-sitemap-file-dialog] [data-file-view-text]'));
        const highlighted = code ? code.querySelectorAll('span[class]').length : 0;
        const gutter = code ? getComputedStyle(code).scrollbarGutter : undefined;
        return { opened, highlighted, gutter, text: code ? code.textContent.slice(0, 60) : '' };
      }
      return {};
    },
    // Waits until the panel has stopped moving and changing: no finite animation running, no popup opening, and the
    // document's markup the same on every check over a quiet span. A fixed pause after the animations end guessed how
    // long a late render (a follow-up state, a popup that opens a task later) takes; this waits for it to stop instead.
    // The span is checks, not a clock alone: until() checks on frames and on a 50 ms timer, so a stalled frame loop
    // still counts, and a late change starts the span again.
    async settle() {
      const quietChecksMin = 4;
      const quietMsMin = 250;
      let previous;
      let quietChecks = 0;
      let quietSinceMs = performance.now();
      const steady = await window.until(() => {
        const moving = document.querySelector('[data-popup-phase="opening"]') !== null ||
          document.getAnimations().some((animation) => animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity);
        const markup = document.body.innerHTML;
        if (moving || markup !== previous) {
          quietChecks = 0;
          quietSinceMs = performance.now();
        } else {
          quietChecks += 1;
        }
        previous = markup;
        return quietChecks >= quietChecksMin && performance.now() - quietSinceMs >= quietMsMin;
      });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return Boolean(steady);
    },
    measure() {
      const root = document.getElementById('root');
      const ed = editor();
      const edge = box(root).right - parseFloat(getComputedStyle(root).paddingRight) + EDGE;
      const past = [...ed.querySelectorAll('*')]
        .filter((element) => { const r = box(element); return r.width > 0 && r.height > 0 && r.right > edge; })
        .map((element) => element.className + ' ' + Math.round(box(element).right - edge)).slice(0, 6);
      const ours = [...ed.querySelectorAll('.sitemap-head, .sitemap-head-row, .sitemap-facts, .sitemap-row, .sitemap-list, .sitemap-pages, .sitemap-tabs-row, .ui-empty-state, .sitemap-source-chip, .sitemap-state-chip')];
      const lines = [...ed.querySelectorAll('.sitemap-head-row, .sitemap-facts, .sitemap-tabs-row, .sitemap-build, .ui-tabs')].map((element) => ({ name: element.className, height: Math.round(box(element).height) }));
      // Each row's icon and its name share a vertical centre.
      const offCentre = [...ed.querySelectorAll('[data-sitemap-row]')].map((row) => {
        const icon = row.querySelector('.sitemap-icon');
        const name = row.querySelector('.sitemap-last');
        if (icon === null || name === null) { return 0; }
        const a = box(icon); const b = box(name);
        return Math.abs(a.top + a.height / 2 - (b.top + b.height / 2));
      });
      const helpOff = [...ed.querySelectorAll('[data-sitemap-help]')].map((help) => {
        const line = help.closest('.sitemap-head-row, .sitemap-facts, .sitemap-tabs-row, .ui-empty-state-action, .modal-header');
        if (line === null) { return 0; }
        const a = box(help); const b = box(line);
        return Math.abs(a.top + a.height / 2 - (b.top + b.height / 2));
      });
      const muted = [...ed.querySelectorAll('.sitemap-address, .sitemap-parent, .sitemap-facts-text, .sitemap-count, .ui-tab-badge, .sitemap-no-match, .ui-empty-state-description')].filter((element) => box(element).width > 0);
      const longRow = ed.querySelector('[data-sitemap-path="/services/emergency-and-critical-care/after-hours-small-animal-surgery-and-recovery"] .sitemap-last');
      return {
        rows: ed.querySelectorAll('[data-sitemap-row]').length,
        empty: ed.querySelector('[data-sitemap-empty]')?.getAttribute('data-sitemap-empty'),
        chip: ed.querySelector('[data-sitemap-state-chip]')?.getAttribute('data-sitemap-state-chip'),
        facts: ed.querySelector('[data-sitemap-facts-text]')?.textContent.trim(),
        source: ed.querySelector('[data-sitemap-source]')?.textContent.trim(),
        tabs: [...ed.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent.trim()),
        build: ed.querySelector('[data-seo-build]')?.textContent.trim(),
        buildState: ed.querySelector('[data-seo-build]')?.getAttribute('data-seo-build'),
        primaries: [...ed.querySelectorAll('button.primary')].map((button) => getComputedStyle(button).backgroundColor),
        failed: ed.querySelector('[data-sitemap-failed]') !== null,
        failedTip: ed.querySelector('[data-sitemap-failed]')?.closest('[aria-describedby]') !== null,
        helps: [...ed.querySelectorAll('[data-sitemap-help]')].map((help) => help.getAttribute('data-sitemap-help')),
        skeleton: ed.querySelector('[data-seo-skeleton-rows], .ui-empty-state .ui-skeleton') !== null,
        progress: ed.querySelector('[data-sitemap-progress]') !== null,
        progressBar: ed.querySelector('[data-seo-build="building"] .sitemap-build-progress') !== null,
        buildOpacity: (() => { const button = ed.querySelector('[data-seo-build]'); return button === null ? undefined : Number(getComputedStyle(button).opacity); })(),
        pagesHeading: ed.querySelector('[data-sitemap-pages-heading]')?.textContent.trim(),
        tabTracks: ed.querySelectorAll('.sitemap-pages .ui-tabs').length,
        borders: ours.filter(ownBorder).map((element) => element.className).slice(0, 6),
        selects: ed.querySelectorAll('select').length,
        titles: [...ed.querySelectorAll('[title]')].filter((element) => element.getAttribute('title') !== '' && !element.classList.contains('prop-expr-toggle')).map((element) => element.outerHTML.slice(0, 80)),
        paragraphs: [...ed.querySelectorAll('p')].filter((element) => !element.classList.contains('ui-empty-state-description')).map((element) => element.textContent.trim()),
        past,
        sideways: root.scrollWidth > root.clientWidth + 1,
        lines: lines.filter((line) => line.height > ${LINE_HEIGHT_PX_MAX}),
        offCentre: Math.max(0, ...offCentre),
        helpOff: Math.max(0, ...helpOff),
        contrastMin: muted.length === 0 ? undefined : Math.min(...muted.map(contrast)),
        contrastWorst: muted.map((element) => [element.className, Math.round(contrast(element) * 100) / 100]).sort((a, b) => a[1] - b[1])[0],
        longCut: longRow === null ? undefined : longRow.scrollWidth > longRow.clientWidth,
        cards: ed.querySelectorAll('.seo-card').length,
        toasts: [...window.toasts],
      };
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
  const win = new BrowserWindow({ show: false, width: 1200, height: ${HEIGHT_PX}, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
  const output = { cases: [], error: undefined };
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    for (const width of ${JSON.stringify(WIDTHS_PX)}) {
      for (const scene of ${JSON.stringify(SCENES)}) {
        await win.webContents.executeJavaScript('window.mount(' + JSON.stringify(scene) + ', ' + width + ')');
        const drawn = await win.webContents.executeJavaScript('window.steps.ready()');
        const acted = drawn ? await win.webContents.executeJavaScript('window.steps.act(' + JSON.stringify(scene) + ')') : undefined;
        await win.webContents.executeJavaScript('window.steps.settle()');
        const measured = drawn ? await win.webContents.executeJavaScript('window.steps.measure()') : undefined;
        const dialog = ['row-menu', 'settings', 'file'].includes(scene);
        const image = await capturePageRetrying(win.webContents, dialog ? { x: 0, y: 0, width: 1200, height: ${HEIGHT_PX} } : { x: 0, y: 0, width, height: ${HEIGHT_PX} });
        const file = path.join(DIRECTORY, scene + '-' + width + '.png');
        fs.writeFileSync(file, image.toPNG());
        output.cases.push({ scene, width, drawn, acted, measured, file });
        await win.webContents.executeJavaScript('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true');
      }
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
  expect(
    'every scene was drawn at every width',
    output.cases.length === SCENES.length * WIDTHS_PX.length && output.cases.every((each) => each.drawn === true),
    output.cases.length,
  );
  const singleTabScenes = new Set();
  for (const { scene, width, measured, acted } of output.cases) {
    if (measured === undefined) {
      continue;
    }
    const at = `${scene} @${width}`;
    expect(`${at}: nothing draws a border`, measured.borders.length === 0, measured.borders);
    expect(`${at}: no card holds rows`, measured.cards === 0, measured.cards);
    expect(`${at}: no native select`, measured.selects === 0);
    expect(`${at}: no native title tip`, measured.titles.length === 0, measured.titles);
    expect(`${at}: nothing leaves the panel`, measured.past.length === 0 && !measured.sideways, measured.past);
    expect(`${at}: no control wraps`, measured.lines.length === 0, measured.lines);
    expect(`${at}: no explanation is a paragraph`, measured.paragraphs.length === 0, measured.paragraphs);
    expect(
      `${at}: at most one blue button, and it is blue`,
      measured.primaries.length <= 1 && measured.primaries.every((fill) => fill === 'rgb(0, 153, 255)'),
      measured.primaries,
    );
    expect(`${at}: icons and names share a centre`, measured.offCentre <= 1, measured.offCentre);
    expect(`${at}: '?' marks sit on their line's centre`, measured.helpOff <= 1.5, measured.helpOff);
    expect(`${at}: muted text meets AA`, measured.contrastMin === undefined || measured.contrastMin >= CONTRAST_MIN, measured.contrastWorst);
    if (['no-build', 'building', 'build-failed', 'studio'].includes(scene)) {
      expect(
        `${at}: no pages, counts or tabs without a real build`,
        measured.rows === 0 && measured.tabs.length === 0 && measured.facts === undefined,
        measured,
      );
    }
    // One kind of page alone: a plain muted heading, no segmented control with a single segment in it.
    if (measured.rows > 0 && measured.tabs.length <= 1) {
      expect(`${at}: one kind of page is a heading, not a one-segment control`, measured.tabTracks === 0 && measured.pagesHeading === 'Pages', measured);
      singleTabScenes.add(scene);
    }
    switch (scene) {
      case 'no-build':
        expect(`${at}: one card with a blue Build sitemap`, measured.empty === 'build' && measured.build === 'Build sitemap', measured);
        break;
      case 'building':
        expect(
          `${at}: the card holds its words and a busy blue button with its moving bar, never skeleton bars`,
          measured.empty === 'building' && !measured.skeleton && measured.buildState === 'building' && measured.progressBar && measured.buildOpacity === 1,
          measured,
        );
        break;
      case 'rebuilding':
        expect(
          `${at}: a rebuild keeps the last pages, marked out of date, with a status line and a blue busy Rebuild`,
          measured.rows > 0 &&
            measured.chip === 'stale' &&
            measured.progress &&
            measured.progressBar &&
            measured.buildState === 'building' &&
            measured.buildOpacity === 1 &&
            !measured.skeleton,
          measured,
        );
        break;
      case 'built':
        expect(
          `${at}: Up to date, with the count and Rebuild`,
          measured.chip === 'current' && /^11 pages · just now$/.test(measured.facts ?? '') && measured.build === 'Rebuild',
          measured,
        );
        expect(`${at}: the source chip names the integration`, measured.source === '@astrojs/sitemap', measured.source);
        expect(
          `${at}: two kinds of page, one segmented control with counts`,
          JSON.stringify(measured.tabs) === JSON.stringify(['Listed11', 'Missing1']) && measured.tabTracks === 1 && measured.pagesHeading === undefined,
          measured.tabs,
        );
        break;
      case 'stale':
        expect(
          `${at}: the last real build stays, Out of date, with Rebuild`,
          measured.chip === 'stale' && measured.rows > 0 && measured.build === 'Rebuild',
          measured,
        );
        break;
      case 'build-failed':
        expect(
          `${at}: one toast, and the failure's words in a tip`,
          measured.toasts.filter((toast) => /couldn.t be built/.test(toast)).length === 1 &&
            measured.failed &&
            measured.failedTip &&
            measured.build === 'Try again',
          measured,
        );
        break;
      case 'studio':
        expect(
          `${at}: building is in Desktop, said with a '?'`,
          measured.empty === 'desktop' && measured.helps.includes('desktop') && measured.build === undefined,
          measured,
        );
        break;
      case 'earlier-long':
        expect(
          `${at}: an earlier build is marked as such`,
          measured.chip === 'earlier' && /^11 pages · 4 hours ago$/.test(measured.facts ?? ''),
          measured.facts,
        );
        expect(`${at}: a long path is cut, not spilled`, measured.longCut === true, measured.longCut);
        expect(
          `${at}: the arrows move from row to row`,
          acted?.keys?.first !== undefined && acted.keys.second !== undefined && acted.keys.first !== acted.keys.second,
          acted?.keys,
        );
        expect(`${at}: the open rows are remembered`, acted?.remembered === true, acted?.remembered);
        expect(
          `${at}: the ideas have their '?'`,
          ['sitemap', 'state-earlier', 'tab-listed'].every((topic) => measured.helps.includes(topic)),
          measured.helps,
        );
        break;
      case 'search-none':
        expect(
          `${at}: a search finds a page by its name, and says when nothing matches`,
          acted?.byName === true && acted.none === 'No pages match “zebra-crossing”.',
          acted,
        );
        break;
      case 'row-menu':
        expect(
          `${at}: the row's menu holds its actions`,
          JSON.stringify(acted?.entries) === JSON.stringify(['Show in Pages', 'Copy address', 'Hide from sitemap']),
          acted?.entries,
        );
        break;
      case 'settings':
        expect(
          `${at}: Sitemap settings opens as a dialog with the rules`,
          acted?.opened === true && JSON.stringify(acted.rules) === JSON.stringify(['/draft-page']),
          acted,
        );
        break;
      case 'file':
        expect(
          `${at}: View sitemap.xml shows the real file, highlighted, with a stable gutter`,
          acted?.opened === true && acted.highlighted > 0 && acted.gutter === 'stable' && acted.text.startsWith('<?xml'),
          acted,
        );
        break;
      case 'endpoint-live':
        expect(
          `${at}: live from the preview, no Rebuild`,
          measured.chip === 'live' && measured.build === undefined && measured.source === 'Your code',
          measured,
        );
        break;
      case 'static-file':
        expect(
          `${at}: a plain file: its count, no build`,
          measured.facts === '4 pages' && measured.chip === undefined && measured.build === undefined && measured.rows === 4,
          measured,
        );
        break;
      default:
        failures.push(`unknown scene ${scene}`);
    }
  }
  expect('some scene shows a single kind of page, as a heading', singleTabScenes.size > 0, [...singleTabScenes]);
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
    console.log('sitemap-panel-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/sitemap-panel-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-sitemap-panel-profile-'));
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
    fs.writeFileSync(path.join(directory, 'steps.js'), STEPS.replace(/EDGE\b/g, String(EDGE_TOLERANCE_PX)));
    fs.writeFileSync(path.join(directory, 'host.html'), HOST);
    const probe = path.join(directory, 'probe.js');
    fs.writeFileSync(probe, PROBE(directory, profile));
    const environment = { ...process.env };
    delete environment.ELECTRON_RUN_AS_NODE;
    const run = runElectronProbe(electronPath, [probe], { env: environment });
    const line = (run.stdout || '').split('\n').find((each) => each.startsWith('RESULT '));
    const failures = [];
    if (line === undefined) {
      failures.push(`the browser probe ran (exit ${String(run.status)})\n    ${(run.stderr || '').slice(0, 800)}`);
    } else {
      const output = JSON.parse(line.slice('RESULT '.length));
      if (output.error !== undefined) {
        failures.push(`the probe ran to the end\n    ${output.error}`);
      } else {
        failures.push(...check(output));
      }
    }
    if (failures.length > 0) {
      console.error(`sitemap-panel-chromium: ${failures.length} checks failed\n  ${failures.slice(0, 60).join('\n  ')}`);
      process.exitCode = 1;
    } else {
      console.log(`sitemap-panel-chromium: passed  [screenshots in ${directory}]`);
    }
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
})();

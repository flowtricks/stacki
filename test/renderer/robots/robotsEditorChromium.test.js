// Goal: the robots.txt editor, drawn by real Chromium, as the owner asked on 2026-12-02. Each group row leads with
// its Central icon (Everyone: globe, Search engines: search, AI training: brain, AI search: search-intelligence)
// and carries no (i) of its own: what a group means is the tip on its name. Every crawler row starts with a 20px
// tile holding its brand mark as an <img> of a data URL with empty alt text (Bing and OpenAI's three crawlers draw
// the owner's own marks), or a Central icon where there is none (Common Crawl). Rows inherit: a crawler that follows
// Everyone shows the answer it gets quietly, after a link mark, with no reset; a crawler with its own rule (GPTBot
// here) sits on a fill with a reset, and the reset sends it back to Everyone. A group's whole header opens and
// closes it (pointer, Enter), while its menu keeps its own click. A value ("Some paths blocked") is never cut short
// at the narrow panel width; the name gives way instead. Adding a path rule shows the action first, at the useful
// default (Block where the group allows everything), and sends exactly the line its preview shows. The header names the file the editor writes (public/robots.txt,
// src/pages/robots.txt.ts) and opens it in the code window at the line that matters. A route that Stacki can
// rewrite is fully editable, and a change to it is reviewed first: the host is asked for the exact lines with a
// dry run, the review names the file, and only Save sends the write. A route Stacki cannot rewrite is shown as
// words: no menus, no chevrons.
//
//   node test/renderer/robots/robotsEditorChromium.test.js
//
// Method: under the Electron binary (only Chromium lays out and paints), a harness bundles the real RobotsEditor
// with the app's styles inside the real LocaleProvider, given a stand-in SeoHost whose replies are fixtures written
// here and which records every change it is sent. Each scene is drawn in a hidden window with a temporary profile
// at 380px (the panel the owner photographed) and 640px, with every group opened, measured and photographed into
// node_modules/.stacki-test/robots-editor-chromium/ (and STACKI_ROBOTS_SHOTS, when set). Every wait is for a
// condition, bounded by frames and by the clock.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { runElectronProbe } = require('../../helpers/electronProbe.js');
const { repoPath } = require('../../helpers/sources.js');

const HEIGHT_PX = 1400;
const WIDTHS_PX = [380, 640];
const SCENARIOS = ['route', 'plain', 'route-code'];

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import { LocaleProvider } from ${JSON.stringify(repoPath('src/lib/i18n/LocaleProvider.tsx'))};
import RobotsEditor from ${JSON.stringify(repoPath('src/features/robots/RobotsEditor.tsx'))};
import { subscribeErrorToasts } from ${JSON.stringify(repoPath('src/ui/errorNotices.ts'))};

window.toasts = [];
window.sent = [];
window.opened = [];
subscribeErrorToasts((notice) => window.toasts.push(notice.message), () => {});

const REVISION = 'a'.repeat(64);
const base = { revision: REVISION, site: 'https://vets.example', base: '/', notes: [], setups: [], pages: [], target: 'robots', sitemap: { kind: 'none' } };
const ROUTE = 'src/pages/robots.txt.ts';
const TEXT = 'User-agent: *\\nDisallow: /admin/\\n\\nUser-agent: GPTBot\\nDisallow: /\\n\\nSitemap: https://vets.example/sitemap-index.xml\\n';
const ROUTE_SOURCE = 'export const GET = ({ site }) => {\\n  const lines = ["User-agent: *", "Disallow: /admin/", "", "User-agent: GPTBot", "Disallow: /"];\\n};\\n';
const SCENES = {
  route: {
    ...base,
    sources: [{ kind: 'endpoint', file: ROUTE, name: '' }],
    codeFiles: [{ file: ROUTE, writable: true }],
    view: { kind: 'file', file: ROUTE, text: TEXT, editing: 'route', line: 4 },
  },
  plain: {
    ...base,
    sources: [{ kind: 'public-file', file: 'public/robots.txt', name: '' }],
    codeFiles: [{ file: 'public/robots.txt', writable: true }],
    view: { kind: 'file', file: 'public/robots.txt', text: TEXT, editing: 'plain', line: undefined },
  },
  'route-code': {
    ...base,
    sources: [{ kind: 'endpoint', file: ROUTE, name: '' }],
    codeFiles: [{ file: ROUTE, writable: true }],
    view: { kind: 'generated', text: TEXT, from: 'none', readOnly: 'route-code' },
  },
};
const served = { origin: 'served', accuracy: 'exact', files: [{ path: '/robots.txt', text: TEXT }], filesSkipped: 0, madeAtMs: undefined };
const reply = { result: served, problem: undefined, lastBuild: undefined, served: true, running: true, buildable: false, routes: [], noindex: [] };

function stand(state) {
  return {
    project: '/fixture/' + Math.random(),
    write: true,
    code: true,
    record: () => {},
    read: () => Promise.resolve(state),
    change: (request) => {
      window.sent.push(request);
      if (request.dryRun) {
        return Promise.resolve({ ok: true, value: { state, undo: undefined, planned: { file: ROUTE, before: ROUTE_SOURCE, after: ROUTE_SOURCE.replace('"Disallow: /"]', '"Disallow: /", "", "User-agent: ClaudeBot", "Disallow: /"]') } } });
      }
      return Promise.resolve({ ok: true, value: { state, undo: 'step-1', planned: undefined } });
    },
    setUp: () => new Promise(() => {}),
    revert: () => new Promise(() => {}),
    readSource: () => new Promise(() => {}),
    saveSource: () => new Promise(() => {}),
    generated: () => Promise.resolve(reply),
    build: undefined,
    cancelBuild: undefined,
    preview: { key: 'on', start: undefined },
    openFile: (file) => window.opened.push(['files', file]),
    openCode: (file, line) => window.opened.push(['code', file, line]),
    watch: () => () => {},
  };
}

window.mount = (name, width) => {
  window.root?.unmount();
  window.toasts.length = 0;
  window.sent.length = 0;
  window.opened.length = 0;
  document.documentElement.lang = '';
  const host = document.getElementById('host');
  host.innerHTML = '<div id="root" class="panel left" style="width:' + width + 'px;height:${HEIGHT_PX}px;padding:12px;box-sizing:border-box;overflow:auto;scrollbar-gutter:stable"></div>';
  window.root = createRoot(document.getElementById('root'));
  window.root.render(React.createElement(LocaleProvider, { languageTags: ['en'] }, React.createElement(RobotsEditor, { host: stand(SCENES[name]) })));
};

window.until = (condition, framesMax = 600) =>
  new Promise((resolve) => {
    const deadlineMs = performance.now() + 15000;
    let frames = 0;
    const frame = () => {
      let value;
      try { value = condition(); } catch { value = false; }
      if (value) { resolve(value); return; }
      frames += 1;
      if (frames > framesMax || performance.now() > deadlineMs) { resolve(false); return; }
      requestAnimationFrame(frame);
    };
    frame();
  });
`;

const STEPS = `
window.steps = (() => {
  const editor = () => document.querySelector('[data-seo-editor="robots"]');
  return {
    async ready() {
      const drawn = await window.until(() => document.documentElement.lang === 'en' && editor() !== null && editor().getAttribute('aria-busy') === 'false' && document.querySelector('[data-robots-kind="everyone"]') !== null);
      for (const header of [...document.querySelectorAll('[data-robots-toggle][aria-expanded="false"]')]) { header.click(); }
      await window.until(() => document.querySelectorAll('[data-robots-toggle][aria-expanded="false"]').length === 0);
      await window.until(() => [...document.images].every((image) => image.complete));
      return Boolean(drawn);
    },
    measure() {
      const root = editor();
      const values = [...root.querySelectorAll('.robots-access .dd-label, .robots-value')].map((label) => ({
        text: label.textContent.trim(),
        cut: label.scrollWidth > label.clientWidth + 1 || label.getBoundingClientRect().right > label.closest('.seo-card, .robots-rule').getBoundingClientRect().right + 0.5,
      }));
      const kinds = [...root.querySelectorAll('[data-robots-kind]')].map((card) => ({
        kind: card.getAttribute('data-robots-kind'),
        icon: card.querySelector('[data-robots-kind-icon] svg[data-central-icon]')?.getAttribute('data-central-icon'),
        infoIcons: card.querySelector('.robots-choice-row').querySelectorAll('.settings-info').length,
        tip: card.querySelector('.robots-name-tip') !== null,
      }));
      const crawlers = [...root.querySelectorAll('[data-robots-crawler]')].map((row) => {
        const tile = row.querySelector('.brand-logo');
        const image = tile?.querySelector('img');
        const box = tile?.getBoundingClientRect();
        return {
          agent: row.getAttribute('data-robots-crawler'),
          logo: tile?.getAttribute('data-logo'),
          image: image === null || image === undefined ? undefined : { alt: image.getAttribute('alt'), data: image.src.startsWith('data:image/svg+xml,'), loaded: image.naturalWidth > 0 },
          icon: tile?.querySelector('svg[data-central-icon]')?.getAttribute('data-central-icon'),
          size: box === undefined ? undefined : [Math.round(box.width), Math.round(box.height)],
        };
      });
      return {
        file: document.querySelector('[data-file-chip]')?.getAttribute('data-file-chip'),
        sentence: document.querySelector('[data-seo-sentence]')?.textContent,
        values,
        kinds,
        crawlers,
        menus: root.querySelectorAll('.robots-access, .robots-kind, .robots-add-mode').length,
        chevrons: root.querySelectorAll('[data-robots-toggle] .robots-chevron').length,
        overrides: [...root.querySelectorAll('.robots-override[data-robots-crawler]')].map((row) => row.getAttribute('data-robots-crawler')),
        resets: [...root.querySelectorAll('[data-robots-crawler] .robots-reset')].map((button) => button.closest('[data-robots-crawler]').getAttribute('data-robots-crawler')),
        inheriting: [...root.querySelectorAll('[data-robots-crawler]')].filter((row) => row.querySelector('[data-robots-rule="inherit"]') !== null).length,
        inheritWords: [...new Set([...root.querySelectorAll('[data-robots-crawler] .robots-access-inherit .dd-label, [data-robots-crawler] .robots-value-inherit')].map((label) => label.textContent.trim()))],
        selects: root.querySelectorAll('select').length,
        sideways: document.getElementById('root').scrollWidth > document.getElementById('root').clientWidth + 1,
        toasts: [...window.toasts],
      };
    },
    async toggleChecks() {
      const header = document.querySelector('[data-robots-kind="search"] [data-robots-toggle]');
      const before = header.getAttribute('aria-expanded');
      header.querySelector('.robots-access').click();
      const menu = await window.until(() => document.querySelector('[role="listbox"], .dd-popup'));
      const afterMenu = header.getAttribute('aria-expanded');
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await window.until(() => document.querySelector('.dd-popup') === null);
      header.querySelector('.seo-row-text').click();
      await window.until(() => header.getAttribute('aria-expanded') !== before);
      const afterName = header.getAttribute('aria-expanded');
      header.focus();
      header.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await window.until(() => header.getAttribute('aria-expanded') === before);
      const fill = getComputedStyle(header).backgroundColor;
      return { before, menu: Boolean(menu), afterMenu, afterName, afterEnter: header.getAttribute('aria-expanded'), role: header.getAttribute('role'), tabIndex: header.tabIndex, cursor: getComputedStyle(header).cursor, focusFill: fill };
    },
    async resetGptBot() {
      const before = window.sent.length;
      document.querySelector('[data-robots-crawler="GPTBot"] .robots-reset')?.click();
      await window.until(() => window.sent.length > before);
      return window.sent.slice(before).map((each) => each.edit);
    },
    async addStartsWith() {
      const add = document.querySelector('[data-robots-add="0"]');
      const kindBefore = add.querySelector('.robots-kind .dd-label').textContent.trim();
      add.querySelector('.robots-add-mode').click();
      const option = await window.until(() => [...document.querySelectorAll('[role="option"]')].find((each) => each.textContent.trim() === 'Starts with'));
      option?.click();
      const input = await window.until(() => add.querySelector('.robots-pattern-input'));
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, '/services');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const preview = await window.until(() => add.querySelector('[data-robots-add-preview] .robots-rule-code')?.textContent);
      const before = window.sent.length;
      add.querySelector('.robots-add-button').click();
      await window.until(() => window.sent.length > before);
      return { kindBefore, preview, sent: window.sent.slice(before).map((each) => each.edit) };
    },
    openFile() {
      document.querySelector('[data-file-chip-open]')?.click();
      return [...window.opened];
    },
    async blockAiTraining() {
      const trigger = document.querySelector('[data-robots-kind="ai-training"] .robots-access');
      trigger.click();
      const option = await window.until(() => [...document.querySelectorAll('[role="option"]')].find((each) => each.textContent.trim() === 'Blocked'));
      if (!option) { return { error: 'no Blocked option' }; }
      option.click();
      const dialog = await window.until(() => document.querySelector('[data-robots-review]'));
      if (!dialog) { return { error: 'no review', sent: window.sent.map((each) => each.dryRun) }; }
      await window.until(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
      const box = document.querySelector('.robots-review-dialog')?.getBoundingClientRect();
      const title = document.querySelector('.robots-review-dialog .modal-header')?.textContent;
      const sentBefore = window.sent.map((each) => ({ dryRun: each.dryRun, op: each.edit.op }));
      return { title, sentBefore, box: box === undefined ? undefined : [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)] };
    },
    async save() {
      [...document.querySelectorAll('.robots-review-dialog button')].find((each) => each.textContent.trim() === 'Save')?.click();
      await window.until(() => document.querySelector('[data-robots-review]') === null);
      return { open: document.querySelector('[data-robots-review]') !== null, sent: window.sent.map((each) => ({ dryRun: each.dryRun, op: each.edit.op })) };
    },
  };
})();
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:#111}' +
  '#host{position:relative}</style></head>' +
  '<body><div id="host"></div><script src="/harness.js"></script><script src="/steps.js"></script></body></html>';

const PROBE = (directory, profile, shots) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const SHOTS = ${JSON.stringify(shots)};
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
  const win = new BrowserWindow({ show: false, width: 1200, height: ${HEIGHT_PX}, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false } });
  const host = (code) => win.webContents.executeJavaScript(code);
  const output = { cases: [], error: undefined };
  const shoot = async (name, width) => {
    const image = await capturePageRetrying(win.webContents, { x: 0, y: 0, width, height: ${HEIGHT_PX} });
    fs.writeFileSync(path.join(DIRECTORY, name + '.png'), image.toPNG());
    if (SHOTS !== undefined) { fs.writeFileSync(path.join(SHOTS, name + '.png'), image.toPNG()); }
  };
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    for (const name of ${JSON.stringify(SCENARIOS)}) {
      for (const width of ${JSON.stringify(WIDTHS_PX)}) {
        await host('window.mount(' + JSON.stringify(name) + ', ' + width + ')');
        const drawn = await host('window.steps.ready()');
        const measured = drawn ? await host('window.steps.measure()') : undefined;
        await shoot('after-' + name + '-' + width, width);
        let extra = {};
        if (name === 'route' && width === 380) {
          const opened = await host('window.steps.openFile()');
          const review = await host('window.steps.blockAiTraining()');
          await shoot('after-route-review-' + width, 1200);
          const saved = await host('window.steps.save()');
          extra = { opened, review, saved };
        }
        if (name === 'plain' && width === 380) {
          const toggled = await host('window.steps.toggleChecks()');
          const reset = await host('window.steps.resetGptBot()');
          const added = await host('window.steps.addStartsWith()');
          extra = { toggled, reset, added };
        }
        output.cases.push({ name, width, drawn, measured, ...extra });
      }
    }
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win.destroy(); server.close(); app.quit();
});
`;

const LISTED_MARKS = {
  Googlebot: 'google',
  Bingbot: 'bing',
  GPTBot: 'openai',
  'OAI-SearchBot': 'openai',
  'ChatGPT-User': 'openai',
  DuckDuckBot: 'duckduckgo',
  Applebot: 'apple',
  ClaudeBot: 'anthropic',
  'Google-Extended': 'googlegemini',
  'Applebot-Extended': 'apple',
  'meta-externalagent': 'meta',
  Bytespider: 'bytedance',
  'Claude-SearchBot': 'claude',
  'Claude-User': 'claude',
  PerplexityBot: 'perplexity',
  'Perplexity-User': 'perplexity',
};
const LISTED_ICONS = { CCBot: 'globe' };

function check(output) {
  const failures = [];
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(detail === undefined ? name : `${name} (${JSON.stringify(detail)})`);
    }
  };
  expect(
    'every scene was drawn',
    output.cases.length === SCENARIOS.length * WIDTHS_PX.length && output.cases.every((each) => each.drawn === true),
    output.cases.length,
  );
  for (const { name, width, measured } of output.cases) {
    if (measured === undefined) {
      continue;
    }
    const label = `${name} at ${width}px`;
    expect(
      `${label}: no value is cut short`,
      measured.values.length > 4 && measured.values.every((value) => !value.cut),
      measured.values.filter((value) => value.cut),
    );
    expect(`${label}: nothing runs sideways`, !measured.sideways);
    expect(`${label}: no native select`, measured.selects === 0);
    expect(`${label}: no toast`, measured.toasts.length === 0, measured.toasts);
    expect(`${label}: the header names the file`, measured.file === (name === 'plain' ? 'public/robots.txt' : 'src/pages/robots.txt.ts'), measured.file);
    const icons = Object.fromEntries(measured.kinds.map((kind) => [kind.kind, kind.icon]));
    expect(
      `${label}: each group leads with its Central icon`,
      JSON.stringify(icons) === JSON.stringify({ everyone: 'globe', search: 'search', 'ai-training': 'brain', 'ai-search': 'searchIntelligence' }),
      icons,
    );
    expect(
      `${label}: no group row carries an (i); its meaning is a tip on the name`,
      measured.kinds.every((kind) => kind.infoIcons === 0 && kind.tip),
      measured.kinds,
    );
    if (name === 'route-code') {
      expect(`${label}: read only, no menus and no chevrons`, measured.menus === 0 && measured.chevrons === 0, measured);
      continue;
    }
    expect(`${label}: editable, every group has its menu and chevron`, measured.menus >= 4 && measured.chevrons === 3, measured);
    expect(
      `${label}: only GPTBot, with its own Block, stands out with a fill and a reset`,
      JSON.stringify(measured.overrides) === '["GPTBot"]' && JSON.stringify(measured.resets) === '["GPTBot"]',
      measured,
    );
    expect(
      `${label}: every other crawler inherits, showing only the answer it gets`,
      measured.inheriting === measured.crawlers.length - 1 && JSON.stringify(measured.inheritWords) === '["Some paths blocked"]',
      measured,
    );
    const rows = new Map(measured.crawlers.map((row) => [row.agent, row]));
    expect(`${label}: every listed crawler is shown`, rows.size === Object.keys(LISTED_MARKS).length + Object.keys(LISTED_ICONS).length, [...rows.keys()]);
    for (const [agent, slug] of Object.entries(LISTED_MARKS)) {
      const row = rows.get(agent);
      expect(
        `${label}: ${agent} shows the ${slug} mark as a decorative data-URL image in a 20px tile`,
        row?.logo === slug && row.image?.alt === '' && row.image.data && row.image.loaded && JSON.stringify(row.size) === '[20,20]',
        row,
      );
    }
    for (const [agent, icon] of Object.entries(LISTED_ICONS)) {
      const row = rows.get(agent);
      expect(
        `${label}: ${agent} falls back to the Central ${icon} icon in the same tile`,
        row?.icon === icon && row.image === undefined && JSON.stringify(row.size) === '[20,20]',
        row,
      );
    }
  }
  const plain = output.cases.find((each) => each.name === 'plain' && each.width === 380);
  if (plain !== undefined) {
    const toggled = plain.toggled ?? {};
    expect('a group header is one keyboard button', toggled.role === 'button' && toggled.tabIndex === 0 && toggled.cursor === 'pointer', toggled);
    expect('the menu in a group header opens without opening or closing the group', toggled.menu === true && toggled.afterMenu === toggled.before, toggled);
    expect('a click on the name, and Enter, open and close the group', toggled.afterName !== toggled.before && toggled.afterEnter === toggled.before, toggled);
    expect(
      'the reset on GPTBot sends it back to Everyone',
      JSON.stringify(plain.reset) === JSON.stringify([{ op: 'access', agents: ['GPTBot'], access: 'default' }]),
      plain.reset,
    );
    expect(
      'a new rule starts at Block where the group allows everything, and writes the line its preview shows',
      plain.added?.kindBefore === 'Block' &&
        plain.added.preview === 'Disallow: /services' &&
        JSON.stringify(plain.added.sent) === JSON.stringify([{ op: 'add-rules', group: 0, kind: 'disallow', paths: ['/services'] }]),
      plain.added,
    );
  }
  const route = output.cases.find((each) => each.name === 'route' && each.width === 380);
  if (route !== undefined) {
    expect(
      'route: the file opens in the code window at its rules',
      JSON.stringify(route.opened) === JSON.stringify([['code', 'src/pages/robots.txt.ts', 4]]),
      route.opened,
    );
    expect(
      'route: a change asks for a dry run first, and the review names the file',
      route.review?.title === 'Review changes to src/pages/robots.txt.ts' &&
        JSON.stringify(route.review.sentBefore) === JSON.stringify([{ dryRun: true, op: 'access' }]),
      route.review,
    );
    expect(
      'route: only Save writes, once',
      route.saved?.open === false &&
        JSON.stringify(route.saved.sent) ===
          JSON.stringify([
            { dryRun: true, op: 'access' },
            { dryRun: false, op: 'access' },
          ]),
      route.saved,
    );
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
    console.log('robots-editor-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/robots-editor-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  const shots = process.env['STACKI_ROBOTS_SHOTS'];
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-robots-editor-profile-'));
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
    fs.writeFileSync(probe, PROBE(directory, profile, shots));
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
      console.error(`robots-editor-chromium: ${failures.length} checks failed\n  ${failures.slice(0, 40).join('\n  ')}`);
      process.exitCode = 1;
    } else {
      console.log(`robots-editor-chromium: passed  [screenshots in ${directory}]`);
    }
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
})();

// Goal: the sheet link source looks right in real Chromium under the app's stylesheets, and leaves screenshots for a
// person: the Add source step (empty, with the link's tooltip shown; then a sheet's preview), Review changes as
// highlighted code, and a read-only table whose sheet failed to update (the quiet "Not updated" tag with its tooltip
// shown, Refresh tinted, its tooltip naming the last fetch) and the sheet's menu open. The tag and the link's kind are
// fills, never borders; the step's scroll box keeps a stable scrollbar gutter; nothing is appended as a paragraph.
// Method: the host's answers are made first, in this process, by the real sheet source service fetching from a local
// HTTPS stand-in for Google through safeFetch's test seams (no network); the page's `window.avb` replays them. The real
// components are bundled for the browser with their own stylesheets and mounted in ONE hidden Electron window (mock
// keychain, throwaway user data), driven by script; boxes and styles are read once each state is drawn and settled.
// Screenshots go to STACKI_SHEET_SOURCE_SHOTS when it names a folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { buildSync } from 'esbuild';
import { sheetSourceService } from '#dist/electron/content/sources/sheet/sheetSourceService.js';
import { scratchFolder, sheetFetch, startSheetServer } from '../../helpers/sheetServer.ts';
import { removeFolder } from '../../helpers/removeFolder.ts';

const require = createRequire(import.meta.url);
const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd';
const SHARE_LINK = `https://docs.google.com/spreadsheets/d/${ID}/edit?usp=sharing#gid=0`;
const ROWS = [
  'slug,City,Address,Phone,Open on Sunday',
  'london,London,"12 Market St, Soho",+44 20 7946 0000,yes',
  'paris,Paris,4 Rue de Rivoli,,no',
  'berlin,Berlin,Torstraße 1,+49 30 000000,yes',
  'rome,Rome,"Via del Corso, 7",,no',
  '',
].join('\n');

const STYLES = ['src/features/style/tokens.css', 'src/app/styles.css'];

const ENTRY = (answers: string) => `
import { createRoot } from 'react-dom/client';
import ${JSON.stringify(path.resolve('src/features/cms/sources/addSource/registeredSteps'))};
import { AddSourceDialog } from ${JSON.stringify(path.resolve('src/features/cms/sources/addSource/AddSourceDialog'))};
import { readOnlyTable } from ${JSON.stringify(path.resolve('test/helpers/readOnlyTableHost.tsx'))};

const answers = ${answers};
window.avb = {
  contentRemoteRead: async ({ request }) => {
    if (request.operation === 'sourceStart') return { ok: true, value: answers.start };
    if (request.operation === 'sourcePlan') return { ok: true, value: answers.plan };
    if (request.operation === 'sheetRead') return { ok: true, value: request.request.kind === 'preview' ? answers.preview : answers.status };
    return { ok: false, message: 'Not in this test.' };
  },
  contentRemoteEdit: async () => ({ ok: false, message: 'Not in this test.' }),
  openExternal: async () => ({ ok: true }),
};
const root = createRoot(document.getElementById('root'));
if (location.hash === '#table') {
  const access = {
    kind: 'read',
    reason: 'These rows come from the web. Change them where they live.',
    errored: false,
    refresh: { projectPath: '/project', collection: 'locations', kind: 'sheet-link', web: answers.web },
  };
  root.render(<div className="cms-view" style={{ width: 900, height: 360, display: 'flex', flexDirection: 'column' }}>{readOnlyTable(access, { calls: [] })}</div>);
} else {
  root.render(<AddSourceDialog projectPath="/project" kind="sheet-link" onOpenFile={undefined} onAdded={() => undefined} onClose={() => undefined} />);
}
`;

const PROBE = `const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
app.disableHardwareAcceleration();
app.on('window-all-closed', () => app.quit());
const { MOTION_SETTLED_EXPRESSION, pollUntil } = require(${JSON.stringify(path.resolve('test/helpers/waitFor.js'))});
const { capturePageRetrying } = require(${JSON.stringify(path.resolve('test/helpers/capturePage.js'))});
process.on('unhandledRejection', (error) => {
  console.error('probe failed: ' + String((error && error.stack) || error));
  app.exit(1);
});
let win;
const js = (code) => win.webContents.executeJavaScript(code);
const drawn = async (what, expression) => {
  await pollUntil({ what, read: () => js(expression), until: (seen) => seen === true });
  await pollUntil({ what: what + ', settled', read: () => js(MOTION_SETTLED_EXPRESSION), until: (settled) => settled });
};
const dir = process.env.STACKI_SHEET_SOURCE_SHOTS;
const shots = [];
const shot = async (name) => {
  if (dir) {
    // Two frames, so the capture holds what was just drawn and not the frame before it.
    await js('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, name + '.png');
    fs.writeFileSync(file, (await capturePageRetrying(win.webContents)).toPNG());
    shots.push(file);
  }
};
// Hovers an element by selector with real input events, so the app's own tooltip opens.
const hover = async (selector) => {
  const box = await js('(() => { const r = document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()');
  win.webContents.sendInputEvent({ type: 'mouseMove', x: box.x, y: box.y });
};
const tipShown = "document.querySelector('.rail-tooltip') !== null && document.querySelector('.rail-tooltip').getBoundingClientRect().width > 0";
app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 900, height: 760, backgroundColor: '#191919', webPreferences: { backgroundThrottling: false } });
  const out = {};
  await win.loadURL('file://' + path.join(__dirname, 'index.html') + '?case=' + Date.now() + '#step');
  await drawn('the empty step', "document.querySelector('.sheet-link-field input') !== null");
  await hover('.sheet-link-field .settings-info');
  await drawn('the link tooltip', tipShown);
  out.linkTip = await js("document.querySelector('.rail-tooltip').textContent");
  await shot('sheet-step-link-tooltip');
  win.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 700 });
  await js(\`(() => {
    const input = document.querySelector('.sheet-link-field input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(SHARE_LINK)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()\`);
  await drawn('the Load button', "[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Load' && !b.disabled)");
  await js("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Load').click()");
  await drawn('the preview', "document.querySelectorAll('.csv-preview tbody tr').length === 4");
  await js(\`(() => {
    const input = document.querySelector('.sheet-step label.csv-field input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'locations');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()\`);
  await drawn('the review button', "[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Review changes' && !b.disabled)");
  out.step = await js(\`(() => {
    const kind = getComputedStyle(document.querySelector('.sheet-link-kind'));
    const body = getComputedStyle(document.querySelector('.add-source-body'));
    const primary = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Review changes');
    return {
      kindText: document.querySelector('.sheet-link-kind').textContent,
      kindBorder: kind.borderTopWidth + ' ' + kind.borderTopStyle, kindBackground: kind.backgroundColor,
      gutter: body.scrollbarGutter,
      paragraphs: document.querySelectorAll('.add-source-dialog p').length,
      snapshotOn: document.querySelector('.sheet-step .source-switch-row [role="switch"]').getAttribute('aria-checked'),
      // The saved-copy row stays a flex row in the dialog: its label never sits against the switch.
      snapshotGap: (() => {
        const row = document.querySelector('.sheet-step .source-switch-row');
        const label = row.querySelector('.ui-switch-row-label').getBoundingClientRect();
        const knob = row.querySelector('[role="switch"]').getBoundingClientRect();
        return { gap: Math.round(knob.left - label.right), display: getComputedStyle(row).display, rowWidth: Math.round(row.getBoundingClientRect().width) };
      })(),
      primaryBackground: getComputedStyle(primary).backgroundColor,
      native: document.querySelectorAll('.add-source-dialog select').length,
    };
  })()\`);
  await shot('sheet-step-preview');
  await js("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Review changes').click()");
  await drawn('the review', "document.querySelectorAll('.add-source-file').length === 4");
  out.review = await js("[...document.querySelectorAll('.add-source-file')].map((s) => s.getAttribute('aria-label'))");
  await shot('sheet-review');

  await win.loadURL('file://' + path.join(__dirname, 'index.html') + '?case=' + Date.now() + '#table');
  await drawn('the stale table', "document.querySelector('.cms-web-stale-tag') !== null && document.querySelector('.cms-source-refresh.is-stale') !== null");
  await hover('.cms-web-stale-tag');
  await drawn('the stale tooltip', tipShown);
  out.table = await js(\`(() => {
    const tag = getComputedStyle(document.querySelector('.cms-web-stale-tag'));
    const refresh = document.querySelector('.cms-source-refresh.is-stale');
    return {
      tagText: document.querySelector('.cms-web-stale-tag').firstChild.textContent,
      tagBorder: tag.borderTopWidth + ' ' + tag.borderTopStyle, tagBackground: tag.backgroundColor,
      tip: document.querySelector('.rail-tooltip').textContent,
      refreshTitle: (refresh.dataset.tooltip || ''), refreshWidth: refresh.getBoundingClientRect().width,
      paragraphs: document.querySelectorAll('.cms-table-view p').length,
    };
  })()\`);
  await shot('sheet-table-stale');
  win.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 700 });
  await js("document.querySelector('button[aria-label=\\"Source options\\"]').click()");
  await drawn('the sheet menu', "document.querySelectorAll('[role=\\"menuitem\\"]').length === 3");
  out.menu = await js("[...document.querySelectorAll('[role=\\"menuitem\\"] .menu-label')].map((l) => l.textContent)");
  await shot('sheet-table-menu');
  out.shots = shots;
  console.log(JSON.stringify(out));
  app.quit();
});`;

function electronBinary(): string | undefined {
  try {
    const binary: unknown = require('electron');
    return typeof binary === 'string' ? binary : undefined;
  } catch {
    return undefined;
  }
}

const electron = electronBinary();

test('the sheet link step, its review and a stale sheet table, in Chromium', electron === undefined ? { skip: 'needs Electron' } : {}, async (context) => {
  assert.ok(electron !== undefined);
  const server = await startSheetServer(context, (request, response) => {
    if (String(request.headers.host ?? '') === 'docs.google.com') {
      response.writeHead(307, { location: 'https://doc-0s-sheets.googleusercontent.com/export/abc?format=csv' });
      response.end();
      return;
    }
    response.writeHead(200, { 'content-type': 'text/csv' });
    response.end(ROWS);
  });
  // The answers, from the real service over a throwaway project (a stand-in astro package, no Astro run).
  const projectPath = scratchFolder(context, 'stacki-sheet-shots-');
  fs.mkdirSync(path.join(projectPath, 'node_modules/astro'), { recursive: true });
  fs.writeFileSync(path.join(projectPath, 'node_modules/astro/package.json'), JSON.stringify({ name: 'astro', version: '7.4.13' }));
  fs.mkdirSync(path.join(projectPath, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(projectPath, 'src/content.config.ts'),
    "import { defineCollection } from 'astro:content';\nimport { glob } from 'astro/loaders';\nimport { z } from 'astro/zod';\n\nconst posts = defineCollection({\n\tloader: glob({ base: './src/content/posts', pattern: '**/*.md' }),\n\tschema: z.object({ title: z.string() }),\n});\n\nexport const collections = { posts };\n",
  );
  const service = sheetSourceService(projectPath, {
    collections: async () => [{ name: 'posts', loader: { kind: 'glob' } }],
    fetcher: sheetFetch(server.port),
    refreshDevServer: undefined,
    now: Date.now,
  });
  const preview = await service.preview({ link: SHARE_LINK, fetch: 'again', delimiter: 'detect', header: 'first-row' });
  assert.ok(preview.preview.kind === 'table');
  const spec = {
    collection: 'locations',
    link: SHARE_LINK,
    delimiter: preview.preview.delimiter,
    header: preview.preview.header,
    idColumn: 'slug',
    fields: preview.preview.columns.map((column) => ({ column: column.name, type: column.guess })),
    snapshot: 'save',
  } as const;
  const plan = await service.plan({ kind: 'add-sheet', spec });
  const answers = {
    start: { support: { kind: 'supported' }, rowOrder: false, config: { kind: 'ready', path: 'src/content.config.ts' }, files: [] },
    preview,
    plan,
    // The listing's facts for the table header (webRefresh.ts on the host): last fetched 2 hours ago, failed since.
    web: { url: preview.link.exportUrl, fetchedAtMs: Date.now() - 2 * 60 * 60_000, stale: true },
    status: {
      link: preview.link,
      fetchedAtMs: Date.now() - 2 * 60 * 60_000,
      failedAtMs: Date.now() - 60_000,
      refresh: 'here',
      snapshot: 'src/data/locations.snapshot.csv',
    },
  };

  const directory = path.resolve('node_modules/.stacki-test/sheet-source-chromium');
  fs.mkdirSync(directory, { recursive: true });
  const entry = path.join(directory, 'entry.tsx');
  fs.writeFileSync(entry, ENTRY(JSON.stringify(answers)));
  buildSync({
    entryPoints: [entry],
    outfile: path.join(directory, 'entry.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  });
  const links = [...STYLES.map((file) => `file://${path.resolve(file)}`), 'entry.css'].map((href) => `<link rel="stylesheet" href="${href}">`).join('');
  fs.writeFileSync(
    path.join(directory, 'index.html'),
    `<!doctype html><meta charset=utf-8>${links}<style>body{margin:0;background:#191919}*,*::before,*::after{transition:none!important;animation:none!important}#root{margin:20px}</style><div id="root"></div><script defer src="entry.js"></script>`,
  );
  fs.writeFileSync(path.join(directory, 'probe.js'), PROBE);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-sheet-chromium-'));
  context.after(() => removeFolder(userData));
  // The variable must be absent, not empty: an empty value still makes Electron run as plain Node on Windows.
  const environment = { ...process.env };
  delete environment['ELECTRON_RUN_AS_NODE'];
  const run = spawnSync(electron, [path.join(directory, 'probe.js'), '--use-mock-keychain', `--user-data-dir=${userData}`], {
    encoding: 'utf8',
    timeout: 120_000,
    env: environment,
  });
  const line = run.stdout.split('\n').find((text) => text.trim().startsWith('{'));
  assert.ok(line !== undefined, `the browser probe ran:\n${run.stderr.slice(0, 1600)}${run.stdout.slice(0, 800)}`);
  const result: unknown = JSON.parse(line);
  const look = (name: string): Record<string, unknown> => {
    const value: unknown = Reflect.get(Object(result), name);
    return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {};
  };
  const step = look('step');
  assert.match(String(Reflect.get(Object(result), 'linkTip')), /Anyone with the link can view/, 'the link explains itself in a tooltip');
  assert.ok(String(step['kindText']).startsWith('Google SheetTab 0'));
  assert.ok(String(step['kindBorder']).startsWith('0px'), 'the link kind is a fill, never a border');
  assert.doesNotMatch(String(step['kindBackground']), /rgba\(0, 0, 0, 0\)/);
  assert.match(String(step['gutter']), /stable/);
  assert.equal(step['paragraphs'], 0, 'nothing is appended as a paragraph');
  assert.equal(step['snapshotOn'], 'true');
  const gap: unknown = step['snapshotGap'];
  assert.equal(Reflect.get(Object(gap), 'display'), 'flex', 'the dialog’s label rule does not collapse the switch row');
  assert.ok(Number(Reflect.get(Object(gap), 'gap')) >= 8, `the label keeps its distance from the switch: ${JSON.stringify(gap)}`);
  assert.equal(step['native'], 0, 'no native select');
  assert.deepEqual(Reflect.get(Object(result), 'review'), [
    'src/content.config.ts',
    'src/loaders/table-file.ts',
    'src/loaders/sheet-link.ts',
    'src/data/locations.snapshot.csv',
  ]);
  const table = look('table');
  assert.equal(table['tagText'], 'Not updated');
  assert.ok(String(table['tagBorder']).startsWith('0px'), 'the stale tag is a fill, never a border');
  assert.match(String(table['tip']), /^Couldn’t update\. Showing data from 2 (h|hours) ago\.$/);
  assert.match(String(table['refreshTitle']), /^Couldn’t update\. Showing data from 2 (h|hours) ago\.$/);
  assert.equal(Math.round(Number(table['refreshWidth'])), 28);
  assert.equal(table['paragraphs'], 0);
  assert.deepEqual(Reflect.get(Object(result), 'menu'), ['Open in Google Sheets', 'Replace link…', 'Remove source…']);
  for (const shot of [Reflect.get(Object(result), 'shots')].flat()) {
    context.diagnostic(`screenshot ${String(shot)}`);
  }
});

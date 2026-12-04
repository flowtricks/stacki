// Goal: a page's rendering reads right in real Chromium. A page row built on each visit carries the shared
// rendering-mode mark (Central's "zap" bolt, src/ui/renderingModeIcon.tsx) on the name's own line, straight after the
// name, and one built once carries nothing; the right of the row keeps only the row's actions. The mark is centred on
// the name's line, never reaches the route beneath it, and is never pushed out of a 280px panel by a long name (the
// name is cut with an ellipsis instead), for plain, dynamic-route and collection-backed pages alike. The Page settings
// dialog's Rendering dropdown offers "Build once (SSG)" and "Build on each visit (SSR)" (the custom dropdown, never a
// native select) with a plain-words tooltip on each and the same icons; and choosing "each visit" in a site with no
// adapter opens the "Add a server adapter" dialog with a highlighted diff of every file it writes, and nothing written
// until it is confirmed.
//
//   node test/renderer/pages/pageRenderingChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays the dialog out. A harness bundles the real
// PageSettingsDialog, PageNameLine, PageSettingsButton and DiffView with styles.css and a stand-in host that records
// calls; the rows are drawn at the Pages panel's least width (280px). It is loaded in one hidden window (mock
// keychain, a temporary profile), driven by clicks, and closed. Each step polls once per animation frame (bounded)
// until its element is drawn, and boxes are read with getBoundingClientRect. Screenshots are written to
// node_modules/.stacki-test/page-rendering/.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const HARNESS = `
import { createRoot } from 'react-dom/client';
import './src/app/styles.css';
import { PageSettingsDialog } from './src/features/pages/PageSettingsDialog';
import { PageNameLine } from './src/features/pages/rendering/ServerPageMark';
import { PageSettingsButton } from './src/features/pages/PageSettingsButton';
import { DiffView } from './src/features/ai/transcript/DiffView';
import { CmsIcon, FileIcon } from './src/ui/Icons';

const page = (name, route, rendering) => ({ path: '/site/src/pages/' + name, name, route, rendering });
const pages = [page('index.astro', '/', 'static'), page('live.astro', '/live', 'server'), page('about.astro', '/about', 'static')];
// The placement cases: a long name, a dynamic route and a collection-backed page, all built on each visit.
const marked = [
  page('a-page-whose-name-runs-far-past-the-panel-width.astro', '/a-page-whose-name-runs-far-past-the-panel-width', 'server'),
  page('blog/[slug].astro', '/blog/[slug]', 'server'),
  { ...page('posts/[...slug].astro', '/posts/[...slug]', 'server'), collection: true },
];
window.calls = [];
const config = "import { defineConfig } from 'astro/config';\\n\\nexport default defineConfig({\\n  site: 'https://example.com',\\n});\\n";
const plan = {
  adapter: 'node',
  fromHost: false,
  packageName: '@astrojs/node',
  files: [
    { file: 'astro.config.mjs', before: config, after: config.replace("config';\\n", "config';\\nimport node from '@astrojs/node';\\n").replace('({\\n', "({\\n  adapter: node({ mode: 'standalone' }),\\n") },
    { file: 'src/pages/about.astro', before: '---\\nconst title = 1;\\n---\\n<h1>About</h1>\\n', after: '---\\nexport const prerender = false;\\nconst title = 1;\\n---\\n<h1>About</h1>\\n' },
  ],
};
const rendering = {
  project: { output: 'static', adapter: 'none' },
  adapterUnavailable: undefined,
  set: async (mode) => { window.calls.push('set:' + mode); return { ok: true, value: undefined }; },
  planAdapter: async (adapter) => { window.calls.push('plan:' + String(adapter)); return { ok: true, value: plan }; },
  addAdapter: async (adapter) => { window.calls.push('add:' + adapter); return { ok: true, value: undefined }; },
  drawDiff: (file) => <DiffView diff={{ path: file.file, oldText: file.before, newText: file.after }} projectPath="" size="compact" />,
};
const host = { unavailable: undefined, plan: undefined, apply: async () => ({ ok: true, value: undefined }) };
function Rows() {
  return (
    <div className="panel-body" style={{ width: 280, background: 'var(--bg-panel)' }}>
      {[...pages, ...marked].map((entry) => (
        <div key={entry.path} className={'list-item file-row' + (entry.collection ? ' collection' : '')} data-row={entry.name}>
          <span className="icon">{entry.collection ? <CmsIcon size={13} /> : <FileIcon size={13} />}</span>
          <span className="page-list-copy"><PageNameLine page={entry}>{entry.name}</PageNameLine><span className="sub">{entry.route}</span></span>
          <PageSettingsButton open={() => {}} />
        </div>
      ))}
    </div>
  );
}
createRoot(document.getElementById('rows')).render(<Rows />);
createRoot(document.getElementById('root')).render(
  <PageSettingsDialog page={pages[2]} pages={pages} folders={[]} host={host} rendering={rendering}
    allowed={{ rename: true, create: true, remove: true }} close={() => {}} />,
);
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="harness.css">' +
  '<style>html,body{margin:0;background:#111}</style></head><body><div id="rows"></div><div id="root"></div>' +
  '<script>window.avb=new Proxy({},{get:()=>async()=>({ok:false,error:{code:"x",message:"x"}})});</script><script src="harness.js"></script></body></html>';

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
// Polls once per frame, at most 600 frames, until the expression yields a value.
const until = (expression) => \`new Promise((resolve) => {
  let frames = 0;
  const step = () => {
    frames += 1;
    const value = (() => { \${expression} })();
    if (value !== undefined) { resolve(value); return; }
    if (frames > 600) { resolve({ error: 'timed out: ' + \${JSON.stringify(expression)} }); return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})\`;
const click = (selector) => \`(() => { const target = [...document.querySelectorAll('\${selector}')].at(-1); target?.click(); return target !== undefined; })()\`;
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const result = {};
  const win = new BrowserWindow({ show: false, width: 1000, height: 900, webPreferences: { backgroundThrottling: false } });
  // A screenshot waits until no animation is running (popups fade in), so it shows the settled state.
  const shot = async (name) => {
    await win.webContents.executeJavaScript(
      until(
        "return document.querySelector('[data-popup-phase=opening]') === null && document.getAnimations().every((each) => each.playState !== 'running') ? true : undefined;",
      ),
    );
    // Two more frames, so the settled state has been painted before it is captured.
    await win.webContents.executeJavaScript('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    fs.writeFileSync(path.join(DIRECTORY, name + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
  };
  try {
    await win.loadFile(path.join(DIRECTORY, 'host.html'));
    result.rows = await win.webContents.executeJavaScript(until(\`
      const rows = [...document.querySelectorAll('[data-row]')];
      if (rows.length < 6 || document.fonts.status !== 'loaded') { return undefined; }
      return rows.map((row) => [row.dataset.row, row.querySelector('[data-central-icon="zap"]') !== null, row.querySelector('.page-server-mark [aria-label]')?.getAttribute('aria-label') ?? '']);
    \`));
    result.placement = await win.webContents.executeJavaScript(until(\`
      const box = (element) => { if (element === null) { return undefined; } const r = element.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
      return [...document.querySelectorAll('[data-row]')].map((row) => {
        const mark = row.querySelector('.page-server-mark [data-page-rendering]');
        const label = row.querySelector('.page-name-line .label');
        return { name: row.dataset.row, row: box(row), label: box(label), mark: box(mark), icon: box(mark?.querySelector('svg') ?? null),
          sub: box(row.querySelector('.sub')), action: box(row.querySelector('.settings-action')), cut: label.scrollWidth > label.clientWidth,
          focusable: mark?.tabIndex === 0, tip: mark?.closest('.tip-anchor')?.querySelector('.info-hint-text')?.textContent ?? '' };
      });
    \`));
    await shot('rows');
    result.field = await win.webContents.executeJavaScript(until(\`
      const trigger = document.querySelector('.page-rendering-mode');
      if (trigger === null) { return undefined; }
      return { label: trigger.textContent, title: trigger.getAttribute('data-tooltip'), selects: document.querySelectorAll('select').length,
        heading: [...document.querySelectorAll('.page-settings-section h3')].map((h) => h.textContent) };
    \`));
    await shot('settings');
    await win.webContents.executeJavaScript(click('.page-rendering-mode'));
    result.options = await win.webContents.executeJavaScript(until(\`
      const options = [...document.querySelectorAll('.dd-popup .dd-option')];
      if (options.length < 2) { return undefined; }
      return options.map((option) => ({ label: option.querySelector('.dd-option-label')?.textContent, title: option.getAttribute('data-tooltip'), icon: option.querySelector('[data-central-icon]')?.dataset.centralIcon }));
    \`));
    await shot('menu');
    await win.webContents.executeJavaScript(\`(() => { [...document.querySelectorAll('.dd-popup .dd-option')].find((o) => o.textContent.includes('(SSR)'))?.click(); return true; })()\`);
    result.adapter = await win.webContents.executeJavaScript(until(\`
      const dialog = document.querySelector('.page-rendering-adapter');
      const diffs = dialog?.querySelectorAll('.ai-diffview') ?? [];
      if (dialog === null || diffs.length < 2) { return undefined; }
      const body = dialog.querySelector('.page-rendering-adapter-body');
      return { title: dialog.querySelector('.page-settings-title')?.textContent, diffs: diffs.length,
        host: dialog.querySelector('.dd-trigger')?.textContent ?? '', confirm: [...dialog.querySelectorAll('button')].map((b) => b.textContent),
        gutter: getComputedStyle(body).scrollbarGutter, wide: body.scrollWidth > body.clientWidth, calls: [...window.calls] };
    \`));
    await shot('adapter');
    await win.webContents.executeJavaScript(\`(() => { [...document.querySelectorAll('.page-rendering-adapter button.primary')].at(-1)?.click(); return true; })()\`);
    result.after = await win.webContents.executeJavaScript(until(\`
      return document.querySelector('.page-rendering-adapter') === null ? [...window.calls] : undefined;
    \`));
    console.log('RESULT ' + JSON.stringify(result));
  } catch (error) {
    console.log('RESULT ' + JSON.stringify({ error: String(error && error.stack || error) }));
  }
  win.destroy();
  app.exit(0);
});
`;

function check(output) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) {
      failures.push(message);
    }
  };
  for (const key of ['rows', 'placement', 'field', 'options', 'adapter', 'after']) {
    if (output[key]?.error !== undefined) {
      failures.push(`${key}: ${output[key].error}`);
      return failures;
    }
  }
  expect(
    JSON.stringify(output.rows) ===
      JSON.stringify([
        ['index.astro', false, ''],
        ['live.astro', true, 'Built on each visit'],
        ['about.astro', false, ''],
        ['a-page-whose-name-runs-far-past-the-panel-width.astro', true, 'Built on each visit'],
        ['blog/[slug].astro', true, 'Built on each visit'],
        ['posts/[...slug].astro', true, 'Built on each visit'],
      ]),
    `only the page built on each visit carries the server mark: ${JSON.stringify(output.rows)}`,
  );
  for (const row of output.placement.filter((each) => each.mark !== undefined)) {
    const detail = JSON.stringify(row);
    const centre = (box) => (box.top + box.bottom) / 2;
    expect(row.mark.left >= row.label.right && row.mark.left - row.label.right <= 6, `${row.name}: the mark sits straight after the name: ${detail}`);
    expect(Math.abs(centre(row.icon) - centre(row.label)) <= 0.5, `${row.name}: the mark is centred on the name's line: ${detail}`);
    expect(row.mark.bottom <= row.sub.top, `${row.name}: the mark never reaches the route beneath: ${detail}`);
    expect(row.mark.right <= row.action.left, `${row.name}: the mark stays left of the row's actions: ${detail}`);
    expect(row.mark.right <= row.row.right, `${row.name}: the mark is never pushed out of the row: ${detail}`);
    expect(row.focusable, `${row.name}: the mark takes keyboard focus for its tooltip: ${detail}`);
    expect(row.tip === 'Built on each visit', `${row.name}: the tooltip says it in plain words: ${detail}`);
  }
  const long = output.placement.find((row) => row.name.startsWith('a-page-whose'));
  expect(long?.cut === true, `a long name is cut with an ellipsis before the mark: ${JSON.stringify(long)}`);
  expect(
    JSON.stringify(output.placement.filter((row) => row.mark === undefined).map((row) => row.name)) === JSON.stringify(['index.astro', 'about.astro']),
    `a page built once carries nothing: ${JSON.stringify(output.placement.map((row) => [row.name, row.mark !== undefined]))}`,
  );
  expect(output.field.label.includes('Build once (SSG)'), `the field shows the page's mode: ${output.field.label}`);
  expect(output.field.title?.startsWith('Made once when the site is published') === true, `the field's tooltip explains the mode: ${output.field.title}`);
  expect(output.field.selects === 0, 'no native select is drawn');
  expect(output.field.heading.includes('Rendering'), `the dialog has a Rendering section: ${output.field.heading.join(', ')}`);
  expect(
    JSON.stringify(output.options.map((option) => option.label)) === JSON.stringify(['Build once (SSG)', 'Build on each visit (SSR)']),
    `options: ${JSON.stringify(output.options)}`,
  );
  expect(output.options[1]?.title?.startsWith('Made fresh by a server') === true, `the SSR option has its tooltip: ${output.options[1]?.title}`);
  expect(output.options[0]?.icon === 'file', `the SSG option carries the page icon: ${output.options[0]?.icon}`);
  expect(output.options[1]?.icon === 'zap', `the SSR option carries the shared built-on-each-visit icon: ${output.options[1]?.icon}`);
  expect(output.adapter.title === 'Add a server adapter', `the adapter dialog opens: ${output.adapter.title}`);
  expect(output.adapter.diffs === 2, 'both files are shown as diffs');
  expect(output.adapter.host === 'Node.js', `an unknown host offers the picker, starting at Node.js: ${output.adapter.host}`);
  expect(output.adapter.gutter === 'stable', 'the dialog body keeps a stable scrollbar gutter');
  expect(!output.adapter.wide, 'the dialog body never scrolls sideways');
  expect(
    JSON.stringify(output.adapter.calls) === JSON.stringify(['plan:undefined']),
    `nothing is written before confirming: ${JSON.stringify(output.adapter.calls)}`,
  );
  expect(JSON.stringify(output.after) === JSON.stringify(['plan:undefined', 'add:node']), `confirming adds the adapter once: ${JSON.stringify(output.after)}`);
  return failures;
}

(async () => {
  let electronPath;
  try {
    electronPath = require('electron');
  } catch {
    electronPath = undefined;
  }
  if (typeof electronPath !== 'string') {
    console.log('page-rendering: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/page-rendering');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  buildSync({
    stdin: { contents: HARNESS, resolveDir: repoPath('.'), loader: 'tsx', sourcefile: 'harness.tsx' },
    bundle: true,
    outfile: path.join(directory, 'harness.js'),
    platform: 'browser',
    format: 'iife',
    jsx: 'automatic',
    logLevel: 'silent',
    loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'file', '.png': 'file' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  // A profile of its own, thrown away afterwards, and the mock keychain: the run never touches the person's Stacki.
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-page-rendering-'));
  const run = spawnSync(electronPath, [probe, '--use-mock-keychain', `--user-data-dir=${profile}`], {
    encoding: 'utf8',
    timeout: 120_000,
    env: environment,
    maxBuffer: 16 * 1024 * 1024,
  });
  fs.rmSync(profile, { recursive: true, force: true });
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  const failures = [];
  if (line === undefined) {
    failures.push(`the browser probe ran\n    ${(run.stderr || run.stdout || '').slice(0, 1500)}`);
  } else {
    const output = JSON.parse(line.slice('RESULT '.length));
    if (output.error !== undefined) {
      failures.push(`the probe ran to the end\n    ${output.error}`);
    } else {
      failures.push(...check(output));
    }
  }
  if (failures.length > 0) {
    console.error(`page-rendering: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`page-rendering: passed  [screenshots in ${directory}]`);
  }
})();

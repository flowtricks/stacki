// Goal: the two lists the owner edits most use the one list editor of the props panel (ListField.tsx) and look it, at
// the right panel's least width (322px): the Frontmatter panel's `features` (a list of records whose fields read
// imports and hold code) and a Select's `options` (words). Each is rows (grip, kind icon, the item's words) with
// + Add item under them, and a row opens the Item dialog: `features` shows heading as a text field, icon as the
// imported picture, and text as a field holding `lorem` as a purple chip, with the one expression the fields cannot
// model kept as code; an option is one plain line of words, never a rich text editor. Nothing runs past the panel.
// An item of long paragraphs shows each one whole, in a dialog that stays inside the window and scrolls.
//
//   node test/renderer/props/listEditorsChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays the panel out. The page is parsed in Node by the
// app's own parser and the Select's props read by the app's own scanner (#dist, built by the gate); a harness bundles
// the real FrontmatterPanel and PropField with the app's styles. The probe opens the list and then its first row by
// pressing them, as a person would, waits for the page to hold still (once per animation frame, bounded), reads the
// rows and the dialog, and saves screenshots to node_modules/.stacki-test/list-editors/.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');
const { parsePage, parsePropSchema } = require('#dist/electron/parse/astroParser.js');

const PANEL_WIDTH_PX = 322;

const PAGE = `---
import featureFocus from "@/assets/icons/focus.svg";
import featureGlobal from "@/assets/icons/global.svg";

const lorem = "Lorem ipsum dolor sit amet";
const features = [
  {
    heading: "User focused",
    icon: featureFocus,
    text: lorem.replace("dolor sit", "<strong>dolor sit</strong>"),
  },
  { heading: "Global", icon: featureGlobal, text: lorem },
  { heading: "Fast", icon: featureGlobal, text: lorem },
];
---
{features.map((feature) => <p>{feature.heading}{lorem}</p>)}
`;

const HARNESS = (file, optionsField, projectPath) => `
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import './src/app/styles.css';
import './src/features/style/tokens.css';
import { FrontmatterPanel } from './src/features/props/SourcePanels';
import PropField from './src/features/props/PropField';
import GlobalTooltip from './src/ui/GlobalTooltip';
const file = ${JSON.stringify(file)};
const optionsField = ${JSON.stringify(optionsField)};
const noop = () => undefined;
const host = {
  file,
  pagePath: 'src/pages/index.astro',
  components: [],
  apply: () => undefined,
  resolve: async (spec) => (spec.startsWith('@/') ? 'src/' + spec.slice(2) : undefined),
  readText: async () => undefined,
  findFiles: async () => [],
  thumbnailPath: () => undefined,
  openFile: noop,
  openPackages: noop,
  selectNode: noop,
  openCode: noop,
};
function Options() {
  const [value, setValue] = useState({ type: 'expr', value: '["Designer", "Developer", "Producer", "Something else"]' });
  return <PropField field={optionsField} value={value} onChange={setValue} />;
}
createRoot(document.getElementById('panel-features')).render(<FrontmatterPanel frontmatterManager={host} onOpenCode={noop} projectPath={${JSON.stringify(projectPath)}} frontmatterSource="" />);
createRoot(document.getElementById('panel-options')).render(<Options />);
const paragraph = 'We source only the finest solid hardwoods, hand-selecting black walnut, white oak and hard maple. '.repeat(3).trim();
const member = (name) => ({ name, type: 'string', optional: false });
const stagesField = { name: 'stages', type: 'code', codeKind: 'array', optional: true, shapeIsList: true, shape: ['title', 'lead', 'second', 'third', 'fourth', 'fifth', 'sixth', 'last'].map(member) };
function Stages() {
  const item = 'title: "Selecting", ' + ['lead', 'second', 'third', 'fourth', 'fifth', 'sixth', 'last'].map((name) => name + ': ' + JSON.stringify(paragraph)).join(', ');
  const [value, setValue] = useState({ type: 'expr', value: '[{ ' + item + ' }]' });
  return <PropField field={stagesField} value={value} onChange={setValue} />;
}
createRoot(document.getElementById('panel-stages')).render(<Stages />);
createRoot(document.getElementById('tips')).render(<GlobalTooltip />);
`;

const HOST =
  '<!doctype html><html class="theme-dark"><head><meta charset="utf-8"><link rel="stylesheet" href="harness.css">' +
  `<style>html,body{margin:0;background:#111}.panel{width:${PANEL_WIDTH_PX}px;min-height:520px;padding:12px 0;margin:0 0 16px;background:var(--bg-panel);position:relative}</style></head><body>` +
  '<div class="panel panel-section" id="panel-features"></div><div class="panel panel-section" id="panel-options"></div><div class="panel panel-section" id="panel-stages"></div><div id="tips"></div>' +
  // Main's side: no listing of the project's files, and imports resolved as the app's resolver would (`@/` is src/), so
  // the icon's picture is found through its import alone.
  '<script>window.avb=new Proxy({resolveSourcePath:async({spec})=>({ok:true,rel:spec.replace(/^@\\//,"src/")}),listAssets:async()=>({entries:[]}),onAssetsChanged:()=>()=>{}},{get:(own,key)=>own[key]??(async()=>({ok:false,error:{code:"x",message:"x"}}))});</script><script src="harness.js"></script></body></html>';

// Presses: the features disclosure, then a row's words, as a person opens an item.
const OPEN_FEATURES = `(() => { const row = document.querySelector('[data-fm-variable="features"] .fm-row-main'); if (row === null) { return 'no features row'; } row.click(); return 'opened'; })()`;
const OPEN_ITEM = (id) => `(() => {
  const words = document.querySelector('#panel-${id} .list-field-row .list-field-text');
  if (words === null) { return 'no row to open'; }
  words.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
  words.click();
  return 'opened';
})()`;
const CLOSE_ITEM = `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`;

const MEASURE = (id) => `new Promise((resolve) => {
  let frames = 0;
  let last = '';
  const box = (element) => element.getBoundingClientRect();
  const measure = () => {
    frames += 1;
    const panel = document.getElementById('panel-${id}');
    const editor = document.querySelector('.list-item-editor');
    const shape = panel.scrollHeight + ':' + document.querySelectorAll('*').length;
    if (shape === last && document.fonts.status === 'loaded' && frames > 3) {
      const limit = box(panel).right;
      const wide = [...panel.querySelectorAll('*')].filter((element) => element.closest('.cm-scroller') === null && box(element).width > 0 && box(element).right > limit + 0.5).slice(0, 8).map((element) => element.tagName.toLowerCase() + '.' + String(element.className).split(' ').join('.'));
      const rows = [...panel.querySelectorAll('.list-field-row')].map((row) => row.querySelector('.list-field-text') === null ? row.textContent.trim() : row.querySelector('.list-field-text').textContent.trim());
      const labels = editor === null ? [] : [...editor.querySelectorAll('.prop-label')].map((label) => label.textContent.trim());
      const rect = box(panel);
      const top = Math.max(0, editor === null ? rect.top : Math.min(rect.top, box(editor).top));
      const bottom = Math.min(innerHeight, editor === null ? rect.bottom : Math.max(rect.bottom, box(editor).bottom));
      resolve({
        wide, rows, labels,
        records: panel.querySelectorAll('.fm-records').length,
        editor: editor !== null,
        rich: editor === null ? 0 : editor.querySelectorAll('.html-field, .inline-html-field').length,
        chips: editor === null ? [] : [...editor.querySelectorAll('.expr-chip, .cm-chip')].map((chip) => chip.textContent.trim()),
        code: editor === null ? '' : editor.textContent,
        onScreen: editor === null || (box(editor).top >= 0 && box(editor).bottom <= innerHeight),
        scrolls: editor !== null && editor.scrollHeight > editor.clientHeight,
        boxes: editor === null ? [] : [...editor.querySelectorAll('input, textarea')].map((field) => ({ tag: field.tagName, whole: field.scrollHeight <= field.clientHeight + 1 })),
        rect: { x: Math.floor(rect.left), y: Math.floor(top), width: Math.ceil(Math.max(rect.width, editor === null ? 0 : box(editor).right - rect.left)), height: Math.ceil(bottom - top) },
      });
      return;
    }
    last = shape;
    if (frames > 600) { resolve({ error: 'the panel did not settle' }); return; }
    requestAnimationFrame(step);
  };
  const step = () => { try { measure(); } catch (error) { resolve({ error: String((error && error.stack) || error) }); } };
  requestAnimationFrame(step);
})`;

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const STEPS = ${JSON.stringify([
  { shot: 'features-list', panel: 'features', run: OPEN_FEATURES },
  { shot: 'features-item', panel: 'features', run: OPEN_ITEM('features') },
  { shot: 'options-list', panel: 'options', run: CLOSE_ITEM },
  { shot: 'options-item', panel: 'options', run: OPEN_ITEM('options') },
  { shot: 'stages-list', panel: 'stages', run: `${CLOSE_ITEM}; document.getElementById('panel-stages').scrollIntoView({ block: 'end' })` },
  { shot: 'stages-item', panel: 'stages', run: OPEN_ITEM('stages') },
])};
const MEASURES = ${JSON.stringify({ features: MEASURE('features'), options: MEASURE('options'), stages: MEASURE('stages') })};
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const results = [];
  const win = new BrowserWindow({ show: false, width: 420, height: 1200, webPreferences: { backgroundThrottling: false } });
  try {
    await win.loadFile(path.join(DIRECTORY, 'host.html'));
    for (const step of STEPS) {
      const ran = await win.webContents.executeJavaScript(step.run);
      const measured = await win.webContents.executeJavaScript(MEASURES[step.panel]);
      if (measured.rect !== undefined) {
        const image = await capturePageRetrying(win.webContents, measured.rect);
        fs.writeFileSync(path.join(DIRECTORY, step.shot + '.png'), image.toPNG());
      }
      results.push({ shot: step.shot, ran: typeof ran === 'string' ? ran : 'opened', ...measured });
    }
    console.log('RESULT ' + JSON.stringify({ results }));
  } catch (error) {
    console.log('RESULT ' + JSON.stringify({ error: String((error && error.stack) || error) }));
  }
  app.exit(0);
});
`;

function check(result) {
  const failures = [];
  const at = result.shot;
  if (result.ran !== 'opened') {
    failures.push(`${at}: ${result.ran}`);
  }
  if (result.wide.length > 0) {
    failures.push(`${at}: wider than the panel: ${result.wide.join(', ')}`);
  }
  switch (at) {
    case 'features-list':
      if (result.records > 0) {
        failures.push('features-list: the invented records editor is still drawn');
      }
      if (result.rows.join(' | ') !== 'User focused | Global | Fast') {
        failures.push(`features-list: the rows read ${result.rows.join(' | ')}`);
      }
      break;
    case 'features-item':
      if (!result.editor) {
        failures.push('features-item: the row did not open the Item dialog');
      } else {
        for (const name of ['heading', 'icon', 'text']) {
          if (!result.labels.some((label) => label.startsWith(name))) {
            failures.push(`features-item: no ${name} field (${result.labels.join(', ')})`);
          }
        }
        if (!result.code.includes('focus.svg') || /not found/i.test(result.code)) {
          failures.push('features-item: the icon is not its imported picture');
        }
        if (!result.code.includes('lorem.replace')) {
          failures.push('features-item: the expression is not shown as code');
        }
      }
      break;
    case 'options-list':
      if (result.rows.join(' | ') !== 'Designer | Developer | Producer | Something else') {
        failures.push(`options-list: the rows read ${result.rows.join(' | ')}`);
      }
      break;
    case 'options-item':
      if (!result.editor) {
        failures.push('options-item: the row did not open the Item dialog');
      } else if (result.rich > 0) {
        failures.push('options-item: an option opened a rich text editor');
      }
      break;
    case 'stages-list':
      break;
    case 'stages-item':
      if (result.boxes.map((field) => field.tag).join(' ') !== `INPUT${' TEXTAREA'.repeat(7)}`) {
        failures.push(`stages-item: a short title is a line and each paragraph a box, not ${JSON.stringify(result.boxes)}`);
      }
      if (!result.boxes.every((field) => field.whole)) {
        failures.push('stages-item: a paragraph is cut off');
      }
      if (!result.onScreen) {
        failures.push('stages-item: the dialog runs past the window');
      }
      if (!result.scrolls) {
        failures.push('stages-item: fields taller than the window do not scroll');
      }
      break;
    default:
      failures.push(`unknown step ${at}`);
  }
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
    console.log('list-editors: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/list-editors');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  // The page's two icons, on disk where its imports point, so their thumbnails draw.
  fs.mkdirSync(path.join(directory, 'src/assets/icons'), { recursive: true });
  fs.writeFileSync(
    path.join(directory, 'src/assets/icons/focus.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#f59e0b"/></svg>',
  );
  fs.writeFileSync(
    path.join(directory, 'src/assets/icons/global.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="3" fill="#3b82f6"/></svg>',
  );
  const parsed = parsePage(PAGE, { locs: true });
  if (parsed.editable !== true) {
    throw new Error(`Assertion failed: the page parses (${parsed.reason})`);
  }
  const select = fs.readFileSync(repoPath('test/fixtures/mixedList/src/components/Select.astro'), 'utf8');
  const optionsField = parsePropSchema(select).find((field) => field.name === 'options');
  if (optionsField === undefined) {
    throw new Error('Assertion failed: the Select declares options');
  }
  buildSync({
    stdin: {
      contents: HARNESS({ source: PAGE, model: parsed.model }, optionsField, directory),
      resolveDir: repoPath('.'),
      loader: 'tsx',
      sourcefile: 'harness.tsx',
    },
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
  const run = spawnSync(electronPath, [probe], { encoding: 'utf8', timeout: 120_000, env: environment, maxBuffer: 16 * 1024 * 1024 });
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  const failures = [];
  if (line === undefined) {
    failures.push(`the browser probe ran\n    ${(run.stderr || run.stdout || '').slice(0, 1500)}`);
  } else {
    const output = JSON.parse(line.slice('RESULT '.length));
    if (output.error !== undefined) {
      failures.push(`the probe ran to the end\n    ${output.error}`);
    } else {
      for (const result of output.results) {
        failures.push(...(result.error === undefined ? check(result) : [`${result.shot}: ${result.error}`]));
      }
    }
  }
  if (failures.length > 0) {
    console.error(`list-editors: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`list-editors: passed  [screenshots in ${directory}]`);
  }
})();

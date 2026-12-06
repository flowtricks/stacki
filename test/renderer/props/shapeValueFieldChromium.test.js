// Goal: a structured-data prop (a layout's `schema: Record<string, unknown> | Record<string, unknown>[] | false`) is drawn
// with the props panel's own pieces at the right panel's least width (322px), never a switch of Off, One item and List
// and never an editor of its own: unset it is + Add field; one item is its fields, stacked as an object prop's are,
// `Astro.url.href` kept as code and a nested object a group of the same fields; a list is the list editor's rows, a row
// opening the Item dialog of the same fields; a value that is code is drawn as any prop's expression. A ⋯ on the label
// row switches between one item and a list. Nothing runs past the panel, and no loose "Bind to data…" link sits under
// the field (binding is the label's dot and {} button).
//
//   node test/renderer/props/shapeValueFieldChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays the panel out. The prop's field comes from the
// app's own prop model (#dist, built by the gate) for a BaseLayout-like component; a harness bundles the real PropField
// with the app's styles into one panel per state. The probe opens a list row by pressing it, as a person would, waits
// (once per animation frame, bounded) for the page to hold still, reads what is drawn, and saves screenshots to
// node_modules/.stacki-test/shape-value-field-chromium/.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');
const { readPropModel } = require('#dist/electron/parse/propModel/readPropModel.js');
const { schemaFieldsOf } = require('#dist/shared/properties/propModelSchema.js');

const PANEL_WIDTH_PX = 322;

const COMPONENT = `---
interface Props {
  /** JSON-LD structured data for search engines (schema.org). */
  schema?: Record<string, unknown> | Record<string, unknown>[] | false;
}
const { schema } = Astro.props;
---
<head />
`;

const ONE = `{
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  name: "East Austin Clinic",
  url: Astro.url.href,
  rating: 4.8,
  acceptsReservations: true,
  address: {
    "@type": "PostalAddress",
    streetAddress: "100 Main St",
  },
}`;
const LIST = `[
  {
    "@type": "Question",
    name: "Do you take walk-ins?",
    acceptedAnswer: { "@type": "Answer", text: "Yes, every weekday." },
  },
  {
    "@type": "Question",
    name: "Is parking free?",
  },
]`;

const STATES = [
  { id: 'empty', value: undefined, open: false },
  { id: 'one', value: { type: 'expr', value: ONE }, open: false },
  { id: 'list', value: { type: 'expr', value: LIST }, open: false },
  { id: 'item', value: { type: 'expr', value: LIST }, open: true },
  { id: 'code', value: { type: 'expr', value: 'clinicSchema' }, open: false },
];

const HARNESS = (field) => `
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import './src/app/styles.css';
import './src/features/style/tokens.css';
import PropField from './src/features/props/PropField';
import GlobalTooltip from './src/ui/GlobalTooltip';
const field = ${JSON.stringify(field)};
const states = ${JSON.stringify(STATES)};
function Field({ start }) {
  const [value, setValue] = useState(start);
  window.__written = window.__written ?? [];
  return <PropField field={field} value={value} onChange={(next) => { window.__written.push(next); setValue(next); }} />;
}
for (const state of states) {
  createRoot(document.getElementById('panel-' + state.id)).render(<Field start={state.value} />);
}
createRoot(document.getElementById('tips')).render(<GlobalTooltip />);
`;

const HOST =
  '<!doctype html><html class="theme-dark"><head><meta charset="utf-8"><link rel="stylesheet" href="harness.css">' +
  `<style>html,body{margin:0;background:#111}.panel{width:${PANEL_WIDTH_PX}px;padding:12px 0;margin:0 0 16px;background:var(--bg-panel)}</style></head><body>` +
  STATES.map((state) => `<div class="panel panel-section" id="panel-${state.id}"></div>`).join('') +
  '<div id="tips"></div>' +
  '<script>window.avb=new Proxy({},{get:()=>async()=>({ok:false,error:{code:"x",message:"x"}})});</script><script src="harness.js"></script></body></html>';

// Opens the list's first row, as a person opens an item.
const OPEN_ITEM = `(() => {
  const words = document.querySelector('#panel-item .list-field-row .list-field-text');
  if (words === null) { return 'no row to open'; }
  words.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
  words.click();
  return 'opened';
})()`;

const MEASURE = (id) => `new Promise((resolve) => {
  let frames = 0;
  // The window draws only what fits on the display, so each panel is brought to the top before it is captured.
  window.scrollTo(0, Math.max(0, document.getElementById('panel-${id}').offsetTop - 220));
  let last = '';
  const box = (element) => element.getBoundingClientRect();
  const measure = () => {
    frames += 1;
    const panel = document.getElementById('panel-${id}');
    const shape = panel.scrollHeight + ':' + panel.querySelectorAll('*').length;
    if (shape === last && document.fonts.status === 'loaded' && frames > 3) {
      const limit = box(panel).right;
      const wide = [...panel.querySelectorAll('*')].filter((element) => box(element).width > 0 && box(element).right > limit + 0.5).slice(0, 8).map((element) => element.tagName.toLowerCase() + '.' + String(element.className).split(' ').join('.'));
      const editor = '${id}' === 'item' ? document.querySelector('.list-item-editor') : null;
      const scope = editor ?? panel;
      const words = [...panel.querySelectorAll('button')].map((button) => button.textContent.trim()).filter((text) => text !== '');
      const rect = box(panel);
      const bottom = editor === null ? rect.bottom : Math.max(rect.bottom, box(editor).bottom);
      const top = editor === null ? rect.top : Math.min(rect.top, box(editor).top);
      resolve({
        wide, words,
        segments: [...panel.querySelectorAll('.bool-seg button, .u-segmented-button')].map((button) => button.textContent.trim()),
        more: panel.querySelector('.shape-more .more-menu-button') !== null,
        add: panel.querySelector('.shape-add-field') !== null,
        labels: [...scope.querySelectorAll('.prop-label')].map((label) => label.textContent.trim()),
        rows: [...panel.querySelectorAll('.list-field-row .list-field-text')].map((row) => row.textContent.trim()),
        text: scope.textContent,
        rect: { x: Math.floor(rect.left), y: Math.floor(top), width: Math.ceil(rect.width), height: Math.ceil(bottom - top) },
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
const STATES = ${JSON.stringify(STATES.map((state) => ({ id: state.id, open: state.open })))};
const MEASURES = ${JSON.stringify(Object.fromEntries(STATES.map((state) => [state.id, MEASURE(state.id)])))};
const OPEN_ITEM = ${JSON.stringify(OPEN_ITEM)};
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const results = [];
  const win = new BrowserWindow({ show: false, width: 360, height: 2400, webPreferences: { backgroundThrottling: false } });
  try {
    await win.loadFile(path.join(DIRECTORY, 'host.html'));
    for (const state of STATES) {
      const opened = state.open ? await win.webContents.executeJavaScript(OPEN_ITEM) : await win.webContents.executeJavaScript("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) && undefined");
      const measured = await win.webContents.executeJavaScript(MEASURES[state.id]);
      if (measured.rect !== undefined) {
        const image = await capturePageRetrying(win.webContents, measured.rect);
        fs.writeFileSync(path.join(DIRECTORY, state.id + '.png'), image.toPNG());
      }
      results.push({ id: state.id, opened, ...measured });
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
  const at = result.id;
  if (result.wide.length > 0) {
    failures.push(`${at}: wider than the panel: ${result.wide.join(', ')}`);
  }
  // A field's own controls (an on/off switch) are welcome; the shape is never a switch of its own.
  if (result.segments.some((word) => word === 'One item' || word === 'List' || word === 'Off')) {
    failures.push(`${at}: the shape is a segmented switch (${result.segments.join(', ')})`);
  }
  if (result.words.some((word) => word.startsWith('Bind to data'))) {
    failures.push(`${at}: a loose Bind to data… link sits under the field`);
  }
  switch (result.id) {
    case 'empty':
      if (!result.add) {
        failures.push('empty: no + Add field');
      }
      if (!result.more) {
        failures.push('empty: no ⋯ on the label row');
      }
      break;
    case 'one':
      for (const name of ['@context', '@type', 'name', 'url', 'rating', 'acceptsReservations', 'address']) {
        if (!result.labels.some((label) => label.startsWith(name)) && !result.text.includes(name)) {
          failures.push(`one: no ${name} field (${result.labels.join(', ')})`);
        }
      }
      if (!result.text.includes('Astro.url.href')) {
        failures.push('one: the code field is not kept as code');
      }
      break;
    case 'list':
      if (result.rows.join(' | ') !== 'Do you take walk-ins? | Is parking free?') {
        failures.push(`list: the rows read ${result.rows.join(' | ')}`);
      }
      break;
    case 'item':
      if (result.opened !== 'opened') {
        failures.push(`item: ${result.opened}`);
      } else if (!result.text.includes('acceptedAnswer')) {
        failures.push(`item: the item's fields are not drawn (${result.labels.join(', ')})`);
      }
      break;
    case 'code':
      if (!result.text.includes('clinicSchema')) {
        failures.push('code: the expression is not shown');
      }
      if (result.add) {
        failures.push('code: code is drawn as fields');
      }
      break;
    default:
      failures.push(`unknown state ${result.id}`);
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
    console.log('shape-value-field: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/shape-value-field-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  const field = schemaFieldsOf(readPropModel(COMPONENT)).find((entry) => entry.name === 'schema');
  if (field === undefined || field.valueType?.kind !== 'shape') {
    throw new Error('Assertion failed: the schema prop reads as structured data');
  }
  buildSync({
    stdin: { contents: HARNESS(field), resolveDir: repoPath('.'), loader: 'tsx', sourcefile: 'harness.tsx' },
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
        failures.push(...(result.error === undefined ? check(result) : [`${result.id}: ${result.error}`]));
      }
    }
  }
  if (failures.length > 0) {
    console.error(`shape-value-field: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`shape-value-field: passed  [screenshots in ${directory}]`);
  }
})();

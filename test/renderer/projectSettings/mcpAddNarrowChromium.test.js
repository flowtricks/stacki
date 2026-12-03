// Goal: the MCP view's add row never cuts its placeholder short. At the Settings panel's narrow width (380px) the row
// wraps, the provider dropdown and Add on the first line and the paste field alone on the second; at a wide width the
// three sit on one line. In both, the placeholder fits inside the field, nothing is wider than the view, the header's
// `{}` switch ends the header row, and no (i) mark is drawn.
//
//   node test/renderer/projectSettings/mcpAddNarrowChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays the row out and measures text. A harness bundles
// the real ProjectSettingsPanel with styles.css over a stand-in `window.avb` (a project with no servers and one server
// only in Codex), opens the MCP view, and is loaded in one hidden window resized to each width in turn. For each width
// the probe waits (polling once per animation frame, bounded) until the add row has drawn and holds still for a frame,
// then measures the placeholder with a canvas in the placeholder's own computed font against the field's content box.
// Nothing waits a fixed time. Screenshots are written to node_modules/.stacki-test/mcp-add-narrow/.
//
// The dropdown's height follows the system font's line box (Segoe UI's is 16px at 12px where San Francisco's is 14px),
// so "Add is on the dropdown's line" compares the two middles, not their tops: a fixed tolerance on the tops failed on
// Windows, where the dropdown is 30px tall and the centred Add sits 3px below its top. A last pass re-measures the
// narrow width with that taller line box, so the check holds whatever font the machine has.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

/** The panel's narrowest common width, and a wide one. */
const WIDTHS_PX = [380, 640];
const NARROW_PX = 380;
/** A line box as tall as Segoe UI's at the dropdown's 12px, the tallest of the system fonts the app runs on. */
const LINE_TALL_PX = 16;

const HARNESS = `
import { createRoot } from 'react-dom/client';
import './src/app/styles.css';
import ProjectSettingsPanel from './src/features/projectSettings/ProjectSettingsPanel';

const revision = (letter) => letter.repeat(64);
window.avb = {
  readMcp: async () => ({ ok: true, value: { revision: revision('a'), exists: true, servers: [] } }),
  readMcpText: async () => ({ ok: true, value: { revision: revision('a'), exists: true, text: '{\\n  "mcpServers": {}\\n}\\n' } }),
  readMcpCodex: async () => ({
    state: 'ready',
    revision: revision('b'),
    servers: [{ name: 'only_codex', status: 'server', summary: { transport: 'http', host: 'example.com', headers: [], secretNames: [] } }],
  }),
  listSecrets: async () => ({ ok: false, error: { code: 'denied', message: 'stand-in' } }),
};
createRoot(document.getElementById('root')).render(
  <div className="panel" style={{ width: '100vw', height: '100vh' }}>
    <ProjectSettingsPanel projectPath="/project" views={['mcp']} renderInstructions={() => undefined} />
  </div>,
);
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="harness.css">' +
  '<style>html,body{margin:0;background:#111}</style></head><body><div id="root"></div><script src="harness.js"></script></body></html>';

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const WIDTHS = ${JSON.stringify(WIDTHS_PX)};
const NARROW = ${JSON.stringify(NARROW_PX)};
const LINE_TALL = ${JSON.stringify(LINE_TALL_PX)};
const OPEN = \`new Promise((resolve) => {
  let frames = 0;
  const step = () => {
    frames += 1;
    const link = document.querySelector('.settings-link');
    if (link !== null) {
      link.click();
      resolve(true);
      return;
    }
    if (frames > 600) {
      resolve(false);
      return;
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})\`;
const MEASURE = \`new Promise((resolve) => {
  let frames = 0;
  let last = '';
  const step = () => {
    frames += 1;
    const input = document.querySelector('.mcp-add-input');
    const view = document.querySelector('.mcp');
    const box = (element) => element.getBoundingClientRect();
    const shape = input === null || view === null ? '' : JSON.stringify([box(input), box(view)]);
    if (input !== null && shape === last && document.fonts.status === 'loaded') {
      const style = getComputedStyle(input, '::placeholder');
      const context = document.createElement('canvas').getContext('2d');
      context.font = style.fontStyle + ' ' + style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
      const inputStyle = getComputedStyle(input);
      const room = input.clientWidth - parseFloat(inputStyle.paddingLeft) - parseFloat(inputStyle.paddingRight);
      const provider = document.querySelector('.mcp-add-provider');
      const add = document.querySelector('.mcp-add-button');
      const limit = box(view).right;
      const toggle = document.querySelector('[data-mcp-code-toggle]');
      resolve({
        placeholder: input.placeholder,
        textWidth: context.measureText(input.placeholder).width,
        room,
        inputTop: box(input).top,
        providerTop: box(provider).top,
        providerBottom: box(provider).bottom,
        providerMiddle: (box(provider).top + box(provider).bottom) / 2,
        addTop: box(add).top,
        addMiddle: (box(add).top + box(add).bottom) / 2,
        addRight: box(add).right,
        rowRight: box(document.querySelector('.mcp-add')).right,
        wide: [...view.querySelectorAll('*')].filter((element) => box(element).right > limit + 0.5).slice(0, 10).map((element) => element.tagName.toLowerCase() + '.' + String(element.className)),
        toggleLast: toggle !== null && toggle.parentElement.lastElementChild === toggle && toggle.parentElement.classList.contains('seo-head-row'),
        infoMarks: view.querySelectorAll('.settings-info').length,
        tabs: view.querySelectorAll('[role="tab"], [role="tablist"]').length,
      });
      return;
    }
    last = shape;
    if (frames > 600) {
      resolve({ error: 'the add row did not settle' });
      return;
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})\`;
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const results = [];
  const win = new BrowserWindow({ show: false, width: WIDTHS[0], height: 700, webPreferences: { backgroundThrottling: false } });
  try {
    await win.loadFile(path.join(DIRECTORY, 'host.html'));
    if (!(await win.webContents.executeJavaScript(OPEN))) {
      throw new Error('the Settings root never listed MCP');
    }
    for (const width of WIDTHS) {
      win.setContentSize(width, 700);
      const measured = await win.webContents.executeJavaScript(MEASURE);
      fs.writeFileSync(path.join(DIRECTORY, 'width-' + width + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
      results.push({ width, ...measured });
    }
    // The dropdown's line box as another system font draws it (see the method above).
    win.setContentSize(NARROW, 700);
    await win.webContents.insertCSS('.dd-trigger { line-height: ' + LINE_TALL + 'px; }');
    results.push({ width: NARROW, lineTall: true, ...(await win.webContents.executeJavaScript(MEASURE)) });
    console.log('RESULT ' + JSON.stringify({ results }));
  } catch (error) {
    console.log('RESULT ' + JSON.stringify({ error: String((error && error.stack) || error) }));
  }
  win.destroy();
  app.exit(0);
});
`;

function check(result) {
  const failures = [];
  const at = result.lineTall === true ? `${result.width}px with a ${LINE_TALL_PX}px line` : `${result.width}px`;
  if (result.textWidth > result.room) {
    failures.push(`${at}: the placeholder "${result.placeholder}" (${Math.ceil(result.textWidth)}px) is cut short in a ${Math.floor(result.room)}px field`);
  }
  if (result.width === NARROW_PX) {
    if (!(result.inputTop >= result.providerBottom)) {
      failures.push(`${at}: the paste field is not on its own line below the dropdown`);
    }
    if (!(result.addTop < result.providerBottom)) {
      failures.push(`${at}: Add is not on the dropdown's line`);
    }
    if (Math.abs(result.addMiddle - result.providerMiddle) > 1) {
      failures.push(`${at}: Add is not centred on the dropdown's line (${result.addMiddle} against ${result.providerMiddle})`);
    }
  } else if (Math.abs(result.inputTop - result.providerTop) > 6) {
    failures.push(`${at}: the row wraps although it has room`);
  }
  if (result.addRight > result.rowRight + 0.5) {
    failures.push(`${at}: Add sticks out of the row`);
  }
  if (result.wide.length > 0) {
    failures.push(`${at}: wider than the view: ${result.wide.join(', ')}`);
  }
  if (!result.toggleLast) {
    failures.push(`${at}: the \`{}\` switch does not end the header row`);
  }
  if (result.infoMarks !== 0) {
    failures.push(`${at}: ${result.infoMarks} (i) marks are drawn`);
  }
  if (result.tabs !== 0) {
    failures.push(`${at}: Servers/JSON tabs are drawn`);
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
    console.log('mcp-add-narrow: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/mcp-add-narrow');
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
        if (result.error === undefined) {
          failures.push(...check(result));
        } else {
          failures.push(`${result.width}px: ${result.error}`);
        }
      }
    }
  }
  if (failures.length > 0) {
    console.error(`mcp-add-narrow: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`mcp-add-narrow: passed  [screenshots in ${directory}]`);
  }
})();

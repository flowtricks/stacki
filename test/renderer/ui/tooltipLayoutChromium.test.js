// Goal: every tooltip is as wide as its words, whoever draws it. The Components panel's "New component" tip was a strip
// 24px wide and 877px tall: the control's box ({ left, width, top, bottom }) was spread on the tip as its style, so the tip
// took the button's width and both of its vertical edges, and the words ran out of it. The other callers of the same hook
// (a Navigator row's mark, an app's place pill, a conditional prop's mark) made the same mistake.
// Held here: a short tip is one line in a box that fits it, a sentence wraps at the reading width, a long unbroken word
// breaks and stays in the box, a tip keeps its own line breaks, and every tip is inside the window, clear of the control it
// names, with its arrow at the control's centre, for a control at each corner, left to right and right to left.
//
//   node test/renderer/ui/tooltipLayoutChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays a tip out (jsdom answers zeros, which is how this passed
// every suite). The harness bundles the real components and stylesheets. Its `.tip-anchor` wrappers are `display: contents`
// here, because infoHint.css comes after styles.css, unlike in the app: a tip must find its control either way. Each control
// is entered with a `mouseover`; the probe waits for its tip once per animation frame (bounded), then reads the boxes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { buildSync } = require('esbuild');
const { runElectronProbe } = require('../../helpers/electronProbe.js');
const { repoPath } = require('../../helpers/sources.js');

const WINDOW_PX = { width: 900, height: 600 };
// The room a fitted tip keeps to the window's edges (TOOLTIP_EDGE_MARGIN_PX) and its reading width (styles.css, 20rem).
const EDGE_MARGIN_PX = 8;
const TIP_WIDTH_PX_MAX = 320;
const SENTENCE = 'This says what the control does, when to use it and what happens to the page afterwards, so it has to wrap at the reading width of a tip.';
const LONG_WORD = `/Users/someone/${'averylongfoldernamewithoutaspace'.repeat(6)}.astro`;
const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

const CASES = [
  { name: 'palette', selector: '#palette .panel-header button', shape: 'line' },
  { name: 'navigator-mark', selector: '#mark [data-status="empty"]', shape: 'any' },
  { name: 'app-place', selector: '#pill .apps-place-pill', shape: 'any' },
  { name: 'variant-condition', selector: '#condition .variant-condition-mark', shape: 'two-lines' },
  ...CORNERS.flatMap((corner) => [
    { name: `short ${corner}`, selector: `#${corner}`, text: 'Undo', shape: 'line' },
    { name: `sentence ${corner}`, selector: `#${corner}`, text: SENTENCE, shape: 'wrapped' },
    { name: `long word ${corner}`, selector: `#${corner}`, text: LONG_WORD, shape: 'wrapped' },
  ]),
];

const HARNESS = `
import { createRoot } from 'react-dom/client';
import './src/app/styles.css';
import GlobalTooltip from './src/ui/GlobalTooltip';
import PalettePanel from './src/features/palette/PalettePanel';
import NodeStatus from './src/features/structure/NodeStatus';
import { AppPlacePills, NO_APP_PLACE_FACTS } from './src/features/apps/appPlaces';
import { VariantConditionMark } from './src/features/componentProperties/PropertyVariants';
const noop = () => undefined;
const plan = () => ({ values: [], props: [], moved: { imports: [], code: '' }, parent: { imports: [], extraFrontmatter: '' } });
const render = (id, element) => createRoot(document.getElementById(id)).render(element);
render('palette', <PalettePanel components={[]} devUrl={undefined} trailingSlash="ignore" onInsert={noop} onCreateComponent={noop}
  createFrom={{ kind: 'ready', label: 'the selection', plan, name: 'Card' }} />);
render('mark', <NodeStatus node={{ id: 'a', kind: 'element', name: 'div', props: {}, children: [] }} rendersNothing hidden={false} inert={false} />);
render('pill', <AppPlacePills app={{ lock: { source: { kind: 'local' } } }} facts={NO_APP_PLACE_FACTS} />);
render('condition', <VariantConditionMark lines={['variant: play, close', 'size: large']} />);
render('tips', <GlobalTooltip />);
`;

const HOST = `<!doctype html><html class="theme-dark"><head><meta charset="utf-8"><link rel="stylesheet" href="harness.css"><style>
html,body{margin:0;height:100%;background:#111}
#palette{position:absolute;left:60px;top:40px;width:260px;height:200px;display:flex}
#mark{position:absolute;left:400px;top:80px}#pill{position:absolute;left:500px;top:80px}#condition{position:absolute;left:640px;top:80px}
.corner{position:fixed;width:24px;height:24px}
#top-left{left:0;top:0}#top-right{right:0;top:0}#bottom-left{left:0;bottom:0}#bottom-right{right:0;bottom:0}
</style></head><body><div id="palette"></div><div id="mark"></div><div id="pill"></div><div id="condition"></div>
${CORNERS.map((corner) => `<button class="corner" id="${corner}"></button>`).join('')}<div id="tips"></div>
<script>window.avb=new Proxy({},{get:()=>async()=>({ok:false,error:{code:'x',message:'x'}})});</script><script src="harness.js"></script></body></html>`;

// Runs in the page: leaves the last control, enters this one, waits for its tip, and reads both boxes and the text's lines.
const MEASURE = async (item) => {
  const framesMax = 3000;
  const until = async (what, read) => {
    for (let frame = 0; frame < framesMax; frame += 1) {
      const value = read();
      if (value !== undefined) {
        return value;
      }
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    throw new Error(`${item.name}: no ${what}`);
  };
  const box = (rect) => ({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height });
  const control = await until('control', () => document.querySelector(item.selector) ?? undefined);
  if (item.text !== undefined) {
    control.dataset.tooltip = item.text;
  }
  document.body.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  await until('empty screen before the tip', () => (document.querySelector('.rail-tooltip') === null ? true : undefined));
  await document.fonts.ready;
  control.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));
  const tip = await until('tip', () => document.querySelector('.rail-tooltip') ?? undefined);
  const range = document.createRange();
  range.selectNodeContents(tip);
  const lines = new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top)));
  const result = {
    name: item.name,
    direction: document.documentElement.dir,
    shape: item.shape,
    tip: box(tip.getBoundingClientRect()),
    text: box(range.getBoundingClientRect()),
    lineCount: lines.size,
    control: box(control.getBoundingClientRect()),
    side: tip.dataset.side,
    arrowPx: Number.parseFloat(tip.style.getPropertyValue('--tip-arrow')),
  };
  control.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
  return result;
};

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const path = require('path');
const { openProbeWindow } = require(${JSON.stringify(repoPath('test/helpers/probeWindow.js'))});
const { installWindowHiding } = require(${JSON.stringify(repoPath('test/helpers/hideWindows.js'))});
installWindowHiding(require('electron'));
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  try {
    const win = openProbeWindow(BrowserWindow, { show: false, ...${JSON.stringify(WINDOW_PX)}, webPreferences: { backgroundThrottling: false } });
    await win.loadFile(path.join(${JSON.stringify(directory)}, 'host.html'));
    const results = [];
    for (const direction of ['ltr', 'rtl']) {
      await win.webContents.executeJavaScript('document.documentElement.dir = ' + JSON.stringify(direction));
      for (const item of ${JSON.stringify(CASES)}) {
        results.push(await win.webContents.executeJavaScript('(' + ${JSON.stringify(MEASURE.toString())} + ')(' + JSON.stringify(item) + ')'));
      }
    }
    console.log('RESULT ' + JSON.stringify({ results }));
  } catch (error) {
    console.log('RESULT ' + JSON.stringify({ error: String((error && error.stack) || error) }));
  }
  app.exit(0);
});
`;

function measureTips(electronPath) {
  const directory = repoPath('node_modules/.stacki-test/tooltip-layout');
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
  // Deleted, not emptied: Electron runs as plain Node when the name is set at all.
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = runElectronProbe(electronPath, [probe], { env: environment });
  const line = (run.stdout ?? '').split('\n').find((text) => text.startsWith('RESULT '));
  assert.ok(line !== undefined, `the probe answered\n${(run.stderr ?? '').slice(0, 1500)}`);
  const output = JSON.parse(line.slice('RESULT '.length));
  assert.equal(output.error, undefined);
  return output.results;
}

function tipProblems({ tip, text, control, shape, lineCount, side, arrowPx }) {
  const problems = [];
  const expect = (condition, problem) => {
    if (!condition) {
      problems.push(problem);
    }
  };
  // Half a pixel for sub-pixel text metrics, which differ by platform and font.
  const slack = 0.5;
  expect(tip.left >= EDGE_MARGIN_PX - slack, 'past the window’s left margin');
  expect(tip.top >= EDGE_MARGIN_PX - slack, 'past the window’s top margin');
  expect(tip.right <= WINDOW_PX.width - EDGE_MARGIN_PX + slack, 'past the window’s right margin');
  expect(tip.bottom <= WINDOW_PX.height - EDGE_MARGIN_PX + slack, 'past the window’s bottom margin');
  expect(text.left >= tip.left - slack, 'its words start outside the box');
  expect(text.right <= tip.right + slack, 'its words run out of the box');
  expect(text.bottom <= tip.bottom + slack, 'its words run out below the box');
  // The box is its words and padding (8px above and below, 12px beside), never the control's size.
  expect(tip.height - text.height <= 24, 'the box is much taller than its words');
  expect(tip.width <= TIP_WIDTH_PX_MAX + slack, 'wider than the reading width');
  expect(side === 'below' ? tip.top >= control.bottom : tip.bottom <= control.top, 'covers the control');
  if (tip.width > 60) {
    // The arrow keeps 14px from a corner, so only a control nearer the tip's edge than that may be off it.
    const centre = Math.min(Math.max(control.left + control.width / 2 - tip.left, 14), tip.width - 14);
    expect(Math.abs(arrowPx - centre) <= 1, 'its arrow is not at the control');
  }
  switch (shape) {
    case 'line':
      expect(lineCount === 1, 'a short tip wrapped');
      expect(tip.width - text.width <= 26, 'the box is wider than its words');
      break;
    case 'two-lines':
      expect(lineCount === 2, 'its two lines are not two lines');
      break;
    case 'wrapped':
      expect(lineCount > 1, 'a long tip did not wrap');
      expect(tip.width >= TIP_WIDTH_PX_MAX - slack, 'a long tip wrapped before the reading width');
      break;
    case 'any':
      break;
    default:
      problems.push(`unknown shape ${shape}`);
  }
  return problems;
}

let electronPath;
try {
  electronPath = require('electron');
} catch {
  electronPath = undefined;
}

test('every tooltip fits its words, the window and its control', { skip: typeof electronPath === 'string' ? false : 'needs the Electron binary' }, () => {
  const results = measureTips(electronPath);
  assert.equal(results.length, CASES.length * 2, 'every case was measured in both directions');
  const failures = results.flatMap((result) =>
    tipProblems(result).map((problem) => `${result.direction} ${result.name}: ${problem} (tip ${JSON.stringify(result.tip)}, lines ${result.lineCount})`),
  );
  assert.deepEqual(failures, []);
});

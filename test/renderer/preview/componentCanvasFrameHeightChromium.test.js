// Goal: each frame on the component canvas takes its height from its own setting. The owner's report: with one of four
// frames ("variant: small / medium / large / full-width") set to Fixed 400 by 400, the other three were stretched to
// 400px tall too, tall empty columns with a small component at the top. A frame that is not fixed is as tall as its own
// component; frames in a row keep one top edge; only a group with a fixed height is filled.
//
//   node test/renderer/preview/componentCanvasFrameHeightChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out the canvas. The page is the real chrome styles
// and script (canvasChrome.ts) around frames written as canvasPage.ts writes them. Each case is a page of its own: the
// owner's row, a wrapped row long enough to break, a fixed width alone, groups side by side, and a group of a fixed
// height. After the canvas has held still the probe reads every frame's box, the size the page tells the editor, and
// what a press below each frame would hit. Screenshots go to node_modules/.stacki-test/component-canvas-frame-height/.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const ID = '9d2c4b17-5e6a-4c3f-8b21-7a0d9e4f1c55';
const WINDOW = { width: 1200, height: 800 };
const FIXED_PX = 400;
const FIXED_GROUP_PX = 600;
// CHROME_LIMITS.framePaddingPx, and a group's room above and below its children.
const FRAME_PADDING_PX = 32;
const GROUP_CHROME_PX = 16 + 18 + 12 + 16;
const CAPTION_ROOM_PX = 16 + 8;

const ENTRY = `
import { chromeScript, chromeStyles } from './src/features/preview/componentCanvas/canvasChrome';
window.canvasPage = { styles: chromeStyles('dark'), script: chromeScript(${JSON.stringify(ID)}, 'dark') };
`;

const VARIANTS = [
  { name: 'small', width: 96, height: 32 },
  { name: 'medium', width: 128, height: 40 },
  { name: 'large', width: 160, height: 48 },
  { name: 'full-width', width: 240, height: 40 },
];

// A frame as canvasPage.ts frameMarkup writes it: a flag and an inline !important length for each fixed side.
function frame(key, variant, fixed = {}) {
  const sides = Object.entries(fixed);
  const flags = sides.map(([side]) => ` data-fixed-${side}`).join('');
  const style = sides.map(([side, pixels]) => `${side}: ${pixels}px !important`).join('; ');
  return `<stacki-frame data-frame="${key}" data-label="variant: ${variant.name}"${flags} style="${style}" data-transparent><div class="part" style="width:${variant.width}px;height:${variant.height}px;border-radius:6px;background:#2f80ff"></div></stacki-frame>`;
}

const four = (fixed, prefix = '') => VARIANTS.map((variant) => frame(prefix + variant.name, variant, variant.name === 'large' ? fixed : {})).join('');

const group = (key, children, attributes = '') =>
  `<stacki-group data-group="${key}" data-label="${key}" data-depth="0"${attributes}>${children}</stacki-group>`;

// Each case: the canvas's markup, and its root's arrangement.
const CASES = {
  row: { body: four({ width: FIXED_PX, height: FIXED_PX }), arrange: '' },
  // Three times the owner's four, so the row breaks at the wrap width.
  wrap: { body: ['a-', 'b-', 'c-'].map((prefix) => four({ width: FIXED_PX, height: FIXED_PX }, prefix)).join(''), arrange: 'wrap' },
  width: { body: four({ width: FIXED_PX }), arrange: '' },
  groups: { body: group('tall', four({ height: FIXED_PX }, 'a-')) + group('short', four({}, 'b-')), arrange: 'row' },
  fixedGroup: { body: group('held', four({}), ` data-fixed-height style="height: ${FIXED_GROUP_PX}px !important"`), arrange: '' },
};

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const SETTLE = \`new Promise((resolve) => {
  let frames = 0, last = '', still = 0;
  const shape = () => document.body.style.transform + '|' + [...document.querySelectorAll('stacki-frame')].map((frame) => frame.offsetWidth + 'x' + frame.offsetHeight).join(',');
  const step = () => {
    frames += 1;
    const now = shape();
    still = now === last ? still + 1 : 0;
    last = now;
    if (still >= 10 || frames > 600) { resolve(still >= 10); return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})\`;
const MEASURE = \`(() => {
  const frames = [...document.querySelectorAll('stacki-frame')].map((frame) => {
    const box = frame.getBoundingClientRect(), part = frame.querySelector('.part');
    // A press just under the frame's bottom edge, where a stretched neighbour used to be.
    const below = document.elementFromPoint(box.left + box.width / 2, box.bottom + 3);
    return { key: frame.getAttribute('data-frame'), width: frame.offsetWidth, height: frame.offsetHeight, top: frame.offsetTop, part: part.offsetHeight, hitBelow: !!below && frame.contains(below) };
  });
  const groups = [...document.querySelectorAll('stacki-group')].map((box) => ({ key: box.getAttribute('data-group'), height: box.offsetHeight }));
  return { frames, groups, told: window.told };
})()\`;
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const results = {};
  const win = new BrowserWindow({ show: false, width: ${WINDOW.width}, height: ${WINDOW.height}, useContentSize: true, webPreferences: { backgroundThrottling: false } });
  try {
    for (const name of ${JSON.stringify(Object.keys(CASES))}) {
      await win.loadFile(path.join(DIRECTORY, name + '.html'));
      const settled = await win.webContents.executeJavaScript(SETTLE);
      results[name] = { settled, ...(await win.webContents.executeJavaScript(MEASURE)) };
      fs.writeFileSync(path.join(DIRECTORY, name + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
    }
    console.log('RESULT ' + JSON.stringify({ results }));
  } catch (error) {
    console.log('RESULT ' + JSON.stringify({ error: String((error && error.stack) || error) }));
  }
  app.exit(0);
});
`;

// A frame that is not fixed in height is its component and its own padding, and nothing under it answers to it.
function checkHugging(name, result, hugging) {
  const failures = [];
  for (const drawn of result.frames.filter(hugging)) {
    if (drawn.height !== drawn.part + 2 * FRAME_PADDING_PX) {
      failures.push(`${name}: ${drawn.key} is ${drawn.height}px tall around a ${drawn.part}px component`);
    }
    if (drawn.hitBelow) {
      failures.push(`${name}: a press under ${drawn.key} still hits it`);
    }
    if (result.told?.[drawn.key]?.[1] !== drawn.height) {
      failures.push(`${name}: ${drawn.key} is ${drawn.height}px tall but the editor was told ${result.told?.[drawn.key]?.[1]}`);
    }
  }
  return failures;
}

function check(results) {
  const failures = [];
  for (const [name, result] of Object.entries(results)) {
    if (!result.settled) {
      failures.push(`${name}: the canvas never held still`);
    }
  }
  const large = (drawn) => drawn.key.endsWith('large');
  for (const name of ['row', 'wrap']) {
    failures.push(...checkHugging(name, results[name], (drawn) => !large(drawn)));
    for (const drawn of results[name].frames.filter(large)) {
      if (drawn.width !== FIXED_PX || drawn.height !== FIXED_PX) {
        failures.push(`${name}: ${drawn.key} is ${drawn.width}x${drawn.height}, not the fixed ${FIXED_PX}px square`);
      }
    }
  }
  const rowTops = [...new Set(results.row.frames.map((drawn) => drawn.top))];
  if (rowTops.length !== 1) {
    failures.push(`row: the frames' tops are ${rowTops.join(', ')}, not one edge`);
  }
  if (new Set(results.wrap.frames.map((drawn) => drawn.top)).size < 2) {
    failures.push('wrap: the row never broke, so wrapped lines were not checked');
  }
  failures.push(...checkHugging('width', results.width, () => true));
  failures.push(...checkHugging('groups', results.groups, (drawn) => drawn.key !== 'a-large'));
  const [tall, short] = results.groups.groups;
  if (!(short.height < tall.height)) {
    failures.push(`groups: the short group is ${short.height}px beside a ${tall.height}px one (it should hug)`);
  }
  for (const drawn of results.fixedGroup.frames) {
    const filled = FIXED_GROUP_PX - GROUP_CHROME_PX - CAPTION_ROOM_PX;
    if (drawn.height !== filled) {
      failures.push(`fixed group: ${drawn.key} is ${drawn.height}px tall, not the ${filled}px inside its group`);
    }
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
    console.log('component-canvas-frame-height: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/component-canvas-frame-height');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  const built = buildSync({
    stdin: { contents: ENTRY, resolveDir: repoPath('.'), loader: 'ts', sourcefile: 'entry.ts' },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent',
  });
  const sandbox = { window: {} };
  new Function('window', built.outputFiles[0].text)(sandbox.window);
  const page = sandbox.window.canvasPage;
  // The page is its own parent here, so it hears the sizes it posts to the editor.
  const listen = `window.addEventListener('message', (event) => { if (event.data && event.data.event === 'sizes') window.told = event.data.frames; });`;
  for (const [name, { body, arrange }] of Object.entries(CASES)) {
    const root = arrange === '' ? '' : ` data-stacki-arrange="${arrange}"`;
    const html = `<!doctype html><html${root}><head><meta charset="utf-8"><style>${page.styles}</style></head><body data-flow="row">${body}<script>${listen}</script><script>${page.script}</script></body></html>`;
    fs.writeFileSync(path.join(directory, `${name}.html`), html);
  }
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
      failures.push(...check(output.results));
    }
  }
  if (failures.length > 0) {
    console.error(`component-canvas-frame-height: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`component-canvas-frame-height: passed  [screenshots in ${directory}]`);
  }
})();

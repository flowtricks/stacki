// Goal: a frame set to Hug on the component canvas is exactly as big as its component, at every Layout choice, after
// Fit has chosen a small zoom for a wide canvas. The owner's reports, on a Content Wrapper canvas of thirteen frames
// grouped by variant and reverse: the "variant: stack" frame (its group's only frame, so its caption is said by the
// group's heading) showed a tall empty band between the heading and the component; and choosing Row for the canvas made
// the frames flicker while every Content Wrapper in the columns and split groups was squeezed to a narrow column, its
// heading wrapping one word to a line.
//
//   node test/renderer/preview/componentCanvasHugChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out and zooms the canvas. The page is built as the
// canvas page is: the real chrome styles and script (canvasChrome.ts) around groups and frames shaped as the owner's
// (stack and auto-width alone in their groups, columns, split and contain with a frame for each reverse), each frame
// holding a stand-in for Lumos's Content Wrapper (its own layout rules: a full-width flex or grid of a text column and a
// ratio-locked visual column). First the same instances are laid out with no canvas at all, in a box as wide as a
// hugging frame may grow, to read each one's natural width and height. Then the editor's messages are posted as the
// editor posts them: the card's cover, each arrangement for every level, then Fit. After each, the probe waits (once per
// animation frame, bounded) until the canvas holds still, then reads every frame's box and its component's box.
//
// Checked, per arrangement: the canvas holds still (no flicker); every component keeps its natural width and height
// (never squeezed by the room the canvas keeps for labels); every hugging frame is its component plus the frame's own
// padding, no taller; a frame whose caption is not drawn keeps no caption room above it; and a box around a single frame
// is never laid out as a row, column or wrap (a frame holds only its component, drawn as a block). A screenshot of each
// arrangement goes to node_modules/.stacki-test/component-canvas-hug/.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const ID = '6b1f2a9e-4c1d-4e0b-9a51-2f3d7c8e9a10';
const COVER_PX = 324;
const WINDOW = { width: 1200, height: 800 };
const ARRANGEMENTS = ['row', 'column', 'wrap'];
// CHROME_LIMITS.framePaddingPx and hugWidthPxMax: the room inside a frame's outline, and the widest a hugging frame grows.
const FRAME_PADDING_PX = 32;
const HUG_WIDTH_PX_MAX = 1440;
// CHROME_LIMITS at 100%: a group's room above its children (padding, heading, gap), a caption's room above its frame,
// and the gaps between frames and between groups inside a group.
const GROUP_PADDING_TOP_PX = 16 + 18 + 12;
const CAPTION_ROOM_PX = 16 + 8;
const FRAME_GAP_PX = 16;
const SUBGROUP_GAP_PX = 24;

const ENTRY = `
import { chromeScript, chromeStyles } from './src/features/preview/componentCanvas/canvasChrome';
import { CANVAS_LEVEL } from './shared/properties/componentCanvas';
window.canvasPage = { styles: chromeStyles('dark'), script: chromeScript(${JSON.stringify(ID)}, 'dark'), level: CANVAS_LEVEL };
`;

// Lumos's Content Wrapper rules, as its component writes them (studio/test/fixtures/site), with the variables it reads.
const WRAPPER_CSS = `
:root { --site-gutter: 2rem; --space-8: 2rem; --space-6: 1.5rem; --section-space-small: 3rem; --radius-small: 0.5rem; }
.layout { --_visual-ratio: 3 / 2; --_alignment: start; --_column-count: 1; width: 100%; display: flex; flex-direction: column;
  column-gap: var(--site-gutter); row-gap: var(--space-8); align-items: stretch;
  grid-template-columns: repeat(var(--_column-count), minmax(0, 1fr)); }
.layout > * { display: flex; flex-direction: column; align-items: var(--_alignment, start); text-align: var(--_alignment, start); width: 100%; max-width: 100%; }
.layout > :first-child { align-self: center; }
.layout > :last-child:not(:has(> :not(.image))) { position: relative; border-radius: var(--radius-small); aspect-ratio: var(--_visual-ratio); }
.layout > :last-child > .image { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: inherit; background: linear-gradient(135deg, #2f80ff, #7a3cff); }
.layout.auto-width { flex-direction: row; flex-wrap: wrap; justify-content: space-between; align-items: end; row-gap: var(--space-6); }
.layout.auto-width > * { width: auto; align-self: unset; }
.layout.columns, .layout.split, .layout.contain { display: grid; column-gap: var(--section-space-small); }
.layout.contain { column-gap: 0; row-gap: 0; background-color: #222; }
.layout.reversed > :last-child { order: -1; }
h2 { margin: 0; font: 600 40px/1.1 sans-serif; color: #fff; }
p { margin: 0; font: 400 16px/1.5 sans-serif; color: #ccc; }
`;
const TEXT =
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.';

// The owner's canvas: split by variant, then reverse where the variant takes it.
const VARIANTS = [
  { name: 'stack', reverses: [] },
  { name: 'auto-width', reverses: [] },
  { name: 'columns', reverses: ['false', 'true'] },
  { name: 'split', reverses: ['false', 'true'] },
  { name: 'contain', reverses: ['false', 'true'] },
];

function wrapper(variant, reverse) {
  const classes = ['layout', variant === 'stack' ? '' : variant, reverse === 'true' ? 'reversed' : ''].filter(Boolean).join(' ');
  return `<div class="${classes}"><div><h2>Lorem ipsum dolor sit amet elit</h2><p>${TEXT}</p></div><div><div class="image"></div></div></div>`;
}

function frameMarkup(key, label, instance, captionless) {
  return `<stacki-frame data-frame="${key}" data-label="${label}"${captionless ? ' data-captionless' : ''} data-transparent>${instance}</stacki-frame>`;
}

// A deeper box: a group of two frames inside each of two groups inside a top-level group, as a third split prop draws.
function nestedMarkup() {
  const inner = (reverse) =>
    ['sm', 'md']
      .map((size) => frameMarkup(`variant=nested&amp;reverse=${reverse}&amp;size=${size}`, `size: ${size}`, wrapper('columns', reverse), false))
      .join('');
  const groups = ['false', 'true']
    .map(
      (reverse) =>
        `<stacki-group data-group="variant=nested&amp;reverse=${reverse}" data-label="reverse: ${reverse}" data-depth="1">${inner(reverse)}</stacki-group>`,
    )
    .join('');
  return `<stacki-group data-group="variant=nested" data-label="variant: nested" data-depth="0">${groups}</stacki-group>`;
}

function canvasMarkup() {
  return (
    nestedMarkup() +
    VARIANTS.map((variant) => {
      const group = `variant=${variant.name}`;
      const frames =
        variant.reverses.length === 0
          ? frameMarkup(group, `variant: ${variant.name}`, wrapper(variant.name, 'false'), true)
          : variant.reverses
              .map((reverse) => frameMarkup(`${group}&amp;reverse=${reverse}`, `reverse: ${reverse}`, wrapper(variant.name, reverse), false))
              .join('');
      return `<stacki-group data-group="${group}" data-label="variant: ${variant.name}" data-depth="0">${frames}</stacki-group>`;
    }).join('')
  );
}

// The same instances with no canvas: each in a box that grows as a hugging frame does, up to its widest.
function naturalMarkup() {
  const boxes = VARIANTS.flatMap((variant) =>
    (variant.reverses.length === 0 ? ['false'] : variant.reverses).map(
      (reverse) =>
        `<div class="natural" data-variant="${variant.name}" data-reverse="${reverse}" style="width:max-content;max-width:${HUG_WIDTH_PX_MAX - 2 * FRAME_PADDING_PX}px;margin-bottom:20px">${wrapper(variant.name, reverse)}</div>`,
    ),
  );
  return `<!doctype html><html><head><meta charset="utf-8"><style>${WRAPPER_CSS}</style></head><body style="margin:0;width:4000px">${boxes.join('')}</body></html>`;
}

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const ARRANGEMENTS = ${JSON.stringify(ARRANGEMENTS)};
// Holds still: the world's transform and every frame's size the same for ten animation frames running (bounded).
const SETTLE = \`new Promise((resolve) => {
  let frames = 0, last = '', still = 0, changes = 0;
  const shape = () => document.body.style.transform + '|' + [...document.querySelectorAll('stacki-frame')].map((frame) => frame.offsetWidth + 'x' + frame.offsetHeight).join(',');
  const step = () => {
    frames += 1;
    const now = shape();
    if (now === last) { still += 1; } else { still = 0; changes += 1; }
    last = now;
    if (still >= 10 && document.fonts.status === 'loaded') { resolve({ settled: true, changes }); return; }
    if (frames > 600) { resolve({ settled: false, changes }); return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})\`;
// Each frame's box and its component's, in the canvas's own pixels (offset sizes ignore the world's zoom).
const MEASURE = \`(() => [...document.querySelectorAll('stacki-frame')].map((frame) => {
  const layout = frame.querySelector('.layout');
  const heading = layout.querySelector('h2');
  return {
    key: frame.getAttribute('data-frame'),
    captionless: frame.hasAttribute('data-captionless'),
    frame: { width: frame.offsetWidth, height: frame.offsetHeight, marginTop: parseFloat(getComputedStyle(frame).marginTop) },
    layout: { width: layout.offsetWidth, height: layout.offsetHeight, headingHeight: heading.offsetHeight },
    // The frame's padding above and below its component: Hug leaves only that.
    above: layout.offsetTop,
    below: frame.clientHeight - layout.offsetTop - layout.offsetHeight,
  };
}))()\`;
// Every group's own top room and its children's places inside it, in the canvas's own pixels.
const GAPS = \`[...document.querySelectorAll('stacki-group')].map((group) => ({
  key: group.getAttribute('data-group'),
  arrange: group.getAttribute('data-arrange') || 'row',
  paddingTop: parseFloat(getComputedStyle(group).paddingTop),
  paddingBottom: parseFloat(getComputedStyle(group).paddingBottom),
  height: group.offsetHeight,
  children: [...group.children].map((child) => ({
    key: child.getAttribute('data-frame') || child.getAttribute('data-group'),
    captioned: child.tagName.toLowerCase() === 'stacki-frame' && !child.hasAttribute('data-captionless'),
    marginTop: parseFloat(getComputedStyle(child).marginTop),
    top: child.offsetTop,
    bottom: child.offsetTop + child.offsetHeight,
  })),
}))\`;
const NATURAL = \`[...document.querySelectorAll('.natural')].map((box) => {
  const layout = box.querySelector('.layout');
  return { variant: box.getAttribute('data-variant'), reverse: box.getAttribute('data-reverse'), width: layout.offsetWidth, height: layout.offsetHeight };
})\`;
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const results = [];
  const win = new BrowserWindow({ show: false, width: ${WINDOW.width}, height: ${WINDOW.height}, useContentSize: true, webPreferences: { backgroundThrottling: false } });
  try {
    await win.loadFile(path.join(DIRECTORY, 'natural.html'));
    const natural = await win.webContents.executeJavaScript(NATURAL);
    await win.loadFile(path.join(DIRECTORY, 'canvas.html'));
    const post = (message) => win.webContents.executeJavaScript('window.postMessage(' + JSON.stringify(Object.assign({ type: ${JSON.stringify('stacki:component-canvas')}, canvas: ${JSON.stringify(ID)} }, message)) + ', "*")');
    await post({ command: 'inset', right: ${COVER_PX} });
    for (const arrangement of ARRANGEMENTS) {
      const levels = await win.webContents.executeJavaScript('Object.fromEntries([window.canvasLevel, ...[...document.querySelectorAll("stacki-group")].map((group) => group.getAttribute("data-group"))].map((level) => [level, ' + JSON.stringify(arrangement) + ']))');
      await post({ command: 'arrange', levels });
      const settled = await win.webContents.executeJavaScript(SETTLE);
      const frames = await win.webContents.executeJavaScript(MEASURE);
      // A box around one frame lays nothing out: whatever is chosen, it is never drawn as a row, column or wrap.
      const laidLone = await win.webContents.executeJavaScript('[...document.querySelectorAll("stacki-group")].filter((group) => group.children.length < 2 && group.hasAttribute("data-arrange")).map((group) => group.getAttribute("data-group"))');
      fs.writeFileSync(path.join(DIRECTORY, arrangement + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
      // Zoomed in by hand to 100%, as the owner looks at a frame: the labels are their own size again, and so is the
      // room kept for them.
      await post({ command: 'zoom', action: 'reset', unit: 1 });
      const zoomed = await win.webContents.executeJavaScript(SETTLE);
      const gaps = await win.webContents.executeJavaScript(GAPS);
      fs.writeFileSync(path.join(DIRECTORY, arrangement + '-100.png'), (await capturePageRetrying(win.webContents)).toPNG());
      results.push({ arrangement, settled, frames, laidLone, zoomed, gaps });
    }
    console.log('RESULT ' + JSON.stringify({ natural, results }));
  } catch (error) {
    console.log('RESULT ' + JSON.stringify({ error: String((error && error.stack) || error) }));
  }
  app.exit(0);
});
`;

function check(natural, result) {
  const failures = [];
  const where = result.arrangement;
  for (const group of result.laidLone) {
    failures.push(`${where}: the box around one frame, ${group}, is laid out as ${where}`);
  }
  if (!result.settled.settled) {
    failures.push(`${where}: the canvas never held still (${result.settled.changes} changes)`);
  }
  if (!result.zoomed.settled) {
    failures.push(`${where} at 100%: the canvas never held still`);
  }
  failures.push(...checkGaps(where, result.gaps));
  for (const frame of result.frames) {
    const params = new URLSearchParams(frame.key);
    const variant = params.get('variant') === 'nested' ? 'columns' : params.get('variant');
    const own = natural.find((entry) => entry.variant === variant && entry.reverse === (params.get('reverse') ?? 'false'));
    if (own === undefined) {
      failures.push(`${where}: ${frame.key} has no natural size to compare`);
      continue;
    }
    if (Math.abs(frame.layout.width - own.width) > 1) {
      failures.push(`${where}: ${frame.key} is drawn ${frame.layout.width}px wide, not its natural ${own.width}px (squeezed)`);
    }
    if (Math.abs(frame.layout.height - own.height) > 1) {
      failures.push(`${where}: ${frame.key} is drawn ${frame.layout.height}px tall, not its natural ${own.height}px`);
    }
    // Hug: the frame's padding above and below its component and nothing more.
    if (Math.abs(frame.above - FRAME_PADDING_PX) > 1 || Math.abs(frame.below - FRAME_PADDING_PX) > 1) {
      failures.push(`${where}: ${frame.key} hugs with ${frame.above}px above and ${frame.below}px below its component, not ${FRAME_PADDING_PX}px`);
    }
    if (frame.captionless && frame.frame.marginTop !== 0) {
      failures.push(`${where}: ${frame.key} draws no caption but keeps ${frame.frame.marginTop}px of caption room above it`);
    }
  }
  return failures;
}

// At 100% every group keeps only the canvas's own spacing: its heading's room at the top, a caption's room above each
// captioned frame, the gap between its children, its padding below. Nothing more, at any depth.
function checkGaps(where, groups) {
  const failures = [];
  for (const group of groups) {
    const at = `${where} at 100%: ${group.key}`;
    if (group.paddingTop !== GROUP_PADDING_TOP_PX) {
      failures.push(`${at} keeps ${group.paddingTop}px above its children, not ${GROUP_PADDING_TOP_PX}px`);
    }
    const first = group.children[0];
    const lead = first.captioned ? CAPTION_ROOM_PX : 0;
    if (first.marginTop !== lead || Math.abs(first.top - GROUP_PADDING_TOP_PX - lead) > 1) {
      failures.push(`${at}: ${first.key} starts ${first.top}px down, not ${GROUP_PADDING_TOP_PX + lead}px`);
    }
    for (const child of group.children) {
      const room = child.captioned ? CAPTION_ROOM_PX : 0;
      if (child.marginTop !== room) {
        failures.push(`${at}: ${child.key} keeps ${child.marginTop}px above it, not ${room}px`);
      }
    }
    if (group.arrange === 'column') {
      for (let index = 1; index < group.children.length; index++) {
        const before = group.children[index - 1];
        const child = group.children[index];
        const space = child.top - before.bottom - child.marginTop;
        if (space !== FRAME_GAP_PX && space !== SUBGROUP_GAP_PX) {
          failures.push(`${at}: ${space}px between ${before.key} and ${child.key}'s room, not the canvas's gap`);
        }
      }
    }
    const bottom = Math.max(...group.children.map((child) => child.bottom));
    if (Math.abs(group.height - bottom - group.paddingBottom) > 1) {
      failures.push(`${at} is ${group.height - bottom - group.paddingBottom}px taller than what it holds (it hugs)`);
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
    console.log('component-canvas-hug: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/component-canvas-hug');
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
  const html =
    '<!doctype html><html><head><meta charset="utf-8"><style>' +
    page.styles +
    '</style><style>' +
    WRAPPER_CSS +
    '</style></head><body data-flow="column">' +
    canvasMarkup() +
    '<script>window.canvasLevel = ' +
    JSON.stringify(page.level) +
    ';</script><script>' +
    page.script +
    '</script></body></html>';
  fs.writeFileSync(path.join(directory, 'canvas.html'), html);
  fs.writeFileSync(path.join(directory, 'natural.html'), naturalMarkup());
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
        failures.push(...check(output.natural, result));
      }
    }
  }
  if (failures.length > 0) {
    console.error(`component-canvas-hug: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`component-canvas-hug: passed  [screenshots in ${directory}]`);
  }
})();

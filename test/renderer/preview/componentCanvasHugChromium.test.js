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
// component may be drawn (the page's own width, read in the window, as the canvas caps a component at 100vw), to read
// each one's natural width and height. Then the editor's messages are posted as the
// editor posts them: the card's cover, each arrangement for every level, then Fit. After each, the probe waits (once per
// animation frame, bounded) until the canvas holds still, then reads every frame's box and its component's box.
//
// Checked: the canvas holds still after every change (no flicker: Fit once went between a zoom that hides the names and
// one that draws them, on every frame). And per arrangement: every component keeps its natural width and height
// (never squeezed by the room the canvas keeps for labels); every hugging frame is its component plus the frame's own
// padding, no taller; a frame whose caption is not drawn keeps no caption room above it; and a box around a single frame
// is never laid out as a row, column or wrap (a frame holds only its component, drawn as a block). A probe that is stopped
// reports the steps it had reached. A screenshot of each
// arrangement goes to node_modules/.stacki-test/component-canvas-hug/.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

// The probe's own log of its steps, in its folder.
const STEPS_FILE = 'steps.txt';
const ID = '6b1f2a9e-4c1d-4e0b-9a51-2f3d7c8e9a10';
const COVER_PX = 324;
// Within the content GitHub's 1024x768 Windows screen grants (test/helpers/probeWindow.js refuses more, and fails if a
// runner clamps it): a 1200px window came back 1008px wide there, under the 1200px the natural widths were measured at.
const WINDOW = { width: 1000, height: 640 };
const ARRANGEMENTS = ['row', 'column', 'wrap'];
// CHROME_LIMITS.framePaddingPx.
const FRAME_PADDING_PX = 32;
// The canvas's own level key (componentCanvas.ts CANVAS_LEVEL), and the sizes set at All frames for frames, then groups.
const CANVAS_LEVEL_KEY = '*canvas';
const ALL_FRAMES_PX = 700;
const ALL_GROUPS_PX = 1800;
// The group drawn at a fixed width, and that width: wider than its frames would hug, so filling it shows.
const FIXED_GROUP = 'split';
const FIXED_GROUP_PX = 3200;
// CHROME_LIMITS at 100%: a group's room above its children (padding, heading, gap), a caption's room above its frame,
// and the gaps between frames and between groups inside a group.
const GROUP_PADDING_TOP_PX = 16 + 18 + 12;
const CAPTION_ROOM_PX = 16 + 8;
const FRAME_GAP_PX = 16;
const GROUP_PADDING_X_PX = 16;
const SUBGROUP_GAP_PX = 24;
const GROUP_PADDING_INLINE_PX = 2 * 16;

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
      // One group set to a fixed width (canvasBoxSizes.ts, written as canvasPage.ts writes it): its frames fill it.
      const fixed = variant.name === FIXED_GROUP ? ` data-fixed-width style="width: ${FIXED_GROUP_PX}px !important"` : '';
      return `<stacki-group data-group="${group}" data-label="variant: ${variant.name}" data-depth="0"${fixed}>${frames}</stacki-group>`;
    }).join('')
  );
}

// The same instances with no canvas: each in a box that grows as a hugging frame does, up to its widest. That widest is
// the canvas's own width (canvasChrome.ts caps a frame at 100vw plus its padding); the probe sets it from the window's
// innerWidth before it measures (NATURAL), so the expectation is the width the platform granted, never the one asked for.
function naturalMarkup() {
  const boxes = VARIANTS.flatMap((variant) =>
    (variant.reverses.length === 0 ? ['false'] : variant.reverses).map(
      (reverse) =>
        `<div class="natural" data-variant="${variant.name}" data-reverse="${reverse}" style="width:max-content;margin-bottom:20px">${wrapper(variant.name, reverse)}</div>`,
    ),
  );
  return `<!doctype html><html><head><meta charset="utf-8"><style>${WRAPPER_CSS}</style></head><body style="margin:0;width:4000px">${boxes.join('')}</body></html>`;
}

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const { openProbeWindow } = require(${JSON.stringify(repoPath('test/helpers/probeWindow.js'))});
const fs = require('fs');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const ARRANGEMENTS = ${JSON.stringify(ARRANGEMENTS)};
// What the probe is doing, written as it starts it, so a probe that is stopped still says where it was (stoppedReport).
const startedMs = Date.now();
const step = (what) => fs.appendFileSync(path.join(DIRECTORY, ${JSON.stringify(STEPS_FILE)}), ((Date.now() - startedMs) / 1000).toFixed(1) + ' s  ' + what + '\\n');
// Holds still: the world's transform and every frame's size the same for ten animation frames running (bounded).
const SETTLE = \`new Promise((resolve) => {
  const beganMs = performance.now();
  let frames = 0, last = '', still = 0, changes = 0;
  const shape = () => document.body.style.transform + '|' + [...document.querySelectorAll('stacki-frame')].map((frame) => frame.offsetWidth + 'x' + frame.offsetHeight).join(',');
  const step = () => {
    frames += 1;
    const now = shape();
    if (now === last) { still += 1; } else { still = 0; changes += 1; }
    last = now;
    if (still >= 10 && document.fonts.status === 'loaded') { resolve({ settled: true, changes, frames, ms: Math.round(performance.now() - beganMs) }); return; }
    if (frames > 600) { resolve({ settled: false, changes, frames, ms: Math.round(performance.now() - beganMs) }); return; }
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
// The world's zoom, read from its transform.
const ZOOM = \`Number((/scale\\\\(([0-9.e-]+)\\\\)/.exec(document.body.style.transform) || [0, 1])[1])\`;
// Every frame's size in the canvas's own pixels.
const PLACES = \`[...document.querySelectorAll('stacki-frame')].map((frame) => [frame.offsetWidth, frame.offsetHeight])\`;
// The place on the first frame under a screen point, and where that place is on screen now.
const CANVAS_POINT = (point) => \`(() => { const zoom = \${ZOOM}, box = document.querySelector('stacki-frame').getBoundingClientRect(); return { x: (\${point.x} - box.left) / zoom, y: (\${point.y} - box.top) / zoom }; })()\`;
const SCREEN_POINT = (point) => \`(() => { const zoom = \${ZOOM}, box = document.querySelector('stacki-frame').getBoundingClientRect(); return { x: box.left + \${point.x} * zoom, y: box.top + \${point.y} * zoom, zoom }; })()\`;
// Each top-level group's heading as drawn: its size on screen, and whether it is hidden.
const HEADINGS = \`[...document.querySelectorAll('stacki-group[data-depth="0"]')].map((group) => {
  const before = getComputedStyle(group, '::before');
  const zoom = \${ZOOM};
  return {
    label: group.getAttribute('data-label'),
    fontPx: parseFloat(before.fontSize) * zoom,
    hidden: before.visibility === 'hidden' || group.hasAttribute('data-crowded'),
    // Whether the group is tall enough on screen to hold its heading (padding, then the heading's line).
    roomy: group.getBoundingClientRect().height >= 16 * zoom + parseFloat(before.height) * zoom,
  };
})\`;
// Every group's own top room and its children's places inside it, in the canvas's own pixels.
const GAPS = \`[...document.querySelectorAll('stacki-group')].map((group) => ({
  key: group.getAttribute('data-group'),
  arrange: group.getAttribute('data-arrange') || 'row',
  paddingTop: parseFloat(getComputedStyle(group).paddingTop),
  paddingBottom: parseFloat(getComputedStyle(group).paddingBottom),
  paddingInline: parseFloat(getComputedStyle(group).paddingLeft) + parseFloat(getComputedStyle(group).paddingRight),
  gap: parseFloat(getComputedStyle(group).columnGap),
  fixedWidth: group.hasAttribute('data-fixed-width'),
  width: group.offsetWidth,
  height: group.offsetHeight,
  children: [...group.children].map((child) => ({
    key: child.getAttribute('data-frame') || child.getAttribute('data-group'),
    frame: child.tagName.toLowerCase() === 'stacki-frame',
    width: child.offsetWidth,
    height: child.offsetHeight,
    captioned: child.tagName.toLowerCase() === 'stacki-frame' && !child.hasAttribute('data-captionless'),
    marginTop: parseFloat(getComputedStyle(child).marginTop),
    top: child.offsetTop,
    bottom: child.offsetTop + child.offsetHeight,
  })),
}))\`;
// Each top-level group's width, fixed or not, with its lone frame's width where it holds one frame.
const TOP_BOXES = \`[...document.querySelectorAll('stacki-group[data-depth="0"]')].map((group) => ({
  key: group.getAttribute('data-group'),
  fixed: group.hasAttribute('data-fixed-width'),
  width: group.offsetWidth,
  lone: group.children.length === 1 && group.children[0].tagName.toLowerCase() === 'stacki-frame' ? group.children[0].offsetWidth : undefined,
}))\`;
const WIDTHS_OF = (selector) => \`[...document.querySelectorAll('\${selector}')].map((box) => box.offsetWidth)\`;
// The widest a component is drawn is the page's own width, as the canvas reads it (100vw is innerWidth): set from the
// window, never from the size the probe asked for.
const NATURAL = \`(() => {
  const widthPxMax = window.innerWidth;
  document.querySelectorAll('.natural').forEach((box) => { box.style.maxWidth = widthPxMax + 'px'; });
  return { widthPxMax, boxes: [...document.querySelectorAll('.natural')].map((box) => {
    const layout = box.querySelector('.layout');
    return { variant: box.getAttribute('data-variant'), reverse: box.getAttribute('data-reverse'), width: layout.offsetWidth, height: layout.offsetHeight };
  }) };
})()\`;
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const results = [];
  try {
    step('opening the window');
    // Offscreen: this probe waits on more than a thousand frames, and a window that is only hidden draws about five a
    // second on GitHub's Linux and Windows runners (test/renderer/lib/probeWindowsOffscreen.test.js), so it was stopped at 120 s.
    const win = openProbeWindow(BrowserWindow, { show: false, width: ${WINDOW.width}, height: ${WINDOW.height}, webPreferences: { backgroundThrottling: false, offscreen: true } });
    // Waits until the canvas holds still. The frames it took are written down: few a second means a throttled window.
    const restless = [];
    const settle = async (what) => {
      step(what + ': waiting for the canvas to hold still');
      const outcome = await win.webContents.executeJavaScript(SETTLE);
      if (!outcome.settled) { restless.push(what + ' (' + outcome.changes + ' changes in ' + outcome.frames + ' frames)'); }
      step(what + ': ' + (outcome.settled ? 'still' : 'never still') + ' after ' + outcome.frames + ' frames in ' + outcome.ms + ' ms');
    };
    const shot = async (name) => {
      step('screenshot ' + name);
      fs.writeFileSync(path.join(DIRECTORY, name + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
    };
    step('measuring the natural sizes');
    await win.loadFile(path.join(DIRECTORY, 'natural.html'));
    const { widthPxMax, boxes: natural } = await win.webContents.executeJavaScript(NATURAL);
    step('loading the canvas');
    await win.loadFile(path.join(DIRECTORY, 'canvas.html'));
    // The canvas page is drawn in the same window, so its width is the one the natural widths were capped at.
    const canvasWidthPx = await win.webContents.executeJavaScript('window.innerWidth');
    if (canvasWidthPx !== widthPxMax) {
      throw new Error('the canvas page is ' + canvasWidthPx + 'px wide, not the ' + widthPxMax + 'px the natural widths were measured in');
    }
    const post = (message) => win.webContents.executeJavaScript('window.postMessage(' + JSON.stringify(Object.assign({ type: ${JSON.stringify('stacki:component-canvas')}, canvas: ${JSON.stringify(ID)} }, message)) + ', "*")');
    await post({ command: 'inset', right: ${COVER_PX} });
    for (const arrangement of ARRANGEMENTS) {
      const levels = await win.webContents.executeJavaScript('Object.fromEntries([window.canvasLevel, ...[...document.querySelectorAll("stacki-group")].map((group) => group.getAttribute("data-group"))].map((level) => [level, ' + JSON.stringify(arrangement) + ']))');
      await post({ command: 'arrange', levels });
      await settle(arrangement + ' at Fit');
      const frames = await win.webContents.executeJavaScript(MEASURE);
      const fitGaps = await win.webContents.executeJavaScript(GAPS);
      const fitZoom = await win.webContents.executeJavaScript(ZOOM);
      const headings = await win.webContents.executeJavaScript(HEADINGS);
      // A box around one frame lays nothing out: whatever is chosen, it is never drawn as a row, column or wrap.
      const laidLone = await win.webContents.executeJavaScript('[...document.querySelectorAll("stacki-group")].filter((group) => group.children.length < 2 && group.hasAttribute("data-arrange")).map((group) => group.getAttribute("data-group"))');
      await shot(arrangement);
      // Zoom lays no component out again: every frame keeps its size in the canvas's own pixels (only the labels' rooms
      // follow the zoom), and the point of the first frame under the pointer stays under it, through wheel zooms.
      const positions = [await win.webContents.executeJavaScript(PLACES)];
      const anchors = [];
      const point = await win.webContents.executeJavaScript('(() => { const box = document.querySelector("stacki-frame").getBoundingClientRect(); return { x: Math.round(box.left + box.width / 3), y: Math.round(box.top + box.height / 3) }; })()');
      const under = await win.webContents.executeJavaScript(CANVAS_POINT(point));
      for (const deltaY of [-120, -120, -120, 120, -120]) {
        win.webContents.sendInputEvent({ type: 'mouseWheel', x: point.x, y: point.y, deltaX: 0, deltaY, wheelTicksY: deltaY < 0 ? 1 : -1, modifiers: ['control'] });
        await settle(arrangement + ' after wheel ' + deltaY);
        positions.push(await win.webContents.executeJavaScript(PLACES));
        anchors.push(await win.webContents.executeJavaScript(SCREEN_POINT(under)));
      }
      await shot(arrangement + '-zoomed');
      // And at 100%, by the zoom button: the same layout, the room Fit kept for the labels at its zoom.
      await post({ command: 'zoom', action: 'reset', unit: 1 });
      await settle(arrangement + ' at 100%');
      positions.push(await win.webContents.executeJavaScript(PLACES));
      const gaps = await win.webContents.executeJavaScript(GAPS);
      await shot(arrangement + '-100');
      results.push({ arrangement, frames, laidLone, gaps, fitGaps, fitZoom, headings, positions, point, anchors });
    }
    // The owner's canvas: groups stacked in a column, each group's frames side by side. A group hugs what it holds, and
    // one size set at All frames (written on each box as canvasPage.ts writes it) makes every box at that depth exactly
    // that size, whatever group it sits in.
    const rows = await win.webContents.executeJavaScript('Object.fromEntries([...document.querySelectorAll("stacki-group")].map((group) => [group.getAttribute("data-group"), "row"]))');
    await post({ command: 'arrange', levels: { ...rows, [${JSON.stringify(CANVAS_LEVEL_KEY)}]: 'column' } });
    await settle('the groups stacked');
    const stacked = await win.webContents.executeJavaScript(TOP_BOXES);
    const fix = (selector, pixels) =>
      win.webContents.executeJavaScript('document.querySelectorAll(' + JSON.stringify(selector) + ').forEach((box) => { box.setAttribute("data-fixed-width", ""); box.style.setProperty("width", "' + pixels + 'px", "important"); })');
    const unfix = (selector) =>
      win.webContents.executeJavaScript('document.querySelectorAll(' + JSON.stringify(selector) + ').forEach((box) => { box.removeAttribute("data-fixed-width"); box.style.removeProperty("width"); })');
    await fix('stacki-frame', ${ALL_FRAMES_PX});
    await settle('every frame at one width');
    const leavesFixed = await win.webContents.executeJavaScript(WIDTHS_OF('stacki-frame'));
    await unfix('stacki-frame');
    await fix('stacki-group[data-depth="0"]', ${ALL_GROUPS_PX});
    await settle('every group at one width');
    const groupsFixed = await win.webContents.executeJavaScript(TOP_BOXES);
    await shot('groups-fixed');
    console.log('RESULT ' + JSON.stringify({ natural, restless, results, stacked, leavesFixed, groupsFixed }));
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
  failures.push(...checkGaps(`${where} at 100%`, result.gaps, 1));
  failures.push(...checkGaps(`${where} at Fit`, result.fitGaps, result.fitZoom >= 0.06 ? 1 / result.fitZoom : 0));
  // Readable at Fit: every heading drawn is 12px or more on screen. This canvas is wide enough that Fit goes under 6%,
  // where nothing is named (canvasChrome.ts labelZoomMin); above it the first group's heading is drawn.
  for (const heading of result.headings.filter((candidate) => !candidate.hidden)) {
    if (heading.fontPx < 12) {
      failures.push(`${where} at Fit: "${heading.label}" is drawn at ${heading.fontPx}px`);
    }
  }
  if (result.headings[0]?.hidden !== result.fitZoom < 0.06) {
    failures.push(`${where} at Fit (${result.fitZoom}): the first group's heading is ${result.headings[0]?.hidden ? 'hidden' : 'drawn'}`);
  }
  // Every frame's size is the same at every zoom, and the wheel zooms about the pointer.
  for (const [index, places] of result.positions.entries()) {
    const moved = places.findIndex((place, box) => place.some((value, side) => Math.abs(value - result.positions[0][box][side]) > 0.5));
    if (moved >= 0) {
      failures.push(`${where}: zoom ${index} resized frame ${moved}: ${JSON.stringify(result.positions[0][moved])} → ${JSON.stringify(places[moved])}`);
    }
  }
  for (const anchor of result.anchors) {
    if (Math.abs(anchor.x - result.point.x) > 1 || Math.abs(anchor.y - result.point.y) > 1) {
      failures.push(
        `${where}: at zoom ${anchor.zoom} the canvas point under the pointer moved to (${anchor.x}, ${anchor.y}) from (${result.point.x}, ${result.point.y})`,
      );
    }
  }
  // At Fit's zoom too, frames stacked in one box are one width: the room their captions need widens them together.
  for (const group of result.fitGaps.filter((candidate) => candidate.arrange === 'column')) {
    const widths = [...new Set(group.children.filter((child) => child.frame).map((child) => child.width))];
    if (widths.length > 1) {
      failures.push(`${where} at Fit: ${group.key}'s stacked frames are ${widths.join(' and ')}px wide, not one width`);
    }
  }
  for (const frame of result.frames) {
    const params = new URLSearchParams(frame.key);
    const variant = params.get('variant') === 'nested' ? 'columns' : params.get('variant');
    const own = natural.find((entry) => entry.variant === variant && entry.reverse === (params.get('reverse') ?? 'false'));
    if (own === undefined) {
      failures.push(`${where}: ${frame.key} has no natural size to compare`);
      continue;
    }
    // A fixed group may make a frame wider than its component's own width, never narrower.
    if (frame.layout.width < own.width - 1) {
      failures.push(`${where}: ${frame.key} is drawn ${frame.layout.width}px wide, under its natural ${own.width}px (squeezed)`);
    }
    // The frame's padding above and below its component and nothing more: no neighbour's height stretches it.
    if (Math.abs(frame.above - FRAME_PADDING_PX) > 1 || Math.abs(frame.below - FRAME_PADDING_PX) > 1) {
      failures.push(`${where}: ${frame.key} has ${frame.above}px above and ${frame.below}px below its component, not ${FRAME_PADDING_PX}px`);
    }
    if (frame.captionless && frame.frame.marginTop !== 0) {
      failures.push(`${where}: ${frame.key} draws no caption but keeps ${frame.frame.marginTop}px of caption room above it`);
    }
  }
  return failures;
}

// A group hugs, and a size set at All frames is exactly that size for every box at its depth.
function checkConsistent(output) {
  const failures = [];
  for (const group of output.stacked) {
    if (!group.fixed && group.lone !== undefined && group.lone !== group.width - GROUP_PADDING_INLINE_PX) {
      failures.push(`stacked: ${group.key} is ${group.width}px wide around its lone ${group.lone}px frame (it hugs)`);
    }
  }
  const leaves = [...new Set(output.leavesFixed)];
  if (leaves.length !== 1 || leaves[0] !== ALL_FRAMES_PX) {
    failures.push(`every frame set to ${ALL_FRAMES_PX}px at All frames measures ${leaves.join(', ')}px`);
  }
  for (const group of output.groupsFixed) {
    if (group.width !== ALL_GROUPS_PX) {
      failures.push(`every top-level group set to ${ALL_GROUPS_PX}px: ${group.key} measures ${group.width}px`);
    }
    if (group.lone !== undefined && group.lone !== ALL_GROUPS_PX - GROUP_PADDING_INLINE_PX) {
      failures.push(`${group.key}'s lone frame is ${group.lone}px wide in its ${ALL_GROUPS_PX}px group (it fills it)`);
    }
  }
  return failures;
}

// At 100% every group keeps only the canvas's own spacing: its heading's room at the top, a caption's room above each
// captioned frame, the gap between its children, its padding below. Nothing more, at any depth.
function checkGaps(where, groups, unit) {
  const failures = [];
  // Every box keeps the room its label takes on screen, and nothing more, at every zoom; none where nothing is named.
  const captionRoom = CAPTION_ROOM_PX * unit;
  const headingRoom = GROUP_PADDING_X_PX + (GROUP_PADDING_TOP_PX - GROUP_PADDING_X_PX) * unit;
  for (const group of groups) {
    const at = `${where}: ${group.key}`;
    if (Math.abs(group.paddingTop - headingRoom) > 1) {
      failures.push(`${at} keeps ${group.paddingTop}px above its children, not the ${headingRoom}px every group keeps`);
    }
    const first = group.children[0];
    const lead = first.captioned ? captionRoom : 0;
    if (Math.abs(first.marginTop - lead) > 1 || Math.abs(first.top - headingRoom - lead) > 2) {
      failures.push(`${at}: ${first.key} starts ${first.top}px down, not ${headingRoom + lead}px`);
    }
    for (const child of group.children) {
      const room = child.captioned ? captionRoom : 0;
      if (Math.abs(child.marginTop - room) > 1) {
        failures.push(`${at}: ${child.key} keeps ${child.marginTop}px above it, not ${room}px`);
      }
    }
    if (group.arrange === 'column') {
      for (let index = 1; index < group.children.length; index++) {
        const before = group.children[index - 1];
        const child = group.children[index];
        const space = child.top - before.bottom - child.marginTop;
        if (Math.abs(space - FRAME_GAP_PX) > 2 && Math.abs(space - SUBGROUP_GAP_PX) > 2) {
          failures.push(`${at}: ${space}px between ${before.key} and ${child.key}'s room, not the canvas's gap`);
        }
      }
    }
    // Only a group with a fixed width is filled: along its row here, across it when stacked. Heights are each frame's own
    // (check).
    const frames = group.children.filter((child) => child.frame);
    const inside = group.width - group.paddingInline;
    if (group.arrange === 'column') {
      for (const child of group.fixedWidth ? frames : []) {
        if (Math.abs(child.width - inside) > 1) {
          failures.push(`${at}: ${child.key} is ${child.width}px wide in a fixed column ${inside}px wide inside (it fills)`);
        }
      }
    } else if (group.arrange === 'row') {
      if (group.fixedWidth && frames.length === group.children.length) {
        const used = frames.reduce((sum, child) => sum + child.width, 0) + group.gap * (frames.length - 1);
        if (Math.abs(used - inside) > 1) {
          failures.push(`${at}: its frames take ${used}px of a fixed ${inside}px inside (they fill it)`);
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

// Why the probe gave no result: how it ended, its last steps, and what Electron printed. A probe stopped at its time limit
// prints nothing itself, which left the nightly suite failing for weeks with no more to go on than that.
function stoppedReport(run, stepsFile) {
  const steps = fs.existsSync(stepsFile) ? fs.readFileSync(stepsFile, 'utf8').trim().split('\n') : ['no step: it never opened a window'];
  const ended = run.error === undefined ? `ended with ${run.signal ?? `code ${run.status}`}` : `was stopped (${run.error.code ?? run.error.message})`;
  const printed = (run.stderr || run.stdout || '').slice(0, 1500);
  return `the browser probe gave no result: it ${ended} while on its last step\n    ${steps.slice(-6).join('\n    ')}\n    ${printed}`;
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
    failures.push(stoppedReport(run, path.join(directory, STEPS_FILE)));
  } else {
    const output = JSON.parse(line.slice('RESULT '.length));
    if (output.error !== undefined) {
      failures.push(`the probe ran to the end\n    ${output.error}`);
    } else {
      // Every wait, not only each arrangement's first: a canvas that never held still where nobody looked used up the
      // probe's whole time on a slow runner and was never reported.
      failures.push(...output.restless.map((what) => `${what}: the canvas never held still`));
      for (const result of output.results) {
        failures.push(...check(output.natural, result));
      }
      failures.push(...checkConsistent(output));
    }
  }
  if (failures.length > 0) {
    console.error(`component-canvas-hug: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`component-canvas-hug: passed  [screenshots in ${directory}]`);
  }
})();

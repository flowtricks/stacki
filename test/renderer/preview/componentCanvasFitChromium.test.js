// Goal: Fit on the component canvas fills the part of the canvas the Frame settings card leaves, centred there, at the
// largest zoom that fits, and at that zoom no group heading or frame caption is hidden or drawn under 9px. Labels float
// over the layout (canvasChrome.ts), so a label longer than its box is cut short at the box's edge, never past it.
// The owner's report: frames tiny and off centre, dead space beside them; later, room kept for labels at Fit's zoom
// left empty bands once zoomed in, so labels no longer take room that depends on the zoom.
//
//   node test/renderer/preview/componentCanvasFitChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out and zooms the canvas. The page is built as the
// canvas page is: the real chrome styles and script (canvasChrome.ts) around groups and frames for a Button split by
// variant and emphasis (six frames), five frames with no groups and nine in groups, each frame a 120 by 40 stand-in. The editor's messages are posted as the editor posts
// them: the card's cover on the right (324 px, the card's width and inset), then each arrangement (row, column, wrap)
// for every level, then Fit, in a viewport emulated at the window's size whatever the screen. After each, the probe waits (once per animation frame, bounded) until the world's
// transform holds still, then reads the box around what is drawn on screen (never the world's own padded box), each label's drawn width against its text's width at
// its drawn font, and the crowded and hidden flags. Screenshots go to node_modules/.stacki-test/component-canvas-fit/.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const COVER_PX = 324;
// CHROME_LIMITS.fitMarginScreenPx: the space Fit leaves between the frames and the room's edges, on screen.
const MARGIN_PX = 24;
// Wide enough that every scene has a zoom at which all its labels fit at their least size (9px captions) on every
// platform's system font: the nine in a row need about 720 px of headings on macOS but 852 px in Linux's DejaVu Sans,
// more than the 828 px a 1200 px window leaves beside the card, so there no zoom can hold them and the check measured
// the font, not Fit (issue #131). At 1440 the room is 1068 px inside Fit's margin.
const WINDOW = { width: 1440, height: 800 };
const ARRANGEMENTS = ['row', 'column', 'wrap'];
const EMPHASES = ['primary', 'secondary', 'tertiary'];

const ENTRY = `
import { chromeScript, chromeStyles } from './src/features/preview/componentCanvas/canvasChrome';
import { CANVAS_LEVEL } from './shared/properties/componentCanvas';
window.canvasPage = { styles: chromeStyles('dark'), script: chromeScript(${JSON.stringify(ID)}, 'dark'), level: CANVAS_LEVEL };
`;

// The canvases measured: the owner's Button split by variant and emphasis (six frames in groups), five frames with
// no groups (a component with one varied prop) and nine in groups (three variants by three emphases).
const SCENES = {
  six: { variants: ['main', 'play'], emphases: EMPHASES },
  five: { frames: ['xs', 'sm', 'md', 'lg', 'xl'] },
  nine: { variants: ['main', 'play', 'ghost'], emphases: EMPHASES },
};

// A frame alone in its box leaves its caption to the box's heading, as canvasPage.ts writes it (data-captionless).
function frameMarkup(key, label, lone = false) {
  return `<stacki-frame data-frame="${key}" data-label="${label}"${lone ? ' data-captionless' : ''}><div style="width:120px;height:40px;background:#2f80ff;border-radius:6px"></div></stacki-frame>`;
}

function markup(scene) {
  if (scene.frames !== undefined) {
    return scene.frames.map((size) => frameMarkup(`size=${size}`, `size: ${size}`)).join('');
  }
  const inner = (variant) =>
    scene.emphases
      .map(
        (emphasis) =>
          `<stacki-group data-group="variant=${variant}&amp;emphasis=${emphasis}" data-label="emphasis: ${emphasis}" data-depth="1">${frameMarkup(`variant=${variant}&amp;emphasis=${emphasis}`, 'size: medium', true)}</stacki-group>`,
      )
      .join('');
  return scene.variants
    .map((variant) => `<stacki-group data-group="variant=${variant}" data-label="variant: ${variant}" data-depth="0">${inner(variant)}</stacki-group>`)
    .join('');
}

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const ARRANGEMENTS = ${JSON.stringify(ARRANGEMENTS)};
const SETTLE = \`new Promise((resolve) => {
  let frames = 0, last = '', still = 0;
  const step = () => {
    frames += 1;
    const shape = document.body.style.transform + '|' + document.body.offsetWidth + 'x' + document.body.offsetHeight;
    still = shape === last ? still + 1 : 0;
    last = shape;
    if (still >= 3 && document.fonts.status === 'loaded') { resolve(true); return; }
    if (frames > 600) { resolve(false); return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})\`;
const MEASURE = \`(() => {
  const context = document.createElement('canvas').getContext('2d');
  // What is drawn: every top-level frame or group, with the caption room kept above a frame (its top margin, zoomed).
  const zoom = Number((/scale\\\\(([0-9.]+)\\\\)/.exec(document.body.style.transform) || [0, 1])[1]);
  const tops = [...document.body.children].filter((child) => child.matches('stacki-frame, stacki-group')).map((child) => {
    const box = child.getBoundingClientRect();
    return { left: box.left, right: box.right, top: box.top - parseFloat(getComputedStyle(child).marginTop) * zoom, bottom: box.bottom };
  });
  const world = {
    left: Math.min(...tops.map((box) => box.left)),
    right: Math.max(...tops.map((box) => box.right)),
    top: Math.min(...tops.map((box) => box.top)),
    bottom: Math.max(...tops.map((box) => box.bottom)),
  };
  const labels = [...document.querySelectorAll('stacki-group, stacki-frame:not([data-captionless])')].map((box) => {
    const before = getComputedStyle(box, '::before');
    context.font = before.fontWeight + ' ' + before.fontSize + ' ' + before.fontFamily;
    const text = context.measureText(box.getAttribute('data-label')).width;
    return {
      label: box.getAttribute('data-label'),
      drawn: parseFloat(before.width),
      box: box.getBoundingClientRect().width / zoom,
      text,
      // On screen: the label's type is written in the world's own pixels, which the zoom scales (12px at 200% is
      // written as 6px), so its computed size alone reads under the least whenever Fit zooms in past 100%.
      fontSize: parseFloat(before.fontSize) * zoom,
      hidden: before.visibility === 'hidden' || box.hasAttribute('data-crowded'),
    };
  });
  const match = /scale\\\\(([0-9.]+)\\\\)/.exec(document.body.style.transform);
  return { world: { left: world.left, right: world.right, top: world.top, bottom: world.bottom }, scale: match ? Number(match[1]) : undefined, labels };
})()\`;
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const results = [];
  const win = new BrowserWindow({ show: false, width: ${WINDOW.width}, height: ${WINDOW.height}, useContentSize: true, webPreferences: { backgroundThrottling: false, offscreen: true } });
  try {
   for (const scene of ${JSON.stringify(Object.keys(SCENES))}) {
    await win.loadFile(path.join(DIRECTORY, 'canvas-' + scene + '.html'));
    // The OS clamps a window to its screen: Windows CI's 1024x768 screen left a 1008x681 page, so Fit rightly centred
    // the frames in a smaller room than the checks are written for. The viewport is emulated at the window's size once
    // a page is loaded (sent before the first load, the command never answers), and each result carries the size the
    // page read, checked against it. The canvas fits again when the page's size changes, and Fit is asked for below.
    if (!win.webContents.debugger.isAttached()) {
      win.webContents.debugger.attach('1.3');
    }
    await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width: ${WINDOW.width}, height: ${WINDOW.height}, deviceScaleFactor: 0, mobile: false });
    const post = (message) => win.webContents.executeJavaScript('window.postMessage(' + JSON.stringify(Object.assign({ type: ${JSON.stringify('stacki:component-canvas')}, canvas: ${JSON.stringify(ID)} }, message)) + ', "*")');
    await post({ command: 'inset', right: ${COVER_PX} });
    for (const arrangement of ARRANGEMENTS) {
      const levels = await win.webContents.executeJavaScript('Object.fromEntries([window.canvasLevel, ...[...document.querySelectorAll("stacki-group")].map((group) => group.getAttribute("data-group"))].map((level) => [level, ' + JSON.stringify(arrangement) + ']))');
      await post({ command: 'arrange', levels });
      await win.webContents.executeJavaScript(SETTLE);
      await post({ command: 'zoom', action: 'fit' });
      const settled = await win.webContents.executeJavaScript(SETTLE);
      const measured = await win.webContents.executeJavaScript(MEASURE);
      fs.writeFileSync(path.join(DIRECTORY, scene + '-' + arrangement + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
      const viewport = await win.webContents.executeJavaScript('({ width: innerWidth, height: innerHeight })');
      results.push({ arrangement: scene + ' ' + arrangement, settled, viewport, ...measured });
    }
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
  const where = result.arrangement;
  const room = WINDOW.width - COVER_PX;
  if (result.viewport.width !== WINDOW.width || result.viewport.height !== WINDOW.height) {
    failures.push(
      `${where}: the page is ${result.viewport.width}x${result.viewport.height}, not the ${WINDOW.width}x${WINDOW.height} the checks are written for`,
    );
  }
  if (!result.settled) {
    failures.push(`${where}: the canvas never held still`);
  }
  const { world } = result;
  if (world.left < MARGIN_PX - 0.5 || world.right > room - MARGIN_PX + 0.5 || world.top < MARGIN_PX - 0.5 || world.bottom > WINDOW.height - MARGIN_PX + 0.5) {
    failures.push(`${where}: the fitted frames leave the room beside the card: ${JSON.stringify(world)} in ${room}x${WINDOW.height}`);
  }
  const centreX = (world.left + world.right) / 2;
  const centreY = (world.top + world.bottom) / 2;
  if (Math.abs(centreX - room / 2) > 1 || Math.abs(centreY - WINDOW.height / 2) > 1) {
    failures.push(`${where}: the frames are off centre: (${centreX}, ${centreY}), not (${room / 2}, ${WINDOW.height / 2})`);
  }
  // The largest zoom: the drawn frames fill the room less Fit's margin one way or the other, or Fit's cap is reached.
  const tight =
    Math.abs(world.right - world.left - (room - 2 * MARGIN_PX)) <= 1 ||
    Math.abs(world.bottom - world.top - (WINDOW.height - 2 * MARGIN_PX)) <= 1 ||
    result.scale >= 2 - 0.001;
  if (!tight) {
    failures.push(`${where}: Fit is not at the largest zoom (scale ${result.scale}, drawn ${world.right - world.left}x${world.bottom - world.top})`);
  }
  for (const label of result.labels) {
    if (label.hidden) {
      failures.push(`${where}: "${label.label}" is hidden at fit`);
    }
    if (label.drawn > label.box + 0.5) {
      failures.push(`${where}: "${label.label}" runs past its box at fit (${label.drawn.toFixed(1)} of ${label.box.toFixed(1)} px)`);
    }
    // The canvas writes type sizes to a thousandth of a world pixel, so on screen a 9px label may read a hair under 9.
    if (label.fontSize < 9 - 0.01) {
      failures.push(`${where}: "${label.label}" is drawn at ${label.fontSize}px on screen, under the 9px least`);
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
    console.log('component-canvas-fit: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/component-canvas-fit');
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
  for (const [name, scene] of Object.entries(SCENES)) {
    const html =
      '<!doctype html><html><head><meta charset="utf-8"><style>' +
      page.styles +
      '</style></head><body data-flow="column">' +
      markup(scene) +
      '<script>window.canvasLevel = ' +
      JSON.stringify(page.level) +
      ';</script><script>' +
      page.script +
      '</script></body></html>';
    fs.writeFileSync(path.join(directory, `canvas-${name}.html`), html);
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
      for (const result of output.results) {
        failures.push(...check(result));
      }
    }
  }
  if (failures.length > 0) {
    console.error(`component-canvas-fit: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`component-canvas-fit: passed  [screenshots in ${directory}]`);
  }
})();

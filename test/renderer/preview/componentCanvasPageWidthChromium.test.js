// Goal: on the component canvas a frame that is not fixed hugs a small component and gives a layout component the
// canvas's own width, so its media and container queries answer as on a page that wide. The owner's reports: Button
// frames ("variant" boxes holding "emphasis" frames) far wider than their buttons, the circles pinned left in them; and
// ContentWrapper frames drawn up to 1440px wide on an 895px canvas, a stacked layout under a huge image.
//
//   node test/renderer/preview/componentCanvasPageWidthChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out, queries and zooms. The page is the real chrome
// styles and script (canvasChrome.ts) around the repository's Lumos fixture components, their own <style> blocks read
// from studio/test/fixtures/site, plus small components for what those do not cover: a query container (which has no
// width of its own), a ratio box, a viewport-height block and a query with no container of its own. The viewport is
// emulated at 895px, the canvas zoomed, then widened to 1200px. Layout sizes are read in the canvas's own pixels.
// Then the canvas is zoomed to 17%, 50%, 100% and 200%, where no label may cover a component or another label.
// Screenshots go to node_modules/.stacki-test/component-canvas-page-width/.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const ID = '1c7a5e38-2b9d-4a6f-8e04-6d3b1f9a7c22';
const NARROW_PX = 895;
const WIDE_PX = 1200;
const HEIGHT_PX = 800;
const FRAME_PADDING_PX = 32;
const ZOOMS = [17, 50, 100, 200];

const ENTRY = `
import { chromeScript, chromeStyles } from './src/features/preview/componentCanvas/canvasChrome';
window.canvasPage = { styles: chromeStyles('dark'), script: chromeScript(${JSON.stringify(ID)}, 'dark') };
`;

const fixtureStyles = (file) =>
  [...fs.readFileSync(repoPath(`studio/test/fixtures/site/src/components/${file}`), 'utf8').matchAll(/<style is:global>([\s\S]*?)<\/style>/g)]
    .map((match) => match[1])
    .join('\n');

const VARIABLES = `
:root { --site-gutter: 2rem; --site-margin: 2rem; --nav-height: 4rem; --site-width: calc(100vw - 4rem); --max-width-main: 90rem;
  --space-5: 1.25rem; --space-6: 1.5rem; --space-8: 2rem; --section-space-small: 3rem; --section-space-medium: 4rem;
  --radius-small: 0.5rem; --radius-main: 1rem; --radius-round: 100vw; --border-width: 1px; --background-2: #2a2a2a;
  --button-background: #2f80ff; --button-text: #fff; --button-border: #2f80ff; --button-2-background: #333; --button-2-text: #fff;
  --button-2-border: #666; --link-text: #8ab4ff; --link-border: #8ab4ff; --link-border-hover: #fff; }
body { font: 16px/1.5 sans-serif; color: #eee; }
h2 { margin: 0; font-size: 32px; line-height: 1.2; }
p { margin: 0; }
.image { background: linear-gradient(135deg, #2f80ff, #7a3cff); }
.cq { container-type: inline-size; }
.cq_grid { display: grid; grid-template-columns: 1fr; gap: 1rem; }
@container (width >= 40rem) { .cq_grid { grid-template-columns: 1fr 1fr; } }
.cq_grid > div { height: 4rem; background: #2f80ff; }
.ratio { position: relative; aspect-ratio: 3 / 1; }
.ratio > div { position: absolute; inset: 0; }
.hero { width: 100%; min-height: 50vh; background: #333; }
.adapts { width: 20rem; height: 3rem; background: #333; }
@container (width >= 30rem) { .adapts { background: #2f80ff; height: 5rem; } }
`;

function frame(key, label, content, fixedWidth) {
  const fixed = fixedWidth === undefined ? '' : ` data-fixed-width style="width: ${fixedWidth}px !important"`;
  return `<stacki-frame data-frame="${key}" data-label="${label}"${fixed} data-transparent>${content}</stacki-frame>`;
}

const group = (key, children) => `<stacki-group data-group="${key}" data-label="${key.replace('=', ': ')}" data-depth="0">${children}</stacki-group>`;

const button = (variant, emphasis) => {
  const round = ['play', 'close', 'arrow'].includes(variant);
  const words = round ? '<span style="display:block;width:1em;height:1em;background:currentColor"></span>' : 'Button Text';
  return `<button class="button_wrap ${variant} ${emphasis}">${words}</button>`;
};

const buttons = ['main', 'link', 'play', 'close', 'arrow']
  .map((variant) => {
    const emphases = variant === 'link' ? ['primary'] : ['primary', 'secondary'];
    return group(
      `variant=${variant}`,
      emphases.map((emphasis) => frame(`${variant}-${emphasis}`, `emphasis: ${emphasis}`, button(variant, emphasis))).join(''),
    );
  })
  .join('');

const LOREM = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.';
const LAYOUTS = ['stack', 'auto-width', 'columns', 'breakout', 'contain', 'sticky-content', 'sticky-visual', 'card'];
const layouts = LAYOUTS.map((variant) => {
  const classes = ['layout', variant === 'stack' ? '' : variant === 'card' ? 'card-layout' : variant].join(' ');
  return frame(variant, `variant: ${variant}`, `<div class="${classes}"><div><h2>Heading</h2><p>${LOREM}</p></div><div><div class="image"></div></div></div>`);
}).join('');

const queries = [
  frame('grid', 'grid', '<div class="grid" style="--_cols-md: 3"><div>One</div><div>Two</div><div>Three</div></div>'),
  frame('container', 'container query', '<div class="cq"><div class="cq_grid"><div></div><div></div></div></div>'),
  frame('ratio', 'ratio box', '<div class="ratio"><div class="image"></div></div>'),
  frame('hero', 'viewport height', '<div class="hero">Hero</div>'),
  frame('fixed-container', 'fixed 500', '<div class="cq"><div class="cq_grid"><div></div><div></div></div></div>', 500),
  frame('fixed-adapts', 'fixed 600', '<div class="adapts"></div>', 600),
].join('');

const CASES = {
  buttons: { body: buttons, flow: 'column' },
  layouts: { body: layouts, flow: 'column' },
  queries: { body: queries, flow: 'column' },
};

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const SETTLE = \`new Promise((resolve) => {
  let frames = 0, last = '', still = 0;
  const shape = () => document.body.style.transform + '|' + [...document.querySelectorAll('stacki-frame, stacki-group')].map((box) => box.offsetWidth + 'x' + box.offsetHeight).join(',');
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
  const context = document.createElement('canvas').getContext('2d');
  context.font = '400 12px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';
  const frames = Object.fromEntries([...document.querySelectorAll('stacki-frame')].map((frame) => {
    const root = frame.firstElementChild, grid = frame.querySelector('.cq_grid') || frame.querySelector('.layout, .grid');
    const outer = frame.getBoundingClientRect(), inner = root.getBoundingClientRect();
    return [frame.getAttribute('data-frame'), {
      offCentre: Math.abs((inner.left - outer.left) - (outer.right - inner.right)) / (outer.width / frame.offsetWidth),
      width: frame.offsetWidth, height: frame.offsetHeight, root: root.offsetWidth, rootHeight: root.offsetHeight,
      caption: Math.ceil(context.measureText(frame.getAttribute('data-label')).width),
      columns: grid && getComputedStyle(grid).display === 'grid' ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 1,
    }];
  }));
  const groups = [...document.querySelectorAll('stacki-group')].map((box) => ({
    key: box.getAttribute('data-group'), width: box.offsetWidth,
    held: [...box.children].reduce((sum, child) => sum + child.offsetWidth, 0) + 16 * (box.children.length - 1) + 32,
  }));
  return { frames, groups };
})()\`;
// Pans, as a wheel does, until the first box starts near the top left.
const TO_START = \`(() => {
  const box = document.querySelector('body > stacki-group, body > stacki-frame').getBoundingClientRect();
  window.dispatchEvent(new WheelEvent('wheel', { deltaX: box.left - 24, deltaY: box.top - 48, cancelable: true }));
})()\`;
// Each drawn label's rectangle on screen, from its own computed style, with what it would cover: components and labels.
const LABELS = \`(() => {
  const zoom = Number(/scale\\\\(([0-9.e-]+)\\\\)/.exec(document.body.style.transform)[1]);
  const context = document.createElement('canvas').getContext('2d');
  const drawn = [...document.querySelectorAll('stacki-frame, stacki-group')].filter((box) => !box.hasAttribute('data-captionless')).map((box) => {
    const style = getComputedStyle(box, '::before'), rect = box.getBoundingClientRect();
    context.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    const height = parseFloat(style.height) * zoom;
    const width = Math.min(context.measureText(box.getAttribute('data-label')).width * zoom, parseFloat(style.width) * zoom);
    const group = box.tagName === 'STACKI-GROUP';
    const top = group ? rect.top + parseFloat(style.top) * zoom : rect.top - parseFloat(style.marginBottom) * zoom - height;
    const left = rect.left + (group ? parseFloat(style.left) * zoom : 0);
    return { box, name: box.getAttribute('data-label'), hidden: style.visibility === 'hidden', fontPx: parseFloat(style.fontSize) * zoom,
      left, top, right: left + width, bottom: top + height, boxRight: rect.right, gap: group ? 0 : rect.top - (top + height) };
  }).filter((label) => !label.hidden);
  const hits = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const parts = [...document.querySelectorAll('stacki-frame > *')].map((part) => part.getBoundingClientRect());
  // Boxes kept apart by a name that is not drawn, and rows whose tops differ.
  const empty = [...document.querySelectorAll('stacki-frame[data-crowded][data-unnamed]')].filter((box) => parseFloat(getComputedStyle(box).marginTop) !== 0);
  const ragged = [...document.querySelectorAll('stacki-group')].filter((group) => !group.hasAttribute('data-arrange') && new Set([...group.children].map((child) => child.offsetTop)).size > 1);
  return {
    zoom, count: drawn.length, empty: empty.length, ragged: ragged.map((group) => group.getAttribute('data-group')),
    covering: drawn.filter((label) => parts.some((part) => hits(label, part))).map((label) => label.name),
    crossing: drawn.filter((label, index) => drawn.some((other, at) => at > index && hits(label, other))).map((label) => label.name),
    past: drawn.filter((label) => label.right > label.boxRight + 0.5).map((label) => label.name),
    sizes: [...new Set(drawn.map((label) => Math.round(label.fontPx)))],
    gaps: [...new Set(drawn.filter((label) => label.box.tagName === 'STACKI-FRAME').map((label) => Math.round(label.gap)))],
  };
})()\`;
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const results = {};
  const win = new BrowserWindow({ show: false, width: ${NARROW_PX}, height: ${HEIGHT_PX}, useContentSize: true, webPreferences: { backgroundThrottling: false, offscreen: true } });
  try {
    for (const name of ${JSON.stringify(Object.keys(CASES))}) {
      await win.loadFile(path.join(DIRECTORY, name + '.html'));
      if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3');
      const size = (width) => win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width, height: ${HEIGHT_PX}, deviceScaleFactor: 1, mobile: false });
      const read = async () => {
        const settled = await win.webContents.executeJavaScript(SETTLE);
        return { settled, ...(await win.webContents.executeJavaScript(MEASURE)) };
      };
      const shot = async (file) => fs.writeFileSync(path.join(DIRECTORY, file + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
      const zoom = (action) =>
        win.webContents.executeJavaScript('window.postMessage({ type: "stacki:component-canvas", canvas: "${ID}", command: "zoom", action: "' + action + '", unit: 1 }, "*")');
      await size(${NARROW_PX});
      await read();
      await zoom('fit');
      const narrow = await read();
      const fitted = await win.webContents.executeJavaScript(LABELS);
      await shot(name);
      await zoom('reset');
      const zoomed = await read();
      // Labels at each zoom, the view put on the first boxes for the screenshot.
      const labels = {};
      await size(${NARROW_PX});
      for (const percent of ${JSON.stringify(ZOOMS)}) {
        await win.webContents.executeJavaScript('window.postMessage({ type: "stacki:component-canvas", canvas: "${ID}", command: "zoom", action: "reset", unit: ' + percent / 100 + ' }, "*")');
        await read();
        await win.webContents.executeJavaScript(TO_START);
        await read();
        labels[percent] = await win.webContents.executeJavaScript(LABELS);
        await shot(name + '-' + percent);
      }
      await size(${WIDE_PX});
      const wide = await read();
      results[name] = { narrow, zoomed, wide, labels: { ...labels, fit: fitted } };
    }
    console.log('RESULT ' + JSON.stringify({ results }));
  } catch (error) {
    console.log('RESULT ' + JSON.stringify({ error: String((error && error.stack) || error) }));
  }
  app.exit(0);
});
`;

// At every zoom every label is drawn at one size, clear of what the frames draw and of other labels, within its box's
// width, and the same short way above its frame.
function checkLabels(failures, name, { labels }) {
  for (const percent of [...ZOOMS, 'fit']) {
    const at = percent === 'fit' ? `${name} at Fit` : `${name} at ${percent}%`;
    const read = labels[percent];
    if (percent !== 'fit') {
      expect(failures, `${at} zoom`, Math.round(read.zoom * 100), percent);
    }
    expect(failures, `${at} rooms kept for names not drawn`, read.empty, 0);
    if (read.ragged.length > 0) {
      failures.push(`${at}: rows off one top edge: ${read.ragged.join(', ')}`);
    }
    for (const [what, names] of [
      ['covering content', read.covering],
      ['crossing another label', read.crossing],
      ['running past its box', read.past],
    ]) {
      if (names.length > 0) {
        failures.push(`${at}: labels ${what}: ${names.join(', ')}`);
      }
    }
    if (read.count === 0) {
      failures.push(`${at}: no label is drawn`);
    }
    if (read.sizes.some((size) => size < 12 || size > 13)) {
      failures.push(`${at}: labels are drawn at ${read.sizes.join(', ')}px`);
    }
    if (read.gaps.some((gap) => gap !== 8)) {
      failures.push(`${at}: captions sit ${read.gaps.join(', ')}px above their frames, not 8px`);
    }
  }
}

function expect(failures, what, actual, expected) {
  if (Math.abs(actual - expected) > 1) {
    failures.push(`${what}: ${actual}, not ${expected}`);
  }
}

function checkButtons(failures, { narrow }) {
  for (const [key, drawn] of Object.entries(narrow.frames)) {
    // Its button and the frame's padding, widened only as far as its own caption needs.
    expect(failures, `${key} width (button ${drawn.root})`, drawn.width, Math.max(drawn.root + 2 * FRAME_PADDING_PX, drawn.caption + 2));
    expect(failures, `${key} space left of its button over right`, drawn.offCentre, 0);
    expect(failures, `${key} height`, drawn.height, drawn.rootHeight + 2 * FRAME_PADDING_PX);
  }
  for (const box of narrow.groups) {
    expect(failures, `${box.key} width`, box.width, box.held);
  }
}

function checkLayouts(failures, { narrow, zoomed, wide }) {
  for (const [at, read, width] of [
    ['895', narrow, NARROW_PX],
    ['895 zoomed', zoomed, NARROW_PX],
    ['1200', wide, WIDE_PX],
  ]) {
    for (const variant of LAYOUTS) {
      const drawn = read.frames[variant];
      expect(failures, `${at} ${variant} component width`, drawn.root, width);
    }
    // Lumos's columns split at 64rem (1024px): one column at 895, two at 1200.
    for (const variant of ['columns', 'breakout', 'contain', 'sticky-content', 'sticky-visual']) {
      expect(failures, `${at} ${variant} columns`, read.frames[variant].columns, width >= 1024 ? 2 : 1);
    }
  }
}

function checkQueries(failures, { narrow, wide }) {
  for (const [at, read, width] of [
    ['895', narrow, NARROW_PX],
    ['1200', wide, WIDE_PX],
  ]) {
    for (const key of ['grid', 'container', 'ratio', 'hero']) {
      expect(failures, `${at} ${key} component width`, read.frames[key].root, width);
    }
    expect(failures, `${at} grid columns`, read.frames.grid.columns, 3);
    expect(failures, `${at} container query columns`, read.frames.container.columns, 2);
    // 50vh of the 800px viewport, whatever the frame's own height.
    expect(failures, `${at} hero height`, read.frames.hero.rootHeight, HEIGHT_PX / 2);
    expect(failures, `${at} ratio height`, read.frames.ratio.rootHeight, Math.round(width / 3));
    // A fixed frame answers container queries with the room it gives its component.
    expect(failures, `${at} fixed 500 columns`, read.frames['fixed-container'].columns, 1);
    expect(failures, `${at} fixed 600 query`, read.frames['fixed-adapts'].rootHeight, 80);
  }
}

(async () => {
  let electronPath;
  try {
    electronPath = require('electron');
  } catch {
    electronPath = undefined;
  }
  if (typeof electronPath !== 'string') {
    console.log('component-canvas-page-width: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/component-canvas-page-width');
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
  const components = ['wrapper/ContentWrapper.astro', 'wrapper/Grid.astro', 'Button.astro'].map(fixtureStyles).join('\n');
  for (const [name, { body, flow }] of Object.entries(CASES)) {
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>${page.styles}</style><style>${VARIABLES}${components}</style></head><body data-flow="${flow}">${body}<script>${page.script}</script></body></html>`;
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
      for (const [name, result] of Object.entries(output.results)) {
        for (const [at, read] of Object.entries(result).filter(([key]) => key !== 'labels')) {
          if (!read.settled) {
            failures.push(`${name} ${at}: the canvas never held still`);
          }
        }
      }
      for (const [name, result] of Object.entries(output.results)) {
        checkLabels(failures, name, result);
      }
      checkButtons(failures, output.results.buttons);
      checkLayouts(failures, output.results.layouts);
      checkQueries(failures, output.results.queries);
    }
  }
  if (failures.length > 0) {
    console.error(`component-canvas-page-width: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`component-canvas-page-width: passed  [screenshots in ${directory}]`);
  }
})();

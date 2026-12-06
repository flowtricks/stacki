// Goal: the component canvas's Frame settings card reads in the Props panel's language. Every section heading is one
// plain style (no chip behind Layout unless its label says a value is set: blue chosen here, orange where levels differ,
// as every field label in the card does; never a dot beside it), headings and field labels start at one x, fields end at one x, the Apply to
// dropdown ends where the fields do, the Layout choice is the app's segmented control with each choice named (Row,
// Column, Wrap), no section is a filled card inside the card, and every word and icon in it meets WCAG AA contrast on
// what it is drawn over (4.5:1 for text, 3:1 for icons and the selected segment).
//
//   node test/renderer/preview/componentCanvasCardChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays the card out and resolves its colours. A harness
// bundles the real ComponentCanvasFramePopup with the app's styles and renders it over a stand-in canvas area, for a
// Button whose variant and emphasis each have frames of their own: once with a group selected and nothing chosen, once
// with a Layout chosen (its label is the blue set label), once with the canvas root selected (its levels differ, so the
// label is orange and the canvas's own choice is still marked), and once with a frame selected at All frames (a frame
// holds only its component, so it offers no Layout). Each state is measured after
// the card holds still for a frame (polled once per animation frame, bounded); nothing waits a fixed time. Contrast is
// worked out from computed colours, compositing each translucent fill over the ones under it down to the card.
// Screenshots go to node_modules/.stacki-test/component-canvas-card/.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const STATES = ['frame', 'chosen', 'root', 'leaf'];

const HARNESS = `
import { createRoot } from 'react-dom/client';
import './src/app/styles.css';
import './src/features/style/tokens.css';
import { ComponentCanvasFramePopup } from './src/features/preview/componentCanvas/ComponentCanvasFramePopup';
import { buildCanvasLayout } from './src/features/preview/componentCanvas/canvasModel';

const BUTTON = 'src/components/Button.astro';
const component = {
  file: BUTTON,
  name: 'Button',
  schema: [
    { name: 'variant', type: 'enum', optional: true, options: ['main', 'play'], default: 'main' },
    { name: 'emphasis', type: 'enum', optional: true, options: ['primary', 'secondary'], default: 'primary' },
  ],
};
const layout = buildCanvasLayout(component, { split: ['variant', 'emphasis'] });
const first = layout.frames[0].key;
const noop = () => undefined;
const control = new Proxy({ drawnSize: () => undefined }, { get: (target, key) => (key in target ? target[key] : noop) });
const stateOf = (name) => ({
  kind: 'open',
  id: '0f8fad5b-d9cb-469f-a165-70867728950e',
  component,
  settings: name === 'chosen'
    ? { version: 1, components: { [BUTTON]: { layouts: { 'variant=main': 'column', 'variant=play': 'column' } } } }
    : { version: 1, components: {} },
  layout,
  frame: first,
  scopes: { props: first, frame: name === 'root' ? '*component' : '' },
  rootScope: '*component',
  scale: 1,
  framePanel: 'shown',
  defaults: {},
  instances: [],
  boxes: [],
  root: '',
  subject: name === 'root' ? 'root' : 'frame',
  picked: name === 'leaf' || name === 'root' ? { kind: 'component' } : { kind: 'group', key: 'variant=main' },
  resizing: undefined,
});
const root = createRoot(document.getElementById('root'));
window.renderState = (name) => root.render(<ComponentCanvasFramePopup canvas={control} state={stateOf(name)} />);
window.renderState(${JSON.stringify(STATES[0])});
`;

const HOST =
  '<!doctype html><html class="theme-dark"><head><meta charset="utf-8"><link rel="stylesheet" href="harness.css">' +
  '<style>html,body{margin:0;background:#191919}.preview-frame-wrap{position:fixed;left:0;top:0;width:1000px;height:760px}</style></head>' +
  '<body><div class="preview-frame-wrap"></div><div id="root"></div>' +
  '<script>window.avb=new Proxy({},{get:()=>async()=>({ok:false,error:{code:"x",message:"x"}})});</script><script src="harness.js"></script></body></html>';

// Runs in the page: what the card's layout and colours are.
const MEASURE = `new Promise((resolve) => {
  let frames = 0;
  let last = '';
  const parse = (text) => {
    const match = /rgba?\\(([^)]+)\\)/.exec(text || '');
    if (match === null) return [0, 0, 0, 0];
    const parts = match[1].split(',').map(parseFloat);
    return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
  };
  const over = (top, under) => {
    const alpha = top[3] + under[3] * (1 - top[3]);
    if (alpha === 0) return [0, 0, 0, 0];
    return [0, 1, 2].map((i) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / alpha).concat([alpha]);
  };
  // The colour an element is drawn over: its own fill and its ancestors', composited down to the page.
  const backdrop = (element) => {
    const chain = [];
    for (let node = element; node !== null && node.nodeType === 1; node = node.parentElement) chain.push(parse(getComputedStyle(node).backgroundColor));
    let colour = [25, 25, 25, 1];
    for (const fill of chain.reverse()) colour = over(fill, colour);
    return colour;
  };
  const luminance = (rgb) => {
    const channel = (value) => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  };
  const contrast = (foreground, background) => {
    const shown = over(foreground, background);
    const a = luminance(shown), b = luminance(background);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  const measure = () => {
    frames += 1;
    const card = document.querySelector('.component-canvas-popup');
    const shape = card === null ? '' : card.getBoundingClientRect().height + ':' + card.querySelectorAll('*').length;
    if (card !== null && shape === last && document.fonts.status === 'loaded') {
      const box = (element) => element.getBoundingClientRect();
      const panel = card.querySelector('.component-canvas-panel');
      const headings = [...panel.querySelectorAll('.component-canvas-heading-title')];
      const labels = [...panel.querySelectorAll('.props-field > label')];
      const controls = [...panel.querySelectorAll('.props-field > :not(label)')];
      const scope = panel.querySelector('.dd-trigger.component-canvas-scope');
      const containers = [...panel.querySelectorAll('section, .component-canvas-heading-row, .component-canvas-heading-title, .props-field, .props-field > label')]
        .filter((element) => parse(getComputedStyle(element).backgroundColor)[3] > 0)
        .map((element) => element.tagName.toLowerCase() + '.' + String(element.className).split(' ').join('.'));
      const chips = headings.flatMap((heading) => [...heading.querySelectorAll('*')])
        .filter((element) => parse(getComputedStyle(element).backgroundColor)[3] > 0 && !element.matches('.prop-label.set, .prop-label.embed-editor_prop-orange'))
        .map((element) => element.className);
      const lowText = [];
      const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const element = node.parentElement;
        if (node.textContent.trim() === '' || element.closest('.info-hint-text') !== null) continue;
        const style = getComputedStyle(element);
        if (style.visibility === 'hidden' || style.display === 'none') continue;
        const ratio = contrast(parse(style.color), backdrop(element));
        if (ratio < 4.5) lowText.push(node.textContent.trim().slice(0, 24) + ' ' + ratio.toFixed(2));
      }
      // An icon drawn only on hover (opacity 0 or hidden at rest) is not on screen to be read.
      const opacity = (element) => {
        let product = 1;
        for (let node = element; node !== null && node.nodeType === 1; node = node.parentElement) product *= parseFloat(getComputedStyle(node).opacity);
        return product;
      };
      const lowIcons = [...card.querySelectorAll('svg')]
        .filter((svg) => svg.getBoundingClientRect().width > 0 && opacity(svg) > 0 && getComputedStyle(svg).visibility !== 'hidden')
        .map((svg) => ({ svg, ratio: contrast(parse(getComputedStyle(svg).color), backdrop(svg.parentElement)) }))
        .filter((entry) => entry.ratio < 3)
        .map((entry) => (entry.svg.closest('button,[role]')?.getAttribute('aria-label') ?? entry.svg.parentElement.className) + ' ' + entry.ratio.toFixed(2));
      const arrangement = panel.querySelector('.component-canvas-arrangement');
      const indicator = arrangement?.querySelector('.u-segmented-indicator');
      const track = arrangement === null ? undefined : backdrop(arrangement);
      const layoutLabel = panel.querySelector('section[aria-label="Layout"] .component-canvas-heading-title .prop-label');
      resolve({
        headingStyles: [...new Set(headings.map((heading) => { const s = getComputedStyle(heading); return s.fontSize + ' ' + s.fontWeight + ' ' + s.color; }))],
        headingLefts: headings.map((heading) => box(heading).left),
        labelLefts: labels.map((label) => box(label).left),
        controlLefts: controls.map((control) => box(control).left),
        controlRights: controls.map((control) => box(control).right),
        scopeRight: scope === null ? undefined : box(scope).right,
        containers,
        chips,
        lowText,
        lowIcons,
        arrangementNames: arrangement === null ? [] : [...arrangement.querySelectorAll('button')].map((button) => button.getAttribute('aria-label')),
        selectedContrast: indicator === null || indicator === undefined || track === undefined ? undefined : contrast(parse(getComputedStyle(indicator).backgroundColor), track),
        dots: panel.querySelectorAll('.component-canvas-changed').length,
        sizeChoices: [...(panel.querySelector('.component-canvas-length')?.querySelectorAll('[role="radio"]') ?? [])].map((radio) => radio.textContent),
        layoutLabel: layoutLabel === null ? undefined : String(layoutLabel.className),
        checked: arrangement === null ? 0 : arrangement.querySelectorAll('[aria-checked="true"]').length,
      });
      return;
    }
    last = shape;
    if (frames > 600) {
      resolve({ error: 'the card did not settle' });
      return;
    }
    requestAnimationFrame(step);
  };
  // A measuring error answers at once instead of leaving the probe waiting.
  const step = () => {
    try {
      measure();
    } catch (error) {
      resolve({ error: String((error && error.stack) || error) });
    }
  };
  requestAnimationFrame(step);
})`;

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const STATES = ${JSON.stringify(STATES)};
const MEASURE = ${JSON.stringify(MEASURE)};
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const results = [];
  const win = new BrowserWindow({ show: false, width: 1000, height: 760, webPreferences: { backgroundThrottling: false } });
  try {
    await win.loadFile(path.join(DIRECTORY, 'host.html'));
    for (const state of STATES) {
      await win.webContents.executeJavaScript('window.renderState(' + JSON.stringify(state) + ')');
      const measured = await win.webContents.executeJavaScript(MEASURE);
      fs.writeFileSync(path.join(DIRECTORY, state + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
      results.push({ state, ...measured });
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
  const near = (left, right) => Math.abs(left - right) <= 0.5;
  const where = result.state;
  if (result.headingStyles.length !== 1) {
    failures.push(`${where}: section headings differ in type: ${result.headingStyles.join(' | ')}`);
  }
  const origin = result.headingLefts[0];
  for (const left of [...result.headingLefts, ...result.labelLefts, ...result.controlLefts]) {
    if (!near(left, origin)) {
      failures.push(`${where}: a heading, label or control starts at x=${left}, not ${origin}`);
    }
  }
  const edge = Math.max(...result.controlRights);
  for (const right of result.controlRights) {
    if (!near(right, edge)) {
      failures.push(`${where}: a field ends at x=${right}, not ${edge}`);
    }
  }
  if (result.scopeRight !== undefined && !near(result.scopeRight, edge)) {
    failures.push(`${where}: Apply to ends at x=${result.scopeRight}, not the fields' edge ${edge}`);
  }
  if (result.containers.length > 0) {
    failures.push(`${where}: filled containers inside the card: ${result.containers.join(', ')}`);
  }
  if (result.chips.length > 0) {
    failures.push(`${where}: a section heading draws a chip: ${result.chips.join(', ')}`);
  }
  if (result.lowText.length > 0) {
    failures.push(`${where}: text under 4.5:1: ${result.lowText.join('; ')}`);
  }
  if (result.lowIcons.length > 0) {
    failures.push(`${where}: icons under 3:1: ${result.lowIcons.join('; ')}`);
  }
  if (result.dots > 0) {
    failures.push(`${where}: a heading carries a dot; its label says what is set`);
  }
  // A group's box offers Hug or Fixed, a frame's Fill or Fixed (the root has no size).
  const choices = { frame: 'Hug,Fixed', chosen: 'Hug,Fixed', leaf: 'Fill,Fixed', root: '' }[where];
  if (result.sizeChoices.join(',') !== choices) {
    failures.push(`${where}: the size choices are ${result.sizeChoices.join(', ')}, not ${choices}`);
  }
  if (where === 'leaf') {
    if (result.arrangementNames.length > 0) {
      failures.push(`${where}: a frame, which holds only its component, offers a Layout`);
    }
    return failures;
  }
  if (result.arrangementNames.join(',') !== 'Row,Column,Wrap') {
    failures.push(`${where}: the Layout choices are named ${result.arrangementNames.join(', ')}, not Row, Column, Wrap`);
  }
  if (result.checked !== 1) {
    failures.push(`${where}: ${result.checked} Layout choices are marked, not exactly one`);
  }
  if (result.selectedContrast === undefined || result.selectedContrast < 1.3) {
    failures.push(`${where}: the selected Layout segment does not stand out from its track (${result.selectedContrast})`);
  }
  const label = result.layoutLabel ?? '';
  const expected = { frame: 'plain', chosen: 'set', root: 'embed-editor_prop-orange' }[where];
  const shown = label.includes('embed-editor_prop-orange') ? 'embed-editor_prop-orange' : label.includes('set') ? 'set' : 'plain';
  if (shown !== expected) {
    failures.push(`${where}: the Layout label is ${shown}, not ${expected} (${label})`);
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
    console.log('component-canvas-card: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/component-canvas-card');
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
        if (result.error !== undefined) {
          failures.push(`${result.state}: ${result.error}`);
        } else {
          failures.push(...check(result));
        }
      }
    }
  }
  if (failures.length > 0) {
    console.error(`component-canvas-card: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`component-canvas-card: passed  [screenshots in ${directory}]`);
  }
})();

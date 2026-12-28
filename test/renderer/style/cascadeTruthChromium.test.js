// Goal: a label is grey ("overridden") only when something really beats the picked selector. The user's
// case was one selector, `.cta_layout`, whose `grid-template-columns: repeat(2, minmax(0, 1fr))` drew the
// Grid and Columns labels grey: Chromium holds that value as `repeat(2, minmax(0px, 1fr))`, and the panel
// compared the two spellings as text.
//
//   node test/renderer/style/cascadeTruthChromium.test.js
//
// Method: a hidden Chromium window (the Electron binary), because only a browser spells a value its own
// way and only a browser runs a cascade. The probe bundles the app's own path: the canvas's reader
// (electron/preload/frameAuthoredStyles.ts) answers for an element of a fixture page, the answer crosses
// the boundary parser, and the panel's real parser, matcher, resolver and check decide.
//   1. Sweep: each value the panel's controls write or a person types, alone in one rule. None may be
//      overridden, both when the stylesheet has a file (Vite's id) and when it has none, so the
//      comparison of values and the comparison of rules are each held on their own.
//   2. Rules that say more than one thing about a property, scoped styles, selectors spelled another way,
//      logical margins, inline styles: still not overridden.
//   3. Real overrides: another selector, an inline style, a value a script sets, a rule no listed file
//      holds, a media query. Each is overridden, and the winner named is the one the page uses.
//   4. The real StylePanel mounted over a canvas that answers with the real reader: the labels' classes.
// No fixed pause: the panel is waited on by the state it draws, for at most a stated number of frames.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');
const { runElectronProbe } = require('../../helpers/electronProbe.js');

// Every kind of value the panel edits, in the spellings people and the panel's controls write.
const SWEEP = [
  ['grid-template-columns', 'repeat(2, minmax(0, 1fr))'],
  ['grid-template-columns', 'repeat(2,1fr)'],
  ['grid-template-columns', 'repeat(auto-fit,minmax(min(100%,12rem),1fr))'],
  ['grid-template-rows', 'repeat(3, minmax(0, auto))'],
  ['grid-template-areas', "'a b' 'c d'"],
  ['grid-auto-columns', 'minmax(0,1fr)'],
  ['grid-auto-flow', 'row dense'],
  ['grid-column', '1/-1'],
  ['grid-column', 'span 2 / span 2'],
  ['grid-area', '1 / 1 / 2 / 3'],
  ['gap', '.5rem'],
  ['gap', '1rem 1rem'],
  ['column-gap', '0'],
  ['display', 'Grid'],
  ['flex', '1'],
  ['flex', '0 0 auto'],
  ['flex-grow', '1.0'],
  ['flex-basis', '0'],
  ['aspect-ratio', '16/9'],
  ['width', '.5rem'],
  ['width', '50.0%'],
  ['width', 'calc(100% - 2rem)'],
  ['width', 'calc( (100% - 1rem)/2 )'],
  ['width', 'calc(1rem + 100%)'],
  ['max-width', 'min(100%,80rem)'],
  ['min-height', '100SVH'],
  ['font-size', 'clamp(1rem,2vw + .5rem,3rem)'],
  ['margin-top', '-.5rem'],
  ['margin', '0 auto'],
  ['padding', '1rem 2rem'],
  ['padding', '1rem 1rem 1rem 1rem'],
  ['inset', '0'],
  ['inset', '0 auto auto 0'],
  ['top', '+1px'],
  ['object-position', 'left top'],
  ['z-index', '01'],
  ['color', '#fff'],
  ['color', '#FF000080'],
  ['color', 'RED'],
  ['color', 'rgba(0,0,0,.5)'],
  ['color', 'rgb(0 0 0 / 50%)'],
  ['color', 'hsl(210 50% 50%)'],
  ['color', 'hsla(210, 50%, 50%, .5)'],
  ['color', 'oklch(70% .1 200)'],
  ['color', 'color-mix(in srgb,#fff 20%,transparent)'],
  ['color', 'currentColor'],
  ['color', 'var(--brand,#fff)'],
  ['background-color', '#0d9488'],
  ['background-image', 'linear-gradient(90deg,#fff 0%,#000 100%)'],
  ['background-image', 'linear-gradient(to right, rgba(0,0,0,0), #000)'],
  ['background-image', 'radial-gradient(circle at center, #fff, #000)'],
  ['background-image', 'url(pic.png)'],
  ['background-image', "url('pic.png')"],
  ['background', '#fff'],
  ['background', '#fff url(pic.png) no-repeat center / cover'],
  ['background-position', 'center'],
  ['background-position', '0 0'],
  ['background-size', '100% auto'],
  ['background-repeat', 'repeat no-repeat'],
  ['border', '1px solid #eee'],
  ['border', '0'],
  ['border-color', '#abc'],
  ['border-top-color', '#abc'],
  ['border-radius', '.5rem'],
  ['border-top-left-radius', '.25em'],
  ['outline', '2px solid #00f'],
  ['outline-offset', '.125rem'],
  ['box-shadow', '0 1px 2px rgba(0,0,0,.1)'],
  ['box-shadow', '0 0 0 1px #000, inset 0 .5rem 1rem #fff'],
  ['text-shadow', '0 1px 2px #000'],
  ['transition', 'opacity .2s ease'],
  ['transition', 'all 200ms cubic-bezier(.4,0,.2,1), color .3s'],
  ['transition-duration', '.2s'],
  ['transition-timing-function', 'cubic-bezier(.4, 0, .2, 1)'],
  ['animation', 'spin 1s linear infinite'],
  ['transform', 'translate(0, -50%)'],
  ['transform', 'translate3d(0,0,0) rotate(.5turn) scale(1.0)'],
  ['transform', 'rotate(0)'],
  ['transform-origin', 'left top'],
  ['rotate', '45.0deg'],
  ['scale', '1.10'],
  ['filter', 'blur(.5rem) brightness(110%)'],
  ['filter', 'drop-shadow(0 1px 2px #000)'],
  ['filter', 'blur(5px) /* invert(1) */'],
  ['backdrop-filter', 'blur(0)'],
  ['clip-path', 'polygon(0 0,100% 0,100% 100%)'],
  ['clip-path', 'inset(0 round .5rem)'],
  ['opacity', '.5'],
  ['opacity', '50%'],
  ['font-family', "'Inter',sans-serif"],
  ['font-family', 'Helvetica Neue, Arial'],
  ['font-weight', 'BOLD'],
  ['font', '700 1rem/1.5 Arial'],
  ['font-feature-settings', "'liga' 1"],
  ['font-variation-settings', "'wght' 400"],
  ['line-height', '1.50'],
  ['letter-spacing', '-.02em'],
  ['text-decoration', 'underline'],
  ['text-decoration', 'underline 2px #f00'],
  ['text-wrap', 'balance'],
  ['overflow', 'hidden'],
  ['overflow', 'auto auto'],
  ['columns', '2 auto'],
  ['mask-image', 'linear-gradient(#000,transparent)'],
  ['-webkit-mask-image', 'linear-gradient(#000,transparent)'],
  ['-webkit-text-stroke', '1px #000'],
  ['cursor', 'url(hand.png),pointer'],
  ['grid-gap', '.5rem'],
  ['word-wrap', 'break-word'],
  ['width', 'var( --size )'],
  ['gap', 'var(--gap)'],
  ['padding', 'var(--gap) 1rem'],
  ['--brand', '#FFF'],
];

const PROJECT_FILE = '/fixture/src/styles/site.css';

const HARNESS = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { inspectAuthoredProperties } from './electron/preload/frameAuthoredStyles';
import { queryAuthoredStyles } from './electron/preload/frameStyleSources';
import { parseCascadeProperty } from './shared/properties/cascadeOrigin';
import { collectRules } from './src/features/style/model/css';
import { parseRegion } from './src/features/style/model/cssRegions';
import { computeRuleModel } from './src/features/style/model/cascade';
import { resolveStyle } from './src/features/style/model/resolved';
import { applyCascadeTruth } from './src/features/style/model/cascadeTruth';
import StylePanel from './src/features/style/StylePanel';
import { setCanvasFrame, receiveCanvasReply } from './src/editor/canvasQuery';

const stage = document.getElementById('stage');

// A page: \`sheets\` are { css, file?, listed? }. A sheet with \`listed: false\` is on the page and not in the project.
function drawPage({ sheets, markup, script }) {
  document.querySelectorAll('style[data-fixture]').forEach((style) => style.remove());
  for (const sheet of sheets) {
    const style = document.createElement('style');
    style.dataset.fixture = '';
    if (sheet.file !== undefined) { style.dataset.viteDevId = sheet.file; }
    style.textContent = sheet.served ?? sheet.css;
    document.head.append(style);
  }
  stage.innerHTML = markup;
  const element = stage.querySelector('[data-target]');
  if (script !== undefined) { new Function('element', script)(element); }
  return element;
}

async function settle(input) {
  const element = drawPage(input);
  const order = { n: 0 };
  const rules = input.sheets.filter((sheet) => sheet.listed !== false).flatMap((sheet, index) => {
    const listedPath = sheet.path ?? ${JSON.stringify(PROJECT_FILE)};
    const region = parseRegion({ start: 0, end: sheet.css.length, css: sheet.css, root: undefined });
    return collectRules(region, { embedKey: 'file:' + listedPath, embedLabel: listedPath, fromComponent: false, componentName: undefined, regionIndex: 0, idSeed: 'sheet' + index, order });
  });
  const plain = (text) => text.replace(/:global\\((.*?)\\)/g, '$1');
  const domMatched = new Map(rules.flatMap((rule) => rule.selectors.map((selector) => [selector.text, element.matches(plain(selector.text))])));
  const ruleModel = await computeRuleModel(rules, { rootKey: 'root', view: undefined, domMatched });
  const inline = (input.inline ?? []).length === 0 ? undefined : { declarations: input.inline.map(([property, value]) => ({ property, value, important: false })), selected: input.active === 'inline' };
  const ranked = resolveStyle(ruleModel, '', input.active === 'inline' ? '' : input.active, undefined, inline);
  const names = [...ranked.props.keys()];
  const origins = JSON.parse(JSON.stringify(inspectAuthoredProperties(element, names).origins));
  const truth = new Map(Object.entries(origins).map(([name, origin]) => [name, parseCascadeProperty(origin)]));
  const resolved = applyCascadeTruth(ranked, truth);
  return Object.fromEntries(names.map((name) => {
    const prop = resolved.props.get(name);
    return [name, { overridden: prop.overridden, value: prop.winner.value, selector: prop.winner.selectorText, origin: prop.winner.origin, browser: truth.get(name)?.winner?.value }];
  }));
}

window.settleAll = async (inputs) => {
  const results = [];
  for (const input of inputs) { results.push(await settle(input)); }
  return results;
};

const until = (condition, framesMax = 1200) => new Promise((resolve) => {
  let frames = 0;
  const tick = () => {
    const value = condition();
    frames += 1;
    if (value) { resolve(value); } else if (frames > framesMax) { resolve(undefined); } else { requestAnimationFrame(tick); }
  };
  tick();
});

// The real panel over this page: the canvas's half answers from the page with the real reader.
window.panelLabels = async (input) => {
  const element = drawPage(input);
  const sheet = input.sheets[0];
  const file = { rel: 'src/styles/site.css', name: 'site.css', path: ${JSON.stringify(PROJECT_FILE)}, size: sheet.css.length };
  window.avb = {
    onCssChanged: () => () => {},
    onFsChanged: () => () => {},
    listStyleFiles: async () => ({ files: [file] }),
    listAstroStyleFiles: async () => ({ files: [] }),
    listAssets: async () => ({ entries: [] }),
    readStyleFile: async () => ({ css: sheet.css }),
    writeStyleFile: async () => ({ ok: true }),
  };
  let cascades = 0;
  setCanvasFrame({ postMessage: (message) => {
    if (message?.type !== 'avb:query') { return; }
    const matched = Object.fromEntries((message.selectors ?? []).map((selector) => [selector, element.matches(selector)]));
    const props = message.props ?? [];
    const computed = getComputedStyle(element);
    const authored = queryAuthoredStyles(element, props, 'element');
    const reply = JSON.parse(JSON.stringify({ id: message.id, found: true, identity: { tag: 'div', classes: [...element.classList], attributes: {} }, matched, computed: {},
      computedProps: Object.fromEntries(props.map((name) => [name, computed.getPropertyValue(name)])), ...authored }));
    cascades += Object.keys(authored.authoredOrigins).length;
    queueMicrotask(() => receiveCanvasReply(reply));
  } });
  const node = { id: '0', kind: 'element', name: 'div', props: { class: { type: 'string', value: element.className } }, children: [] };
  const container = document.createElement('div');
  container.className = 'style-panel-host';
  document.body.append(container);
  const root = createRoot(container);
  root.render(React.createElement(StylePanel, { project: { path: '/fixture' }, model: { nodes: [node] }, node, pathOf: (id) => id,
    openFilePath: '/fixture/src/pages/index.astro', openFileKind: 'page', renderedClasses: [...element.classList], renderedClassesKnown: true }));
  const labels = () => [...container.querySelectorAll('.embed-editor_size-label, .embed-editor_prop-label')].map((label) => ({ text: label.textContent.trim(), className: label.className }));
  // The browser has answered, and the panel has drawn the same labels for thirty frames in a row since.
  let last = '';
  let same = 0;
  const steady = await until(() => {
    const now = JSON.stringify(labels());
    same = now === last && cascades > 0 && /Columns/.test(now) ? same + 1 : 0;
    last = now;
    return same >= 30;
  });
  const result = { steady: steady === true, cascades, labels: labels(), text: container.textContent.slice(0, 300) };
  root.unmount();
  container.remove();
  return result;
};
`;

const DIV = '<div class="cta_layout" data-target></div>';
const one = (css, more = {}) => ({ sheets: [{ css, file: PROJECT_FILE }], markup: DIV, active: '.cta_layout', ...more });
const nameless = (css, more = {}) => ({ sheets: [{ css }], markup: DIV, active: '.cta_layout', ...more });

// { name, input, prop }: nothing beats the picked selector.
const FREE = [
  { name: 'a longhand after its shorthand', prop: 'gap', input: nameless('.cta_layout { gap: 1rem; row-gap: 2rem; }') },
  { name: 'a side after the padding shorthand', prop: 'padding', input: nameless('.cta_layout { padding: 1rem; padding-left: 2rem; }') },
  { name: 'a background with a longhand after it', prop: 'background', input: nameless('.cta_layout { background: #fff; background-size: cover; }') },
  { name: 'an invalid fallback after a valid value', prop: 'width', input: nameless('.cta_layout { width: 10rem; width: nonsense(1); }') },
  { name: 'an important value', prop: 'color', input: nameless('.cta_layout { color: #fff !important; }') },
  { name: 'a logical margin over an earlier physical one', prop: 'margin-top', input: nameless('div { margin-top: 0; } .cta_layout { margin-block: 2rem; }') },
  {
    name: 'a logical padding over an earlier physical one',
    prop: 'padding-left',
    input: nameless('div { padding: 0; } .cta_layout { padding-inline: 2rem; }'),
  },
  {
    name: 'an address the dev server rewrote',
    prop: 'background-image',
    input: {
      ...one('.cta_layout { background-image: url("./pic.png"); }'),
      sheets: [
        {
          css: '.cta_layout { background-image: url("./pic.png"); }',
          served: '.cta_layout { background-image: url("/src/styles/pic.png"); }',
          file: PROJECT_FILE,
        },
      ],
    },
  },
  {
    name: 'a value a preprocessor compiled',
    prop: 'color',
    input: { ...one(''), sheets: [{ css: '.cta_layout { color: $brand; }', served: '.cta_layout { color: #f00; }', file: PROJECT_FILE }] },
  },
  {
    name: 'an edit the page does not hold yet',
    prop: 'gap',
    input: { ...one(''), sheets: [{ css: '.cta_layout { gap: 3rem; }', served: '.cta_layout { gap: 2rem; }', file: PROJECT_FILE }] },
  },
  {
    name: 'a scoped style in a folder with a space',
    prop: 'color',
    input: {
      markup: '<div class="cta_layout" data-astro-cid-abc123 data-target></div>',
      active: '.cta_layout',
      sheets: [
        { css: 'div { color: #000; }', path: '/my site/src/components/Card.astro', file: '/my site/src/styles/base.css' },
        {
          css: '.cta_layout { color: $brand; }',
          served: '.cta_layout[data-astro-cid-abc123] { color: #f00; }',
          path: '/my site/src/components/Card.astro',
          file: '/my site/src/components/Card.astro?astro&type=style&index=0&lang.css',
        },
      ],
    },
  },
  {
    name: 'a shorthand holding a variable over a plain one',
    prop: 'padding-top',
    input: nameless('div { padding: 0; } .cta_layout { padding: var(--gap) 1rem; }'),
  },
  {
    name: 'a nested rule',
    prop: 'padding-top',
    input: {
      ...nameless('div { padding: 0; } .hero { .cta_layout { padding: var(--gap) 1rem; } }'),
      markup: `<section class="hero">${DIV}</section>`,
      active: '.hero .cta_layout',
    },
  },
  {
    name: 'a nested rule written with &',
    prop: 'padding-top',
    input: {
      ...nameless('div { padding: 0; } .hero { & > .cta_layout { padding: var(--gap) 1rem; } }'),
      markup: `<section class="hero">${DIV}</section>`,
      active: '.hero > .cta_layout',
    },
  },
  {
    name: 'a nested compound',
    prop: 'color',
    input: {
      ...one(''),
      sheets: [
        { css: '.cta_layout { color: #000; &.is-on { color: $brand; } }', served: '.cta_layout { color: #000; &.is-on { color: #f00; } }', file: PROJECT_FILE },
      ],
      markup: '<div class="cta_layout is-on" data-target></div>',
      active: '.cta_layout.is-on',
    },
  },
  { name: 'a declaration after a nested rule', prop: 'gap', input: nameless('.cta_layout { gap: .5rem; &:hover { color: #000; } row-gap: 1rem; }') },
  {
    name: 'an imported stylesheet whose address was rewritten',
    prop: 'background-image',
    input: {
      ...one(''),
      sheets: [
        {
          css: '.cta_layout { background-image: url(../img/pic.png); }',
          served: '.cta_layout { background-image: url("/src/img/pic.png"); }',
          path: '/fixture/src/styles/base.css',
          file: '/fixture/src/styles/global.css',
        },
      ],
    },
  },
  {
    name: 'an inline style with a longhand after its shorthand',
    prop: 'gap',
    input: {
      ...nameless(''),
      markup: '<div class="cta_layout" style="gap:1rem;row-gap:2rem" data-target></div>',
      active: 'inline',
      inline: [
        ['gap', '1rem'],
        ['row-gap', '2rem'],
      ],
    },
  },
  {
    name: 'an inline color',
    prop: 'color',
    input: { ...nameless(''), markup: '<div class="cta_layout" style="color:#fff" data-target></div>', active: 'inline', inline: [['color', '#fff']] },
  },
];

const GRID = '.cta_layout { display: grid; gap: 2rem; grid-template-columns: repeat(2, minmax(0, 1fr)); }';
const LIBRARY = '/fixture/node_modules/kit/kit.css';

// { name, input, prop, winner }: the page uses something else, and the panel names it.
const BEATEN = [
  {
    name: 'a stronger selector',
    prop: 'color',
    winner: { selector: 'div.cta_layout', value: '#000' },
    input: one('.cta_layout { color: #fff; } div.cta_layout { color: #000; }'),
  },
  {
    name: 'an inline style',
    prop: 'color',
    winner: { origin: 'inline', value: '#000' },
    input: { ...one('.cta_layout { color: #fff; }'), markup: '<div class="cta_layout" style="color:#000" data-target></div>', inline: [['color', '#000']] },
  },
  {
    name: 'a value a script set',
    prop: 'grid-template-columns',
    winner: { origin: 'browser', selector: 'style' },
    input: { ...one(GRID), script: "element.style.gridTemplateColumns = 'repeat(3, minmax(0, 1fr))'" },
  },
  {
    name: 'a script value over the inline one',
    prop: 'gap',
    winner: { origin: 'browser', selector: 'style', value: '5px' },
    input: {
      ...one(''),
      markup: '<div class="cta_layout" style="gap:1rem" data-target></div>',
      active: 'inline',
      inline: [['gap', '1rem']],
      script: "element.style.gap = '5px'",
    },
  },
  {
    name: 'an unlisted rule with another selector',
    prop: 'color',
    winner: { origin: 'browser', selector: 'body .cta_layout' },
    input: {
      ...one(''),
      sheets: [
        { css: '.cta_layout { color: #fff; }', file: PROJECT_FILE },
        { css: 'body .cta_layout { color: #000; }', file: LIBRARY, listed: false },
      ],
    },
  },
  {
    name: 'an unlisted rule with the same selector',
    prop: 'color',
    winner: { origin: 'browser', selector: '.cta_layout' },
    input: {
      ...one(''),
      sheets: [
        { css: '.cta_layout { color: #fff; }', file: PROJECT_FILE },
        { css: '.cta_layout { color: #000; }', file: LIBRARY, listed: false },
      ],
    },
  },
  {
    name: 'an unlisted rule when the listed file is not on the page',
    prop: 'color',
    winner: { origin: 'browser', selector: '.cta_layout' },
    input: {
      ...one(''),
      sheets: [
        { css: '.cta_layout { color: #fff; }', served: '', file: PROJECT_FILE },
        { css: '.cta_layout { color: #000; }', file: LIBRARY, listed: false },
      ],
    },
  },
  {
    name: 'an unlisted rule with another address',
    prop: 'background-image',
    winner: { origin: 'browser' },
    input: {
      ...one(''),
      sheets: [
        { css: '.cta_layout { background-image: url(pic.png); }', file: PROJECT_FILE },
        { css: '.cta_layout { background-image: url(/kit/other.png); }', file: LIBRARY, listed: false },
      ],
    },
  },
  {
    name: 'an important rule of a weaker selector',
    prop: 'color',
    winner: { selector: 'div', value: '#000' },
    input: one('div { color: #000 !important; } .cta_layout { color: #fff; }'),
  },
  {
    name: 'a stronger shorthand holding a variable',
    prop: 'padding-top',
    winner: { selector: 'div.cta_layout' },
    input: one('.cta_layout { padding: 0; } div.cta_layout { padding: var(--gap) 1rem; }'),
  },
  {
    name: 'the same selector in a media query',
    prop: 'color',
    winner: { origin: 'browser', selector: '.cta_layout' },
    input: one('.cta_layout { color: #fff; } @media (min-width: 1px) { .cta_layout { color: #000; } }'),
  },
  {
    name: 'a later rule with a logical margin',
    prop: 'margin-top',
    winner: { selector: 'div.cta_layout', value: '2rem' },
    input: one('.cta_layout { margin-top: 0; } div.cta_layout { margin-block: 2rem; }'),
  },
];

const PROBE = `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const { openProbeWindow } = require(${JSON.stringify(repoPath('test/helpers/probeWindow.js'))});
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const input = JSON.parse(fs.readFileSync(process.argv[process.argv.indexOf('--input') + 1], 'utf8'));
  const win = openProbeWindow(BrowserWindow, { show: false, width: 900, height: 600, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
  let output;
  try {
    await win.loadFile(input.host);
    const run = (code) => win.webContents.executeJavaScript(code);
    output = { cases: await run('window.settleAll(' + JSON.stringify(input.cases) + ')'), panels: [] };
    for (const panel of input.panels) { output.panels.push(await run('window.panelLabels(' + JSON.stringify(panel) + ')')); }
  } catch (error) { output = { error: String((error && error.stack) || error) }; }
  fs.writeFileSync(input.result, JSON.stringify(output));
  win.destroy();
  app.exit(0);
});
`;

const SWEEP_CASES = SWEEP.flatMap(([prop, value]) => [
  { name: `${prop}: ${value} (file known)`, prop, input: one(`.cta_layout { ${prop}: ${value}; }`) },
  { name: `${prop}: ${value} (file unknown)`, prop, input: nameless(`.cta_layout { ${prop}: ${value}; }`) },
]);
const CASES = [...SWEEP_CASES, ...FREE, ...BEATEN];
const PANELS = [one(GRID), one(`${GRID} div.cta_layout { grid-template-columns: 1fr; }`)];

// One launch answers every case: starting Electron is the slow part.
function runProbe() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-cascade-truth-'));
  try {
    buildSync({
      stdin: { contents: HARNESS, resolveDir: repoPath('.'), loader: 'tsx', sourcefile: 'harness.tsx' },
      bundle: true,
      outfile: path.join(directory, 'harness.js'),
      platform: 'browser',
      format: 'iife',
      jsx: 'automatic',
      logLevel: 'silent',
      loader: { '.css': 'empty', '.svg': 'text' },
      define: { 'process.env.NODE_ENV': '"production"' },
    });
    const host = path.join(directory, 'host.html');
    fs.writeFileSync(host, '<!doctype html><meta charset="utf-8"><body><div id="stage"></div><script src="harness.js"></script></body>');
    const input = path.join(directory, 'input.json');
    const result = path.join(directory, 'result.json');
    fs.writeFileSync(input, JSON.stringify({ host, result, cases: CASES.map((entry) => entry.input), panels: PANELS }));
    const probe = path.join(directory, 'probe.js');
    fs.writeFileSync(probe, PROBE);
    const environment = { ...process.env };
    delete environment.ELECTRON_RUN_AS_NODE;
    environment.NODE_OPTIONS = `${environment.NODE_OPTIONS ?? ''} --require ${JSON.stringify(repoPath('test/helpers/hideDockPreload.js'))}`.trim();
    // A throwaway profile and an in-memory keychain: nothing of the person's own is read.
    const run = runElectronProbe(require('electron'), [probe, '--use-mock-keychain', `--user-data-dir=${path.join(directory, 'profile')}`, '--input', input], {
      env: environment,
    });
    assert.ok(fs.existsSync(result), `the probe answered\n${run.stderr || run.stdout}`);
    const output = JSON.parse(fs.readFileSync(result, 'utf8'));
    assert.equal(output.error, undefined);
    return output;
  } finally {
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

let answered;
const output = () => (answered ??= runProbe());
const resultOf = (entry) => {
  const result = output().cases[CASES.indexOf(entry)]?.[entry.prop.startsWith('--') ? entry.prop : entry.prop.toLowerCase()];
  assert.ok(result, `${entry.name}: the panel lists the property`);
  return result;
};
const describe = (entry, result) => `${entry.name} => browser ${JSON.stringify(result.browser)}, winner ${result.origin} ${result.selector} ${result.value}`;

test('no value alone in its rule is overridden, however the browser spells it', () => {
  const grey = SWEEP_CASES.map((entry) => ({ entry, result: resultOf(entry) })).filter(({ result }) => result.overridden || result.origin !== 'embed');
  // The message lists every one, where a compared array is cut short.
  assert.equal(grey.length, 0, grey.map(({ entry, result }) => describe(entry, result)).join('\n'));
});

test('the browser does re-spell what the panel writes, so the sweep tests something', () => {
  const grid = resultOf(SWEEP_CASES[0]);
  assert.equal(grid.browser, 'repeat(2, minmax(0px, 1fr))');
  assert.equal(grid.value, 'repeat(2, minmax(0, 1fr))', 'the row keeps the value as the file writes it');
});

for (const entry of FREE) {
  test(`not overridden: ${entry.name}`, () => {
    const result = resultOf(entry);
    assert.equal(result.overridden, false, describe(entry, result));
    assert.notEqual(result.origin, 'browser', describe(entry, result));
  });
}

for (const entry of BEATEN) {
  test(`overridden: ${entry.name}`, () => {
    const result = resultOf(entry);
    assert.equal(result.overridden, true, describe(entry, result));
    for (const [key, value] of Object.entries(entry.winner)) {
      assert.equal(result[key], value, describe(entry, result));
    }
  });
}

test('the panel draws Grid and Columns as set here for one selector, and grey when another beats it', () => {
  const [free, beaten] = output().panels;
  assert.ok(free.steady, `the panel settled: ${JSON.stringify(free).slice(0, 800)}`);
  assert.ok(beaten.steady, 'the second panel settled');
  const states = (panel, text) => panel.labels.filter((label) => label.text === text).map((label) => label.className);
  for (const text of ['Grid', 'Columns', 'Display', 'Gap']) {
    assert.ok(states(free, text).length > 0, `${text} is drawn: ${JSON.stringify(free.labels)}`);
    assert.ok(!states(free, text).some((name) => name.includes('is-overridden')), `${text} is not grey: ${states(free, text)}`);
  }
  assert.ok(
    states(beaten, 'Columns').some((name) => name.includes('is-overridden')),
    `Columns is grey: ${states(beaten, 'Columns')}`,
  );
  assert.ok(!states(beaten, 'Gap').some((name) => name.includes('is-overridden')), 'Gap is still set here');
});

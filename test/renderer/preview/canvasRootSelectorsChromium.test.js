// Goal: a theme the person chooses on the component canvas root (<html>) is the theme every frame and the canvas surface
// are drawn in, whichever way the project's CSS names it, and the page's own theme where nothing is chosen. The owner's
// report: theme-dark on the root and the frames still in the page's theme. The canvas page was served as
// `<html class="theme-dark" class="theme-dark theme-light stacki-designer">` (one class per spread) and Chromium keeps
// the first, so the chosen class never reached the root; merged instead, two theme classes left the site's rule order
// to decide. The selector forms covered: `.theme-dark`, `html.theme-dark`, `:root.theme-dark`, `body.theme-dark`, a
// page's `[data-theme="dark"]` (kept while nothing is chosen, taken off by a chosen class), and
// `@media (prefers-color-scheme: dark)` where nothing is chosen (it follows the app's light or dark appearance).
//
//   node test/renderer/preview/canvasRootSelectorsChromium.test.js
//
// Method: the real canvas page source (canvasPage.ts) for each case's page context and chosen classes. Its <html> and
// <body> tags are rendered the way Astro renders them, each spread and attribute in order, a duplicate included, with
// the page's own frontmatter evaluated for the values; the real chrome styles, then the case's site stylesheet, then
// one frame holding a button. Run under the Electron binary, which alone parses the attributes and resolves the
// cascade as the canvas does; the probe reads the button's and the root's computed backgrounds.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const loadRenderer = require('../../helpers/rendererModule');
const { repoPath } = require('../../helpers/sources.js');

const page = loadRenderer('src/features/preview/componentCanvas/canvasPage.ts');
const chrome = loadRenderer('src/features/preview/componentCanvas/canvasChrome.ts');

const LIGHT = 'rgb(255, 255, 255)';
const DARK = 'rgb(0, 0, 0)';
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const BUTTON = 'src/components/Button.astro';
const PAINT = `.button { background-color: var(--background); } :root, [class*="theme-"] { background-color: var(--background); }`;
// Lumos's order: light (with :root) first, dark after.
const LUMOS = `:root, .theme-light { --background: ${LIGHT}; } .theme-dark { --background: ${DARK}; } ${PAINT}`;
// The other order: dark first, light after, so a page's theme-light beside a chosen theme-dark would draw light.
const DARK_FIRST = `:root { --background: ${LIGHT}; } .theme-dark { --background: ${DARK}; } .theme-light { --background: ${LIGHT}; } ${PAINT}`;
const HTML_FORM = `:root { --background: ${LIGHT}; } html.theme-dark { --background: ${DARK}; } ${PAINT}`;
const ROOT_FORM = `:root { --background: ${LIGHT}; } :root.theme-dark { --background: ${DARK}; } ${PAINT}`;
const BODY_FORM = `:root { --background: ${LIGHT}; } body.theme-dark { --background: ${DARK}; } ${PAINT}`;
const ATTRIBUTE_FORM = `:root, .theme-light { --background: ${LIGHT}; } [data-theme="dark"] { --background: ${DARK}; } ${PAINT}`;
const MEDIA_FORM = `:root { --background: ${LIGHT}; } @media (prefers-color-scheme: dark) { :root { --background: ${DARK}; } } ${PAINT}`;

// Each case: the page's <html> and <body> attributes, the classes the person chose, the site CSS, the app's appearance,
// and the background the frame's button and the root must draw.
const CASES = {
  chosenLightOnDarkPage: { html: { class: 'theme-dark' }, chosen: ['theme-light'], css: LUMOS, want: LIGHT },
  chosenDarkOnLightPage: { html: { class: 'theme-light' }, chosen: ['theme-dark'], css: DARK_FIRST, want: DARK },
  chosenDarkOnPlainPage: { html: { lang: 'en' }, chosen: ['theme-dark'], css: LUMOS, want: DARK },
  pageThemeAlone: { html: { class: 'theme-dark' }, chosen: [], css: LUMOS, want: DARK },
  htmlForm: { html: {}, chosen: ['theme-dark'], css: HTML_FORM, want: DARK },
  rootForm: { html: {}, chosen: ['theme-dark'], css: ROOT_FORM, want: DARK },
  bodyForm: { html: {}, chosen: ['theme-dark'], css: BODY_FORM, want: DARK, bodyOnly: true },
  attributeFromPage: { html: { 'data-theme': 'dark' }, chosen: [], css: ATTRIBUTE_FORM, want: DARK },
  chosenOverAttribute: { html: { 'data-theme': 'dark' }, chosen: ['theme-light'], css: ATTRIBUTE_FORM, want: LIGHT },
  mediaDark: { html: {}, chosen: [], css: MEDIA_FORM, scheme: 'dark', want: DARK },
  mediaLight: { html: {}, chosen: [], css: MEDIA_FORM, scheme: 'light', want: LIGHT },
};

// The canvas page's source for a case, from the real generator.
function sourceOf(spec) {
  return page.canvasPageSource({
    id: ID,
    component: BUTTON,
    fallbackText: 'Button',
    theme: 'dark',
    rootClasses: spec.chosen,
    snapshot: { catalog: [{ file: BUTTON, name: 'Button', props: [], slots: [], slotText: false }], config: { version: 1, components: {} } },
    frames: [{ key: '', label: 'Button', row: 0, props: {}, omitted: new Set(), width: 'hug', height: 'hug', background: undefined }],
    context: { html: spec.html, body: spec.body ?? {}, inlineStyles: [], sheets: [], definitions: [], scripts: [], variables: {} },
  });
}

// An element's opening tag as Astro renders it: each `{...spread}` key and each `name={expression}` in order, a name
// written twice written twice. Expressions are evaluated in the page's own frontmatter, imports given as parameters.
function renderedTag(source, name) {
  const frontmatter = source
    .split('\n---\n')[0]
    .replace(/^---\n/, '')
    .replace(/^import .*$/gm, '');
  const tag = new RegExp(`<${name} ([^\\n]*)>`).exec(source.slice(source.indexOf('\n---\n')));
  if (tag === null) {
    throw new Error(`the page writes a <${name}>`);
  }
  const parts = [...tag[1].matchAll(/\{\.\.\.([^}]+)\}|([\w-]+)=\{((?:[^{}]|\{[^{}]*\})*)\}|([\w-]+)(?:="([^"]*)")?/g)];
  const expressions = parts.map((part) => part[1] ?? part[3] ?? 'undefined');
  const evaluate = new Function('htmlAttributes', 'bodyAttributes', 'contextStyles', `${frontmatter}\nreturn [${expressions.join(', ')}];`);
  const values = evaluate({}, {}, []);
  const attributes = [];
  parts.forEach((part, index) => {
    if (part[1] !== undefined) {
      for (const [key, value] of Object.entries(values[index] ?? {})) {
        attributes.push([key, value]);
      }
    } else if (part[2] !== undefined) {
      attributes.push([part[2], values[index]]);
    } else if (part[4] !== undefined) {
      attributes.push([part[4], part[5] ?? '']);
    }
  });
  const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const written = attributes.filter(([, value]) => value !== undefined && value !== false && value !== null);
  return `<${name}${written.map(([key, value]) => ` ${key}="${escape(value)}"`).join('')}>`;
}

function documentOf(spec) {
  const source = sourceOf(spec);
  // The canvas script marks the root ready once it runs; the chrome's rules hang on it.
  const html = renderedTag(source, 'html').replace(/^<html/, '<html data-stacki-ready');
  const body = renderedTag(source, 'body');
  return `<!doctype html>${html}<head><meta charset="utf-8"><style>${chrome.chromeStyles('dark')}</style><style>${spec.css}</style></head>${body}<stacki-frame data-frame=""><button class="button" id="target">Button</button></stacki-frame></body></html>`;
}

const PROBE = (directory) => `
const { app, BrowserWindow, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { backgroundThrottling: false, offscreen: true } });
  const output = {};
  try {
    const cases = JSON.parse(fs.readFileSync(path.join(${JSON.stringify(directory)}, 'cases.json'), 'utf8'));
    for (const [name, spec] of Object.entries(cases)) {
      nativeTheme.themeSource = spec.scheme ?? 'system';
      await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(spec.document));
      output[name] = await win.webContents.executeJavaScript(\`(() => ({
        button: getComputedStyle(document.querySelector('#target')).backgroundColor,
        root: getComputedStyle(document.documentElement).backgroundColor,
        rootClass: document.documentElement.className,
      }))()\`);
    }
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win.destroy(); app.quit();
});
`;

function check(output) {
  const failures = [];
  for (const [name, spec] of Object.entries(CASES)) {
    const drawn = output[name];
    if (drawn === undefined) {
      failures.push(`${name}: measured`);
      continue;
    }
    if (drawn.button !== spec.want) {
      failures.push(`${name}: the frame draws ${spec.want === DARK ? 'dark' : 'light'} (${JSON.stringify(drawn)})`);
    }
    // A body-only rule cannot reach the root: the surface is then the frames' world only.
    if (spec.bodyOnly !== true && drawn.root !== spec.want) {
      failures.push(`${name}: the canvas surface draws ${spec.want === DARK ? 'dark' : 'light'} (${JSON.stringify(drawn)})`);
    }
    if (!drawn.rootClass.split(' ').includes('stacki-designer')) {
      failures.push(`${name}: the root keeps the canvas’s own class (${JSON.stringify(drawn)})`);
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
    console.log('canvas-root-selectors-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/canvas-root-selectors-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  const cases = Object.fromEntries(Object.entries(CASES).map(([name, spec]) => [name, { document: documentOf(spec), scheme: spec.scheme }]));
  fs.writeFileSync(path.join(directory, 'cases.json'), JSON.stringify(cases));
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
    if (output.error === undefined) {
      failures.push(...check(output));
    } else {
      failures.push(`the probe ran to the end\n    ${output.error}`);
    }
  }
  if (failures.length > 0) {
    console.error(`canvas-root-selectors-chromium: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log('canvas-root-selectors-chromium: passed');
  }
})();

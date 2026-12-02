// Goal: a component on the component canvas computes the same shape and fill as on its page, whatever outside the
// component gives it that: a stylesheet only the layout imports (a mask-image and an SVG filter), a layout's scoped
// `<style>` with a `:global()` rule (an SVG clipPath), a page-only `<style is:global>` (border-radius), a stylesheet
// the layout's head links (outline), SVG definitions the layout's body holds by id, and a CSS variable a wrapper
// around the instance sets (the fill). The project's own module scripts run on the canvas; an inline script does not.
// The negative space: without the page's context the same canvas draws another shape and fill (so the test can see a
// difference at all), a stylesheet the canvas loads live is the one that applies and the page's copy of it is switched
// off, and a page stylesheet the canvas has no copy of is not.
//
//   node test/renderer/preview/canvasPageStylesChromium.test.js
//
// Method: run under the Electron binary, because only Chromium computes styles, resolves `url(#id)` and loads
// stylesheets. A small server plays the dev server: a page laid out as Astro's dev server renders one (inline head
// styles, `<style data-vite-dev-id>` modules each with its module script, a head link, body SVG definitions, a wrapper,
// module and inline scripts), and the stylesheets and scripts it names. The real frame code
// (electron/preload/frameCanvasContext.ts) reads the page's context, the real parser (canvasPageContext.ts) accepts it,
// and the canvas document is written from it as canvasContextMarkup.ts's expressions render (the real variable rule and
// duplicate script). The probe reads the button's computed styles on both, and the canvas's again with no context.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const PROJECT = '/project';
const IDS = {
  global: `${PROJECT}/src/styles/global.css`,
  shapes: `${PROJECT}/src/layouts/shapes.css`,
  layout: `${PROJECT}/src/layouts/Layout.astro?astro&type=style&index=0&lang.css`,
  button: `${PROJECT}/src/components/Button.astro?astro&type=style&index=0&lang.css`,
  page: `${PROJECT}/src/pages/index.astro?astro&type=style&index=0&lang.css`,
};
const WAVE = 'M0,0.12 C0.2,0 0.3,0.24 0.5,0.12 S0.8,0 1,0.1 L1,0.88 C0.8,1 0.7,0.76 0.5,0.88 S0.2,1 0,0.9 Z';
const MASK = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1' preserveAspectRatio='none'><path d='${WAVE}'/></svg>`)}")`;
const CSS = {
  [IDS.global]: '@layer base, components; :root { --button-background: rgb(198, 251, 80); }',
  [IDS.shapes]: `.button_wrap { mask-image: ${MASK}; mask-size: 100% 100%; filter: url(#wobble); }`,
  [IDS.layout]: '.button_wrap { clip-path: url(#wave); }',
  [IDS.button]: '@layer components { .button_wrap { padding: 12px 24px; border: 0; border-radius: 8px; background-color: var(--button-background); } }',
  [IDS.page]: '.button_wrap { border-radius: 36px 4px; }',
};
// Each module as its dev server address: the page names it in a module script, the canvas loads it as a stylesheet.
const ADDRESS = (id) => id.slice(PROJECT.length);
const LINK_CSS = '.button_wrap { outline: 3px dashed rgb(0, 128, 0); outline-offset: 6px; }';
const LAYOUT_SCRIPT = '/src/layouts/Layout.astro?astro&type=script&index=0&lang.ts';
const BUTTON_SCRIPT = '/src/components/Button.astro?astro&type=script&index=0&lang.ts';
const SCRIPTS = {
  [LAYOUT_SCRIPT]: 'document.querySelectorAll(".button_wrap").forEach((button) => button.setAttribute("data-layout-script", "ran"));',
  [BUTTON_SCRIPT]: 'document.querySelectorAll(".button_wrap").forEach((button) => button.setAttribute("data-component-script", "ran"));',
};

const styleModule = (id) => `<style type="text/css" data-vite-dev-id="${id.replaceAll('&', '&amp;')}">${CSS[id]}</style>`;
const moduleScript = (address) => `<script type="module" src="${address.replaceAll('&', '&amp;')}"></script>`;

const PAGE = `<!doctype html><html lang="en" class="theme-dark"><head><meta charset="utf-8">
<style>@layer base, components;</style>
<link rel="stylesheet" href="/link-shapes.css">
${[IDS.global, IDS.shapes, IDS.button, IDS.layout, IDS.page].map(styleModule).join('\n')}
${[IDS.global, IDS.shapes, IDS.button, IDS.layout, IDS.page].map((id) => moduleScript(ADDRESS(id))).join('\n')}
<style id="avb-design-style">* { cursor: default !important; }</style>
</head><body>
<svg aria-hidden="true" width="0" height="0" style="position: absolute" data-avb-p="src/layouts/Layout.astro|1.1">
  <filter id="wobble" onload="window.ranFromDefinition = true"><feTurbulence baseFrequency="0.02" numOctaves="2" /><feDisplacementMap in="SourceGraphic" scale="6" /></filter>
  <clipPath id="wave" clipPathUnits="objectBoundingBox"><path d="${WAVE}" /></clipPath>
  <foreignObject><div>not a shape</div></foreignObject>
</svg>
<a class="button_wrap" href="#main" data-avb-p="src/components/Button.astro|0 src/components/SkipLink.astro|0">Skip</a>
<main><div class="cta-band" style="--button-background: rgb(255, 120, 0); font-size: 20px" data-avb-p="0.1">
  <button class="button_wrap" id="target" data-avb-p="src/components/Button.astro|0 0.1.0">Book a visit</button>
</div></main>
${moduleScript(BUTTON_SCRIPT)}
${moduleScript(LAYOUT_SCRIPT)}
<script>document.querySelectorAll(".button_wrap").forEach((button) => button.setAttribute("data-inline-script", "ran"));</script>
<script src="/harness.js"></script>
</body></html>`;

// The canvas document as canvasPage.ts's template renders it (CONTEXT_HEAD, CONTEXT_BODY_START, CONTEXT_BODY_END),
// with the canvas page's own live copies of the stylesheets it loads itself: the project's and the component's.
const CANVAS = (read) => {
  const context = read === undefined ? { inlineStyles: [], sheets: [], definitions: [], scripts: [] } : read.context;
  const attribute = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  return `<!doctype html><html lang="en" class="theme-dark stacki-designer"><head><meta charset="utf-8">
${context.inlineStyles.map((css) => `<style data-stacki-context>${css}</style>`).join('\n')}
${context.sheets.map((sheet) => `<link rel="stylesheet" href="${attribute(sheet.href)}" data-stacki-context-sheet="${attribute(sheet.source ?? '')}">`).join('\n')}
${read === undefined || read.variablesCss === '' ? '' : `<style data-stacki-context>${read.variablesCss}</style>`}
${[IDS.global, IDS.button].map(styleModule).join('\n')}
</head><body data-stacki-unmarked>
${context.definitions.length > 0 ? `<svg aria-hidden="true" width="0" height="0" style="position: absolute; overflow: hidden" data-stacki-context>${context.definitions.join('')}</svg>` : ''}
${read === undefined ? '' : `<script>${read.duplicate}</script>`}
<stacki-frame data-frame="variant=main"><button class="button_wrap" id="target">Button Text</button></stacki-frame>
<script>window.chromeRan = true;</script>
${moduleScript(BUTTON_SCRIPT)}
${context.scripts.map(moduleScript).join('\n')}
</body></html>`;
};

const HARNESS = `
import { pageContext } from ${JSON.stringify(repoPath('electron/preload/frameCanvasContext.ts'))};
import { parseCanvasPageContext } from ${JSON.stringify(repoPath('shared/properties/canvasPageContext.ts'))};
import { contextVariablesCss, duplicateSheetScript } from ${JSON.stringify(repoPath('src/features/preview/componentCanvas/canvasContextMarkup.ts'))};
window.readContext = (instance) => {
  // Through structured data, as postMessage carries it, then the editor's parser.
  const context = parseCanvasPageContext(JSON.parse(JSON.stringify(pageContext(document, instance))));
  return context === undefined ? undefined : { context, variablesCss: contextVariablesCss(context.variables, []), duplicate: duplicateSheetScript() };
};
`;

const MEASURE = `(async () => {
  for (let frame = 0; frame < 120 && !document.querySelector('#target').hasAttribute('data-component-script'); frame++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  const node = document.querySelector('#target');
  const computed = getComputedStyle(node);
  const resolves = (value) => {
    const id = /url\\("?#([^")]+)"?\\)/.exec(value)?.[1];
    return id === undefined ? 'none' : String(document.getElementById(id) !== null);
  };
  const links = Array.from(document.querySelectorAll('link[data-stacki-context-sheet]')).map((link) => ({
    source: link.getAttribute('data-stacki-context-sheet'),
    off: link.sheet === null ? 'unloaded' : link.sheet.disabled,
  }));
  return {
    styles: {
      clipPath: computed.clipPath,
      clipPathResolves: resolves(computed.clipPath),
      filter: computed.filter,
      filterResolves: resolves(computed.filter),
      maskImage: computed.maskImage,
      borderRadius: computed.borderRadius,
      backgroundColor: computed.backgroundColor,
      fontSize: computed.fontSize,
      outline: computed.outlineStyle + ' ' + computed.outlineOffset,
      componentScript: node.getAttribute('data-component-script') ?? 'not run',
      layoutScript: node.getAttribute('data-layout-script') ?? 'not run',
    },
    inlineScript: node.getAttribute('data-inline-script') ?? 'not run',
    definitionRan: window.ranFromDefinition === true,
    foreignObjects: document.querySelectorAll('[data-stacki-context] foreignObject').length,
    links,
  };
})()`;

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const CSS = ${JSON.stringify(CSS)};
const SCRIPTS = ${JSON.stringify(SCRIPTS)};
const PROJECT = ${JSON.stringify(PROJECT)};
const LINK_CSS = ${JSON.stringify(LINK_CSS)};
let canvasHtml = '';
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const server = http.createServer((request, response) => {
    const url = decodeURIComponent(request.url);
    const send = (type, body) => { response.writeHead(200, { 'content-type': type }); response.end(body); };
    if (url === '/page') { return send('text/html', fs.readFileSync(path.join(DIRECTORY, 'page.html'))); }
    if (url.startsWith('/canvas')) { return send('text/html', canvasHtml); }
    if (url === '/harness.js') { return send('text/javascript', fs.readFileSync(path.join(DIRECTORY, 'harness.js'))); }
    if (url === '/link-shapes.css') { return send('text/css', LINK_CSS); }
    if (SCRIPTS[url] !== undefined) { return send('text/javascript', SCRIPTS[url]); }
    // A style module: a stylesheet for a <link> (Vite's "direct" request), a module that does nothing for its script.
    const css = CSS[PROJECT + url];
    if (css !== undefined) {
      return (request.headers.accept || '').includes('text/css') ? send('text/css', css) : send('text/javascript', 'export {};');
    }
    response.writeHead(404); response.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const win = new BrowserWindow({ show: false, width: 800, height: 600, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
  const run = (code) => win.webContents.executeJavaScript(code);
  const output = {};
  try {
    await win.loadURL(origin + '/page');
    output.page = await run(${JSON.stringify(MEASURE)});
    output.read = await run('window.readContext({ component: "src/components/Button.astro", selection: "0.1.0" })');
    output.readFirst = await run('window.readContext({ component: "src/components/Button.astro", selection: undefined })');
    output.readNone = await run('window.readContext({ component: undefined, selection: undefined })');
    const canvas = ${CANVAS.toString()};
    const styleModule = ${styleModule.toString()};
    const moduleScript = ${moduleScript.toString()};
    const IDS = ${JSON.stringify(IDS)};
    const BUTTON_SCRIPT = ${JSON.stringify(BUTTON_SCRIPT)};
    canvasHtml = canvas(output.read);
    await win.loadURL(origin + '/canvas');
    output.canvas = await run(${JSON.stringify(MEASURE)});
    canvasHtml = canvas(undefined);
    await win.loadURL(origin + '/canvas?bare');
    output.bare = await run(${JSON.stringify(MEASURE)});
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win.destroy(); server.close(); app.quit();
});
`;

function check(output) {
  const failures = [];
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(detail === undefined ? name : `${name} (${JSON.stringify(detail)})`);
    }
  };
  const page = output.page.styles;
  expect('the page draws the wavy, orange button the test is about', page.clipPathResolves === 'true' && page.backgroundColor === 'rgb(255, 120, 0)', page);
  expect('the page ran its scripts', page.layoutScript === 'ran' && output.page.inlineScript === 'ran', output.page);
  expect('the frame answered a context the parser accepts', output.read !== null && output.read !== undefined);
  if (output.read === null || output.read === undefined) {
    return failures;
  }
  // Each style source, by the property it sets.
  for (const [name, value] of Object.entries(page)) {
    expect(`the canvas computes ${name} as the page does`, output.canvas.styles[name] === value, { page: value, canvas: output.canvas.styles[name] });
  }
  expect('an inline script is not run on the canvas', output.canvas.inlineScript === 'not run', output.canvas.inlineScript);
  expect('a definition’s handler is dropped, never run', output.canvas.definitionRan === false);
  expect('a definition’s foreignObject is dropped', output.canvas.foreignObjects === 0);
  const off = (id) => output.canvas.links.find((link) => link.source === id)?.off;
  expect('the page’s copy of a stylesheet the canvas loads live is switched off', off(IDS.button) === true && off(IDS.global) === true, output.canvas.links);
  expect('a page-only stylesheet stays on', off(IDS.page) === false && off(IDS.shapes) === false, output.canvas.links);
  expect(
    'the wrapper is read from the selected instance, not the first (a skip link)',
    output.read.context.variables['--button-background'] === 'rgb(255, 120, 0)' && output.read.context.variables['font-size'] === '20px',
    output.read.context.variables,
  );
  expect(
    'with no selection, the first instance (no wrapper) gives nothing',
    Object.keys(output.readFirst.context.variables).length === 0,
    output.readFirst.context.variables,
  );
  expect('with no component named, no variables', Object.keys(output.readNone.context.variables).length === 0, output.readNone.context.variables);
  expect(
    'the page’s module scripts are carried, its style modules’ scripts are not',
    JSON.stringify(output.read.context.scripts) === JSON.stringify([BUTTON_SCRIPT, LAYOUT_SCRIPT]),
    output.read.context.scripts,
  );
  expect('Stacki’s own style is not carried', !output.read.context.inlineStyles.some((css) => css.includes('cursor')), output.read.context.inlineStyles);
  // Without the context the canvas draws another button: the comparison above can fail.
  const bare = output.bare.styles;
  for (const name of ['clipPathResolves', 'filterResolves', 'borderRadius', 'backgroundColor', 'outline', 'layoutScript']) {
    expect(`without the page's context, ${name} differs`, bare[name] !== page[name], { page: page[name], bare: bare[name] });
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
    console.log('canvas-page-styles-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/canvas-page-styles-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  buildSync({
    stdin: { contents: HARNESS, resolveDir: repoPath('.'), loader: 'ts', sourcefile: 'harness.ts' },
    bundle: true,
    outfile: path.join(directory, 'harness.js'),
    platform: 'browser',
    format: 'iife',
    logLevel: 'silent',
  });
  fs.writeFileSync(path.join(directory, 'page.html'), PAGE);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [probe], { encoding: 'utf8', timeout: 120_000, env: environment, maxBuffer: 64 * 1024 * 1024 });
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  const failures = [];
  if (line === undefined) {
    failures.push(`the browser probe ran\n    ${(run.stderr || run.stdout || '').slice(0, 1500)}`);
  } else {
    const output = JSON.parse(line.slice('RESULT '.length));
    if (output.error !== undefined) {
      failures.push(`the probe ran to the end\n    ${output.error}`);
    } else {
      failures.push(...check(output));
    }
  }
  if (failures.length > 0) {
    console.error(`canvas-page-styles-chromium: ${failures.length} checks failed\n  ${failures.slice(0, 40).join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log('canvas-page-styles-chromium: passed');
  }
})();

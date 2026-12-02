// Goal: a theme class the person puts on the component canvas root (its <html>) re-themes every frame, even when the
// component sat in a section of another theme on the page it was opened from. The owner's report: theme-dark on the
// canvas root, and the frames still drawn light. The wrapper's light values were written on every frame, and a value
// set on an element beats one inherited from the root, so the root's class could not reach them.
// The negative space: with no class of the person's on the root, the frames keep the wrapper's theme, as on the page;
// a value the site's rules leave unset at the root still comes from the wrapper; and a theme class lower in the site's
// layers than an unlayered rule still wins over the carried values.
//
//   node test/renderer/preview/canvasRootThemeChromium.test.js
//
// Method: run under the Electron binary, because only Chromium resolves the cascade, layers and inheritance. Each
// canvas document is written the way canvasPage.ts writes one: the real chrome styles first (they declare the canvas's
// layer first), then the real wrapper rule (canvasContextMarkup.ts contextVariablesCss) for the root classes given, then
// the site's stylesheet, whose themes sit in a layer as Lumos's do. The probe reads the button's computed colours.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const SITE_CSS = `@layer base, components;
@layer base {
  :root, .theme-light { --text: rgb(0, 0, 0); --background: rgb(255, 255, 255); }
  .theme-dark { --text: rgb(255, 255, 255); --background: rgb(0, 0, 0); }
  body { color: var(--text); }
}
@layer components { .button { background-color: var(--background); color: var(--text); border-color: var(--edge, rgb(1, 2, 3)); } }`;
// What the page's wrapper (a light section on a dark page) gave the component, as frameCanvasPage.ts reads it.
const WRAPPER = { '--text': 'rgb(0, 0, 0)', '--background': 'rgb(255, 255, 255)', '--edge': 'rgb(9, 9, 9)', color: 'rgb(0, 0, 0)' };

const HARNESS = `
import { chromeStyles } from ${JSON.stringify(repoPath('src/features/preview/componentCanvas/canvasChrome.ts'))};
import { contextVariablesCss } from ${JSON.stringify(repoPath('src/features/preview/componentCanvas/canvasContextMarkup.ts'))};
const SITE_CSS = ${JSON.stringify(SITE_CSS)};
const WRAPPER = ${JSON.stringify(WRAPPER)};
// pageClasses: the <html> classes the page gave; rootClasses: the person's, after them (canvasPage.ts).
window.canvasHtml = (pageClasses, rootClasses) => {
  const carried = contextVariablesCss(WRAPPER, rootClasses);
  const classes = [...pageClasses, ...rootClasses, 'stacki-designer'].join(' ');
  return '<!doctype html><html class="' + classes + '" data-stacki-ready><head><meta charset="utf-8">' +
    '<style data-stacki-chrome>' + chromeStyles('dark') + '</style>' +
    (carried === '' ? '' : '<style data-stacki-context>' + carried + '</style>') +
    '<style>' + SITE_CSS + '</style></head><body>' +
    '<stacki-frame data-frame="variant=main"><button class="button" id="target">Button</button></stacki-frame></body></html>';
};
`;

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
  const output = {};
  try {
    await win.loadURL('data:text/html,<!doctype html><title>harness</title>');
    await win.webContents.executeJavaScript(fs.readFileSync(path.join(${JSON.stringify(directory)}, 'harness.js'), 'utf8'));
    const cases = {
      chosenDark: [['theme-dark'], ['theme-dark']],
      chosenDarkOnLightPage: [[], ['theme-dark']],
      pageOnly: [['theme-dark'], []],
    };
    for (const [name, [pageClasses, rootClasses]] of Object.entries(cases)) {
      const html = await win.webContents.executeJavaScript('window.canvasHtml(' + JSON.stringify(pageClasses) + ', ' + JSON.stringify(rootClasses) + ')');
      await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
      output[name] = await win.webContents.executeJavaScript(\`(() => {
        const button = getComputedStyle(document.querySelector('#target'));
        return { background: button.backgroundColor, color: button.color, edge: button.borderTopColor, body: getComputedStyle(document.body).color };
      })()\`);
      await win.loadURL('data:text/html,<!doctype html><title>harness</title>');
      await win.webContents.executeJavaScript(fs.readFileSync(path.join(${JSON.stringify(directory)}, 'harness.js'), 'utf8'));
    }
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win.destroy(); app.quit();
});
`;

const WHITE = 'rgb(255, 255, 255)';
const BLACK = 'rgb(0, 0, 0)';

function check(output) {
  const failures = [];
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(`${name} (${JSON.stringify(detail)})`);
    }
  };
  for (const name of ['chosenDark', 'chosenDarkOnLightPage']) {
    const drawn = output[name];
    expect(`${name}: the root's theme-dark paints the button dark`, drawn.background === BLACK, drawn);
    expect(`${name}: and its text light`, drawn.color === WHITE, drawn);
    expect(`${name}: the body's text follows the root's theme, not the wrapper's colour`, drawn.body === WHITE, drawn);
    expect(`${name}: a value no site rule gives the root still comes from the wrapper`, drawn.edge === 'rgb(9, 9, 9)', drawn);
  }
  const page = output.pageOnly;
  expect('with no class of the person’s, the frame keeps the wrapper’s light theme, as on its page', page.background === WHITE, page);
  expect('and its text dark', page.color === BLACK, page);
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
    console.log('canvas-root-theme-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/canvas-root-theme-chromium');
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
    console.error(`canvas-root-theme-chromium: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log('canvas-root-theme-chromium: passed');
  }
})();

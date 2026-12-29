// Goal: a section added to a page has, on the canvas, exactly the stylesheets a reload gives it: each
// once, in the server's order. The canvas used to hold a new component's stylesheet twice, the second
// time at the end of <head>, where it beat rules written to override it until the page was reloaded, and
// where it stayed after the component was removed.
//
// Method: the soak harness starts the real desktop app on a small site written here, whose open page is
// edited on disk, which is how every insert, undo and removal reaches the canvas. `First` sits before
// `Second`, and `Second` overrides a rule of `First` at equal specificity, so only the order decides the
// color. The page adds `First`, edits its CSS, removes it and adds it again; after each step the test waits
// for the canvas to show it without a reload. The page is then reloaded and must look the same.
// The suite skips (and says why) where the fixture's Astro install or the built main process is missing.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const WAIT_MS_MAX = 15000;
const POLL_MS = 25;

const pageWith = (sections) =>
  `---\nimport First from '../components/First.astro';\nimport Second from '../components/Second.astro';\n---\n<html lang="en">\n  <head><title>Styles</title></head>\n  <body>\n    <h1 id="title">Page</h1>\n${sections}\n  </body>\n</html>\n`;
const EMPTY = pageWith('    <Second />');
const ADDED = pageWith('    <First />\n    <Second />');
const FIRST = (padding) =>
  `---\nimport '../styles/first.css';\n---\n<section id="first" class="shared"><p>First</p></section>\n<style is:global>\n  .shared { color: rgb(255, 0, 0); padding-top: ${padding}px; }\n</style>\n`;
const PAGE = 'src/pages/index.astro';
const COMPONENT = 'src/components/First.astro';
// `first.css` imports it: the server keeps answering with its first compile of such a sheet, and only Vite's
// hot swap of the live one brings an edit.
const DEEP = 'src/styles/deep.css';
const deepWith = (indent) => `#first { text-indent: ${indent}px; }\n`;
const SITE = {
  'src/styles/first.css': "@import './deep.css';\n",
  [DEEP]: deepWith(10),
  'package.json': '{ "name": "inserted-section-styles", "type": "module", "version": "0.0.1", "private": true }\n',
  'astro.config.mjs': "import { defineConfig } from 'astro/config';\nexport default defineConfig({});\n",
  [COMPONENT]: FIRST(40),
  'src/components/Second.astro':
    '<section id="second"><p>Second</p></section>\n<style is:global>\n  .shared { color: rgb(0, 0, 255); }\n  #second { padding-top: 20px; }\n</style>\n',
  [PAGE]: EMPTY,
};

const LOOK = `(() => {
  if (document.querySelector('#second') === null) { return undefined; }
  const first = document.querySelector('#first');
  const style = first === null ? undefined : getComputedStyle(first);
  return {
    kept: window.insertedStylesPage === true,
    first: style === undefined ? 'none' : [style.color, style.paddingTop, style.textIndent].join(' '),
    sheets: [...document.querySelectorAll('style[data-vite-dev-id]')].map((sheet) => sheet.dataset.viteDevId.split('/').pop()),
  };
})()`;

// The page takes the server's rendering again as it loads, to compare later ones with (`ready` in morphClient.ts). An edit
// written before that copy is in is part of it, so the canvas cannot patch the edit in and reloads, as it should. Every step
// here is about an edit to a page that is ready, so the copy comes first.
const COPY_TAKEN = `performance.getEntriesByType('resource').some((entry) => entry.initiatorType === 'fetch' && entry.name === location.href.split('#')[0] && entry.responseEnd > 0)`;

module.exports = { runInElectron };

if (!process.versions.electron) {
  runParent().catch((error) => {
    console.error('not ok - the inserted section test did not run:', error);
    process.exitCode = 1;
  });
}

async function runParent() {
  const { runSoak, soakUnavailableReason } = require('../../helpers/e2e/soakLaunch.js');
  const unavailable = soakUnavailableReason();
  if (unavailable !== undefined) {
    console.log(`# skip insertedSectionStyles: ${unavailable}`);
    return;
  }
  const siteDirectory = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-inserted-styles-')));
  try {
    for (const [name, text] of Object.entries(SITE)) {
      fs.mkdirSync(path.dirname(path.join(siteDirectory, name)), { recursive: true });
      fs.writeFileSync(path.join(siteDirectory, name), text);
    }
    const { code } = await runSoak({ scenarioModule: __filename, siteDirectory, options: {}, keepDirectory: false });
    if (code !== 0) {
      console.error(`not ok - the canvas and a reload disagree (exit ${code})`);
      process.exitCode = 1;
    }
  } finally {
    fs.rmSync(siteDirectory, { recursive: true, force: true });
  }
}

async function runInElectron({ window, project }) {
  const { createDriver } = require('../../helpers/e2e/soakDriver.js');
  const { pollUntil } = require('../../helpers/waitFor.js');
  const { installRecorder } = require('../../helpers/e2e/panelRecorder.js');
  const driver = createDriver(window, project);
  await driver.waitForApp();
  await driver.setPageFocus('focused');
  await installRecorder(window.webContents);
  let failed = 0;
  // The last look at the canvas once `accepts` holds for it, or at the bound; unreadable while the page loads.
  const look = async (what, accepts) => {
    const { value } = await pollUntil({
      what,
      read: () => driver.canvasEvaluate(LOOK).catch(() => undefined),
      until: (seen) => seen !== undefined && accepts(seen),
      pollIntervalMs: POLL_MS,
      pollCountMax: Math.ceil(WAIT_MS_MAX / POLL_MS),
    });
    return value;
  };
  // The canvas as it is once `first` is what it should be; a wrong or duplicated sheet is then a failure, not a wait.
  const settledAt = (first) => look(`the first section as ${first}`, (seen) => seen.first === first);
  const check = (name, seen, first, sheetCount) => {
    const ok = seen?.first === first && seen.kept && seen.sheets.length === sheetCount && new Set(seen.sheets).size === sheetCount;
    failed += ok ? 0 : 1;
    console.log(`${ok ? 'ok' : 'not ok'} - ${name}: ${JSON.stringify(seen)}`);
    return seen;
  };
  const copyTaken = () =>
    pollUntil({
      what: 'the canvas holds the rendering it compares with',
      read: () => driver.canvasEvaluate(COPY_TAKEN).catch(() => false),
      until: (taken) => taken === true,
      pollIntervalMs: POLL_MS,
      pollCountMax: Math.ceil(WAIT_MS_MAX / POLL_MS),
    });
  const write = (name, text) => fs.writeFileSync(path.join(project, name), text);
  // A module's own copy of a sheet lands when its script has loaded, so a step is judged after its requests are in.
  const step = async (name, file, text, first, sheetCount) => {
    write(file, text);
    await settledAt(first);
    await driver.settle();
    return check(name, await driver.canvasEvaluate(LOOK), first, sheetCount);
  };

  await settledAt('none');
  await copyTaken();
  await driver.canvasEvaluate('window.insertedStylesPage = true');
  const BLUE = 'rgb(0, 0, 255)';
  await step('added before the section that overrides it', PAGE, ADDED, `${BLUE} 40px 10px`, 3);
  await step('its CSS edited', COMPONENT, FIRST(60), `${BLUE} 60px 10px`, 3);
  await step('a sheet its CSS imports edited', DEEP, deepWith(20), `${BLUE} 60px 20px`, 3);
  await step('removed', PAGE, EMPTY, 'none', 1);
  await step('added again', PAGE, ADDED, `${BLUE} 60px 20px`, 3);
  await step('the imported sheet edited again', DEEP, deepWith(30), `${BLUE} 60px 30px`, 3);
  await step('its CSS edited again', COMPONENT, FIRST(80), `${BLUE} 80px 30px`, 3);
  await step('removed again', PAGE, EMPTY, 'none', 1);
  await step('the imported sheet edited while it is off the page', DEEP, deepWith(40), 'none', 1);
  await step('its CSS edited while it is off the page', COMPONENT, FIRST(90), 'none', 1);
  const patched = await step('added a third time', PAGE, ADDED, `${BLUE} 90px 40px`, 3);

  await driver.canvasEvaluate('location.reload()').catch(() => undefined);
  const reloaded = await look('the reloaded page', (seen) => !seen.kept && seen.first !== 'none');
  const same = JSON.stringify({ ...reloaded, kept: true }) === JSON.stringify(patched);
  console.log(`${same ? 'ok' : 'not ok'} - a reload changes nothing: ${JSON.stringify(reloaded)}`);

  await copyTaken();
  // The section is on the page from the start now, so its sheets are the ones Vite adopted, not ones it added.
  await driver.canvasEvaluate('window.insertedStylesPage = true');
  await step('removed after a reload', PAGE, EMPTY, 'none', 1);
  await step('added back', PAGE, ADDED, `${BLUE} 90px 40px`, 3);
  await step('the imported sheet edited', DEEP, deepWith(50), `${BLUE} 90px 50px`, 3);
  return failed + (same ? 0 : 1) === 0 ? 0 : 1;
}

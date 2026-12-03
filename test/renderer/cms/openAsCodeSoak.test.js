// Goal: in the real desktop app, the CMS form of a project data file (the Lumos fixture's `src/consts.ts`, shown as
// Site name, Site description and the rest) opens as code with one press of its `{}` button: the Files panel takes the
// left side with the file selected in its tree, the file editor shows `src/consts.ts` from its first line, and an edit
// typed into the form a moment before is on disk and in the editor (it is written first, not dropped or raced).
// Back is the CMS rail button: the form is still there as it was.
//
// Method: the soak harness (test/helpers/e2e/soakLaunch.js) starts the real desktop app, hidden, on a copy of the
// Lumos fixture site (never a person's project), with an isolated user-data directory and the mock keychain. The
// scenario acts with real input events at window coordinates (soakDriver.js): it opens the CMS panel and the data
// file, types into Site name, presses the button straight away (inside the form's save delay), and reads the result
// from the page and from the file's bytes. Each step waits on the state it expects through test/helpers/waitFor.js;
// no step sleeps. Screenshots of the control and of the result go to the output directory.
// The suite skips (and says why) where the fixture's Astro install or the built main process is missing. It needs a
// display (CI on Linux runs it under xvfb). Run it by hand with `node test/renderer/cms/openAsCodeSoak.test.js`.

const fs = require('node:fs');
const path = require('node:path');
const { jsLiteral } = require('../../helpers/codeLiteral.js');

const WAIT_MS_MAX = 20000;
const POLL_MS = 100;
const EDITED_NAME = 'Lumos Framework Edited';

// --- Node side: start the app and read its verdict -----------------------------------------

async function orchestrate() {
  const { runSoak, soakUnavailableReason } = require('../../helpers/e2e/soakLaunch.js');
  const unavailable = soakUnavailableReason();
  if (unavailable !== undefined) {
    console.log(`# skip openAsCodeSoak: ${unavailable}`);
    return;
  }
  const { repoPath } = require('../../helpers/sources.js');
  const outDirectory = process.env.STACKI_SCREENSHOT_DIR ?? repoPath('node_modules/.stacki-test/open-as-code');
  fs.mkdirSync(outDirectory, { recursive: true });
  const { code, directory, leftovers } = await runSoak({ scenarioModule: __filename, options: { outDirectory }, keepDirectory: false });
  if (leftovers.length > 0) {
    console.error(`not ok - processes outlived the run: ${leftovers.join(', ')}`);
    process.exitCode = 1;
  }
  if (fs.existsSync(directory)) {
    console.error(`not ok - the run directory ${directory} was not removed`);
    process.exitCode = 1;
  }
  const reportFile = path.join(outDirectory, 'report.json');
  if (code !== 0 || !fs.existsSync(reportFile)) {
    console.error(`not ok - the run did not finish (exit ${code})`);
    process.exitCode = 1;
    return;
  }
  const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
  for (const note of report.notes) {
    console.log(`# ${note}`);
  }
  for (const failure of report.failures) {
    console.error(`not ok - ${failure}`);
    process.exitCode = 1;
  }
  if (report.checked === 0) {
    console.error('not ok - nothing was checked');
    process.exitCode = 1;
  }
  if (process.exitCode !== 1) {
    console.log(`ok - ${report.checked} checks: a CMS data file opens as code in the Files panel`);
  }
}

// --- Electron side: act, and check ------------------------------------------------------------

async function runInElectron({ window, project, options }) {
  const { createDriver } = require('../../helpers/e2e/soakDriver.js');
  const { pollUntil } = require('../../helpers/waitFor.js');
  const { installRecorder } = require('../../helpers/e2e/panelRecorder.js');
  const driver = createDriver(window, project);
  const report = { checked: 0, failures: [], notes: [] };
  const check = (what, condition, detail) => {
    report.checked += 1;
    if (!condition) {
      report.failures.push(`${what}${detail === undefined ? '' : ` (${detail})`}`);
    }
  };
  const shot = (name) => driver.screenshot(path.join(options.outDirectory, `${name}.png`));
  const until = async (what, probe) => {
    const outcome = await pollUntil({ what, read: probe, until: (value) => Boolean(value), pollIntervalMs: POLL_MS, pollCountMax: WAIT_MS_MAX / POLL_MS });
    if (outcome.kind === 'reached') {
      return outcome.value;
    }
    report.failures.push(`never happened: ${what}`);
    return undefined;
  };
  // The window point at the centre of the first element the page-side `finder` yields, or undefined while there is
  // none. Every control the scenario presses is in view without scrolling, so no wheel is needed to reach it.
  const pointOf = (finder) =>
    driver.evaluate(
      `(() => { const e = (${finder}); if (!e) return undefined; const r = e.getBoundingClientRect(); return r.width > 0 ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : undefined; })()`,
    );
  // A real press at the centre of the first element the page-side `finder` yields.
  let step = 'start';
  const press = async (finder, label) => {
    step = label;
    const point = await until(`${label}: on screen`, () => pointOf(finder));
    if (point === undefined) {
      throw new Error(`${label}: never on screen`);
    }
    await driver.pointerPress(point, { label });
  };
  const railButton = (name) => `[...document.querySelectorAll('.rail-btn')].find((b) => String(b.getAttribute('aria-label')).startsWith(${jsLiteral(name)}))`;
  const constsFile = path.join(project, 'src', 'consts.ts');
  const original = fs.readFileSync(constsFile, 'utf8');
  try {
    await driver.waitForApp();
    await driver.setPageFocus('focused');
    // The recorder is what `settle` reads to know the page is at rest.
    await installRecorder(driver.contents);
    // 1. The CMS panel, and the data file's form.
    await press(railButton('CMS'), 'the CMS rail button');
    const constsRow = `[...document.querySelectorAll('.cms-collection')].find((row) => /consts\\.ts$/i.test((row.querySelector('.cms-collection-name') || {}).textContent || ''))`;
    await press(constsRow, 'the consts.ts row');
    const formShown = `!!document.querySelector('.cms-view:not(.hidden) .cms-field input')`;
    await until('the consts.ts form', () => driver.evaluate(formShown));
    const head = await driver.evaluate(`(document.querySelector('.cms-view:not(.hidden) .cms-detail-head') || {}).innerText || ''`);
    check('the form is the consts.ts file', /src\/consts\.ts/.test(head), head);
    const button = `document.querySelector('.cms-view:not(.hidden) .cms-detail-head button.cms-open-code')`;
    const label = await driver.evaluate(`(() => { const b = ${button}; return b ? b.getAttribute('aria-label') : ''; })()`);
    check('the head carries the Open as code button', label === 'Open as code', label);
    // 2. An edit, then the button inside the save delay.
    const siteName = `[...document.querySelectorAll('.cms-view:not(.hidden) .cms-field')].find((f) => /Site name/i.test(f.textContent))?.querySelector('input')`;
    await press(siteName, 'the Site name field');
    // Selects the field's text so the typing replaces it, as a person's select-all would.
    step = 'select the Site name text';
    await driver.evaluate(`(() => { const input = ${siteName}; input.select(); return true; })()`);
    await driver.typeText(EDITED_NAME);
    step = 'hover the Open as code button';
    const buttonPoint = await until('the Open as code button on screen', () => pointOf(button));
    await driver.hover(buttonPoint, 'hover the Open as code button');
    await driver.settle();
    await shot('1-open-as-code-control');
    await press(button, 'Open as code');
    // 3. The Files panel, the file selected, the editor on it from its first line, and the edit on disk.
    const filesActive = await until('the Files panel is the left panel', () =>
      driver.evaluate(`!!document.querySelector('.files-panel') && !!document.querySelector('.files-editor-frame:not(.hidden)')`),
    );
    check('the Files panel takes the left side', filesActive === true);
    const editorPath = await until('the editor names src/consts.ts', () =>
      driver.evaluate(
        `(() => { const p = document.querySelector('.files-editor-path'); return p && /consts\\.ts/.test(p.textContent) ? p.textContent : ''; })()`,
      ),
    );
    check('the editor shows src/consts.ts', typeof editorPath === 'string' && editorPath.includes('consts.ts'), editorPath);
    const selectedRow = await driver.evaluate(`(document.querySelector('.files-panel [aria-selected="true"]') || {}).textContent || ''`);
    check('the tree selects consts.ts', /consts\.ts/.test(selectedRow), selectedRow);
    const onDisk = await until('the edit reaches the disk', () => fs.readFileSync(constsFile, 'utf8').includes(EDITED_NAME));
    check('the form edit was written before the file opened', onDisk === true);
    check('only the edited constant changed', fs.readFileSync(constsFile, 'utf8') === original.replace('"Lumos Framework"', JSON.stringify(EDITED_NAME)));
    const editorText = await until('the editor shows the edited text', () =>
      driver.evaluate(
        `(() => { const c = document.querySelector('.files-editor-body .cm-content'); return c && c.textContent.includes(${jsLiteral(EDITED_NAME)}) ? c.textContent : ''; })()`,
      ),
    );
    check('the editor holds the edit', typeof editorText === 'string' && editorText.includes(EDITED_NAME));
    const top = await driver.evaluate(`(() => {
      const scroller = document.querySelector('.files-editor-body .cm-scroller');
      const first = document.querySelector('.files-editor-body .cm-line');
      const active = document.querySelector('.files-editor-body .cm-activeLine');
      return { scrollTop: scroller ? scroller.scrollTop : -1, first: first ? first.textContent : '', active: active ? active.textContent : undefined };
    })()`);
    check('the editor starts at the top', top.scrollTop === 0, JSON.stringify(top));
    check('its first line is the file’s first line', top.first === original.split('\n')[0], JSON.stringify(top));
    check('the caret is on the first line', top.active === undefined || top.active === top.first, JSON.stringify(top));
    await driver.settle();
    await shot('2-open-as-code-result');
    // 4. Back: the CMS rail button shows the form as it was.
    await press(railButton('CMS'), 'back to the CMS');
    const back = await until('the form is back', () => driver.evaluate(formShown));
    check('the CMS rail button returns to the form', back === true);
    const value = await driver.evaluate(`(${siteName} || {}).value || ''`);
    check('the form shows the saved edit', value === EDITED_NAME, value);
    await driver.settle();
    await shot('3-back-to-cms');
  } catch (error) {
    report.failures.push(`the run threw at "${step}": ${String(error && error.stack ? error.stack : error)}`);
    await shot('failure').catch(() => undefined);
  }
  fs.writeFileSync(path.join(options.outDirectory, 'report.json'), JSON.stringify(report, undefined, 1));
  return 0;
}

module.exports = { runInElectron };

if (process.versions.electron === undefined) {
  orchestrate().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

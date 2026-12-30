// Goal: a drag in the Style panel's spacing box shows on the canvas while the pointer is down,
// whatever the edit has to write: also when no rule exists for it yet. The canvas used to change only
// rules the page had, so the first padding dragged onto an element (no class, a class nothing styles,
// a page with no <style>, a breakpoint's first rule, one member of a grouped rule, the inline style
// chip) stood still until the pointer was let go and the save had rendered.
//
// Method: the soak harness (test/helpers/e2e/soakLaunch.js) starts the real desktop app on two small
// sites written here: one with no style anywhere, and one with every other place a rule can go. Each
// case picks an element, presses a side's band, moves it with real input events and, with the button
// still down, waits until the canvas computes the length the panel shows and checks that the project's
// files are what they were (a new rule belongs to the release). It then lets go and checks that the
// value never leaves the canvas while the save renders, or presses Escape and checks that nothing
// is left. No case waits a fixed time for a value: each waits on the state it reads, within a bound.
// The suite skips (and says why) where the fixture's Astro install or the built main process is missing.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { jsLiteral } = require('../../helpers/codeLiteral.js');
const { pollUntil } = require('../../helpers/waitFor.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const WAIT_MS_MAX = 15000;
const POLL_MS = 25;
const DRAG_STEPS = 15;
const STEP_PX = 4;
const BASE_WIDTH = 1960;
const BREAKPOINT_WIDTH = 1440;
const WINDOW_HEIGHT = 1100;

const CONFIG = {
  'package.json': '{ "name": "new-rule-drag", "type": "module", "version": "0.0.1", "private": true }\n',
  'astro.config.mjs': "import { defineConfig } from 'astro/config';\nexport default defineConfig({});\n",
};
const page = (body, rest = '', script = '') =>
  `---\n${script}---\n<html lang="en">\n  <head><title>Drag</title></head>\n  <body>\n${body}\n  </body>\n</html>\n${rest}`;

const SITES = {
  unstyled: { ...CONFIG, 'src/pages/index.astro': page('    <h1 id="title">Astro</h1>') },
  styled: {
    ...CONFIG,
    'src/components/Child.astro': '<section class="inner"><h3 id="child">Child</h3></section>\n<style>\n  .inner { color: teal; }\n</style>\n',
    'src/pages/index.astro': page(
      [
        '    <p id="unruled" class="unruled">Class with no rule</p>',
        '    <h2 id="bare">No class</h2>',
        '    <p id="grouped" class="grouped">Grouped</p>',
        '    <p id="sibling" class="sibling">Its sibling</p>',
        '    <p id="ruled" class="ruled">Class with a rule</p>',
        '    <div id="stronger"><p id="loses" class="loses">Loses to a stronger rule</p></div>',
        '    <p id="inline" style="color: red">Inline</p>',
        '    <p id="escape" class="escape">Escape</p>',
        '    <Child />',
      ].join('\n'),
      '<style>\n  html, body { margin: 0; }\n  .grouped, .sibling { color: navy; }\n  .ruled { color: green; }\n  .loses { color: maroon; }\n  #stronger .loses { padding-top: 9px; }\n</style>\n',
      "import Child from '../components/Child.astro';\n",
    ),
  },
};

// `context`: the window's width decides which style context the panel edits. `holds`: the value the page
// itself will show, where a stronger rule wins. `row`: picked by its name in the navigator. `writes`: what the save adds. `inline`: the inline style chip is the target.
const CASES = {
  unstyled: [
    { name: 'the first style of a page', selector: '#title', undo: 'one step' },
    { name: 'the same element again', selector: '#title' },
  ],
  styled: [
    { name: 'a class with a rule', selector: '#ruled' },
    { name: 'a class with no rule', selector: '#unruled', undo: 'one step' },
    { name: 'margin, a class with no rule', selector: '#unruled', box: 'margin' },
    { name: 'an element with no class', selector: '#bare' },
    { name: 'one member of a grouped rule', selector: '#grouped', untouched: '#sibling' },
    { name: 'a rule that loses', selector: '#loses', holds: '9px' },
    { name: 'the inline style chip', selector: '#inline', inline: true },
    { name: 'Escape, a class with no rule', selector: '#escape', end: 'escape' },
    { name: 'Escape, a class with a rule', selector: '#ruled', end: 'escape' },
    { name: 'the body, in a group with html', selector: 'body', row: 'body', untouched: 'html' },
    { name: "a breakpoint's first rule", selector: '#sibling', context: 'breakpoint', writes: '@media' },
    { name: 'an element in a component', selector: '#child', enter: true },
  ],
};

// --- Node side: start the app on each site and read its verdict ------------------------------

async function orchestrate() {
  const { runSoak, soakUnavailableReason } = require('../../helpers/e2e/soakLaunch.js');
  const unavailable = soakUnavailableReason();
  if (unavailable !== undefined) {
    console.log(`# skip newRuleDrag: ${unavailable}`);
    return;
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-new-rule-drag-'));
  try {
    for (const [site, files] of Object.entries(SITES)) {
      const siteDirectory = path.join(work, site);
      for (const [file, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(siteDirectory, file)), { recursive: true });
        fs.writeFileSync(path.join(siteDirectory, file), text);
      }
      const reportFile = path.join(work, `${site}.json`);
      const options = { site, reportFile, screenshots: process.env.STACKI_DRAG_SCREENSHOTS ?? '' };
      const { code } = await runSoak({ scenarioModule: __filename, options, keepDirectory: false, siteDirectory });
      const results = fs.existsSync(reportFile) ? JSON.parse(fs.readFileSync(reportFile, 'utf8')) : [];
      for (const { name, problems } of results) {
        console.log(`${problems.length === 0 ? 'ok' : 'not ok'} - ${name}${problems.map((problem) => `\n    ${problem}`).join('')}`);
      }
      if (code !== 0 || results.length !== CASES[site].length || results.some(({ problems }) => problems.length > 0)) {
        console.error(`not ok - ${site}: exit ${code}, ${results.length} of ${CASES[site].length} cases ran`);
        process.exitCode = 1;
      }
    }
  } finally {
    removeFolder(work);
  }
}

// --- Electron side ------------------------------------------------------------------------------

async function runInElectron({ window, project, options }) {
  const { createDriver } = require('../../helpers/e2e/soakDriver.js');
  const { installRecorder } = require('../../helpers/e2e/panelRecorder.js');
  const driver = createDriver(window, project);
  window.setContentSize(BASE_WIDTH, WINDOW_HEIGHT);
  await driver.waitForApp();
  await driver.setPageFocus('focused');
  await installRecorder(window.webContents);
  await driver.settle();
  const results = [];
  for (const entry of CASES[options.site]) {
    const problems = [];
    try {
      await runCase({ driver, window, entry, problems, screenshots: options.screenshots });
    } catch (error) {
      problems.push(`it could not be finished: ${error.message}`);
    }
    results.push({ name: entry.name, problems });
    fs.writeFileSync(options.reportFile, JSON.stringify(results));
  }
  return 0;
}

// Reads until `accepts` or the bound; the last reading either way.
async function until(read, accepts) {
  const { value } = await pollUntil({
    what: 'the state the drag leads to',
    read,
    until: accepts,
    pollIntervalMs: POLL_MS,
    pollCountMax: Math.ceil(WAIT_MS_MAX / POLL_MS) + 1,
  });
  return value;
}

async function runCase({ driver, window, entry, problems, screenshots }) {
  const box = entry.box ?? 'padding';
  const property = `${box}-top`;
  window.setContentSize(entry.context === 'breakpoint' ? BREAKPOINT_WIDTH : BASE_WIDTH, WINDOW_HEIGHT);
  await driver.settle();
  await driver.pointerPress(
    entry.row === undefined ? await driver.canvasPoint(entry.selector) : await driver.panelPoint(navigatorRow(entry.row), { scroll: false }),
  );
  if (entry.enter) {
    await driver.pointerPress(await driver.canvasPoint(entry.selector), { clickCount: 2 });
    await driver.settle();
    await driver.pointerPress(await driver.canvasPoint(entry.selector));
  }
  await driver.settle();
  if (entry.inline) {
    await driver.pointerPress(await driver.panelPoint(INLINE_CHIP));
    await driver.settle();
  }
  const read = (selector) => () =>
    driver.canvasEvaluate(`getComputedStyle(document.querySelector(${jsLiteral(selector)})).getPropertyValue(${jsLiteral(property)})`);
  const before = await read(entry.selector)();
  const siblingBefore = entry.untouched === undefined ? undefined : await read(entry.untouched)();
  const files = JSON.stringify(sources(driver));

  const band = `document.querySelector('.embed-editor_spacing-${box} .embed-editor_spacing-tri.is-top') || undefined`;
  const start = await driver.panelPoint(band, { offsetX: box === 'margin' ? 200 : 140 });
  if (start === undefined) {
    problems.push('the spacing box is not in the panel');
    return;
  }
  const send = (type, y, extra) => window.webContents.sendInputEvent({ type, x: start.x, y, button: 'left', ...extra });
  const direction = box === 'margin' ? -1 : 1;
  const endY = start.y + direction * DRAG_STEPS * STEP_PX;
  await driver.evaluate(`window.addEventListener('pointermove', (event) => { window.__dragY = event.clientY; }, true); window.__dragY = undefined; 0`);
  window.webContents.sendInputEvent({ type: 'mouseMove', x: start.x, y: start.y });
  send('mouseDown', start.y, { clickCount: 1 });
  for (let step = 1; step <= DRAG_STEPS; step += 1) {
    const y = start.y + direction * step * STEP_PX;
    send('mouseMove', y, { modifiers: ['leftButtonDown'] });
    // One move at a time, as a hand makes them: the next is sent once the page has handled this one and drawn it. Input
    // events are queued, so without this moves would merge, and the label read below could be the step before the last.
    await until(
      () => driver.evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.__dragY))))'),
      (handledY) => Math.abs((handledY ?? 0) - y) < 1,
    );
  }
  // The panel's own label says what the drag holds; the canvas has to say the same, button still down.
  const label = await driver.evaluate(`(document.querySelector('.embed-editor_spacing-${box} button')?.textContent ?? '').trim()`);
  const wanted = entry.holds ?? pixelsOf(label);
  const during = await until(read(entry.selector), (value) => value === wanted);
  if (during !== wanted) {
    problems.push(`with the pointer down the canvas computes ${during} for the ${label} the panel shows (it had ${before})`);
  }
  if (wanted === before && entry.holds === undefined) {
    problems.push('the drag moved nothing');
  }
  if (screenshots !== '') {
    fs.mkdirSync(screenshots, { recursive: true });
    await driver.screenshot(path.join(screenshots, `${entry.name.replace(/\W+/g, '-')}.png`));
  }
  if (entry.untouched !== undefined && (await read(entry.untouched)()) !== siblingBefore) {
    problems.push(`${entry.untouched}, which shares the rule, changed with it`);
  }
  if (!['#ruled', '#title', '#loses'].includes(entry.selector) && JSON.stringify(sources(driver)) !== files) {
    problems.push('the project was written before the release');
  }

  if (entry.end === 'escape') {
    await driver.key('Escape');
    const back = await until(read(entry.selector), (value) => value === before);
    send('mouseUp', endY, { clickCount: 1 });
    await driver.settle();
    const after = await until(
      () => JSON.stringify(sources(driver)),
      (text) => text === files,
    );
    if (back !== before || (await read(entry.selector)()) !== before) {
      problems.push(`after Escape the canvas computes ${back}, not the ${before} it had`);
    }
    if (after !== files) {
      problems.push('Escape left something in the project');
    }
    return;
  }

  await record(driver, entry.selector, property);
  send('mouseUp', endY, { clickCount: 1 });
  const written = await until(
    () => JSON.stringify(sources(driver)),
    (text) => text !== files && text.includes(label),
  );
  if (written === files || !written.includes(label)) {
    problems.push(`the release did not write ${label}`);
  }
  if (entry.writes !== undefined && !written.includes(entry.writes)) {
    problems.push(`the release did not write ${entry.writes}`);
  }
  // Rendered: the canvas holds the value with every preview let go, seen as the page's own sheet or attribute.
  await driver.settle();
  await until(
    () => driver.canvasEvaluate(OWN_VALUE(entry.selector, property, wanted)),
    (own) => own === true,
  );
  const seen = await driver.canvasEvaluate('window.__dragSeen.stop()');
  if (seen.length === 0) {
    problems.push('nothing was recorded after the release');
  }
  if (seen.some((value) => value !== wanted)) {
    problems.push(`after the release the canvas went ${seen.join(' → ')}`);
  }
  if (entry.undo !== undefined) {
    await driver.menu('CmdOrCtrl+Z', 'undo');
    const undone = await until(
      () => JSON.stringify(sources(driver)),
      (text) => text === files,
    );
    if (undone !== files) {
      problems.push('one undo did not take the drag back');
    }
    const back = await until(read(entry.selector), (value) => value === before);
    if (back !== before) {
      problems.push(`after the undo the canvas computes ${back}, not ${before}`);
    }
    await driver.settle();
  }
}

const navigatorRow = (name) =>
  `[...document.querySelectorAll('.structure-node:not(.is-pseudo)')].find((row) => (row.textContent || '').trim().startsWith(${jsLiteral(name)})) || undefined`;
const INLINE_CHIP = `[...document.querySelectorAll('.embed-editor_root button')].find((button) => /^inline/i.test((button.textContent || '').trim())) || undefined`;

function sources(driver) {
  return Object.fromEntries([...driver.projectSnapshot()].filter(([file]) => /\.(astro|css)$/.test(file)));
}

function pixelsOf(label) {
  const [, amount, unit] = /^(-?[\d.]+)(rem|px)$/.exec(label) ?? [];
  return amount === undefined ? `(unreadable label ${label})` : `${Math.round(Number(amount) * (unit === 'rem' ? 16 : 1) * 100) / 100}px`;
}

// Every value the element paints from here on. A frame's animation callbacks can still change the page (the app puts a
// held value back in one), so the reading is made after all of them, in the same frame: by a resize observer, on an element
// of ours that changes size every frame. A reading made after the paint also saw a stylesheet that arrived in between
// and that the app had put right before the next paint, so the test failed for a value nobody could see.
async function record(driver, selector, property) {
  await driver.canvasEvaluate(`(() => {
    const seen = [];
    let on = true;
    const ruler = document.createElement('div');
    ruler.style.cssText = 'position: fixed; visibility: hidden; height: 1px; width: 1px';
    document.documentElement.append(ruler);
    const observer = new ResizeObserver(() => {
      const element = document.querySelector(${jsLiteral(selector)});
      const value = element ? getComputedStyle(element).getPropertyValue(${jsLiteral(property)}) : 'gone';
      if (value !== seen[seen.length - 1]) seen.push(value);
    });
    observer.observe(ruler);
    let frames = 0;
    const next = () => {
      if (!on) return;
      frames += 1;
      ruler.style.width = (1 + (frames % 2)) + 'px';
      requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
    window.__dragSeen = { stop: () => { on = false; observer.disconnect(); ruler.remove(); return seen; } };
    return 0;
  })()`);
}

// Whether the page's own source of the value (a compiled sheet, or the rendered attribute) is what shows it.
const OWN_VALUE = (selector, property, wanted) => `(() => {
  const element = document.querySelector(${jsLiteral(selector)});
  if (!element || getComputedStyle(element).getPropertyValue(${jsLiteral(property)}) !== ${jsLiteral(wanted)}) return false;
  if (element.style.getPropertyValue(${jsLiteral(property)}) !== '') return true;
  const text = [...document.querySelectorAll('style[data-vite-dev-id]')].map((style) => style.textContent).join('\\n');
  return text.includes(${jsLiteral(property)});
})()`;

module.exports = { runInElectron };

if (process.versions.electron === undefined) {
  orchestrate().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

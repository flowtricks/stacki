// Goal: say where the time goes between an edit made in the real app (a prop picked from a
// dropdown, an element deleted, duplicated or dragged to a new place, words typed on the canvas)
// and the canvas showing the page as written, on a small page and on a large Lumos page, at the
// CPU speeds of a slower laptop. The owner's report: on a 2026 MacBook Air these edits sometimes
// take a long time to show, on a fast Mac never. A guess at the slow stage is how the wrong one
// gets fixed, so every stage is stamped on one clock and the report subtracts them.
//
// Method: test/helpers/e2e/soakLaunch.js starts the real desktop app (main from dist/electron,
// renderer from a private Vite server over the working tree, the real Astro dev server, the real
// canvas) on a scratch copy of the Lumos fixture site; never a person's project. The scenario
// writes the page under test over the copy's index.astro: a probe section (a Heading instance and
// three paragraphs) and, for `--size large`, the fixture's every-component page repeated
// LARGE_COPIES times (about 2,000 source elements, 6,000 rendered). Each action is driven with
// real input events (soakDriver.js) and stamped in three places, all epoch milliseconds:
// - this process (the app's main): the input sent, `page:edit` received and answered (its
//   handler wrapped in place), the page file changed on disk (fs.watch on its folder);
// - the renderer: the app's own edit trace (src/lib/editTrace.ts, turned on for the run), which
//   stamps the gesture's commit, the save's start, the request sent, the IPC answered, the reply
//   installed;
// - the canvas: the morph client's page fetch (start, end), `avb:before-morph`, `avb:morphed`, the
//   next animation frame after it, and the first moment the probe expression for the action is
//   true (the first visual change, which an optimistic show makes early).
// Slower machines are approximated two ways, together or apart: `--cpu N` sets Chromium's CPU
// throttling (DevTools `Emulation.setCPUThrottlingRate`) on the app page and on the canvas
// frame's own process; running the whole command under `taskpolicy -b` (macOS background QoS:
// efficiency cores only, low priority) slows the main process and the Astro dev server too.
// The report is p50/p95 per stage (stageLatency.js), printed and written as JSON.
//
// Run: `npm run build:runtime` once, then
//   env -u ELECTRON_RUN_AS_NODE node test/integration/editLatency.js --size large --cpu 4 [--runs 8]
//   env -u ELECTRON_RUN_AS_NODE taskpolicy -b node test/integration/editLatency.js --size large --cpu 6
// `STACKI_LATENCY_DEBUG=1` also prints, before each run, the probe elements and the messages the canvas heard.
// Outside the gate: it opens a hidden window and measures time. docs/perf/edit-latency.md has the results.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { jsLiteral } = require('../helpers/codeLiteral.js');

const RUNS_DEFAULT = 8;
const RUNS_MAX = 60;
const LARGE_COPIES = 3;
const SHOW_WAIT_MS_MAX = 20000;
const QUIET_MS = 700;
const POLL_MS = 20;
const FIXTURE_WAIT_MS_MAX = 120000;
const MARKS_MAX = 4000;

if (require.main === module) {
  orchestrate().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

function argument(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : process.argv[index + 1];
}

async function orchestrate() {
  const { runSoak, soakUnavailableReason } = require('../helpers/e2e/soakLaunch.js');
  const reason = soakUnavailableReason();
  if (reason !== undefined) {
    console.log(`# skip: ${reason}`);
    return;
  }
  const runs = Number(argument('--runs', String(RUNS_DEFAULT)));
  if (!Number.isSafeInteger(runs) || runs < 1 || runs > RUNS_MAX) {
    throw new Error(`--runs takes 1..${RUNS_MAX}`);
  }
  const size = argument('--size', 'small');
  if (size !== 'small' && size !== 'large') {
    throw new Error('--size takes small or large');
  }
  const outDirectory = path.resolve(argument('--out', path.join(os.tmpdir(), 'stacki-edit-latency')));
  fs.mkdirSync(outDirectory, { recursive: true });
  const cpuRate = Number(argument('--cpu', '1'));
  const only = argument('--only', '');
  const profileRun = process.argv.includes('--profile');
  const rendersRun = process.argv.includes('--renders');
  const label = argument('--label', `${size}-cpu${cpuRate}`);
  // The renderer at an earlier commit (soakLaunch.js exportRendererTree), so a before-and-after pair can run from one tree.
  const rendererRevision = argument('--renderer-revision', '');
  const { code } = await runSoak({
    scenarioModule: __filename,
    options: {
      runs,
      size,
      cpuRate,
      outDirectory,
      label,
      only,
      profile: profileRun,
      renders: rendersRun,
      rendererSite: 'own',
      ...(rendererRevision === '' ? {} : { rendererRevision }),
    },
    keepDirectory: false,
  });
  process.exitCode = code;
}

// ─────────────────────────── The page under test ───────────────────────────

const PROBE_IMPORTS = [
  'import Layout from "@/layouts/BaseLayout.astro";',
  'import Section from "@/components/wrapper/Section.astro";',
  'import ContentWrapper from "@/components/wrapper/ContentWrapper.astro";',
  'import Heading from "@/components/typography/Heading.astro";',
];

const PROBE_SECTION = [
  '  <Section paddingTop="small" paddingBottom="small">',
  '    <ContentWrapper>',
  '      <Heading tag="h2" variant="h3" data-lat="heading">Latency heading</Heading>',
  '      <div data-lat="list">',
  '        <p data-lat="a">Alpha paragraph</p>',
  '        <p data-lat="b">Bravo paragraph</p>',
  '        <p data-lat="c">Charlie paragraph</p>',
  '      </div>',
  '    </ContentWrapper>',
  '  </Section>',
].join('\n');

/** The page: the probe section first, then (large) the every-component page's body, repeated. */
function pageSource(project, size) {
  if (size === 'small') {
    return ['---', ...PROBE_IMPORTS, '---', '<Layout title="Latency" theme="dark">', PROBE_SECTION, '</Layout>', ''].join('\n');
  }
  const example = fs.readFileSync(path.join(project, 'src', 'pages', 'example-components.astro'), 'utf8');
  const fenceEnd = example.indexOf('\n---', 4);
  const frontmatter = example.slice(4, fenceEnd);
  const open = example.indexOf('>', example.indexOf('<Layout')) + 1;
  const close = example.lastIndexOf('</Layout>');
  const body = example.slice(open, close);
  const imports = PROBE_IMPORTS.filter((line) => !frontmatter.includes(line));
  const copies = [];
  for (let copy = 0; copy < LARGE_COPIES; copy += 1) {
    // Ids stay unique: the page's scripts look elements up by id.
    copies.push(body.replace(/\bid="([^"]+)"/g, `id="$1-${copy}"`).replace(/"#(modal-[^"]+)"/g, `"#$1-${copy}"`));
  }
  return ['---', ...imports, frontmatter.trim(), '---', '<Layout title="Latency" theme="dark">', PROBE_SECTION, ...copies, '</Layout>', ''].join('\n');
}

// ─────────────────────────── In Electron ───────────────────────────

/** The canvas frame's stamps; installed again whenever the frame was replaced. */
const CANVAS_PROBE = `(() => {
  if (window.__latCanvas) { return 'already'; }
  const marks = [];
  const now = () => performance.timeOrigin + performance.now();
  const mark = (name) => { if (marks.length < ${MARKS_MAX}) { marks.push({ name, at: now() }); } };
  let test;
  let seen = false;
  const look = () => { if (test && !seen) { try { if (test()) { seen = true; mark('shown'); } } catch {} } };
  new MutationObserver(look).observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
  const pageFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = String(input && input.url ? input.url : input);
    if (url.split('#')[0].split('?')[0] !== location.href.split('#')[0].split('?')[0]) { return pageFetch(input, init); }
    mark('fetch start');
    return pageFetch(input, init).then((response) => { mark('fetch end'); return response; });
  };
  // avb:morphed also follows a change shown ahead of the write; only one after a rendering's patch counts.
  let patching = false;
  document.addEventListener('avb:before-morph', () => { patching = true; mark('morph start'); });
  document.addEventListener('avb:morphed', () => { if (!patching) { return; } patching = false; mark('morphed'); requestAnimationFrame(() => mark('painted')); });
  window.__latCanvas = {
    arm(expression) { test = new Function('return (' + expression + ')'); seen = false; look(); },
    holds() { return !!(test && test()); },
    take() { return marks.splice(0); },
  };
  return 'installed';
})()`;

// What each action does, and the expression that is true in the canvas once it shows.
const ACTIONS = ['prop', 'delete', 'duplicate'];

async function runInElectron({ window, project, options }) {
  const { ipcMain } = require('electron');
  const { createDriver, sleep } = require('../helpers/e2e/soakDriver.js');
  const { stageTable, markdownTable } = require('../helpers/e2e/stageLatency.js');
  const driver = createDriver(window, project);
  await driver.waitForApp();
  const pagePath = path.join(project, 'src', 'pages', 'index.astro');
  fs.writeFileSync(pagePath, pageSource(project, options.size));
  await waitFor(
    async () => (await driver.canvasEvaluate(`!!document.querySelector('[data-lat="c"]')`).catch(() => false)) === true,
    FIXTURE_WAIT_MS_MAX,
    'the canvas shows the page',
  );
  const elements = await driver.canvasEvaluate('document.body.getElementsByTagName("*").length');
  const processes = window.webContents.mainFrame.frames.map((frame) => `${frame.url.slice(0, 40)} pid ${frame.osProcessId}`);
  console.log(`# app pid ${window.webContents.mainFrame.osProcessId}; frames: ${processes.join(', ')}`);
  console.log(`# ${options.label}: ${fs.statSync(pagePath).size} bytes of source, ${elements} rendered elements`);
  // The renderer's edit trace is read at module load: turn it on and load the app again.
  // `--renders` also turns on the panel render trace (src/lib/renderTrace.tsx): React's Profiler around each panel.
  await driver.evaluate(`localStorage.setItem('stacki.trace', ${jsLiteral(options.renders ? 'edits renders' : 'edits')}); 0`);
  window.webContents.reload();
  await sleep(1500);
  await driver.waitForApp();
  await waitFor(
    async () => (await driver.canvasEvaluate(`!!document.querySelector('[data-lat="c"]')`).catch(() => false)) === true,
    FIXTURE_WAIT_MS_MAX,
    'the canvas shows the page again',
  );
  await driver.setPageFocus('focused');
  await require('../helpers/e2e/panelRecorder.js').installRecorder(window.webContents);
  await sleep(2000);

  // Main's own stamps: the page:edit handler wrapped where Electron keeps it.
  const mainMarks = [];
  const mainMark = (name) => mainMarks.length < MARKS_MAX && mainMarks.push({ name, at: performance.timeOrigin + performance.now() });
  const handlers = ipcMain._invokeHandlers;
  for (const channel of ['page:edit', 'page:editBatch']) {
    const handler = handlers.get(channel);
    if (typeof handler === 'function') {
      handlers.set(channel, async (...args) => {
        mainMark('main received');
        try {
          return await handler(...args);
        } finally {
          mainMark('main answered');
        }
      });
    }
  }
  const watcher = fs.watch(path.dirname(pagePath), (_event, name) => {
    if (String(name) === 'index.astro') {
      mainMark('file written');
    }
  });
  const sessions = await frameSessions(window.webContents);
  if (options.cpuRate > 1) {
    await throttle(window.webContents, sessions, options.cpuRate);
  }
  if (options.only === 'ping') {
    const work = `(() => { const t = performance.now(); let x = 0; for (let i = 0; i < 3e6; i += 1) { x += Math.sqrt(i); } return performance.now() - t; })()`;
    console.log(`# fixed work: app ${(await driver.evaluate(work)).toFixed(1)} ms, canvas ${(await driver.canvasEvaluate(work)).toFixed(1)} ms`);
    await driver.canvasEvaluate(
      `window.addEventListener('message', (e) => { if (e.data && e.data.type === 'lat-ping') { window.__pingAt = performance.timeOrigin + performance.now(); } }); 0`,
    );
    for (let i = 0; i < 3; i += 1) {
      const sent = await driver.evaluate(
        `(() => { const f = document.querySelector('iframe[src$="#avb-design"]'); const t = performance.timeOrigin + performance.now(); f.contentWindow.postMessage({ type: 'lat-ping' }, '*'); const end = performance.now() + 200; while (performance.now() < end) {} return t; })()`,
      );
      await sleep(400);
      const at = await driver.canvasEvaluate('window.__pingAt');
      console.log(`# ping arrived ${(at - sent).toFixed(1)} ms after it was posted (sender busy 200 ms after posting)`);
    }
    await driver.canvasEvaluate(
      `window.addEventListener('message', (e) => { if (e.data && e.data.type === 'lat-port') { e.ports[0].onmessage = () => { window.__portAt = performance.timeOrigin + performance.now(); }; } }); 0`,
    );
    await driver.evaluate(
      `(() => { const f = document.querySelector('iframe[src$="#avb-design"]'); const channel = new MessageChannel(); window.__latPort = channel.port1; f.contentWindow.postMessage({ type: 'lat-port' }, '*', [channel.port2]); return 0; })()`,
    );
    await sleep(500);
    for (let i = 0; i < 3; i += 1) {
      const sent = await driver.evaluate(
        `(() => { const t = performance.timeOrigin + performance.now(); window.__latPort.postMessage('x'); const end = performance.now() + 200; while (performance.now() < end) {} return t; })()`,
      );
      await sleep(400);
      const at = await driver.canvasEvaluate('window.__portAt');
      console.log(`# port message arrived ${(at - sent).toFixed(1)} ms after it was posted (sender busy 200 ms after posting)`);
    }
    const settingsChannel = [...ipcMain._invokeHandlers.keys()].find((name) => name === 'settings:get' || name === 'app:settings' || name === 'settings');
    const original = ipcMain._invokeHandlers.get(settingsChannel);
    let arrived = 0;
    ipcMain._invokeHandlers.set(settingsChannel, (...args) => {
      arrived = performance.timeOrigin + performance.now();
      return original(...args);
    });
    for (let i = 0; i < 3; i += 1) {
      const sent = await driver.evaluate(
        `(() => { const t = performance.timeOrigin + performance.now(); window.avb.settings(); const end = performance.now() + 200; while (performance.now() < end) {} return t; })()`,
      );
      await sleep(400);
      console.log(`# ipc (${settingsChannel}) arrived ${(arrived - sent).toFixed(1)} ms after it was sent (sender busy 200 ms after sending)`);
    }
    return 0;
  }
  const results = {};
  // Per action, per run: each panel's renders and React time (`--renders`).
  const panelRuns = {};
  const runAll = async () => {
    const actions = options.only ? options.only.split(',') : ACTIONS;
    for (const action of actions) {
      results[action] = [];
      for (let run = 0; run < options.runs; run += 1) {
        const marks = await measure(driver, mainMarks, action, run, options);
        if (marks !== undefined) {
          results[action].push(marks);
          if (options.renders) {
            panelRuns[action] = [...(panelRuns[action] ?? []), marks.panels];
          }
        }
        // Back to the page as it was, outside the measurement.
        await restore(driver, action, run);
      }
    }
  };
  try {
    if (options.profile) {
      const profiles = await profile(window.webContents, sessions, runAll);
      profiles.forEach((entry, index) => {
        if (entry !== undefined) {
          fs.writeFileSync(path.join(options.outDirectory, `${options.label}-${index === 0 ? 'app' : `frame${index}`}.cpuprofile`), JSON.stringify(entry));
        }
      });
    } else {
      await runAll();
    }
  } finally {
    watcher.close();
  }
  const stages = [
    { name: 'commit (input to gesture planned)', from: 'input', to: 'commit planned' },
    { name: 'first visual change on canvas', from: 'input', to: 'shown' },
    { name: 'save started', from: 'input', to: 'save started' },
    { name: 'request sent', from: 'input', to: 'edit sent' },
    { name: 'main received', from: 'input', to: 'main received' },
    { name: 'file written', from: 'input', to: 'file written' },
    { name: 'main answered', from: 'input', to: 'main answered' },
    { name: 'renderer has reply', from: 'input', to: 'ipc answered' },
    { name: 'reply installed', from: 'input', to: 'reply installed' },
    { name: 'canvas fetch start', from: 'input', to: 'fetch start' },
    { name: 'canvas fetch end', from: 'input', to: 'fetch end' },
    { name: 'rendering patched in', from: 'input', to: 'morphed' },
    { name: 'painted', from: 'input', to: 'painted' },
    { name: '(main handler)', from: 'main received', to: 'main answered' },
    { name: '(SSR fetch)', from: 'fetch start', to: 'fetch end' },
    { name: '(morph)', from: 'morph start', to: 'morphed' },
  ];
  const report = { label: options.label, size: options.size, cpuRate: options.cpuRate, elements, actions: {} };
  for (const [action, runs] of Object.entries(results)) {
    const table = stageTable(runs, stages);
    report.actions[action] = { table, runs };
    console.log(`\n## ${options.label}: ${action} (${runs.length} runs)\n${markdownTable(table)}`);
    if (options.renders) {
      report.actions[action].panels = panelTable(panelRuns[action] ?? []);
      console.log(`\n### ${options.label}: ${action}, panel renders\n${panelMarkdown(report.actions[action].panels)}`);
    }
  }
  fs.writeFileSync(path.join(options.outDirectory, `${options.label}-report.json`), JSON.stringify(report, undefined, 2));
  return 0;
}

// CPU throttling on the app page and on every frame in a process of its own (the canvas).
// The app page's debugger, attached to every frame that runs in a process of its own (the canvas):
// their sessions, for commands sent to those processes.
async function frameSessions(contents) {
  const debuggerApi = contents.debugger;
  if (!debuggerApi.isAttached()) {
    debuggerApi.attach('1.3');
  }
  const sessions = [];
  debuggerApi.on('message', (_event, method, parameters) => {
    if (method === 'Target.attachedToTarget') {
      sessions.push(parameters.sessionId);
      debuggerApi.sendCommand('Runtime.runIfWaitingForDebugger', {}, parameters.sessionId).catch(() => undefined);
    }
  });
  await debuggerApi.sendCommand('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await new Promise((resolve) => setTimeout(resolve, 500));
  return sessions;
}

// CPU throttling on the app page and on every frame in a process of its own (the canvas).
async function throttle(contents, sessions, rate) {
  await contents.debugger.sendCommand('Emulation.setCPUThrottlingRate', { rate });
  for (const session of sessions) {
    await contents.debugger
      .sendCommand('Emulation.setCPUThrottlingRate', { rate }, session)
      .catch((error) => console.log(`# frame throttle refused: ${String(error)}`));
  }
  console.log(`# CPU throttled ${rate}x on the app page and ${sessions.length} frame process(es)`);
}

// `--profile`: the CPU profile of the app page and of each frame process across every action.
async function profile(contents, sessions, run) {
  const targets = [undefined, ...sessions];
  for (const session of targets) {
    await contents.debugger.sendCommand('Profiler.enable', {}, session).catch(() => undefined);
    await contents.debugger.sendCommand('Profiler.setSamplingInterval', { interval: 200 }, session).catch(() => undefined);
    await contents.debugger.sendCommand('Profiler.start', {}, session).catch(() => undefined);
  }
  try {
    await run();
  } finally {
    const profiles = [];
    for (const session of targets) {
      const stopped = await contents.debugger.sendCommand('Profiler.stop', {}, session).catch(() => undefined);
      profiles.push(stopped === undefined ? undefined : stopped.profile);
    }
    return profiles;
  }
}

async function waitFor(check, limitMs, what) {
  for (let waitedMs = 0; waitedMs < limitMs; waitedMs += POLL_MS) {
    if (await check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error(`editLatency: timed out waiting for ${what}`);
}

const canvasHolds = (driver) => driver.canvasEvaluate('window.__latCanvas ? window.__latCanvas.holds() : false').catch(() => false);

// The expression that holds once the action shows, for run `run` (alternating so every run changes something).
function expected(action, run) {
  switch (action) {
    case 'prop':
      return `!!document.querySelector('[data-lat="heading"].text-style-${run % 2 === 0 ? 'h4' : 'h3'}')`;
    case 'delete':
      return `!document.querySelector('[data-lat="b"]')`;
    case 'duplicate':
      return `document.querySelectorAll('[data-lat="a"]').length === 2`;
    case 'reorder':
      return `document.querySelector('[data-lat="list"]').firstElementChild.getAttribute('data-lat') === 'b'`;
    case 'text':
      return `document.querySelector('[data-lat="c"]').textContent.trim() === 'Charlie ${run}'`;
    default:
      throw new Error(`editLatency: unknown action ${action}`);
  }
}

async function openSettings(driver) {
  const tab = await driver.panelPoint(`document.querySelector('[data-right-tab="settings"]') || undefined`, { scroll: false });
  if (tab !== undefined) {
    await driver.pointerPress(tab, { label: 'settings tab' });
    await driver.sleep(300);
  }
}

// A press on a canvas element, checked against the Navigator's selected row and tried again (bounded).
// The press is dispatched inside the canvas frame: the frame has a process of its own (as in the packaged
// app), and Electron's injected input does not reach an out-of-process frame. The frame's preload reads
// these events as it reads a person's (it does not look at isTrusted).
const SELECT_ATTEMPTS_MAX = 4;
async function select(driver, selector) {
  for (let attempt = 0; attempt < SELECT_ATTEMPTS_MAX; attempt += 1) {
    await driver.canvasEvaluate(`(() => {
      const element = document.querySelector(${jsLiteral(selector)});
      element.scrollIntoView({ block: 'nearest' });
      const r = element.getBoundingClientRect();
      const init = { bubbles: true, cancelable: true, composed: true, clientX: r.left + Math.min(20, r.width / 2), clientY: r.top + r.height / 2, button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, view: window };
      const target = document.elementFromPoint(init.clientX, init.clientY) || element;
      target.dispatchEvent(new PointerEvent('pointerdown', { ...init, buttons: 1 }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...init, buttons: 1 }));
      target.dispatchEvent(new PointerEvent('pointerup', init));
      target.dispatchEvent(new MouseEvent('mouseup', init));
      target.dispatchEvent(new MouseEvent('click', { ...init, detail: 1 }));
      return true;
    })()`);
    await driver.sleep(400);
    await driver.settle();
    const row = await driver.evaluate(
      `(() => { const e = document.querySelector('.structure-node.selected'); return e ? e.textContent.trim().slice(0, 60) : ''; })()`,
    );
    if (row !== '' && !/^Layout/.test(row)) {
      return row;
    }
    console.log(`# select ${selector}: got "${row}", again`);
  }
  throw new Error(`editLatency: could not select ${selector}`);
}

// Everything up to the input itself happens before the clock starts.
async function prepare(driver, action, run) {
  switch (action) {
    case 'prop': {
      await select(driver, '[data-lat="heading"]');
      await openSettings(driver);
      const trigger = await driver.panelPoint(VARIANT_TRIGGER);
      if (trigger === undefined) {
        await driver.screenshot(path.join(os.tmpdir(), 'edit-latency-prop.png'));
        console.log(await driver.evaluate(`(document.querySelector('.embed-editor_root') || document.body).innerText.slice(0, 1500)`));
        return undefined;
      }
      await driver.pointerPress(trigger, { label: 'open variant' });
      await driver.sleep(400);
      // The option is pressed without hovering first: a hover preview would render it early.
      return async () => {
        const option = await driver.panelPoint(optionFinder(run % 2 === 0 ? 'h4' : 'h3'), { scroll: false });
        if (option === undefined) {
          return false;
        }
        await driver.pointerPress(option, { label: 'pick variant', holdMs: 0 });
        return true;
      };
    }
    case 'delete':
      await select(driver, '[data-lat="b"]');
      return async () => {
        await driver.key('Backspace', { label: 'delete' });
        return true;
      };
    case 'duplicate':
      await select(driver, '[data-lat="a"]');
      return async () => {
        await driver.key('D', { modifiers: ['cmd'], label: 'duplicate' });
        return true;
      };
    case 'reorder': {
      await select(driver, '[data-lat="b"]');
      const rows = await driver.evaluate(
        `(() => { const rows = [...document.querySelectorAll('.structure-node:not(.is-pseudo)')]; const at = rows.findIndex((e) => e.classList.contains('selected')); if (at < 1) return undefined; const r = rows[at].getBoundingClientRect(); const p = rows[at - 1].getBoundingClientRect(); return { from: { x: Math.round(r.left + 60), y: Math.round(r.top + r.height / 2) }, to: { x: Math.round(p.left + 60), y: Math.round(p.top + 3) } }; })()`,
      );
      await driver.screenshot(path.join(os.tmpdir(), 'edit-latency-reorder.png'));
      console.log(`# reorder rows ${JSON.stringify(rows)}`);
      if (rows === undefined || rows === null) {
        return undefined;
      }
      // Pressed and moved past the drag threshold before the clock starts; the drop is the input.
      const contents = driver.contents;
      contents.sendInputEvent({ type: 'mouseMove', x: rows.from.x, y: rows.from.y });
      contents.sendInputEvent({ type: 'mouseDown', x: rows.from.x, y: rows.from.y, button: 'left', clickCount: 1 });
      for (let step = 1; step <= 10; step += 1) {
        const y = Math.round(rows.from.y + ((rows.to.y - rows.from.y) * step) / 10);
        contents.sendInputEvent({ type: 'mouseMove', x: rows.from.x + step, y, button: 'left' });
        await driver.sleep(30);
      }
      await driver.sleep(300);
      return async () => {
        contents.sendInputEvent({ type: 'mouseUp', x: rows.from.x + 10, y: rows.to.y, button: 'left', clickCount: 1 });
        return true;
      };
    }
    case 'text': {
      await select(driver, '[data-lat="c"]');
      await openSettings(driver);
      const field = await driver.panelPoint(CONTENT_FIELD);
      if (field === undefined) {
        await driver.screenshot(path.join(os.tmpdir(), 'edit-latency-text.png'));
        return undefined;
      }
      await driver.pointerPress(field, { label: 'content field' });
      await driver.sleep(300);
      await driver.menu('selectAll', 'select all');
      await driver.typeText(`Charlie ${run}`.slice(0, -1));
      await driver.sleep(1200);
      // The clock starts at the last key: the words before it are already on their way.
      return async () => {
        await driver.key(String(run).slice(-1), { label: 'last key' });
        return true;
      };
    }
    default:
      throw new Error(`editLatency: unknown action ${action}`);
  }
}

const VARIANT_TRIGGER = `(() => { const fields = [...document.querySelectorAll('.props-field')].filter((f) => /^\\s*variant/i.test(f.textContent)); const field = fields.find((f) => f.querySelector('.dd-trigger')); return field ? field.querySelector('.dd-trigger') : undefined; })()`;
const CONTENT_FIELD = `[...document.querySelectorAll('.embed-editor_root [contenteditable="true"], .embed-editor_root textarea, .embed-editor_root input')].find((e) => String(e.value === undefined ? e.textContent : e.value).trim().startsWith('Charlie')) || undefined`;
const optionFinder = (value) =>
  `[...document.querySelectorAll('.dd-popup .dd-option')].find((e) => e.querySelector('.dd-option-label') && e.querySelector('.dd-option-label').textContent.trim() === ${jsLiteral(value)}) || undefined`;

async function measure(driver, mainMarks, action, run, options) {
  console.log(`# ${action} run ${run}`);
  await driver.canvasEvaluate(CANVAS_PROBE);
  console.log('# probe in');
  const act = await prepare(driver, action, run);
  if (act === undefined) {
    console.log(`# ${action} run ${run}: could not reach the control`);
    return undefined;
  }
  console.log('# prepared');
  if (process.env.STACKI_LATENCY_DEBUG === '1') {
    console.log(
      `# canvas before: ${await driver.canvasEvaluate(`JSON.stringify({ b: document.querySelectorAll('[data-lat="b"]').length, bp: [...document.querySelectorAll('[data-lat="b"]')].map((e) => e.getAttribute('data-avb-p')), seen: window.__latSeen || [] })`)}`,
    );
    await driver.canvasEvaluate(
      `window.__latSeen = []; if (!window.__latSeenOn) { window.__latSeenOn = true; window.addEventListener('message', (e) => { window.__latSeen.push(String(e.data && e.data.type) + (e.data && e.data.path ? ':' + e.data.path : '') + '@' + Math.round(performance.now())); }); } 0`,
    );
  }
  await driver.canvasEvaluate(`window.__latCanvas.arm(${jsLiteral(expected(action, run))}); window.__latCanvas.take(); 0`);
  await driver.evaluate(`(async () => { const m = await import('/src/lib/editTrace.ts'); m.editTrace.finish(); m.editTrace.begin(${jsLiteral(action)}); })()`);
  if (options.renders) {
    await driver.evaluate('window.stackiRenderTrace.take(); 0');
  }
  console.log('# armed');
  mainMarks.splice(0);
  const input = performance.timeOrigin + performance.now();
  const acted = await act();
  if (!acted) {
    console.log(`# ${action} run ${run}: the control went away`);
    return undefined;
  }
  // Shown, written, morphed, then quiet: the run is over once nothing more arrives.
  await waitFor(async () => (await canvasHolds(driver)) === true, SHOW_WAIT_MS_MAX, `${action} shows`).catch(() =>
    console.log(`# ${action} run ${run}: never showed`),
  );
  await driver.sleep(QUIET_MS);
  for (let quiet = 0; quiet < 20; quiet += 1) {
    const canvas = await driver.canvasEvaluate('window.__latCanvas ? window.__latCanvas.take() : []').catch(() => []);
    if (canvas.length === 0) {
      break;
    }
    mainMarks.push(...canvas);
    await driver.sleep(QUIET_MS);
  }
  const panels = options.renders ? panelsSince(await driver.evaluate('window.stackiRenderTrace.take()'), input) : undefined;
  const trace = await driver.evaluate(
    `(async () => { const m = await import('/src/lib/editTrace.ts'); const run = m.editTrace.finish(); return run ? run.stages : []; })()`,
  );
  const marks = { input, ...(panels === undefined ? {} : { panels }) };
  for (const entry of [...trace, ...mainMarks]) {
    if (entry.at === undefined && entry.atMs !== undefined) {
      entry.at = entry.atMs;
    }
    // The trace called the save's start 'save timer' while a timer started it.
    const name = (entry.name ?? entry.stage) === 'save timer' ? 'save started' : (entry.name ?? entry.stage);
    if (entry.at >= input && marks[name] === undefined) {
      marks[name] = entry.at;
    }
  }
  return marks;
}

// Every action is taken back with Undo (the app's own), outside the clock, then the page is let settle.
async function restore(driver, action, run) {
  if (action === 'prop') {
    await driver.key('Escape', { label: 'close' });
    return;
  }
  if (action === 'text') {
    void run;
  }
  await driver.key('Escape', { label: 'leave' });
  await driver.sleep(200);
  await driver.menu('CmdOrCtrl+Z', 'undo');
  await driver.sleep(1500);
  await driver.settle();
}

// Each panel's renders after the input, and React's time in them: `{ [panel]: { renders, ms } }`.
function panelsSince(taken, input) {
  const panels = {};
  for (const render of taken.renders) {
    if (render.atMs < input) {
      continue;
    }
    const entry = panels[render.panel] ?? { renders: 0, ms: 0 };
    panels[render.panel] = { renders: entry.renders + 1, ms: entry.ms + render.durationMs };
  }
  return panels;
}

// Per panel across runs: renders p50 / max and React time p50 / p95 (nearest rank).
function panelTable(runs) {
  const names = [...new Set(runs.flatMap((run) => Object.keys(run)))].sort();
  const rank = (values, percent) => {
    const sorted = [...values].sort((left, right) => left - right);
    return sorted[Math.max(0, Math.ceil((percent / 100) * sorted.length) - 1)] ?? 0;
  };
  return names.map((panel) => {
    const renders = runs.map((run) => run[panel]?.renders ?? 0);
    const ms = runs.map((run) => run[panel]?.ms ?? 0);
    return { panel, rendersP50: rank(renders, 50), rendersMax: Math.max(...renders), msP50: Math.round(rank(ms, 50)), msP95: Math.round(rank(ms, 95)) };
  });
}

function panelMarkdown(rows) {
  const lines = ['| Panel | Renders p50 (max) | React ms p50 / p95 |', '|---|---|---|'];
  for (const row of rows) {
    lines.push(`| ${row.panel} | ${row.rendersP50} (${row.rendersMax}) | ${row.msP50} / ${row.msP95} |`);
  }
  return lines.join('\n');
}

module.exports = { runInElectron, pageSource };

// Goal: dragging a frame's edge on the component canvas resizes, live, every other frame the same Apply to reaches, not
// only the dragged one; a frame the scope does not reach (or whose own value wins there) keeps its size; Escape puts
// every one of them back; and the canvas tells the editor one size to save when the drag ends, nothing before. The
// owner's report: with All frames chosen, the other frames only changed after letting go.
//
//   node test/renderer/preview/componentCanvasResizeChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out the canvas and delivers real pointer events.
// The page is built as the canvas page is: the real chrome styles and script (canvasChrome.ts) around three hugging
// frames, in a viewport emulated at the window's size whatever the screen. The editor's messages are posted as the
// editor posts them: the selected frame's box, then the reach
// (useDesktopComponentCanvas.ts resizeReach) naming the first two frames for the width. The probe presses the dragged
// frame's right edge and moves the pointer in steps with real input events, reading every frame's width between the
// steps (each read waits for an animation frame, never a fixed time), then lets go; a second drag ends with Escape.
// The messages the page posts to its parent (here itself) are recorded.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const ID = '3a1e9b52-7c4d-4f8e-9b0a-5d6c7e8f9a01';
const WINDOW = { width: 3000, height: 800 };
const KEYS = ['size=sm', 'size=md', 'size=lg'];
const DRAG_PX = 120;
// The app's own preload, built (npm run build:runtime): it runs in the canvas's frame as in the editor.
const PRELOAD = repoPath('dist/electron/preload/preload.js');

const ENTRY = `
import { chromeScript, chromeStyles } from './src/features/preview/componentCanvas/canvasChrome';
window.canvasPage = { styles: chromeStyles('dark'), script: chromeScript(${JSON.stringify(ID)}, 'dark') };
`;

const frame = (key) =>
  `<stacki-frame data-frame="${key}" data-label="${key.replace('=', ': ')}" data-transparent><div style="width:160px;height:60px;background:#2f80ff"></div></stacki-frame>`;

const PROBE = (directory) => `
const { app, BrowserWindow, ipcMain } = require('electron');
// The editor's own window reads a boot seed as it loads (preloadBridge.ts); this host has none to give.
ipcMain.on('boot:read', (event) => {
  event.returnValue = null;
});
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const KEYS = ${JSON.stringify(KEYS)};
const NEXT_FRAME = 'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))';
const WIDTHS = 'Object.fromEntries([...document.querySelectorAll("stacki-frame")].map((frame) => [frame.getAttribute("data-frame"), frame.offsetWidth]))';
const GROUP_WIDTHS = 'Object.fromEntries([...document.querySelectorAll("stacki-group")].map((group) => [group.getAttribute("data-group"), group.offsetWidth]))';
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  // The canvas page in a frame of the editor's, as in the app, with the app's own preload in it: its move drag listens
  // to the same presses the resize takes, and must start no move for them.
  const win = new BrowserWindow({
    show: false,
    width: ${WINDOW.width},
    height: ${WINDOW.height},
    useContentSize: true,
    webPreferences: { backgroundThrottling: false, preload: ${JSON.stringify(PRELOAD)}, nodeIntegrationInSubFrames: true, sandbox: false, contextIsolation: true },
  });
  try {
    await win.loadFile(path.join(DIRECTORY, 'host.html'));
    // The OS clamps a window to its screen: Linux CI's 1280 px Xvfb screen left the second group's right edge (near
    // x 2466) outside the page, so its drag pressed nothing, and Windows CI's 1024x768 screen also left the click at
    // y 700 outside, so the select loop ran out its attempts and the probe its time (run 47647715230). The viewport is
    // emulated at the window's size once the page is loaded (sent before the first load, the command never answers),
    // and the result carries the size the page read, checked against it.
    win.webContents.debugger.attach('1.3');
    await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width: ${WINDOW.width}, height: ${WINDOW.height}, deviceScaleFactor: 0, mobile: false });
    const host = (code) => win.webContents.executeJavaScript(code);
    const viewport = await host('({ width: innerWidth, height: innerHeight })');
    await host('new Promise((resolve) => { const frame = document.querySelector("iframe"); if (frame.contentDocument?.readyState === "complete") resolve(); else frame.addEventListener("load", () => resolve(), { once: true }); })');
    const run = (code) => win.webContents.mainFrame.frames[0].executeJavaScript(code);
    // What the frame tells the editor: the canvas's resize messages, and any move drag the preload starts.
    await host('window.heard = []; window.moves = []; window.addEventListener("message", (event) => { if (event.data && event.data.event === "resize") window.heard.push(event.data); if (event.data && event.data.type === "avb:drag-start") window.moves.push(event.data); });');
    const toFrame = (message) => host('document.querySelector("iframe").contentWindow.postMessage(' + JSON.stringify(message) + ', "*")');
    const post = (message) => toFrame(Object.assign({ type: ${JSON.stringify('stacki:component-canvas')}, canvas: ${JSON.stringify(ID)} }, message));
    // The canvas selects, as the editor puts it in design mode and tracks the page.
    await toFrame({ type: 'avb:design', on: true });
    await toFrame({ type: "avb:track", paths: [], scope: "", focus: "", focusOcc: 0 });
    await post({ command: 'select', frame: KEYS[0], target: 'box' });
    await post({ command: 'reach', width: [KEYS[0], KEYS[1]], height: [KEYS[0], KEYS[1]] });
    for (let i = 0; i < 10; i++) await run(NEXT_FRAME);
    // Said again once the frame's preload is listening (it starts on a timer of its own), until a click is heard.
    await host('window.clicks = 0; window.addEventListener("message", (event) => { if (event.data && event.data.type === "avb:click-node") window.clicks += 1; });');
    for (let attempt = 0; attempt < 100; attempt++) {
      await toFrame({ type: 'avb:design', on: true });
      await toFrame({ type: 'avb:track', paths: [], scope: '', focus: '', focusOcc: 0 });
      win.webContents.sendInputEvent({ type: 'mouseDown', x: 20, y: 700, button: 'left', clickCount: 1 });
      win.webContents.sendInputEvent({ type: 'mouseUp', x: 20, y: 700, button: 'left', clickCount: 1 });
      await run(NEXT_FRAME);
      if ((await host('window.clicks')) > 0) break;
    }
    const selects = await host('window.clicks');
    await post({ command: 'select', frame: KEYS[0], target: 'box' });
    for (let i = 0; i < 4; i++) await run(NEXT_FRAME);
    const before = await run(WIDTHS);
    const send = (type, x, y, held = false) =>
      win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1, ...(held ? { modifiers: ['leftButtonDown'] } : {}) });
    let edge;
    const drag = async (selector = 'stacki-frame', widths = WIDTHS) => {
      // The dragged box's right edge, where it is now.
      edge = await run('(() => { const box = document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect(); return { x: Math.round(box.right), y: Math.round(box.top + box.height / 2) }; })()');
      send('mouseMove', edge.x, edge.y);
      await run(NEXT_FRAME);
      send('mouseDown', edge.x, edge.y);
      await run(NEXT_FRAME);
      const steps = [];
      for (let step = 1; step <= 4; step++) {
        send('mouseMove', edge.x + (${DRAG_PX} * step) / 4, edge.y, true); // The button held, as a real drag is.
        await run(NEXT_FRAME);
        steps.push(await run(widths));
      }
      return steps;
    };
    const steps = await drag();
    const heardBeforeUp = await host('window.heard.filter((message) => message.phase === "end").length');
    send('mouseUp', edge.x + ${DRAG_PX}, edge.y);
    await run(NEXT_FRAME);
    const ended = await host('window.heard.filter((message) => message.phase === "end")');
    // A second drag, let go with Escape: every frame goes back to what it was before it.
    const settledWidths = await run(WIDTHS);
    const again = await drag();
    // Escape, as the editor passes it on (the keyboard is the editor's while the canvas frame drags).
    await post({ command: 'cancelResize' });
    await run(NEXT_FRAME);
    const cancelled = await run(WIDTHS);
    send('mouseUp', edge.x + ${DRAG_PX}, edge.y);
    await run(NEXT_FRAME);
    // A group's box: its own width, typed (1130px, fixed) on one and hugging on the other; dragging the hugging one's
    // edge makes it fixed and takes the other with it, as Apply to reaches both.
    await post({ command: 'select', frame: 'kind=b&size=x', target: 'group', group: 'kind=b' });
    await post({ command: 'reach', kind: 'group', width: ['kind=a', 'kind=b'], height: ['kind=a', 'kind=b'] });
    for (let i = 0; i < 4; i++) await run(NEXT_FRAME);
    const groupsBefore = await run(GROUP_WIDTHS);
    await host('window.heard = []');
    const groupSteps = await drag('stacki-group:last-of-type', GROUP_WIDTHS);
    send('mouseUp', edge.x + ${DRAG_PX}, edge.y);
    await run(NEXT_FRAME);
    const groupEnded = await host('window.heard.filter((message) => message.phase === "end")');
    const groupFixed = await run('[...document.querySelectorAll("stacki-group")].find((group) => group.getAttribute("data-group") === "kind=b").hasAttribute("data-fixed-width")');
    const moves = await host('window.moves.length');
    console.log('RESULT ' + JSON.stringify({ before, steps, heardBeforeUp, ended, settledWidths, again, cancelled, groupsBefore, groupSteps, groupEnded, groupFixed, moves, selects, viewport }));
  } catch (error) {
    console.log('RESULT ' + JSON.stringify({ error: String((error && error.stack) || error) }));
  }
  app.exit(0);
});
`;

function check(result) {
  const failures = [];
  if (result.viewport.width !== WINDOW.width || result.viewport.height !== WINDOW.height) {
    failures.push(`the page is ${result.viewport.width}x${result.viewport.height}, not the ${WINDOW.width}x${WINDOW.height} the drags are placed in`);
  }
  const [dragged, follower, outside] = KEYS;
  const middle = result.steps[1];
  if (middle[dragged] <= result.before[dragged]) {
    failures.push(`the dragged frame did not grow mid-drag (${result.before[dragged]} → ${middle[dragged]})`);
  }
  if (middle[follower] !== middle[dragged]) {
    failures.push(`mid-drag the frame the scope reaches is ${middle[follower]}px wide, not the dragged ${middle[dragged]}px`);
  }
  if (middle[outside] !== result.before[outside]) {
    failures.push(`mid-drag a frame outside the reach changed: ${result.before[outside]} → ${middle[outside]}`);
  }
  const last = result.steps.at(-1);
  if (last[dragged] - result.before[dragged] !== DRAG_PX) {
    failures.push(`the dragged frame grew ${last[dragged] - result.before[dragged]}px for a ${DRAG_PX}px drag at 100%`);
  }
  if (result.heardBeforeUp !== 0) {
    failures.push(`the page told the editor a size to save before the drag ended (${result.heardBeforeUp})`);
  }
  if (result.ended.length !== 1 || result.ended[0].width !== last[dragged]) {
    failures.push(`letting go told the editor ${JSON.stringify(result.ended)}, not one size of ${last[dragged]}px`);
  }
  if (result.again[1][follower] === result.settledWidths[follower]) {
    failures.push('the second drag did not move the follower');
  }
  for (const key of KEYS) {
    if (result.cancelled[key] !== result.settledWidths[key]) {
      failures.push(`Escape left ${key} at ${result.cancelled[key]}px, not ${result.settledWidths[key]}px`);
    }
  }
  if (result.selects === 0) {
    failures.push('the canvas frame never selected on a click: its move drag was not listening, so the check below says nothing');
  }
  if (result.moves !== 0) {
    failures.push(`resizing an edge started ${result.moves} move drag(s): the drop tint and "Moving element" would show`);
  }
  if (result.groupsBefore['kind=a'] !== 1130) {
    failures.push(`a group typed 1130px wide is drawn ${result.groupsBefore['kind=a']}px wide`);
  }
  const grown = result.groupSteps.at(-1);
  if (grown['kind=b'] - result.groupsBefore['kind=b'] !== DRAG_PX) {
    failures.push(`dragging a group's edge ${DRAG_PX}px grew it ${grown['kind=b'] - result.groupsBefore['kind=b']}px`);
  }
  if (result.groupSteps[1]['kind=a'] !== result.groupSteps[1]['kind=b']) {
    failures.push(`mid-drag the other group in reach is ${result.groupSteps[1]['kind=a']}px, not the dragged ${result.groupSteps[1]['kind=b']}px`);
  }
  if (result.groupEnded.length !== 1 || result.groupEnded[0].kind !== 'group' || result.groupEnded[0].width !== grown['kind=b']) {
    failures.push(`letting go of a group told the editor ${JSON.stringify(result.groupEnded)}, not one group size of ${grown['kind=b']}px`);
  }
  if (!result.groupFixed) {
    failures.push('a hugging group dragged is not drawn fixed');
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
    console.log('component-canvas-resize: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/component-canvas-resize');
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
  // The view starts at 100% (the page's own remembered view), so a pointer pixel is a canvas pixel.
  const view = `<script>sessionStorage.setItem('stacki-canvas-view:${ID}', JSON.stringify({ x: 40, y: 80, scale: 1, moved: true }));</script>`;
  // The page's root carries its path, as the canvas page's <html> does: a press the canvas cannot place on a box is the
  // root's, which the move drag would pick up and try to move (the owner's "An element can't go inside itself").
  const html =
    '<!doctype html><html data-avb-p="0"><head><meta charset="utf-8"><style>' +
    page.styles +
    '</style>' +
    view +
    '</head><body>' +
    KEYS.map(frame).join('') +
    // Two groups, each around one frame: one typed 1130px wide (canvasPage.ts writes it so), one hugging.
    `<stacki-group data-group="kind=a" data-label="kind: a" data-depth="0" data-fixed-width style="width: 1130px !important">${frame('kind=a&size=x')}</stacki-group>` +
    `<stacki-group data-group="kind=b" data-label="kind: b" data-depth="0">${frame('kind=b&size=x')}</stacki-group>` +
    '<script>' +
    page.script +
    '</script></body></html>';
  fs.writeFileSync(path.join(directory, 'canvas.html'), html);
  fs.writeFileSync(
    path.join(directory, 'host.html'),
    '<!doctype html><html><body style="margin:0"><iframe src="canvas.html" style="position:fixed;inset:0;width:100%;height:100%;border:0"></iframe></body></html>',
  );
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
      failures.push(...check(output));
    }
  }
  if (failures.length > 0) {
    console.error(`component-canvas-resize: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log('component-canvas-resize: passed');
  }
})();

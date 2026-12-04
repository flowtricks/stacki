// Goal: an edit shown ahead of its write reaches a canvas in another process while the app's task is
// still busy. In the packaged app the canvas is another site (a file:// page framing http://127.0.0.1),
// so Chromium runs it in its own process, and a window.postMessage to it leaves only when the app's task
// ends: the task that commits an edit ends with React rendering the whole editor, so on a large page on
// a slower Mac every delete, duplicate and reorder waited for that render (docs/perf/edit-latency.md).
// The fast lane (src/editor/canvasQuery.ts openCanvasChannel, electron/preload/frameChannel.ts) is a
// MessagePort, whose messages leave at once.
//
//   node test/electron/preload/canvasChannelChromium.test.js
//
// Method: under the Electron binary, with the real built preload in an iframe. The host page is served
// as `localhost` and the frame as `127.0.0.1`, two sites, so the frame gets a process of its own as in
// the packaged app (the probe checks it does). The host hands the frame a port as the app does, then,
// in one task, sends `avb:hide-pending` and stays busy for BUSY_MS. The frame stamps when the paragraph
// goes. Through the port it goes while the host is still busy; through window.postMessage (measured
// alongside, for the record) only after. A second handover replaces the first port, and the frame
// follows the newer one only.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { repoPath } = require('../../helpers/sources.js');

const BUSY_MS = 400;
// Generous: the port message lands in well under a millisecond; the window message after BUSY_MS.
const FAST_LANE_MS_MAX = BUSY_MS / 2;
const STAMP = `<!--avb-d:${'a'.repeat(64)}:src/pages/index.astro-->`;
const marked = (nodePath, html) => `<!--avb-s:${nodePath}-->${html}<!--avb-e:${nodePath}-->`;
const PAGE =
  '<!doctype html><html><head><meta charset="utf-8"></head><body>' +
  marked(
    '0',
    '<section>' + marked('0.0', '<h2 id="h">Heading</h2>') + marked('0.1', '<p id="p">Paragraph</p>') + marked('0.2', '<p id="q">Second</p>') + '</section>',
  ) +
  STAMP +
  '</body></html>';

const PROBE = (directory) => `
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const PRELOAD = ${JSON.stringify(repoPath('dist/electron/preload/preload.js'))};
const { pollUntil, waitFor, waitForSteady } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
const BUSY_MS = ${BUSY_MS};
app.on('window-all-closed', () => {});
ipcMain.on('boot:read', (event) => { event.returnValue = undefined; });
app.whenReady().then(async () => {
  let port = 0;
  const server = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' });
    if (request.url.startsWith('/page.html')) { response.end(fs.readFileSync(path.join(DIRECTORY, 'page.html'))); return; }
    response.end('<!doctype html><html><body><iframe style="width:800px;height:600px;border:0" src="http://127.0.0.1:' + port + '/page.html#avb-design"></iframe><script>window.heard = []; window.addEventListener("message", (event) => { if (event.data && event.data.type) window.heard.push(event.data.type); });</script></body></html>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
  const win = new BrowserWindow({ show: false, width: 900, height: 700, webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: true, backgroundThrottling: false } });
  let step = 'load'; const host = (code) => win.webContents.executeJavaScript(code).catch((error) => { throw new Error(step + ' (host): ' + error.message); });
  const output = { error: undefined };
  try {
    await win.loadURL('http://localhost:' + port + '/');
    await waitFor({ what: 'the frame to render', read: () => host('window.heard.includes("avb:render")'), until: (rendered) => rendered === true });
    const frameHandle = win.webContents.mainFrame.frames[0];
    output.ownProcess = frameHandle !== undefined && frameHandle.osProcessId !== win.webContents.mainFrame.osProcessId;
    const frame = (code) => frameHandle.executeJavaScript(code).catch((error) => { throw new Error(step + ' (frame): ' + error.message); });
    const offset = async () => { const before = await host('performance.timeOrigin + performance.now()'); const page = await frame('performance.timeOrigin + performance.now()'); const after = await host('performance.timeOrigin + performance.now()'); return page - (before + after) / 2; };
    const watch = (id) => frame('window.__gone_' + id + ' = undefined; new MutationObserver(() => { if (window.__gone_' + id + ' === undefined && !document.getElementById(' + JSON.stringify(id) + ')) window.__gone_' + id + ' = performance.timeOrigin + performance.now(); }).observe(document, { childList: true, subtree: true }); 0');
    const goneAfter = async (id, sentAt, skew) => { const outcome = await pollUntil({ what: '#' + id + ' to go', read: () => frame('window.__gone_' + id), until: (gone) => typeof gone === 'number', pollIntervalMs: 5, pollCountMax: 2000 }); return outcome.kind === 'reached' ? outcome.value - skew - sentAt : undefined; };
    // The frame counts the handovers it has been sent; the preload's listener has taken the port by the time the count moves, as both run in the one dispatch.
    await frame('window.__handovers = 0; window.addEventListener("message", (event) => { if (event.data && event.data.type === "avb:canvas-channel") window.__handovers += 1; }); 0');
    const handedOver = (count) => waitFor({ what: 'handover ' + count + ' to reach the frame', read: () => frame('window.__handovers'), until: (heard) => heard >= count });
    // The handover, as openCanvasChannel makes it.
    await host('(() => { const pair = new MessageChannel(); document.querySelector("iframe").contentWindow.postMessage({ type: "avb:canvas-channel" }, "*", [pair.port2]); window.fast = pair.port1; return 0; })()');
    await handedOver(1);
    // Through the port, the host busy right after sending.
    step = 'port'; await watch('p');
    let skew = await offset();
    let sentAt = await host('(() => { const at = performance.timeOrigin + performance.now(); window.fast.postMessage({ type: "avb:hide-pending", path: "0.1" }); const end = performance.now() + ' + BUSY_MS + '; while (performance.now() < end) {} return at; })()');
    output.portMs = await goneAfter('p', sentAt, skew);
    // Through window.postMessage, the same way, for the record.
    step = 'window'; await watch('q');
    skew = await offset();
    sentAt = await host('(() => { const at = performance.timeOrigin + performance.now(); document.querySelector("iframe").contentWindow.postMessage({ type: "avb:hide-pending", path: "0.2" }, "*"); const end = performance.now() + ' + BUSY_MS + '; while (performance.now() < end) {} return at; })()');
    output.windowMs = await goneAfter('q', sentAt, skew);
    step = 'replace';
    // A newer handover replaces the port: the old one is not listened to any more.
    await host('document.querySelector("iframe").contentWindow.postMessage({ type: "avb:insert-revert" }, "*")');
    const restoredRead = () => frame('!!document.getElementById("p") && !!document.getElementById("q")');
    output.restored = (await pollUntil({ what: 'the revert to bring both back', read: restoredRead, until: (both) => both === true })).value;
    await host('(() => { const pair = new MessageChannel(); document.querySelector("iframe").contentWindow.postMessage({ type: "avb:canvas-channel" }, "*", [pair.port2]); window.stale = window.fast; window.fast = pair.port1; return 0; })()');
    await handedOver(2);
    await host('window.stale.postMessage({ type: "avb:hide-pending", path: "0.1" }); 0');
    // Nothing is meant to happen: the paragraph must stay through a quiet span, not merely at one read.
    output.staleIgnored = await waitForSteady({ what: 'the paragraph to stay after the replaced port speaks', read: () => frame('!!document.getElementById("p")'), until: () => true }).then((present) => present === true);
    await host('window.fast.postMessage({ type: "avb:hide-pending", path: "0.1" }); 0');
    output.newerHeard = (await pollUntil({ what: 'the newer port to hide the paragraph', read: () => frame('!document.getElementById("p")'), until: (gone) => gone === true })).value;
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log(JSON.stringify(output));
  win.destroy(); server.close(); app.quit();
});
`;

(async () => {
  let electronPath;
  try {
    electronPath = require('electron');
  } catch {
    electronPath = undefined;
  }
  if (typeof electronPath !== 'string' || !fs.existsSync(repoPath('dist/electron/preload/preload.js'))) {
    console.log('canvas-channel-chromium: skipped  [needs the Electron binary and npm run build:preload]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/canvas-channel-chromium');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'page.html'), PAGE);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [probe], { encoding: 'utf8', timeout: 120_000, env: environment });
  const line = (run.stdout || '').split('\n').find((text) => text.trim().startsWith('{'));
  const failures = [];
  const check = (what, condition, detail) => {
    if (!condition) {
      failures.push(`  ${what}${detail === undefined ? '' : `\n    ${detail}`}`);
    }
  };
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 1500));
  } else {
    const output = JSON.parse(line);
    check('the probe ran to the end', output.error === undefined, output.error);
    check('the frame runs in a process of its own, as in the packaged app', output.ownProcess === true, JSON.stringify(output));
    check(
      `the port's delete shows while the sender is busy (under ${FAST_LANE_MS_MAX} ms)`,
      output.portMs !== undefined && output.portMs < FAST_LANE_MS_MAX,
      JSON.stringify(output),
    );
    check('a revert by window message brings both back', output.restored === true, JSON.stringify(output));
    check('a replaced port is not listened to', output.staleIgnored === true, JSON.stringify(output));
    check('the newer port is', output.newerHeard === true, JSON.stringify(output));
    console.log(`canvas-channel-chromium: port ${output.portMs?.toFixed(1)} ms, window message ${output.windowMs?.toFixed(1)} ms (sender busy ${BUSY_MS} ms)`);
  }
  if (failures.length > 0) {
    console.error(`canvas-channel-chromium: ${failures.length} checks failed\n${failures.join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('canvas-channel-chromium: passed');
  }
})();

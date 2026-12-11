// A canvas frame is stretched to its whole page, and viewport units still mean one screen of that breakpoint.
//
//   node test/electron/preload/canvasViewportUnitsChromium.test.js
//
// Goal: whatever way a page writes a viewport-height unit, the section it sizes stays one screen (or its fraction) tall
// after the frame has grown to the page, and the reported page height settles. Native CSS nesting matters most: a
// declaration inside `.hero { @media (...) { min-height: 100svh } }` has no selector of its own in the CSSOM, and
// leaving it live let the hero grow with the frame without end. The same goes for a <style> in the body and a shorthand
// holding `var()`. A page taller than 30,000px is shown whole. A script that sizes itself from the window cannot be
// rewritten, so there the frame must stop following (frameHeightLoop.ts).
//
// Method: a real Electron window (only a browser has layout and nested-declaration rules) serves a host page over
// localhost with a 1440px iframe running the built preload, one page at a time. The host does what the canvas does (CanvasView.tsx): it
// tells the frame the screen height once the page has loaded, then sizes the iframe to every height the page reports.
// The probe waits until the report holds still (test/helpers/waitFor.js, no fixed pauses) and reads each box.

const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { repoPath } = require('../../helpers/sources.js');

const SCREEN_PX = 900;
const WIDTH_PX = 1440;

// Each case: a class, its rules, and the height it must have at a 1440x900 screen.
const CASES = [
  { name: 'direct', css: '.direct { min-height: 100svh }', heightPx: SCREEN_PX },
  { name: 'nested-media', css: '.nested-media { display: flex; @media (width >= 1000px) { min-height: 100svh } }', heightPx: SCREEN_PX },
  { name: 'after-nested', css: '.after-nested { & span { color: red } height: 50vh }', heightPx: SCREEN_PX / 2 },
  {
    name: 'deep',
    css: '@layer base { .deep { @supports (display: grid) { @media (width >= 1000px) { height: 100dvh } } } }',
    heightPx: SCREEN_PX,
  },
  { name: 'block', css: '.block { height: 100lvb }', heightPx: SCREEN_PX },
  { name: 'smaller', css: '.smaller { height: 100vmin }', heightPx: SCREEN_PX },
  { name: 'larger', css: '.larger { height: 10vmax }', heightPx: WIDTH_PX / 10 },
  { name: 'inline', css: '', style: 'height: 100vh', heightPx: SCREEN_PX },
  { name: 'shorthand', css: '.shorthand { --gap: 10px; padding: var(--gap) 0 100vh }', heightPx: SCREEN_PX + 10 },
  { name: 'in-body', css: '', body: '.in-body { height: calc(100vh + 10px) }', heightPx: SCREEN_PX + 10 },
  { name: 'long', css: '.long { height: 80000px }', heightPx: 80_000 },
];
const CONTENT_PX = CASES.reduce((total, entry) => total + entry.heightPx, 0);

const FRAME_PAGE =
  '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}' +
  CASES.map((entry) => entry.css).join('\n') +
  '</style></head><body>' +
  CASES.map((entry) => `<div class="${entry.name}" id="${entry.name}"${entry.style ? ` style="${entry.style}"` : ''}></div>`).join('') +
  CASES.map((entry) => (entry.body ? `<style>${entry.body}</style>` : '')).join('') +
  '</body></html>';

// A section the page's own script keeps one window tall, above 500px of content: it grows with every resize.
const SCRIPT_PAGE =
  '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}</style></head><body><div id="screen"></div><div style="height:500px"></div>' +
  '<script>const fit = () => { document.getElementById("screen").style.height = innerHeight + "px"; }; addEventListener("resize", fit); fit();</script>' +
  '</body></html>';
// Where the frame may come to rest: a couple of screens, not thousands.
const SCRIPT_PAGE_PX_MAX = 500 + 3 * SCREEN_PX;

const HOST_PAGE =
  `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}iframe{border:0;display:block;width:${WIDTH_PX}px;height:${SCREEN_PX}px}</style></head><body>` +
  '<iframe id="frame"></iframe><script>window.reports = [];' +
  'const frame = document.getElementById("frame");' +
  'addEventListener("message", (event) => {' +
  '  if (!event.data || event.data.type !== "avb:page-height") { return; }' +
  '  window.reports.push(event.data.height);' +
  // A runaway frame stops being followed far past any right answer, so a failing run ends.
  '  frame.style.height = Math.min(event.data.height, 500000) + "px";' +
  '});' +
  `frame.addEventListener("load", () => frame.contentWindow.postMessage({ type: "avb:set-vh", px: ${SCREEN_PX} }, "*"));` +
  'frame.src = (location.hash === "#script" ? "/script.html" : "/frame.html") + "#avb-design";</script></body></html>';

const READ = `(() => {
  const page = document.getElementById('frame').contentWindow.document;
  const heights = {};
  for (const element of page.querySelectorAll('body > div')) { heights[element.id] = Math.round(element.getBoundingClientRect().height); }
  return { heights, reported: window.reports.at(-1) ?? null, frame: document.getElementById('frame').offsetHeight };
})()`;

(async () => {
  const electronPath = (() => {
    try {
      return require('electron');
    } catch {
      return undefined;
    }
  })();
  if (typeof electronPath !== 'string') {
    console.log('canvas-viewport-units-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const preload = repoPath('dist/electron/preload/preload.js');
  const server = http.createServer((request, response) => {
    const url = new URL(request.url || '/', 'http://127.0.0.1');
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end({ '/frame.html': FRAME_PAGE, '/script.html': SCRIPT_PAGE }[url.pathname] ?? HOST_PAGE);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;

  const probeDirectory = repoPath('node_modules/.stacki-test/canvas-viewport-units-chromium');
  fs.mkdirSync(probeDirectory, { recursive: true });
  const probe = path.join(probeDirectory, 'probe.js');
  fs.writeFileSync(
    probe,
    `const { app, BrowserWindow, ipcMain } = require('electron');
     app.disableHardwareAcceleration();
     app.setPath('userData', ${JSON.stringify(path.join(probeDirectory, 'user-data'))});
     // The preload's top frame asks main for the boot seed synchronously (electron/boot/bootChannels.ts).
     ipcMain.on('boot:read', (event) => {
       event.returnValue = undefined;
     });
     app.on('window-all-closed', () => app.quit());
     const { waitFor, waitForSteady } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
     app.whenReady().then(async () => {
       const win = new BrowserWindow({
         show: false, width: 1500, height: 900,
         webPreferences: { preload: ${JSON.stringify(preload)}, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: true, backgroundThrottling: false },
       });
       const read = () => win.webContents.executeJavaScript(${JSON.stringify(READ)});
       await win.loadURL('http://127.0.0.1:${port}/host.html');
       await waitFor({ what: 'the frame reports its height', read, until: (state) => state.reported !== null });
       const units = await waitForSteady({ what: 'the reported height holds still', read, until: (current) => current.reported !== null });
       await win.loadURL('http://127.0.0.1:${port}/host.html?script#script');
       const script = await waitForSteady({
         what: 'the frame stops following the script',
         read,
         until: (current) => current.reported !== null && current.reported <= ${SCRIPT_PAGE_PX_MAX} && current.frame === current.reported,
       });
       console.log(JSON.stringify({ units, script }));
       app.quit();
     });`,
  );

  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  // Asynchronous, so this process keeps serving the pages the probe loads.
  const run = await new Promise((resolve) => {
    const child = spawn(electronPath, [probe, '--use-mock-keychain'], { env: environment });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    // Only a ceiling for a hung probe: the checks take as long as the machine needs.
    const timer = setTimeout(() => child.kill(), 180000);
    child.on('exit', () => {
      clearTimeout(timer);
      resolve({ stdout, stderr });
    });
  });
  server.close();

  const line = run.stdout.split('\n').find((text) => text.trim().startsWith('{'));
  if (!line) {
    console.error(`canvas-viewport-units-chromium: the browser probe did not run\n${(run.stderr || run.stdout).slice(0, 3000)}`);
    process.exit(1);
  }
  const { units: state, script } = JSON.parse(line);
  const failures = CASES.filter((entry) => state.heights[entry.name] !== entry.heightPx).map(
    (entry) => `  .${entry.name} is ${state.heights[entry.name]}px tall, expected ${entry.heightPx}px`,
  );
  if (state.reported !== CONTENT_PX) {
    failures.push(`  the page reports ${state.reported}px, expected ${CONTENT_PX}px`);
  }
  if (state.frame !== CONTENT_PX) {
    failures.push(`  the frame is ${state.frame}px, expected the whole page, ${CONTENT_PX}px`);
  }
  if (!(script.frame <= SCRIPT_PAGE_PX_MAX)) {
    failures.push(`  a script sized from the window left the frame at ${script.frame}px, expected at most ${SCRIPT_PAGE_PX_MAX}px`);
  }
  if (failures.length) {
    console.error(`canvas-viewport-units-chromium: failed\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`canvas-viewport-units-chromium: ${CASES.length + 3} passed  [a stretched frame keeps viewport units to one screen]`);
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});

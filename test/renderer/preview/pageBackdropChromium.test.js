// Goal: a page on the canvas and in interactive preview has the canvas a browser window gives it. A page with no
// background is white, not the app's dark canvas; one that paints its own background, or asks for the browser's dark
// canvas, looks as it did; and white never shows on a dark page, neither while it loads, nor when one page replaces
// another, nor at the frame's edge in a fast resize.
//
//   node test/renderer/preview/pageBackdropChromium.test.js
//
// Method: real Chromium (the Electron binary), because only it says what an iframe paints. The real SizedFrame,
// PreviewFrame and PreviewModeFrame with the real styles.css draw pages from another site (localhost in a 127.0.0.1
// host), so a frame is another process as in the app, with the built preload in it. The window renders offscreen: every
// frame it paints is handed over, so a flash of one frame is seen, not guessed from a screenshot. Colors are read from
// those pictures at a point no page writes on. Every wait is for a color on screen, never a pause.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const DARK = '#103050';
const COLORS = { white: [255, 255, 255], app: [25, 25, 25], page: [16, 48, 80], browserDark: [18, 18, 18] };
// Loads of each dark page: a flash is a race between two processes, so one load proves little.
const DARK_LOADS = 6;
// How late the page's messages are in the late case: well past the load event, and short of SLOW_SHEET_MS, so what a page
// says while its sheet is on its way is still heard before it loads.
const LATE_MS = 80;
const RESIZE_STEPS = 60;

// A slow sheet, so the page is parsed (and announced) before its background is known.
const SLOW_SHEET_MS = 120;
const STYLES = {
  none: '',
  body: `body{background:${DARK}}`,
  html: `html{background:${DARK}}`,
  gradient: `body{background:linear-gradient(${DARK},${DARK})}`,
  half: 'body{background:rgba(0,0,0,0.5)}',
  schemeDark: ':root{color-scheme:dark}',
  schemeBoth: ':root{color-scheme:light dark}',
  toggled: `body.dark{background:${DARK}}`,
  // Its layout is slow, so a fast resize leaves its new edge unpainted.
  busy: `body{background:${DARK}}`,
};
const page = (name) => {
  if (name === 'linked') {
    return '<!doctype html><title>Page</title><link rel="stylesheet" href="/slow.css"><p>Text</p>';
  }
  const head = name === 'schemeMeta' ? '<meta name="color-scheme" content="dark">' : `<style>${STYLES[name]}</style>`;
  const script = name === 'busy' ? '<script>addEventListener("resize",()=>{const end=performance.now()+120;while(performance.now()<end);})</script>' : '';
  return `<!doctype html><html><head><title>Page</title>${head}</head><body class="${name === 'toggled' ? 'dark' : ''}"><p>Text</p>${script}</body></html>`;
};

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { PreviewModeStage, SizedFrame } from ${JSON.stringify(repoPath('src/features/preview/SizedFrame.tsx'))};
import { PreviewFrame } from ${JSON.stringify(repoPath('src/features/preview/PreviewFrame.tsx'))};
import { PreviewModeFrame } from ${JSON.stringify(repoPath('src/app/shell/PreviewModeFrame.tsx'))};
import { usePreviewSizing, usePreviewDimensions } from ${JSON.stringify(repoPath('src/features/preview/usePreviewSizing.ts'))};
import { BREAKPOINT_DEFAULTS } from ${JSON.stringify(repoPath('shared/properties/projectBreakpoints.ts'))};

function Shown({ mode, device, url }) {
  const sizing = usePreviewSizing(device, usePreviewDimensions(), BREAKPOINT_DEFAULTS, { deviceShortcuts: false, desktopFramePx: 1440 }, () => {});
  if (mode === 'preview') {
    return <PreviewModeStage sizing={sizing}><PreviewModeFrame reloads={0} source={url} title="Preview" frameRef={null} /></PreviewModeStage>;
  }
  return (
    <div className="preview-frame-wrap" ref={sizing.wrapRef} style={{ position: 'absolute', inset: 0 }}>
      <SizedFrame sizing={sizing}><PreviewFrame url={url} refreshKey={0} title="Page" onLoad={() => {}} /></SizedFrame>
    </div>
  );
}
function Harness() {
  const [shown, setShown] = useState(undefined);
  window.show = (next) => flushSync(() => setShown(next));
  return shown === undefined ? null : <Shown {...shown} key={shown.view} />;
}
createRoot(document.getElementById('root')).render(<Harness />);
`;
// What a page says and the frame's load event reach the app by two ways, in either order. Heard first in the host, each
// message is handed on late while `window.lateMs` is set, so the order that a busy computer gives now and then is certain.
const LATE_MESSAGES = `window.lateMs = 0;
window.addEventListener('message', (event) => {
  if (window.lateMs === 0 || !event.isTrusted) { return; }
  event.stopImmediatePropagation();
  setTimeout(() => window.dispatchEvent(new MessageEvent('message', { data: event.data, origin: event.origin, source: event.source })), window.lateMs);
}, true);
// Every backdrop a frame is given, however short: white behind a page shows only until its first picture is in.
window.marks = [];
new MutationObserver((changes) => window.marks.push(...changes.map((change) => change.target.dataset.pageBackdrop)))
  .observe(document, { subtree: true, attributes: true, attributeFilter: ['data-page-backdrop'] });`;
const HOST = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"></head><body><div id="root" style="position:absolute;inset:0;background:var(--bg)"></div><script>${LATE_MESSAGES}</script><script src="/harness.js"></script></body></html>`;

const PROBE = ({ directory, port }) => `
const { app, BrowserWindow, ipcMain, nativeTheme } = require('electron');
const { waitFor, pollUntil } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
app.setPath('userData', ${JSON.stringify(path.join(directory, 'user-data'))});
ipcMain.on('boot:read', (event) => { event.returnValue = undefined; });
app.on('window-all-closed', () => {});
const COLORS = ${JSON.stringify(COLORS)};
const near = (color, name) => color.every((part, index) => Math.abs(part - COLORS[name][index]) <= 3);
const nameOf = (color) => Object.keys(COLORS).filter((name) => near(color, name))[0] ?? color.join(',');
let last; let seen = []; let whiteEdge = 0;
const pixel = (image, size, x, y) => { const at = 4 * (Math.floor(y * size.height) * size.width + Math.floor(x * size.width)); return [image[at + 2], image[at + 1], image[at]]; };
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 900, height: 600, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false, preload: ${JSON.stringify(repoPath('dist/electron/preload/preload.js'))}, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: true } });
  win.webContents.setFrameRate(60);
  win.webContents.on('paint', (_event, _dirty, picture) => {
    const image = picture.toBitmap(); const size = picture.getSize();
    last = nameOf(pixel(image, size, 0.5, 0.8));
    if (seen[seen.length - 1] !== last) { seen.push(last); }
    for (let step = 0; step < 200; step += 1) { if (near(pixel(image, size, step / 200, 0.8), 'white')) { whiteEdge += 1; break; } }
  });
  const host = (code) => win.webContents.executeJavaScript(code);
  const frames = (count) => host('new Promise((resolve) => { let left = ' + count + '; const tick = () => { left -= 1; if (left > 0) { requestAnimationFrame(tick); } else { resolve(); } }; tick(); })');
  const output = { colors: {}, flashes: {}, marks: {}, error: undefined };
  let view = 0;
  const show = (name, options) => { view += options.keep ? 0 : 1; return host('window.show(' + JSON.stringify({ view, mode: options.mode, device: options.device, url: 'http://localhost:${port}/' + name + '?' + Math.random() }) + ')'); };
  // The page's color once it stays put: the wanted one, or what is there when the wait ends.
  const settles = async (wanted) => { await pollUntil({ what: wanted, read: () => last, until: (color) => color === wanted, pollCountMax: 60 }); await frames(10); return last; };
  try {
    nativeTheme.themeSource = 'light';
    await win.loadURL('http://127.0.0.1:${port}/host.html');
    await waitFor({ what: 'the harness', read: () => host('typeof window.show'), until: (kind) => kind === 'function' });
    const read = async (label, name, options, wanted) => { await show(name, options); output.colors[label] = { wanted, got: await settles(wanted) }; };
    for (const [mode, device] of [['canvas', 'canvas'], ['canvas', 'phone'], ['preview', 'canvas'], ['preview', 'phone']]) {
      const where = mode + ' ' + (device === 'phone' ? 'phone' : 'full') + ': ';
      const options = { mode, device };
      await read(where + 'no background', 'none', options, 'white');
      await read(where + 'body background', 'body', options, 'page');
      await read(where + 'html background', 'html', options, 'page');
      await read(where + 'gradient', 'gradient', options, 'page');
      await read(where + 'see-through background', 'half', options, '127,127,127');
      await read(where + 'color-scheme dark', 'schemeDark', options, 'browserDark');
      await read(where + 'color-scheme meta dark', 'schemeMeta', options, 'browserDark');
      await read(where + 'light dark, light system', 'schemeBoth', options, 'white');
    }
    const canvas = { mode: 'canvas', device: 'canvas' };
    nativeTheme.themeSource = 'dark';
    await read('light dark, dark system', 'schemeBoth', canvas, 'browserDark');
    await read('no background, dark system', 'none', canvas, 'white');
    nativeTheme.themeSource = 'light';
    // A theme switched off in the page takes its background with it.
    await read('themed page', 'toggled', canvas, 'page');
    const themed = win.webContents.mainFrame.framesInSubtree.find((frame) => frame.url.includes('/toggled'));
    await themed.executeJavaScript('document.body.classList.remove("dark")');
    output.colors['theme switched off'] = { wanted: 'white', got: await settles('white') };

    // A dark page opened, on its own and over the one before it.
    for (const name of ['body', 'linked', 'gradient', 'schemeDark']) {
      const wanted = name === 'schemeDark' ? 'browserDark' : 'page';
      for (const mode of ['canvas', 'preview']) {
        for (const keep of [false, true]) {
          const flashes = [];
          for (let load = 0; load < ${DARK_LOADS}; load += 1) {
            if (!keep) { await host('window.show(undefined)'); await settles('app'); }
            seen = [];
            await show(name, { mode, device: 'canvas', keep });
            await waitFor({ what: name + ' loaded', read: () => host('[...document.querySelectorAll("iframe")].every((frame) => ["covered", "white"].includes(frame.dataset.pageBackdrop)) && document.querySelectorAll("iframe").length === 1'), until: (done) => done === true });
            await settles(wanted);
            flashes.push(...seen.filter((color) => color !== wanted && color !== 'app' && color !== 'browserDark'));
          }
          output.flashes[name + ' ' + mode + (keep ? ' switched to' : ' opened')] = flashes;
        }
      }
    }
    // The same dark page when the app hears its load event before what it says of itself.
    await host('window.lateMs = ${LATE_MS}');
    for (const mode of ['canvas', 'preview']) {
      for (const keep of [false, true]) {
        if (!keep) { await host('window.show(undefined)'); await settles('app'); }
        seen = []; await host('window.marks = []');
        await show('linked', { mode, device: 'canvas', keep });
        await waitFor({ what: 'linked heard late', read: () => host('[...document.querySelectorAll("iframe")].every((frame) => frame.dataset.pageBackdrop === "covered") && document.querySelectorAll("iframe").length === 1'), until: (done) => done === true });
        await settles('page');
        output.marks[mode + (keep ? ' switched to' : ' opened')] = await host('window.marks');
        output.flashes['linked ' + mode + (keep ? ' switched to' : ' opened') + ', heard late'] = seen.filter((color) => color !== 'page' && color !== 'app');
      }
    }
    await host('window.lateMs = 0');
    // The frame's width moved every animation frame, faster than the page can lay itself out.
    await show('busy', { mode: 'canvas', device: 'phone' });
    await settles('page');
    whiteEdge = 0;
    await host('new Promise((resolve) => { const sized = document.querySelector(".frame-sized"); let step = 0; const tick = () => { step += 1; sized.style.width = (300 + 500 * Math.abs(Math.sin(step / 6))) + "px"; if (step < ${RESIZE_STEPS}) { requestAnimationFrame(tick); } else { resolve(); } }; tick(); })');
    await settles('page');
    output.whiteEdge = whiteEdge;
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log(JSON.stringify(output));
  win.destroy(); app.quit();
});
`;

function check(output) {
  const failures = [];
  if (output.error !== undefined) {
    failures.push(`the probe ran to the end\n    ${output.error}`);
  }
  for (const [label, { wanted, got }] of Object.entries(output.colors)) {
    if (got !== wanted) {
      failures.push(`${label}: paints ${wanted} (${got})`);
    }
  }
  for (const [label, flashes] of Object.entries(output.flashes)) {
    if (flashes.length > 0) {
      failures.push(`${label}: no other color flashes (${flashes.join(' ')})`);
    }
  }
  for (const [label, marks] of Object.entries(output.marks)) {
    if (marks.includes('white')) {
      failures.push(`linked ${label}, heard late: never given a white backdrop (${marks.join(' ')})`);
    }
  }
  if (output.whiteEdge !== 0) {
    failures.push(`resize: no white at a dark page's edge (${output.whiteEdge} painted frames)`);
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
    console.log('page-backdrop-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/page-backdrop-chromium');
  fs.mkdirSync(directory, { recursive: true });
  buildSync({
    stdin: { contents: HARNESS, resolveDir: repoPath('.'), loader: 'tsx', sourcefile: 'harness.tsx' },
    bundle: true,
    outfile: path.join(directory, 'harness.js'),
    platform: 'browser',
    format: 'iife',
    logLevel: 'silent',
    loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'file', '.png': 'file' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const server = http.createServer((request, response) => {
    const name = new URL(request.url ?? '/', 'http://127.0.0.1').pathname.slice(1);
    const send = (type, body) => {
      response.writeHead(200, { 'content-type': type });
      response.end(body);
    };
    if (name === 'slow.css') {
      setTimeout(() => send('text/css', STYLES.body), SLOW_SHEET_MS);
    } else if (name === 'host.html') {
      send('text/html', HOST);
    } else if (name === 'harness.js' || name === 'harness.css') {
      send(name.endsWith('.js') ? 'text/javascript' : 'text/css', fs.readFileSync(path.join(directory, name)));
    } else if (name in STYLES || name === 'linked' || name === 'schemeMeta') {
      send('text/html', page(name));
    } else {
      response.writeHead(404);
      response.end();
    }
  });
  await new Promise((resolve) => server.listen(0, resolve));
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE({ directory, port: server.address().port }));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  // Asynchronous, so this process keeps serving the pages.
  const run = await new Promise((resolve) => {
    const child = spawn(electronPath, [probe, '--use-mock-keychain'], { env: environment });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    // Only a ceiling for a hung probe.
    const timer = setTimeout(() => child.kill(), 180_000);
    child.on('exit', () => {
      clearTimeout(timer);
      resolve({ stdout, stderr });
    });
  });
  server.close();
  const line = run.stdout.split('\n').find((text) => text.startsWith('{"colors"'));
  const failures = line === undefined ? [`the browser probe ran\n    ${(run.stderr || run.stdout).slice(0, 1500)}`] : check(JSON.parse(line));
  if (failures.length > 0) {
    console.error(`page-backdrop-chromium: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log('page-backdrop-chromium: passed');
  }
})();

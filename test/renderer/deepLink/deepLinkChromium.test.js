// Goal: what a `stacki://` link puts on screen, drawn by real Chromium with the app's stylesheet. The confirmation
// dialog names the project, the real host and the folder it will be downloaded to; Cancel has the focus and Open is the
// blue primary button; Cancel answers Cancel and nothing else; Open on a project the person has says "Open the project
// you already have" and routes the folder's answer as a dropped folder's; a notice is one toast; the Git panel's
// "Copy open link" item copies the link main gives. Screenshots of the dialog and the menu are written for review.
//
//   node test/renderer/deepLink/deepLinkChromium.test.js        (STACKI_DEEP_LINK_SHOTS=<folder> keeps the screenshots there)
//
// Method: run under the Electron binary (with a mock keychain, a temporary user-data folder and a hidden window that
// is closed at the end). A harness bundles the real DeepLinkHost, DeepLinkDialog, PanelHeader and CopyOpenLinkMenu
// over a fake preload bridge that records every call (no main process, no project, no network, nothing registered
// with the system). Waits are for a condition, polled and bounded (test/helpers/waitFor.js).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');
const { hostsIn } = require('../../helpers/urlHosts.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const ID_ONE = '1'.repeat(32);
const ID_TWO = '2'.repeat(32);

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DeepLinkHost } from ${JSON.stringify(repoPath('src/features/deepLink/DeepLinkHost.tsx'))};
import { CopyOpenLinkMenu } from ${JSON.stringify(repoPath('src/features/deepLink/CopyOpenLinkMenu.tsx'))};
import { PanelHeader } from ${JSON.stringify(repoPath('src/ui/PanelHeader.tsx'))};

window.answers = [];
window.routed = [];
window.toasts = [];
window.linkRequests = [];
window.copied = undefined;
window.push = undefined;
Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.copied = text; } } });
window.avb = {
  takeDeepLinks: async () => [{ kind: 'offer', offer: {
    kind: 'download', id: ${JSON.stringify(ID_ONE)}, projectName: 'fernlow', host: 'github.com', repositoryPath: 'owner/fernlow',
    branch: 'redesign', subfolder: 'apps/site', destination: '/Users/me/Documents/Stacki/fernlow',
  } }],
  onDeepLink: (callback) => { window.push = callback; return () => {}; },
  answerDeepLink: async (payload) => {
    window.answers.push(payload);
    if (payload.answer === 'cancel') { return { kind: 'canceled' }; }
    return { kind: 'opened', choice: { kind: 'astro', projectPath: '/Users/me/Sites/fernlow' }, page: { kind: 'route', route: '/about' } };
  },
  projectOpenLink: async (payload) => {
    window.linkRequests.push(payload);
    return { kind: 'link', link: 'stacki://open?repo=https%3A%2F%2Fgithub.com%2Fowner%2Ffernlow.git&branch=main&page=%2Fabout' };
  },
};
window.mount = () => {
  createRoot(document.getElementById('host')).render(
    React.createElement(React.Fragment, undefined,
      React.createElement('div', { className: 'panel-section', id: 'panel' },
        React.createElement(PanelHeader, {
          title: 'Git',
          actions: React.createElement(CopyOpenLinkMenu, {
            page: { name: 'about.astro', route: '/about' },
            showToast: (message, kind) => window.toasts.push({ message, kind }),
          }),
        }),
      ),
      React.createElement(DeepLinkHost, {
        route: (choice) => window.routed.push(choice),
        showToast: (message, kind) => window.toasts.push({ message, kind }),
      }),
    ),
  );
};
`;

const STEPS = `
window.steps = (() => {
  const dialog = () => document.querySelector('.deep-link-dialog');
  const buttons = () => [...(dialog()?.querySelectorAll('.modal-footer button') ?? [])];
  const describe = () => {
    const [cancel, open] = buttons();
    return {
      title: dialog()?.querySelector('.modal-header')?.textContent ?? '',
      body: dialog()?.querySelector('.confirm-body')?.textContent ?? '',
      focused: document.activeElement === cancel,
      cancelText: cancel?.textContent ?? '',
      openText: open?.textContent ?? '',
      openPrimary: open?.classList.contains('primary') ?? false,
      openBackground: open === undefined ? '' : getComputedStyle(open).backgroundColor,
      factsBorder: (() => { const row = dialog()?.querySelector('.deep-link-facts > div'); return row ? getComputedStyle(row).borderTopWidth : 'none'; })(),
      hasTip: dialog()?.querySelector('.settings-info') !== null,
    };
  };
  return {
    async first() {
      await window.until(() => dialog() !== null && buttons().length === 2);
      // The dialog moves the focus to Cancel a frame after it opens; wait for it, bounded.
      await window.until(() => document.activeElement === buttons()[0], 120);
      return describe();
    },
    async cancel() {
      buttons()[0].click();
      await window.until(() => window.answers.length === 1);
      await window.until(() => dialog() === null);
      return { answers: window.answers.slice(), routed: window.routed.slice(), dialogGone: dialog() === null };
    },
    async second() {
      window.push({ kind: 'offer', offer: { kind: 'existing', id: ${JSON.stringify(ID_TWO)}, projectName: 'fernlow', host: 'github.com', repositoryPath: 'owner/fernlow', projectPath: '/Users/me/Sites/fernlow' } });
      await window.until(() => dialog() !== null && buttons().length === 2);
      const seen = describe();
      buttons()[1].click();
      await window.until(() => window.routed.length === 1);
      window.push({ kind: 'notice', notice: { kind: 'unknownHost', host: 'git.example.com' } });
      await window.until(() => window.toasts.length === 1);
      let landing;
      try { landing = sessionStorage.getItem('stacki.deepLink.landingPage'); } catch { landing = 'unreadable'; }
      return { seen, answers: window.answers.slice(), routed: window.routed.slice(), toasts: window.toasts.slice(), landing };
    },
    async menu() {
      document.querySelector('.deep-link-menu').click();
      await window.until(() => [...document.querySelectorAll('button, [role=menuitem]')].some((node) => node.textContent === 'Copy open link'));
      return true;
    },
    async copy() {
      const item = [...document.querySelectorAll('button, [role=menuitem]')].find((node) => node.textContent === 'Copy open link');
      item.click();
      await window.until(() => window.copied !== undefined);
      return { copied: window.copied, requests: window.linkRequests.slice(), toasts: window.toasts.slice(1) };
    },
  };
})();
window.until = (condition, framesMax = 600) =>
  new Promise((resolve) => {
    let frames = 0;
    const tick = () => {
      let value;
      try { value = condition(); } catch { value = undefined; }
      if (value) { resolve(value); return; }
      frames += 1;
      if (frames > framesMax) { resolve(false); return; }
      requestAnimationFrame(tick);
    };
    tick();
  });
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:#161616;height:100%}#panel{position:absolute;left:24px;top:24px;width:280px;background:var(--bg-panel)}</style></head>' +
  '<body><div id="host"></div><script src="/harness.js"></script><script src="/steps.js"></script></body></html>';

const PROBE = (directory, shots) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
const { MOTION_SETTLED_EXPRESSION, pollUntil } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
const DIRECTORY = ${JSON.stringify(directory)};
const SHOTS = ${JSON.stringify(shots)};
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const server = http.createServer((request, response) => {
    const name = request.url.split('?')[0] === '/' ? 'host.html' : request.url.split('?')[0].slice(1);
    const file = path.join(DIRECTORY, name);
    if (!file.startsWith(DIRECTORY) || !fs.existsSync(file)) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    response.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const win = new BrowserWindow({ show: false, width: 760, height: 520, backgroundColor: '#161616', webPreferences: { contextIsolation: false, backgroundThrottling: false } });
  const host = (code) => win.webContents.executeJavaScript(code);
  const settled = () => pollUntil({ what: 'motion settled', read: () => host(MOTION_SETTLED_EXPRESSION), until: (done) => done === true });
  const shoot = async (name) => {
    await settled();
    fs.mkdirSync(SHOTS, { recursive: true });
    fs.writeFileSync(path.join(SHOTS, name + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
  };
  const output = { report: {}, error: undefined };
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    await host('window.mount()');
    output.report.first = await host('window.steps.first()');
    await shoot('deep-link-dialog');
    output.report.cancel = await host('window.steps.cancel()');
    output.report.second = await host('window.steps.second()');
    await settled();
    output.report.menu = await host('window.steps.menu()');
    await shoot('copy-open-link-menu');
    output.report.copy = await host('window.steps.copy()');
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win.destroy(); server.close(); app.quit();
});
`;

function check(report) {
  const failures = [];
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(detail === undefined ? name : `${name} (${JSON.stringify(detail)})`);
    }
  };
  const first = report.first;
  expect('the dialog names the project and the real host', first.title.startsWith('Open fernlow from github.com/owner/fernlow?'), first.title);
  expect(
    'the dialog says where the project will be downloaded',
    first.body.includes('Stacki will download this project to /Users/me/Documents/Stacki/fernlow and open it.'),
    first.body,
  );
  expect('the branch and site folder are shown', first.body.includes('redesign') && first.body.includes('apps/site'), first.body);
  expect('Cancel has the focus', first.focused === true);
  expect('the buttons say Cancel and Open', first.cancelText === 'Cancel' && first.openText === 'Open', first);
  expect('Open is the primary button', first.openPrimary === true);
  const [red, green, blue] = (first.openBackground.match(/\d+/g) ?? []).map(Number);
  expect('Open is blue', blue > red + 40 && blue > green, first.openBackground);
  expect('the facts are fills, not borders', first.factsBorder === '0px', first.factsBorder);
  expect('the trust explanation is a tooltip', first.hasTip === true);
  expect(
    'Cancel answers cancel for that offer and nothing else',
    JSON.stringify(report.cancel.answers) === JSON.stringify([{ id: ID_ONE, answer: 'cancel' }]),
    report.cancel,
  );
  expect('Cancel opens nothing', report.cancel.routed.length === 0);
  const second = report.second;
  expect('a project the person has is offered without a download', second.seen.openText === 'Open the project you already have', second.seen);
  expect('Open answers open for the new offer', second.answers[1]?.id === ID_TWO && second.answers[1]?.answer === 'open', second.answers);
  expect('the folder answer is routed as a dropped folder is', second.routed[0]?.projectPath === '/Users/me/Sites/fernlow', second.routed);
  expect(
    'the page to land on is kept for that project',
    second.landing === JSON.stringify({ projectPath: '/Users/me/Sites/fernlow', page: '/about' }),
    second.landing,
  );
  expect(
    'a notice is one error toast naming the host',
    second.toasts.length === 1 && second.toasts[0].kind === 'error' && hostsIn(second.toasts[0].message).some((host) => host === 'git.example.com'),
    second.toasts,
  );
  expect('the Git panel menu lists Copy open link', report.menu === true);
  expect('the link main gave is copied', report.copy.copied?.startsWith('stacki://open?repo='), report.copy);
  expect('the page on screen is asked for', report.copy.requests[0]?.page === '/about', report.copy.requests);
  expect(
    'copying says so',
    report.copy.toasts.some((toast) => toast.kind === 'success' && toast.message === 'Open link copied'),
    report.copy.toasts,
  );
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
    console.log('deep-link-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/deep-link-chromium');
  const shots = process.env.STACKI_DEEP_LINK_SHOTS || path.join(directory, 'shots');
  removeFolder(directory);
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
  fs.writeFileSync(path.join(directory, 'steps.js'), STEPS);
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory, shots));
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-deep-link-chromium-'));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [probe, '--use-mock-keychain', `--user-data-dir=${userData}`], {
    encoding: 'utf8',
    timeout: 120_000,
    env: environment,
    maxBuffer: 64 * 1024 * 1024,
  });
  removeFolder(userData);
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  const failures = [];
  if (line === undefined) {
    failures.push(`the browser probe ran\n    ${(run.stderr || run.stdout || '').slice(0, 1500)}`);
  } else {
    const output = JSON.parse(line.slice('RESULT '.length));
    if (output.error !== undefined) {
      failures.push(`the probe ran to the end\n    ${output.error}`);
    } else {
      failures.push(...check(output.report));
    }
  }
  if (failures.length > 0) {
    console.error(`deep-link-chromium: ${failures.length} checks failed\n  ${failures.slice(0, 40).join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`deep-link-chromium: passed  [screenshots in ${shots}]`);
  }
})();

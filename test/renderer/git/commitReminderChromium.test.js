// Goal: the reminder to commit stays whole in the Git panel at every width the left panel can take (260px to 600px),
// in every language and for every time it can show: its line never reaches past the panel's edge, the panel never
// scrolls sideways, the sentence wraps under itself and never under its dot, it takes at most two lines, and the
// interval's clock stays at the end of the "Commit to" heading, centred on it, whatever the branch name's length.
//
//   node test/renderer/git/commitReminderChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out grids, wrapping and scroll widths. A harness
// bundles the real GitChipView and styles.css into the History panel's own markup (`.panel.left` > `.panel-section` >
// `.panel-body.history-body`, as src/features/history/HistoryPanel.tsx draws it) at the width under test, inside the
// real LocaleProvider, with a reminder that is due. Each of the 18 languages is drawn at 260, 340 and 600px with the
// longest times it can word (59 minutes, then 1, 23 and 9999 hours) under a short and a long branch name. The probe
// counts the sentence's lines from its text's line boxes and reads every box against the panel's. Every wait is for a
// condition (the document language the provider sets once a catalog arrives), polled once per animation frame and
// bounded. Screenshots of the narrowest drawing per language are written to
// node_modules/.stacki-test/commit-reminder-chromium/.
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { runElectronProbe } = require('../../helpers/electronProbe.js');
const { repoPath } = require('../../helpers/sources.js');

const WIDTHS_PX = [260, 340, 600];
const LOCALES = ['en', 'es', 'fr', 'de', 'pt-BR', 'it', 'nl', 'pl', 'tr', 'ru', 'id', 'hi', 'ar', 'he', 'ja', 'ko', 'zh-CN', 'zh-TW'];
const MINUTE_MS = 60_000;
const DURATIONS_MS = [59 * MINUTE_MS, 60 * MINUTE_MS, 23 * 60 * MINUTE_MS, 9999 * 60 * MINUTE_MS];
const BRANCHES = ['main', 'feature/a-branch-name-long-enough-to-wrap-the-heading'];
const LINES_MAX = 2;
const PANE_HEIGHT_PX = 400;
// Sub-pixel layout rounds; an element this far past an edge is not overflowing.
const EDGE_TOLERANCE_PX = 0.5;
// The clock is centred on the heading when the two centres are this close.
const CENTRE_TOLERANCE_PX = 1.5;

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import { LocaleProvider } from ${JSON.stringify(repoPath('src/lib/i18n/LocaleProvider.tsx'))};
import GitChipView from ${JSON.stringify(repoPath('src/features/git/GitChipView.tsx'))};
import { useCommitType } from ${JSON.stringify(repoPath('src/features/git/CommitTypePicker.tsx'))};

const noop = () => {};
function Harness({ branch, durationMs }) {
  const commitType = useCommitType({ path: '/fixture', name: 'fixture' });
  const info = { isRepo: true, branch, branches: [branch], parked: [], head: 'a'.repeat(40), dirty: true, ahead: 0, trunk: branch };
  return React.createElement(GitChipView, {
    changes: { projectPath: '/fixture', info: { dirty: false }, showToast: noop },
    info, busy: undefined, error: undefined, commitMessage: '', commitType, commitSubject: undefined, newBranch: '',
    picking: false, picked: undefined, changed: [], onDismissError: noop, onSwitch: noop, onMerge: noop, onDelete: noop,
    onNewBranch: noop, onCreateBranch: noop, onCommitMessage: noop, onRefreshFiles: noop, onTogglePicking: noop, onPick: noop,
    onCommit: noop, onPull: noop, incoming: { kind: 'ready', commits: 0 }, pullAccess: 'allowed', pullShortcut: undefined,
    reminder: { setting: 60, state: { kind: 'due', sinceMs: 0 }, nowMs: durationMs, choose: noop },
  });
}
window.mount = (locale, widthPx, branch, durationMs) => {
  window.root?.unmount();
  document.documentElement.lang = '';
  const host = document.getElementById('host');
  host.innerHTML = '<div class="panel left" style="width:' + widthPx + 'px;height:${PANE_HEIGHT_PX}px"><div class="panel-section grow"><div id="body" class="panel-body history-body"></div></div></div>';
  window.root = createRoot(document.getElementById('body'));
  window.root.render(React.createElement(LocaleProvider, { languageTags: [locale] }, React.createElement(Harness, { branch, durationMs })));
};
`;

// Page-side checks: everything is read from layout, nothing is clicked.
const STEPS = `
window.steps = (() => {
  const until = (condition) => new Promise((resolve) => {
    let frames = 0;
    const frame = () => {
      let value;
      try { value = condition(); } catch { value = undefined; }
      if (value) { resolve(true); return; }
      frames += 1;
      if (frames > 600) { resolve(false); return; }
      requestAnimationFrame(frame);
    };
    frame();
  });
  const box = (element) => element.getBoundingClientRect();
  return {
    ready: (locale) => until(() => document.documentElement.lang === locale && document.querySelector('.git-commit-reminder') !== null),
    measure: () => {
      const panel = document.querySelector('.panel.left');
      const body = document.querySelector('.panel-body');
      const note = document.querySelector('.git-commit-reminder');
      const heading = document.querySelector('.git-commit-heading');
      const title = heading.querySelector('.git-commit-destination');
      const clock = heading.querySelector('.git-commit-reminder-interval');
      const range = document.createRange();
      range.selectNodeContents(note);
      // One rectangle per line box of the sentence (a line can hold several runs, so tops are what count).
      const lineRects = [...range.getClientRects()].filter((rect) => rect.width > 0);
      const lines = new Set(lineRects.map((rect) => Math.round(rect.top))).size;
      const rtl = getComputedStyle(note).direction === 'rtl';
      // The dot's column is 6px and its gap 6px: the text starts past both, on every line.
      const textStart = rtl ? box(note).right - 12 : box(note).left + 12;
      const underDot = lineRects.filter((rect) => (rtl ? rect.right > textStart + ${EDGE_TOLERANCE_PX} : rect.left < textStart - ${EDGE_TOLERANCE_PX})).length;
      const edge = box(panel);
      const past = [note, heading, title, clock, ...lineRects.map((rect) => ({ getBoundingClientRect: () => rect, className: 'line' }))]
        .filter((element) => box(element).right > edge.right + ${EDGE_TOLERANCE_PX} || box(element).left < edge.left - ${EDGE_TOLERANCE_PX})
        .map((element) => String(element.className));
      const centre = (rect) => rect.top + rect.height / 2;
      return {
        text: note.textContent,
        lines,
        underDot,
        past,
        bodyScroll: [body.scrollWidth, body.clientWidth],
        clockEnd: rtl ? Math.abs(box(clock).left - box(heading).left) : Math.abs(box(heading).right - box(clock).right),
        clockOffCentre: Math.abs(centre(box(clock)) - centre(box(title))),
      };
    },
  };
})();
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:#111}</style></head>' +
  '<body><div id="host"></div><script src="/harness.js"></script><script src="/steps.js"></script></body></html>';

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
app.on('window-all-closed', () => {});
app.setPath('userData', path.join(DIRECTORY, 'profile'));
app.whenReady().then(async () => {
  const server = http.createServer((request, response) => {
    const name = request.url.split('?')[0] === '/' ? 'host.html' : request.url.split('?')[0].slice(1);
    const file = path.join(DIRECTORY, name);
    if (!file.startsWith(DIRECTORY) || !fs.existsSync(file)) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    response.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const win = new BrowserWindow({ show: false, width: 700, height: ${PANE_HEIGHT_PX}, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false } });
  const startedAt = Date.now();
  const host = (code) => { console.log('STEP +' + Math.round((Date.now() - startedAt) / 1000) + 's ' + code.slice(0, 80)); return win.webContents.executeJavaScript(code); };
  const output = { cases: [], error: undefined };
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    for (const locale of ${JSON.stringify(LOCALES)}) {
      for (const width of ${JSON.stringify(WIDTHS_PX)}) {
        for (const branch of ${JSON.stringify(BRANCHES)}) {
          for (const durationMs of ${JSON.stringify(DURATIONS_MS)}) {
            await host('window.mount(' + JSON.stringify(locale) + ', ' + width + ', ' + JSON.stringify(branch) + ', ' + durationMs + ')');
            const drawn = await host('window.steps.ready(' + JSON.stringify(locale) + ')');
            const measured = drawn ? await host('window.steps.measure()') : undefined;
            output.cases.push({ locale, width, branch, durationMs, drawn, measured });
          }
          if (width === ${WIDTHS_PX[0]}) {
            const image = await win.webContents.capturePage({ x: 0, y: 0, width, height: ${PANE_HEIGHT_PX} });
            fs.writeFileSync(path.join(DIRECTORY, 'reminder-' + locale + '-' + (branch === 'main' ? 'short' : 'long') + '.png'), image.toPNG());
          }
        }
      }
    }
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win.destroy(); server.close(); app.quit();
});
`;

function check(output) {
  const failures = [];
  const expect = (label, condition, detail) => {
    if (!condition) {
      failures.push(detail === undefined ? label : `${label} ${JSON.stringify(detail)}`);
    }
  };
  expect('every case was drawn', output.cases.length === LOCALES.length * WIDTHS_PX.length * BRANCHES.length * DURATIONS_MS.length, output.cases.length);
  for (const { locale, width, branch, durationMs, drawn, measured } of output.cases) {
    const minutes = Math.floor(durationMs / MINUTE_MS);
    const shown = minutes < 60 ? `${minutes} minutes` : `${Math.floor(minutes / 60)} hours`;
    const where = `${locale} at ${width}px, ${branch === 'main' ? 'short' : 'long'} branch, ${shown}`;
    expect(`${where}: the panel drew the reminder in its language`, drawn === true);
    if (measured === undefined) {
      continue;
    }
    expect(`${where}: nothing is drawn past the panel's edges`, measured.past.length === 0, measured.past);
    expect(`${where}: the panel does not scroll sideways`, measured.bodyScroll[0] <= measured.bodyScroll[1], measured.bodyScroll);
    expect(`${where}: the sentence takes at most ${LINES_MAX} lines`, measured.lines >= 1 && measured.lines <= LINES_MAX, {
      lines: measured.lines,
      text: measured.text,
    });
    expect(`${where}: the sentence wraps under itself, never under its dot`, measured.underDot === 0, measured.text);
    expect(`${where}: the clock ends the heading`, measured.clockEnd <= EDGE_TOLERANCE_PX, measured.clockEnd);
    expect(`${where}: the clock is centred on "Commit to"`, measured.clockOffCentre <= CENTRE_TOLERANCE_PX, measured.clockOffCentre);
  }
  return failures;
}

(() => {
  let electronPath;
  try {
    electronPath = require('electron');
  } catch {
    electronPath = undefined;
  }
  if (typeof electronPath !== 'string') {
    console.log('commit-reminder-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/commit-reminder-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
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
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = runElectronProbe(electronPath, [probe], { env: environment });
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  if (line === undefined) {
    const steps = (run.stdout || '').split('\n').filter((text) => text.startsWith('STEP '));
    console.error(
      `commit-reminder-chromium: the browser probe did not finish (last steps: ${steps.slice(-4).join(' | ')})\n  ${(run.stderr || '').slice(0, 800)}`,
    );
    process.exitCode = 1;
    return;
  }
  const output = JSON.parse(line.slice('RESULT '.length));
  const failures = output.error === undefined ? check(output) : [`the probe ran to the end\n    ${output.error}`];
  if (failures.length > 0) {
    console.error(`commit-reminder-chromium: ${failures.length} checks failed\n  ${failures.slice(0, 40).join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`commit-reminder-chromium: passed, ${output.cases.length} drawings  [screenshots in ${directory}]`);
  }
})();

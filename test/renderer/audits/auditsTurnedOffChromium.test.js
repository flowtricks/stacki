// Goal: the Audits panel's Add audit button and its Turned off group draw as the panel's own controls in real Chromium: the
// button is a whole, 24px secondary fill (not the blue primary, no border) at the end of the list, inside the panel; the group's
// disclosure is whole, says "Turned off (2)", and opens in place to rows whose names and switches stay inside
// the panel with nothing scrolling sideways, at the narrowest panel (260px) and a usual one (340px). Screenshots of the panel
// with the group closed and open are written for review.
//
//   node test/renderer/audits/auditsTurnedOffChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays out flex, ellipsis and scrollWidth. A harness bundles the
// real AuditsPanel and styles.css into a `.panel.left` of the width under test, in English, with the audit store filled by a
// fixture written here (two active rules, two checks turned off, and a recommended audit the project's tools can add, so Add
// audit shows). One hidden window in a temporary
// profile with a mock keychain draws each width, reads the boxes, clicks the disclosure, reads again, and writes a screenshot
// of each state to node_modules/.stacki-test/audits-turned-off-chromium/. Every wait is for a condition, polled once per
// animation frame and bounded by the clock.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { runElectronProbe } = require('../../helpers/electronProbe.js');
const { repoPath } = require('../../helpers/sources.js');

const WIDTHS_PX = [260, 340];
const PANE_HEIGHT_PX = 520;
// Sub-pixel layout rounds; an element this far past the edge is not overflowing.
const EDGE_TOLERANCE_PX = 0.5;
const BUTTON_HEIGHT_PX = 24;

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import { LocaleProvider } from ${JSON.stringify(repoPath('src/lib/i18n/LocaleProvider.tsx'))};
import AuditsPanel from ${JSON.stringify(repoPath('src/features/audits/AuditsPanel.tsx'))};
import { updateAuditState } from ${JSON.stringify(repoPath('src/features/audits/auditStore.ts'))};
import { updateLintAuditsState } from ${JSON.stringify(repoPath('src/features/audits/lint/lintAuditsStore.ts'))};
import { EMPTY_AUDIT_IGNORES } from ${JSON.stringify(repoPath('shared/properties/auditIgnores.ts'))};

let counter = 0;
const finding = (check, extra) => {
  counter += 1;
  return { id: check + ':' + counter, check, file: 'src/pages/index.astro', fileKind: 'page', element: { path: [0, counter], tag: 'img', line: counter }, detail: '', source: 'static', fix: undefined, ...extra };
};
const findings = [
  finding('h1-count'),
  finding('h1-count'),
  finding('link-noopener'),
];
const ignores = {
  ...EMPTY_AUDIT_IGNORES,
  checks: { 'duplicate-id': { enabled: false, priority: undefined }, 'structured-data': { enabled: false, priority: undefined } },
};
const recommendable = {
  revision: 'r1',
  tools: [{
    tool: 'stylelint', setup: { state: 'no-config', version: '18.2.0' }, audits: [],
    recommended: [{ id: 'stylelint-no-hex', tool: 'stylelint', ruleId: 'color-no-hex', title: 'Colours come from variables', why: 'Why it matters.',
      category: 'css', icon: 'droplet', state: 'available', severity: 'error', missingPackages: [] }],
  }],
};
window.mount = (widthPx) => {
  try { localStorage.clear(); } catch {}
  updateAuditState(() => ({
    scope: 'site',
    report: { scope: 'site', findings, files: 1, unreadable: 0, skipped: 0, rendered: { state: 'off' }, checkedAt: 0, trees: new Map() },
    running: false,
    ignores: { source: undefined, value: ignores },
    problem: undefined,
    request: 0,
    performance: { running: false, results: [], findings: [], problem: undefined },
    progress: undefined,
    projectPath: '/fixture',
  }));
  updateLintAuditsState((current) => ({ ...current, projectPath: '/fixture', status: { kind: 'ready', status: recommendable } }));
  window.root?.unmount();
  document.documentElement.lang = '';
  const host = document.getElementById('host');
  host.innerHTML = '<div id="root" class="panel left" style="width:' + widthPx + 'px;height:${PANE_HEIGHT_PX}px"></div>';
  window.root = createRoot(document.getElementById('root'));
  window.root.render(
    React.createElement(
      LocaleProvider,
      { languageTags: ['en'] },
      React.createElement(AuditsPanel, {
        project: { path: '/fixture', name: 'fixture' },
        fixDeps: () => ({}),
        onReveal: () => {},
        onHover: () => {},
        onCreatePage: () => {},
        routes: [],
        showToast: () => {},
        measure: () => ({ projectPath: '/fixture', devUrl: undefined, current: undefined, pages: [] }),
        sources: () => ({ current: undefined, all: [] }),
        onConfigure: () => {},
      }),
    ),
  );
};
window.until = (condition) =>
  new Promise((resolve) => {
    const deadlineMs = performance.now() + 15000;
    const frame = () => {
      let value;
      try { value = condition(); } catch { value = undefined; }
      if (value) { resolve(value); return; }
      if (performance.now() > deadlineMs) { resolve(false); return; }
      requestAnimationFrame(frame);
    };
    frame();
  });
`;

const STEPS = `
window.steps = (() => {
  const box = (element) => element.getBoundingClientRect();
  const cut = (element) => element.scrollWidth > element.clientWidth + 1;
  const settled = () => window.until(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
  const measure = () => {
    const panel = document.querySelector('.audits-panel');
    const list = document.querySelector('.audits-list');
    const edge = box(panel);
    const inside = (element) => box(element).width > 0 && box(element).right <= edge.right + ${EDGE_TOLERANCE_PX} && box(element).left >= edge.left - ${EDGE_TOLERANCE_PX};
    const add = document.querySelector('button.audits-add');
    const toggle = document.querySelector('button.audits-off-toggle');
    const addStyle = getComputedStyle(add);
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    const rows = [...document.querySelectorAll('.audits-off-row')];
    return {
      addText: add.textContent,
      addInside: inside(add),
      addWhole: !cut(add),
      addHeight: Math.round(box(add).height),
      addFill: addStyle.backgroundColor,
      addBorder: addStyle.borderTopColor === 'rgba(0, 0, 0, 0)' || addStyle.borderTopWidth === '0px',
      accent,
      toggleText: toggle.textContent,
      toggleInside: inside(toggle),
      toggleExpanded: toggle.getAttribute('aria-expanded'),
      toggleBelowAdd: box(toggle).top >= box(add).bottom,
      rows: rows.map((row) => ({
        name: row.querySelector('.audits-off-name').textContent,
        inside: inside(row),
        switchInside: inside(row.querySelector('[role="switch"]')),
        nameCutHasTitle: !cut(row.querySelector('.audits-off-name')) || (row.querySelector('.audits-off-name').getAttribute('data-tooltip') ?? '').length > 0,
      })),
      panelScroll: [panel.scrollWidth, panel.clientWidth],
      listScroll: [list.scrollWidth, list.clientWidth],
    };
  };
  return {
    async ready() {
      const drawn = await window.until(() => document.documentElement.lang === 'en' && document.querySelector('button.audits-off-toggle') !== null);
      await settled();
      return { drawn: Boolean(drawn) };
    },
    measure,
    // A rule whose ⋯ holds only Turn off: hidden at rest, shown while the row has keyboard focus.
    quietMenu() {
      const quiet = document.querySelector('.audits-rule .audits-rule-more-quiet');
      const row = quiet.closest('.audits-row');
      const atRest = getComputedStyle(quiet).display;
      row.focus();
      const focused = getComputedStyle(quiet).display;
      row.blur();
      return { atRest, focused };
    },
    async open() {
      document.querySelector('button.audits-off-toggle').click();
      const opened = await window.until(() => document.querySelectorAll('.audits-off-row').length === 2);
      await settled();
      return { opened: Boolean(opened) };
    },
  };
})();
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:#111}' +
  '#host{position:relative}</style></head>' +
  '<body><div id="host"></div><script src="/harness.js"></script><script src="/steps.js"></script></body></html>';

const PROBE = (directory, profile) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
app.commandLine.appendSwitch('use-mock-keychain');
app.on('window-all-closed', () => {});
app.setPath('userData', ${JSON.stringify(profile)});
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
  const host = (code) => win.webContents.executeJavaScript(code);
  const output = { cases: [], error: undefined };
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    for (const width of ${JSON.stringify(WIDTHS_PX)}) {
      await host('window.mount(' + width + ')');
      const ready = await host('window.steps.ready()');
      const closed = ready.drawn ? await host('window.steps.measure()') : undefined;
      const quiet = ready.drawn ? await host('window.steps.quietMenu()') : undefined;
      const shotClosed = path.join(DIRECTORY, 'audits-turned-off-closed-' + width + '.png');
      fs.writeFileSync(shotClosed, (await capturePageRetrying(win.webContents, { x: 0, y: 0, width, height: ${PANE_HEIGHT_PX} })).toPNG());
      const opened = ready.drawn ? await host('window.steps.open()') : undefined;
      const open = opened && opened.opened ? await host('window.steps.measure()') : undefined;
      const shotOpen = path.join(DIRECTORY, 'audits-turned-off-open-' + width + '.png');
      fs.writeFileSync(shotOpen, (await capturePageRetrying(win.webContents, { x: 0, y: 0, width, height: ${PANE_HEIGHT_PX} })).toPNG());
      output.cases.push({ width, ready, closed, quiet, opened, open, shots: [shotClosed, shotOpen] });
    }
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log('RESULT ' + JSON.stringify(output));
  win.destroy(); server.close(); app.quit();
});
`;

function check(output) {
  const failures = [];
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(detail === undefined ? name : `${name} (${JSON.stringify(detail)})`);
    }
  };
  expect('every width was drawn', output.cases.length === WIDTHS_PX.length, output.cases.length);
  for (const { width, ready, closed, quiet, opened, open } of output.cases) {
    const where = `${width}px`;
    expect(`${where}: the panel drew the group`, ready.drawn === true);
    expect(
      `${where}: a rule's Turn off ⋯ is hidden at rest and shown with keyboard focus`,
      quiet !== undefined && quiet.atRest === 'none' && quiet.focused !== 'none',
      quiet,
    );
    for (const [state, measured] of [
      ['closed', closed],
      ['open', open],
    ]) {
      if (measured === undefined) {
        expect(`${where} ${state}: measured`, false);
        continue;
      }
      expect(`${where} ${state}: Add audit says so`, measured.addText === 'Add audit', measured.addText);
      expect(`${where} ${state}: Add audit is whole and inside the panel`, measured.addInside && measured.addWhole);
      expect(`${where} ${state}: Add audit is ${BUTTON_HEIGHT_PX}px tall`, measured.addHeight === BUTTON_HEIGHT_PX, measured.addHeight);
      expect(`${where} ${state}: Add audit is a fill without a border`, measured.addBorder === true);
      expect(
        `${where} ${state}: Add audit is not the blue primary`,
        !/rgb\(\s*(1[0-9]|[0-9]),\s*1[0-4][0-9],\s*2[0-5][0-9]/.test(measured.addFill),
        measured.addFill,
      );
      expect(`${where} ${state}: the disclosure says the count`, measured.toggleText === 'Turned off (2)', measured.toggleText);
      expect(`${where} ${state}: the disclosure is inside the panel, under Add audit`, measured.toggleInside && measured.toggleBelowAdd);
      expect(
        `${where} ${state}: nothing scrolls sideways`,
        measured.panelScroll[0] <= measured.panelScroll[1] && measured.listScroll[0] <= measured.listScroll[1],
        [measured.panelScroll, measured.listScroll],
      );
    }
    expect(`${where}: closed has no rows`, closed !== undefined && closed.rows.length === 0 && closed.toggleExpanded === 'false');
    expect(`${where}: the disclosure opens in place`, opened !== undefined && opened.opened === true);
    if (open !== undefined) {
      expect(`${where}: open says so`, open.toggleExpanded === 'true');
      expect(`${where}: both checks turned off are listed`, open.rows.length === 2 && open.rows[0].name === 'Duplicate id', open.rows);
      expect(
        `${where}: rows and switches are inside the panel`,
        open.rows.every((row) => row.inside && row.switchInside),
        open.rows,
      );
      expect(
        `${where}: a cut name has its tooltip`,
        open.rows.every((row) => row.nameCutHasTitle),
        open.rows,
      );
    }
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
    console.log('audits-turned-off-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/audits-turned-off-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-audits-turned-off-'));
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
  fs.writeFileSync(probe, PROBE(directory, profile));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = runElectronProbe(electronPath, [probe, '--use-mock-keychain'], { env: environment });
  fs.rmSync(profile, { recursive: true, force: true });
  const failures = [];
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  if (line === undefined) {
    failures.push(
      `the browser probe ran (${run.error ? String(run.error.message) : 'exit ' + String(run.status)})\n    ${(run.stderr || run.stdout || '').slice(0, 800)}`,
    );
  } else {
    const result = JSON.parse(line.slice('RESULT '.length));
    if (result.error === undefined) {
      failures.push(...check(result));
    } else {
      failures.push(`the probe ran to the end\n    ${result.error}`);
    }
  }
  if (failures.length > 0) {
    console.error(`audits-turned-off-chromium: ${failures.length} checks failed\n  ${failures.slice(0, 40).join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`audits-turned-off-chromium: passed  [screenshots in ${directory}]`);
  }
})();

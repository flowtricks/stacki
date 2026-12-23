// The panel's reset has to follow it through a portal.
//
//   node test/renderer/style/panelSurface.test.js
//
// The style panel is markup written against a reset where a bare <button> is an
// unstyled box. This app styles bare buttons globally — centred inline-flex,
// filled, rounded — so `.style-panel-host` re-applies that reset and hands the
// panel's own CSS back the wheel.
//
// Every popover and modal the panel opens portals to <body>, to escape being
// clipped by the panel's scroll container. That takes them out of
// `.style-panel-host` — and out of the reset. The global rules start again, on
// markup that never expected them.
//
// The grid settings modal is where it showed: a track row's label is in a bare
// <button>, so `justify-content: center` centred it in a full-width row, and
// `button:hover` painted a pill around that button instead of the row. Both are
// invisible to jsdom, which has no cascade to speak of and no layout at all — so
// this is measured in a real browser, each read after a bounded wait on the state it reads.

const fs = require('fs');
const path = require('path');
const { ROOT, repoPath, sourceSpecifier } = require('../../helpers/sources.js');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

(async () => {
  const electronPath = (() => {
    try {
      return require('electron');
    } catch {
      return undefined;
    }
  })();
  if (typeof electronPath !== 'string') {
    console.log('panel-surface: skipped  [needs a Chromium — see test/renderer/style/computedColor.test.js]');
    return;
  }

  const esbuild = require('esbuild');
  const root = ROOT;
  const pageDirectory = repoPath('node_modules/.stacki-test/panel-surface');
  fs.mkdirSync(pageDirectory, { recursive: true });

  const entry = path.join(pageDirectory, 'entry.jsx');
  // The module specifier of a style-panel source file, written into the entry below.
  fs.writeFileSync(
    entry,
    `import React from 'react'
     import { createRoot } from 'react-dom/client'
     import GridSettings from ${sourceSpecifier('src/features/style/GridSettings.tsx')}
     const decls = { 'grid-template-columns': '200px 1fr minmax(0, 2fr)' }
     const read = (p) => decls[p] != null
       ? { source:'selected', overridden:false, contributors:[],
           winner:{ selectorText:'.x', value:decls[p], important:false },
           selectedValue:{ value:decls[p], important:false } }
       : undefined
     // Rendered from inside the host, exactly as the app does. The modal still
     // portals itself out to <body> — which is the whole point.
     createRoot(document.getElementById('root')).render(
       React.createElement('div', { className: 'style-panel-host' },
         React.createElement(GridSettings, {
           read, busy:false, setProp:()=>{}, clearProp:()=>{},
           onProvenance:()=>{}, onSelectSelector:()=>{}, onClose:()=>{},
         })))`,
  );
  await esbuild.build({
    entryPoints: [entry],
    outfile: path.join(pageDirectory, 'bundle.js'),
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"development"' },
    logLevel: 'silent',
  });
  // Every stylesheet the app loads, tokens first — without those the `var()`s
  // resolve to nothing and the measurements are of a page that never existed.
  fs.writeFileSync(
    path.join(pageDirectory, 'app.css'),
    [
      'src/features/style/tokens.css',
      // The sheets styles.css imports first (its @import is not followed in a concatenation).
      'src/ui/controls.css',
      'src/ui/dropdown.css',
      'src/ui/resetLabel.css',
      'src/app/styles.css',
      'src/ui/popup.css',
      'src/features/style/utilities.css',
      'src/features/style/embedEditor.css',
      'src/features/style/components/PanelSheet.css',
    ]
      .map((file) => fs.readFileSync(path.join(root, file), 'utf8'))
      .join('\n'),
  );
  fs.writeFileSync(
    path.join(pageDirectory, 'index.html'),
    '<!doctype html><meta charset=utf-8><link rel="stylesheet" href="app.css">' +
      // A style panel at the right of the window, where StylePanel would publish it.
      '<style>body{margin:0;background:#1a1a1a}:root{--style-panel-left:400px;--style-panel-top:0px;--style-panel-width:320px;--style-panel-height:900px}</style><div id="root"></div>' +
      '<script src="bundle.js"></script>',
  );

  const probe = path.join(pageDirectory, 'probe.js');
  fs.writeFileSync(
    probe,
    `const { app, BrowserWindow } = require('electron');
     const path = require('path');
     app.disableHardwareAcceleration();
     app.on('window-all-closed', () => app.quit());
     const { MOTION_SETTLED_EXPRESSION, pollUntil } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
     app.whenReady().then(async () => {
       const win = new BrowserWindow({ show: false, width: 720, height: 900, webPreferences: { backgroundThrottling: false } });
       await win.loadFile(path.join(__dirname, 'index.html'));
       // Bounded waits on what is read next (test/helpers/waitFor.js), not fixed sleeps: the
       // modal drawn, and its sheet done easing into place before it is measured at rest.
       const js = (code) => win.webContents.executeJavaScript(code);
       await pollUntil({ what: 'the grid modal drawn', read: () => js("document.querySelector('.embed-editor_grid-track') !== null"), until: (drawn) => drawn });
       const settled = (what) => pollUntil({ what, read: () => js(MOTION_SETTLED_EXPRESSION), until: (still) => still });
       await settled('the sheet in place');
       const read = () => win.webContents.executeJavaScript(\`(() => {
         const row = document.querySelector('.embed-editor_grid-track');
         const main = row.querySelector('.embed-editor_grid-track-main');
         const label = row.querySelector('.embed-editor_grid-track-label');
         const heads = [...document.querySelectorAll('.embed-editor_grid-section-head')];
         const body = document.querySelector('.embed-editor_grid-modal-body');
         const bodyLeft = body.getBoundingClientRect().left;
         const sheet = document.querySelector('.embed-editor_grid-modal').getBoundingClientRect();
         return {
           sheet: { left: Math.round(sheet.left), right: Math.round(sheet.right), top: Math.round(sheet.top), bottom: Math.round(sheet.bottom) },
           portaledOutOfHost: !main.closest('.style-panel-host'),
           inSurface: !!main.closest('.style-panel-surface'),
           justify: getComputedStyle(main).justifyContent,
           labelInset: Math.round(
             label.getBoundingClientRect().left - main.getBoundingClientRect().left,
           ),
           mainWidth: Math.round(main.getBoundingClientRect().width),
           rowBg: getComputedStyle(row).backgroundColor,
           mainBg: getComputedStyle(main).backgroundColor,
           rowWidth: Math.round(row.getBoundingClientRect().width),
           // Every section heading should start at the same left edge.
           headingLefts: heads.map((h) =>
             Math.round(h.firstElementChild.getBoundingClientRect().left - bodyLeft)),
         };
       })()\`);
       const resting = await read();
       // The sheet eases into place, and a slow runner (Linux under xvfb) can
       // still be moving it when one pointer move lands, so the row is not
       // under the pointer when it is read. Aim at the row where it is now and
       // move again until it reports :hover, a bounded number of times.
       const HOVER_TRIES_MAX = 20;
       for (let attempt = 0; attempt < HOVER_TRIES_MAX; attempt += 1) {
         const pt = await win.webContents.executeJavaScript(\`(() => {
           const m = document.querySelector('.embed-editor_grid-track-main');
           const r = m.getBoundingClientRect();
           return { x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2) };
         })()\`);
         win.webContents.sendInputEvent({ type: 'mouseMove', x: pt.x, y: pt.y });
         const over = await pollUntil({
           what: 'the row under the pointer',
           read: () => js("document.querySelector('.embed-editor_grid-track').matches(':hover')"),
           until: (hovering) => hovering,
           pollCountMax: 6,
         });
         if (over.kind === 'reached') {
           break;
         }
       }
       // The hover paints through a transition: read it once that has run.
       await settled('the hover painted');
       const hovered = await read();
       console.log(JSON.stringify({ resting, hovered }));
       app.quit();
     });`,
  );

  const { spawnSync } = require('child_process');
  const run = spawnSync(electronPath, [probe], { encoding: 'utf8', timeout: 180000 });
  const line = (run.stdout || '').split('\n').find((line) => line.trim().startsWith('{'));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 500));
  } else {
    const { resting, hovered } = JSON.parse(line);

    // The premise: this really is a surface outside the host.
    check('the modal is portaled out of the panel host', resting.portaledOutOfHost, 'it is inside the host — this test is no longer testing anything');
    check('and carries the panel-surface scope', resting.inSurface, 'without it the global button rules apply');

    // Over the style panel and nowhere else: never centred on the window, over the canvas.
    check('the sheet sits over the style panel only', resting.sheet.left === 400 && resting.sheet.right === 720, JSON.stringify(resting.sheet));
    check('and inside its height', resting.sheet.top >= 0 && resting.sheet.bottom <= 900, JSON.stringify(resting.sheet));

    // Left-aligned: the label starts at the row's left, not the middle of it.
    check('a track label is not centred', resting.justify !== 'center', resting.justify);
    check('it sits at the left of its row', resting.labelInset < resting.mainWidth / 4, `label is ${resting.labelInset}px into a ${resting.mainWidth}px row`);

    // Hover highlights the row, not a shape inside it.
    const painted = (color) => color && color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent';
    check('nothing is highlighted at rest', !painted(resting.rowBg) && !painted(resting.mainBg), JSON.stringify([resting.rowBg, resting.mainBg]));
    check('hovering highlights the row', painted(hovered.rowBg), hovered.rowBg);
    check('and not the button inside it', !painted(hovered.mainBg), `the button painted ${hovered.mainBg} — that is the pill`);

    // Every heading starts at the same edge. A head holding only its title had
    // that title as its last child too, and the rule that pushes a trailing
    // control right pushed the heading itself to the far edge.
    const lefts = resting.headingLefts;
    check('there are several sections to compare', lefts.length >= 3, JSON.stringify(lefts));
    check('every section heading starts at the same left edge', new Set(lefts).size === 1, `${JSON.stringify(lefts)} — one of them is pushed out`);
  }

  if (failures.length) {
    console.error(`panel-surface: ${failures.length} of ${checked} failed\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`panel-surface: ${checked} passed  [portaled modal, real layout]`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});

// Goal: in a loop whose first copy is `display: none` (a campus filter showing one campus of several), the outline of a copy
// lands on that copy, and with its words picked and the pointer on its body exactly one label of the instance is drawn. The bug:
// the frame measured no box for the hidden copy and dropped it from the list, while a click and a hover number copies by marker
// run, so copy 2 was drawn on copy 1's box: the selected section's label sat on the copy above and the hover label on the right
// one, read as one label drawn twice.
//   node test/renderer/preview/loopHiddenCopyOutline.test.js
// Method: a hidden Electron window (real Chromium layout) loads the frame's own measuring module (rectsForPath, bundled from
// electron/preload/frameMeasure.ts) over a page of three tagged copies of one instance, the first hidden with `display: none`;
// the copies are registered as three marker runs, as the preview's markers record a loop. The reported boxes then go through
// the real overlays (PreviewOverlays rendered to static markup) with the words of copy 2 picked and the pointer on copy 2's body,
// and the drawn outlines and labels are read back. Nothing waits on timing; the page is static.
const fs = require('fs');
const path = require('path');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

const PATH = '0.2.0.0';
const COPY = (name, style) => `<section class="copy" data-avb-p="${PATH}" style="height:200px;${style}"><h2>${name} Campus Pastors</h2></section>`;
const BODY = [COPY('North', 'display:none'), COPY('South', ''), COPY('East', '')].join('');

const PROBE = `const { app, BrowserWindow } = require('electron');
const path = require('path');
app.disableHardwareAcceleration();
app.on('window-all-closed', () => app.quit());
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 800, height: 900 });
  await win.loadFile(path.join(__dirname, 'index.html'));
  const result = await win.webContents.executeJavaScript('window.__measure()');
  console.log('RESULT ' + JSON.stringify(result));
  app.quit();
});`;

const MEASURE = `
window.__measure = () => {
  const copies = [...document.querySelectorAll('.copy')];
  window.__regions.regions.set(${JSON.stringify(PATH)}, copies.map((copy) => [copy]));
  return {
    rects: window.__frame.rectsForPath(${JSON.stringify(PATH)}),
    tops: copies.map((copy) => copy.getBoundingClientRect().top),
  };
};`;

function overlayMarkup(rects, occurrence) {
  const output = repoPath('node_modules/.stacki-test/loop-hidden-copy-overlays.cjs');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  buildSync({
    stdin: { contents: `export { PreviewOverlays } from './src/features/preview/PreviewOverlays';`, resolveDir: ROOT, loader: 'ts' },
    outfile: output,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    logLevel: 'silent',
  });
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { PreviewOverlays } = require(output);
  const box = rects[occurrence];
  const words = { x: box.x + 20, y: box.y + 20, w: 300, h: 40, kind: 'text', label: '.heading', scope: PATH, owner: 'component' };
  const info = {
    label: 'SectionCampusPastors',
    kind: 'component',
    tag: undefined,
    astroAsset: false,
    dynamicTag: false,
    nodeKind: 'component',
    childCount: 0,
    isLayout: false,
    bound: false,
  };
  return renderToStaticMarkup(
    React.createElement(PreviewOverlays, {
      rects: { [PATH]: rects },
      spacing: {},
      scale: 1,
      selPath: PATH,
      selOcc: occurrence,
      hoverPath: PATH,
      hoverOcc: occurrence,
      focusPath: undefined,
      focusWhole: false,
      textMarks: { hover: undefined, picked: words },
      overlayInfo: (target) => (target === PATH ? info : undefined),
    }),
  );
}

(async () => {
  const esbuild = require('esbuild');
  const electronPath = (() => {
    try {
      return require('electron');
    } catch {
      return undefined;
    }
  })();
  if (typeof electronPath !== 'string') {
    console.log('loop-hidden-copy-outline: skipped  [needs a Chromium]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/loop-hidden-copy-outline');
  fs.mkdirSync(directory, { recursive: true });
  const entry = path.join(directory, 'entry.ts');
  fs.writeFileSync(
    entry,
    // Each path is written as a JSON string literal so a Windows path's `\` stays a separator, not an escape.
    `import * as frame from ${JSON.stringify(path.join(ROOT, 'electron/preload/frameMeasure.ts'))};
import * as regions from ${JSON.stringify(path.join(ROOT, 'electron/preload/frameRegions.ts'))};
(window as unknown as Record<string, unknown>)['__frame'] = frame;
(window as unknown as Record<string, unknown>)['__regions'] = regions;`,
  );
  await esbuild.build({
    entryPoints: [entry],
    outfile: path.join(directory, 'bundle.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    logLevel: 'silent',
  });
  fs.writeFileSync(path.join(directory, 'measure.js'), MEASURE);
  fs.writeFileSync(
    path.join(directory, 'index.html'),
    `<!doctype html><meta charset=utf-8><style>body{margin:0}</style>${BODY}<script src="bundle.js"></script><script src="measure.js"></script>`,
  );
  fs.writeFileSync(path.join(directory, 'probe.js'), PROBE);
  const { spawnSync } = require('child_process');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [path.join(directory, 'probe.js')], { encoding: 'utf8', timeout: 120000, env });
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 500));
  } else {
    const { rects, tops } = JSON.parse(line.slice('RESULT '.length));
    const detail = JSON.stringify({ rects, tops });
    // One box per copy, the hidden one included, so copy numbers are the runs' numbers.
    check('one box per copy, the display: none copy included', rects.length === 3, detail);
    check('the display: none copy is marked hidden', rects[0]?.hidden === true, detail);
    check('copy 1 is the South box', rects[1]?.y === tops[1] && rects[1]?.hidden === undefined, detail);
    check('copy 2 is the East box', rects[2]?.y === tops[2] && rects[2]?.hidden === undefined, detail);
    if (rects.length === 3) {
      // Copy 2's words picked, the pointer on copy 2's body: one outline of the instance, on copy 2, with one label.
      const markup = overlayMarkup(rects, 2);
      const outlines = [...markup.matchAll(/class="(node-outline [^"]*)" style="left:([\d.]+)(?:px)?;top:([\d.]+)px/g)].filter(
        (match) => !match[1].includes('text-mark'),
      );
      const labels = [...markup.matchAll(/SectionCampusPastors/g)];
      check('exactly one outline of the instance is drawn', outlines.length === 1, markup);
      check('it is drawn on the copy whose words are picked', Number(outlines[0]?.[3]) === rects[2].y, markup);
      check('it is the body hover of the picked words’ owner', /\bparent\b/.test(outlines[0]?.[1] ?? '') && /\btinted\b/.test(outlines[0]?.[1] ?? ''), markup);
      check('the instance is labelled once', labels.length === 1, markup);
    }
  }
  if (failures.length) {
    console.error(`loop-hidden-copy-outline: ${failures.length} of ${checked} failed\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`loop-hidden-copy-outline: ${checked} passed  [real layout]`);
})();

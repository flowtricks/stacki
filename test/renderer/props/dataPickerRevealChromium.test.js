// Goal: in a real Chromium, the data picker opened on a chip shows where that chip's data is. Opened
// on the `inline1` chip of an image item's src field, the Imports group is open and the inline1 row is
// lit with the selected fill (never an outline) and in view. Opened on `services?.[0].data.title`, the
// tree is open down to the title row, its list shows the page holding entry 0, and the row is lit and
// in view. Every row leads with its kind's Central icon: quotes for text, brackets for a list, braces
// for an object.
//
// Method: the real BindInput (the field the chip sits in) and FieldDataPicker are bundled and mounted
// under the app's stylesheets in ONE hidden Chromium window (show: false, a throwaway profile, the mock
// keychain, stand-in claude and codex commands first on PATH), with the owner's page as the fixture: a
// `services` collection sampled as six entries, a list of species and an image import. The picker is
// given the chip's own data-expr as its target. Rows, fills, outlines, icons and positions are read
// back; every wait is bounded (test/helpers/waitFor.js). Set STACKI_PICKER_SHOTS to a folder to also
// write the screenshots.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

const SHEETS = ['src/features/style/tokens.css', 'src/app/styles.css', 'src/ui/popup.css', 'src/features/props/loopSettings.css'];
const CASES = [
  ['inline1', 'inline1'],
  ['nested', 'services?.[0].data.title'],
];

const ENTRY = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChipKindBody } from ${JSON.stringify(repoPath('src/ui/chipKind/ChipKinds.tsx'))};
import BindInput from ${JSON.stringify(repoPath('src/features/props/BindInput.tsx'))};
import { FieldDataPicker } from ${JSON.stringify(repoPath('src/features/props/BindingEditors.tsx'))};

const service = (id, index) => ({
  id,
  collection: 'services',
  body: 'Body text',
  imageImports: ['../../assets/' + id + '.webp'],
  data: { title: 'Service ' + (index + 1), order: index, featured: index === 0, tags: ['care', 'pets'], link: 'https://example.com/' + id, summary: 'Short words', icon: 'paw', price: 40 + index, published: true, note: null },
});
const ids = ['wellness-exams', 'vaccines', 'dental', 'surgery', 'grooming', 'boarding'];
const context = {
  frontmatter: [
    'import inline1 from "@/assets/images/home/inline-1.webp";',
    'import HeroHome from "@/components/HeroHome.astro";',
    "const services = await getCollection('services');",
    'const species = ["Oak", "Pine", "Elm", "Ash", "Fir"];',
  ].join('\\n'),
  imports: [
    { name: 'inline1', path: '@/assets/images/home/inline-1.webp' },
    { name: 'HeroHome', path: '@/components/HeroHome.astro' },
  ],
  valueSamples: { services: ids.map(service) },
  origin: { file: 'src/pages/index.astro', page: undefined },
};
const cases = ${JSON.stringify(Object.fromEntries(CASES))};
const expression = cases[window.location.hash.slice(1)];
function App() {
  const [target, setTarget] = React.useState(undefined);
  React.useEffect(() => {
    // The picker opens on what the chip itself holds, as a click on the chip does.
    const chip = document.querySelector('#src-field .expr-chip');
    setTarget(chip === null ? undefined : chip.getAttribute('data-expr'));
  }, []);
  return (
    <ChipKindBody context={context}>
      <div className="shot-panel">
        <div className="shot-label">Item → src</div>
        <div className="prop-expr-row bind-row" data-chip-expect="image" id="src-field">
          <BindInput parts={[{ expr: expression }]} />
        </div>
      </div>
      {target !== undefined && (
        <FieldDataPicker pos={{ left: 300, top: 16, width: 340 }} bindContext={context} current={target} onPick={() => {}} onClose={() => {}} />
      )}
    </ChipKindBody>
  );
}
createRoot(document.getElementById('root')).render(<App />);
`;

const PROBE = `const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const path = require('path');
const fs = require('fs');
app.disableHardwareAcceleration();
app.on('window-all-closed', () => app.quit());
const { MOTION_SETTLED_EXPRESSION, pollUntil } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
process.on('unhandledRejection', (error) => {
  console.error('probe failed: ' + String((error && error.stack) || error));
  app.exit(1);
});
app.whenReady().then(async () => {
  // show: false keeps the window off the screen; capturePage still paints it.
  const win = new BrowserWindow({ show: false, width: 680, height: 480, backgroundColor: '#191919', webPreferences: { backgroundThrottling: false } });
  win.webContents.on('console-message', (event) => console.error('page: ' + (event.message || '')));
  const js = (code) => win.webContents.executeJavaScript(code);
  const dir = process.env.STACKI_PICKER_SHOTS;
  const out = {};
  for (const view of ${JSON.stringify(CASES.map(([name]) => name))}) {
    await win.loadURL('file://' + path.join(__dirname, 'index.html') + '?case=' + Date.now() + '#' + view);
    await pollUntil({ what: 'the lit row of ' + view, read: () => js("document.querySelectorAll('.dp-row.selected').length"), until: (count) => count === 1 });
    await pollUntil({ what: 'settled', read: () => js(MOTION_SETTLED_EXPRESSION), until: (settled) => settled });
    out[view] = await js(\`(() => {
      const list = document.querySelector('.dp-list');
      const lit = document.querySelector('.dp-row.selected');
      const listBox = list.getBoundingClientRect();
      const litBox = lit.getBoundingClientRect();
      const style = getComputedStyle(lit);
      return {
        lit: lit.querySelector('.dp-key').textContent,
        missing: lit.classList.contains('missing'),
        fill: style.backgroundColor,
        outline: style.outlineStyle + ' ' + style.borderTopWidth,
        inView: litBox.top >= listBox.top && litBox.bottom <= listBox.bottom,
        active: document.querySelector('.dp-search input').getAttribute('aria-activedescendant') === lit.id,
        headings: [...document.querySelectorAll('.dp-section-heading')].map((node) => node.textContent),
        pager: [...document.querySelectorAll('.dp-item-count')].map((node) => node.textContent),
        rows: [...document.querySelectorAll('.dp-row')].map((row) => {
          const icon = row.querySelector('.dp-kind-icon');
          return row.querySelector('.dp-key').textContent + '=' + (icon === null ? '' : icon.getAttribute('data-chip-kind') + ':' + icon.querySelector('svg').getAttribute('data-central-icon'));
        }),
      };
    })()\`);
    if (dir) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'picker-reveal-' + view + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
    }
  }
  console.log(JSON.stringify(out));
  app.quit();
});`;

// Commands named like the AI tools the app can run, first on PATH, so nothing real is ever reached.
function standInCommands(directory) {
  for (const name of ['claude', 'codex']) {
    const file = path.join(directory, name);
    fs.writeFileSync(file, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(file, 0o755);
  }
}

(() => {
  const electronPath = (() => {
    try {
      return require('electron');
    } catch {
      return undefined;
    }
  })();
  if (typeof electronPath !== 'string') {
    console.log('data-picker-reveal-look: skipped  [needs a Chromium]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/data-picker-reveal-look');
  fs.mkdirSync(directory, { recursive: true });
  const entry = path.join(directory, 'entry.tsx');
  fs.writeFileSync(entry, ENTRY);
  buildSync({
    entryPoints: [entry],
    outfile: path.join(directory, 'entry.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    loader: { '.css': 'css', '.svg': 'dataurl', '.png': 'dataurl', '.woff2': 'empty', '.woff': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  });
  const own = fs.existsSync(path.join(directory, 'entry.css')) ? '<link rel="stylesheet" href="entry.css">' : '';
  fs.writeFileSync(
    path.join(directory, 'index.html'),
    `<!doctype html><meta charset=utf-8>${SHEETS.map((file) => `<link rel="stylesheet" href="file://${path.join(ROOT, file)}">`).join('')}${own}<style>body{margin:0;background:#191919;font-family:system-ui;color:#ddd}*,*::before,*::after{transition:none!important;animation:none!important}.shot-panel{width:260px;padding:16px;display:flex;flex-direction:column;gap:8px}.shot-label{font-size:11px;color:#999}</style><div id="root"></div><script defer src="entry.js"></script>`,
  );
  fs.writeFileSync(path.join(directory, 'probe.js'), PROBE);
  // The variable must be absent, not empty: Electron runs as plain Node when it is set at all.
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-picker-reveal-'));
  const commands = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-picker-reveal-bin-'));
  standInCommands(commands);
  environment.PATH = `${commands}${path.delimiter}${environment.PATH ?? ''}`;
  const run = spawnSync(electronPath, [path.join(directory, 'probe.js'), '--use-mock-keychain', `--user-data-dir=${profile}`], {
    encoding: 'utf8',
    timeout: 120000,
    env: environment,
  });
  removeFolder(profile);
  removeFolder(commands);
  const line = (run.stdout || '').split('\n').find((text) => text.trim().startsWith('{'));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 1600));
  } else {
    const result = JSON.parse(line);
    const image = result.inline1;
    check('inline1: its row is lit', image.lit === 'inline1' && !image.missing, JSON.stringify(image));
    check('inline1: the Imports group is shown', image.headings.includes('Imports'), JSON.stringify(image.headings));
    check('inline1: the row is in view', image.inView, JSON.stringify(image));
    check('inline1: an image row', image.rows.includes('inline1=image:image'), JSON.stringify(image.rows));
    const nested = result.nested;
    check('nested: the title row is lit', nested.lit === 'title' && !nested.missing, JSON.stringify(nested));
    check('nested: the row is in view', nested.inView, JSON.stringify(nested));
    check('nested: the services list shows entry 1 of 6', nested.pager.includes('1/6'), JSON.stringify(nested.pager));
    check('nested: Enter in the search acts on the lit row', nested.active, JSON.stringify(nested));
    for (const view of [image, nested]) {
      check('lit with a fill', view.fill !== 'rgba(0, 0, 0, 0)' && view.fill !== 'transparent', view.fill);
      check('never an outline or a border', view.outline === 'none 0px', view.outline);
    }
    for (const row of [
      'id=text:open-quote-2',
      'data=object:braces',
      'imageImports=list:brackets-1',
      'featured=boolean:toggle',
      'order=number:',
      'link=link:',
      'note=empty:',
    ]) {
      check(
        `nested: ${row}`,
        nested.rows.some((shown) => shown.startsWith(row)),
        JSON.stringify(nested.rows),
      );
    }
    check(
      'nested: every row leads with an icon',
      nested.rows.every((shown) => !shown.endsWith('=')),
      JSON.stringify(nested.rows),
    );
  }
  if (failures.length) {
    console.error(`data-picker-reveal-look: ${failures.length} of ${checked} failed\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`data-picker-reveal-look: ${checked} passed`);
})();

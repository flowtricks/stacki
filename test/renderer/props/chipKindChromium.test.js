// Goal: in a real Chromium, every purple chip draws its kind icon before its text: a 12px box in the
// chip's own color, masked with that kind's Central icon, the same box for every chip so a kind that
// arrives later moves nothing. The text a chip holds stays exactly its expression. The data picker
// opened beside an image field's chip shows the same icons on its rows.
//
// Method: the real BindInput (a prop field), ExprInput (a code field, whose `${…}` holes are chip
// widgets) and FieldDataPicker are bundled and mounted inside ChipKindBody, under the app's real
// stylesheets, in ONE hidden Chromium window (show: false; nothing reaches the person's screen). The
// scope is a fixture frontmatter: an imported image and component, a sampled list, a literal list, an
// object, text, a number, a true/false, a function and a name nothing establishes. Each chip's
// `::before` box, mask, color and text are read back. Every wait is bounded (test/helpers/waitFor.js).
// Set STACKI_CHIP_SHOTS to a folder to also write the screenshots.
const fs = require('fs');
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

const SHEETS = ['src/features/style/tokens.css', 'src/app/styles.css', 'src/ui/popup.css'];

// The chips the field holds, and the kind each must show.
const CHIPS = [
  ['inline1', 'image'],
  ['HeroHome', 'component'],
  ['services', 'list'],
  ['species', 'list'],
  ['faqs', 'list'],
  ['settings', 'object'],
  ['title', 'text'],
  ['count', 'number'],
  ['open', 'boolean'],
  ['format', 'function'],
  ['mystery', 'unknown'],
];

const ENTRY = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChipKindBody } from ${JSON.stringify(repoPath('src/ui/chipKind/ChipKinds.tsx'))};
import BindInput from ${JSON.stringify(repoPath('src/features/props/BindInput.tsx'))};
import ExprInput from ${JSON.stringify(repoPath('src/ui/ExprInput.tsx'))};
import { FieldDataPicker } from ${JSON.stringify(repoPath('src/features/props/BindingEditors.tsx'))};
import { templateHoles } from ${JSON.stringify(repoPath('src/editor/bindings.ts'))};

const frontmatter = [
  'import inline1 from "@/assets/images/home/inline-1.webp";',
  'import HeroHome from "@/components/HeroHome.astro";',
  'const services = await getServices();',
  'const species = ["Oak", "Pine", "Elm", "Ash", "Fir"];',
  'const faqs = [{ question: "What?", answer: "This." }, { question: "Why?", answer: "Because." }];',
  'const settings = { theme: "dark", columns: 3 };',
  'const title = "Our services";',
  'const count = 6;',
  'const open = true;',
  'const format = (value) => String(value);',
].join('\\n');
const context = {
  frontmatter,
  imports: [
    { name: 'inline1', path: '@/assets/images/home/inline-1.webp' },
    { name: 'HeroHome', path: '@/components/HeroHome.astro' },
  ],
  valueSamples: { services: [1, 2, 3, 4, 5, 6].map((n) => ({ name: 'Service ' + n, slug: 'service-' + n })) },
};
const chips = ${JSON.stringify(CHIPS.map(([name]) => name))};
const parts = chips.flatMap((name, index) => (index === 0 ? [{ expr: name }] : [{ text: ' ' }, { expr: name }]));
const label = (text) => <div className="chip-shot-label">{text}</div>;
function App() {
  return (
    <ChipKindBody context={context}>
      <div className="chip-shot-panel">
        {label('Item → src')}
        <div className="prop-expr-row bind-row" data-chip-expect="image" id="src-field">
          <BindInput parts={[{ expr: 'inline1' }]} />
        </div>
        {label('Every kind')}
        <div className="prop-expr-row bind-row" id="kinds-field">
          <BindInput parts={parts} />
        </div>
        {label('Code field')}
        <div id="code-field">
          <ExprInput value={'\`\${title} · \${count} · \${species}\`'} chipsOf={(text) => templateHoles(text)} />
        </div>
      </div>
      {window.location.hash === '#picker' && (
        <FieldDataPicker pos={{ left: 300, top: 16, width: 320 }} bindContext={context} current="inline1" onPick={() => {}} onClose={() => {}} />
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
  const win = new BrowserWindow({ show: false, width: 660, height: 440, backgroundColor: '#191919', webPreferences: { backgroundThrottling: false } });
  win.webContents.on('console-message', (event) => console.error('page: ' + (event.message || '')));
  const js = (code) => win.webContents.executeJavaScript(code);
  const dir = process.env.STACKI_CHIP_SHOTS;
  const out = {};
  for (const view of ['field', 'picker']) {
    await win.loadURL('file://' + path.join(__dirname, 'index.html') + '?case=' + Date.now() + '#' + view);
    await pollUntil({ what: 'the chips of the ' + view, read: () => js("document.querySelectorAll('#kinds-field .expr-chip[data-value-kind]').length"), until: (count) => count === ${CHIPS.length} });
    if (view === 'picker') {
      await pollUntil({ what: 'the picker rows', read: () => js("document.querySelectorAll('.dp-row').length"), until: (count) => count > 3 });
    }
    await pollUntil({ what: 'settled', read: () => js(MOTION_SETTLED_EXPRESSION), until: (settled) => settled });
    out[view] = await js(\`(() => {
      const read = (chip) => {
        const before = getComputedStyle(chip, '::before');
        return {
          kind: chip.getAttribute('data-value-kind'),
          text: chip.textContent,
          expr: chip.getAttribute('data-expr'),
          children: chip.childNodes.length,
          width: before.width, height: before.height,
          mask: (before.webkitMaskImage || before.maskImage || '').slice(0, 40),
          background: before.backgroundColor, color: getComputedStyle(chip).color,
          alt: before.content,
        };
      };
      return {
        kinds: [...document.querySelectorAll('#kinds-field .expr-chip')].map(read),
        source: [...document.querySelectorAll('#src-field .expr-chip')].map(read),
        code: [...document.querySelectorAll('#code-field .expr-chip')].map(read),
        rows: [...document.querySelectorAll('.dp-kind-icon[data-chip-kind]')].map((icon) => icon.getAttribute('data-chip-kind') + ':' + icon.querySelector('svg').getAttribute('data-central-icon')),
      };
    })()\`);
    if (dir) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'chip-kinds-' + view + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
    }
  }
  console.log(JSON.stringify(out));
  app.quit();
});`;

(() => {
  const electronPath = (() => {
    try {
      return require('electron');
    } catch {
      return undefined;
    }
  })();
  if (typeof electronPath !== 'string') {
    console.log('chip-kind-look: skipped  [needs a Chromium]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/chip-kind-look');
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
    `<!doctype html><meta charset=utf-8>${SHEETS.map((file) => `<link rel="stylesheet" href="file://${path.join(ROOT, file)}">`).join('')}${own}<style>body{margin:0;background:#191919;font-family:system-ui;color:#ddd}*,*::before,*::after{transition:none!important;animation:none!important}.chip-shot-panel{width:272px;padding:16px;display:flex;flex-direction:column;gap:8px}.chip-shot-label{font-size:11px;color:#999}</style><div id="root"></div><script defer src="entry.js"></script>`,
  );
  fs.writeFileSync(path.join(directory, 'probe.js'), PROBE);
  // The variable must be absent, not empty: Electron runs as plain Node when it is set at all.
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  // A throwaway profile and the mock keychain: the probe never touches the person's own Electron data.
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'stacki-chip-kind-'));
  const run = spawnSync(electronPath, [path.join(directory, 'probe.js'), '--use-mock-keychain', `--user-data-dir=${profile}`], {
    encoding: 'utf8',
    timeout: 120000,
    env: environment,
  });
  removeFolder(profile);
  const line = (run.stdout || '').split('\n').find((text) => text.trim().startsWith('{'));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 1200));
  } else {
    const result = JSON.parse(line);
    const { kinds, source, code, rows } = result.field;
    check('every fixture chip is drawn', kinds.length === CHIPS.length, JSON.stringify(kinds));
    for (const [index, [name, kind]] of CHIPS.entries()) {
      const chip = kinds[index];
      if (chip === undefined) {
        continue;
      }
      check(`${name}: shows ${kind}`, chip.kind === kind, JSON.stringify(chip));
      check(`${name}: the text is exactly the name`, chip.text === name && chip.expr === name && chip.children === 1, JSON.stringify(chip));
      check(`${name}: a 12px icon box`, chip.width === '12px' && chip.height === '12px', JSON.stringify(chip));
      check(`${name}: masked with an icon`, chip.mask.startsWith('url("data:image/svg+xml'), JSON.stringify(chip));
      check(`${name}: in the chip's own color`, chip.background === chip.color, JSON.stringify(chip));
    }
    check('the spoken kind is the icon’s alternative text', /"Image"/.test(kinds[0]?.alt ?? ''), kinds[0]?.alt);
    check('an image field: the imported image is an image', source[0]?.kind === 'image', JSON.stringify(source));
    check('a code field’s chips show their kinds', code.map((chip) => chip.kind).join(',') === 'text,number,list', JSON.stringify(code));
    check('code field chips keep their text', code.map((chip) => chip.text).join(',') === 'title,count,species', JSON.stringify(code));
    check('no picker in the field view', rows.length === 0, JSON.stringify(rows));
    const pickerRows = result.picker.rows;
    check(
      'the picker leads value rows with kind icons',
      pickerRows.some((row) => row.startsWith('list:')),
      JSON.stringify(pickerRows),
    );
    check(
      'the picker’s list icon is the chip’s square brackets',
      pickerRows.filter((row) => row.startsWith('list:')).every((row) => row === 'list:brackets-1'),
      JSON.stringify(pickerRows),
    );
  }
  if (failures.length) {
    console.error(`chip-kind-look: ${failures.length} of ${checked} failed\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`chip-kind-look: ${checked} passed`);
})();

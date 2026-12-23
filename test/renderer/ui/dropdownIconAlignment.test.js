// Goal: in the shared Dropdown every row and the closed field put the leading icon, the label and the check on one
// centre line. The bug this holds shut: the Page settings "Rendering" menu drew its icons visibly off the labels'
// centre line, in the open menu and on the closed field, because the stacked layout sized its grid rows from the
// label alone and let the taller icon spill into an empty description row below it.
//
//   node test/renderer/ui/dropdownIconAlignment.test.js
//
// Method: jsdom has no layout, so this bundles the real Dropdown and the app's Central icons for the browser, mounts
// them under the app's real stylesheets in a hidden Electron window and compares getBoundingClientRect boxes. Five
// fields cover the shapes in use: one-line rows with icons (short and long labels, a row without an icon of its own),
// one-line rows with no icons at all, stacked rows with icons and no description (Rendering), stacked rows where one
// row has a description under its label (a refused mode), and a searchable list (provider and package lists). Each
// menu is opened, a second row is highlighted with the pointer, and every row is read: the icon's centre, the check's
// centre and the label's centre (or the label-and-description block's, on a two-line row) agree within 0.5px. The
// closed fields' icon, label and chevron are read the same way. Every wait is for a condition, bounded. With
// STACKI_LAYOUT_SHOT set to a directory, the probe also saves a screenshot of each open menu there.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

// Half a pixel: the largest offset a device-pixel-ratio-1 layout can round to without being visible.
const CENTRE_TOLERANCE_PX = 0.5;

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

const SHEETS = ['src/features/style/tokens.css', 'src/app/styles.css', 'src/ui/popup.css', 'src/ui/dropdown.css', 'src/ui/skeleton.css'];

// The fields, by the class their menu takes. Each names the value it opens on, so its check is drawn.
const FIELDS = ['line-icons', 'line-plain', 'stacked-icons', 'stacked-described', 'searchable-icons'];

const ENTRY = `
import { createRoot } from 'react-dom/client';
import Dropdown from ${JSON.stringify(repoPath('src/ui/Dropdown.tsx'))};
import { FileIcon, GlobeIcon, CodeIcon } from ${JSON.stringify(repoPath('src/ui/Icons.tsx'))};
import { renderingModeIcon } from ${JSON.stringify(repoPath('src/ui/renderingModeIcon.tsx'))};

const LONG = 'A label far longer than the menu is wide, so it is cut short with an ellipsis before its check';
const lineIcons = [
  { value: 'none', label: 'None' },
  { value: 'static', label: 'Build once (SSG)', icon: renderingModeIcon('static', 13) },
  { value: 'server', label: 'Build on each visit (SSR)', icon: renderingModeIcon('server', 13) },
  { value: 'long', label: LONG, icon: <GlobeIcon size={13} /> },
  { value: 'code', label: 'Code', icon: <CodeIcon size={12} />, hint: 'C' },
];
const linePlain = [
  { value: 'npm', label: 'npm' },
  { value: 'pnpm', label: 'pnpm' },
  { value: 'long', label: LONG },
];
const stackedIcons = [
  { value: 'static', label: 'Build once (SSG)', icon: renderingModeIcon('static', 13) },
  { value: 'server', label: 'Build on each visit (SSR)', icon: renderingModeIcon('server', 13) },
];
const stackedDescribed = [
  { value: 'static', label: 'Build once (SSG)', icon: renderingModeIcon('static', 13) },
  { value: 'server', label: 'Build on each visit (SSR)', icon: renderingModeIcon('server', 13), disabled: true, description: 'Add a server adapter first.' },
];
const searchable = [
  { value: 'a', label: 'Netlify', icon: <GlobeIcon size={14} /> },
  { value: 'b', label: 'A provider whose name is far too long for the width of this menu to show', icon: <FileIcon size={14} /> },
  { value: 'c', label: 'Vercel', icon: <GlobeIcon size={14} /> },
];
const field = (name, value, options, extra) => (
  <div className={'field-' + name} style={{ width: 220 }}>
    <Dropdown value={value} options={options} menuClassName={'menu-' + name} livePreview={false} onChange={() => {}} {...extra} />
  </div>
);
createRoot(document.getElementById('root')).render(
  <div style={{ display: 'flex', flexDirection: 'column', gap: 16, width: 240 }}>
    {field('line-icons', 'server', lineIcons, {})}
    {field('line-plain', 'pnpm', linePlain, {})}
    {field('stacked-icons', 'server', stackedIcons, { optionLayout: 'stacked' })}
    {field('stacked-described', 'static', stackedDescribed, { optionLayout: 'stacked' })}
    {field('searchable-icons', 'b', searchable, { searchable: true })}
  </div>,
);
`;

const PROBE = `const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const path = require('path');
app.disableHardwareAcceleration();
app.on('window-all-closed', () => app.quit());
const { MOTION_SETTLED_EXPRESSION, pollUntil, waitFor } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
process.on('unhandledRejection', (error) => {
  console.error('probe failed: ' + String((error && error.stack) || error));
  app.exit(1);
});
const FIELDS = ${JSON.stringify(FIELDS)};
const BOX = \`const box = (element) => {
  if (!element) { return undefined; }
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) { return undefined; }
  return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
};\`;
const MEASURE_MENU = \`((selector) => {
  \${BOX}
  const popup = document.querySelector(selector);
  return [...popup.querySelectorAll('.dd-option')].map((row) => {
    const icon = row.querySelector('.dd-icon:not(.dd-icon-spacer) svg');
    return {
      text: row.querySelector('.dd-option-label').textContent,
      row: box(row),
      icon: box(icon),
      iconSlot: box(row.querySelector('.dd-icon')),
      label: box(row.querySelector('.dd-option-label')),
      description: box(row.querySelector('.dd-description')),
      check: box(row.querySelector('.dd-check svg')),
      hint: box(row.querySelector('.dd-hint')),
      highlighted: row.classList.contains('highlight'),
    };
  });
})\`;
const MEASURE_TRIGGER = \`((selector) => {
  \${BOX}
  const trigger = document.querySelector(selector + ' .dd-trigger');
  return {
    trigger: box(trigger),
    icon: box(trigger.querySelector('.dd-icon svg')),
    label: box(trigger.querySelector('.dd-label')),
    chevron: box(trigger.querySelector('.dd-chevron svg')),
  };
})\`;
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 520, height: 720, backgroundColor: '#191919', webPreferences: { backgroundThrottling: false } });
  await win.loadURL('file://' + path.join(__dirname, 'index.html'));
  const run = (code) => win.webContents.executeJavaScript(code);
  await waitFor({ what: 'the fields drawn', read: () => run("document.querySelectorAll('.dd-trigger').length"), until: (count) => count === FIELDS.length });
  const out = { triggers: {}, menus: {} };
  for (const name of FIELDS) {
    out.triggers[name] = await run(MEASURE_TRIGGER + "('.field-" + name + "')");
    await run("document.querySelector('.field-" + name + " .dd-trigger').click()");
    await waitFor({ what: name + ' menu drawn', read: () => run("document.querySelectorAll('.menu-" + name + " .dd-option').length"), until: (count) => count > 1 });
    await pollUntil({ what: name + ' menu settled', read: () => run(MOTION_SETTLED_EXPRESSION), until: (settled) => settled });
    // The pointer highlights the second row, so the highlighted state is measured beside the resting ones.
    await run("(() => { const row = document.querySelectorAll('.menu-" + name + " .dd-option')[1]; const box = row.getBoundingClientRect(); for (const type of ['mouseover', 'mouseenter', 'mousemove']) { row.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: box.left + 4, clientY: box.top + 4 })); } })()");
    await pollUntil({ what: name + ' row highlighted', read: () => run("document.querySelector('.menu-" + name + " .dd-option.highlight') !== null"), until: (lit) => lit });
    out.menus[name] = await run(MEASURE_MENU + "('.menu-" + name + "')");
    if (process.env.STACKI_LAYOUT_SHOT) {
      fs.mkdirSync(process.env.STACKI_LAYOUT_SHOT, { recursive: true });
      const image = await capturePageRetrying(win.webContents);
      fs.writeFileSync(path.join(process.env.STACKI_LAYOUT_SHOT, name + '.png'), image.toPNG());
    }
    await run("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await run("document.querySelector('.menu-" + name + "') && document.querySelector('.field-" + name + " .dd-trigger').click()");
    await waitFor({ what: name + ' menu closed', read: () => run("document.querySelector('.menu-" + name + "') === null"), until: (gone) => gone });
  }
  console.log(JSON.stringify(out));
  app.quit();
});`;

const centre = (box) => (box.top + box.bottom) / 2;
const offset = (first, second) => Math.round(Math.abs(centre(first) - centre(second)) * 100) / 100;

// One row: its icon and check on the label's centre line (on the text block's, when a description sits beneath).
const checkRow = (menu, row) => {
  const name = `${menu} "${row.text.slice(0, 24)}"${row.highlighted ? ' (highlighted)' : ''}`;
  const detail = JSON.stringify(row);
  const text = row.description === undefined ? row.label : { top: row.label.top, bottom: row.description.bottom };
  check(`${name}: the label sits inside the row`, row.label.top >= row.row.top && row.label.bottom <= row.row.bottom, detail);
  check(`${name}: the text is centred in the row`, offset(text, row.row) <= CENTRE_TOLERANCE_PX, `${offset(text, row.row)}px ${detail}`);
  if (row.icon !== undefined) {
    check(`${name}: the icon is centred on the label`, offset(row.icon, text) <= CENTRE_TOLERANCE_PX, `${offset(row.icon, text)}px ${detail}`);
    check(`${name}: the icon is left of the label`, row.icon.right <= row.label.left, detail);
  }
  if (row.check !== undefined) {
    check(`${name}: the check is centred on the label`, offset(row.check, text) <= CENTRE_TOLERANCE_PX, `${offset(row.check, text)}px ${detail}`);
    check(`${name}: the check ends the row, after the label`, row.check.left >= row.label.right && row.check.right <= row.row.right, detail);
  }
  if (row.hint !== undefined && row.description === undefined) {
    check(`${name}: the hint is centred on the label`, offset(row.hint, row.label) <= CENTRE_TOLERANCE_PX, `${offset(row.hint, row.label)}px ${detail}`);
  }
};

const checkTrigger = (name, trigger) => {
  const detail = JSON.stringify(trigger);
  check(
    `${name} field: the label is centred in the field`,
    offset(trigger.label, trigger.trigger) <= CENTRE_TOLERANCE_PX,
    `${offset(trigger.label, trigger.trigger)}px ${detail}`,
  );
  check(
    `${name} field: the chevron is centred on the label`,
    offset(trigger.chevron, trigger.label) <= CENTRE_TOLERANCE_PX,
    `${offset(trigger.chevron, trigger.label)}px ${detail}`,
  );
  if (trigger.icon !== undefined) {
    check(
      `${name} field: the icon is centred on the label`,
      offset(trigger.icon, trigger.label) <= CENTRE_TOLERANCE_PX,
      `${offset(trigger.icon, trigger.label)}px ${detail}`,
    );
  }
};

(() => {
  const electronPath = (() => {
    try {
      return require('electron');
    } catch {
      return undefined;
    }
  })();
  if (typeof electronPath !== 'string') {
    console.log('dropdown-icon-alignment: skipped  [needs a Chromium]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/dropdown-icon-alignment');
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
    loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  });
  fs.writeFileSync(
    path.join(directory, 'index.html'),
    `<!doctype html><meta charset=utf-8>${SHEETS.map((file) => `<link rel="stylesheet" href="file://${path.join(ROOT, file)}">`).join('')}<style>body{margin:24px;background:#191919;font-family:system-ui}*,*::before,*::after{transition:none!important;animation:none!important}</style><div id="root"></div><script defer src="entry.js"></script>`,
  );
  fs.writeFileSync(path.join(directory, 'probe.js'), PROBE);
  // The variable must be absent, not empty: on Windows an empty value still counts as set and Electron then runs as plain Node.
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [path.join(directory, 'probe.js')], { encoding: 'utf8', timeout: 120000, env: environment });
  const line = (run.stdout || '').split('\n').find((text) => text.trim().startsWith('{'));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 800));
  } else {
    const { triggers, menus } = JSON.parse(line);
    for (const name of FIELDS) {
      checkTrigger(name, triggers[name]);
      const rows = menus[name];
      check(`${name}: the menu lists its rows`, rows.length >= 2, JSON.stringify(rows));
      check(`${name}: one row is highlighted`, rows.filter((row) => row.highlighted).length === 1, JSON.stringify(rows));
      check(`${name}: one row carries the check`, rows.filter((row) => row.check !== undefined).length === 1, JSON.stringify(rows));
      for (const row of rows) {
        checkRow(name, row);
      }
      // Every icon in a menu takes one box, so the labels after them start at one edge.
      const iconWidths = new Set(rows.filter((row) => row.iconSlot !== undefined).map((row) => row.iconSlot.width));
      check(`${name}: every icon slot is one width`, iconWidths.size <= 1, [...iconWidths].join(', '));
      const labelStarts = new Set(rows.map((row) => Math.round(row.label.left)));
      check(`${name}: every label starts at one edge`, labelStarts.size === 1, [...labelStarts].join(', '));
    }
    for (const name of ['line-icons', 'stacked-icons', 'searchable-icons']) {
      check(
        `${name}: the highlighted row has an icon`,
        menus[name].some((row) => row.highlighted && row.icon !== undefined),
        JSON.stringify(menus[name]),
      );
    }
    check(
      'line-plain: no row draws an icon',
      menus['line-plain'].every((row) => row.icon === undefined),
      JSON.stringify(menus['line-plain']),
    );
    check(
      'stacked-described: a row has a description',
      menus['stacked-described'].some((row) => row.description !== undefined),
      JSON.stringify(menus['stacked-described']),
    );
  }
  if (failures.length) {
    console.error(`dropdown-icon-alignment: ${failures.length} of ${checked} failed\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`dropdown-icon-alignment: ${checked} passed`);
})();

// The Variables panel's List / Tree switch, driven through the real panel.
//
//   node test/renderer/variables/varsPanelTree.test.js
//
// Goal: a project whose stylesheets share one folder sees today's panel, with no switch; a project whose stylesheets
// span folders gets the switch, and its tree is the same files grouped by folder, behaving exactly like the list
// (selecting, opening a file and coming back); which folders are open lasts while the panel is open; the choice is
// remembered per project; and a remembered tree that no longer applies falls back to the list without error.
// Methodology: build two temporary projects, read them with the real main-process scanner (#dist), bundle the panel
// with esbuild and render it in jsdom inside a host that holds the selection the way the app does.

const fs = require('fs');
const os = require('os');
const path = require('path');
const cssVars = require('#dist/electron/project/cssVars.js');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor } = require('../../helpers/waitFor.js');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

function writeFiles(directory, files) {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, rel)), { recursive: true });
    fs.writeFileSync(path.join(directory, rel), text);
  }
}

(async () => {
  const flat = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-vpt-flat-'));
  writeFiles(flat, {
    'src/styles/tokens.css': ':root { --blue: #0af; --ink: #111; }\n',
    'src/styles/motion.css': ':root { --ease: linear; }\n',
  });
  const nested = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-vpt-nested-'));
  writeFiles(nested, {
    // Two rules, so two groups: clicking it opens the file.
    'src/styles/global.css': ':root { --blue: #0af; --ink: #111; }\n.dark { --bg: black; }\n',
    'src/styles/mask/mask.css': ':root { --mask: 1; --mask-size: 2px; }\n',
    'src/styles/animations/fade.css': ':root { --fade: 200ms; }\n',
  });

  const esbuild = require('esbuild');
  const buildDirectory = repoPath('node_modules/.stacki-test');
  fs.mkdirSync(buildDirectory, { recursive: true });
  const bundlePath = path.join(buildDirectory, 'vars-panel-tree.bundle.js');
  await esbuild.build({
    entryPoints: [repoPath('src/features/variables/VariablesPanel.tsx')],
    outfile: bundlePath,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    logLevel: 'silent',
  });

  const { JSDOM } = require('jsdom');
  // A URL, so the window has the local storage the remembered choice lives in.
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  global.window = dom.window;
  global.document = dom.window.document;
  global.navigator = dom.window.navigator;
  global.localStorage = dom.window.localStorage;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  let project = flat;
  dom.window.avb = {
    cssVariables: async () => cssVars.readVariables(project),
    onCssChanged: () => () => {},
  };

  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { act } = require('react');
  const VariablesPanel = require(bundlePath).default;

  const container = dom.window.document.getElementById('root');
  let reactRoot = createRoot(container);
  const all = (selector) => [...container.querySelectorAll(selector)];
  const names = () => all('.cms-collection-name').map((node) => node.textContent);
  const rowNamed = (name) => all('.cms-collection').find((row) => row.querySelector('.cms-collection-name')?.textContent === name);
  const toggle = () => container.querySelector('.variable-view-toggle');
  const segment = (label) => all('.variable-view-toggle button').find((button) => button.getAttribute('aria-label') === label);

  let selected;
  let select;
  function Host() {
    const [value, setValue] = React.useState(undefined);
    selected = value;
    select = setValue;
    return React.createElement(VariablesPanel, {
      project: { path: project },
      place: { openFile: undefined, contextPage: undefined },
      selected: value,
      onSelect: setValue,
    });
  }
  // The panel reads the project once, asynchronously; every later step is a synchronous update that act flushes.
  // The scan's answer lands outside act, so the wait polls the page itself, which React updates as it would in the app.
  const render = async () => {
    await act(async () => {
      reactRoot.render(React.createElement(Host));
    });
    await waitFor({ what: 'the panel lists the project', read: names, until: (listed) => listed.length > 0 });
  };
  const click = async (element) =>
    act(async () => {
      element.click();
    });
  const remount = async () => {
    await act(async () => reactRoot.unmount());
    reactRoot = createRoot(container);
    await render();
  };

  // A flat project: today's panel, exactly.
  await render();
  check('a flat project lists its stylesheets', names().join('|') === 'motion.css|tokens.css', names().join('|'));
  check('with no switch', toggle() === null);
  check('and no header actions at all', container.querySelector('.panel-header-actions') === null);
  check('and no folder rows', all('.variable-tree-folder').length === 0);

  // A nested project: the switch, on the list by default.
  project = nested;
  await remount();
  check('a nested project starts on the list', names().join('|') === 'fade.css|global.css|mask.css', names().join('|'));
  check('with the switch in the header', toggle() !== null && container.querySelector('.panel-header-actions .variable-view-toggle') !== null);
  check('named for its two views', segment('List') !== undefined && segment('Tree') !== undefined);
  check('and no native tooltip on it', all('.variable-view-toggle [title]').length === 0);

  await click(segment('Tree'));
  check(
    'the tree starts below the shared folders, subfolders first, all open when small',
    names().join('|') === 'animations|fade.css|mask|mask.css|global.css',
    names().join('|'),
  );
  check(
    'folder rows count every variable under them',
    all('.variable-tree-folder .cms-collection-count')
      .map((node) => node.textContent)
      .join('|') === '1 variable|2 variables',
    all('.variable-tree-folder .cms-collection-count')
      .map((node) => node.textContent)
      .join('|'),
  );
  check(
    'a nested file is indented past a root file',
    parseFloat(rowNamed('fade.css')?.style.paddingInlineStart) > parseFloat(rowNamed('global.css')?.style.paddingInlineStart),
  );
  check('the choice is remembered', (localStorage.getItem('stacki.variablesPanel.view') ?? '').includes('"tree"'));

  await click(rowNamed('animations'));
  check('closing a folder hides its files', !names().includes('fade.css'), names().join('|'));
  check('and keeps its row', rowNamed('animations')?.dataset.open === 'false');

  // Selecting a one-group file in the tree is what it is in the list.
  await click(rowNamed('mask.css'));
  check('a one-group file is selected from the tree', selected?.file === 'src/styles/mask/mask.css', JSON.stringify(selected));
  check('and marked as the open one', rowNamed('mask.css')?.classList.contains('on'));

  // A file selected elsewhere has its folder opened.
  await act(async () => {
    select({ file: 'src/styles/animations/fade.css', index: 0 });
  });
  check('selecting a file opens its folder', names().includes('fade.css') && rowNamed('animations')?.dataset.open === 'true', names().join('|'));

  // Opening a many-group file and coming back keeps the folders as they were.
  await click(rowNamed('mask'));
  check('the mask folder is closed', !names().includes('mask.css'), names().join('|'));
  await click(rowNamed('global.css'));
  check(
    'a many-group file opens from the tree',
    selected?.file === 'src/styles/global.css' && container.querySelector('.panel-header h2')?.textContent === 'global.css',
  );
  check('and its view has no switch', toggle() === null);
  await click(container.querySelector('.panel-header-back'));
  check('backing out returns to the tree', all('.variable-tree-folder').length === 2, names().join('|'));
  check('with the folders as they were', !names().includes('mask.css') && names().includes('fade.css'), names().join('|'));

  // Reopening the panel draws the remembered tree in its first frame.
  await remount();
  check('the panel reopens on the tree', all('.variable-tree-folder').length === 2, names().join('|'));

  await click(segment('List'));
  check('the list is one click back', names().join('|') === 'fade.css|global.css|mask.css' && all('.variable-tree-folder').length === 0, names().join('|'));

  // A remembered tree for a project that no longer spans folders falls back to the list.
  localStorage.setItem('stacki.variablesPanel.view', JSON.stringify([[flat, 'tree']]));
  project = flat;
  await remount();
  check('a tree that no longer applies falls back to the list', names().join('|') === 'motion.css|tokens.css', names().join('|'));
  check('with no switch', toggle() === null);

  await act(async () => reactRoot.unmount());
  fs.rmSync(flat, { recursive: true, force: true });
  fs.rmSync(nested, { recursive: true, force: true });

  if (failures.length) {
    console.error(`\nvars-panel-tree: ${failures.length} failed, ${checked - failures.length} passed\n`);
    console.error(failures.join('\n') + '\n');
    process.exit(1);
  }
  console.log(`vars-panel-tree: ${checked} passed`);
})();

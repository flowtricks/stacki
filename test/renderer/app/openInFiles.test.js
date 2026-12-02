// Goal: the Desktop host behind the CMS forms' "Open as code" (useOpenInFiles, src/app/shell/DesktopFiles.tsx) brings
// the Files panel forward with the file selected and open in its editor, and is withheld from a role without the Files
// panel, so the forms draw no button for it.
//
// Method: bundle the real hook with the real role store and Files state, render it in jsdom inside a probe component
// that records what it returns, switch roles through setActualRole, call it with a project-relative path and read
// back the left tab it asked for and the Files view it left (tree opened down to the file, the file selected, the
// editor on the file as a new opening, so the editor starts at its first line).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/open-in-files.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export { useOpenInFiles } from './src/app/shell/DesktopFiles';",
      "export { setActualRole } from './src/lib/currentRole';",
      "export { filesView } from './src/features/files/filesState';",
      "export { ADMIN_VIEW } from './shared/properties/projectRoles';",
    ].join('\n'),
    resolveDir: path.dirname(repoPath('package.json')),
    loader: 'tsx',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  loader: { '.css': 'empty', '.svg': 'empty' },
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  logLevel: 'silent',
});

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
global.window = dom.window;
for (const name of ['document', 'navigator', 'HTMLElement', 'Element', 'Node', 'getComputedStyle']) {
  Object.defineProperty(global, name, { value: dom.window[name], configurable: true, writable: true });
}
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const host = require(output);

const PROJECT = '/fixture/site';
const CLIENT = {
  id: 'client',
  name: 'Client',
  isAdmin: false,
  editorOff: new Set(),
  features: new Set(['panel:cms']),
  appPermissions: {},
  pinnedApps: [],
  componentRules: [],
};

// Renders the hook for a stand-in shell view and answers what it returned and the tabs it asked for.
async function probe() {
  const tabs = [];
  const seen = { open: undefined };
  const app = { project: { path: PROJECT }, setLeftTab: (tab) => tabs.push(tab) };
  function Probe() {
    seen.open = host.useOpenInFiles(app);
    return undefined;
  }
  const root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(Probe)));
  return { tabs, seen, root };
}

test('with the Files panel, the file opens there: tab, tree, selection and a new editor', async () => {
  host.setActualRole(host.ADMIN_VIEW);
  const { tabs, seen, root } = await probe();
  try {
    assert.equal(typeof seen.open, 'function');
    const before = host.filesView(PROJECT).editor;
    assert.equal(before, undefined, 'no editor is open before');
    await act(async () => {
      seen.open('src/consts.ts');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.deepEqual(tabs, ['files']);
    const view = host.filesView(PROJECT);
    assert.equal(view.editor?.path, 'src/consts.ts');
    assert.equal(view.editor?.dirty, false);
    assert.ok(view.open.has('src'), 'the tree is opened down to the file');
    assert.deepEqual([...view.selected], ['src/consts.ts']);
    assert.equal(view.focused, 'src/consts.ts');
    const opening = view.editor?.opening;
    await act(async () => {
      seen.open('src/content/blog/hello.md');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const next = host.filesView(PROJECT);
    assert.equal(next.editor?.path, 'src/content/blog/hello.md');
    assert.ok(next.open.has('src/content/blog'));
    assert.notEqual(next.editor?.opening, opening, 'another file is a new editor, which starts at its first line');
  } finally {
    await act(async () => root.unmount());
  }
});

test('a role without the Files panel gets nothing to call, so no button is drawn', async () => {
  host.setActualRole(CLIENT);
  const { tabs, seen, root } = await probe();
  try {
    assert.equal(seen.open, undefined);
    assert.deepEqual(tabs, []);
  } finally {
    await act(async () => root.unmount());
    host.setActualRole(host.ADMIN_VIEW);
  }
});

test('a path outside the explorer contract is refused loudly, never opened', async () => {
  host.setActualRole(host.ADMIN_VIEW);
  const { seen, root } = await probe();
  try {
    assert.throws(() => seen.open('../outside.ts'));
    assert.notEqual(host.filesView(PROJECT).editor?.path, '../outside.ts');
  } finally {
    await act(async () => root.unmount());
  }
});

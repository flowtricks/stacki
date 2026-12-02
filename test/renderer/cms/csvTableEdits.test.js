// Goal: a CSV source's table gestures as the table makes them. A cell change is one write and one undo step, and
// undo and redo put the file back and forward byte for byte; a page address that is not one is refused as a toast
// with the address it should be; a column is inserted through the app's own naming dialog, typed, and lands in the
// file and the schema together; a column is deleted only after the app's own confirmation; the column header menu
// offers the file's column changes and keeps the page address column from being deleted (its reason in a tooltip).
// Method: the real hook (useCsvTableEdits.tsx), naming dialog, confirmation host and header menu are bundled with
// esbuild and mounted in jsdom. Their calls pass the real renderer boundary and are answered by the real CSV source
// service from dist over a throwaway project on disk, with the collection described as the config reader describes a
// Stacki CSV source (no Astro runs). The recorder the app's history would get collects the undo steps.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { csvSourceService } = require('#dist/electron/content/sources/csvSourceService.js');
const { newConfigText } = require('#dist/electron/content/sources/csvConfigPatch.js');
const { parseAstroRemoteEdit } = require('#dist/shared/properties/astroContent.js');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor: pollFor } = require('../../helpers/waitFor.js');

const output = repoPath('node_modules/.stacki-test/csv-table-edits.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: [
      "export { useCsvTableEdits, formulaLike } from './src/features/cms/sources/csv/useCsvTableEdits';",
      "export { SourceUndoContext } from './src/features/cms/sources/sourceUndo';",
      "export { HeaderMenu } from './src/features/cms/table/HeaderMenu';",
      "export { ConfirmHost } from './src/ui/ConfirmDialog';",
      "export { subscribeErrorToasts } from './src/ui/errorNotices';",
    ].join('\n'),
    resolveDir: repoPath('.'),
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  loader: { '.css': 'empty' },
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  logLevel: 'silent',
});
const dom = new JSDOM('<!doctype html>', { pretendToBeVisual: true, url: 'http://localhost/' });
global.window = dom.window;
for (const name of [
  'document',
  'navigator',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLDialogElement',
  'Element',
  'Node',
  'localStorage',
  'requestAnimationFrame',
  'cancelAnimationFrame',
]) {
  global[name] = dom.window[name];
}
global.IS_REACT_ACT_ENVIRONMENT = true;
global.ResizeObserver = class {
  observe() {}
  disconnect() {}
};
window.HTMLDialogElement.prototype.showModal ??= function showModal() {
  this.setAttribute('open', '');
};
window.HTMLDialogElement.prototype.close ??= function close() {
  this.removeAttribute('open');
};
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { useCsvTableEdits, formulaLike, SourceUndoContext, HeaderMenu, ConfirmHost, subscribeErrorToasts } = require(output);

const CSV = 'slug,name,order\nanna,Anna,1\nben,Ben,2\n';
const COLLECTION = {
  name: 'team',
  loader: {
    kind: 'file',
    file: 'src/data/team.csv',
    parser: true,
    source: { stacki: 1, kind: 'csv-file', delimiter: 'comma', idColumn: 'slug', header: 'first-row' },
  },
};
const DECLARATION = {
  collection: 'team',
  file: 'src/data/team.csv',
  delimiter: 'comma',
  header: 'first-row',
  idColumn: 'slug',
  fields: [
    { key: 'slug', type: 'text', optional: false },
    { key: 'name', type: 'text', optional: false },
    { key: 'order', type: 'number', optional: false },
  ],
};
const LIST = { documents: [], orderable: false, source: { kind: 'csv-file', access: { kind: 'edit' }, skippedRows: 0, addressField: 'slug' } };

const toasts = [];
subscribeErrorToasts(
  (notice) => toasts.push(notice.message),
  () => undefined,
);
const projects = [];
test.after(() => {
  for (const directory of projects) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function project() {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-csv-table-')));
  projects.push(directory);
  const files = { 'node_modules/astro/package.json': '{"version":"7.4.13"}', 'src/data/team.csv': CSV, 'src/content.config.ts': newConfigText(DECLARATION) };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), text);
  }
  const service = csvSourceService(directory, { collections: async () => [COLLECTION], documentId: (collection, id) => `${collection}.${id}` });
  window.avb = {
    contentRemoteEdit: async ({ request }) => {
      const edit = parseAstroRemoteEdit(request);
      try {
        return { ok: true, value: edit.operation === 'tableEdit' ? service.edit(COLLECTION, edit.gesture) : service.revert(edit.token, edit.direction) };
      } catch (error) {
        return { ok: false, message: error.message };
      }
    },
  };
  return directory;
}

const waitFor = (read, what = 'the table state') =>
  pollFor({
    what,
    read: async () => {
      await act(async () => undefined);
      return read();
    },
    until: (value) => Boolean(value),
  });
const click = (element) => act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
const buttonNamed = (name) => [...document.querySelectorAll('button')].find((button) => button.textContent.trim() === name);
const read = (projectPath, file) => fs.readFileSync(path.join(projectPath, file), 'utf8');

const roots = [];
test.afterEach(async () => {
  for (const root of roots.splice(0)) {
    await act(async () => root.unmount());
  }
  document.body.innerHTML = '';
  toasts.length = 0;
});

// Mounts the hook over the project; `edits.current` is the hook's latest answer.
async function mount(projectPath, recorded) {
  const edits = { current: undefined };
  function Host() {
    const value = useCsvTableEdits({ projectPath, collection: 'team', list: LIST, labelOf: (field) => field, onChanged: () => undefined });
    edits.current = value;
    return React.createElement(React.Fragment, undefined, value.dialog, React.createElement(ConfirmHost));
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () =>
    root.render(React.createElement(SourceUndoContext.Provider, { value: (command) => recorded.push(command) }, React.createElement(Host))),
  );
  return edits;
}

test('a cell change is one write and one undo step; a bad page address is a toast', async () => {
  const projectPath = project();
  const recorded = [];
  const edits = await mount(projectPath, recorded);
  assert.equal(edits.current.active, true);
  await act(async () => {
    await edits.current.cells([
      { row: 'team.anna', field: 'name', value: 'Anna Berg' },
      { row: 'team.ben', field: 'order', value: 5 },
    ]);
  });
  assert.equal(read(projectPath, 'src/data/team.csv'), 'slug,name,order\nanna,Anna Berg,1\nben,Ben,5\n');
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].label, 'Edit table');
  await act(async () => recorded[0].undo());
  assert.equal(read(projectPath, 'src/data/team.csv'), CSV);
  await act(async () => recorded[0].redo());
  assert.equal(read(projectPath, 'src/data/team.csv'), 'slug,name,order\nanna,Anna Berg,1\nben,Ben,5\n');
  let refused;
  await act(async () => {
    refused = await edits.current.cells([{ row: 'team.anna', field: 'slug', value: 'Anna Smith' }]);
  });
  assert.equal(refused, false);
  assert.deepEqual(toasts, ['Page addresses use lower-case letters, numbers and dashes. Try “anna-smith”.']);
  assert.equal(recorded.length, 1, 'a refused gesture is no undo step');
  assert.equal(formulaLike('=SUM(A1)'), true);
  assert.equal(formulaLike('-5'), false);
});

test('a column is inserted through the naming dialog, and deleted after the confirmation', async () => {
  const projectPath = project();
  const recorded = [];
  const edits = await mount(projectPath, recorded);
  await act(async () => edits.current.columnEdits.insert('name', 'right'));
  const input = await waitFor(() => document.querySelector('.csv-column-dialog input'));
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'Website');
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await click(document.querySelector('.csv-column-dialog .dd-trigger'));
  await click(await waitFor(() => [...document.querySelectorAll('.dd-option')].find((option) => option.textContent.includes('Link'))));
  await click(buttonNamed('Save'));
  await waitFor(() => document.querySelector('.csv-column-dialog') === null, 'the dialog closes once saved');
  assert.equal(read(projectPath, 'src/data/team.csv'), 'slug,name,Website,order\nanna,Anna,,1\nben,Ben,,2\n');
  assert.match(read(projectPath, 'src/content.config.ts'), /website: z\.string\(\)\.url\(\)\.optional\(\),/);
  assert.equal(recorded.at(-1).label, 'Change columns');
  // Deleting asks first, in the app's own dialog; Cancel changes nothing.
  edits.current.columnEdits.remove('website');
  await waitFor(() => buttonNamed('Delete column'));
  await click(buttonNamed('Cancel'));
  await waitFor(() => buttonNamed('Delete column') === undefined, 'the confirmation closes');
  assert.match(read(projectPath, 'src/data/team.csv'), /Website/);
  edits.current.columnEdits.remove('website');
  await click(await waitFor(() => buttonNamed('Delete column')));
  await waitFor(() => !read(projectPath, 'src/data/team.csv').includes('Website'), 'the column is deleted');
  assert.equal(read(projectPath, 'src/data/team.csv'), CSV);
  assert.equal(edits.current.columnEdits.fixed.has('slug'), true, 'the page address column is kept');
});

test('the header menu offers the file’s column changes, and not deleting the page address column', async () => {
  const chosen = [];
  const fields = {
    insert: (key, side) => chosen.push(['insert', key, side]),
    rename: (key) => chosen.push(['rename', key]),
    remove: (key) => chosen.push(['remove', key]),
    move: (key, direction) => chosen.push(['move', key, direction]),
    fixed: new Set(['slug']),
  };
  const actions = { sort() {}, filter() {}, group() {}, hide() {}, pin() {}, move() {}, fit() {} };
  const anchor = document.createElement('button');
  document.body.append(anchor);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  const column = { key: 'slug', label: 'slug', icon: undefined, required: true, unique: true, widthPx: 120, align: 'start', kind: 'text', options: [] };
  await act(async () =>
    root.render(React.createElement(HeaderMenu, { anchor, column, index: 1, count: 3, pinned: false, actions, fields, onClose: () => undefined })),
  );
  const row = (label) => [...document.querySelectorAll('[role="menuitem"]')].find((item) => item.querySelector('.menu-label')?.textContent === label);
  for (const label of ['Insert column left', 'Insert column right', 'Rename column', 'Move left in the file', 'Move right in the file', 'Delete column']) {
    assert.ok(row(label), `${label} is offered`);
  }
  assert.equal(row('Delete column').disabled, true);
  await click(row('Insert column right'));
  assert.deepEqual(chosen, [['insert', 'slug', 'right']]);
});

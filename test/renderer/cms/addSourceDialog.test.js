// Goal: the Add source menu and dialog, as a designer meets them. The menu lists a plain collection and every kind
// with a built step (the CSV and sheet link steps now), each with its icon and one line; a site that cannot take sources, or a role
// without CMS settings permission, gets the rows switched off. The dialog opens at once on skeleton rows, reads a
// spreadsheet file the way the generated loader will, says a file it cannot read as a toast naming the line and
// column, marks formula cells with a tooltip, holds Review back while the page address column has gaps, shows every
// file it will write as highlighted code before anything is written, writes exactly that as one undo step, and undoes
// it. A new empty table plans its own file. A content config written as code is look-only, with the file to open.
// Method: the real components are bundled with esbuild and mounted in jsdom. Their calls pass the real renderer
// boundary (src/ipc/remoteSource.ts) and are answered by the real CSV source service from dist, over a throwaway
// project on disk with a stand-in node_modules/astro/package.json (no Astro runs: these steps never need it).
// Toasts are read through the app's own subscription; the undo step through the recorder the host would pass.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { csvSourceService } = require('#dist/electron/content/sources/csvSourceService.js');
const { parseAstroRemoteEdit, parseAstroRemoteRead } = require('#dist/shared/properties/astroContent.js');
const { CSV_LOADER_SOURCE } = require('#dist/shared/properties/dataSources/csv/csvLoaderSource.js');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor: pollFor } = require('../../helpers/waitFor.js');

const output = repoPath('node_modules/.stacki-test/add-source-dialog.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: [
      "export { AddSourceDialog } from './src/features/cms/sources/addSource/AddSourceDialog';",
      "export { AddSourceMenu } from './src/features/cms/sources/AddSourceMenu';",
      "export { SourceUndoContext } from './src/features/cms/sources/sourceUndo';",
      "export { subscribeErrorToasts } from './src/ui/errorNotices';",
      "export { setActualRole } from './src/lib/currentRole';",
      "export { ADMIN_VIEW } from './shared/properties/projectRoles';",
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
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
global.window = dom.window;
for (const name of [
  'document',
  'navigator',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLTextAreaElement',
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
// The test DOM has no modal dialogs; the app's Popup opens one.
window.HTMLDialogElement.prototype.showModal ??= function showModal() {
  this.setAttribute('open', '');
};
window.HTMLDialogElement.prototype.close ??= function close() {
  this.removeAttribute('open');
};
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { AddSourceDialog, AddSourceMenu, SourceUndoContext, subscribeErrorToasts, setActualRole, ADMIN_VIEW } = require(output);

const TEAM_CSV = fs.readFileSync(repoPath('test/fixtures/cmsSources/team.csv'), 'utf8');
const CONFIG = `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const posts = defineCollection({
\tloader: glob({ base: './src/content/posts', pattern: '**/*.md' }),
\tschema: z.object({ title: z.string() }),
});

export const collections = { posts };
`;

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

function project(files, astroVersion = '7.4.13') {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-add-source-')));
  projects.push(directory);
  const all = {
    'node_modules/astro/package.json': JSON.stringify({ name: 'astro', version: astroVersion }),
    'src/content.config.ts': CONFIG,
    'src/data/team.csv': TEAM_CSV,
    'src/data/broken.csv': 'slug,name\n"zed,Zed\n',
    'src/data/sums.csv': 'slug,total\na,=SUM(B1)\nb,4\n',
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), text);
  }
  return directory;
}

// The host: the real service over the project, behind the real request parsers, as content:remoteRead/Edit are.
function host(projectPath) {
  const service = csvSourceService(projectPath, {
    collections: async () => [{ name: 'posts', loader: { kind: 'glob' } }],
    documentId: (collection, id) => `${collection}.${id}`,
  });
  const answer = async (run) => {
    try {
      return { ok: true, value: await run() };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  };
  window.avb = {
    contentRemoteRead: async ({ request }) => {
      const read = parseAstroRemoteRead(request);
      return answer(() =>
        read.operation === 'sourceStart' ? service.start() : read.operation === 'tablePreview' ? service.preview(read.preview) : service.plan(read.plan),
      );
    },
    contentRemoteEdit: async ({ request }) => {
      const edit = parseAstroRemoteEdit(request);
      return answer(() => (edit.operation === 'sourceAdd' ? service.add(edit.spec, edit.revision) : service.revert(edit.token, edit.direction)));
    },
  };
}

const roots = [];
async function render(element) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(element));
  return container;
}
test.afterEach(async () => {
  for (const root of roots.splice(0)) {
    await act(async () => root.unmount());
  }
  document.body.innerHTML = '';
  toasts.length = 0;
});

// Waits for a state the dialog reaches after a host answer, flushing React between polls.
const waitFor = (read, what = 'the dialog state') =>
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
const read = (projectPath, file) => (fs.existsSync(path.join(projectPath, file)) ? fs.readFileSync(path.join(projectPath, file), 'utf8') : undefined);

async function pick(trigger, label) {
  await click(trigger);
  const option = await waitFor(() => [...document.querySelectorAll('.dd-option')].find((each) => each.textContent.includes(label)));
  await click(option);
}

async function type(input, text) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, text);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

test('the menu offers a collection and the CSV source, off with a reason where they cannot be added', async () => {
  setActualRole(ADMIN_VIEW);
  const chosen = [];
  const start = (support) => ({ support, rowOrder: false, config: { kind: 'ready', path: 'src/content.config.ts' }, files: [] });
  await render(
    React.createElement(AddSourceMenu, {
      start: start({ kind: 'supported' }),
      onCollection: () => chosen.push('collection'),
      onSource: (kind) => chosen.push(kind),
    }),
  );
  await click(document.querySelector('button[aria-haspopup="menu"]'));
  const rows = () => [...document.querySelectorAll('[role="menuitem"]')];
  assert.deepEqual(
    rows().map((row) => row.querySelector('.menu-label').textContent),
    ['Collection', 'Spreadsheet file (CSV)', 'Google Sheet or CSV link', 'API (JSON link)', 'Blog or news feed (RSS)'],
  );
  // This window has no REST channel (as Studio has none): the API row is listed, off, and says where it works.
  assert.equal(rows()[3].disabled, true);
  assert.equal(rows()[1].querySelector('.menu-description').textContent, 'A spreadsheet saved in your site. Edit it here.');
  assert.ok(
    rows().every((row) => row.querySelector('svg') !== null),
    'every row has its icon',
  );
  await click(rows()[1]);
  assert.deepEqual(chosen, ['csv-file']);
  for (const root of roots.splice(0)) {
    await act(async () => root.unmount());
  }
  // Astro 4: listed, off.
  await render(
    React.createElement(AddSourceMenu, {
      start: start({ kind: 'unsupported', reason: 'needs-astro-5' }),
      onCollection: () => undefined,
      onSource: () => undefined,
    }),
  );
  await click(document.querySelector('button[aria-haspopup="menu"]'));
  assert.equal(rows()[1].disabled, true);
  assert.equal(rows()[0].disabled, false, 'a plain collection needs no content layer');
  for (const root of roots.splice(0)) {
    await act(async () => root.unmount());
  }
  // A role that may use the CMS but not change its settings.
  setActualRole({ ...ADMIN_VIEW, id: 'editor', name: 'Editor', isAdmin: false, features: new Set(['panel:cms']) });
  await render(React.createElement(AddSourceMenu, { start: start({ kind: 'supported' }), onCollection: () => undefined, onSource: () => undefined }));
  await click(document.querySelector('button[aria-haspopup="menu"]'));
  assert.equal(rows()[1].disabled, true, 'settings:cms is needed to add a source');
  setActualRole(ADMIN_VIEW);
});

test('a CSV file: preview, page addresses, types, review as highlighted code, add as one undo step', async () => {
  const projectPath = project({});
  host(projectPath);
  const recorded = [];
  const added = [];
  await render(
    React.createElement(
      SourceUndoContext.Provider,
      { value: (command) => recorded.push(command) },
      React.createElement(AddSourceDialog, {
        projectPath,
        kind: 'csv-file',
        onOpenFile: undefined,
        onAdded: (name) => added.push(name),
        onClose: () => undefined,
      }),
    ),
  );
  // The first frame is the dialog, with skeleton rows while the project is read.
  assert.ok(document.querySelector('.add-source-dialog'));
  const triggers = () => [...document.querySelectorAll('.add-source-dialog .dd-trigger')];
  await waitFor(() => triggers()[0]);
  await pick(triggers()[0], 'team.csv');
  await waitFor(() => document.querySelector('.csv-preview table'));
  assert.equal(document.querySelectorAll('.csv-preview tbody tr').length, 3);
  assert.equal(document.querySelector('.csv-field input').value, 'team', 'the collection name comes from the file');
  // The suggested page address column is slug, marked in the preview.
  assert.ok([...document.querySelectorAll('.csv-preview th.is-address')].some((th) => th.textContent.includes('slug')));
  // A column with gaps holds the review back, with the count on a warning mark.
  const address = triggers().find((trigger) => trigger.getAttribute('aria-label') === 'Use this column for page addresses');
  await pick(address, 'photo');
  assert.match(document.querySelector('.csv-address-gaps').textContent, /2 rows need an address/);
  assert.equal(buttonNamed('Review changes').disabled, true);
  await pick(address, 'slug');
  assert.equal(document.querySelector('.csv-address-gaps') === null, true, 'the warning mark is gone');
  // A type changed from the codec's guess.
  const orderType = triggers().find((trigger) => trigger.getAttribute('aria-label') === 'Type of order');
  assert.match(orderType.textContent, /Number/);
  await pick(orderType, 'Text');
  await click(buttonNamed('Review changes'));
  await waitFor(() => document.querySelector('.add-source-file'));
  const files = [...document.querySelectorAll('.add-source-file')].map((section) => [
    section.getAttribute('aria-label'),
    section.querySelector('.add-source-file-action').textContent,
  ]);
  assert.deepEqual(files, [
    ['src/content.config.ts', 'Changed'],
    ['src/loaders/table-file.ts', 'New file'],
  ]);
  const configLines = [...document.querySelectorAll('.add-source-file')[0].querySelectorAll('.add-source-line.is-new')].map(
    (line) => line.querySelector('.add-source-line-text').textContent,
  );
  assert.ok(configLines.some((line) => line.includes("tableFile('src/data/team.csv'")));
  assert.ok(
    configLines.some((line) => line.includes('order: z.string().optional(),')),
    'the changed type is in the schema',
  );
  assert.ok(!configLines.some((line) => line.includes('const posts')), 'unchanged lines are not marked');
  assert.equal(read(projectPath, 'src/loaders/table-file.ts'), undefined, 'nothing is written before Add');
  await click(buttonNamed('Add source'));
  await waitFor(() => document.querySelector('.add-source-done'));
  assert.deepEqual(added, ['team']);
  assert.equal(read(projectPath, 'src/loaders/table-file.ts'), CSV_LOADER_SOURCE);
  assert.match(read(projectPath, 'src/content.config.ts'), /team: z\.object|const team = defineCollection/);
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].label, 'Add source');
  await act(async () => recorded[0].undo());
  assert.equal(read(projectPath, 'src/content.config.ts'), CONFIG, 'undo puts the config back');
  assert.equal(read(projectPath, 'src/loaders/table-file.ts'), undefined);
  await act(async () => recorded[0].redo());
  assert.equal(read(projectPath, 'src/loaders/table-file.ts'), CSV_LOADER_SOURCE);
  assert.ok(buttonNamed('Open table'));
});

test('a file the codec refuses is a toast with its line and column; formula cells say so in a tooltip', async () => {
  const projectPath = project({});
  host(projectPath);
  await render(
    React.createElement(AddSourceDialog, { projectPath, kind: 'csv-file', onOpenFile: undefined, onAdded: () => undefined, onClose: () => undefined }),
  );
  const trigger = await waitFor(() => document.querySelector('.add-source-dialog .dd-trigger'));
  await pick(trigger, 'broken.csv');
  await waitFor(() => toasts.length > 0);
  assert.deepEqual(toasts, ['A quote opened on line 2, column 1 is never closed.']);
  assert.equal(document.querySelector('.csv-preview table') === null, true, 'no preview of a file the codec refuses');
  await pick(document.querySelector('.add-source-dialog .dd-trigger'), 'sums.csv');
  await waitFor(() => document.querySelector('.csv-preview table'));
  const formula = document.querySelector('.csv-preview .csv-formula');
  assert.ok(formula, 'the formula cell is marked');
  assert.ok(formula.textContent.startsWith('=SUM(B1)'), 'its value is shown exactly');
  const tip = document.getElementById(formula.getAttribute('aria-describedby'));
  assert.equal(tip?.textContent, 'Spreadsheet apps may treat this as a formula.', 'its tooltip says why');
});

test('a new empty table plans its file, the config and the loader', async () => {
  const projectPath = project({});
  host(projectPath);
  await render(
    React.createElement(AddSourceDialog, { projectPath, kind: 'csv-file', onOpenFile: undefined, onAdded: () => undefined, onClose: () => undefined }),
  );
  await waitFor(() => document.querySelector('[role="tab"]'));
  await click([...document.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === 'A new empty table'));
  await type(document.querySelector('.csv-new-table input'), 'Opening hours');
  const columns = () => [...document.querySelectorAll('.csv-columns li input')];
  await type(columns()[1], 'Day');
  await click(buttonNamed('Add column'));
  await type(columns()[2], 'Opens at');
  await click(buttonNamed('Review changes'));
  await waitFor(() => document.querySelectorAll('.add-source-file').length === 3);
  const sections = [...document.querySelectorAll('.add-source-file')];
  assert.deepEqual(
    sections.map((section) => section.getAttribute('aria-label')),
    ['src/content.config.ts', 'src/loaders/table-file.ts', 'src/data/opening-hours.csv'],
  );
  assert.equal(sections[2].querySelector('.add-source-line-text').textContent, 'slug,Day,Opens at');
  assert.match(sections[0].textContent, /openingHours/);
});

test('a content config written as code is look-only, with the file to open', async () => {
  const projectPath = project({ 'src/content.config.ts': 'export const collections = makeCollections();\n' });
  host(projectPath);
  const opened = [];
  await render(
    React.createElement(AddSourceDialog, {
      projectPath,
      kind: 'csv-file',
      onOpenFile: (file) => opened.push(file),
      onAdded: () => undefined,
      onClose: () => undefined,
    }),
  );
  await waitFor(() => document.querySelector('.add-source-config-code'));
  assert.match(document.querySelector('.add-source-config-code').textContent, /src\/content\.config\.ts.*Set in code/);
  assert.equal(document.querySelector('.add-source-dialog .dd-trigger') === null, true, 'nothing to set up');
  await click(buttonNamed('Open file'));
  assert.deepEqual(opened, ['src/content.config.ts']);
});

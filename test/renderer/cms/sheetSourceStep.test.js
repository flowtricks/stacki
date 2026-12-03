// Goal: the "Google Sheet or CSV link" source as a designer meets it. The Add source step takes a pasted link (a
// pasted link loads at once), says which links work in a tooltip, refuses a bad link with a toast before anything is
// sent and a private sheet with Google's own words, shows the sheet's first rows with the CSV step's controls (header
// row, page address column, types), keeps "Save a copy in the project" on by default with its file in a tooltip,
// reviews every file as highlighted code, and adds them as one undo step. The read-only table's header then has
// Refresh (its tooltip: when the rows were fetched), a quiet "Not updated" tag after a failed attempt, and the sheet's
// menu: Open in Google Sheets (https only, through the app's opener), Replace link…, Remove source. Studio, which does
// not fetch, shows Refresh off with a tooltip pointing to Stacki Desktop.
// Method: the real components are bundled with esbuild and mounted in jsdom. Their calls pass the real renderer
// boundary (src/ipc/sheetSource.ts, remoteSource.ts) and the real request parsers, and are answered by the real sheet
// source service from dist over a throwaway project, fetching from a local HTTPS stand-in for Google through
// safeFetch's test seams (test/helpers/sheetServer.ts). No network, no Astro run.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { sheetSourceService } = require('#dist/electron/content/sources/sheet/sheetSourceService.js');
const { parseAstroRemoteEdit, parseAstroRemoteRead } = require('#dist/shared/properties/astroContent.js');
const { SHEET_LOADER_SOURCE } = require('#dist/shared/properties/cmsSources/sheet/sheetLoaderSource.js');
const { replayStep } = require('#dist/electron/content/sources/sourceSteps.js');
// The sheet stand-in is a TypeScript module; Node loads it with its types stripped.
const { scratchFolder, sheetFetch, startSheetServer } = require('../../helpers/sheetServer.ts');
const { waitFor: waitForState } = require('../../helpers/waitFor.js');
const output = path.resolve('node_modules/.stacki-test/sheet-source-step.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: [
      "export { AddSourceDialog } from './src/features/cms/sources/addSource/AddSourceDialog';",
      "export { AddSourceMenu } from './src/features/cms/sources/AddSourceMenu';",
      "export { ReadOnlyTools } from './src/features/cms/sources/SourceStatus';",
      "export { SourceUndoContext } from './src/features/cms/sources/sourceUndo';",
      "export { subscribeErrorToasts } from './src/ui/errorNotices';",
      "export { setActualRole } from './src/lib/currentRole';",
      "export { ADMIN_VIEW } from './shared/properties/projectRoles';",
    ].join('\n'),
    resolveDir: path.resolve('.'),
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
const globals = globalThis;
globals['window'] = dom.window;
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
  // Node's own `navigator` is a getter: each name is defined, not assigned.
  Object.defineProperty(globalThis, name, { value: Reflect.get(dom.window, name), configurable: true, writable: true });
}
globals['IS_REACT_ACT_ENVIRONMENT'] = true;
globals['ResizeObserver'] = class {
  observe() {}
  disconnect() {}
};
// The test DOM has no modal dialogs; the app's Popup opens one.
const dialogPrototype = dom.window.HTMLDialogElement.prototype;
dialogPrototype.showModal = function showModal() {
  this.setAttribute('open', '');
};
dialogPrototype.close = function close() {
  this.removeAttribute('open');
};
// The bundle and React are loaded as CommonJS, as the app's other renderer suites load them.
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const bundle = require(output);
const { parseSheetLink } = require('#dist/shared/properties/cmsSources/sheet/sheetLink.js');

// The same components as Studio builds them: its adapter says this window never fetches a web source. esbuild runs
// plugins only in its asynchronous build, so the Studio bundle is made inside the test that needs it.
async function studioBundle() {
  const studioOutput = path.resolve('node_modules/.stacki-test/sheet-source-step-studio.cjs');
  await require('esbuild').build({
    stdin: { contents: "export { ReadOnlyTools } from './src/features/cms/sources/SourceStatus';", resolveDir: path.resolve('.'), loader: 'ts' },
    outfile: studioOutput,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    loader: { '.css': 'empty' },
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    logLevel: 'silent',
    plugins: [
      {
        name: 'studio-environment',
        setup(build) {
          build.onLoad({ filter: /src[\\/]ipc[\\/]editorEnvironment\.ts$/ }, (args) => ({
            contents: fs.readFileSync(args.path, 'utf8').replace('export const canFetchWebSources = true;', 'export const canFetchWebSources = false;'),
            loader: 'ts',
          }));
        },
      },
    ],
  });
  return require(studioOutput);
}
const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd';
const SHARE_LINK = `https://docs.google.com/spreadsheets/d/${ID}/edit?usp=sharing#gid=0`;
const PRIVATE_LINK = `https://docs.google.com/spreadsheets/d/private${ID}/edit`;
const ROWS = 'slug,City,Phone,Open\nlondon,London,+44 20,yes\nparis,Paris,,no\n';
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
bundle.subscribeErrorToasts(
  (notice) => toasts.push(notice.message),
  () => undefined,
);
bundle.setActualRole(bundle.ADMIN_VIEW);
async function googleStandIn(context, state) {
  return startSheetServer(context, (request, response) => {
    const host = String(request.headers.host ?? '');
    const url = request.url ?? '';
    if (!state.up) {
      response.writeHead(503);
      response.end();
      return;
    }
    if (host === 'docs.google.com' && url.includes('/private')) {
      response.writeHead(302, { location: 'https://accounts.google.com/v3/signin/identifier' });
      response.end();
      return;
    }
    if (host === 'docs.google.com') {
      response.writeHead(307, { location: 'https://doc-0s-sheets.googleusercontent.com/export/abc?format=csv' });
      response.end();
      return;
    }
    response.writeHead(200, { 'content-type': 'text/csv' });
    response.end(ROWS);
  });
}
function project(context) {
  const directory = scratchFolder(context, 'stacki-sheet-step-');
  const files = {
    'node_modules/astro/package.json': JSON.stringify({ name: 'astro', version: '7.4.13' }),
    'src/content.config.ts': CONFIG,
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), text);
  }
  return directory;
}
// The collections as the config reader would describe them once the sheet source is added (no Astro runs here).
function collectionsOf(projectPath) {
  const sheet = fs.existsSync(path.join(projectPath, 'src/loaders/sheet-link.ts'));
  const exportUrl = `https://docs.google.com/spreadsheets/d/${ID}/export?format=csv&gid=0`;
  return [
    { name: 'posts', loader: { kind: 'glob' } },
    ...(sheet
      ? [
          {
            name: 'locations',
            loader: {
              kind: 'custom',
              name: 'stacki-sheet',
              source: { stacki: 1, kind: 'sheet-link', url: exportUrl, idColumn: 'slug', snapshot: 'src/data/locations.snapshot.csv' },
            },
          },
        ]
      : []),
  ];
}
const opened = [];
// The host: the real service over the project, behind the real request parsers, as content:remoteRead/Edit are.
function host(projectPath, server) {
  const service = sheetSourceService(projectPath, {
    collections: async () => collectionsOf(projectPath),
    fetcher: server === undefined ? undefined : sheetFetch(server.port),
    refreshDevServer: undefined,
    now: Date.now,
  });
  const answer = async (run) => {
    try {
      return { ok: true, value: await run() };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  };
  Reflect.set(dom.window, 'avb', {
    contentRemoteRead: async ({ request }) => {
      const read = parseAstroRemoteRead(request);
      return answer(async () => {
        switch (read.operation) {
          case 'sourceStart':
            return { support: { kind: 'supported' }, rowOrder: false, config: { kind: 'ready', path: 'src/content.config.ts' }, files: [] };
          case 'sourcePlan':
            assert.ok(read.plan.kind === 'add-sheet' || read.plan.kind === 'replace-sheet-link' || read.plan.kind === 'remove');
            return service.plan(read.plan);
          case 'sheetRead':
            return read.request.kind === 'preview' ? service.preview(read.request.preview) : service.status(read.request.collection);
          default:
            return assert.fail(`unexpected read ${read.operation}`);
        }
      });
    },
    contentRemoteEdit: async ({ request }) => {
      const edit = parseAstroRemoteEdit(request);
      if (edit.operation === 'sourceRevert') {
        return answer(async () => {
          const replayed = replayStep(projectPath, edit.token, edit.direction);
          assert.ok(replayed.ok, 'the step replays');
          return { undo: edit.token };
        });
      }
      assert.ok(edit.operation === 'sheetEdit', `unexpected edit ${edit.operation}`);
      return answer(() => service.edit(edit.request));
    },
    openExternal: async (url) => {
      opened.push(url);
      return { ok: true };
    },
  });
}
const roots = [];
async function render(element) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(element));
}
test.afterEach(async () => {
  for (const root of roots.splice(0)) {
    await act(async () => root.unmount());
  }
  document.body.innerHTML = '';
  toasts.length = 0;
});
// The shared bounded poll (test/helpers/waitFor.js); each read first lets one task run inside act, so the sheet
// server's answer and its render land where React expects them.
function waitFor(read, what) {
  return waitForState({
    what,
    read: async () => {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
      return read();
    },
    until: (value) => value !== undefined && value !== null && value !== false,
  });
}
const click = (element) => act(async () => element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
const buttonNamed = (name) => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === name);
const read = (projectPath, file) => (fs.existsSync(path.join(projectPath, file)) ? fs.readFileSync(path.join(projectPath, file), 'utf8') : undefined);
const tipOf = (element) => document.getElementById(element.getAttribute('aria-describedby') ?? '')?.textContent;
async function paste(input, text) {
  await act(async () => {
    const event = new dom.window.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } });
    input.dispatchEvent(event);
  });
}
async function type(input, text) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, text);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
}
test('the menu offers the sheet link with its icon and one line', async () => {
  await render(React.createElement(bundle.AddSourceMenu, { start: undefined, onCollection: () => undefined, onSource: () => undefined }));
  const trigger = document.querySelector('button[aria-haspopup="menu"]');
  assert.ok(trigger);
  await click(trigger);
  const row = [...document.querySelectorAll('[role="menuitem"]')].find((each) => each.textContent?.includes('Google Sheet or CSV link'));
  assert.ok(row, 'the sheet link is offered');
  assert.equal(row.querySelector('.menu-description')?.textContent, 'Rows from a shared Google Sheet. Edit them in Sheets.');
  assert.ok(row.querySelector('svg'), 'with its icon');
});
test('a pasted Google link: preview, the saved copy, review as highlighted code, add as one undo step', async (context) => {
  const server = await googleStandIn(context, { up: true });
  const projectPath = project(context);
  host(projectPath, server);
  const recorded = [];
  await render(
    React.createElement(
      bundle.SourceUndoContext.Provider,
      { value: (command) => recorded.push(command) },
      React.createElement(bundle.AddSourceDialog, {
        projectPath,
        kind: 'sheet-link',
        onOpenFile: undefined,
        onAdded: () => undefined,
        onClose: () => undefined,
      }),
    ),
  );
  const input = await waitFor(() => document.querySelector('.sheet-link-field input'), 'the link field');
  assert.equal(input.placeholder, 'Paste a Google Sheets or CSV link');
  const hint = document.querySelector('.sheet-link-field .settings-info');
  assert.ok(hint, 'the link explains itself in a tooltip, not a paragraph');
  assert.match(tipOf(hint) ?? '', /Anyone with the link can view.*publish it to the web.*Only public data: no sign-in, no keys\./);
  // A bad link is a toast before anything is sent.
  await paste(input, 'http://docs.google.com/spreadsheets/d/x/edit');
  await waitFor(() => toasts.length > 0, 'the refusal');
  assert.deepEqual(toasts, ['Only https:// links work here.']);
  assert.equal(server.requests.length, 0);
  // A private sheet: Google's sign-in is never followed; the toast says what to change in Sheets.
  toasts.length = 0;
  await paste(input, PRIVATE_LINK);
  await waitFor(() => toasts.length > 0, 'the private sheet toast');
  assert.deepEqual(toasts, ['This sheet isn’t shared. Set it to ‘Anyone with the link can view’.']);
  // A public sheet loads on paste: rows, the link's kind and tab, the suggested address column.
  toasts.length = 0;
  await type(input, '');
  await paste(input, SHARE_LINK);
  await waitFor(() => document.querySelector('.csv-preview table'), 'the preview');
  assert.equal(document.querySelectorAll('.csv-preview tbody tr').length, 2);
  const kind = document.querySelector('.sheet-link-kind');
  assert.deepEqual([...(kind?.querySelectorAll(':scope > span') ?? [])].map((span) => span.textContent).slice(0, 2), ['Google Sheet', 'Tab 0']);
  assert.equal(tipOf(kind ?? document.body), 'To use another tab, open it in Google Sheets and copy the link again.');
  assert.ok([...document.querySelectorAll('.csv-preview th.is-address')].some((th) => th.textContent?.includes('slug')));
  assert.equal(buttonNamed('Load again')?.disabled, false);
  // The name is the person's to give (a Google sheet's link does not carry it); Review waits for it.
  assert.equal(buttonNamed('Review changes')?.disabled, true);
  const name = document.querySelector('.sheet-step label.csv-field input');
  assert.ok(name);
  await type(name, 'locations');
  // The saved copy: on by default, its file in the tooltip.
  const snapshot = document.querySelector('.sheet-step .source-switch-row');
  assert.ok(snapshot);
  assert.equal(snapshot.querySelector('[role="switch"]')?.getAttribute('aria-checked'), 'true');
  assert.match(tipOf(snapshot.querySelector('.tip-anchor') ?? document.body) ?? '', /src\/data\/locations\.snapshot\.csv/);
  await click(buttonNamed('Review changes') ?? document.body);
  await waitFor(() => document.querySelector('.add-source-file'), 'the review');
  assert.deepEqual(
    [...document.querySelectorAll('.add-source-file')].map((section) => [
      section.getAttribute('aria-label'),
      section.querySelector('.add-source-file-action')?.textContent,
    ]),
    [
      ['src/content.config.ts', 'Changed'],
      ['src/loaders/table-file.ts', 'New file'],
      ['src/loaders/sheet-link.ts', 'New file'],
      ['src/data/locations.snapshot.csv', 'New file'],
    ],
  );
  assert.equal(read(projectPath, 'src/loaders/sheet-link.ts'), undefined, 'nothing is written before Add');
  await click(buttonNamed('Add source') ?? document.body);
  await waitFor(() => document.querySelector('.add-source-done'), 'the done step');
  assert.equal(read(projectPath, 'src/loaders/sheet-link.ts'), SHEET_LOADER_SOURCE);
  assert.equal(read(projectPath, 'src/data/locations.snapshot.csv'), ROWS);
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0]?.label, 'Add source');
  await act(async () => recorded[0]?.undo());
  assert.equal(read(projectPath, 'src/content.config.ts'), CONFIG, 'undo puts the config back');
  assert.equal(read(projectPath, 'src/loaders/sheet-link.ts'), undefined);
});
async function added(context, state) {
  const server = await googleStandIn(context, state);
  const projectPath = project(context);
  host(projectPath, server);
  const service = sheetSourceService(projectPath, {
    collections: async () => collectionsOf(projectPath),
    fetcher: sheetFetch(server.port),
    refreshDevServer: undefined,
    now: Date.now,
  });
  const spec = {
    collection: 'locations',
    link: SHARE_LINK,
    delimiter: 'comma',
    header: 'first-row',
    idColumn: 'slug',
    fields: ['slug', 'City', 'Phone', 'Open'].map((column) => ({ column, type: 'text' })),
    snapshot: 'save',
  };
  await service.preview({ link: SHARE_LINK, fetch: 'again', delimiter: 'detect', header: 'first-row' });
  const plan = await service.plan({ kind: 'add-sheet', spec });
  assert.ok(plan.kind === 'plan');
  await service.edit({ kind: 'add', spec, revision: plan.revision });
  return { projectPath, server };
}
// The header as the listing draws it: the source's address and its last fetch come with the rows (webRefresh.ts).
function tools(projectPath, from = bundle) {
  const link = parseSheetLink(SHARE_LINK);
  assert.ok(link.ok);
  const web = { url: link.value.exportUrl, fetchedAtMs: Date.now(), stale: false };
  return React.createElement(from.ReadOnlyTools, {
    access: { kind: 'read', reason: 'Rows come from a sheet.', errored: false, refresh: { projectPath, collection: 'locations', kind: 'sheet-link', web } },
  });
}
test('the table header: Refresh with its last fetch, a stale tag after a failure, and the sheet’s menu', async (context) => {
  const state = { up: true };
  const { projectPath } = await added(context, state);
  await render(tools(projectPath));
  const refresh = await waitFor(() => {
    const button = document.querySelector('.cms-source-refresh[aria-label^="Refresh"]');
    return button?.getAttribute('data-tooltip')?.startsWith('Last fetched') === true ? button : undefined;
  }, 'the Refresh tooltip');
  assert.match(refresh.getAttribute('data-tooltip') ?? '', /^Last fetched /);
  assert.equal(document.querySelector('.cms-web-stale-tag') === null, true, 'no stale tag while the rows are fresh');
  // A failed attempt: a toast, the rows kept, and the quiet stale tag with its reason in a tooltip.
  state.up = false;
  await click(refresh);
  await waitFor(() => document.querySelector('.cms-web-stale-tag'), 'the stale tag');
  assert.ok(
    toasts.some((toast) => /503/.test(toast)),
    toasts.join(' | '),
  );
  const tag = document.querySelector('.cms-web-stale-tag');
  assert.ok(tag?.textContent?.startsWith('Not updated'));
  assert.match(tipOf(tag ?? document.body) ?? '', /^Couldn’t update\. Showing data from /);
  assert.ok(document.querySelector('.cms-source-refresh.is-stale'), 'Refresh is tinted');
  // A second click inside 30 s: the host's own sentence.
  toasts.length = 0;
  await click(document.querySelector('.cms-source-refresh[aria-label^="Refresh"]') ?? document.body);
  await waitFor(() => toasts.length > 0, 'the rate limit toast');
  assert.match(toasts[0] ?? '', /Try again in \d+ seconds\./);
  // The menu every web kind shares, with the sheet's rows: open it in Google Sheets (https, through the app's
  // opener), replace the link, remove the source.
  const more = document.querySelector('button[aria-label="Source options"]');
  assert.ok(more);
  await click(more);
  const rows = [...document.querySelectorAll('[role="menuitem"]')];
  assert.deepEqual(
    rows.map((row) => row.querySelector('.menu-label')?.textContent),
    ['Open in Google Sheets', 'Replace link…', 'Remove source…'],
  );
  await click(rows[0] ?? document.body);
  await waitFor(() => opened.length > 0, 'the browser to open');
  assert.deepEqual(opened, [`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`]);
  await click(more);
  await click([...document.querySelectorAll('[role="menuitem"]')][1] ?? document.body);
  const replace = await waitFor(() => document.querySelector('.add-source-dialog'), 'the Replace link dialog');
  assert.match(replace.querySelector('h4')?.textContent ?? '', /Replace the link for Locations/);
  assert.equal(buttonNamed('Replace link')?.disabled, true, 'nothing to replace before a link is loaded');
});
test('Studio does not fetch: Refresh is off and its tooltip points to Stacki Desktop', async (context) => {
  const { projectPath } = await added(context, { up: true });
  host(projectPath, undefined);
  await render(tools(projectPath, await studioBundle()));
  const off = await waitFor(() => document.querySelector('.cms-source-refresh[disabled]'), 'Refresh off');
  assert.equal(off.disabled, true);
  const anchor = off.closest('.tip-anchor');
  assert.ok(anchor);
  assert.match(tipOf(anchor) ?? '', /^Last fetched .*\. Works in Stacki Desktop$/);
  // Studio changes no web source: the menu keeps only Open.
  await click(document.querySelector('button[aria-label="Source options"]') ?? document.body);
  assert.deepEqual(
    [...document.querySelectorAll('[role="menuitem"]')].map((row) => row.querySelector('.menu-label')?.textContent),
    ['Open in Google Sheets'],
  );
});

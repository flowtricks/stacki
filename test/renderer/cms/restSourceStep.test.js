// Goal: the API (REST) source as a designer meets it, and the key staying out of sight. The step opens on the
// address and key fields; Get sample shows the host it fetched from, the lists, the fields with their guessed types,
// the suggested page address field and the first items; with a key, "Save a copy in the project" starts off and its
// tooltip says why. A key name or value it refuses is a toast naming the rule, never the text. Review shows every
// file as highlighted code and the key only as a masked `.env` line; Add writes it as one undo step, saves the key
// to `.env` and warns (with the fix one click away) when Git does not ignore `.env`. The table's header then offers
// Edit connection (the key shown only as "Saved in .env", with Replace) and Remove source (key and copy kept unless
// asked). At no point after the step does the page hold the key's text.
// Method: the real components are bundled with esbuild and mounted in jsdom. Their calls pass the real renderer
// boundaries (src/ipc/remoteSource.ts, rest/restBridge.ts) and are answered by the real services from dist over a
// throwaway project whose node_modules link Studio's astro and rolldown (the real config reader runs), and an HTTPS
// stand-in API on 127.0.0.1 reached through safeFetch's test seams. No network, no installed browser.
const test = require('node:test');
const assert = require('node:assert/strict');
const https = require('node:https');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor: pollFor } = require('../../helpers/waitFor.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

process.env['STACKI_SAFE_FETCH_TEST_SEAMS'] = '1';
const { createTestSafeFetch } = require('#dist/electron/lib/safeFetch/safeFetchTesting.js');
const { restSourceService } = require('#dist/electron/content/sources/rest/restSourceService.js');
const { planRestSource } = require('#dist/electron/content/sources/rest/restSourcePlan.js');
const { csvSourceService } = require('#dist/electron/content/sources/csvSourceService.js');
const { readContentConfig, stopAllServices } = require('#dist/electron/content/contentConfig.js');
const { parseContentConfig } = require('#dist/electron/app/mainValidation.js');
const { parseAstroRemoteEdit, parseAstroRemoteRead } = require('#dist/shared/properties/astroContent.js');
const { parseRestRequest } = require('#dist/shared/properties/cmsSources/rest/restSourceContract.js');

const STUDIO_MODULES = repoPath('studio/node_modules');
const REAL = ['astro', 'rolldown'].every((name) => fs.existsSync(path.join(STUDIO_MODULES, name, 'package.json')));
const realOnly = REAL ? {} : { skip: 'studio/node_modules has no astro and rolldown (run npm --prefix studio ci)' };
const KEY = 'sk_step_5e1f_DO_NOT_LEAK';
const CERTIFICATES = JSON.parse(fs.readFileSync(repoPath('test/fixtures/safeFetch/certificates.json'), 'utf8'));
const PRODUCTS = [
  { slug: 'mug', title: 'Mug', price: 12.5, photo: 'https://cdn.example.com/mug.jpg', maker: { name: 'Ann' } },
  { slug: 'cup', title: 'Cup', price: 8, photo: 'https://cdn.example.com/cup.jpg', maker: { name: 'Bo' } },
];

const output = repoPath('node_modules/.stacki-test/rest-source-step.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: [
      "export { AddSourceDialog } from './src/features/cms/sources/addSource/AddSourceDialog';",
      // The app registers each kind's step where the CMS panel loads its menu.
      "export { registeredKinds } from './src/features/cms/sources/addSource/registeredSteps';",
      // Every web kind's header menu is the shared one, filled with the kind's own rows.
      "export { WebSourceMenu } from './src/features/cms/sources/web/WebSourceMenu';",
      "export { REST_ACTIONS } from './src/features/cms/sources/rest/registerRestSource';",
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
window.HTMLDialogElement.prototype.showModal ??= function showModal() {
  this.setAttribute('open', '');
};
window.HTMLDialogElement.prototype.close ??= function close() {
  this.removeAttribute('open');
};
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { AddSourceDialog, WebSourceMenu, REST_ACTIONS, SourceUndoContext, subscribeErrorToasts, setActualRole, ADMIN_VIEW } = require(output);

const toasts = [];
subscribeErrorToasts(
  (notice) => toasts.push(notice),
  () => undefined,
);
const projects = [];
let server;
let port = 0;
test.before(async () => {
  server = https.createServer({ cert: CERTIFICATES.leafCertificate, key: CERTIFICATES.leafKey }, (request, response) => {
    const ok = request.headers['authorization'] === `Bearer ${KEY}`;
    response.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' });
    response.end(JSON.stringify(ok ? { data: { items: PRODUCTS } } : { error: 'no' }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});
test.after(async () => {
  stopAllServices();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  for (const directory of projects) {
    removeFolder(directory);
  }
});

function project() {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-rest-step-')));
  projects.push(directory);
  const files = {
    'package.json': JSON.stringify({ name: 'fixture', private: true, type: 'module' }),
    'src/content.config.ts': [
      "import { defineCollection } from 'astro:content';",
      "import { glob } from 'astro/loaders';",
      "import { z } from 'astro/zod';",
      '',
      "const posts = defineCollection({ loader: glob({ base: './src/content/posts', pattern: '**/*.md' }), schema: z.object({ title: z.string() }) });",
      '',
      'export const collections = { posts };',
      '',
    ].join('\n'),
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), text);
  }
  fs.mkdirSync(path.join(directory, 'node_modules'));
  for (const name of ['astro', 'rolldown']) {
    fs.symlinkSync(path.join(STUDIO_MODULES, name), path.join(directory, 'node_modules', name), 'dir');
  }
  return directory;
}

// The host, as main and the content handlers answer: the real services behind the real request parsers.
function host(projectPath) {
  const readConfig = async () => parseContentConfig(await readContentConfig(projectPath, { force: true }));
  const fetcher = createTestSafeFetch({
    resolve: async () => [{ address: '93.184.216.34', family: 4 }],
    dial: () => ({ host: '127.0.0.1', port }),
    ca: CERTIFICATES.testCa,
  });
  const rest = restSourceService(projectPath, {
    collections: async () => (await readConfig()).collections ?? [],
    fetcher,
    // Git does not ignore .env here: the add warns, with the fix one click away.
    git: async () => {
      throw Object.assign(new Error('no'), { code: 1 });
    },
    now: Date.now,
    devRefresh: undefined,
  });
  const csv = csvSourceService(projectPath, {
    collections: async () => (await readConfig()).collections ?? [],
    documentId: (collection, id) => `${collection}.${id}`,
  });
  const answer = async (run) => {
    try {
      return { ok: true, value: await run() };
    } catch (error) {
      return { ok: false, message: error.problem?.message ?? error.message };
    }
  };
  const sent = [];
  window.avb = {
    contentRemoteRead: async ({ request }) => {
      const read = parseAstroRemoteRead(request);
      if (read.operation === 'sourceStart') {
        return answer(() => csv.start());
      }
      assert.equal(read.operation, 'sourcePlan');
      return answer(() =>
        read.plan.kind === 'add-csv' || read.plan.kind === 'remove'
          ? csv.plan(read.plan)
          : planRestSource(projectPath, read.plan, async () => (await readConfig()).collections ?? []),
      );
    },
    contentRemoteEdit: async ({ request }) => {
      const edit = parseAstroRemoteEdit(request);
      return answer(() => csv.revert(edit.token, edit.direction));
    },
    restSourceRequest: async ({ request }) => {
      const parsed = parseRestRequest(request);
      sent.push(parsed.operation);
      return answer(() => {
        switch (parsed.operation) {
          case 'start':
            return rest.start();
          case 'preview':
            return rest.preview(parsed.preview);
          case 'add':
            return rest.add(parsed.spec, parsed.revision, parsed.keyValue);
          case 'connection':
            return rest.connection(parsed.collection);
          case 'edit':
            return rest.edit(parsed.collection, parsed.spec, parsed.revision, parsed.keyValue);
          default:
            throw new Error(`not in this test: ${parsed.operation}`);
        }
      });
    },
  };
  return { sent };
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

const waitFor = (read, what = 'the step state') =>
  pollFor({
    what,
    read: async () => {
      await act(async () => undefined);
      return read();
    },
    until: (value) => Boolean(value),
    timeoutMs: 20_000,
  });
const click = (element) => act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
const buttonNamed = (name) => [...document.querySelectorAll('button')].find((button) => button.textContent.trim() === name);
async function type(input, text) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, text);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
async function pick(trigger, label) {
  await click(trigger);
  const option = await waitFor(() => [...document.querySelectorAll('.dd-option')].find((each) => each.textContent.includes(label)), `the option ${label}`);
  await click(option);
}
const read = (projectPath, file) => (fs.existsSync(path.join(projectPath, file)) ? fs.readFileSync(path.join(projectPath, file), 'utf8') : undefined);
// The page's text and markup, without the one field the person is typing the key into.
const pageWithoutKeyField = () => {
  const clone = document.body.cloneNode(true);
  for (const input of clone.querySelectorAll('input[type="password"]')) {
    input.remove();
  }
  return clone.innerHTML;
};

test('add an API with a key: sample, fields, review with a masked key, one undo step, .env warning', realOnly, async () => {
  setActualRole(ADMIN_VIEW);
  const projectPath = project();
  const { sent } = host(projectPath);
  const recorded = [];
  await render(
    React.createElement(
      SourceUndoContext.Provider,
      { value: (command) => recorded.push(command) },
      React.createElement(AddSourceDialog, { projectPath, kind: 'rest-api', onOpenFile: undefined, onAdded: () => undefined, onClose: () => undefined }),
    ),
  );
  const address = await waitFor(() => document.querySelector('.rest-step input[type="url"]'), 'the address field');
  await type(address, `https://data.example.com:${port}/v1/products`);
  // A key placement that needs a name, with a bad name: a toast naming the rule, nothing sent.
  await pick(document.querySelector('.rest-key .dd-trigger'), 'Key in a header you name');
  const [headerName] = [...document.querySelectorAll('.rest-key input:not([type="password"])')];
  await type(headerName, 'Bad Header');
  await type(document.querySelector('.rest-key input[type="password"]'), KEY);
  await click(buttonNamed('Get sample'));
  assert.equal(toasts.at(-1)?.message, 'Use letters, digits and hyphens for the header name.');
  assert.deepEqual(sent, ['start'], 'nothing was fetched with a refused name');
  // The Authorization header: the sample arrives.
  await pick(document.querySelector('.rest-key .dd-trigger'), 'Key in the Authorization header');
  await click(buttonNamed('Get sample'));
  await waitFor(() => document.querySelector('.rest-preview'), 'the sample');
  assert.equal(document.querySelector('.rest-host').textContent, `From data.example.com:${port}`);
  const headings = [...document.querySelectorAll('.rest-preview th .csv-preview-name')].map((cell) => cell.textContent);
  assert.deepEqual(headings, ['slug', 'title', 'price', 'photo', 'maker.name']);
  assert.ok(document.querySelector('.rest-preview th.is-address'), 'the suggested page address field is marked');
  const snapshot = document.querySelector('.rest-step .source-switch-row [role="switch"]');
  assert.equal(snapshot.getAttribute('aria-checked'), 'false', 'with a key, no copy by default');
  assert.ok(
    document.querySelector('.rest-step .source-switch-row .tip-anchor .info-hint-text')?.textContent.startsWith('Off because this API needs a key'),
    'its reason is a tooltip',
  );
  assert.equal(document.querySelectorAll('.rest-step p').length, 0, 'no paragraph is appended under a control');
  await type(document.querySelector('.rest-step .csv-field input:not([type])') ?? document.querySelector('.rest-step input[placeholder="Team"]'), 'products');
  await click(buttonNamed('Review changes'));
  await waitFor(() => document.querySelector('.add-source-file'), 'the review');
  const files = [...document.querySelectorAll('.add-source-file')].map((file) => file.getAttribute('aria-label'));
  assert.deepEqual(files, ['src/content.config.ts', 'src/loaders/rest-json.ts', '.env']);
  assert.match(document.querySelector('section[aria-label=".env"]').textContent, /STACKI_API_PRODUCTS=••••••••/);
  assert.equal(document.body.innerHTML.includes(KEY), false, 'the review never shows the key');
  await click(buttonNamed('Add source'));
  await waitFor(() => document.querySelector('.add-source-done'), 'the done step');
  assert.match(document.querySelector('.add-source-done h3').textContent, /products is ready\. Its rows come from the web/);
  assert.equal(recorded.length, 1, 'one undo step');
  assert.match(read(projectPath, '.env'), new RegExp(`STACKI_API_PRODUCTS=${KEY}`));
  for (const file of ['src/content.config.ts', 'src/loaders/rest-json.ts', '.stacki/preview/sources/products.json']) {
    assert.equal(read(projectPath, file)?.includes(KEY), false, `${file} never holds the key`);
  }
  const warning = toasts.find((notice) => notice.kind === 'warning');
  assert.equal(warning?.message, '.env isn’t ignored by Git, so the key could be committed with your site.');
  assert.equal(warning?.recovery?.[0]?.label, 'Add .env to .gitignore');
  assert.equal(
    toasts.some((notice) => notice.message.includes(KEY)),
    false,
    'no toast holds the key',
  );
});

test('Edit connection shows the key only as saved, with Replace; Remove keeps the key and copy unless asked', realOnly, async () => {
  setActualRole(ADMIN_VIEW);
  const projectPath = project();
  host(projectPath);
  // The source as an earlier add left it.
  const rest = window.avb.restSourceRequest;
  const spec = {
    collection: 'products',
    url: `https://data.example.com:${port}/v1/products`,
    itemsPath: 'data.items',
    key: { kind: 'bearer', env: 'STACKI_API_PRODUCTS' },
    idField: 'slug',
    fields: [
      { key: 'slug', path: ['slug'], kind: 'value', type: 'text' },
      { key: 'title', path: ['title'], kind: 'value', type: 'text' },
    ],
    snapshot: 'none',
  };
  const plan = await window.avb.contentRemoteRead({ projectPath, request: { operation: 'sourcePlan', plan: { kind: 'add-rest', spec, key: 'typed' } } });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  const added = await rest({ projectPath, request: { operation: 'add', spec, revision: plan.value.revision, keyValue: KEY } });
  assert.equal(added.ok, true, JSON.stringify(added));
  const web = { url: spec.url, fetchedAtMs: undefined, stale: false };
  await render(React.createElement(WebSourceMenu, { projectPath, collection: 'products', web, actions: REST_ACTIONS }));
  const menuButton = () => document.querySelector('button[aria-haspopup="menu"].cms-source-refresh');
  await click(menuButton());
  await click(
    await waitFor(() => [...document.querySelectorAll('button, [role="menuitem"]')].find((row) => row.textContent.trim() === 'Edit connection…'), 'the menu'),
  );
  await waitFor(() => document.querySelector('.rest-key-saved-mark'), 'the saved key');
  assert.equal(document.querySelector('.rest-key-saved-mark').textContent, 'Saved in .env');
  assert.equal(document.querySelector('.rest-key input[type="password"]') === null, true, 'no key field until Replace');
  await waitFor(() => document.querySelector('.rest-preview'), 'a fresh sample with the saved key');
  assert.equal(document.body.innerHTML.includes(KEY), false, 'the saved key is never on the page');
  await click(buttonNamed('Replace'));
  assert.ok(document.querySelector('.rest-key input[type="password"]'), 'Replace opens an empty key field');
  assert.equal(document.querySelector('.rest-key input[type="password"]').value, '');
  assert.equal(pageWithoutKeyField().includes(KEY), false);
  await click(buttonNamed('Cancel'));
  // Remove: both choices start off, so the review touches neither .env nor a copy; asking adds the masked line.
  await click(menuButton());
  await click(
    await waitFor(() => [...document.querySelectorAll('button, [role="menuitem"]')].find((row) => row.textContent.trim() === 'Remove source…'), 'the menu'),
  );
  await waitFor(() => document.querySelector('.add-source-file'), 'the removal plan');
  const switches = [...document.querySelectorAll('.ui-switch-row [role="switch"]')];
  assert.deepEqual(
    switches.map((each) => each.getAttribute('aria-checked')),
    ['false', 'false'],
  );
  const shown = () => [...document.querySelectorAll('.add-source-file')].map((file) => file.getAttribute('aria-label'));
  assert.deepEqual(shown(), ['src/content.config.ts', 'src/loaders/rest-json.ts']);
  await click(switches[0]);
  await waitFor(() => shown().includes('.env'), 'the key line in the removal');
  assert.match(document.querySelector('section[aria-label=".env"]').textContent, /STACKI_API_PRODUCTS=/);
  assert.equal(document.body.innerHTML.includes(KEY), false, 'removal never shows the key');
});

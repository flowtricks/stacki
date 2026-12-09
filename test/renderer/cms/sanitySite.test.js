// Goal: a site that already uses Sanity shows a "Sanity · Not connected" row in the CMS panel with no setup, and
// opening it lists the schema's collections and, under each, its fields with their kinds, what the schema builds in
// code, and the files that could not be read; the only way to content is one "Connect to see content" row that opens
// the host's sign-in, and only a saved connection leaves the view. A saved Sanity connection always wins: the row
// hides. A site without Sanity, or a failed read, shows nothing.
// Method: bundle the real SanitySiteSource with esbuild and mount its row and browser in jsdom over a fake preload
// bridge whose `sanitySite` answer and connection list each test sets; read the rows' text, click them, and check
// what the connect render and the callbacks were given.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');

const output = repoPath('node_modules/.stacki-test/sanity-site.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
const bundled = esbuild.build({
  stdin: {
    contents: `export { SanitySiteRow, SanitySiteBrowser } from './src/features/cms/sanitySite/SanitySiteSource';`,
    resolveDir: repoPath('.'),
    loader: 'ts',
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
installPopupDOM(dom.window);
global.window = dom.window;
for (const name of ['document', 'navigator', 'HTMLElement', 'Element', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent']) {
  global[name] = dom.window[name];
}
global.IS_REACT_ACT_ENVIRONMENT = true;

const SITE = {
  kind: 'detected',
  projectId: 'abc123',
  dataset: 'production',
  studioFolder: 'studio',
  types: [
    {
      name: 'post',
      title: 'Blog posts',
      icon: undefined,
      fields: [
        { name: 'title', title: 'Title', required: true, type: { kind: 'string', options: [] } },
        { name: 'author', title: '', required: false, type: { kind: 'reference', to: ['author'] } },
        { name: 'custom', title: '', required: false, type: undefined },
      ],
      fieldsInCode: { kind: 'some', count: 2 },
    },
    { name: 'siteSettings', title: '', icon: undefined, fields: [], fieldsInCode: { kind: 'all' } },
  ],
  unread: [{ problem: 'no-define-type', file: 'studio/schemaTypes/legacy.js' }],
};
const SANITY_CONNECTION = { id: '00000000-0000-4000-8000-000000000001', kind: 'sanity', label: 'Site', projectId: 'abc123', dataset: 'production' };

let answer = async () => SITE;
let connections = [];
window.avb = {
  sanitySite: async () => answer(),
  cmsConnections: async () => ({ encryption: 'available', connections }),
  onCmsChanged: () => () => undefined,
};

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
let component;
let root;
let projectCount = 0;
test.before(async () => {
  await bundled;
  component = require(output);
});
test.afterEach(async () => {
  await act(async () => root.unmount());
});

// Each mount reads a project of its own, so no test sees another's cached answer.
async function mount(element) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root'));
  await act(async () => root.render(element));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}
function nextProject() {
  projectCount += 1;
  return `/site${projectCount}`;
}
const texts = (selector) => [...document.querySelectorAll(selector)].map((element) => element.textContent);

test('a detected site shows its Sanity row, not connected; a saved Sanity connection hides it', async () => {
  answer = async () => SITE;
  let opened = 0;
  const projectPath = nextProject();
  await mount(React.createElement(component.SanitySiteRow, { projectPath, connections: [], onOpen: () => (opened += 1) }));
  assert.deepEqual(texts('.sanity-site-row'), ['SanityNot connected']);
  await act(async () => document.querySelector('.sanity-site-row').click());
  assert.equal(opened, 1);
  await act(async () => root.unmount());
  await mount(React.createElement(component.SanitySiteRow, { projectPath, connections: [SANITY_CONNECTION], onOpen: () => undefined }));
  assert.equal(document.querySelector('.sanity-site-row') ?? undefined, undefined, 'a connection wins over detection');
});

test('no row for a site without Sanity, or when the read fails', async () => {
  answer = async () => ({ kind: 'none' });
  await mount(React.createElement(component.SanitySiteRow, { projectPath: nextProject(), connections: [], onOpen: () => undefined }));
  assert.equal(document.querySelector('.sanity-site-row') ?? undefined, undefined);
  await act(async () => root.unmount());
  answer = async () => {
    throw new Error('No handler registered');
  };
  await mount(React.createElement(component.SanitySiteRow, { projectPath: nextProject(), connections: [], onOpen: () => undefined }));
  assert.equal(document.querySelector('.sanity-site-row') ?? undefined, undefined);
});

test('the browser lists collections, opens one onto its fields, and reports what it could not read', async () => {
  answer = async () => SITE;
  const opened = [];
  await mount(
    React.createElement(component.SanitySiteBrowser, {
      projectPath: nextProject(),
      onClose: () => undefined,
      onConnected: () => undefined,
      connect: () => undefined,
      onOpenFile: (file) => opened.push(file),
    }),
  );
  assert.deepEqual(texts('.sanity-site-connect'), ['Connect to see content']);
  assert.deepEqual(texts('.sanity-site-type'), ['Blog posts3 fields', 'Site settings']);
  assert.equal(document.querySelector('.sanity-site-field') ?? undefined, undefined, 'collections start closed');
  await act(async () => document.querySelectorAll('.sanity-site-type')[0].click());
  assert.deepEqual(texts('.sanity-site-field'), ['TitlePlain text', 'AuthorReference', 'CustomSet in code', '2 more fields built in code']);
  await act(async () => document.querySelectorAll('.sanity-site-type')[1].click());
  assert.ok(texts('.sanity-site-field').includes('Fields built in code'));
  assert.deepEqual(texts('.sanity-site-unread'), ['studio/schemaTypes/legacy.jsNot read']);
  await act(async () => document.querySelector('.sanity-site-unread').click());
  assert.deepEqual(opened, ['studio/schemaTypes/legacy.js'], 'an unread file opens in the code view');
});

test('connecting opens the host sign-in; only a saved Sanity connection leaves the view', async () => {
  answer = async () => SITE;
  let close;
  let connected = 0;
  const projectPath = nextProject();
  await mount(
    React.createElement(component.SanitySiteBrowser, {
      projectPath,
      onClose: () => undefined,
      onConnected: () => (connected += 1),
      connect: (input) => {
        assert.equal(input.projectPath, projectPath);
        close = input.close;
        return React.createElement('div', { className: 'fake-sign-in' });
      },
      onOpenFile: undefined,
    }),
  );
  assert.equal(document.querySelector('.fake-sign-in') ?? undefined, undefined, 'nothing is asked for until the person asks');
  await act(async () => document.querySelector('.sanity-site-connect').click());
  assert.ok(document.querySelector('.fake-sign-in'));
  connections = [];
  await act(async () => close());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  assert.equal(connected, 0, 'a cancelled sign-in stays here');
  assert.equal(document.querySelector('.fake-sign-in') ?? undefined, undefined);
  await act(async () => document.querySelector('.sanity-site-connect').click());
  connections = [SANITY_CONNECTION];
  await act(async () => close());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  assert.equal(connected, 1, 'a saved connection hands over to the connected view');
});

// Goal: however a plain text edit on the canvas ends, its words are saved or the person is told they were not, and the
// canvas never keeps showing words that are not in the file. The regressions this holds: a rescan while someone was
// typing dropped the words in silence, and a save the editor refused left them on the canvas for up to 20 seconds.
// Method: the two halves on their own. The frame's real text session over a page in JSDOM that carries a source stamp,
// with the messages it posts recorded; and the real useCanvasText hook mounted beside an iframe standing in for the
// canvas, sent the messages the frame posts. Positive space: a close, a new catalog, a patch, a broken composition, a
// rebuilt catalog over the same source. Negative space: a close by a format press, another text's refusal, moved source.
const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { JSDOM } = require('jsdom');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor } = require('../../helpers/waitFor.js');
const { stampComment } = require('#dist/shared/page/previewToken.js');

const FILE = 'src/pages/index.astro';
const CHECKSUM = 'a'.repeat(64);

function bundled(contents) {
  const { outputFiles } = buildSync({
    stdin: { contents, resolveDir: repoPath('.'), loader: 'tsx' },
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    logLevel: 'silent',
    loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"test"' },
  });
  return outputFiles[0].text;
}

const FRAME = bundled(`
import { createCanvasTextSession } from './electron/preload/frameTextSession';
import { matchCanvasText } from './electron/preload/frameTextMatch';
import { announceMapped, canvasTextSourceMatches } from './electron/preload/frameRegions';
globalThis.frame = { createCanvasTextSession, matchCanvasText, announceMapped, canvasTextSourceMatches };
`);

const target = (key, path) => ({
  kind: 'element',
  key,
  path: `${path}.0`,
  parent: path,
  value: 'Hello world',
  label: 'p',
  nested: false,
  tag: 'p',
  siblings: [],
  literal: true,
});
const catalog = (session) => ({ type: 'avb:text-catalog', session, file: FILE, checksum: CHECKSUM, targets: [target('k0', '0')] });

// One paragraph opened for typing, in a page whose stamp names the catalog's source.
async function frameSession(context) {
  const stamp = stampComment({ file: FILE, checksum: CHECKSUM });
  const dom = new JSDOM(`<!doctype html><body>${stamp}<p data-avb-p="0">Hello world</p></body>`, { runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  context.after(() => window.close());
  Object.defineProperty(window, 'crypto', { configurable: true, value: webcrypto });
  window.TextEncoder = TextEncoder;
  window.CSSStyleSheet = class {
    replaceSync() {}
  };
  window.Range.prototype.getBoundingClientRect = () => new window.DOMRect(0, 0, 0, 0);
  window.document.caretRangeFromPoint = () => undefined;
  window.document.adoptedStyleSheets = [];
  window.eval(FRAME);
  const { frame } = window;
  frame.announceMapped();
  await waitFor({ what: 'the page’s source is known', read: () => frame.canvasTextSourceMatches(FILE, CHECKSUM), until: (known) => known });
  const posted = [];
  const canvas = frame.createCanvasTextSession((message) => posted.push(message));
  canvas.receive(catalog('one'));
  const paragraph = window.document.querySelector('p');
  canvas.open(target('k0', '0'), frame.matchCanvasText(target('k0', '0'), paragraph), { clientX: 0, clientY: 0 });
  assert.equal(paragraph.getAttribute('contenteditable'), 'true', 'the text is open');
  return {
    window,
    frame,
    canvas,
    paragraph,
    type: (data) => {
      window.getSelection().collapse(paragraph.firstChild, paragraph.firstChild.data.length);
      const event = new window.InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data });
      event.getTargetRanges = () => [];
      paragraph.dispatchEvent(event);
    },
    say: (data) => window.dispatchEvent(new window.MessageEvent('message', { data })),
    open: () => paragraph.hasAttribute('contenteditable'),
    saves: () => posted.filter((message) => message.type === 'avb:text-save').map(({ session, key, value }) => ({ session, key, value })),
    refusals: () => posted.filter((message) => message.type === 'avb:text-refused').map((message) => message.reason),
  };
}

const SAVED = [{ session: 'one', key: 'k0', value: 'Hello world, typed' }];

test('a catalog rebuilt while someone types saves the words', async (context) => {
  const edit = await frameSession(context);
  edit.type(', typed');
  edit.canvas.receive({ type: 'avb:text-close', session: 'one', action: 'apply' });
  assert.deepEqual(edit.saves(), SAVED);
  edit.canvas.receive(catalog('two'));
  assert.deepEqual([edit.open(), edit.saves()], [false, SAVED], 'saved once');
});

test('a new catalog alone ends the edit and saves the words', async (context) => {
  const edit = await frameSession(context);
  edit.type(', typed');
  edit.canvas.receive(catalog('two'));
  assert.deepEqual([edit.open(), edit.saves()], [false, SAVED]);
});

test('a format press closes the editor without a save: it writes the words itself', async (context) => {
  const edit = await frameSession(context);
  edit.type(', typed');
  edit.canvas.receive({ type: 'avb:text-close', session: 'one', action: 'cancel' });
  assert.deepEqual([edit.open(), edit.saves(), edit.refusals()], [false, [], []]);
  assert.equal(edit.paragraph.textContent, 'Hello world');
});

test('a patch that leaves the text and its source alone leaves the editor open', async (context) => {
  const edit = await frameSession(context);
  edit.type(', typed');
  // As frameTargets does on `avb:morphed`, before the session hears of it: the stamps are being read again.
  edit.frame.announceMapped();
  edit.canvas.reconcile();
  assert.equal(edit.open(), true);
  assert.equal(edit.paragraph.textContent, 'Hello world, typed');
});

test('a patch that replaced the text ends the edit and says the words were not saved', async (context) => {
  const edit = await frameSession(context);
  edit.type(', typed');
  edit.paragraph.replaceChildren(edit.window.document.createTextNode('Rendered again'));
  edit.canvas.reconcile();
  assert.deepEqual([edit.open(), edit.saves(), edit.refusals()], [false, [], ['page-changed']]);
  assert.equal(edit.paragraph.textContent, 'Rendered again');
});

test('a composition that cannot start saves what was typed before it', async (context) => {
  const edit = await frameSession(context);
  edit.type(', typed');
  edit.window.getSelection().removeAllRanges();
  edit.paragraph.dispatchEvent(new edit.window.CompositionEvent('compositionstart', { bubbles: true }));
  assert.deepEqual([edit.open(), edit.saves()], [false, SAVED]);
});

test('words whose save was refused leave the canvas at once; another text’s refusal does not touch them', async (context) => {
  const edit = await frameSession(context);
  edit.type(', typed');
  edit.canvas.dismiss();
  assert.equal(edit.paragraph.textContent, 'Hello world, typed', 'shown ahead of the rendering');
  edit.say({ type: 'avb:text-unsaved', session: 'one', key: 'k1' });
  edit.say({ type: 'avb:text-unsaved', session: 'two', key: 'k0' });
  assert.equal(edit.paragraph.textContent, 'Hello world, typed');
  edit.say({ type: 'avb:text-unsaved', session: 'one', key: 'k0' });
  assert.equal(edit.paragraph.textContent, 'Hello world', 'the canvas says what the file says');
});

const HOST = bundled(`
import React, { useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { useCanvasText } from './src/features/preview/useCanvasText';
import { canvasTextHasFocus } from './src/editor/canvasTextFocus';
import { subscribeErrorToasts } from './src/ui/errorNotices';
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
function Harness({ document, post }) {
  const frame = useRef(globalThis.document.getElementById('canvas'));
  useCanvasText({ document, frame, url: 'http://localhost:4321/', post, subscribeLoad: () => () => {} });
  return null;
}
globalThis.host = { React, createRoot, act, Harness, canvasTextHasFocus, subscribeErrorToasts };
`);

class TimerChannel {
  constructor() {
    this.port1 = { onmessage: undefined };
    this.port2 = { postMessage: () => setTimeout(() => this.port1.onmessage?.({ data: undefined }), 0) };
  }
}

// The hook over one text whose write is `apply`; `render` gives it another document, as a rescan or an edit does.
async function mountHost(context, apply) {
  const dom = new JSDOM('<!doctype html><iframe id="canvas"></iframe><div id="root"></div>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  Object.defineProperty(window, 'crypto', { configurable: true, value: webcrypto });
  window.TextEncoder = TextEncoder;
  window.avb = { onCmsChanged: () => () => {} };
  window.MessageChannel = TimerChannel;
  window.eval(HOST);
  const { host } = window;
  const posted = [];
  const said = [];
  host.subscribeErrorToasts(
    (notice) => said.push(notice.message),
    () => {},
  );
  const plan = { target: { ...target('bound:0', '0'), literal: undefined }, apply, bound: { kind: 'source', expression: 'words', file: FILE, uses: 1 } };
  const root = host.createRoot(window.document.getElementById('root'));
  const render = (changes) =>
    host.act(async () => {
      const document = {
        projectPath: '/fixture',
        file: FILE,
        source: '<p>{words}</p>',
        nodes: [],
        pathFor: () => undefined,
        apply: async () => {},
        report: (message) => said.push(message),
        loadContent: async () => [plan],
        ...changes,
      };
      root.render(host.React.createElement(host.Harness, { document, post: (message) => posted.push(message) }));
    });
  context.after(async () => {
    await host.act(async () => root.unmount());
    window.close();
  });
  await render({});
  const offered = await waitFor({
    what: 'the text is offered',
    read: () => posted.findLast((message) => message.type === 'avb:text-catalog' && message.targets.length > 0),
    until: (message) => message !== undefined,
  });
  const source = window.document.getElementById('canvas').contentWindow;
  const send = (data) =>
    host.act(async () => {
      window.dispatchEvent(new window.MessageEvent('message', { data, origin: 'http://localhost:4321', source }));
    });
  const { session } = offered;
  window.document.getElementById('canvas').focus();
  await send({ type: 'avb:text-active', session, key: 'bound:0', rect: { x: 0, y: 0, w: 10, h: 10 } });
  return {
    host,
    said,
    render,
    send,
    session,
    finish: async () => {
      await send({ type: 'avb:text-save', session, key: 'bound:0', value: 'Typed' });
      await send({ type: 'avb:text-inactive', session });
    },
    closes: () => posted.filter((message) => message.type === 'avb:text-close').map((message) => message.action),
    unsaved: () => posted.filter((message) => message.type === 'avb:text-unsaved').map(({ session: of, key }) => ({ session: of, key })),
  };
}

test('a save that fails is said, and the frame is told to drop the words', async (context) => {
  const canvas = await mountHost(context, async () => {
    throw new Error('read only');
  });
  await canvas.finish();
  assert.deepEqual(canvas.said, ['Error: read only']);
  assert.deepEqual(canvas.unsaved(), [{ session: canvas.session, key: 'bound:0' }]);
});

test('a catalog rebuilt over the same source still writes the words typed under the last one', async (context) => {
  const written = [];
  const canvas = await mountHost(context, async (value) => void written.push(value));
  await canvas.render({ components: [] });
  assert.deepEqual(canvas.closes(), ['apply'], 'the editor is asked to finish, not to drop the words');
  await canvas.finish();
  assert.deepEqual([written, canvas.said, canvas.unsaved()], [['Typed'], [], []]);
});

test('words typed over a source that has moved on are not written, and are said to be unsaved once', async (context) => {
  const written = [];
  const canvas = await mountHost(context, async (value) => void written.push(value));
  await canvas.render({ source: '<h1>New</h1><p>{words}</p>' });
  assert.equal(canvas.host.canvasTextHasFocus(), true, 'the frame has not answered yet');
  await canvas.finish();
  assert.deepEqual(written, []);
  assert.equal(canvas.said.length, 1);
  assert.match(canvas.said[0], /was not saved/);
  assert.equal(canvas.unsaved().length, 1);
  assert.equal(canvas.host.canvasTextHasFocus(), false, 'the menu’s Undo is the page’s again');
});

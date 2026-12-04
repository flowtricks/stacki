// Goal: a settings row written as code shows what the screen already knows at once ("Set in code", no spinner), then
// the value the code really gives it and the chips that say where it comes from; `{}` opens astro.config at the
// setting's own lines (key through value) and each chip opens its file at its exact lines; a literal's pencil
// takes a new value, reviews the exact lines it swaps, saves one step and hands the app one undo step whose undo
// and redo reach the host. Negative space: a value that cannot be known says why in a tip and still opens the
// line; an environment variable that looks secret shows "Hidden", never a value; a refused change is a toast, not a
// paragraph; without a trace host (Studio, a role without Code) the row opens the file the old way, with no chips.
// The code window's band (codeRevealFlash.ts) covers exactly the revealed lines, clamped to the document (still under
// reduced motion), a column puts the cursor on its token, and the shared CodeEditor bands a revealed range and leaves the cursor, not a selection, at the setting.
// Method: bundle the real SettingCodeValue (with the toast capture) and CodeEditor, mount them in jsdom over a
// stand-in host that records every call, and read the DOM and the calls after each step.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { toastMessages } = require('../../helpers/toastCapture');
const { waitFor } = require('../../helpers/waitFor.js');

const output = repoPath('node_modules/.stacki-test/setting-code-value.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
const bundled = esbuild.build({
  stdin: {
    contents: [
      "export { SettingCodeValue } from './src/ui/settingTrace/SettingCodeValue.tsx';",
      "export { SettingTraceContext } from './src/lib/settingTraceHost.ts';",
      "export { revealFlashLines, revealOffset, revealScrollTop, REVEAL_FLASH_MS } from './src/ui/codeRevealFlash.ts';",
      "export { default as CodeEditor } from './src/ui/CodeEditor.tsx';",
      "export { EditorState } from '@codemirror/state';",
      "export { EditorView } from '@codemirror/view';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'tsx',
  },
  outfile: output,
  inject: [repoPath('test/helpers/toastCaptureEntry.js')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  loader: { '.css': 'empty', '.svg': 'empty' },
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'],
  logLevel: 'silent',
});

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
global.window = dom.window;
for (const name of ['document', 'navigator', 'HTMLElement', 'Element', 'Node', 'Event', 'MutationObserver', 'KeyboardEvent', 'Window']) {
  global[name] = dom.window[name];
}
global.getComputedStyle = dom.window.getComputedStyle;
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
dom.window.Range.prototype.getClientRects = () => [];
dom.window.Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 });
// The jsdom window has no modal dialogs: the review's <dialog> opens and closes by its attribute.
window.HTMLDialogElement.prototype.showModal = function showModal() {
  this.setAttribute('open', '');
};
window.HTMLDialogElement.prototype.close = function close() {
  this.removeAttribute('open');
};

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
let lib;
test.before(async () => {
  await bundled;
  lib = require(output);
});

const settle = () => act(async () => new Promise((resolve) => setImmediate(resolve)));
const SITE = { file: 'src/consts.ts', revision: 'a'.repeat(64), start: 24, end: 45, original: '"https://example.com"' };
const OWNER_TRACE = {
  file: 'astro.config.mjs',
  span: { file: 'astro.config.mjs', line: 5, lineLast: 5 },
  hops: [
    { kind: 'import', label: 'SITE_URL', span: { file: 'astro.config.mjs', line: 2, lineLast: 2 } },
    { kind: 'name', label: 'SITE_URL', span: { file: 'src/consts.ts', line: 3, lineLast: 3 } },
  ],
  value: { kind: 'literal', value: 'https://example.com', site: SITE },
};

function stubHost(trace, overrides = {}) {
  const calls = { opened: [], previewed: [], changed: [], reverted: [], recorded: [], notified: [] };
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const host = {
    trace: async () => {
      await gate;
      return { ok: true, value: trace };
    },
    preview: async (request) => {
      calls.previewed.push(request);
      return { ok: true, value: { changes: [{ file: 'src/consts.ts', line: 3, removed: ['old'], added: ['new'], more: 0, created: false }] } };
    },
    change: async (request) => {
      calls.changed.push(request);
      return { ok: true, value: { undo: 'step-1' } };
    },
    revert: async (request) => {
      calls.reverted.push(request);
      return { ok: true, value: { undo: 'step-1' } };
    },
    open: (file, at) => calls.opened.push({ file, at }),
    record: (step) => calls.recorded.push(step),
    notify: (message) => calls.notified.push(message),
    watch: () => () => undefined,
    ...overrides,
  };
  return { host, calls, release };
}

let root;
async function mount(host, props = {}) {
  globalThis.stackiCapturedToasts = [];
  root = createRoot(document.getElementById('root'));
  const legacy = [];
  const element = React.createElement(lib.SettingCodeValue, {
    path: ['site'],
    fallback: 'Set in code',
    tone: 'quiet',
    openLabel: 'Open as code',
    openCode: () => legacy.push('astro.config.mjs'),
    ...props,
  });
  await act(async () => root.render(host === undefined ? element : React.createElement(lib.SettingTraceContext.Provider, { value: host }, element)));
  return legacy;
}
async function unmount() {
  await act(async () => root.unmount());
  document.getElementById('root').innerHTML = '';
}
const button = (label) => document.querySelector(`button[aria-label="${label}"]`);
const text = () => document.getElementById('root').textContent;

test('the fallback shows at once, then the value and the chips; {} and each chip open the exact lines', async () => {
  const { host, calls, release } = stubHost(OWNER_TRACE);
  await mount(host);
  assert.match(text(), /Set in code/, 'instant: what the screen knows, before the trace arrives');
  assert.equal(document.querySelectorAll('[aria-busy], .ui-skeleton').length, 0, 'no spinner or skeleton for the row');
  await act(async () => release());
  await settle();
  assert.match(document.querySelector('[data-trace-value]').textContent, /^https:\/\/example\.com$/);
  const chips = [...document.querySelectorAll('.setting-trace-chip')];
  assert.deepEqual(
    chips.map((chip) => chip.textContent),
    ['SITE_URLsrc/consts.ts:3'],
    'the import leads to the next chip and is not one of its own',
  );
  await act(async () => button('Open as code').click());
  assert.deepEqual(calls.opened.at(-1), { file: 'astro.config.mjs', at: { line: 5, lineLast: 5 } }, '{} opens the setting’s own lines');
  await act(async () => chips[0].click());
  assert.deepEqual(calls.opened.at(-1), { file: 'src/consts.ts', at: { line: 3, lineLast: 3 } }, 'a chip opens its file at its line');
  await unmount();
});

test('the pencil changes the literal through a review, one step, and one undo step', async () => {
  const { host, calls, release } = stubHost(OWNER_TRACE);
  release();
  await mount(host);
  await settle();
  await act(async () => button('Change value').click());
  const input = document.querySelector('.setting-trace-input');
  assert.ok(input, 'the value becomes a field');
  assert.equal(input.value, 'https://example.com');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(input, 'https://new.example');
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  await settle();
  assert.deepEqual(calls.previewed, [{ site: SITE, value: 'https://new.example' }], 'the exact token and the new value');
  assert.equal(calls.changed.length, 0, 'a review writes nothing');
  const dialog = document.querySelector('.setting-trace-review');
  assert.ok(dialog, 'Review changes opens');
  const save = [...dialog.querySelectorAll('button')].find((each) => each.textContent === 'Save');
  await act(async () => save.click());
  await settle();
  assert.equal(calls.changed.length, 1);
  assert.equal(calls.recorded.length, 1, 'one undo step');
  assert.match(calls.recorded[0].label, /src\/consts\.ts/);
  assert.deepEqual(calls.notified, ['Saved in src/consts.ts']);
  assert.equal(document.querySelector('.setting-trace-review') ?? undefined, undefined, 'the review closes once saved');
  await act(async () => {
    await calls.recorded[0].undo();
    await calls.recorded[0].redo();
  });
  assert.deepEqual(calls.reverted, [
    { token: 'step-1', direction: 'undo' },
    { token: 'step-1', direction: 'redo' },
  ]);
  await unmount();
});

test('a refused change is a toast, never a paragraph; a bad number never reaches the host', async () => {
  const { host, calls, release } = stubHost(
    { ...OWNER_TRACE, value: { kind: 'literal', value: 4321, site: { ...SITE, original: '4321', end: SITE.start + 4 } } },
    { preview: async () => ({ ok: false, error: { code: 'changed' } }) },
  );
  release();
  await mount(host, { path: ['server', 'port'] });
  await settle();
  await act(async () => button('Change value').click());
  const input = document.querySelector('.setting-trace-input');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(input, 'lots');
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  assert.match(toastMessages(), /Type a number/);
  assert.equal(calls.previewed.length, 0);
  await act(async () => {
    setter.call(input, '4400');
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  await settle();
  assert.match(toastMessages(), /The file changed since Stacki read it/);
  assert.equal(document.querySelector('.setting-trace-review') ?? undefined, undefined, 'no review over a refusal');
  assert.equal(document.querySelectorAll('[role="alert"], p').length, 0, 'no notice paragraph');
  await unmount();
});

test('the negative space: unknown values say why in a tip and still open; secrets stay hidden; no host, no chips', async () => {
  const unknown = stubHost({
    file: 'astro.config.mjs',
    span: { file: 'astro.config.mjs', line: 7, lineLast: 9 },
    hops: [],
    value: { kind: 'unresolved', reason: 'call' },
  });
  unknown.release();
  await mount(unknown.host);
  await settle();
  assert.match(text(), /Set in code/);
  assert.equal(button('Change value') ?? undefined, undefined, 'nothing to edit');
  assert.ok(document.querySelector('.setting-trace-reason'), 'the reason is a tip on the value');
  await act(async () => button('Open as code').click());
  assert.deepEqual(unknown.calls.opened.at(-1), { file: 'astro.config.mjs', at: { line: 7, lineLast: 9 } });
  await unmount();

  const secret = stubHost({
    file: 'astro.config.mjs',
    span: { file: 'astro.config.mjs', line: 2, lineLast: 2 },
    hops: [{ kind: 'env', label: 'API_TOKEN', span: { file: '.env', line: 4, lineLast: 4 } }],
    value: { kind: 'env', name: 'API_TOKEN', set: true, masked: true, value: undefined },
  });
  secret.release();
  await mount(secret.host);
  await settle();
  assert.match(document.querySelector('[data-trace-value]').textContent, /API_TOKEN Hidden/);
  assert.equal(button('Change value') ?? undefined, undefined, 'an environment value is never edited here');
  await unmount();

  const legacy = await mount(undefined);
  await settle();
  assert.equal(document.querySelectorAll('.setting-trace-chip').length, 0);
  await act(async () => button('Open as code').click());
  assert.deepEqual(legacy, ['astro.config.mjs'], 'without a trace host, the old way to the file');
  await unmount();

  const noCode = stubHost(OWNER_TRACE);
  noCode.release();
  await mount(noCode.host, { openCode: undefined });
  await settle();
  assert.equal(document.querySelectorAll('.setting-trace-chip, button').length, 0, 'a role without code sees no code and no way to it');
  assert.match(text(), /Set in code/);
  await unmount();
});

test('the band covers exactly the revealed lines, clamped; the editor bands a range and leaves a cursor', async () => {
  const state = lib.EditorState.create({ doc: 'a\nb\nc\nd' });
  const lines = (set) => {
    const found = [];
    set.between(0, state.doc.length, (from) => {
      found.push(state.doc.lineAt(from).number);
    });
    return found;
  };
  assert.deepEqual(lines(lib.revealFlashLines(state, 2, 3)), [2, 3]);
  assert.deepEqual(lines(lib.revealFlashLines(state, 3, 99)), [3, 4], 'clamped to the document');
  assert.throws(() => lib.revealFlashLines(state, 0, 1), /1-based/);
  assert.throws(() => lib.revealFlashLines(state, 3, 2), /ends on or after/);
  const classes = (set) => {
    const found = [];
    set.between(0, state.doc.length, (from, to, decoration) => {
      found.push(decoration.spec.class);
    });
    return found;
  };
  assert.deepEqual(classes(lib.revealFlashLines(state, 1, 2, 'still')), ['cm-reveal-still', 'cm-reveal-still'], 'reduced motion bands without the fade');
  const imports = lib.EditorState.create({ doc: 'one\n  import Lenis from "lenis";' });
  const indented = imports.doc.line(2);
  assert.equal(lib.revealOffset(imports, { line: 2, column: 21 }), indented.from + 20, 'a column puts the cursor on the token');
  assert.equal(lib.revealOffset(imports, { line: 2, column: undefined }), indented.from + 2, "no column: where the line's text starts");
  assert.equal(lib.revealOffset(imports, { line: 2, column: 999 }), indented.to, 'a column past the line is clamped to its end');
  assert.equal(lib.revealOffset(imports, { line: 9, column: 1 }), indented.from, 'a line past the document is clamped to its last');
  // Where the scroller goes: a range that fits is centred, a taller one starts 24 px below the top, both clamped.
  const scroller = { viewHeight: 800, scrollTopMax: 5000 };
  assert.equal(lib.revealScrollTop({ ...scroller, rangeTop: 2000, rangeBottom: 2200 }), 1700, 'a range that fits is centred');
  assert.equal(lib.revealScrollTop({ ...scroller, rangeTop: 2000, rangeBottom: 3000 }), 1976, 'a tall range starts near the top');
  assert.equal(lib.revealScrollTop({ ...scroller, rangeTop: 100, rangeBottom: 120 }), 0, 'a range near the start does not scroll past it');
  assert.equal(lib.revealScrollTop({ ...scroller, rangeTop: 5600, rangeBottom: 5620 }), 5000, 'a range near the end stops at the end');
  assert.equal(lib.revealScrollTop({ viewHeight: 800, scrollTopMax: -10, rangeTop: 10, rangeBottom: 20 }), 0, 'a scroller with nothing to scroll stays put');
  assert.throws(() => lib.revealScrollTop({ ...scroller, rangeTop: 20, rangeBottom: 10 }), {
    message: 'Assertion failed: revealScrollTop: a range ends on or below its start',
  });
  assert.throws(() => lib.revealScrollTop({ ...scroller, viewHeight: -1, rangeTop: 0, rangeBottom: 0 }), {
    message: 'Assertion failed: revealScrollTop: a view has no negative height',
  });

  root = createRoot(document.getElementById('root'));
  const source = "export default {\n  i18n: {\n    locales: ['en'],\n  },\n};\n";
  await act(async () =>
    root.render(React.createElement(lib.CodeEditor, { value: source, language: 'javascript', revealLine: 2, revealLineLast: 4, revealSerial: 1 })),
  );
  await settle();
  const view = lib.EditorView.findFromDOM(document.querySelector('.cm-editor'));
  assert.equal(view.state.selection.main.empty, true, 'nothing stays selected');
  const second = view.state.doc.line(2);
  assert.equal(view.state.selection.main.head, second.from + (/^\s*/.exec(second.text)?.[0].length ?? 0), 'the cursor sits where the setting starts');
  const banded = [...document.querySelectorAll('.cm-line.cm-reveal-flash')].map((line) => line.textContent.trim());
  assert.deepEqual(banded, ['i18n: {', "locales: ['en'],", '},'], 'key through value');
  // The band fades over REVEAL_FLASH_MS: wait for it to go rather than for a guessed time.
  await waitFor({
    what: 'the reveal band has faded',
    read: () => document.querySelectorAll('.cm-reveal-flash').length,
    until: (count) => count === 0,
  });
  assert.equal(document.querySelectorAll('.cm-reveal-flash').length, 0, 'the band goes once it has faded');
  await unmount();
});

// Config draws a plain value written in another file as the row's own field: typing edits that constant where it is
// written (reviewed, one undo step), a value its own rule refuses never reaches the host and says why as the field's
// tip, the helper line names where it comes from and opens it, and a value only code decides stays read-only.
const URL_CHECK = (text) => (/^https?:\/\/[^\s/]+\.[^\s]+$/.test(text.trim()) ? undefined : 'Web address: that value isn’t valid.');
const typeInto = async (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
};
const pressKey = (input, key) => act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })));

test('a constant from another file is an editable field: typed through a review into that file, one undo step', async () => {
  const { host, calls, release } = stubHost(OWNER_TRACE);
  await mount(host, { hops: 'line', field: { label: 'Web address', check: URL_CHECK } });
  release();
  await settle();
  const input = document.querySelector('input.setting-trace-field');
  assert.ok(input, 'a normal input, no pencil');
  assert.equal(input.value, 'https://example.com');
  assert.ok(!button('Change value'), 'no pencil');
  const source = document.querySelector('button.setting-trace-source');
  assert.equal(source.textContent, 'From SITE_URL in src/consts.ts');
  await act(async () => source.click());
  assert.deepEqual(calls.opened.at(-1), { file: 'src/consts.ts', at: { line: 3, lineLast: 3 } }, 'the helper line opens the constant');
  await typeInto(input, 'not a url');
  await pressKey(input, 'Enter');
  await settle();
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  assert.equal(input.getAttribute('data-tooltip'), 'Web address: that value isn’t valid.', 'the reason is the field’s tip');
  assert.equal(calls.previewed.length, 0, 'a refused value never reaches the host');
  await typeInto(input, 'https://fernlow.example');
  await pressKey(input, 'Enter');
  await settle();
  assert.deepEqual(calls.previewed.at(-1), { site: SITE, value: 'https://fernlow.example' });
  await act(async () => document.querySelector('.setting-trace-review .modal-footer button.primary').click());
  await settle();
  assert.deepEqual(calls.changed.at(-1), { site: SITE, value: 'https://fernlow.example' });
  assert.equal(calls.recorded.length, 1, 'one undo step');
  await unmount();
});

test('a value only code decides stays read-only with its {}, even where a field is offered', async () => {
  const trace = { ...OWNER_TRACE, value: { kind: 'unresolved', reason: 'call' } };
  const { host, release } = stubHost(trace);
  await mount(host, { hops: 'line', field: { label: 'Web address', check: URL_CHECK } });
  release();
  await settle();
  assert.ok(!document.querySelector('input.setting-trace-field'), 'no field');
  assert.ok(document.querySelector('.settings-read-only'), 'read-only value');
  assert.ok(button('Open as code'), '{} to edit the code');
  await unmount();
});

// Config's set label resets a value from a constant where it is written: the row is told how to write the constant
// once the trace finds one, the write goes through the same review and undo step as typing, and a value only code
// decides tells it there is nothing to write (so the label offers "Open as code" instead).
test('a writable constant hands the row its writer; writing goes through the review', async () => {
  const { host, calls, release } = stubHost(OWNER_TRACE);
  const writers = [];
  await mount(host, { hops: 'line', field: { label: 'Web address', check: URL_CHECK }, onWriter: (write) => writers.push(write) });
  release();
  await settle();
  const write = writers.at(-1);
  assert.equal(typeof write, 'function', 'a writer once the constant is found');
  await act(async () => write('https://default.example'));
  await settle();
  assert.deepEqual(calls.previewed.at(-1), { site: SITE, value: 'https://default.example' });
  await act(async () => document.querySelector('.setting-trace-review .modal-footer button.primary').click());
  await settle();
  assert.deepEqual(calls.changed.at(-1), { site: SITE, value: 'https://default.example' });
  assert.equal(calls.recorded.length, 1, 'one undo step');
  await unmount();
});

test('a value only code decides gives the row no writer', async () => {
  const trace = { ...OWNER_TRACE, value: { kind: 'unresolved', reason: 'call' } };
  const { host, release } = stubHost(trace);
  const writers = [];
  await mount(host, { hops: 'line', onWriter: (write) => writers.push(write) });
  release();
  await settle();
  assert.ok(writers.length > 0);
  assert.equal(writers.at(-1), undefined);
  await unmount();
});

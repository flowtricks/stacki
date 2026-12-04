// Goal: in the CMS item editor, a plain field (text, number, choice) shows no `{}` (Astro does not evaluate expressions
// in collection data, so one there did nothing), while a list or group field's `{}` opens its value alone as code in
// the entry's own format (YAML for frontmatter and YAML entries, JSON for JSON ones). Valid code is written back once,
// on leaving the editor, as one change (one undo step) of exactly the parsed value; code that does not parse, does
// not fit the field's schema, or breaks a rule that blocks publishing is refused: nothing is written, the text stays
// as typed, a toast says why and a warning mark beside the editor carries the same words as its tip. Pressing `{}`
// again returns to the fields, writing nothing.
// Method: the pure rules (structuredCode.ts) are called on known-good and known-bad values. Then the real RemoteField
// is bundled with esbuild and drawn with React in JSDOM, its `{}` pressed, its CodeMirror document replaced and the
// editor left (a blur), and every write and toast recorded.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');

const output = repoPath('node_modules/.stacki-test/structured-code-field.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: `export { RemoteField } from './src/features/cms/RemoteField';
      export { parseStructuredCode, structuredCodeOf, structuredFormatOf, mismatchOf } from './src/features/cms/structuredCode';
      export { subscribeErrorToasts } from './src/ui/errorNotices';
      export { EditorView } from '@codemirror/view';`,
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty', '.svg': 'text' },
  logLevel: 'silent',
});

const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of [
  'navigator',
  'Node',
  'Element',
  'HTMLElement',
  'HTMLInputElement',
  'MutationObserver',
  'DOMRect',
  'Window',
  'KeyboardEvent',
  'MouseEvent',
  'FocusEvent',
]) {
  Object.defineProperty(global, name, { value: dom.window[name], configurable: true, writable: true });
}
global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
global.ResizeObserver = dom.window.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
dom.window.Range.prototype.getBoundingClientRect = () => new dom.window.DOMRect();
dom.window.Range.prototype.getClientRects = () => [];
dom.window.document.execCommand = () => true;
installPopupDOM(dom.window);
window.avb = { listAssets: async () => ({ entries: [] }), onAssetsChanged: () => () => {} };

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const modules = require(output);
const translate = (key, params) => (params === undefined ? key : `${key} ${JSON.stringify(params)}`);

const scalar = (kind, extra = {}) => ({ kind, options: [], ...extra });
const field = (name, type, rules = []) => ({ name, title: name, description: '', required: false, rules, type });
const HOUR = {
  kind: 'object',
  name: 'hour',
  fields: [
    field(
      'day',
      scalar('string', {
        options: [
          { title: 'Mon', value: 'mon' },
          { title: 'Tue', value: 'tue' },
        ],
      }),
    ),
    field('opens', scalar('string')),
  ],
};
const HOURS = field('hours', { kind: 'array', of: [HOUR] }, [{ kind: 'max', level: 'error', limit: 3 }]);
const SERVICES = field('services', { kind: 'array', of: [{ kind: 'reference', to: ['services'] }] });
const VALUE = [
  { day: 'mon', opens: '9:00' },
  { day: 'tue', opens: '10:00' },
];

test('the format follows the entry file: JSON for .json, YAML for frontmatter and .yaml', () => {
  assert.equal(modules.structuredFormatOf('src/content/clinics/a.json'), 'json');
  assert.equal(modules.structuredFormatOf('src/content/clinics/a.md'), 'yaml');
  assert.equal(modules.structuredFormatOf('src/content/clinics/a.mdx'), 'yaml');
  assert.equal(modules.structuredFormatOf('src/content/clinics/a.yaml'), 'yaml');
  assert.equal(modules.structuredFormatOf(undefined), 'yaml');
});

test('valid YAML and JSON round-trip to the same value', () => {
  for (const format of ['yaml', 'json']) {
    const code = modules.structuredCodeOf(VALUE, HOURS.type, format);
    const parsed = modules.parseStructuredCode(code, HOURS, format, translate);
    assert.ok(parsed.ok, format);
    assert.deepEqual(parsed.value, VALUE, `${format} reads back as written`);
  }
  assert.deepEqual(modules.parseStructuredCode('- svc-a\n- svc-b\n', SERVICES, 'yaml', translate), { ok: true, value: ['svc-a', 'svc-b'] });
  assert.deepEqual(modules.parseStructuredCode('  ', HOURS, 'yaml', translate), { ok: true, value: undefined }, 'empty code clears the field');
});

test('code that does not parse, does not fit the schema, or breaks a blocking rule is refused', () => {
  assert.deepEqual(modules.parseStructuredCode('- day: mon\n  opens: [', HOURS, 'yaml', translate), { ok: false, error: { kind: 'syntax' } });
  assert.deepEqual(modules.parseStructuredCode('[{"day": "mon",}]', HOURS, 'json', translate), { ok: false, error: { kind: 'syntax' } });
  assert.deepEqual(
    modules.parseStructuredCode('- day: sun\n', HOURS, 'yaml', translate),
    { ok: false, error: { kind: 'shape', path: 'hours[0].day' } },
    'a choice it does not list',
  );
  assert.deepEqual(
    modules.parseStructuredCode('- day: mon\n  closes: 5pm\n', HOURS, 'yaml', translate),
    { ok: false, error: { kind: 'shape', path: 'hours[0].closes' } },
    'a key it does not name',
  );
  assert.deepEqual(
    modules.parseStructuredCode('day: mon\n', HOURS, 'yaml', translate),
    { ok: false, error: { kind: 'shape', path: 'hours' } },
    'a group where a list goes',
  );
  assert.deepEqual(modules.parseStructuredCode('- 4\n', SERVICES, 'yaml', translate), { ok: false, error: { kind: 'shape', path: 'services[0]' } });
  const tooMany = modules.parseStructuredCode('- day: mon\n- day: mon\n- day: tue\n- day: tue\n', HOURS, 'yaml', translate);
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.error.kind, 'rule', 'more items than the schema allows');
});

// Draws a RemoteField that holds its own value, as the item editor does, and records every write and toast.
async function withField(remoteField, file, work) {
  const writes = [];
  const toasts = [];
  const unsubscribe = modules.subscribeErrorToasts(
    (notice) => toasts.push(notice.message),
    () => {},
  );
  const context = { projectPath: '/project', connectionId: 'site', assets: new Map(), addAsset() {}, folder: 'src/content/clinics', file, depth: 0 };
  function Host() {
    const [value, setValue] = React.useState(remoteField.value);
    return React.createElement(modules.RemoteField, {
      field: remoteField.field,
      value,
      context,
      onChange: (next) => {
        writes.push(next);
        setValue(next);
      },
    });
  }
  const root = createRoot(document.getElementById('root'));
  try {
    await act(async () => root.render(React.createElement(Host)));
    await work({ writes, toasts });
  } finally {
    await act(async () => root.unmount());
    unsubscribe();
  }
}

const container = () => document.getElementById('root');
const braces = () => [...container().querySelectorAll('button.prop-expr-toggle')];
const editor = () => {
  const element = container().querySelector('.cms-structured-code .cm-editor');
  return element === null ? undefined : modules.EditorView.findFromDOM(element);
};
async function type(text) {
  const view = editor();
  await act(async () => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }));
}
async function leave() {
  const box = container().querySelector('.cms-structured-code');
  await act(async () => box.dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true })));
}

test('a plain field has no {}', async () => {
  await withField({ field: field('city', scalar('string')), value: 'Austin' }, 'src/content/clinics/a.md', async () => {
    assert.equal(braces().length, 0, 'a text field');
  });
  await withField({ field: field('zip', scalar('number')), value: 78701 }, 'src/content/clinics/a.md', async () => {
    assert.equal(braces().length, 0, 'a number field');
  });
});

test("a list's {} opens its YAML, writes a valid edit once, and goes back to the list", async () => {
  await withField({ field: HOURS, value: VALUE }, 'src/content/clinics/a.md', async ({ writes, toasts }) => {
    assert.equal(braces().length, 1, 'one {} for the list');
    await act(async () => braces()[0].click());
    // The code view keeps the line breaks around the code but does not show them (RawCodeView.tsx): YAML's last newline.
    assert.equal(editor().state.doc.toString(), modules.structuredCodeOf(VALUE, HOURS.type, 'yaml').replace(/\n+$/, ''), 'the list as YAML');
    assert.deepEqual(writes, [], 'opening the code writes nothing');
    await type('- day: tue\n  opens: "8:00"\n');
    assert.deepEqual(writes, [], 'typing alone writes nothing');
    await leave();
    assert.deepEqual(writes, [[{ day: 'tue', opens: '8:00' }]], 'leaving writes the parsed value once: one undo step');
    assert.deepEqual(toasts, []);
    await leave();
    assert.equal(writes.length, 1, 'leaving again with nothing new writes nothing');
    await act(async () => braces()[0].click());
    assert.ok(container().querySelector('.cms-structured-code') === null, 'pressed again, the list is back');
    assert.equal(writes.length, 1, 'and nothing more is written');
  });
});

test("a JSON entry's list opens as JSON; refused code stays as typed, toasts and marks why, and writes nothing", async () => {
  await withField({ field: HOURS, value: VALUE }, 'src/content/clinics/a.json', async ({ writes, toasts }) => {
    await act(async () => braces()[0].click());
    assert.equal(container().querySelector('[data-cms-structured-code]').getAttribute('data-cms-structured-code'), 'json');
    assert.deepEqual(JSON.parse(editor().state.doc.toString()), VALUE);
    await type('[{"day": "sun"}]');
    await leave();
    assert.deepEqual(writes, [], 'a schema mismatch writes nothing');
    assert.equal(toasts.length, 1, 'one toast says why');
    assert.match(toasts[0], /hours\[0\]\.day/);
    const mark = container().querySelector('[data-cms-structured-mark]');
    assert.ok(mark !== null, 'a warning mark beside the editor');
    assert.equal(mark.getAttribute('aria-label'), toasts[0], 'carrying the same words');
    assert.equal(editor().state.doc.toString(), '[{"day": "sun"}]', 'the text stays as typed');
    assert.ok(container().querySelector('.cms-structured-code p') === null, 'never a paragraph');
    await type('[{"day": "mon", "opens": "7:00"}]');
    await leave();
    assert.deepEqual(writes, [[{ day: 'mon', opens: '7:00' }]], 'fixed, it is written');
    assert.ok(container().querySelector('[data-cms-structured-mark]') === null, 'and the mark is gone');
  });
});

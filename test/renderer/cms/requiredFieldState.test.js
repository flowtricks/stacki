// Goal: a required field left empty, in the CMS item editor and in the props panel, says so calmly. The field keeps its
// own fill; its label turns the danger red; a warning mark ends the label row with the words as its tooltip; the
// field's controls carry aria-required, aria-invalid and a hidden description; and nothing is appended under it.
// When it shows: at once on an item that exists, without a toast; on a new item only once the field was left or Create
// was pressed, and Create then says how many in one toast and puts the caret in the first empty field. An optional
// group left wholly empty keeps its own required fields quiet.
// Method: the real components are bundled with esbuild and mounted in jsdom, one test per field kind, then the new
// item form is driven by focus, blur and the Create button. The colours are checked from the design tokens themselves
// (contrast of the danger red on the panels), and the stylesheets are scanned so no rule paints the whole field red.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/required-field-state.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: [
      "export { RemoteField } from './src/features/cms/RemoteField';",
      "export { RemotePendingItem } from './src/features/cms/RemotePendingItem';",
      "export { RequiredRevealContext } from './src/ui/fieldIssue';",
      "export { subscribeErrorToasts } from './src/ui/errorNotices';",
      "export { default as PropField } from './src/features/props/PropField';",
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
  'HTMLElement',
  'HTMLInputElement',
  'HTMLTextAreaElement',
  'Element',
  'Node',
  'localStorage',
  'FocusEvent',
  'MutationObserver',
]) {
  global[name] = dom.window[name];
}
global.IS_REACT_ACT_ENVIRONMENT = true;
global.ResizeObserver = class {
  observe() {}
  disconnect() {}
};
window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() {};
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { RemoteField, RemotePendingItem, RequiredRevealContext, subscribeErrorToasts, PropField } = require(output);

const REQUIRED_WORDS = 'Required: this field needs a value';
const ASTRO_CONTENT = { kind: 'astro', id: '00000000-0000-4000-8000-00000a57c0de', label: 'Content' };
const CONTEXT = {
  projectPath: '/project',
  connectionId: ASTRO_CONTENT.id,
  assets: new Map(),
  addAsset: () => undefined,
  folder: undefined,
  file: undefined,
  depth: 0,
};

const toasts = [];
subscribeErrorToasts(
  (notice) => toasts.push(notice.message),
  () => undefined,
);
window.avb = {
  remoteDocuments: async () => ({ ok: true, value: { orderable: false, documents: [] } }),
  contentRemoteRead: async () => ({ ok: true, value: { orderable: false, documents: [] } }),
  onCmsChanged: () => () => undefined,
  onAssetsChanged: () => () => undefined,
  listAssets: async () => ({ entries: [] }),
};

const required = (name, type, extra = {}) => ({
  name,
  title: name,
  description: '',
  required: true,
  rules: [{ level: 'error', kind: 'required' }],
  type,
  ...extra,
});
const plain = (kind) => ({ kind, options: [] });
const NOTICE = (requiredGroup) => ({
  ...required('notice', { kind: 'object', name: 'notice', fields: [required('Title', plain('string')), required('Message', plain('text'))] }),
  required: requiredGroup,
  rules: requiredGroup ? [{ level: 'error', kind: 'required' }] : [],
});

async function mount(element) {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  await act(async () => root.render(element));
  return {
    container,
    rerender: (next) => act(async () => root.render(next)),
    close: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

function mountField(field, value, reveal = 'now') {
  return mount(
    React.createElement(
      RequiredRevealContext.Provider,
      { value: reveal },
      React.createElement(RemoteField, { field, value, context: CONTEXT, onChange: () => undefined }),
    ),
  );
}

// The marks of one field's own label row: the label, its mark, the description and its controls.
function stateOf(fieldElement) {
  const frame = fieldElement.querySelector(':scope > .props-field');
  assert.ok(frame, 'the field draws a prop field frame');
  const label = frame.querySelector(':scope > label .prop-label');
  const marks = [...frame.querySelectorAll(':scope > label .field-issue-mark')];
  const describedBy = [...frame.querySelectorAll('[aria-describedby]')].filter((control) => control.closest('.props-field') === frame);
  const ids = new Set(describedBy.flatMap((control) => control.getAttribute('aria-describedby').split(' ')));
  const descriptions = [...ids].map((id) => document.getElementById(id)).filter((node) => node !== null);
  return { frame, label, marks, describedBy, descriptions };
}

// Text a sighted person would read under the field: every text node outside hidden elements and the label row.
function visibleWordsUnder(frame) {
  const walker = document.createTreeWalker(frame, window.NodeFilter.SHOW_TEXT);
  const words = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.parentElement.closest('[hidden], label') === null && node.textContent.trim() !== '') {
      words.push(node.textContent.trim());
    }
  }
  return words.join(' ');
}

function assertRequiredEmptyState(fieldElement, kind) {
  const { frame, label, marks, describedBy, descriptions } = stateOf(fieldElement);
  assert.ok(label.classList.contains('has-issue'), `${kind}: the label takes the danger colour class`);
  assert.equal(marks.length, 1, `${kind}: one warning mark ends the label row`);
  assert.equal(marks[0].getAttribute('data-tip'), REQUIRED_WORDS, `${kind}: the mark's tooltip says why`);
  assert.equal(marks[0].getAttribute('aria-hidden'), 'true', `${kind}: the mark itself is decoration; the description speaks`);
  assert.ok(marks[0].querySelector('svg'), `${kind}: the mark is an icon`);
  assert.equal(fieldElement.querySelectorAll('.remote-cms-problem').length, 0, `${kind}: no problem line`);
  assert.doesNotMatch(visibleWordsUnder(frame), /Required|needs a value|is required/, `${kind}: no words are appended under the field`);
  assert.deepEqual(toasts, [], `${kind}: an empty required field on an item that exists is not a toast`);
  for (const control of describedBy) {
    if (control.matches('button.dd-trigger')) {
      assert.equal(control.hasAttribute('aria-invalid'), false, `${kind}: a dropdown trigger is not filled red by aria-invalid`);
    } else {
      assert.equal(control.getAttribute('aria-invalid'), 'true', `${kind}: the control is invalid`);
      assert.equal(control.getAttribute('aria-required'), 'true', `${kind}: the control is required`);
    }
  }
  if (describedBy.length > 0) {
    assert.equal(descriptions.length, 1, `${kind}: the controls share one description`);
    assert.equal(descriptions[0].textContent, REQUIRED_WORDS);
    assert.equal(descriptions[0].hidden, true, `${kind}: the description is never drawn`);
  }
  return { describedBy };
}

test.beforeEach(() => {
  toasts.length = 0;
});

const KINDS = [
  ['text', plain('string'), { control: true }],
  ['textarea', plain('text'), { control: true }],
  ['number', plain('number'), { control: true }],
  ['select', { kind: 'string', options: [{ title: 'one', value: 'one' }] }, { control: true }],
  ['titled select', { kind: 'string', options: [{ title: 'Large', value: 'lg' }] }, { control: true }],
  ['image', { kind: 'image', fields: [] }, { control: false }],
  ['reference', { kind: 'reference', to: ['author'] }, { control: false }],
  ['list', { kind: 'array', of: [plain('string')] }, { control: false }],
  ['rich text', { kind: 'richText' }, { control: false }],
  ['group', { kind: 'object', name: 'notice', fields: [{ ...required('Title', plain('string')), required: false, rules: [] }] }, { control: false }],
];

for (const [kind, type, expect] of KINDS) {
  test(`a required ${kind} field left empty: red label, warning mark with its tooltip, aria, no fill and no words`, async () => {
    const view = await mountField(required(kind, type), undefined);
    const field = view.container.querySelector('.remote-cms-field');
    const { describedBy } = assertRequiredEmptyState(field, kind);
    if (expect.control) {
      assert.ok(describedBy.length > 0, `${kind}: its control is described`);
    }
    await view.close();
  });
}

test('a filled required field shows no issue, and its control says it is required', async () => {
  const view = await mountField(required('heading', plain('string')), 'Welcome');
  const { label, marks } = stateOf(view.container.querySelector('.remote-cms-field'));
  assert.equal(label.classList.contains('has-issue'), false);
  assert.deepEqual(marks, []);
  const input = view.container.querySelector('input');
  assert.equal(input.getAttribute('aria-required'), 'true');
  assert.equal(input.hasAttribute('aria-invalid'), false);
  await view.close();
});

test('the Notice group: an optional group left empty keeps its fields quiet; one with a value shows the empty ones', async () => {
  const empty = await mountField(NOTICE(false), undefined);
  assert.equal(empty.container.querySelectorAll('.field-issue-mark').length, 0, 'an empty optional group is valid');
  await empty.close();
  const started = await mountField(NOTICE(false), { Title: 'Closed today' });
  const nested = [...started.container.querySelectorAll('.remote-cms-group .remote-cms-field')];
  assert.equal(nested.length, 2);
  assert.equal(stateOf(nested[0]).marks.length, 0, 'Title holds a value');
  assertRequiredEmptyState(nested[1], 'Message');
  await started.close();
  const requiredGroup = await mountField(NOTICE(true), undefined);
  const own = stateOf(requiredGroup.container.querySelector('.remote-cms-field'));
  assert.equal(own.marks.length, 1, 'a required group left empty says so on its own label');
  assert.equal(requiredGroup.container.querySelectorAll('.remote-cms-group .field-issue-mark').length, 0, 'not on each field inside');
  await requiredGroup.close();
});

test('a rule other than required uses the same mark, with its own words', async () => {
  const field = { ...required('title', plain('string')), rules: [{ level: 'error', kind: 'min', limit: 5 }] };
  const view = await mountField(field, 'Hi');
  const { label, marks } = stateOf(view.container.querySelector('.remote-cms-field'));
  assert.ok(label.classList.contains('has-issue'));
  assert.equal(marks[0].getAttribute('data-tip'), 'At least 5 characters');
  await view.close();
});

// A new item's form, holding its pending document in state as RemoteCmsBrowser does.
function pendingForm(fields) {
  const document = { id: 'drafts.new', type: 'posts', status: 'draft', assets: [], fields };
  function Harness() {
    const [pending, setPending] = React.useState({ title: 'New post', document });
    return React.createElement(RemotePendingItem, {
      projectPath: '/project',
      selection: { connection: ASTRO_CONTENT, collection: 'posts', item: undefined },
      pending,
      onChange: setPending,
      onBack: undefined,
      onCancel: () => undefined,
      onCreated: () => undefined,
    });
  }
  return mount(React.createElement(Harness));
}

const markedLabels = (container) =>
  [...container.querySelectorAll('.field-issue-mark')].map((mark) => mark.closest('.props-field').querySelector('.prop-label').textContent);

test('a new item is calm until a field is left or Create is pressed; Create says how many once and focuses the first', async () => {
  const fields = [
    { ...required('heading', plain('string')), value: undefined },
    { ...required('summary', plain('text')), value: undefined },
    { ...required('subtitle', plain('string')), required: false, rules: [], value: 'Optional, filled' },
  ];
  const view = await pendingForm(fields);
  assert.deepEqual(markedLabels(view.container), [], 'untouched: no marks on the fresh form');
  assert.deepEqual(toasts, [], 'untouched: no toasts');

  // Leaving the second field marks it alone.
  const inputs = () => [...view.container.querySelectorAll('.remote-cms-field input, .remote-cms-field textarea')];
  await act(async () => {
    inputs()[1].focus();
    inputs()[1].dispatchEvent(new window.FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
  });
  assert.deepEqual(markedLabels(view.container), ['summary'], 'blur: only the field that was left');
  assert.deepEqual(toasts, [], 'blur: no toast');

  const create = [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Create');
  await act(async () => create.click());
  assert.deepEqual(markedLabels(view.container), ['heading', 'summary'], 'save attempt: every empty required field');
  assert.deepEqual(toasts, ['2 required fields are empty'], 'save attempt: one toast with the count');
  assert.equal(document.activeElement, inputs()[0], 'save attempt: the caret is in the first empty field');
  assert.equal(view.container.querySelectorAll('.remote-cms-problem').length, 0);

  // A second press says it again, once, and brings the first back.
  inputs()[1].focus();
  await act(async () => create.click());
  assert.deepEqual(toasts, ['2 required fields are empty', '2 required fields are empty']);
  assert.equal(document.activeElement, inputs()[0]);
  await view.close();
});

test('one required field empty is said in the singular', async () => {
  const view = await pendingForm([{ ...required('heading', plain('string')), value: undefined }]);
  const create = [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Create');
  await act(async () => create.click());
  assert.deepEqual(toasts, ['1 required field is empty']);
  await view.close();
});

test('the props panel: a required prop the instance leaves empty shows the same state', async () => {
  const view = await mount(
    React.createElement(PropField, {
      field: { name: 'title', type: 'string', optional: false },
      value: undefined,
      onChange: () => undefined,
    }),
  );
  const frame = view.container.querySelector('.props-field');
  const label = frame.querySelector('label .prop-label');
  assert.ok(label.classList.contains('has-issue'), 'the label takes the danger colour class');
  assert.ok(label.querySelector('.prop-required.missing'), 'the required dot is still there, red');
  const marks = frame.querySelectorAll('label .field-issue-mark');
  assert.equal(marks.length, 1);
  assert.equal(marks[0].getAttribute('data-tip'), 'Required — the component needs a value');
  const input = frame.querySelector('input, textarea, [contenteditable="true"]');
  assert.ok(input, 'a text prop has a control');
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  assert.equal(input.getAttribute('aria-required'), 'true');
  assert.equal(document.getElementById(input.getAttribute('aria-describedby')).textContent, 'Required — the component needs a value');
  await view.close();
});

// --- Colours: from the tokens, as the app's stylesheet defines them. ---

const STYLES = fs.readFileSync(repoPath('src/app/styles.css'), 'utf8');
// A token's value, following `var(--other)` aliases a bounded number of steps.
const TOKEN_ALIASES_MAX = 4;
function token(start) {
  let name = start;
  for (let step = 0; step <= TOKEN_ALIASES_MAX; step += 1) {
    const match = new RegExp(`--${name}:\\s*([^;]+);`).exec(STYLES);
    assert.ok(match, `the token --${name} is defined`);
    const value = match[1].trim();
    const alias = /^var\(--([\w-]+)\)$/.exec(value);
    if (alias === null) {
      return value;
    }
    name = alias[1];
  }
  assert.fail(`--${start} aliases more than ${TOKEN_ALIASES_MAX} steps`);
}
function luminance(hex) {
  const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
  const linear = channels.map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}
const contrast = (foreground, background) => {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((first, second) => second - first);
  return (light + 0.05) / (dark + 0.05);
};

test('the danger label colour reads at 4.5:1 or better on the panels it sits on', () => {
  const danger = token('danger-text');
  assert.match(danger, /^#[0-9a-f]{6}$/i, 'the danger text is a solid colour');
  for (const surface of ['bg-panel', 'bg', 'bg-panel-2']) {
    const ratio = contrast(danger, token(surface));
    assert.ok(ratio >= 4.5, `--danger-text on --${surface}: ${ratio.toFixed(2)}:1`);
  }
});

test('no stylesheet paints a whole field red for an issue', () => {
  const sheets = ['src/features/cms/remoteCms.css', 'src/ui/fieldIssue.css'].map((file) => fs.readFileSync(repoPath(file), 'utf8'));
  for (const sheet of sheets) {
    const rules = sheet.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+\{[^}]*\}/g) ?? [];
    for (const rule of rules) {
      const [selector, body] = rule.split('{');
      // A CMS field (`.remote-cms-field`) or any field with the issue mark; the settings forms' own checks are not this state.
      const fieldIssue = /remote-cms-field[^,]*is-invalid|has-issue|field-issue/.test(selector);
      if (fieldIssue && /\b(input|textarea|dd-trigger|props-field)\b/.test(selector)) {
        assert.doesNotMatch(body, /background/, `no field fill for an issue: ${selector.trim()}`);
      }
    }
  }
});

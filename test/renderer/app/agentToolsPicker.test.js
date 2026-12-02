// Goal: the agent form's Tools picker is a keyboard-usable multi-choice field a designer can use without knowing tool
// names. With nothing chosen it says "Default tools" and its description says empty means Claude's defaults; the box is
// a combobox that opens a listbox of quick choices, tools in plain words and the project's MCP servers; Down and Enter
// choose the highlighted row (a quick choice adds its whole set and shows as selected); typing filters; a typed tool is
// added as a chip only when it is a tool name or rule, and a refused one is a toast, never a paragraph; Backspace takes
// the last chip off; Escape closes the menu. The chips save as the agent's tool list, in order. Editing an existing
// agent shows its stored tools, unknown names included, as chips. No (i) mark is left beside any label.
// Method: bundle the real AgentsSettings with the toast capture injected, mount it in jsdom over a fake `window.avb`
// that serves a listing, the MCP servers and the write, and drive the box with key and input events.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { toastMessages } = require('../../helpers/toastCapture');
const { waitFor } = require('../../helpers/waitFor.js');

const output = repoPath('node_modules/.stacki-test/agent-tools-picker.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
const bundled = esbuild.build({
  entryPoints: [repoPath('src/app/settings/AgentsSettings.tsx')],
  outfile: output,
  inject: [repoPath('test/helpers/toastCaptureEntry.js')],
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
for (const name of ['document', 'navigator', 'HTMLElement', 'Element', 'Node', 'Event', 'KeyboardEvent', 'MutationObserver']) {
  global[name] = dom.window[name];
}
global.IS_REACT_ACT_ENVIRONMENT = true;
// The jsdom window has no modal dialogs: the agent dialog's <dialog> opens and closes by its attribute.
window.HTMLDialogElement.prototype.showModal = function showModal() {
  this.setAttribute('open', '');
};
window.HTMLDialogElement.prototype.close = function close() {
  this.removeAttribute('open');
};

const digest = 'a'.repeat(64);
const pairedFields = {
  name: 'reviewer',
  description: 'Reviews a change.',
  instructions: 'Read the diff.\n',
  tools: ['Read', 'Task', 'LegacyTool', 'mcp__github__get_issue'],
  claudeModel: undefined,
  codexModel: undefined,
};
let listing = { agents: [], paired: [], truncated: false };
const saves = [];
window.avb = {
  listAgents: async () => listing,
  saveAgent: async (input) => {
    saves.push(input);
    return { ok: true, value: { written: [] } };
  },
  deleteAgent: async () => ({ ok: true, value: { written: [] } }),
  onInstructionsChanged: () => () => undefined,
  readMcp: async () => ({
    ok: true,
    value: {
      revision: digest,
      exists: true,
      servers: [{ name: 'github', status: 'server', summary: { transport: 'http', host: 'api.github.com', headers: [], secretNames: [] } }],
    },
  }),
};

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
let component;
test.before(async () => {
  await bundled;
  component = require(output);
});

const settle = () => act(async () => new Promise((resolve) => setImmediate(resolve)));
let root;
async function mount() {
  globalThis.stackiCapturedToasts = [];
  root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(component.AgentsSettings, { projectPath: '/project' })));
  await settle();
}
async function unmount() {
  await act(async () => root.unmount());
  document.getElementById('root').innerHTML = '';
}
const button = (label) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === label);
const box = () => document.querySelector('input[role="combobox"]');
const chips = () => [...document.querySelectorAll('.agent-tools-chip-name')].map((item) => item.textContent);
const listbox = () => document.querySelector('[role="listbox"]');
const options = () => [...document.querySelectorAll('[role="option"]')];
const key = async (name) => {
  await act(async () => box().dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));
};
const type = async (text) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(box(), text);
    box().dispatchEvent(new window.Event('input', { bubbles: true }));
  });
};
const setValue = async (element, value) => {
  const prototype = element instanceof window.HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
    element.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
};

test('the picker: empty means default tools, keyboard choice, presets, typed tools checked, chips saved in order', async () => {
  await mount();
  await act(async () => button('New agent').click());
  await settle();
  const form = document.querySelector('form.agents-dialog-form');
  assert.ok(form, 'the form opens');
  const dialog = form.closest('[role="dialog"], dialog');
  assert.ok(dialog, 'New agent opens as a modal dialog, not under the list');
  assert.equal(dialog.getAttribute('aria-label'), 'New agent', 'the dialog is named by its title');
  assert.equal(document.querySelector('.agents-settings form') ?? undefined, undefined, 'the side panel holds no form');
  assert.equal(box().getAttribute('placeholder'), 'Default tools', 'an empty selection says it means the default tools');
  assert.match(document.getElementById(box().getAttribute('aria-describedby')).textContent, /Leave it empty to give it Claude’s default tools/);
  assert.equal(box().getAttribute('aria-expanded'), 'false');
  const toolsLabel = form.querySelector(`label[for="${box().id}"]`);
  assert.equal(toolsLabel.textContent, 'Tools', 'the label names the box');

  await act(async () => box().focus());
  await settle();
  assert.equal(box().getAttribute('aria-expanded'), 'true', 'focus opens the menu');
  assert.ok(listbox(), 'the menu is a listbox');
  const labels = options().map((item) => item.textContent);
  assert.ok(
    labels.some((text) => text.startsWith('Read only')),
    'quick choices are listed',
  );
  assert.ok(
    labels.some((text) => text.startsWith('Read files') && text.includes('Read')),
    'a tool shows its plain words and its name',
  );
  assert.ok(
    labels.some((text) => text.startsWith('All tools from github')),
    'a connected MCP server is offered whole',
  );
  assert.ok(
    labels.some((text) => text.startsWith('Add your own')),
    'the last row adds a tool by name',
  );
  const bashRow = options().find((item) => item.textContent.startsWith('Run terminal commands'));
  assert.ok(bashRow.querySelector('.agent-tools-caution'), 'a tool that runs commands wears the caution mark');
  assert.match(document.getElementById(bashRow.getAttribute('aria-describedby')).textContent, /Careful/, 'and its tip says why');
  assert.ok(
    document.getElementById(bashRow.getAttribute('aria-describedby')).closest('[hidden]'),
    'the description is hidden, so it is no part of the row’s name',
  );
  assert.doesNotMatch(bashRow.textContent, /Careful/, 'the row shows its words and name only; the explanation is the tooltip');

  await key('ArrowDown');
  const active = box().getAttribute('aria-activedescendant');
  assert.ok(active && document.getElementById(active).textContent.startsWith('Read only'), 'Down highlights the first row');
  await key('Enter');
  assert.deepEqual(chips(), ['Read', 'Grep', 'Glob'], 'Enter on a quick choice adds its set');
  assert.equal(document.getElementById(active).getAttribute('aria-selected'), 'true', 'and the quick choice shows as on');
  await key('Enter');
  assert.deepEqual(chips(), [], 'pressed again, it takes its set off');
  await key('Enter');

  await type('Bash(git status:*)');
  assert.deepEqual(
    options().map((item) => item.textContent),
    ['Add “Bash(git status:*)”'],
    'typing filters the menu to an add row',
  );
  await key('Enter');
  assert.deepEqual(chips(), ['Read', 'Grep', 'Glob', 'Bash(git status:*)'], 'a valid rule becomes a chip');
  assert.ok(document.querySelectorAll('.agent-tools-chip')[3].querySelector('.agent-tools-caution'), 'a scoped Bash rule wears the caution mark');
  assert.equal(box().value, '', 'the box is cleared');

  for (const [typed, message] of [
    ['Read; rm -rf /', /isn’t a tool name/],
    ['Read, Write', /isn’t a tool name/],
    ['Bash(git status:*)', /already chosen/],
    [`mcp__${'a'.repeat(130)}`, /at most 128 characters/],
  ]) {
    globalThis.stackiCapturedToasts = [];
    await type(typed);
    await key('Enter');
    assert.match(toastMessages(), message, `${typed.slice(0, 20)} is refused as a toast`);
    assert.equal(chips().length, 4, 'and adds nothing');
    assert.equal(document.querySelectorAll('[role="alert"], .agents-note').length, 0, 'no paragraph is added');
  }
  await type('');

  await type('github');
  await key('Enter');
  assert.deepEqual(chips().at(-1), 'mcp__github__*', 'a server is chosen by its whole-server rule');
  await key('Backspace');
  assert.deepEqual(chips(), ['Read', 'Grep', 'Glob', 'Bash(git status:*)'], 'Backspace in an empty box takes the last chip off');
  await key('Escape');
  assert.equal(listbox() ?? undefined, undefined, 'Escape closes the menu');
  assert.equal(box().getAttribute('aria-expanded'), 'false');

  const removeGrep = [...document.querySelectorAll('.agent-tools-chip button')].find((item) => item.getAttribute('aria-label') === 'Remove Grep');
  assert.ok(removeGrep, 'each chip has a named remove button');
  await act(async () => removeGrep.click());
  assert.deepEqual(chips(), ['Read', 'Glob', 'Bash(git status:*)']);

  const texts = [...form.querySelectorAll('input[type="text"]')];
  await setValue(texts[0], 'checker');
  await setValue(texts[1], 'Checks a change.');
  globalThis.stackiCapturedToasts = [];
  await act(async () => form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
  await settle();
  assert.equal(toastMessages(), '');
  assert.equal(saves.length, 1, 'the form is written');
  assert.deepEqual(saves[0].fields.tools, ['Read', 'Glob', 'Bash(git status:*)'], 'the chips are the stored tool list, in order');
  await unmount();
});

test('the dialog closes on Escape and Cancel when nothing was edited, and asks first when something was', async () => {
  await mount();
  const opener = button('New agent');
  await act(async () => opener.click());
  await settle();
  const escape = () => act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
  await escape();
  // The dialog plays its closing before it leaves the DOM: wait on it leaving, not on a guess at that duration.
  await waitFor({
    what: 'the untouched dialog to close on Escape',
    read: async () => {
      await settle();
      return document.querySelector('form.agents-dialog-form') === null;
    },
    until: (closed) => closed,
  });
  assert.equal(document.querySelector('form.agents-dialog-form') ?? undefined, undefined, 'Escape closes an untouched dialog');

  await act(async () => button('New agent').click());
  await settle();
  await setValue(document.querySelector('form.agents-dialog-form input[type="text"]'), 'half-typed');
  // No confirm host is mounted here, so the discard question answers "keep editing": the dialog must stay.
  await escape();
  await settle();
  assert.ok(document.querySelector('form.agents-dialog-form'), 'Escape after an edit asks before discarding');
  await act(async () => button('Cancel').click());
  await settle();
  assert.ok(document.querySelector('form.agents-dialog-form'), 'so does Cancel');
  await unmount();
});

test('editing an existing agent shows its stored tools as chips, unknown names kept', async () => {
  listing = {
    agents: [],
    paired: [{ source: '.stacki/agents/reviewer.json', fields: { ok: true, value: pairedFields }, files: { claude: 'in-sync', codex: 'in-sync' } }],
    truncated: false,
  };
  await mount();
  await act(async () => button('Edit fields').click());
  await settle();
  assert.deepEqual(chips(), ['Read', 'Task', 'LegacyTool', 'mcp__github__get_issue'], 'every stored tool is a chip, as spelled');
  const before = saves.length;
  await act(async () => document.querySelector('form.agents-dialog-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
  await settle();
  assert.equal(saves.length, before + 1);
  assert.deepEqual(saves.at(-1).fields.tools, pairedFields.tools, 'saving unchanged writes the same tools back');
  await unmount();
  listing = { agents: [], paired: [], truncated: false };
});

// Goal: the Style panel's "Add custom styles in" list follows the project's stylesheets while it is open: a new file
// (empty, imported by nothing) appears in it with the menu still open, a removed one goes, the chosen place stays
// chosen, and the highlighted row stays the same row though rows move around it. A burst of changes costs two reads,
// a change to a file's text costs none, and a failed read keeps what is shown.
// Method: the real panel in the shared jsdom harness (stylePanelHarness.js) over a bridge whose file list the test
// changes, then announces the way Desktop does (`css:changed`).
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountStylePanel } = require('../../helpers/stylePanelHarness.js');
const { waitFor } = require('../../helpers/waitFor.js');

const MARKUP = '<main data-avb-p="0"><div class="card" data-avb-p="0.0">Card</div></main>';
const NODES = [
  { id: '0', kind: 'element', name: 'main', props: {}, children: [{ id: '0.0', kind: 'element', name: 'div', props: { class: 'card' }, children: [] }] },
];
const fileOf = (rel) => ({ rel, name: rel.split('/').pop(), path: `/fixture/${rel}`, size: 0 });

async function openPanel(context) {
  const panel = await mountStylePanel({
    sheets: [{ rel: 'src/styles/global.css', css: '.card { color: red; }' }],
    nodes: NODES,
    markup: MARKUP,
    selectedId: '0.0',
  });
  context.after(() => panel.unmount());
  const project = { files: ['src/styles/global.css'], reads: 0, fail: false };
  const listeners = new Set();
  const { avb } = panel.window;
  avb.onCssChanged = (callback) => {
    listeners.add(callback);
    return () => listeners.delete(callback);
  };
  avb.listStyleFiles = async () => {
    project.reads += 1;
    if (project.fail) {
      throw new Error('busy');
    }
    return { files: project.files.map(fileOf) };
  };
  const read = avb.readStyleFile;
  avb.readStyleFile = async (file) => (String(file).endsWith('global.css') ? read(file) : { css: '' });
  // The panel's one list listens from its first read: another project and back starts it over this bridge.
  panel.rerender({ project: { path: '/other' } });
  await panel.settle();
  panel.rerender({ project: { path: '/fixture' } });
  await panel.settle();
  project.reads = 0;
  const announce = (payload = {}) => {
    for (const listener of [...listeners]) {
      listener(payload);
    }
  };
  const trigger = () => panel.container.querySelector('.embed-editor_source-link button');
  const rows = () => [...panel.window.document.querySelectorAll('.embed-editor_source-link [role="option"], [role="listbox"] [role="option"]')];
  const names = () => [...new Set(rows().map((row) => row.textContent.trim()))].filter((name) => name.endsWith('.css'));
  const listsExactly = (expected) =>
    waitFor({ what: `the list ${expected.join(', ')}`, read: () => names().join(), until: (listed) => listed === expected.join() });
  return { panel, project, announce, trigger, rows, names, listsExactly };
}

test('a stylesheet made, renamed or removed shows in the open menu, and the choice and the highlighted row stay', async (context) => {
  const { panel, project, announce, trigger, rows, listsExactly } = await openPanel(context);
  const chosen = trigger().textContent;
  await panel.user('open the menu', () => trigger().click());
  await listsExactly(['src/styles/global.css']);
  const highlighted = () =>
    rows()
      .find((row) => row.classList.contains('is-active') || row.dataset.active !== undefined)
      ?.textContent.trim();
  const before = highlighted();
  await panel.data('a new, empty stylesheet above it', () => {
    project.files = ['src/styles/a-new.css', 'src/styles/global.css'];
    announce();
  });
  await listsExactly(['src/styles/a-new.css', 'src/styles/global.css']);
  assert.equal(highlighted(), before, 'the highlight stays on its row');
  await panel.data('renamed', () => {
    project.files = ['src/styles/global.css', 'src/styles/z-new.css'];
    announce();
  });
  await listsExactly(['src/styles/global.css', 'src/styles/z-new.css']);
  await panel.data('removed', () => {
    project.files = ['src/styles/global.css'];
    announce();
  });
  await listsExactly(['src/styles/global.css']);
  assert.equal(trigger().textContent, chosen, 'the chosen place stays chosen');
  assert.equal(trigger().getAttribute('aria-expanded'), 'true', 'the menu never closed');
});

test('a burst is two reads, a text change none, and a failed read keeps the list', async (context) => {
  const { panel, project, announce, trigger, names, listsExactly } = await openPanel(context);
  project.files = ['src/styles/global.css', 'src/styles/new.css'];
  for (let change = 0; change < 50; change += 1) {
    announce();
  }
  await panel.settle();
  assert.equal(project.reads, 2);
  announce({ contentOnly: true });
  await panel.settle();
  assert.equal(project.reads, 2, 'a save lists nothing');
  await panel.user('open the menu', () => trigger().click());
  await listsExactly(['src/styles/global.css', 'src/styles/new.css']);
  project.fail = true;
  announce();
  await panel.settle();
  assert.equal(project.reads, 3);
  assert.deepEqual(names(), ['src/styles/global.css', 'src/styles/new.css']);
});

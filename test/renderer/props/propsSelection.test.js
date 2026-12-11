// Mount the real panel and change node kinds in place. Hook order, settings
// retention and unmount cleanup are exercised across repeated selection changes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const directory = repoPath('node_modules/.stacki-test');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'props-selection.cjs');
buildSync({
  entryPoints: [repoPath('src/features/props/PropsPanel.tsx')],
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  logLevel: 'silent',
});
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
global.window = dom.window;
global.document = dom.window.document;
global.localStorage = dom.window.localStorage;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window']) {
  global[name] = dom.window[name];
}
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
global.ResizeObserver = dom.window.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
dom.window.Range.prototype.getBoundingClientRect = () => new dom.window.DOMRect();
dom.window.Range.prototype.getClientRects = () => [];
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
const React = require('react');
const { createRoot } = require('react-dom/client');
const { renderToStaticMarkup } = require('react-dom/server');
const { act } = React;
const { default: PropsPanel, BindField } = require(output);
const root = createRoot(document.getElementById('root'));
const noop = () => {};
const props = {
  schema: [],
  slotOptions: [],
  tagOptions: [],
  projectClasses: [],
  layouts: [],
  bindContext: {},
  allowAttrs: true,
  onSetProp: noop,
  onSetProps: noop,
  onRenameProp: noop,
  onSetText: noop,
  onSetContent: noop,
  onSetInline: noop,
  onOpenCode: noop,
  onSetComment: noop,
};
const nodes = [
  undefined,
  { id: 'one', kind: 'element', name: 'h1', props: {}, children: [] },
  { id: 'text', kind: 'text', value: 'Heading' },
  { id: 'component', kind: 'component', name: 'Button', props: {}, children: [] },
  { id: 'condition', kind: 'cond', op: '&&', test: 'shown', children: [] },
  { id: 'branch', kind: 'branch', name: 'then', children: [] },
  { id: 'raw', kind: 'raw', name: 'style', props: {}, inner: '' },
  { id: 'comment', kind: 'comment', value: 'Note' },
  { id: 'expression', kind: 'expr', value: '{title}' },
  { id: 'source', kind: 'raw-line', value: '<!doctype html>' },
  { id: 'frontmatter', kind: 'frontmatter' },
  { id: 'loop', kind: 'map', head: 'items.map((item) => (', children: [] },
];
const fragment = {
  id: 'fragment',
  kind: 'component',
  name: 'Fragment',
  props: { 'set:html': { type: 'expr', value: 'content' } },
  children: [],
};
(async () => {
  for (let pass = 0; pass < 2; pass++) {
    for (const node of nodes) {
      await act(async () => root.render(React.createElement(PropsPanel, { ...props, node })));
      assert.ok(document.querySelector('.panel-section'));
    }
  }
  await act(async () => root.render(React.createElement(PropsPanel, { ...props, node: nodes[1] })));
  // Settings starts open; closing it is remembered across selections and in storage.
  const toggle = document.querySelector('.props-group [aria-expanded]');
  assert.ok(toggle);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true', 'Settings is open by default');
  await act(async () => toggle.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
  assert.equal(document.querySelector('.props-group [aria-expanded]').getAttribute('aria-expanded'), 'false');
  await act(async () => root.render(React.createElement(PropsPanel, { ...props, node: nodes[2] })));
  await act(async () => root.render(React.createElement(PropsPanel, { ...props, node: nodes[1] })));
  assert.equal(document.querySelector('.props-group [aria-expanded]').getAttribute('aria-expanded'), 'false', 'closed stays closed across selections');
  assert.equal(dom.window.localStorage.getItem('stacki.props.settingsOpen'), 'closed', 'the choice is stored for other projects and restarts');
  await act(async () => document.querySelector('.props-group [aria-expanded]').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
  assert.equal(dom.window.localStorage.getItem('stacki.props.settingsOpen'), 'open', 'reopening is stored too');
  await act(async () => root.render(React.createElement(PropsPanel, { ...props, allowAttrs: false, node: fragment })));
  assert.equal(document.querySelector('.attr-name')?.textContent, 'set:html', 'Fragment directives appear in Attributes without a component rest prop');
  await act(async () => root.unmount());
  // No size limit: a value, a layout list, an attribute list and a child list far past the old caps are drawn, not refused.
  assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(BindField, { value: { type: 'expr', value: 'x'.repeat(100_000) }, onChange: noop })));
  // The panel reads a live store the server renderer has no snapshot for, so these draw on the client as the app does.
  for (const patch of [
    { layouts: Array(10001).fill({ name: 'Layout' }) },
    {
      node: {
        ...nodes[1],
        props: Object.fromEntries(Array.from({ length: 2_000 }, (_, index) => [`attr${index}`, { type: 'bare' }])),
      },
    },
    { node: { ...nodes[1], children: Array(20001).fill(nodes[2]) } },
  ]) {
    const crowdedRoot = createRoot(document.createElement('div'));
    await act(async () => crowdedRoot.render(React.createElement(PropsPanel, { ...props, node: nodes[1], ...patch })));
    await act(async () => crowdedRoot.unmount());
  }
  // A component with far more props than the old 512 still draws its panel.
  const wideSchema = Array.from({ length: 700 }, (_, index) => ({ name: `p${index}`, type: 'string', optional: true }));
  const wideHost = document.createElement('div');
  const wideRoot = createRoot(wideHost);
  await act(async () => wideRoot.render(React.createElement(PropsPanel, { ...props, node: nodes[1], schema: wideSchema })));
  assert.match(wideHost.textContent, /p699/i, 'the last prop is drawn');
  await act(async () => wideRoot.unmount());
  dom.window.close();
  console.log('props-selection: 24 node-kind transitions, settings retention, large inputs and structural bounds passed');
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});

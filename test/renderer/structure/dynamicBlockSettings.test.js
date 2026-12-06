// Goal: a page built from CMS sections (`{home.sections.map(({ _type, ...props }) => <Block {...(props as any)} />)}`)
// reads in the editor as the source it is. The Navigator lists the one `<Block>` tag the loop writes, never a row per
// item. Settings for a section shows its component's fields, every one bound to the purple chip of the value the tag
// passes (`props.title`; an object prop's fields `props.button.label`, drawn as the one-item row an object prop is),
// never the item's data as if the page wrote it; a value typed over a chip is written to the CMS file at the place the
// item's value was read from, and the page's markup is untouched. A field the template hands to an `href` (`button.to`)
// is a link whatever it is called, and is drawn as the link setter.
// Method: the fixture test/fixtures/pageBlocks is read by the shipping parser, dynamic-component reader and prop schema
// reader; the shell's pure helpers (src/app/shell/dynamicBindings.ts, dynamicSettings.ts) are bundled from source and
// called on that answer, invalid and changed values included; the real StructurePanel and PropsPanel render in JSDOM
// over that answer, and a one-item row is opened through the DOM.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { parsePage, parsePropSchema } = require('#dist/electron/parse/astroParser.js');
const { parseField } = require('#dist/shared/properties/propSchema.js');
const { readDynamicTags } = require('#dist/electron/properties/dynamicComponents/pageDynamicTags.js');
const { projectModuleHost } = require('#dist/electron/properties/dynamicComponents/moduleHost.js');
const { repoPath } = require('../../helpers/sources.js');

const buildDirectory = repoPath('node_modules/.stacki-test');
const FIXTURE = repoPath('test/fixtures/pageBlocks');
const PAGE_FILE = path.join(FIXTURE, 'src/pages/index.astro');
// One task boundary: the render and its effects land inside act; the panels draw synchronously, so nothing is timed.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const bundle = async (contents, name) => {
  const outfile = path.join(buildDirectory, name);
  await esbuild.build({
    stdin: { contents, resolveDir: repoPath('.'), loader: 'tsx' },
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'],
    loader: { '.css': 'empty' },
    logLevel: 'silent',
  });
  return require(outfile);
};

function installDom() {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
  global.window = dom.window;
  global.document = dom.window.document;
  global.navigator = dom.window.navigator;
  for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent']) {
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
  dom.window.Element.prototype.scrollIntoView = function scrollIntoView() {};
  dom.window.avb = { listAssets: async () => ({ entries: [] }), onAssetsChanged: () => () => {}, resolveSourcePath: async () => ({ ok: false }) };
  global.avb = dom.window.avb;
  require('../../helpers/popupDom.js').installPopupDOM(dom.window);
  return dom;
}

function checkBindings(helpers, reply, block) {
  const tags = helpers.indexDynamicTags(reply);
  const hero = helpers.dynamicCopyAt({ dynamicTags: tags }, '0.0.0.0.0', 0).copy;
  // The spread the tag writes, however it is written.
  assert.equal(helpers.spreadSourceOf(block.props, block.attrOrder), 'props', '`{...(props as any)}` spreads `props`');
  const spread = (value) => ({ [`...${value}`]: { type: 'spread', value } });
  assert.equal(helpers.spreadSourceOf(spread('props'), undefined), 'props');
  assert.equal(helpers.spreadSourceOf(spread('(section.data as Record<string, unknown>)!'), undefined), 'section.data');
  assert.equal(helpers.spreadSourceOf(spread('props satisfies Props'), undefined), 'props');
  assert.equal(helpers.spreadSourceOf({ component: { type: 'expr', value: 'Block' }, ...spread('rest') }, undefined), 'rest', 'a wrapper’s spread');
  assert.equal(helpers.spreadSourceOf({ title: { type: 'string', value: 'Hi' } }, undefined), undefined, 'no spread, nothing to bind to');
  assert.equal(helpers.memberPath('props', 'campus-name'), 'props["campus-name"]');
  assert.equal(helpers.memberPath('load()', 'title'), '(load()).title', 'code is wrapped, never read as a path');
  // Every field is the binding the source passes: words, a field the item leaves out, an object as its fields.
  const attrs = helpers.boundAttrs(hero, block, ['title', 'subtitle', 'image', 'button', 'tone']);
  assert.deepEqual(attrs.title, { type: 'expr', value: 'props.title' });
  assert.deepEqual(attrs.image, { type: 'expr', value: 'props.image' });
  assert.deepEqual(attrs.button, { type: 'expr', value: '{ label: props.button.label, to: props.button.to }' });
  assert.deepEqual(attrs.tone, { type: 'expr', value: 'props.tone' }, 'a declared field the item leaves out is still the spread’s');
  for (const [name, attr] of Object.entries(attrs)) {
    assert.equal(attr.type, 'expr', `${name} is bound, not a literal`);
  }
  // An attribute the tag writes itself is that prop's source.
  const written = { ...block.props, title: { type: 'expr', value: 'item.heading' } };
  assert.deepEqual(helpers.boundAttrs(hero, { props: written, attrOrder: undefined }, []).title, { type: 'expr', value: 'item.heading' });
  // No spread: the item's values, as before.
  assert.deepEqual(helpers.boundAttrs(hero, { props: {}, attrOrder: [] }, []).title, { type: 'string', value: 'Build pages from blocks' });
  // A list or an empty object is one chip; a key no object literal names plainly keeps the object one chip.
  assert.equal(helpers.bindingText(['a'], 'props.list'), 'props.list');
  assert.equal(helpers.bindingText({}, 'props.empty'), 'props.empty');
  assert.equal(helpers.bindingText({ 'say "hi"': 1 }, 'props.odd'), 'props.odd');
  assert.equal(helpers.bindingText({ 'campus-name': 'A' }, 'props.place'), '{ "campus-name": props.place["campus-name"] }');
  return { tags, hero, attrs };
}

function checkEdits(helpers, hero, attrs) {
  const edits = (name, next) => helpers.dataEditsOf(attrs[name], next);
  assert.deepEqual(edits('title', attrs.title), { ok: true, value: [] }, 'the binding it showed writes nothing');
  assert.deepEqual(edits('title', { type: 'string', value: 'Hi' }), { ok: true, value: [{ pointer: [], value: 'Hi' }] });
  assert.deepEqual(edits('title', { type: 'expr', value: '3' }), { ok: true, value: [{ pointer: [], value: 3 }] });
  assert.deepEqual(edits('title', undefined), { ok: true, value: [{ pointer: [], value: undefined }] }, 'an emptied field leaves the item');
  assert.deepEqual(edits('title', { type: 'expr', value: 'other.path' }), { ok: false, error: 'code' }, 'another binding is not data');
  assert.deepEqual(edits('title', { type: 'expr', value: '`${props.title}!`' }), { ok: false, error: 'code' }, 'code is not data');
  // An object: only the field that changed, at its key.
  assert.deepEqual(edits('button', { type: 'expr', value: '{ label: "Go", to: props.button.to }' }), {
    ok: true,
    value: [{ pointer: ['label'], value: 'Go' }],
  });
  assert.deepEqual(edits('button', { type: 'expr', value: '{ label: props.button.label }' }), { ok: true, value: [{ pointer: ['to'], value: undefined }] });
  assert.deepEqual(edits('button', { type: 'expr', value: '{ label: props.other, to: props.button.to }' }), { ok: false, error: 'code' });
  // Written into the data file's data at the item's place, nowhere else.
  const data = JSON.parse(fs.readFileSync(path.join(FIXTURE, 'src/content/home.json'), 'utf8'));
  const origin = helpers.originOfProp(hero, 'button');
  assert.deepEqual(origin, { file: 'src/content/home.json', pointer: ['sections', 0, 'button'] });
  const next = helpers.withEdits(data, origin.pointer, [{ pointer: ['label'], value: 'Go' }]);
  assert.equal(next.ok, true);
  assert.deepEqual(next.value.sections[0].button, { label: 'Go', to: '/about' });
  assert.deepEqual(next.value.sections.slice(1), data.sections.slice(1));
  const missing = helpers.withEdits(data, ['sections', 9], [{ pointer: ['label'], value: 'Go' }]);
  assert.deepEqual(missing, { ok: false, error: 'sections.9.label' }, 'a place the data does not have is refused, never invented');
}

async function checkNavigator(dom, StructurePanel, page) {
  const React = require('react');
  const { act } = require('react');
  const { createRoot } = require('react-dom/client');
  const container = dom.window.document.getElementById('root');
  const reactRoot = createRoot(container);
  const loop = page.nodes[0].children[0];
  // The loop returns `Block ? <Block … /> : null`: the tag is the condition's then branch.
  const block = loop.children[0].children[0].children[0];
  await act(async () => {
    reactRoot.render(
      React.createElement(StructurePanel, {
        pageState: { editable: true, model: page, source: '' },
        layouts: [],
        currentLayoutName: 'BaseLayout',
        selectedId: block.id,
        onSelect: () => {},
        onChangeLayout: () => {},
        onDropComponent: () => {},
        onMoveNode: () => {},
        onRemoveNode: () => {},
        onCopyNode: () => {},
        onDuplicateNode: () => {},
        onPasteNode: () => {},
        onCodeChange: () => {},
        onOpenCodePanel: () => {},
        hasClipboard: false,
      }),
    );
    await settle();
  });
  const rows = container.querySelectorAll(`.structure-node[data-node-id="${block.id}"]`);
  assert.equal(rows.length, 1, 'one row for the one tag the loop writes');
  assert.equal(rows[0].querySelector('.label').textContent, 'Block {...(props as any)}', 'the tag as written, spread and all');
  assert.equal(container.querySelectorAll('.structure-node.is-item').length, 0, 'no row per CMS item');
  await act(async () => reactRoot.unmount());
}

async function checkSettings(dom, PropsPanel, attrs) {
  const React = require('react');
  const { act } = require('react');
  const { createRoot } = require('react-dom/client');
  const source = fs.readFileSync(path.join(FIXTURE, 'src/components/blocks/Hero.astro'), 'utf8');
  const schema = parsePropSchema(source).map((field, index) => parseField(JSON.parse(JSON.stringify(field)), `Hero[${index}]`));
  // The template hands `button.to` to an href: the field is a link, though nothing in its name says so.
  const button = schema.find((field) => field.name === 'button');
  assert.equal(button.shape.find((member) => member.name === 'to').format, 'link');
  assert.equal(button.shape.find((member) => member.name === 'label').format, undefined, 'a field shown as words stays words');
  const container = dom.window.document.getElementById('root');
  const reactRoot = createRoot(container);
  const writes = [];
  const render = (values) =>
    React.createElement(PropsPanel, {
      slotOptions: [],
      takesSlotText: false,
      tagOptions: [],
      projectClasses: [],
      layouts: [],
      bindContext: {},
      allowAttrs: false,
      onSetProps: () => {},
      onRenameProp: () => {},
      onSetText: () => {},
      onSetContent: () => {},
      onSetInline: () => {},
      onOpenCode: () => {},
      onSetComment: () => {},
      schema,
      projectPath: FIXTURE,
      linkContext: { pages: [], projectPath: FIXTURE },
      node: { id: 'n0', kind: 'component', name: 'Hero', props: values, children: undefined },
      onSetProp: (name, value, immediate) => writes.push({ name, value, immediate }),
    });
  await act(async () => {
    reactRoot.render(render(attrs));
    await settle();
  });
  const field = (name) =>
    [...container.querySelectorAll('.props-field')].find((element) => element.querySelector('.prop-label')?.textContent.replaceAll('*', '').trim() === name);
  for (const name of ['title', 'subtitle', 'image']) {
    assert.ok(field(name)?.querySelector('.expr-chip'), `${name} is a purple chip`);
    assert.equal(field(name).querySelector('input') ?? undefined, undefined, `${name} shows no literal text box`);
  }
  // An object prop is its one item: one row, no Add item, no handle to drag; the row reads as the chip it holds.
  const group = field('button').querySelector('.object-group');
  assert.ok(group, 'the object is drawn as its own row');
  const rows = group.querySelectorAll('.list-field-row');
  assert.equal(rows.length, 1);
  assert.equal(group.querySelector('.list-field-add') ?? undefined, undefined, 'one item: nothing to add');
  assert.equal(group.querySelector('.list-field-grip') ?? undefined, undefined, 'one item: nothing to drag');
  assert.equal(rows[0].getAttribute('draggable'), 'false');
  assert.ok(rows[0].querySelector('.expr-chip'), 'the row reads as the bound value, a chip');
  await act(async () => {
    rows[0].querySelector('.list-field-text').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    await settle();
  });
  const editor = dom.window.document.querySelector('.list-item-editor');
  assert.ok(editor, 'a click opens the item’s fields');
  assert.equal(editor.querySelectorAll('.expr-chip').length, 2, 'label and to are chips too');
  // The same object with words in it: `to` is the link setter, `label` a text box.
  await act(async () => {
    dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    reactRoot.render(render({ button: { type: 'expr', value: '{ label: "Read more", to: "/about" }' } }));
    await settle();
  });
  await act(async () => {
    field('button')
      .querySelector('.list-field-text')
      .dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    await settle();
  });
  const opened = dom.window.document.querySelector('.list-item-editor');
  assert.ok(opened.querySelector('.link-types'), 'the traced href field is the link setter');
  assert.deepEqual(writes, [], 'opening and closing writes nothing');
  await act(async () => reactRoot.unmount());
}

(async () => {
  const source = fs.readFileSync(PAGE_FILE, 'utf8');
  const reply = readDynamicTags({ source, file: PAGE_FILE, host: projectModuleHost(FIXTURE) });
  const parsed = parsePage(source, { locs: true });
  assert.equal(parsed.editable, true, 'the fixture parses');
  const block = parsed.model.nodes[0].children[0].children[0].children[0].children[0]; // Layout › loop › condition › then › tag
  assert.equal(block.name, 'Block');
  const helpers = await bundle(
    [
      "export * from './src/features/dynamicBlocks/dynamicCopies';",
      "export { dynamicCopyAt } from './src/app/shell/dynamicBlocks';",
      "export { bindingText, boundAttrs, dataEditsOf, memberPath, spreadSourceOf } from './src/app/shell/dynamicBindings';",
      "export { originOfProp, withEdits } from './src/app/shell/dynamicSettings';",
    ].join('\n'),
    'dynamic-block-settings-helpers.cjs',
  );
  const { hero, attrs } = checkBindings(helpers, reply, block);
  checkEdits(helpers, hero, attrs);
  assert.ok(source.includes('{...(props as any)}'), 'the page’s markup is what it was: edits go to the data');
  const dom = installDom();
  const { default: StructurePanel } = await bundle(
    "export { default } from './src/features/structure/StructurePanel';",
    'dynamic-block-settings-navigator.cjs',
  );
  await checkNavigator(dom, StructurePanel, parsed.model);
  const { default: PropsPanel } = await bundle("export { default } from './src/features/props/PropsPanel';", 'dynamic-block-settings-panel.cjs');
  await checkSettings(dom, PropsPanel, attrs);
  console.log('dynamicBlockSettings: ok');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

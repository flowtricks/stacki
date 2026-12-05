// Goal: inside a component opened from an instance, a class that instance passed in
// is marked as the instance's on the chips that style it, and a rule for it is
// written to the page, not the component. The marketing site's home page has
// `<ContentWrapper class="hero_inner" column1Class="hero_copy">`, and
// ContentWrapper renders column 1 as `<div class:list={[column1Class]}>`. With no
// rule of its own, `.hero_copy` is not a chip (the well lists only selectors with
// styles) until it is typed in the box; then it is the pending chip, the instance's.
// Method: the panel's own pieces with no React. The host is set the way the app
// sets it (a component open, the page it is shown on, the classes the canvas
// reported); the chip list comes from chipsFor over a rule model the real matcher
// built; the write target from instanceSourceKey and embedWriteTarget over
// documents parsed from real `.astro` text. Valid and invalid shapes both: no
// instance outside a component, no page block that is scoped.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test');
fs.mkdirSync(directory, { recursive: true });
const bundle = path.join(directory, 'instance-class-chips.bundle.js');
esbuild.buildSync({
  stdin: {
    contents: [
      "export { parseRegion, collectRules, splitEmbed } from './src/features/style/model/css';",
      "export { computeRuleModel } from './src/features/style/model/cascade';",
      "export { EmbedDocument } from './src/features/style/model/webflow';",
      "export { selectedInstanceClasses } from './src/features/style/model/webflowElement';",
      "export { instanceClassesOf, instanceSourceKey, namesInstanceClass, withInstanceChips, writableRegion } from './src/features/style/model/instanceClasses';",
      "export { chipsFor, classToAddForTyped, embedWriteTarget, createRuleForWrite } from './src/features/style/embed/editorModel';",
      "export { classifySelector, selectorAccessibleLabel } from './src/features/style/embed/LayoutRows';",
      "export { chipHint } from './src/features/style/embed/SelectorPicker';",
      "export { setHost, getHost } from './src/features/style/model/host';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'tsx',
  },
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});
const model = require(bundle);

const PAGE = '/site/src/pages/index.astro';
const COMPONENT = '/site/src/components/wrapper/ContentWrapper.astro';
const SHEET = '/site/src/styles/global.css';
const BASE = { key: '', label: 'Base', breakpoint: undefined, embedAtContext: '' };

// ContentWrapper's tree as the open component: layout > column 1.
const COLUMN = { id: '0.0', kind: 'element', name: 'div', props: { 'class:list': { type: 'expr', value: '[column1Class]' } } };
const LAYOUT = { id: '0', kind: 'element', name: 'div', props: { 'class:list': { type: 'expr', value: '["layout", className]' } }, children: [COLUMN] };

function openComponent(overrides) {
  model.setHost({
    ...model.getHost(),
    nodes: [LAYOUT],
    selectedId: COLUMN.id,
    openFilePath: COMPONENT,
    openFileKind: 'component',
    contextPagePath: PAGE,
    renderedClasses: ['hero_copy'],
    ...overrides,
  });
}

// The component's own rules, matched against layout > column.
const COMPONENT_CSS = `.layout > :first-child { min-width: 0; }\n:focus-visible { outline: 2px solid; }`;
const NODES = {
  layout: { tag: 'div', classes: ['layout', 'hero_inner'], parent: undefined, children: ['column'] },
  column: { tag: 'div', classes: ['hero_copy'], parent: 'layout', children: [] },
};
const view = {
  truncated: false,
  parentKey: (key) => NODES[key].parent,
  childKeys: (key) => NODES[key].children,
  elementChildKeys: (key) => NODES[key].children,
  snapshot: async (key) => ({ tag: NODES[key].tag, id: undefined, classes: NODES[key].classes, classList: NODES[key].classes, attributes: {} }),
};

async function ruleModelOf(css, embedKey, options = {}) {
  const region = model.parseRegion({ start: 0, end: css.length, css, root: undefined });
  const rules = model.collectRules(region, {
    embedKey,
    embedLabel: embedKey,
    fromComponent: false,
    componentName: undefined,
    regionIndex: 0,
    idSeed: embedKey,
    order: { n: 0 },
  });
  return model.computeRuleModel(rules, { rootKey: options.rootKey ?? 'column', view: options.view ?? view });
}

function chips(ruleModel, instanceClasses, pick = {}) {
  return model.chipsFor({
    model: ruleModel,
    nativeModel: undefined,
    currentContext: BASE,
    activeSelector: '',
    selectedSelectorText: undefined,
    tokens: [],
    classList: ['hero_copy'],
    removedClasses: new Set(),
    pseudo: '',
    instanceClasses,
    ...pick,
  });
}

// An `.astro` source parsed the way webflow.ts parses the context page: every block.
function astroDocument(key, filePath, code) {
  const { segments, regions } = model.splitEmbed(code);
  const parsed = regions.map((region) => model.parseRegion(region));
  return new model.EmbedDocument(
    {
      key,
      label: key,
      classNames: [],
      fromComponent: false,
      componentName: undefined,
      order: 0,
      element: filePath,
      origin: { kind: 'astro', path: filePath, reach: 'page' },
    },
    code,
    segments,
    parsed,
  );
}
function sheetDocument(key, filePath, css) {
  const region = model.parseRegion({ start: 0, end: css.length, css, root: undefined });
  return new model.EmbedDocument(
    { key, label: key, classNames: [], fromComponent: false, componentName: undefined, order: 1, element: filePath, origin: { kind: 'file', path: filePath } },
    css,
    ['', ''],
    [region],
  );
}
function componentDocument() {
  const css = COMPONENT_CSS;
  const region = model.parseRegion({ start: 0, end: css.length, css, root: undefined });
  return new model.EmbedDocument(
    {
      key: `node:${COMPONENT}:1`,
      label: '<style is:global>',
      classNames: [],
      fromComponent: true,
      componentName: 'ContentWrapper',
      order: 2,
      element: '1',
      origin: { kind: 'node', nodeId: '1', filePath: COMPONENT },
    },
    css,
    ['', ''],
    [region],
  );
}
const PAGE_KEY = `astro:${PAGE}`;
const PAGE_CODE = `---\n---\n<main></main>\n<style>\n.hero { color: red; }\n</style>\n<style is:global>\n.page_wrap { display: block; }\n</style>\n`;
const SCOPED_PAGE_CODE = `---\n---\n<main></main>\n<style>\n.hero { color: red; }\n</style>\n`;

test('the instance class of column 1 is the element’s instance class, and only there', () => {
  openComponent({});
  assert.deepEqual(model.selectedInstanceClasses(['hero_copy']), ['hero_copy']);
  // The layout's literal `layout` is the component's; `hero_inner` came from the page.
  openComponent({ selectedId: LAYOUT.id, renderedClasses: ['layout', 'hero_inner'] });
  assert.deepEqual(model.selectedInstanceClasses(['layout', 'hero_inner']), ['hero_inner']);
  // A page, or a component opened on its own, has no instance to speak of.
  openComponent({ openFileKind: 'page', openFilePath: PAGE });
  assert.deepEqual(model.selectedInstanceClasses(['hero_copy']), []);
  openComponent({ contextPagePath: undefined });
  assert.deepEqual(model.selectedInstanceClasses(['hero_copy']), []);
});

test('instanceClassesOf leaves out authored classes, Astro scope hashes and duplicates, with no fixed cap', () => {
  assert.deepEqual(model.instanceClassesOf({ authored: ['x'], rendered: ['x', 'card', 'card', 'astro-j7pv25f6'] }), ['card']);
  assert.deepEqual(model.instanceClassesOf({ authored: [], rendered: [] }), []);
  const many = Array.from({ length: 50 }, (_, index) => `c${index}`);
  assert.equal(model.instanceClassesOf({ authored: [], rendered: many }).length, 50, 'every rendered class the source does not name');
});

// The owner's rule: the well shows only selectors with styles, plus the one just typed.
// Button.astro renders `class:list={["button_wrap", emphasis !== "primary" && emphasis]}`,
// so a secondary button carries `.secondary` with no rule of its own (only the nested
// `.button_wrap { &.secondary {} }`). It used to sit in the well as a dashed chip that
// never went away.
test('an instance class with no rule of its own is not a chip until it is typed', async () => {
  const ruleModel = await ruleModelOf(COMPONENT_CSS, `node:${COMPONENT}:1`);
  const listed = chips(ruleModel, ['hero_copy']);
  assert.ok(!listed.some((entry) => entry.text === '.hero_copy'), `no .hero_copy chip: ${listed.map((entry) => entry.text).join(', ')}`);
  assert.ok(!listed.some((entry) => entry.pending === true), 'nothing typed, nothing pending');
  assert.ok(
    listed.some((entry) => entry.text === '.layout > :first-child'),
    'the component’s chips stay',
  );
  // Typed in the box, it is the pending chip, marked as the instance's.
  const typed = chips(ruleModel, ['hero_copy'], {
    activeSelector: '.hero_copy',
    selectedSelectorText: '.hero_copy',
    tokens: [{ name: 'class:hero_copy', kind: 'class' }],
  });
  const chip = typed.find((entry) => entry.text === '.hero_copy');
  assert.ok(chip, `.hero_copy is a chip once typed: ${typed.map((entry) => entry.text).join(', ')}`);
  assert.equal(chip.fromInstance, true);
  assert.equal(chip.pending, true, 'no rule styles it yet');
  const classified = model.classifySelector(chip);
  assert.equal(model.chipHint(classified, { active: false, dimmed: false }), 'from this instance, no styles yet');
  assert.equal(model.selectorAccessibleLabel(classified, '.hero_copy'), '.hero_copy, instance selector');
});

test('a styled instance class keeps one chip, marked as the instance’s', async () => {
  const ruleModel = await ruleModelOf(`.hero_copy { max-width: 40rem; }`, PAGE_KEY);
  const listed = chips(ruleModel, ['hero_copy']).filter((entry) => entry.text === '.hero_copy');
  assert.equal(listed.length, 1);
  assert.equal(listed[0].fromInstance, true);
  assert.notEqual(listed[0].pending, true);
  assert.equal(model.namesInstanceClass('.hero_inner > .hero_copy:hover', ['hero_copy']), true);
  assert.equal(model.namesInstanceClass('.layout > :first-child', ['hero_copy']), false);
  assert.equal(model.namesInstanceClass('', ['hero_copy']), false);
});

test('a rule for the instance class is written into the page’s global block, not the component', () => {
  const page = astroDocument(PAGE_KEY, PAGE, PAGE_CODE);
  const component = componentDocument();
  const sheet = sheetDocument(`file:${SHEET}`, SHEET, '.u-hide { display: none; }');
  const documents = [page, sheet, component];
  const input = { activeSelector: '.hero_copy', instanceClasses: ['hero_copy'], documents, contextPagePath: PAGE, homeEmbedKey: undefined };
  assert.equal(model.instanceSourceKey(input), PAGE_KEY);
  // A component selector is the component's: the source is left alone.
  assert.equal(model.instanceSourceKey({ ...input, activeSelector: '.layout > :first-child' }), undefined);
  // A rule that already exists is joined where it is.
  assert.equal(model.instanceSourceKey({ ...input, homeEmbedKey: `file:${SHEET}` }), `file:${SHEET}`);
  // A page with only a scoped block would hash the class away: the stylesheet takes it.
  const scoped = astroDocument(PAGE_KEY, PAGE, SCOPED_PAGE_CODE);
  assert.equal(model.instanceSourceKey({ ...input, documents: [scoped, sheet, component] }), `file:${SHEET}`);
  assert.equal(model.instanceSourceKey({ ...input, documents: [scoped, component] }), undefined);

  const documentByKey = new Map(documents.map((document) => [document.source.key, document]));
  const where = model.embedWriteTarget({ model: undefined, selectedEmbedKey: PAGE_KEY, documentByKey }, undefined);
  assert.ok(where);
  assert.equal(where.embedDocument, page);
  assert.equal(where.region, page.regions[1], 'the `<style is:global>` block, not the scoped one before it');
  const wrote = model.createRuleForWrite(where.region, {
    nested: undefined,
    bpMedia: undefined,
    embedContext: undefined,
    wrapper: undefined,
    selector: '.hero_copy',
    write: { prop: 'max-width', value: '40rem', important: false },
  });
  assert.equal(wrote, true);
  assert.match(page.regions[1].root.toString(), /\.hero_copy\s*\{\s*max-width: 40rem/);
  assert.doesNotMatch(page.regions[0].root.toString(), /hero_copy/);
  assert.doesNotMatch(component.regions[0].root.toString(), /hero_copy/);
});

// Button.astro's secondary button: `<a class:list={["button_wrap", emphasis]}>` renders
// `a.button_wrap.secondary`, and its only `.secondary` rule is nested in `.button_wrap`.
const BUTTON_NODES = { button: { tag: 'a', classes: ['button_wrap', 'secondary'], parent: undefined, children: [] } };
const buttonView = {
  truncated: false,
  parentKey: (key) => BUTTON_NODES[key].parent,
  childKeys: (key) => BUTTON_NODES[key].children,
  elementChildKeys: (key) => BUTTON_NODES[key].children,
  snapshot: async (key) => ({ tag: 'a', id: undefined, classes: BUTTON_NODES[key].classes, classList: BUTTON_NODES[key].classes, attributes: {} }),
};
const BUTTON_TOKENS = [
  { name: 'tag:a', kind: 'tag' },
  { name: 'class:button_wrap', kind: 'class' },
  { name: 'class:secondary', kind: 'class' },
];
const BUTTON_CSS = `.button_wrap { display: flex; &:disabled { opacity: 0.5; } &.secondary { background: none; } }`;

function buttonChips(ruleModel, pick = {}) {
  return model.chipsFor({
    model: ruleModel,
    nativeModel: undefined,
    currentContext: BASE,
    activeSelector: '.button_wrap',
    selectedSelectorText: undefined,
    tokens: BUTTON_TOKENS,
    classList: ['button_wrap', 'secondary'],
    removedClasses: new Set(),
    pseudo: '',
    instanceClasses: ['secondary'],
    ...pick,
  });
}

test('a class with only a compound rule shows only the compound chip', async () => {
  const ruleModel = await ruleModelOf(BUTTON_CSS, `node:${COMPONENT}:1`, { rootKey: 'button', view: buttonView });
  const listed = buttonChips(ruleModel);
  const texts = listed.map((entry) => entry.text);
  assert.ok(!texts.includes('.secondary'), `no .secondary chip: ${texts.join(', ')}`);
  assert.ok(texts.includes('.button_wrap'), 'the styled class keeps its chip');
  const compound = listed.find((entry) => entry.text === '.button_wrap.secondary');
  assert.ok(compound, `the compound rule is a chip: ${texts.join(', ')}`);
  assert.equal(compound.fromInstance, true, 'it names the instance class');
  assert.notEqual(compound.pending, true);
  assert.ok(!listed.some((entry) => entry.pending === true), 'nothing typed, nothing pending');
});

test('a typed selector is pending, solid once styled, and gone when the pick moves on', async () => {
  const unstyled = await ruleModelOf(BUTTON_CSS, `node:${COMPONENT}:1`, { rootKey: 'button', view: buttonView });
  // Typed in the box: dashed while it has no rule.
  const typed = buttonChips(unstyled, { activeSelector: '.secondary', selectedSelectorText: '.secondary' });
  const pending = typed.filter((entry) => entry.text === '.secondary');
  assert.equal(pending.length, 1);
  assert.equal(pending[0].pending, true);
  // Its first property lands: the same chip, now a styled one.
  const styled = await ruleModelOf(`${BUTTON_CSS}\n.secondary { color: red; }`, PAGE_KEY, { rootKey: 'button', view: buttonView });
  const solid = buttonChips(styled, { activeSelector: '.secondary', selectedSelectorText: '.secondary' }).filter((entry) => entry.text === '.secondary');
  assert.equal(solid.length, 1, 'never doubled');
  assert.notEqual(solid[0].pending, true);
  // Clicking away without styles (another element, a deselect, another chip) clears the
  // pick, and with it the chip; selecting the element again starts from the default.
  assert.ok(!buttonChips(unstyled, { activeSelector: '', selectedSelectorText: undefined }).some((entry) => entry.text === '.secondary'));
  assert.ok(!buttonChips(unstyled, { activeSelector: '.button_wrap', selectedSelectorText: '.button_wrap' }).some((entry) => entry.text === '.secondary'));
  assert.ok(!buttonChips(unstyled).some((entry) => entry.text === '.secondary'), 'reselecting does not bring it back');
});

test('typing a class puts it on the element only when the element does not render it', () => {
  assert.equal(model.classToAddForTyped('.card', BUTTON_TOKENS), 'card', 'a new class goes on the element');
  assert.equal(model.classToAddForTyped(' .card ', BUTTON_TOKENS), 'card');
  assert.equal(model.classToAddForTyped('.secondary', BUTTON_TOKENS), undefined, 'the instance’s class is already there: the markup is left alone');
  assert.equal(model.classToAddForTyped('.button_wrap', BUTTON_TOKENS), undefined);
  assert.equal(model.classToAddForTyped('.card:hover', BUTTON_TOKENS), undefined, 'not a lone class');
  assert.equal(model.classToAddForTyped('.a .b', BUTTON_TOKENS), undefined);
  assert.equal(model.classToAddForTyped('a', BUTTON_TOKENS), undefined);
  assert.equal(model.classToAddForTyped('.card', []), 'card');
});

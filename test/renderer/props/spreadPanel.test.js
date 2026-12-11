// Goal: the Settings panel tells the truth about a tag that has spreads, and its
// edits never touch a spread. A prop a spread fills is drawn filled, with a chip
// of the spread's own words inside its field; one it may fill holds only that
// chip; a tag's own value has no chip, and its label's tooltip says it wins;
// nothing stands beside a label. A required prop it supplies raises no warning. Opening, focusing and leaving fields writes
// nothing. An edit writes one attribute on the side of the spread where Astro
// lets it win, in one edit; Reset removes only that attribute.
// Method: the real PropsPanel is mounted in jsdom over a page parsed by the
// built parser. Every write goes through the app's own gesture (propsGesture)
// and the planner (previewEdits), and the file's bytes are compared exactly;
// the panel is then drawn again from the new bytes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test, afterEach } = require('node:test');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { parsePage } = require('#dist/electron/parse/astroParser.js');
const { parsePageResult } = require('#dist/shared/page/pageNode.js');
const { previewEdits } = require('#dist/electron/documents/editPreview.js');
const { NODE_PROJECTOR } = require('#dist/electron/documents/documentDisk.js');

const directory = repoPath('node_modules/.stacki-test/spread-panel');
fs.mkdirSync(directory, { recursive: true });
const entry = path.join(directory, 'entry.js');
fs.writeFileSync(
  entry,
  [
    `export { default as PropsPanel } from ${JSON.stringify(repoPath('src/features/props/PropsPanel.tsx'))};`,
    `export { propsGesture } from ${JSON.stringify(repoPath('src/editor/editGestures.ts'))};`,
    `export { nodeRefIn } from ${JSON.stringify(repoPath('src/editor/pageEdits.ts'))};`,
  ].join('\n'),
);
const output = path.join(directory, 'bundle.cjs');
buildSync({
  entryPoints: [entry],
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'],
  loader: { '.css': 'empty', '.svg': 'text', '.png': 'file' },
  logLevel: 'silent',
});
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
global.window = dom.window;
global.document = dom.window.document;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'HTMLInputElement', 'HTMLTextAreaElement']) {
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
const { act } = React;
const app = require(output);
require('../../helpers/popupDom.js').installPopupDOM(dom.window);

const field = (name, type, extra = {}) => ({ name, type, optional: true, ...extra });
const SCHEMA = [
  field('title', 'string', { optional: false }),
  field('featured', 'boolean', { default: false }),
  field('count', 'number'),
  field('tone', 'enum', { options: ['calm', 'loud', 'quiet'], default: 'calm' }),
  field('note', 'string', { default: 'the default note' }),
];

const PAGE = `---
import Card from '../components/Card.astro';
const cardProps = { title: "From the object", featured: true, count: 3, tone: "loud" };
---
<Card {...cardProps} />
`;

let mounted;
afterEach(async () => {
  if (mounted) {
    await act(async () => mounted.unmount());
    mounted = undefined;
  }
});

// A page held as bytes, with the panel drawn over its first tag and every write applied to those bytes.
async function openPage(source, options = {}) {
  const page = { source, writes: [] };
  const container = document.getElementById('root');
  container.replaceChildren();
  mounted = createRoot(container);
  const read = () => {
    const parsed = parsePageResult(parsePage(page.source, { locs: true }));
    assert.equal(parsed.editable, true, page.source);
    return parsed.model;
  };
  const tagOf = (model) => model.nodes.find((node) => node.kind === 'component' || (node.kind === 'element' && node.name !== 'style'));
  const write = (patch, placements) => {
    const model = read();
    const node = tagOf(model);
    const gesture = app.propsGesture(node.id, patch, { coalesceKey: undefined, urgency: true, placements });
    const bytes = Buffer.from(page.source);
    const origin = { checksum: NODE_PROJECTOR.hash(bytes), source: page.source, model };
    const edits = gesture.request((id) => app.nodeRefIn(origin, id), origin);
    const planned = previewEdits('/site/src/pages/index.astro', bytes, origin.checksum, edits);
    assert.equal(planned.ok, true, JSON.stringify(planned));
    page.writes.push({ patch, placements });
    page.source = Buffer.from(planned.value.bytes).toString('utf8');
  };
  const draw = async () => {
    const model = read();
    const node = tagOf(model);
    const context = { frontmatter: model.extraFrontmatter, imports: model.imports, ancestorHeads: [] };
    await act(async () =>
      mounted.render(
        React.createElement(app.PropsPanel, {
          node,
          schema: options.schema ?? (node.kind === 'element' ? [field('title', 'string'), field('href', 'string')] : SCHEMA),
          allowAttrs: node.kind === 'element',
          bindContext: context,
          loopContext: context,
          onSetProp: (name, value, _immediate, placements) => write({ [name]: value }, placements),
          onSetProps: (_id, patch, placements) => write(patch, placements),
          onRenameProp: () => {},
          onSetText: () => {},
          onSetContent: () => {},
          onSetInline: () => {},
        }),
      ),
    );
  };
  await draw();
  const fieldOf = (name) => {
    const label = [...container.querySelectorAll('.prop-label')].find((candidate) => candidate.textContent.trim() === name);
    assert.ok(label, `the ${name} field is drawn`);
    return label.closest('.props-field');
  };
  return {
    page,
    draw,
    container,
    fieldOf,
    label: (name) => fieldOf(name).querySelector('.prop-label'),
    mark: (name) => fieldOf(name).querySelector('.prop-spread'),
    input: (name) => fieldOf(name).querySelector('input, textarea'),
    button: (name, text) => [...fieldOf(name).querySelectorAll('button')].find((candidate) => candidate.textContent.trim() === text),
  };
}

async function type(input, text) {
  const prototype = input.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
  await act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(input, text);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
}
const click = async (element) => act(async () => element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
const altClick = async (element) => act(async () => element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, altKey: true })));

test('fields a spread fills are drawn filled, with the spread in the field, and not reported missing', async () => {
  const panel = await openPage(PAGE);
  assert.equal(panel.input('title').value, 'From the object');
  assert.equal(panel.input('count').value, '3');
  assert.equal(panel.button('featured', 'True').getAttribute('aria-pressed'), 'true');
  assert.match(panel.fieldOf('tone').textContent, /loud/);
  for (const name of ['title', 'featured', 'count', 'tone']) {
    assert.equal(panel.mark(name).textContent, '...cardProps', name);
    assert.equal(panel.mark(name).getAttribute('aria-label'), 'From ...cardProps', name);
    assert.equal(panel.mark(name).getAttribute('data-tooltip'), 'From ...cardProps', name);
    assert.equal(panel.mark(name).closest('label') ?? undefined, undefined, `${name}: nothing stands beside the label`);
    assert.equal(panel.label(name).classList.contains('set'), false, `${name} is not written on the tag`);
  }
  assert.equal(panel.mark('note') ?? undefined, undefined, 'a key the object does not have is untouched');
  assert.equal(panel.input('note').getAttribute('placeholder'), 'the default note');
  assert.equal(panel.container.querySelector('.prop-required.missing') ?? undefined, undefined);
  // The spread keeps its own read-only row, never a text field of its own.
  assert.match(panel.container.textContent, /\{\.\.\.cardProps\}/);
  assert.equal(panel.page.writes.length, 0);
});

test('a required prop the spread surely lacks is still reported missing', async () => {
  const panel = await openPage(PAGE.replace('title: "From the object", ', ''));
  assert.ok(panel.container.querySelector('.prop-required.missing'));
});

test('focusing and leaving every field writes nothing', async () => {
  const panel = await openPage(PAGE);
  for (const input of panel.container.querySelectorAll('input, textarea')) {
    await act(async () => input.focus());
    await act(async () => input.blur());
  }
  assert.equal(panel.page.writes.length, 0);
  assert.equal(panel.page.source, PAGE);
});

test('editing writes one attribute after the spread; Reset removes only it and shows the spread again', async () => {
  const panel = await openPage(PAGE);
  await type(panel.input('title'), 'Mine');
  assert.equal(panel.page.source, PAGE.replace('{...cardProps} />', '{...cardProps} title="Mine" />'));
  assert.equal(panel.page.writes.length, 1);
  await panel.draw();
  assert.equal(panel.input('title').value, 'Mine');
  assert.equal(panel.mark('title') ?? undefined, undefined, 'its own value is all the field shows');
  assert.equal(panel.label('title').getAttribute('data-tooltip'), 'Overrides ...cardProps. Reset to use it again.');
  assert.equal(panel.label('title').classList.contains('set'), true);
  await altClick(panel.label('title'));
  assert.equal(panel.page.source, PAGE, 'the file is byte for byte as before');
  await panel.draw();
  assert.equal(panel.input('title').value, 'From the object');
  assert.ok(panel.mark('title'), 'the chip is back');
});

test('a value written before the spread shows the spread, and editing it moves it after', async () => {
  const source = PAGE.replace('<Card {...cardProps} />', '<Card title="lost" {...cardProps} id="x" />');
  const panel = await openPage(source);
  assert.equal(panel.input('title').value, 'From the object');
  assert.match(panel.mark('title').getAttribute('aria-label'), /replaces the value written/);
  await type(panel.input('title'), 'Mine');
  assert.equal(panel.page.source, source.replace('<Card title="lost" {...cardProps} id="x" />', '<Card {...cardProps} id="x" title="Mine" />'));
  await panel.draw();
  await type(panel.input('title'), 'Mine again');
  assert.equal(panel.page.source, source.replace('<Card title="lost" {...cardProps} id="x" />', '<Card {...cardProps} id="x" title="Mine again" />'));
});

test('a multi-line tag keeps its layout and its spreads byte for byte', async () => {
  const source = PAGE.replace('<Card {...cardProps} />', '<Card\n  count={9}\n  {...cardProps}\n  {...{ extra: 1 }}\n/>');
  const panel = await openPage(source);
  await type(panel.input('count'), '12');
  assert.equal(panel.page.source, source.replace('  count={9}\n  {...cardProps}\n  {...{ extra: 1 }}', '  {...cardProps}\n  {...{ extra: 1 }}\n  count={12}'));
});

test('a switch set to the component default is written, since leaving it out would bring the spread back', async () => {
  const panel = await openPage(PAGE);
  await click(panel.button('featured', 'False'));
  assert.equal(panel.page.source, PAGE.replace('{...cardProps} />', '{...cardProps} featured={false} />'));
});

test('clearing a number field removes only the override, and the field stays empty until it is left', async () => {
  const source = PAGE.replace('{...cardProps} />', '{...cardProps} count={8} />');
  const panel = await openPage(source);
  await type(panel.input('count'), '');
  assert.equal(panel.page.source, PAGE);
  await panel.draw();
  assert.equal(panel.input('count').value, '', 'empty while typing goes on');
  assert.equal(panel.input('count').getAttribute('placeholder'), '3', 'the spread value waits as the placeholder');
  await act(async () => panel.input('count').blur());
  assert.equal(panel.input('count').value, '3');
  assert.equal(panel.page.writes.length, 1);
});

test('emptying a field only the spread fills writes nothing', async () => {
  const panel = await openPage(PAGE);
  await type(panel.input('count'), '');
  await act(async () => panel.input('count').blur());
  assert.equal(panel.page.writes.length, 0);
  assert.equal(panel.input('count').value, '3');
});

test('on a plain element the override goes before the spread, where the browser keeps it', async () => {
  const source = `---\nconst link = { href: "/from-spread", title: "T" };\n---\n<a {...link}>Go</a>\n`;
  const panel = await openPage(source);
  assert.equal(panel.input('href').value, '/from-spread');
  await type(panel.input('href'), '/mine');
  assert.equal(panel.page.source, source.replace('<a {...link}>', '<a href="/mine" {...link}>'));
  await panel.draw();
  await type(panel.input('href'), '/mine/2');
  assert.equal(panel.page.source, source.replace('<a {...link}>', '<a href="/mine/2" {...link}>'));
});

test('a value written after a spread on an element has no effect until editing moves it before', async () => {
  const source = `---\nconst link = { href: "/from-spread" };\n---\n<a {...link} href="/dead">Go</a>\n`;
  const panel = await openPage(source);
  assert.equal(panel.input('href').value, '/from-spread');
  await type(panel.input('href'), '/mine');
  assert.equal(panel.page.source, source.replace('<a {...link} href="/dead">', '<a href="/mine" {...link}>'));
});

test('a spread whose keys cannot be known marks fields as maybe filled and chooses nothing', async () => {
  const source = PAGE.replace('const cardProps = {', 'const cardProps = makeProps() ?? {');
  const panel = await openPage(source);
  for (const name of ['title', 'featured', 'count', 'tone', 'note']) {
    assert.equal(panel.mark(name).classList.contains('maybe'), true, name);
    assert.equal(panel.mark(name).getAttribute('aria-label'), 'May come from ...cardProps', name);
  }
  assert.equal(panel.input('title').value, '');
  assert.equal(
    [...panel.container.querySelectorAll('.prop-label')].some((label) => ['class', 'style'].includes(label.textContent.trim())),
    false,
    'an unknown spread adds no field the component does not declare',
  );
  assert.equal(panel.input('note').getAttribute('placeholder'), '', 'the chip says it, so the empty box adds no words');
  assert.doesNotMatch(panel.container.textContent, /May come from/);
  assert.equal(panel.container.querySelector('.prop-required.missing') ?? undefined, undefined);
  assert.equal(panel.fieldOf('featured').querySelector('[aria-pressed="true"]') ?? undefined, undefined, 'no choice is marked');
  await click(panel.button('featured', 'False'));
  assert.equal(panel.page.source, source.replace('{...cardProps} />', '{...cardProps} featured={false} />'));
});

test('a variant the spread picks narrows the fields as a written one would, without removing anything', async () => {
  const unions = [
    {
      names: ['tone', 'count'],
      branches: [
        { pins: { tone: ['loud'] }, forbids: [], defaults: {}, rules: {} },
        { pins: { tone: ['calm', 'quiet'] }, forbids: ['count'], defaults: {}, rules: {} },
      ],
    },
  ];
  const schema = SCHEMA.map((item) => (item.name === 'tone' ? { ...item, unions } : item));
  const panel = await openPage(PAGE, { schema });
  assert.ok(panel.fieldOf('count'), 'tone="loud" from the spread: its variant has a count');
  assert.equal(panel.page.writes.length, 0);
});

// A spread nobody can read, over one field of every kind of control.
const KINDS = [
  field('text', 'string', { default: 'the default text' }),
  field('count', 'number'),
  field('tone', 'enum', { options: ['calm', 'loud', 'quiet'], default: 'calm' }),
  field('side', 'enum', { options: ['left', 'right'], default: 'left' }),
  field('featured', 'boolean', { default: false }),
  field('tags', 'code'),
  field('meta', 'code', { codeKind: 'object', valueType: { kind: 'shape', shape: { kind: 'record' } } }),
  field('accent', 'string', { default: '#ff0000' }),
];
const UNREADABLE = `---
import Card from '../components/Card.astro';
---
<Card {...layoutProps(page, slug)} />
`;
const CHIP = '...layoutProps(page, slug)';

test('every kind of control holds the spread chip inside its field, directly before the control', async () => {
  const panel = await openPage(UNREADABLE, { schema: KINDS });
  for (const { name } of KINDS) {
    const mark = panel.mark(name);
    assert.ok(mark, `${name} has the chip`);
    assert.equal(mark.textContent, CHIP, name);
    assert.equal(mark.getAttribute('data-tooltip'), `May come from ${CHIP}`, name);
    const slot = mark.parentElement;
    assert.equal(slot.classList.contains('prop-spread-slot'), true, name);
    assert.equal(slot.parentElement, panel.fieldOf(name), `${name}: the chip is part of the field, not of its label`);
    assert.ok(slot.nextElementSibling, `${name}: the control follows it`);
    assert.equal(panel.fieldOf(name).querySelectorAll('.prop-spread').length, 1, name);
  }
  assert.doesNotMatch(panel.container.textContent, /May come from/);
  assert.equal(panel.page.writes.length, 0);
});

test('a press on the chip goes into the box beside it, and typing over it keeps the focus', async () => {
  const panel = await openPage(UNREADABLE, { schema: KINDS });
  const input = panel.input('text');
  await click(panel.mark('text').parentElement);
  assert.equal(document.activeElement, input);
  await type(input, 'Mine');
  await panel.draw();
  assert.equal(panel.mark('text') ?? undefined, undefined, 'a written value takes the chip out');
  assert.equal(panel.input('text'), input, 'the box is the same one, so typing goes on');
  assert.equal(document.activeElement, input);
  await type(input, '');
  await panel.draw();
  assert.equal(panel.page.source, UNREADABLE, 'clearing leaves the file as it was');
  assert.ok(panel.mark('text'), 'and the chip is back');
});

test('choosing a value overrides the spread, and Reset brings the chip back', async () => {
  const panel = await openPage(UNREADABLE, { schema: KINDS });
  await click(panel.button('side', 'left'));
  assert.equal(panel.page.source, UNREADABLE.replace('} />', '} side="left" />'));
  await panel.draw();
  assert.equal(panel.mark('side') ?? undefined, undefined);
  await altClick(panel.label('side'));
  await panel.draw();
  assert.equal(panel.page.source, UNREADABLE);
  assert.ok(panel.mark('side'));
});

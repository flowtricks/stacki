// Goal: a component preview (the Components panel's hover card and the insert palette's cards, which
// load the same route) shows what inserting the component produces. Where `.stacki/components.json`
// gives the component a recipe, its props, text and nested children are what the route renders; where
// it gives none, or the file is missing, broken or names something that does not resolve, the preview
// keeps its own inputs (prop defaults and the first instance's sample).
//
// Method: build a small project on disk (a card with a named slot, a button, a section used on a page),
// write recipes beside it, and call the real Vite plugin's `load` for the props module the route
// imports, with a fake plugin context that records watched files. The recipe node component the route
// renders with is checked for its fixed slot positions. Without a recipe, a page instance's children
// (components, slotted fragments, expressions) are read into the same nodes, and a component's
// design-mode `preview` switch and a missing `id` are supplied so it shows what it holds; rendering it is exercised against Astro itself
// by hand, not here, because the suite does not run an Astro server.
//
// Issue #127: a page is user content and may be any size. Bodies far past the old fixed bounds (256 nodes,
// 12 levels, 32 children), built like a Lumos home page, are read, previewed and walked, through the
// helpers and through the plugin's `load`, with every walk bounded by counts taken from the markup itself;
// counts that understate the input are programmer errors and their assertions are pinned.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import {
  componentPreviewPlugin,
  renderComponentPreviewAttempt,
  renderComponentPreviewPage,
  renderComponentPreviewRecipe,
} from '#dist/electron/previewServer/componentPreview.js';
import {
  componentPreviewRecipe,
  instanceMarkupNodes,
  PREVIEW_EXPRESSION_TEXT,
  instancePreviewRecipe,
  previewRecipeNode,
  recipeFiles,
  RECIPE_LIMITS,
} from '#dist/electron/previewServer/componentPreviewRecipe.js';
import { componentPreviewInputs } from '#dist/electron/previewServer/componentPreview.js';
import { parseComponentDefaults, resolveComponentRecipeTree } from '#dist/shared/properties/componentDefaults.js';
import { starterDefaults } from '#dist/shared/properties/componentStarterDefaults.js';
import { defaultSlotInline, parsePropSchema, parseSlots } from '#dist/electron/parse/astroParser.js';

const card = `---
interface Props { title?: string; tone?: 'light' | 'dark'; }
const { title = 'Card', tone = 'light' } = Astro.props;
---
<div class:list={['card', tone]}><h2>{title}</h2><header><slot name="head" /></header><slot /></div>`;

const button = `---
interface Props { label?: string; }
const { label = 'Button' } = Astro.props;
---
<button>{label}<slot /></button>`;

const section = `---
---
<section><slot /></section>`;

const page = `---
import Section from '../components/Section.astro';
---
<Section>From the page</Section>`;

function project(context: { readonly after: (callback: () => void) => void }, recipes?: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-preview-recipe-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files: Record<string, string> = {
    'src/components/Card.astro': card,
    'src/components/Button.astro': button,
    'src/components/Section.astro': section,
    'src/pages/index.astro': page,
  };
  if (recipes !== undefined) {
    files['.stacki/components.json'] = recipes;
  }
  for (const [relative, source] of Object.entries(files)) {
    fs.mkdirSync(path.join(root, path.dirname(relative)), { recursive: true });
    fs.writeFileSync(path.join(root, relative), source);
  }
  return root;
}

function watcher() {
  const watched: string[] = [];
  return {
    watched,
    addWatchFile: (file: string) => {
      watched.push(file);
    },
  };
}

function inputs(
  root: string,
  component: string,
  context = watcher(),
): { readonly props: unknown; readonly missing: readonly string[]; readonly slot: unknown } {
  const plugin = componentPreviewPlugin([root]);
  const loaded = plugin.load.call(context, path.join(root, component) + '?raw&stacki-preview-props');
  assert.ok(loaded !== undefined, 'the props module loads');
  const prefix = 'export default ';
  assert.ok(loaded.startsWith(prefix));
  const parsed: unknown = JSON.parse(loaded.slice(prefix.length, -1));
  // The route draws the project's own recipe first, and an instance after the component's own defaults; that attempt
  // is what these tests are about, and the first one when the project gives neither.
  assert.ok(typeof parsed === 'object' && parsed !== null && 'attempts' in parsed && Array.isArray(parsed.attempts));
  const list: readonly unknown[] = parsed.attempts;
  const projectOwn = list.find((attempt) => {
    const label: unknown = typeof attempt === 'object' && attempt !== null ? Reflect.get(attempt, 'label') : undefined;
    return label === 'authored' || label === 'instance';
  });
  const first: unknown = projectOwn ?? list[0];
  assert.ok(typeof first === 'object' && first !== null);
  const props: unknown = Reflect.get(first, 'props');
  const slot: unknown = Reflect.get(first, 'slot');
  return { props, missing: [], slot };
}

const cardRecipe = JSON.stringify({
  version: 1,
  components: {
    'src/components/Card.astro': {
      props: { title: 'Plan your visit', tone: 'dark' },
      children: [
        { literal: 'Sunday at 10' },
        { element: 'span', props: { slot: 'head' }, text: 'This week' },
        { component: 'src/components/Button.astro', props: { label: 'Go' } },
      ],
    },
    'src/components/Button.astro': { props: { label: 'Join us' } },
  },
});

test('a recipe supplies the props and the nested children, grouped by the slot each one fills', (context) => {
  const root = project(context, cardRecipe);
  const recorded = watcher();
  assert.deepEqual(inputs(root, 'src/components/Card.astro', recorded), {
    props: { title: 'Plan your visit', tone: 'dark' },
    missing: [],
    slot: {
      kind: 'recipe',
      node: {
        component: 'src/components/Card.astro',
        props: { title: 'Plan your visit', tone: 'dark' },
        content: {
          kind: 'children',
          children: [
            {
              name: 'default',
              children: [{ literal: 'Sunday at 10' }, { component: 'src/components/Button.astro', props: { label: 'Go' }, content: { kind: 'empty' } }],
            },
            { name: 'head', children: [{ element: 'span', props: { slot: 'head' }, content: { kind: 'text', text: 'This week' } }] },
          ],
        },
      },
      files: ['src/components/Card.astro', 'src/components/Button.astro'],
    },
  });
  assert.deepEqual(
    recorded.watched,
    [path.join(root, '.stacki/components.json'), path.join(root, 'src/components/Button.astro')],
    'saving the recipe, or editing a component it nests, reloads the preview',
  );
});

test('a props-only recipe keeps the component empty, and a text recipe fills the default slot escaped', (context) => {
  const root = project(
    context,
    JSON.stringify({
      version: 1,
      components: {
        'src/components/Button.astro': { props: { label: 'Join us' } },
        'src/components/Section.astro': { text: 'Fish & <chips>' },
      },
    }),
  );
  assert.deepEqual(inputs(root, 'src/components/Button.astro'), { props: { label: 'Join us' }, missing: [], slot: { kind: 'none' } });
  assert.deepEqual(inputs(root, 'src/components/Section.astro'), {
    props: {},
    missing: [],
    slot: { kind: 'html', html: 'Fish &amp; &lt;chips&gt;' },
  });
});

test('a recipe wins over the first instance on the site', (context) => {
  const root = project(context, JSON.stringify({ version: 1, components: { 'src/components/Section.astro': { text: 'From the recipe' } } }));
  const loaded = inputs(root, 'src/components/Section.astro');
  assert.deepEqual(loaded, { props: {}, missing: [], slot: { kind: 'html', html: 'From the recipe' } });
});

test('without a usable recipe the preview keeps its own inputs', (context) => {
  // No file: the page's instance supplies the slot, as before recipes.
  const plain = project(context);
  assert.deepEqual(inputs(plain, 'src/components/Section.astro'), { props: {}, missing: [], slot: { kind: 'html', html: 'From the page' } });
  const bare = inputs(plain, 'src/components/Card.astro');
  assert.deepEqual(bare.props, {});
  assert.equal(
    JSON.stringify(bare.slot).includes('"kind":"sample"') || JSON.stringify(bare.slot).includes('"kind":"none"'),
    true,
    'with no instance the component gets sample content',
  );
  // A file that does not parse, a recipe for another component, and one naming a missing component.
  for (const recipes of [
    '{ not json',
    JSON.stringify({ version: 2, components: {} }),
    JSON.stringify({ version: 1, components: { 'src/components/Button.astro': { props: { label: 'Other' } } } }),
    JSON.stringify({ version: 1, components: { 'src/components/Card.astro': { children: [{ component: 'src/components/Gone.astro' }] } } }),
    JSON.stringify({ version: 1, components: { 'src/components/Card.astro': { children: [{ element: 'p', props: { slot: 'nowhere' } }] } } }),
  ]) {
    const root = project(context, recipes);
    const kept = inputs(root, 'src/components/Card.astro');
    assert.deepEqual(kept.props, {}, recipes);
    assert.notEqual(JSON.stringify(kept.slot).includes('recipe'), true, 'the unusable recipe is left out: ' + recipes);
  }
});

test('children that fill more slots than the route has positions leave the recipe out', (context) => {
  const slots = Array.from({ length: RECIPE_LIMITS.slotsMax + 1 }, (_, index) => `s${index}`);
  const wide = `---\n---\n<div>${slots.map((name) => `<slot name="${name}" />`).join('')}<slot /></div>`;
  const root = project(
    context,
    JSON.stringify({
      version: 1,
      components: { 'src/components/Wide.astro': { children: slots.map((name) => ({ element: 'i', props: { slot: name } })) } },
    }),
  );
  fs.writeFileSync(path.join(root, 'src/components/Wide.astro'), wide);
  const config = parseComponentDefaults(JSON.parse(fs.readFileSync(path.join(root, '.stacki/components.json'), 'utf8')));
  assert.equal(componentPreviewRecipe(root, 'src/components/Wide.astro', config), undefined);
  const fits = parseComponentDefaults({
    version: 1,
    components: { 'src/components/Wide.astro': { children: slots.slice(0, RECIPE_LIMITS.slotsMax).map((name) => ({ element: 'i', props: { slot: name } })) } },
  });
  assert.equal(componentPreviewRecipe(root, 'src/components/Wide.astro', fits)?.node.content.kind, 'children');
});

test('recipe files list each nested component once, in first-use order', () => {
  const button = { component: 'src/components/Button.astro', props: {}, content: { kind: 'empty' as const } };
  const files = recipeFiles(
    {
      component: 'src/components/Card.astro',
      props: {},
      content: {
        kind: 'children',
        children: [button, { element: 'div', props: {}, content: { kind: 'children', children: [button, { literal: 'x' }] } }],
      },
    },
    4,
  );
  assert.deepEqual(files, ['src/components/Button.astro']);
});

test('recipe files: the walk visits no more nodes than it was given, and the bound is an integer', () => {
  const recipe = {
    component: 'src/components/Card.astro',
    props: {},
    content: { kind: 'children' as const, children: [{ literal: 'a' }, { literal: 'b' }] },
  };
  assert.deepEqual(recipeFiles(recipe, 2), []);
  assert.throws(() => recipeFiles(recipe, 1), /Assertion failed: Preview recipe: the walk visits no more nodes than it was given/);
  assert.throws(() => recipeFiles(recipe, 1.5), /Assertion failed: Preview recipe: the node bound is an integer/);
  assert.throws(() => recipeFiles(recipe, -1), /Assertion failed: Preview recipe: the node bound is not negative/);
});

test('the route renders a recipe through the node component, which has one position per slot', () => {
  const page = renderComponentPreviewAttempt();
  assert.match(page, /import RecipeNode from '\.\/stacki-preview-recipe\.astro';/);
  assert.match(page, /slot\.kind === 'recipe' \? <RecipeNode node=\{\{ \.\.\.slot\.node, props \}\} modules=\{modules\} \/>/);
  assert.match(renderComponentPreviewPage(), /import Attempt from '\.\/stacki-preview-attempt\.astro';/);
  const node = renderComponentPreviewRecipe();
  assert.equal(node.includes('__STACKI_SLOT_POSITIONS__'), false);
  for (let index = 0; index < RECIPE_LIMITS.slotsMax; index++) {
    assert.ok(node.includes(`<Fragment slot={slotName(${index})}>`), `slot position ${index}`);
  }
  assert.equal(node.includes(`slotName(${RECIPE_LIMITS.slotsMax})`), false);
});

const imports = [
  { name: 'TabLink', relative: 'src/components/TabLink.astro' },
  { name: 'Paragraph', relative: 'src/components/Paragraph.astro' },
];

test('an instance body becomes nodes: components, slotted fragments, elements and expressions', () => {
  const nodes = instanceMarkupNodes(
    `
    <Fragment slot="links">
      <TabLink>One</TabLink>
      <TabLink>Two</TabLink>
    </Fragment>
    <!-- a note -->
    <div class="panel" data-x={1}><Paragraph maxWidth={36} text={copy}>{text}</Paragraph><img src="/a.png" alt="" /></div>
    {items.map((item) => <p>{item}</p>)}
    `,
    imports,
  )?.children;
  assert.deepEqual(nodes, [
    { component: 'src/components/TabLink.astro', props: { slot: 'links' }, content: { kind: 'children', children: [{ literal: 'One' }] } },
    { component: 'src/components/TabLink.astro', props: { slot: 'links' }, content: { kind: 'children', children: [{ literal: 'Two' }] } },
    {
      element: 'div',
      props: { class: 'panel', 'data-x': 1 },
      content: {
        kind: 'children',
        children: [
          {
            component: 'src/components/Paragraph.astro',
            props: { maxWidth: 36 },
            content: { kind: 'children', children: [{ literal: PREVIEW_EXPRESSION_TEXT }] },
          },
          { element: 'img', props: { src: '/a.png', alt: '' }, content: { kind: 'empty' } },
        ],
      },
    },
  ]);
});

test('negative space: an instance body that cannot be read leaves the placeholder', () => {
  for (const markup of ['<Unknown />', '<div><p>open</div>', '<p>unclosed', '</p>', '<script>run()</script>', '<p>{unclosed</p>', '<!-- never closed']) {
    assert.equal(instanceMarkupNodes(markup, imports), undefined, markup.slice(0, 40));
  }
  assert.deepEqual(instanceMarkupNodes('  \n ', imports), { children: [], nodeCount: 0 }, 'whitespace is no content');
  // No size limit: text past the old 64 KiB bound is read like any other.
  assert.deepEqual(instanceMarkupNodes('x'.repeat(64 * 1024 + 1), imports), { children: [{ literal: 'x'.repeat(64 * 1024 + 1) }], nodeCount: 1 });
});

// Issue #127: a Lumos home page with tabs, sliders, images and a video player has thousands of elements, and the
// first instance of a wrapping component on it was read and then walked against a fixed 256-node bound that did not
// count text, so the walk's assertion crashed the dev server's module load and the page showed "can't be shown".
// A page is user content and may be any size: these build bodies far past the old bounds and check they read,
// recipe and walk, with every bound taken from the markup itself.
function lumosHomeBody(sections: number): string {
  const card = (index: number) =>
    `<div class="card"><div class="card_media"><img src="/images/${index}.webp" alt="" /></div>` +
    `<div class="card_body"><Paragraph text={copy}>Card ${index}</Paragraph>{label}<TabLink>Read more</TabLink></div></div>`;
  const section = (index: number) =>
    `<section class="section"><div class="container"><div class="layout"><div class="slider"><div class="slider_track">` +
    Array.from({ length: 12 }, (_, slide) => `<div class="slide">${card(index * 12 + slide)}</div>`).join('') +
    `</div></div><div class="video_player"><video src="/v.mp4" muted playsinline></video><div class="video_controls">` +
    Array.from({ length: 25 }, (_, control) => `<button class="video_button" data-control="${control}"><span>Control ${control}</span></button>`).join('') +
    `</div></div></div></div></section>`;
  return Array.from({ length: sections }, (_, index) => section(index)).join('\n');
}

function nodesIn(nodes: readonly unknown[]): number {
  let total = 0;
  const pending = [...nodes];
  for (let index = 0; index < pending.length; index++) {
    total += 1;
    const node = pending[index];
    if (typeof node === 'object' && node !== null && 'content' in node) {
      const content = node.content;
      if (typeof content === 'object' && content !== null && 'children' in content && Array.isArray(content.children)) {
        const children: readonly unknown[] = content.children;
        pending.push(...children);
      }
    }
  }
  return total;
}

test('issue #127: a page instance far past the old node bound reads, previews and lists its components', () => {
  const markup = lumosHomeBody(20);
  const read = instanceMarkupNodes(markup, imports);
  assert.ok(read !== undefined, 'a large body is read');
  const total = nodesIn(read.children);
  assert.ok(total > 3000, `the body holds thousands of nodes (${total})`);
  assert.ok(read.nodeCount >= total, 'the count the read reports covers every node built');
  assert.ok(read.nodeCount <= markup.length, 'the count is bounded by the markup');
  const recipe = instancePreviewRecipe('src/components/Section.astro', {}, read);
  assert.ok(recipe !== undefined, 'the instance previews');
  assert.deepEqual(recipe.files, ['src/components/Section.astro', 'src/components/Paragraph.astro', 'src/components/TabLink.astro']);
});

test('issue #127: text and expression children count toward the walk, so a text-heavy body is walked to the end', () => {
  // 300 elements each holding text and an expression: 900 nodes, where the old read counted only the 300 tags.
  const markup = Array.from({ length: 300 }, (_, index) => `<p>Line ${index} {value}</p>`).join('');
  const read = instanceMarkupNodes(markup, imports);
  assert.ok(read !== undefined);
  assert.equal(read.nodeCount, 900);
  assert.equal(nodesIn(read.children), 900);
  assert.deepEqual(instancePreviewRecipe('src/components/Section.astro', {}, read)?.files, ['src/components/Section.astro']);
});

test('issue #127: nesting deeper than the old twelve levels and wider than the old 32 children reads and previews', () => {
  const deep = '<div>'.repeat(200) + 'x' + '</div>'.repeat(200);
  const read = instanceMarkupNodes(deep, imports);
  assert.ok(read !== undefined, 'a deep body is read');
  assert.equal(read.nodeCount, 201, 'two hundred levels and their text');
  assert.ok(instancePreviewRecipe('src/components/Section.astro', {}, read) !== undefined, 'a deep body previews');
  // The conversion iterates: 20,000 levels, far past any call stack a recursive walk would have, convert to the end.
  let tower: Parameters<typeof previewRecipeNode>[0] = { literal: 'top' };
  for (let level = 0; level < 20_000; level++) {
    tower = { element: 'div', props: {}, content: { kind: 'children', children: [tower] } };
  }
  assert.ok(previewRecipeNode(tower, 20_000) !== undefined, 'a deep tree converts');
  const wide = instanceMarkupNodes(Array.from({ length: 500 }, () => '<TabLink>Tab</TabLink>').join(''), imports);
  assert.ok(wide !== undefined, 'a wide body is read');
  assert.equal(wide.children.length, 500);
  assert.deepEqual(instancePreviewRecipe('src/components/Tabs.astro', {}, wide)?.files, ['src/components/Tabs.astro', 'src/components/TabLink.astro']);
});

test('issue #127: a recipe whose counts understate its nodes is a programmer error, and the assertion names it', () => {
  const read = instanceMarkupNodes('<p>a</p><p>b</p>', imports);
  assert.ok(read !== undefined);
  assert.throws(
    () => instancePreviewRecipe('src/components/Section.astro', {}, { ...read, nodeCount: 1 }),
    /Assertion failed: Preview instance: the node count covers the children/,
  );
  assert.throws(
    // Two paragraphs and their two text nodes are four nodes; a count of two stops the conversion first.
    () => instancePreviewRecipe('src/components/Section.astro', {}, { ...read, nodeCount: 2 }),
    /Assertion failed: Preview recipe: the conversion visits no more nodes than it was given/,
  );
  const nested = { element: 'div', props: {}, content: { kind: 'empty' as const } };
  assert.throws(() => previewRecipeNode({ ...nested, content: { kind: 'children', children: [nested] } }, 0), {
    message: 'Assertion failed: Preview recipe: the conversion visits no more nodes than it was given',
  });
});

test('without a recipe, the first instance on a page renders with its nested components', (context) => {
  const root = project(context);
  fs.writeFileSync(
    path.join(root, 'src/pages/index.astro'),
    `---\nimport Card from '../components/Card.astro';\nimport Button from '../components/Button.astro';\n---\n<Card title="From the page"><span slot="head">Top</span><Button label="Go" /></Card>`,
  );
  const loaded = inputs(root, 'src/components/Card.astro');
  assert.deepEqual(loaded, {
    props: { title: 'From the page' },
    missing: [],
    slot: {
      kind: 'recipe',
      node: {
        component: 'src/components/Card.astro',
        props: { title: 'From the page' },
        content: {
          kind: 'children',
          children: [
            { name: 'head', children: [{ element: 'span', props: { slot: 'head' }, content: { kind: 'children', children: [{ literal: 'Top' }] } }] },
            { name: 'default', children: [{ component: 'src/components/Button.astro', props: { label: 'Go' }, content: { kind: 'empty' } }] },
          ],
        },
      },
      files: ['src/components/Card.astro', 'src/components/Button.astro'],
    },
  });
});

test('a design-mode preview switch is turned on, and a missing id is supplied', () => {
  const modal = `---
interface Props { id?: string; label?: string; preview?: boolean; open?: boolean; }
const { id, label, preview = false } = Astro.props;
---
<dialog id={id}><slot /></dialog>`;
  assert.deepEqual(componentPreviewInputs(modal, 'Modal').props, { id: 'stacki-preview-Modal', label: 'Modal', preview: true });
  const other = `---
interface Props { preview?: string; id?: string; }
const { preview = 'x', id = 'given' } = Astro.props;
---
<div />`;
  assert.deepEqual(componentPreviewInputs(other, 'Other').props, {}, "a preview prop that is not a boolean, and an id with a default, are the author's");
});

test('an imported file and a list among the defaults reach the preview as code, and a deleted file is left out', (context) => {
  const recipes = JSON.stringify({
    version: 1,
    components: {
      'src/components/Card.astro': {
        assets: { art: { file: 'src/assets/art.svg' }, link: { file: 'src/assets/art.svg', url: true }, gone: { file: 'src/assets/gone.png' } },
        literals: { options: '[{ label: "stackiDefaultAsset0 )" }]', shots: { source: '[shot]', imports: { shot: 'src/assets/art.svg' } } },
        props: { title: 'stacki-default:0' },
      },
    },
  });
  const root = project(context, recipes);
  fs.mkdirSync(path.join(root, 'src/assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/assets/art.svg'), '<svg />');
  const loaded = componentPreviewPlugin([root]).load.call(watcher(), path.join(root, 'src/components/Card.astro') + '?raw&stacki-preview-props');
  assert.ok(loaded !== undefined);
  assert.ok(loaded.startsWith(`import stackiDefaultAsset0 from "/${'src'}/assets/art.svg";\nexport default {`), loaded.slice(0, 120));
  assert.doesNotMatch(loaded, /gone/);
  // The module runs as written, with the import standing for a value.
  const body = loaded.slice(loaded.indexOf('export default ') + 'export default '.length, -1);
  const written: unknown = vm.runInNewContext(`JSON.stringify((${body}).attempts[0].props)`, { stackiDefaultAsset0: { src: '/art.svg' } });
  assert.ok(typeof written === 'string');
  const props: unknown = JSON.parse(written);
  assert.deepEqual(props, {
    art: { src: '/art.svg' },
    link: '/art.svg',
    options: [{ label: 'stackiDefaultAsset0 )' }],
    shots: [{ src: '/art.svg' }],
    title: 'stacki-default:0',
  });
});

test('issue #127: the dev server loads the preview of a component whose first instance wraps a whole large page', (context) => {
  // The crash path itself: the plugin's `load` read the instance, walked it, and the assertion failed the module.
  // 60 slides is the reported shape: 241 tags passed the old 256-tag read, but with their 120 text nodes the walk
  // met 361 nodes and asserted. 800 slides (about 4,800 nodes) is a large page well past every old bound.
  for (const slides of [60, 800]) {
    const root = project(context);
    const body = Array.from(
      { length: slides },
      (_, index) => `<div class="slide"><p class="text">Slide ${index} {caption}</p><Button label="Go ${index}" /><img src="/s.webp" alt="" /></div>`,
    ).join('\n');
    fs.writeFileSync(
      path.join(root, 'src/pages/index.astro'),
      `---\nimport Card from '../components/Card.astro';\nimport Button from '../components/Button.astro';\n---\n<Card title="Home"><div class="slider">${body}</div></Card>`,
    );
    const loaded = inputs(root, 'src/components/Card.astro');
    assert.deepEqual(loaded.props, { title: 'Home' }, `${slides} slides`);
    assert.ok(typeof loaded.slot === 'object' && loaded.slot !== null);
    assert.equal(Reflect.get(loaded.slot, 'kind'), 'recipe', `${slides} slides render through the recipe node`);
    assert.deepEqual(Reflect.get(loaded.slot, 'files'), ['src/components/Card.astro', 'src/components/Button.astro']);
  }
});

// The insert palette's card draws what inserting the component writes. With no saved recipes an insert uses the
// starter recipes (a ButtonWrapper holds a Button, a ContentWrapper a Heading, a Paragraph and a ButtonWrapper), so the
// card's render input is that recipe, never the first page instance (a "GET STARTED" button beside a dropdown).
test('the card renders the insert recipe: the starters without a saved file, the saved recipe with one', (context) => {
  const root = project(context);
  const sources: Record<string, string> = {
    'src/components/Heading.astro': `---\ninterface Props { tag?: string; }\n---\n<h2><slot /></h2>`,
    'src/components/Paragraph.astro': `---\n---\n<p><slot /></p>`,
    'src/components/Dropdown.astro': `---\ninterface Props { label?: string; }\n---\n<details><summary>{Astro.props.label}</summary><slot /></details>`,
    'src/components/ButtonWrapper.astro': `---\n---\n<div class="button-wrapper"><slot /></div>`,
    'src/components/ContentWrapper.astro': `---\n---\n<div class="content-wrapper"><slot /></div>`,
    'src/pages/example.astro': `---\nimport ContentWrapper from '../components/ContentWrapper.astro';\nimport ButtonWrapper from '../components/ButtonWrapper.astro';\nimport Button from '../components/Button.astro';\nimport Dropdown from '../components/Dropdown.astro';\n---\n<ContentWrapper><p>STACK</p><ButtonWrapper><Button label="GET STARTED" /><Dropdown label="Dropdown">Some text</Dropdown></ButtonWrapper></ContentWrapper>`,
  };
  for (const [relative, source] of Object.entries(sources)) {
    fs.writeFileSync(path.join(root, relative), source);
  }
  const files = ['Button', 'Card', 'Section', 'Heading', 'Paragraph', 'Dropdown', 'ButtonWrapper', 'ContentWrapper'].map(
    (name) => `src/components/${name}.astro`,
  );
  // The catalog an insert resolves with: each component's file, props and slots.
  const catalog = files.map((file) => {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    return {
      file,
      name: path.basename(file, '.astro'),
      props: parsePropSchema(source).map((field) => field.name),
      slots: parseSlots(source),
      slotText: defaultSlotInline(source),
    };
  });
  const insertNode = (file: string, config: unknown) => {
    const resolved = resolveComponentRecipeTree(file, parseComponentDefaults(config), catalog);
    assert.ok(resolved.ok, 'the insert recipe resolves');
    return previewRecipeNode(resolved.value.recipe, resolved.value.nodes - 1);
  };
  for (const file of ['src/components/ButtonWrapper.astro', 'src/components/ContentWrapper.astro']) {
    const card = inputs(root, file).slot;
    assert.deepEqual(Reflect.get(Object(card), 'node'), insertNode(file, starterDefaults(catalog)), `${file}: the card is the starter insert`);
    assert.ok(!JSON.stringify(card).includes('GET STARTED'), `${file}: not the page instance`);
    assert.ok(!JSON.stringify(card).includes('Dropdown.astro'), `${file}: no dropdown from the page`);
  }
  // A saved recipe is what an insert writes, and so what the card draws.
  const saved = {
    version: 1,
    components: { 'src/components/ButtonWrapper.astro': { children: [{ component: 'src/components/Button.astro', props: { label: 'Book now' } }] } },
  };
  fs.mkdirSync(path.join(root, '.stacki'), { recursive: true });
  fs.writeFileSync(path.join(root, '.stacki/components.json'), JSON.stringify(saved));
  assert.deepEqual(
    Reflect.get(Object(inputs(root, 'src/components/ButtonWrapper.astro').slot), 'node'),
    insertNode('src/components/ButtonWrapper.astro', saved),
  );
});

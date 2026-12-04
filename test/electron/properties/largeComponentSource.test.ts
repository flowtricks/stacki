// Goal: the Properties panel works on a component and a page of any size
// (AGENTS.md rule 11). The frontmatter and template walks behind reading a
// component's props, editing a definition, finding a prop's reads, renaming a
// prop or an option on every instance, and listing the instances that pass a
// prop were capped at 200,000 nodes and asserted, so a large component crashed
// the panel; their bounds now come from the parsed source itself.
// Method: a component whose frontmatter holds over 200,000 syntax nodes goes
// through reading, editing and finding reads, which must return the right
// result without throwing; one past the old 2 MiB source cap plans a prop's
// removal across a temporary project. The template walks take their bound from the node
// count of the tree they were given: a tree shaped as the Astro compiler
// hands it over, of over 300,000 nodes, is counted and queued through the
// same helpers. A real page goes through the rename, option rename and
// instance listing at the largest size @astrojs/compiler 4's synchronous parse
// can build (it copies the source per node, so its 2 GiB heap runs out at a
// few thousand nodes: an outside limit this code cannot lift; a page past it is
// not run here, because the exhausted Go runtime raises a stray exception
// after the call returns). Speed is held against the
// machine itself: each walk runs on its input and on an eighth of it and must
// grow about linearly (under 24x for 8x the input; quadratic work reads about
// 64x). The UTF-8 to UTF-16 position conversion and the line lookup the walks
// share are checked against Buffer's decoding and a newline scan.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import type { Node } from '@astrojs/compiler/types';
import { isAstroProps, syntaxNodes } from '#dist/electron/parse/astroSyntax.js';
import {
  astroNodeCount,
  astroOffsetConverter,
  astroSourceOffset,
  parseCountedAstroTemplate,
  queueAstroChildren,
  sourceLineAt,
} from '#dist/electron/properties/astroCompilerTemplate.js';
import { editPropertyDefinition, readComponentProperties } from '#dist/electron/properties/propertyDefinitions.js';
import { propertyReadLines } from '#dist/electron/properties/propertyReads.js';
import { planPropertyRemoval } from '#dist/electron/properties/propertyRemoval.js';
import { renameComponentOptionValues, renameComponentReferences } from '#dist/electron/properties/propertyRename.js';
import { instancesPassing } from '#dist/electron/properties/variantInstances.js';
import { readVariantGroups } from '#dist/electron/properties/variantRuleModel.js';
import { timeGrowth } from '../../helpers/scaleFixtures.ts';

// The cap these paths used to assert: the generated frontmatter and tree are well past it.
const OLD_NODES_MAX = 200_000;
// 210,000 array elements, a numeric literal node each.
const ITEMS = 210_000;
// Template rows reading a prop: few, because every template node costs the compiler a copy of the whole source.
const READS = 20;
// 150,000 components in a synthetic tree, each beside a newline text node.
const TREE_INSTANCES = 150_000;
// Instances on a real page: about as many as the compiler's heap allows.
const PAGE_INSTANCES = 800;
// The growth bound for 8x the input: linear work reads about 8, quadratic about 64.
const GROWTH_MAX = 24;
const CARD = new Set(['Card']);

function component(items: number): string {
  const values = Array.from({ length: items }, (_, index) => String(index)).join(', ');
  const lines = [
    '---',
    'interface Props {',
    '  title: string;',
    "  tone?: 'warm' | 'cool';",
    '}',
    "const { title, tone = 'warm' } = Astro.props;",
    `const items = [${values}];`,
    '---',
  ];
  for (let index = 0; index < READS; index += 1) {
    lines.push(`<p class="row">{title} ${index}</p>`);
  }
  lines.push('<div class={tone}>{items.length}</div>', '');
  return lines.join('\n');
}

function page(instances: number): string {
  const lines = ['---', "import Card from '../components/Card.astro';", '---'];
  for (let index = 0; index < instances; index += 1) {
    // Some text is wider in UTF-8 than in UTF-16, so positions after it need converting.
    lines.push(index % 100 === 0 ? `<p>Größe ${index} 🎈</p>` : `<Card title="t${index}" tone="warm" />`);
  }
  return lines.join('\n') + '\n';
}

// A root holding `instances` components, each followed by a newline, as the compiler's JSON gives it.
function tree(instances: number): Node {
  const children: Node[] = [];
  for (let index = 0; index < instances; index += 1) {
    children.push({ type: 'component', name: 'Card', attributes: [], children: [] }, { type: 'text', value: '\n' });
  }
  return { type: 'root', children };
}

const LARGE_COMPONENT = component(ITEMS);
const SMALL_COMPONENT = component(ITEMS / 8);
const LARGE_TREE = tree(TREE_INSTANCES);
const SMALL_TREE = tree(TREE_INSTANCES / 8);

function value<T>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: { readonly message: string } }): T {
  if (!result.ok) {
    assert.fail(`expected a value, got: ${result.error.message}`);
  }
  return result.value;
}

function count(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

// Every node of a tree through the same queue the template walks use, bounded by the tree's own count.
function walk(root: Node): number {
  const budget = astroNodeCount(root);
  const pending: Node[] = [root];
  for (let index = 0; index < pending.length; index += 1) {
    const node = pending[index];
    if (node !== undefined && 'children' in node) {
      queueAstroChildren(pending, node.children, budget, (child) => child);
    }
  }
  return pending.length;
}

test('a frontmatter past the old cap is walked once per node, in linear time', () => {
  const frontmatter = ts.createSourceFile('component.ts', LARGE_COMPONENT.split('\n---\n')[0] ?? '', ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const nodes = syntaxNodes(frontmatter);
  assert.ok(nodes.length > OLD_NODES_MAX, `the frontmatter has ${nodes.length} syntax nodes`);
  assert.equal(nodes[0], frontmatter, 'the walk starts at the root');
  assert.equal(new Set(nodes).size, nodes.length, 'each node is listed once');
  const small = ts.createSourceFile('component.ts', SMALL_COMPONENT.split('\n---\n')[0] ?? '', ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const growth = timeGrowth({ small: () => syntaxNodes(small), large: () => syntaxNodes(frontmatter), runs: 3 });
  assert.ok(growth < GROWTH_MAX, `the walk grows linearly (8x the frontmatter took ${growth.toFixed(1)}x as long)`);
});

test('Astro.props is found under any number of wrappers, where 128 was once asserted', () => {
  // Past the old 128, within the depth TypeScript's own recursive parser reaches.
  const depth = 300;
  const code = `const props = ${'('.repeat(depth)}Astro.props as Props${')'.repeat(depth)};`;
  const file = ts.createSourceFile('component.ts', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const declaration = syntaxNodes(file).find(ts.isVariableDeclaration);
  assert.equal(isAstroProps(declaration?.initializer), true);
  assert.equal(isAstroProps(ts.factory.createIdentifier('props')), false);
});

test('a template tree past the old cap is counted and queued by its own size, in linear time', () => {
  const nodes = walk(LARGE_TREE);
  assert.equal(nodes, 2 * TREE_INSTANCES + 1);
  assert.ok(nodes > OLD_NODES_MAX + 100_000, `the tree has ${nodes} nodes`);
  assert.equal(astroNodeCount(LARGE_TREE), nodes, 'the count is the walk');
  // A queue that outgrows the count it was given has reached a node twice.
  assert.throws(() => queueAstroChildren([LARGE_TREE], [LARGE_TREE], 1, (child) => child), /a walk queues no more nodes than the template has/);
  const growth = timeGrowth({ small: () => walk(SMALL_TREE), large: () => walk(LARGE_TREE), runs: 3 });
  assert.ok(growth < GROWTH_MAX, `the walk grows linearly (8x the tree took ${growth.toFixed(1)}x as long)`);
});

test('a component past the old cap reads its props and edits a definition', () => {
  const properties = readComponentProperties(LARGE_COMPONENT);
  assert.deepEqual(
    properties.properties.map((property) => property.name),
    ['title', 'tone'],
  );
  assert.equal(properties.properties.find((property) => property.name === 'tone')?.type, "'warm' | 'cool'");
  const edited = value(editPropertyDefinition(LARGE_COMPONENT, { kind: 'options', name: 'tone', type: "'warm' | 'cool' | 'hot'" }));
  assert.ok(edited.includes("tone?: 'warm' | 'cool' | 'hot';"), 'the options edit is written');
  assert.equal(edited.length, LARGE_COMPONENT.length + " | 'hot'".length, 'nothing else changes');
  const growth = timeGrowth({ small: () => readComponentProperties(SMALL_COMPONENT), large: () => readComponentProperties(LARGE_COMPONENT), runs: 3 });
  assert.ok(growth < GROWTH_MAX, `reading props grows linearly (8x the source took ${growth.toFixed(1)}x as long)`);
});

test('a component past the old cap finds every read of a prop, on the lines it is on', () => {
  const lines = value(propertyReadLines(LARGE_COMPONENT, { local: 'title', name: 'title', holders: new Set<string>() }));
  // One read per template row: the rows start after the eight lines of frontmatter.
  assert.deepEqual(lines, [...Array.from({ length: READS }, (_, index) => 9 + index)]);
});

test('a member under more comments than the old 64 and 256 reads every one of its doc comment', () => {
  const comments = Array.from({ length: 1_000 }, (_, index) => `  // Note ${index}.`).join('\n');
  const source = [
    '---',
    'interface Props {',
    comments,
    '',
    ...Array.from({ length: 300 }, (_, index) => `  // Line ${index}.`),
    '  title: string;',
    '}',
    'const { title } = Astro.props;',
    '---',
    '<h1>{title}</h1>',
    '',
  ].join('\n');
  const title = readComponentProperties(source).properties.find((property) => property.name === 'title');
  // The blank line ends the notes' reach; the 300 lines after it are the member's doc, every one of them.
  assert.equal(title?.description, Array.from({ length: 300 }, (_, index) => `Line ${index}.`).join('\n'));
});

test('a component with more variant groups and options than the old caps reads every one', () => {
  // 40 discriminated unions of 100 options each: past the old 32 groups (asserted) and 64 options (left unread).
  const groups = Array.from({ length: 40 }, (_, group) => {
    const members = Array.from({ length: 100 }, (_, option) => `{ kind${group}: 'option${option}'; label${group}?: string }`);
    return `(${members.join(' | ')})`;
  });
  const source = ['---', `type Props = ${groups.join(' & ')};`, 'const props = Astro.props;', '---', '<div />', ''].join('\n');
  const read = readVariantGroups(source);
  assert.equal(read.length, 40);
  assert.ok(
    read.every((group) => group.options.length === 100),
    'every option of every group is read',
  );
  assert.deepEqual(read[39]?.options[99]?.value, 'option99');
});

test('removing a prop from a component past the old 2 MiB source cap plans every instance', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-large-component-'));
  try {
    const source = component(2 * ITEMS);
    assert.ok(source.length > 2 * 1024 * 1024, `the component is ${source.length} characters`);
    const file = path.join(root, 'src', 'components', 'Card.astro');
    const pageFile = path.join(root, 'src', 'pages', 'index.astro');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.mkdirSync(path.dirname(pageFile), { recursive: true });
    fs.writeFileSync(file, source);
    fs.writeFileSync(pageFile, page(PAGE_INSTANCES));
    const plan = value(planPropertyRemoval({ projectPath: root, file, source }, 'tone'));
    const cards = PAGE_INSTANCES - PAGE_INSTANCES / 100;
    assert.deepEqual(plan.preview.usages, [{ path: 'src/pages/index.astro', count: cards }]);
    const pageChange = plan.changes.find((change) => change.file.endsWith('index.astro'));
    assert.equal(count(pageChange?.after ?? '', ' tone='), 0, 'every instance drops the prop');
    assert.equal(count(pageChange?.after ?? '', '<Card title='), cards, 'every instance stays');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a page renames a prop and an option on every instance, and lists them', () => {
  const source = page(PAGE_INSTANCES);
  const cards = PAGE_INSTANCES - PAGE_INSTANCES / 100;
  const renamed = value(renameComponentReferences(source, CARD, { from: 'tone', to: 'mood' }, 'consumer'));
  assert.equal(count(renamed, ' mood="warm"'), cards, 'every instance is renamed');
  assert.equal(count(renamed, ' tone='), 0, 'no instance keeps the old name');
  assert.ok(renamed.includes('<p>Größe 100 🎈</p>\n<Card title="t101" mood="warm" />'), 'positions after wide characters are converted');
  const options = value(renameComponentOptionValues(source, CARD, 'tone', [{ from: '"warm"', to: '"cool"' }]));
  assert.equal(count(options, ' tone="cool"'), cards, 'every option value is renamed');
  assert.equal(options.length, source.length, 'an option of the same length leaves the length as it was');
  const template = value(parseCountedAstroTemplate(source));
  assert.equal(template.nodeCount, astroNodeCount(template.root), 'the parse counts the nodes it built');
  const instances = value(instancesPassing(source, CARD, 'tone'));
  assert.equal(instances.length, cards);
  assert.deepEqual(instances[0]?.attributes.get('tone'), { kind: 'literal', value: 'warm' });
});

test('positions convert from UTF-8 bytes as Buffer decodes them, at every offset, in linear time', () => {
  for (const text of ['', 'plain ascii', 'é', 'aé€😀b', '\uD800 lone high', 'lone low \uDC00', '😀😀\n€\né', 'Größe 🎈 <Card />']) {
    const convert = astroOffsetConverter(text);
    const bytes = Buffer.from(text);
    for (let offset = 0; offset <= bytes.length; offset += 1) {
      assert.equal(convert(offset), bytes.subarray(0, offset).toString('utf8').length, `${JSON.stringify(text)} at byte ${offset}`);
    }
    assert.throws(() => convert(bytes.length + 1), /astroOffset: the position is in bounds/);
    assert.throws(() => convert(-1), /astroOffset: the position is not negative/);
  }
  // Every position of a large mixed-width source, converted: one table, then a search each.
  const convertAll = (text: string) => () => {
    const length = Buffer.byteLength(text);
    for (let offset = 0; offset < length; offset += 97) {
      astroSourceOffset(text, offset);
    }
    astroSourceOffset(`${text} `, 0);
  };
  const unit = 'Größe 🎈 <Card title="x" />\n';
  const growth = timeGrowth({ small: convertAll(unit.repeat(5_000)), large: convertAll(unit.repeat(40_000)), runs: 3 });
  assert.ok(growth < GROWTH_MAX, `converting positions grows linearly (8x the source took ${growth.toFixed(1)}x as long)`);
});

test('lines are found by offset as a scan for newlines finds them, in linear time', () => {
  const text = 'one\ntwo\n\nfour';
  assert.deepEqual(
    Array.from({ length: text.length + 1 }, (_, offset) => sourceLineAt(text, offset)),
    [1, 1, 1, 1, 2, 2, 2, 2, 3, 4, 4, 4, 4, 4],
  );
  assert.throws(() => sourceLineAt(text, text.length + 1), /A line is asked for inside the source/);
  const lineAll = (source: string) => () => {
    for (let offset = 0; offset < source.length; offset += 13) {
      sourceLineAt(source, offset);
    }
    sourceLineAt(`${source} `, 0);
  };
  const growth = timeGrowth({ small: lineAll('row\n'.repeat(25_000)), large: lineAll('row\n'.repeat(200_000)), runs: 3 });
  assert.ok(growth < GROWTH_MAX, `finding lines grows linearly (8x the source took ${growth.toFixed(1)}x as long)`);
});

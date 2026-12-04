// Goal: Stacki's own template reader (electron/parse/astroTemplateTree.ts)
// reads an .astro template as the Astro compiler does wherever the Properties
// panel's walks look: every tag's type and name, every attribute's kind, name,
// value and offset, every expression, and the code text inside each expression
// with its offset. The walks moved off the compiler because its WebAssembly
// heap ran out on pages of a few hundred kilobytes; they must not read pages
// any differently for it.
// Method: every .astro file under test/fixtures and test/corpus, and a page of
// hard cases (markup inside code at any depth, a regex and a comparison holding
// `<`, apostrophes in markup text, raw script, style and is:raw text, unquoted
// and backtick values, spreads and shorthands, implied closes, dotted, custom
// and fragment tags), is read by both, and the two signatures must be equal.
// The compiler reads only these small files. Then the negative space: text no
// reading could place (an unclosed tag, comment, quote, backtick or brace) is
// refused with its line, and stray close tags and unclosed elements are read
// as HTML reads them. Last, the reader's time on 8x the page grows linearly.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parse } from '@astrojs/compiler/sync';
import type { Node } from '@astrojs/compiler/types';
import { parseTemplateTree, templateNodeCount, type TemplateNode } from '#dist/electron/parse/astroTemplateTree.js';
import { timeGrowth } from '../../helpers/scaleFixtures.ts';

// Suites run from the repository root.
const ROOT = process.cwd();
// The growth bound for 8x the input: linear work reads about 8, quadratic about 64.
const GROWTH_MAX = 24;

const HARD_CASES = [
  '---',
  'const items = [1, 2];',
  'const a = 1, b = 2;',
  '---',
  '<div class="x">{items.map((item) => <p>Don\'t {item} it\'s</p>)}</div>',
  "{a < b ? <span title={`t ${a > 0 ? `${b}` : ''}`}>yes</span> : <em>no</em>}",
  "{/* a comment with <tags> and 'quote */}",
  '{items.filter((x) => /<a>/.test(String(x))).map((x) => (<>',
  "  <Card {...{ tone: 'warm' }} {a} data-x=plain other='single' empty />",
  '</>))}',
  '<script>const s = "</div>"; if (a < b) {}</script>',
  '<style>.a { color: red; } /* { */</style>',
  '<pre is:raw>{not an expression} <b>raw</b></pre>',
  '<ul><li>one<li>two</ul>',
  '<p>first<p>second',
  '<my-el some-attr={a}></my-el>',
  '<Astro.self n={1} />',
  '<Fragment set:html={"<b>x</b>"} />',
  "{(() => { const x = '<'; return <i>{x}</i>; })()}",
  '<input value=`x ${a}` />',
  '<h2>Größe 🎈 <Card title="wide" /></h2>',
  '',
].join('\n');

// Every .astro file under `directory`, read folder by folder from a queue: a tree of folders is walked without recursion.
function astroFiles(directory: string): string[] {
  const found: string[] = [];
  const folders = [directory];
  for (let index = 0; index < folders.length; index += 1) {
    const folder = folders[index];
    assert.ok(folder !== undefined);
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) {
        continue;
      }
      if (entry.isDirectory()) {
        folders.push(full);
      } else if (entry.name.endsWith('.astro')) {
        found.push(full);
      }
    }
  }
  return found;
}

const TAGS = new Set(['element', 'component', 'custom-element', 'fragment']);

function attributeText(kind: string, name: string, value: string, start: number): string {
  return `${kind}:${name}=${kind === 'spread' || kind === 'shorthand' ? '' : value}@${start}`;
}

// The compiler's tree in the shared signature; its byte offsets become UTF-16 offsets.
function compilerSignature(source: string, root: Node): string[] {
  const bytes = Buffer.from(source);
  const at = (offset: number | undefined) => bytes.subarray(0, offset ?? 0).toString('utf8').length;
  const lines: string[] = [];
  const pending: Node[] = [root];
  while (pending.length > 0) {
    const node = pending.shift();
    assert.ok(node !== undefined);
    if (TAGS.has(node.type) && 'attributes' in node) {
      const attributes = node.attributes.map((attribute) =>
        attributeText(attribute.kind, attribute.name, attribute.value, at(attribute.position?.start.offset)),
      );
      lines.push(`${node.type}:${node.name}[${attributes.join(' ')}]`);
    }
    if (node.type === 'expression') {
      lines.push('expression');
      // The compiler leaves an empty expression's children out of its JSON.
      const children: readonly Node[] = Array.isArray(node.children) ? node.children : [];
      for (const child of children) {
        if (child.type === 'text') {
          lines.push(`code:${JSON.stringify(child.value)}@${at(child.position?.start.offset)}`);
        }
      }
    }
    if ('children' in node && Array.isArray(node.children)) {
      pending.unshift(...node.children);
    }
  }
  return lines;
}

function stackiSignature(root: TemplateNode): string[] {
  const lines: string[] = [];
  const pending: TemplateNode[] = [root];
  while (pending.length > 0) {
    const node = pending.shift();
    assert.ok(node !== undefined);
    if ('attributes' in node) {
      const attributes = node.attributes.map((attribute) => attributeText(attribute.kind, attribute.name, attribute.value, attribute.start));
      lines.push(`${node.type}:${node.name}[${attributes.join(' ')}]`);
    }
    if (node.type === 'expression') {
      lines.push('expression');
      for (const child of node.children) {
        if (child.type === 'text') {
          lines.push(`code:${JSON.stringify(child.value)}@${child.start}`);
        }
      }
    }
    if ('children' in node) {
      pending.unshift(...node.children);
    }
  }
  return lines;
}

function tree(source: string): TemplateNode {
  const read = parseTemplateTree(source);
  if (!read.ok) {
    assert.fail(`expected a tree, got: ${read.error.message}`);
  }
  assert.equal(read.value.nodeCount, templateNodeCount(read.value.root), 'the count is every node the tree holds');
  return read.value.root;
}

function assertSameAsCompiler(label: string, source: string): void {
  const compiled = parse(source, { position: true });
  assert.equal(
    compiled.diagnostics.some((entry) => entry.severity === 1),
    false,
    `${label}: the compiler reads it`,
  );
  assert.deepEqual(stackiSignature(tree(source)), compilerSignature(source, compiled.ast), label);
}

test('every fixture and corpus page reads as the compiler reads it', () => {
  const files = [...astroFiles(path.join(ROOT, 'test/fixtures')), ...astroFiles(path.join(ROOT, 'test/corpus'))];
  assert.ok(files.length > 100, `the fixtures hold many pages (${files.length})`);
  for (const file of files) {
    assertSameAsCompiler(path.relative(ROOT, file), fs.readFileSync(file, 'utf8'));
  }
});

test('hard cases read as the compiler reads them', () => {
  assertSameAsCompiler('hard cases', HARD_CASES);
  const signature = stackiSignature(tree(HARD_CASES));
  const mapAt = HARD_CASES.indexOf('items.map((item) => ');
  assert.ok(signature.includes(`code:"items.map((item) => "@${mapAt}`), 'code before markup inside an expression is its own text');
  assert.ok(signature.includes(`element:pre[empty:is:raw=@${HARD_CASES.indexOf('is:raw')}]`), 'is:raw is read as an attribute');
  assert.equal(signature.filter((line) => line.startsWith('element:b')).length, 0, 'markup inside raw text is not markup');
});

test('text no reading could place is refused with its line', () => {
  const cases: readonly (readonly [string, RegExp])[] = [
    ['<div>\n<p class="x"\n', /The <p> tag on line 2 is never closed with >/],
    ['<div>\n<!-- open\n</div>\n', /A <!-- comment on line 2 is never closed/],
    ['<p title="open>text</p>\n', /The title attribute's quote is never closed/],
    ['<p title=`open>text</p>\n', /The title attribute's backtick is never closed/],
    ['<p title={open>text</p>\n', /The title attribute's \{ is never closed/],
    ['<p>{items.map((item) => <i>{item}</i>)</p>\n', /A \{ is never closed/],
    ['<p {...rest>text</p>\n', /A \{ in the tag is never closed/],
    ['<p {}>text</p>\n', /An empty \{\} stands where an attribute should/],
    ['---\nconst a = 1;\n', /frontmatter fence/],
  ];
  for (const [source, message] of cases) {
    const read = parseTemplateTree(source);
    assert.equal(read.ok, false, JSON.stringify(source));
    if (!read.ok) {
      assert.equal(read.error.code, 'syntax');
      assert.match(read.error.message, message, JSON.stringify(source));
    }
  }
});

test('stray close tags and unclosed elements read as HTML reads them', () => {
  const root = tree('</span><div><p>one</div>after</b>');
  const div = 'children' in root ? root.children[0] : undefined;
  assert.ok(div !== undefined && div.type === 'element' && div.name === 'div', 'the stray </span> is passed over');
  assert.equal(div.children.length, 1, 'the <p> left open closes with its <div>');
  assert.deepEqual(
    'children' in root ? root.children.slice(1).map((node) => node.type) : [],
    ['text'],
    'text after the div is the root’s, and the stray </b> is passed over',
  );
  // A close tag inside an expression never closes markup outside it.
  const guarded = tree('<div>{show && <p>x</div></p>}</div>\n');
  assert.ok('children' in guarded);
  const outer = guarded.children[0];
  assert.ok(outer !== undefined && outer.type === 'element' && outer.children[0]?.type === 'expression');
});

test('a page eight times longer takes about eight times as long', () => {
  const unit = HARD_CASES.split('---\n')[2] ?? '';
  const page = (units: number) => `---\nconst a = 1, b = 2;\nconst items = [1];\n---\n<main>\n${unit.repeat(units)}</main>\n`;
  const small = page(500);
  const large = page(4_000);
  const growth = timeGrowth({ small: () => tree(small), large: () => tree(large), runs: 3 });
  assert.ok(growth < GROWTH_MAX, `reading grows linearly (8x the page took ${growth.toFixed(1)}x as long)`);
});

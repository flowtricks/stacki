// Goal: an MDX body's components and expressions are edited as what they are and written back exactly: a block that is
// one component becomes a component block whose props are set, added and reset one attribute at a time, every other
// byte kept; an inserted component brings its import line; `{expression}` in text is a chip written back byte for
// byte; text typed into an MDX body escapes what MDX would read as code; and plain Markdown reads none of this. The
// Dropdown's search ranks an exact name or alias first, then a prefix, then the rest.
// Method: the reader, writer and editor projection are bundled and run in a JSDOM document, as markdownRichText.test.js
// does; the source model (mdxComponentSource.ts), the card's typed-editor rules (MdxComponentCard.tsx) and the
// Dropdown's ranking are run directly. Each case pins the bytes written, and the negative space: what must not change.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const dom = new JSDOM('<!doctype html>');
const { document } = dom.window;
// The bundle's DOM code (the component insert) reads the window's globals the way the editor does.
Object.assign(globalThis, { window: dom.window, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, Element: dom.window.Element });

const output = repoPath('node_modules/.stacki-test/rich-text-mdx.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: `export * from './src/ui/markdownBlocks';
      export * from './src/ui/markdownWrite';
      export { editableHTML } from './src/ui/htmlFieldModel';
      export * from './src/ui/mdxComponentSource';
      export { blockSizeRules, BLOCK_SIZE_LIMITS } from './src/ui/richBlockSizes';
      export { searchMatches } from './src/ui/dropdownSearch';
      export * from './src/ui/mdxPropEditors';`,
    resolveDir: ROOT,
    loader: 'tsx',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
  external: ['react', 'react-dom'],
  loader: { '.css': 'empty', '.svg': 'empty' },
});
const mdx = require(output);

function open(body, options = { format: 'mdx' }) {
  const parsed = mdx.parseMarkdown(body, { extensions: 'gfm', ...options });
  const host = document.createElement('div');
  host.innerHTML = mdx.editableHTML(mdx.markdownHTML(parsed), document).html;
  return { parsed, host };
}

function write(editor) {
  return mdx.markdownFromHTML(mdx.editableHTML(editor.host.innerHTML, document).html, editor.parsed, document);
}

const BODY =
  'import Card from "../../components/Card.astro";\n\n# {frontmatter.title}\n\nHello {props.name}, see <Card title="One" featured />.\n\n<Card title="Two" size={3} {...rest}>\n  Inside text.\n</Card>\n\n<Note />\n';

test('an MDX body reads components as blocks and braces as expressions, and an untouched body writes back exactly', () => {
  const editor = open(BODY);
  const components = [...editor.host.querySelectorAll('pre.stacki-mdx-component')].map((block) => block.textContent);
  assert.deepEqual(components, ['<Card title="Two" size={3} {...rest}>\n  Inside text.\n</Card>', '<Note />']);
  const expressions = [...editor.host.querySelectorAll('.stacki-mdx-expression')].map((chip) => chip.textContent);
  // The paragraph that holds an inline component is kept as written, so its expression is in its source, not a chip.
  assert.deepEqual(expressions, ['{frontmatter.title}']);
  assert.equal(editor.host.querySelectorAll('pre.stacki-markdown-kept').length, 2, 'the import and the paragraph with an inline component stay kept');
  assert.equal(write(editor), BODY);
});

test('plain Markdown reads none of it: braces are text and a capitalised tag is kept', () => {
  const editor = open('Hi {name}.\n\n<Card />\n', { format: 'md' });
  assert.equal(editor.host.querySelectorAll('.stacki-mdx-expression, pre.stacki-mdx-component').length, 0);
  assert.equal(editor.host.querySelector('p').textContent, 'Hi {name}.');
  assert.equal(write(editor), 'Hi {name}.\n\n<Card />\n');
});

test('an edited paragraph keeps its expression byte for byte and escapes what was typed', () => {
  const editor = open('Hello {props.name}, welcome.\n');
  const paragraph = editor.host.querySelector('p');
  paragraph.append(' Use {braces} and <b> here.');
  assert.equal(write(editor), 'Hello {props.name}, welcome. Use \\{braces} and \\<b> here.\n');
});

test('an expression chip edited into something that no longer pairs is written as text, never as broken MDX', () => {
  const editor = open('A {x} b.\n');
  editor.host.querySelector('.stacki-mdx-expression').textContent = '{x';
  assert.equal(write(editor), 'A \\{x b.\n');
  editor.host.querySelector('.stacki-mdx-expression').textContent = '{x + "}"}';
  assert.equal(write(editor), 'A {x + "}"} b.\n', 'a brace in a string is not the end');
});

test('a component block edited as code is written as typed', () => {
  const editor = open('<Note />\n');
  editor.host.querySelector('pre').textContent = '<Note tone="warn" />';
  assert.equal(write(editor), '<Note tone="warn" />\n');
});

test('the opening tag is read with every attribute and where its bytes are', () => {
  const source = '<Card title="Two" size={3} featured {...rest} label=\'x\'>\n  text\n</Card>';
  const tag = mdx.readMdxTag(source);
  assert.equal(tag.name, 'Card');
  assert.deepEqual(
    tag.attributes.map((attribute) => [attribute.kind, attribute.name ?? '', source.slice(attribute.start, attribute.end)]),
    [
      ['string', 'title', 'title="Two"'],
      ['expression', 'size', 'size={3}'],
      ['flag', 'featured', 'featured'],
      ['spread', '', '{...rest}'],
      ['string', 'label', "label='x'"],
    ],
  );
  assert.equal(mdx.readMdxTag('not a tag'), undefined);
  assert.equal(mdx.readMdxTag('<Card title="unclosed'), undefined);
  assert.equal(mdx.readMdxTag('<div class="x" />'), undefined, 'an HTML element is not a component');
});

test('setting, adding and resetting a prop touches only that prop', () => {
  const source = '<Card  title="Two"   size={3} {...rest}>\n  Inside.\n</Card>';
  assert.equal(mdx.writeMdxProp(source, 'title', { kind: 'string', value: 'New' }), '<Card  title="New"   size={3} {...rest}>\n  Inside.\n</Card>');
  assert.equal(mdx.writeMdxProp(source, 'size', { kind: 'expression', code: '5' }), '<Card  title="Two"   size={5} {...rest}>\n  Inside.\n</Card>');
  assert.equal(
    mdx.writeMdxProp(source, 'featured', { kind: 'expression', code: 'true' }),
    '<Card  title="Two"   size={3} {...rest} featured={true}>\n  Inside.\n</Card>',
  );
  assert.equal(mdx.writeMdxProp(source, 'size', { kind: 'remove' }), '<Card  title="Two" {...rest}>\n  Inside.\n</Card>');
  assert.equal(mdx.writeMdxProp(source, 'missing', { kind: 'remove' }), source, 'resetting an unset prop changes nothing');
  assert.equal(mdx.writeMdxProp('<Note />', 'tone', { kind: 'string', value: 'warn' }), '<Note tone="warn" />');
  assert.equal(
    mdx.writeMdxProp('<Note />', 'quote', { kind: 'string', value: 'say "hi"' }),
    '<Note quote={"say \\"hi\\""} />',
    'a quote goes in an expression',
  );
  assert.throws(() => mdx.writeMdxProp('plain text', 'a', { kind: 'remove' }), /a component tag the editor read/);
});

test('a prop takes the editor its type says, and each editor writes its kind of value', () => {
  assert.deepEqual(mdx.propEditor({ type: 'string' }), { kind: 'text' });
  assert.deepEqual(mdx.propEditor({ type: 'boolean | undefined' }), { kind: 'switch' });
  assert.deepEqual(mdx.propEditor({ type: 'number' }), { kind: 'number' });
  assert.deepEqual(mdx.propEditor({ type: "'a' | 'b'", options: ['a', 'b'] }), { kind: 'choice', options: ['a', 'b'] });
  assert.deepEqual(mdx.propEditor({ type: 'object', codeKind: 'object' }), { kind: 'code' });
  assert.deepEqual(mdx.propEditor({ type: 'Date' }), { kind: 'code' });
  assert.deepEqual(mdx.propWrite({ kind: 'number' }, '4.5'), { kind: 'expression', code: '4.5' });
  assert.deepEqual(mdx.propWrite({ kind: 'number' }, 'abc'), { kind: 'remove' });
  assert.deepEqual(mdx.propWrite({ kind: 'switch' }, 'true'), { kind: 'expression', code: 'true' });
  assert.deepEqual(mdx.propWrite({ kind: 'text' }, ''), { kind: 'string', value: '' });
  assert.equal(mdx.attributeShown({ kind: 'flag', name: 'a', start: 0, end: 1 }), 'true');
});

test('an import line is relative to the entry folder, and a name already imported is known', () => {
  assert.equal(mdx.importLine('Card', 'src/components/Card.astro', 'src/content/blog'), "import Card from '../../components/Card.astro';");
  assert.equal(mdx.importLine('Note', 'src/content/blog/Note.astro', 'src/content/blog'), "import Note from './Note.astro';");
  assert.ok(mdx.importsName('import Card from "../Card.astro";', 'Card'));
  assert.ok(mdx.importsName("import { Image, Card } from 'x';", 'Card'));
  assert.ok(!mdx.importsName('import CardList from "../CardList.astro";', 'Card'));
  assert.throws(() => mdx.importLine('card', 'a.astro', ''), /capitalised/);
});

test('an inserted component block and its import write back as MDX', () => {
  const editor = open('Intro.\n');
  const block = document.createElement('pre');
  block.className = 'stacki-mdx-component';
  block.textContent = '<Card />';
  editor.host.append(block);
  const imports = document.createElement('pre');
  imports.className = 'stacki-markdown-kept';
  imports.textContent = mdx.importLine('Card', 'src/components/Card.astro', 'src/content/blog');
  editor.host.prepend(imports);
  assert.equal(write(editor), "import Card from '../../components/Card.astro';\n\nIntro.\n\n<Card />\n");
});

test('a covered block is sized by its place, and a runaway height is capped', () => {
  const rules = mdx.blockSizeRules(
    'b1',
    new Map([
      [2, 41.2],
      [5, 999999],
    ]),
  );
  assert.match(rules, /\[data-rich-body="b1"\] > :nth-child\(3\) \{ height: 42px;/);
  assert.match(rules, new RegExp(`:nth-child\\(6\\) \\{ height: ${String(mdx.BLOCK_SIZE_LIMITS.heightPxMax)}px;`));
  assert.throws(() => mdx.blockSizeRules('bad name', new Map()), /plain word/);
  assert.throws(() => mdx.blockSizeRules('b1', new Map([[-1, 10]])), /not negative/);
});

test('a search ranks an exact name or alias first, then a prefix, then the rest, and keeps a grouped list in order', () => {
  const options = [
    { value: 'angular-ts', label: 'Angular TypeScript', keywords: 'angular-ts' },
    { value: 'typespec', label: 'TypeSpec', keywords: 'typespec tsp' },
    { value: 'typescript', label: 'TypeScript', keywords: 'typescript ts' },
    { value: 'tsx', label: 'TSX', keywords: 'tsx' },
  ];
  assert.deepEqual(
    mdx.searchMatches(options, 'type').map((option) => option.value),
    ['typespec', 'typescript', 'angular-ts'],
  );
  assert.deepEqual(
    mdx.searchMatches(options, 'ts').map((option) => option.value),
    ['typescript', 'tsx', 'typespec', 'angular-ts'],
  );
  assert.deepEqual(
    mdx.searchMatches(options, 'typescript').map((option) => option.value),
    ['typescript', 'angular-ts'],
  );
  const grouped = options.map((option, index) => ({ ...option, group: index < 2 ? 'A' : 'B' }));
  assert.deepEqual(
    mdx.searchMatches(grouped, 'type').map((option) => option.value),
    ['angular-ts', 'typespec', 'typescript'],
  );
  assert.throws(() => mdx.searchMatches(options, ''), /a search has text/);
});

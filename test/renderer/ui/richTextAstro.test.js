// Goal: a Markdown body edits what Astro lets its format hold, and writes it back exactly. Each format (.md, .mdx,
// .mdoc) offers only the tools it can hold and refuses a paste it cannot; a code block keeps its fence, its info string
// and its meta through an edit and a change of language; a raw HTML block keeps its bytes; a heading's id is the one
// Astro's slugger gives it, custom ids included.
// Method: the pure modules (richTextFormat.ts, richToolbarModel.ts, headingSlug.ts, richCodeLanguages.ts) are run
// directly; the reader, writer and editor projection are bundled and run in a JSDOM document, as markdownRichText.test.js
// does: an "edit" changes the DOM the way the editor would, passes through the projection HtmlField emits, and the
// writer's Markdown is compared byte for byte. Every case also checks the negative space: what must not change, and
// what must be refused.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/rich-text-astro.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: `export * from './src/ui/markdownBlocks';
      export * from './src/ui/markdownWrite';
      export { editableHTML } from './src/ui/htmlFieldModel';
      export * from './src/ui/richTextFormat';
      export { richToolsFor } from './src/ui/richToolbarModel';
      export * from './src/ui/headingSlug';
      export * from './src/ui/richCodeLanguages';`,
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const astro = require(output);
const { document } = new JSDOM('<!doctype html>').window;

function open(body) {
  const parsed = astro.parseMarkdown(body, { extensions: 'gfm' });
  const projection = astro.editableHTML(astro.markdownHTML(parsed), document);
  const host = document.createElement('div');
  host.innerHTML = projection.html;
  return { parsed, projection, host };
}

function write(editor) {
  return astro.markdownFromHTML(astro.editableHTML(editor.host.innerHTML, document).html, editor.parsed, document);
}

const NO_FACTS = astro.NO_PROJECT_FACTS;
const caps = (format, facts = NO_FACTS) => astro.capabilitiesFor(format, facts);

// ---------------------------------------------------------------------------
// Format gating
// ---------------------------------------------------------------------------

test('the format comes from the extension, and unknown files are no body', () => {
  assert.equal(astro.richFormatOf('src/content/blog/a.md'), 'md');
  assert.equal(astro.richFormatOf('a.MARKDOWN'), 'md');
  assert.equal(astro.richFormatOf('a.mdx'), 'mdx');
  assert.equal(astro.richFormatOf('a.mdoc'), 'mdoc');
  assert.equal(astro.richFormatOf('a.json'), undefined);
  assert.equal(astro.richFormatOf('README'), undefined);
});

test('each format holds what docs/richtext-astro.md says it does', () => {
  const md = caps('md').features;
  const mdx = caps('mdx').features;
  const mdoc = caps('mdoc').features;
  for (const features of [md, mdx, mdoc]) {
    assert.ok(features.has('codeBlock'), 'every format holds code blocks');
  }
  assert.ok(md.has('html') && md.has('htmlComment'));
  assert.ok(!md.has('component') && !md.has('esm') && !md.has('expression'));
  assert.ok(mdx.has('html') && mdx.has('component') && mdx.has('esm') && mdx.has('expression'));
  assert.ok(!mdx.has('htmlComment'), 'MDX has no HTML comments');
  assert.ok(!mdoc.has('html'), 'Markdoc holds no HTML by default');
  assert.ok(caps('mdoc', { ...NO_FACTS, read: true, markdoc: true, markdocHTML: true }).features.has('html'), 'allowHTML lets it in');
  assert.ok(caps('md', { ...NO_FACTS, headingIdPlugin: true }).features.has('customHeadingId'));
  assert.ok(!caps('md').features.has('customHeadingId'));
});

test('a config that lacks the format’s integration is reported; an unread one trusts the extension', () => {
  assert.equal(caps('mdx').integrationMissing, false);
  assert.equal(caps('mdx', { ...NO_FACTS, read: true }).integrationMissing, true);
  assert.equal(caps('mdx', { ...NO_FACTS, read: true, mdx: true }).integrationMissing, false);
  assert.equal(caps('mdoc', { ...NO_FACTS, read: true }).integrationMissing, true);
  assert.equal(caps('md', { ...NO_FACTS, read: true }).integrationMissing, false);
});

test('the config’s text says which integrations and plugins are there', () => {
  const config = `import mdx from '@astrojs/mdx';\nimport markdoc from "@astrojs/markdoc";\nimport id from 'remark-heading-id';\nexport default { integrations: [mdx(), markdoc({ allowHTML: true })] };`;
  assert.deepEqual(astro.projectFactsFrom(config), { read: true, mdx: true, markdoc: true, markdocHTML: true, headingIdPlugin: true });
  assert.deepEqual(astro.projectFactsFrom('export default {}'), { read: true, mdx: false, markdoc: false, markdocHTML: false, headingIdPlugin: false });
  assert.equal(astro.projectFactsFrom(`import markdoc from '@astrojs/markdoc'; markdoc({ allowHTML: false })`).markdocHTML, false);
});

test('the toolbar shows only the tools a format can hold', () => {
  const tools = (features) => astro.richToolsFor({ image: false, history: false, features });
  assert.ok(tools(caps('md').features).includes('codeBlock'));
  assert.ok(tools(caps('md').features).includes('htmlBlock'));
  assert.ok(tools(caps('mdx').features).includes('htmlBlock'));
  assert.ok(tools(caps('mdx').features).includes('component'), 'MDX inserts components');
  assert.ok(!tools(caps('md').features).includes('component'), 'Markdown has no components');
  assert.ok(!tools(caps('mdoc').features).includes('component'), 'Markdoc has no MDX components');
  const mdoc = tools(caps('mdoc').features);
  for (const tool of ['htmlBlock', 'underline', 'superscript', 'subscript']) {
    assert.ok(!mdoc.includes(tool), `Markdoc without allowHTML has no ${tool}`);
  }
  assert.ok(mdoc.includes('codeBlock') && mdoc.includes('bold'));
  // An HTML field (no features) keeps the list it always had: no Markdown block tools.
  const html = astro.richToolsFor({ image: false, history: false });
  assert.ok(!html.includes('codeBlock') && !html.includes('htmlBlock'));
  assert.ok(html.includes('underline'));
});

test('a paste of a construct the format cannot hold is refused, and code is never a construct', () => {
  const refused = (text, format, facts) => astro.refusedConstruct(text, caps(format, facts));
  assert.equal(refused('import Card from "./Card.astro";\n\nHi', 'md'), 'esm');
  assert.equal(refused('Before <Card title="x" /> after', 'md'), 'component');
  assert.equal(refused('<!-- note -->', 'mdx'), 'htmlComment');
  assert.equal(refused('<div class="a">x</div>', 'mdoc'), 'html');
  assert.equal(refused('Hello {frontmatter.title}', 'mdoc'), 'expression');
  // Welcome pastes.
  assert.equal(refused('<div class="a">x</div> <!-- ok -->', 'md'), undefined);
  assert.equal(refused('import X from "y";\n\n<Card />\n\n{frontmatter.title}', 'mdx'), undefined);
  assert.equal(refused('{% aside %}Hi{% /aside %}', 'mdoc'), undefined);
  assert.equal(refused('Braces {like this} are text in Markdown', 'md'), undefined);
  assert.equal(refused('Use `<Card />` and\n\n```astro\nimport X from "y";\n<!-- c -->\n```\n', 'md'), undefined, 'code is text');
  assert.equal(refused('<div>x</div>', 'mdoc', { ...NO_FACTS, read: true, markdoc: true, markdocHTML: true }), undefined);
});

// ---------------------------------------------------------------------------
// Code blocks
// ---------------------------------------------------------------------------

test('a code block carries its fence and info string, and an untouched one writes back byte for byte', () => {
  const body = 'Intro.\n\n````astro title="src/a.astro" {2}\n---\nconst a = 1;\n---\n````\n\n~~~ {1,3}\nplain\n~~~\n';
  const editor = open(body);
  const [first, second] = editor.host.querySelectorAll('pre');
  assert.equal(first.getAttribute('data-fence'), '````');
  assert.equal(first.getAttribute('data-info'), 'astro title="src/a.astro" {2}');
  assert.equal(first.querySelector('code').className, 'language-astro');
  assert.equal(second.getAttribute('data-fence'), '~~~');
  assert.equal(second.getAttribute('data-info'), ' {1,3}', 'the space after the fence is kept');
  assert.equal(write(editor), body);
});

test('an edited code block keeps its own fence, length and meta', () => {
  const body = '````astro title="src/a.astro" {2}\nold\n````\n\n~~~ {1,3}\nplain\n~~~\n';
  const editor = open(body);
  const [first, second] = editor.host.querySelectorAll('pre');
  first.querySelector('code').textContent = 'new';
  second.querySelector('code').textContent = 'changed';
  assert.equal(write(editor), '````astro title="src/a.astro" {2}\nnew\n````\n\n~~~ {1,3}\nchanged\n~~~\n');
});

test('a fence grows past a run of its own mark inside the code, never shrinks', () => {
  const editor = open('```md\nx\n```\n');
  editor.host.querySelector('code').textContent = 'a\n```\nb';
  assert.equal(write(editor), '````md\na\n```\nb\n````\n');
});

test('choosing a language keeps the meta and changes only the first word; the same language under an alias changes nothing', () => {
  const editor = open('```js title="a.js" {1}\nlet a;\n```\n');
  const pre = editor.host.querySelector('pre');
  assert.equal(astro.setBlockLanguage(pre, 'javascript'), false, 'js is javascript');
  assert.equal(write(editor), '```js title="a.js" {1}\nlet a;\n```\n');
  assert.equal(astro.setBlockLanguage(pre, 'typescript'), true);
  assert.equal(write(editor), '```typescript title="a.js" {1}\nlet a;\n```\n');
  assert.equal(astro.setBlockLanguage(pre, ''), true);
  assert.equal(astro.blockLanguage(pre), '');
  assert.equal(write(editor), '```\nlet a;\n```\n', 'a block with no language drops the meta, which would read as one');
});

test('a block made code by the editor gets a code element and a language', () => {
  const editor = open('Para.\n');
  editor.host.innerHTML = '<pre>echo hi</pre>';
  const pre = editor.host.querySelector('pre');
  assert.equal(astro.setBlockLanguage(pre, 'bash'), true);
  assert.equal(pre.querySelector('code').className, 'language-bash');
  assert.equal(write(editor), '```bash\necho hi\n```\n');
});

test('the language picker lists every Shiki language once, aliases as keywords, and an unknown name kept', () => {
  const rows = astro.codeLanguageChoices('js', 'Plain text');
  assert.equal(rows[0].value, '');
  assert.ok(rows.some((row) => row.value === 'javascript' && row.keywords.split(' ').includes('js')));
  assert.ok(rows.some((row) => row.value === 'astro'));
  assert.equal(new Set(rows.map((row) => row.value)).size, rows.length);
  assert.ok(!rows.some((row) => row.value === 'js'), 'an alias is not a row of its own');
  const unknown = astro.codeLanguageChoices('my-lang', 'Plain text');
  assert.equal(unknown[1].value, 'my-lang');
  assert.equal(astro.languageIdOf('TS'), 'typescript');
  assert.equal(astro.languageIdOf('my-lang'), 'my-lang');
});

test('an info string is rebuilt from the language and the meta', () => {
  const style = { infos: new Map([['astro', 'astro title="x"']]) };
  assert.equal(astro.codeInfo('astro', undefined, style), 'astro title="x"', 'a new block takes the document’s info for its language');
  assert.equal(astro.codeInfo('js', 'astro {1}', style), 'js {1}');
  assert.equal(astro.codeInfo(undefined, '{1}', style), '{1}');
  assert.equal(astro.codeInfo(undefined, '', style), '');
});

// ---------------------------------------------------------------------------
// Raw HTML blocks
// ---------------------------------------------------------------------------

test('a raw HTML block is an HTML block, kept byte for byte, while a component stays kept', () => {
  const body = 'A.\n\n<div class="note">\n  <p>Hi &amp; bye</p>\n</div>\n\n<!-- a comment -->\n\n<Card />\n\nB.\n';
  const editor = open(body);
  const html = [...editor.host.querySelectorAll('pre.stacki-markdown-html')].map((block) => block.textContent);
  assert.deepEqual(html, ['<div class="note">\n  <p>Hi &amp; bye</p>\n</div>', '<!-- a comment -->']);
  assert.equal(editor.host.querySelectorAll('pre.stacki-markdown-kept').length, 1);
  assert.equal(write(editor), body);
  editor.host.querySelectorAll('p')[1].textContent = 'B, edited.';
  assert.equal(write(editor), body.replace('B.', 'B, edited.'), 'an edit elsewhere leaves the HTML exactly');
});

test('an edited HTML block is written as typed, and a new one starts as one element', () => {
  const editor = open('<section>\nold\n</section>\n');
  editor.host.querySelector('pre').textContent = '<section>\nnew <b>x</b>\n</section>';
  assert.equal(write(editor), '<section>\nnew <b>x</b>\n</section>\n');
  const fresh = open('Text.\n');
  // What the HTML tool inserts (richTextCommands.ts `HTML_BLOCK_START`).
  fresh.host.insertAdjacentHTML('beforeend', '<pre class="stacki-markdown-html">&lt;div&gt;&lt;/div&gt;</pre>');
  assert.equal(write(fresh), 'Text.\n\n<div></div>\n');
});

test('a Windows body keeps its line endings around an HTML block', () => {
  const body = 'A.\r\n\r\n<div>\r\nx\r\n</div>\r\n';
  const editor = open(body);
  assert.equal(write(editor), body);
});

// ---------------------------------------------------------------------------
// Heading ids
// ---------------------------------------------------------------------------

test('heading ids are github-slugger’s, unique per document in order', () => {
  const ids = astro.headingIds(
    ['Hello World!', 'Hello World!', 'Hello World', 'Café & Crème', '日本語の見出し', 'Emoji 🎉 time', "What's new?", 'x²', ''].map((text) => ({
      text,
      custom: undefined,
    })),
  );
  assert.deepEqual(
    ids.map((id) => id.id),
    ['hello-world', 'hello-world-1', 'hello-world-2', 'café--crème', '日本語の見出し', 'emoji--time', 'whats-new', 'x', ''],
  );
  assert.ok(ids.every((id) => id.custom === false));
});

test('a custom id is the author’s, read-only, and never counted by the slugger', () => {
  const sources = ['Intro {#start}', 'Intro', 'Intro'].map((text) => astro.customHeading(text));
  assert.deepEqual(sources[0], { text: 'Intro', custom: 'start' });
  assert.deepEqual(
    astro.headingIds(sources).map((id) => [id.id, id.custom]),
    [
      ['start', true],
      ['intro', false],
      ['intro-1', false],
    ],
  );
  assert.deepEqual(astro.customHeading('Braces {not an id}'), { text: 'Braces {not an id}', custom: undefined });
});

test('too many headings is a programmer error, not a silent cut', () => {
  const many = Array.from({ length: astro.HEADING_SLUG_LIMITS.headingsMax + 1 }, () => ({ text: 'a', custom: undefined }));
  assert.throws(() => astro.headingIds(many), /a bounded number of headings/);
});

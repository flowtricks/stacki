// Goal: images in a Markdown or MDX body are never lost or respelled. An image the
// person did not change keeps its own bytes, even in a paragraph they rewrote: a
// reference, a single-quoted title, an address in angle brackets, an alias. Changing
// only the alt text keeps the rest of the image as written. A chosen file is written
// in the form Astro reads from where it lives, anything outside public/ and src/ is
// refused, and what the editor does to show an image never reaches the body. The
// code view's two writers are covered too: Windows line endings survive it, and a
// CMS's rich text code is accepted only as a bounded list of typed blocks.
// Method: the reader, the writer, the editor's HTML projection and the image model
// are bundled and run in a JSDOM document. An "edit" changes the DOM as the editor
// would; the result is compared byte for byte, over valid and invalid input.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/markdown-images.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: `export * from './src/ui/markdownBlocks';
      export * from './src/ui/markdownWrite';
      export * from './src/ui/richTextImages';
      export { editableHTML } from './src/ui/htmlFieldModel';
      export { portableTextCode, parsePortableTextCode } from './src/features/cms/portableTextCode';`,
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const images = require(output);
const { document } = new JSDOM('<!doctype html>').window;

// The body opened as the editor opens it, changed by `edit`, and written back.
function rewrite(body, edit = () => {}) {
  const parsed = images.parseMarkdown(body);
  const projection = images.editableHTML(images.markdownHTML(parsed), document);
  assert.equal(projection.restricted, false, 'a body never locks the editor');
  const host = document.createElement('template');
  host.innerHTML = projection.html;
  edit(host.content);
  return images.markdownFromHTML(images.editableHTML(host.innerHTML, document).html, parsed, document);
}

const addWords = (content) => content.querySelector('img').closest('p, li, h2, td').append(' more');

const SPELLINGS = [
  '![a](../../assets/x.png)',
  '![a](./x.png "A title")',
  '![a](x.png)',
  "![a](<../my pic.png> 'Single quoted')",
  '![a](../x.png (In brackets))',
  '![a](/images/x.png)',
  '![a](https://example.com/x.png?w=2&h=3)',
  '![a](~/assets/x.png)',
  '![a](@assets/x.png)',
  '![a\\_b \\[c\\]](/x.png)',
  '![**bold** alt](/x.png)',
  '![a](/my%20pic.png)',
  '[![badge](./badge.svg)](https://example.com)',
];

test('an untouched body with images is byte for byte itself', () => {
  for (const image of [...SPELLINGS, '<img src="../x.png" alt="a">', 'Hi <img src="./x.png" width="3"> there']) {
    const body = `# Title\n\n${image}\n\nEnd.\n`;
    assert.equal(rewrite(body), body, image);
  }
});

test('an image keeps its own bytes when the paragraph around it is rewritten', () => {
  for (const image of SPELLINGS) {
    assert.equal(rewrite(`Before ${image}\n`, addWords), `Before ${image} more\n`, image);
  }
  for (const body of ['![a][pic]', '![a][]', '![a]', '![A Picture][Pic]']) {
    const definitions = '\n\n[pic]: ../x.png "T"\n[a]: ../a.png\n';
    assert.equal(rewrite(`${body}${definitions}`, addWords), `${body} more${definitions}`, body);
  }
});

test('an image in a list, a heading and a wrapped paragraph keeps its bytes', () => {
  const image = "![a long alt text that should never wrap](./x.png 'and a title with spaces')";
  assert.equal(rewrite(`- one ${image}\n- two\n`, addWords), `- one ${image} more\n- two\n`);
  assert.equal(rewrite(`## Head ${image}\n`, addWords), `## Head ${image} more\n`);
  const wrapped = `A paragraph that the\ndocument wraps ${image}\n`;
  assert.ok(rewrite(wrapped, addWords).includes(image));
});

test('two spellings of one image each keep their own', () => {
  const body = '![a][pic]\n\n![a](../x.png)\n\n[pic]: ../x.png\n';
  const edit = (content) => content.querySelectorAll('img')[1].parentElement.append(' more');
  assert.equal(rewrite(body, edit), '![a][pic]\n\n![a](../x.png) more\n\n[pic]: ../x.png\n');
});

test('changing only the alt text keeps the rest of the image as written', () => {
  const alt = (content) => content.querySelector('img').setAttribute('alt', 'new [alt]');
  const escaped = 'new \\[alt\\]';
  assert.equal(rewrite("![a](<../my pic.png> 'T')\n", alt), `![${escaped}](<../my pic.png> 'T')\n`);
  assert.equal(rewrite('![a](x.png)\n', alt), `![${escaped}](x.png)\n`);
  assert.equal(rewrite('![a][pic]\n\n[pic]: ../x.png\n', alt), `![${escaped}][pic]\n\n[pic]: ../x.png\n`);
  // A shortcut or collapsed reference names its definition by the alt text, so the label is spelled out.
  assert.equal(rewrite('![a]\n\n[a]: ../x.png\n', alt), `![${escaped}][a]\n\n[a]: ../x.png\n`);
  assert.equal(rewrite('![a][]\n\n[a]: ../x.png\n', alt), `![${escaped}][a]\n\n[a]: ../x.png\n`);
});

test('a replaced image is written inline with its title, and a removed one leaves its neighbours', () => {
  const replace = (content) => content.querySelector('img').setAttribute('src', '../../assets/new one.png');
  assert.equal(rewrite("![a](./x.png 'T')\n\nEnd.\n", replace), '![a](<../../assets/new one.png> "T")\n\nEnd.\n');
  const remove = (content) => content.querySelector('img').closest('p').remove();
  assert.equal(rewrite('Start.\n\n![a](./x.png)\n\nEnd.\n', remove), 'Start.\n\nEnd.\n');
});

test('an inserted image is written as Markdown, in a Windows file too', () => {
  const insert = (content) => {
    const paragraph = document.createElement('p');
    paragraph.innerHTML = '<img src="../../assets/x.png" alt="">';
    content.append(paragraph);
  };
  assert.equal(rewrite('Start.\n', insert), 'Start.\n\n![](../../assets/x.png)\n');
  assert.equal(rewrite('Start.\r\n', insert), 'Start.\r\n\r\n![](../../assets/x.png)\r\n');
});

test('MDX around images keeps its bytes when a paragraph is edited', () => {
  const mdx = 'import hero from \'../../assets/hero.png\';\n\n<Image src={hero} alt="Hero" />\n\n<img src={hero.src} />\n\n';
  const edit = (content) => content.querySelector('p').append(' more');
  assert.equal(rewrite(`${mdx}Words.\n`, edit), `${mdx}Words. more\n`);
});

test('a chosen file is written the way Astro reads it from the entry', () => {
  const folder = 'src/content/blog';
  const write = (rel) => images.markdownImageAddress(rel, folder);
  assert.deepEqual(write('src/assets/x.png'), { ok: true, value: '../../assets/x.png' });
  assert.deepEqual(write('src/content/blog/x.JPG'), { ok: true, value: './x.JPG' });
  assert.deepEqual(write('src/content/blog/img/x.webp'), { ok: true, value: './img/x.webp' });
  assert.deepEqual(write('public/images/x.svg'), { ok: true, value: '/images/x.svg' });
});

test('a path outside the project or of another type is refused', () => {
  const refuse = (rel, error) => assert.deepEqual(images.markdownImageAddress(rel, 'src/content/blog'), { ok: false, error }, rel);
  refuse('src/../../etc/x.png', 'outside');
  refuse('/etc/x.png', 'outside');
  refuse('node_modules/x.png', 'outside');
  refuse('src//x.png', 'outside');
  refuse('src', 'outside');
  refuse('src/pages/index.astro', 'type');
  refuse('src\\assets\\x.png', 'address');
  refuse('src/assets/x\n.png', 'address');
  refuse('src/assets/a#b.png', 'address');
  for (const url of ['javascript:alert(1)', 'data:image/png;base64,AA', 'https://a b', '//host/x.png']) {
    assert.deepEqual(images.markdownImageURL(url), { ok: false, error: 'address' }, url.slice(0, 40));
  }
  assert.equal(images.markdownImageURL('https://cdn.example.com/x.png').ok, true);
});

test('alt text is one line of any length', () => {
  assert.equal(images.imageAltText('a\n\nb'), 'a b');
  assert.equal(images.imageAltText('a'.repeat(50_000)).length, 50_000);
});

test('a deep path and a long address are written as they are', () => {
  const deep = `public/${'a/'.repeat(200)}x.png`;
  assert.equal(images.markdownImageAddress(deep, 'src/content/blog').ok, true);
  assert.equal(images.markdownImageURL(`https://x.com/${'a'.repeat(30_000)}.png`).ok, true);
});

const file = (rel) => ({ rel, name: rel.split('/').pop(), parent: '', root: rel.split('/')[0], isDir: false, abs: `/p/${rel}`, size: 1 });
const ENTRIES = [file('src/assets/x.png'), file('src/content/blog/near.png'), file('public/images/p.png'), file('src/assets/my pic.png')];
const resolver = (entries = ENTRIES) => images.imageResolver('src/content/blog', entries, (entry) => `app://${entry.rel}`);

test('an address resolves against the entry file, among the project assets only', () => {
  const resolve = resolver();
  const shown = (address) => resolve(address);
  assert.deepEqual(shown('../../assets/x.png'), { kind: 'file', url: 'app://src/assets/x.png' });
  assert.deepEqual(shown('./near.png'), { kind: 'file', url: 'app://src/content/blog/near.png' });
  assert.deepEqual(shown('/images/p.png'), { kind: 'file', url: 'app://public/images/p.png' });
  assert.deepEqual(shown('./~/assets/x.png'), { kind: 'file', url: 'app://src/assets/x.png' });
  assert.deepEqual(shown('../../assets/my%20pic.png'), { kind: 'file', url: 'app://src/assets/my pic.png' });
  assert.deepEqual(shown('https://example.com/x.png'), { kind: 'direct' });
  assert.deepEqual(shown('../../../../../etc/passwd'), { kind: 'missing' });
  assert.deepEqual(shown('./100%.png'), { kind: 'missing' });
  assert.deepEqual(resolver([])('./near.png'), { kind: 'loading' });
});

test('what shows an image never reaches what is written', () => {
  const html = '<p><img src="../../assets/x.png" alt="a" title="t"><img src="./gone.png" alt="b"><img src="https://x.com/c.png" alt="c"></p>';
  const shown = images.shownImagesHTML(html, resolver(), document);
  assert.ok(shown.includes('src="app://src/assets/x.png"'));
  assert.ok(!shown.includes('src="./gone.png" alt'), 'a missing file is not asked of the app');
  assert.ok(shown.includes('data-stacki-image="missing"'));
  const restored = images.restoredImagesHTML(shown, document);
  assert.ok(!restored.includes('data-stacki'));
  const template = document.createElement('template');
  template.innerHTML = restored;
  assert.deepEqual(
    [...template.content.querySelectorAll('img')].map((image) => image.getAttribute('src')),
    ['../../assets/x.png', './gone.png', 'https://x.com/c.png'],
  );
  // Loading becomes shown once the files arrive, and showing twice changes nothing.
  const waiting = images.shownImagesHTML(html, resolver([]), document);
  const later = images.shownImagesHTML(waiting, resolver(), document);
  assert.equal(images.shownImagesHTML(later, resolver(), document), later);
  assert.ok(later.includes('src="app://src/assets/x.png"'));
});

test('rich text code is a list of typed blocks of any length, or nothing is written', () => {
  const value = [{ _type: 'block', _key: 'a', children: [{ _type: 'span', _key: 'b', text: 'Hi' }] }];
  assert.deepEqual(images.parsePortableTextCode(images.portableTextCode(value)), { ok: true, value });
  assert.deepEqual(images.parsePortableTextCode('  '), { ok: true, value: undefined });
  assert.deepEqual(images.parsePortableTextCode('[]'), { ok: true, value: undefined });
  for (const code of ['[', '{}', '"text"', '[1]', '[{}]', '[{"_type":1}]']) {
    assert.deepEqual(images.parsePortableTextCode(code), { ok: false, error: 'invalid' }, code.slice(0, 40));
  }
  const long = images.parsePortableTextCode(`[${'{"_type":"block"},'.repeat(5000)}{"_type":"block"}]`);
  assert.equal(long.ok, true, 'a long document is no cap');
  assert.equal(long.value.length, 5001);
});

// Goal: what Astro renders in a Markdown or MDX body beyond CommonMark — GFM's tables, task lists, footnotes and bare
// links, the figure that captions an image, and MDX's `<Image />` — is shown by the rich text editor and written back
// exactly. A body opened and not changed writes back byte for byte; an edit rewrites only the block it touched, in the
// spelling the format needs (an aligned pipe table, `[^1]`, `<figure>` around Markdown, `<Image src={name} />` with its
// import added once). Constructs the editor cannot model (a spread on `<Image />`, a figure with a class, a note holding
// a code block) are kept as written, byte for byte, even beside an edit.
// Method: the reader, the writer and the editor's HTML projection are bundled and run in a JSDOM document. An "edit"
// changes the DOM as the editor would; the result is compared byte for byte, over valid and invalid input.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/markdown-astro.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: `export * from './src/ui/markdownBlocks';
      export * from './src/ui/markdownWrite';
      export * from './src/ui/markdownTables';
      export * from './shared/page/markdownAstro';
      export { editableHTML } from './src/ui/htmlFieldModel';`,
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const md = require(output);
const { document } = new JSDOM('<!doctype html>').window;

const GFM = { extensions: 'gfm' };
const MDX = { extensions: 'gfm', format: 'mdx' };

// The body opened as the editor opens it, changed by `edit`, and written back.
function rewrite(body, options, edit = () => {}) {
  const parsed = md.parseMarkdown(body, options);
  const projection = md.editableHTML(md.markdownHTML(parsed), document);
  assert.equal(projection.restricted, false, 'a body never locks the editor');
  const host = document.createElement('template');
  host.innerHTML = projection.html;
  edit(host.content);
  return md.markdownFromHTML(md.editableHTML(host.innerHTML, document).html, parsed, document);
}

const kinds = (body, options) => md.parseMarkdown(body, options).blocks.map((placed) => placed.block.kind);
const appendTo = (selector) => (content) => content.querySelector(selector).append(' more');

const CORPUS = [
  'See[^1] and www.example.com, https://astro.build/docs_x).\n\n[^1]: The note.\n',
  '[^long-label]: First line\n  lazy line\n\n    Second paragraph.\n',
  '- [ ] open\n- [x] done\n',
  '| a | b |\n|:-|-:|\n| 1 | 2 |\n',
  '| Name  | Value |\n| :---- | ----: |\n| one   |     1 |\n',
  '<figure>\n\n![Alt](./x.png "Title")\n\n<figcaption>A caption &amp; more</figcaption>\n</figure>\n',
  '<figure>\n\n[![Alt](./x.png)](https://example.com)\n\n<figcaption>Linked</figcaption>\n\n</figure>\n',
  '<figure>\n\n![No caption](./x.png)\n\n</figure>\n',
  'Mail me@example.com or visit http://example.com.\r\n\r\nNext.\r\n',
];

const MDX_CORPUS = [
  'import { Image } from \'astro:assets\';\nimport hero from \'../assets/hero.png\';\n\n<Image src={hero} alt="Hero" width={800} layout="constrained" priority />\n',
  "import hero from './hero.png';\n\n<Image\n  src={hero}\n  alt='Single'\n/>\n",
  '<Image src="/images/x.png" alt="Public" width={400} height={300} />\n',
  '<figure>\n\n<Image src={hero} alt="In a figure" />\n\n<figcaption>Caption</figcaption>\n</figure>\n',
];

test('every body opened and not changed writes back byte for byte', () => {
  for (const body of CORPUS) {
    assert.equal(rewrite(body, GFM), body, body);
    assert.equal(rewrite(body, { extensions: 'commonmark' }), body, body);
  }
  for (const body of MDX_CORPUS) {
    assert.equal(rewrite(body, MDX), body, body);
    assert.equal(rewrite(body, GFM), body, body);
  }
});

test('GFM constructs are shown as what they are, not kept as source', () => {
  assert.deepEqual(kinds(CORPUS[0], GFM), ['paragraph', 'note']);
  assert.deepEqual(kinds(CORPUS[5], GFM), ['figure']);
  // An MDX body's import lines are an imports block: managed for the person, shown as one row (richTextMdx.test.js).
  assert.deepEqual(kinds(MDX_CORPUS[0], MDX), ['imports', 'paragraph']);
  const html = md.markdownHTML(md.parseMarkdown(CORPUS[0], GFM));
  assert.match(html, /<sup class="stacki-note-ref" data-stacki-note="1" contenteditable="false">1<\/sup>/);
  assert.match(html, /<a href="http:\/\/www\.example\.com">www\.example\.com<\/a>,/);
  // GFM leaves a closing bracket the link did not open outside it.
  assert.match(html, /<a href="https:\/\/astro\.build\/docs_x">https:\/\/astro\.build\/docs_x<\/a>\)/);
  // CommonMark reads none of them.
  assert.deepEqual(kinds(CORPUS[0], { extensions: 'commonmark' }), ['paragraph', 'kept']);
});

test('an edit beside a footnote and bare links keeps them as written', () => {
  const body = 'See[^1] and www.example.com today.\n\n[^1]: The note.\n';
  assert.equal(rewrite(body, GFM, appendTo('p')), 'See[^1] and www.example.com today. more\n\n[^1]: The note.\n');
  assert.equal(rewrite(body, GFM, appendTo('.stacki-note p')), 'See[^1] and www.example.com today.\n\n[^1]: The note. more\n');
  // A bare link whose text the person changed is a link again, written in full.
  const relabelled = rewrite(body, GFM, (content) => {
    content.querySelector('a').textContent = 'the site';
  });
  assert.equal(relabelled, 'See[^1] and [the site](http://www.example.com) today.\n\n[^1]: The note.\n');
});

test('a note with more paragraphs writes them indented, and a new note is written after its reference', () => {
  assert.equal(rewrite(CORPUS[1], GFM, appendTo('.stacki-note p:last-child')), '[^long-label]: First line lazy line\n\n    Second paragraph. more\n');
  const added = rewrite('Text.\n', GFM, (content) => {
    const sup = document.createElement('sup');
    sup.className = 'stacki-note-ref';
    sup.setAttribute('data-stacki-note', '1');
    sup.setAttribute('contenteditable', 'false');
    sup.textContent = '1';
    content.querySelector('p').append(sup);
    const note = document.createElement('div');
    note.className = 'stacki-note';
    note.setAttribute('data-stacki-note', '1');
    note.innerHTML = '<p>A new note.</p>';
    content.append(note);
  });
  assert.equal(added, 'Text.[^1]\n\n[^1]: A new note.\n');
});

test('a note holding anything but paragraphs is kept as written', () => {
  const body = '[^1]: Note\n\n    ```js\n    code\n    ```\n\nAfter.\n';
  assert.equal(kinds(body, GFM)[0], 'kept');
  assert.equal(rewrite(body, GFM, appendTo('p')), '[^1]: Note\n\n    ```js\n    code\n    ```\n\nAfter. more\n');
});

test('a caption edit rewrites the figure around the image as written', () => {
  assert.equal(
    rewrite(CORPUS[5], GFM, appendTo('figcaption')),
    '<figure>\n\n![Alt](./x.png "Title")\n\n<figcaption>A caption &amp; more more</figcaption>\n</figure>\n',
  );
  // A caption is HTML text: what would open a tag, or a JSX expression in MDX, is escaped.
  const escaped = rewrite(CORPUS[5], MDX, (content) => {
    content.querySelector('figcaption').textContent = 'a <b> {c}';
  });
  assert.equal(escaped, "<figure>\n\n![Alt](./x.png \"Title\")\n\n<figcaption>a &lt;b&gt; {'{'}c{'}'}</figcaption>\n</figure>\n");
  // An image given a caption in the editor becomes a figure.
  const captioned = rewrite('![Alt](./x.png)\n', GFM, (content) => {
    const paragraph = content.querySelector('p');
    const figure = document.createElement('figure');
    figure.append(paragraph.querySelector('img'));
    figure.insertAdjacentHTML('beforeend', '<figcaption>New</figcaption>');
    paragraph.replaceWith(figure);
  });
  assert.equal(captioned, '<figure>\n\n![Alt](./x.png)\n\n<figcaption>New</figcaption>\n</figure>\n');
});

test('a figure the editor cannot model is kept as written beside an edit', () => {
  const bodies = [
    '<figure class="wide">\n\n![a](./x.png)\n\n<figcaption>c</figcaption>\n</figure>\n\nText.\n',
    '<figure>\n\n![a](./x.png) ![b](./y.png)\n\n<figcaption>c</figcaption>\n</figure>\n\nText.\n',
    '<figure>\n\n![a](./x.png)\n\n<figcaption><em>c</em></figcaption>\n</figure>\n\nText.\n',
    '<figure>\n<img src="/x.png" alt="a">\n<figcaption>c</figcaption>\n</figure>\n\nText.\n',
  ];
  for (const body of bodies) {
    assert.notEqual(kinds(body, GFM)[0], 'figure', body);
    assert.equal(rewrite(body, GFM, appendTo('p:last-of-type')), body.replace('Text.', 'Text. more'), body);
  }
});

test('an MDX image keeps its settings and import through an alt text edit', () => {
  const edited = rewrite(MDX_CORPUS[0], MDX, (content) => content.querySelector('img').setAttribute('alt', 'New alt'));
  assert.equal(
    edited,
    'import { Image } from \'astro:assets\';\nimport hero from \'../assets/hero.png\';\n\n<Image src={hero} alt="New alt" width={800} layout="constrained" priority />\n',
  );
  const quoted = rewrite(MDX_CORPUS[2], MDX, (content) => content.querySelector('img').setAttribute('alt', 'Say "hi" & go'));
  assert.equal(quoted, 'import { Image } from \'astro:assets\';\n\n<Image src="/images/x.png" alt="Say &quot;hi&quot; &amp; go" width={400} height={300} />\n');
});

test('an image made optimized imports Astro and its file once, under a free name', () => {
  const body = "import heroImage from './taken.png';\n\n![One](./hero.png)\n\n![Two](./hero.png)\n";
  const optimized = rewrite(body, MDX, (content) => {
    for (const image of content.querySelectorAll('img')) {
      image.setAttribute('data-stacki-astro', md.astroImageData(undefined, [{ name: 'width', value: '{640}' }]));
    }
  });
  assert.equal(
    optimized,
    "import { Image } from 'astro:assets';\nimport heroImage2 from './hero.png';\nimport heroImage from './taken.png';\n\n<Image src={heroImage2} alt=\"One\" width={640} />\n\n<Image src={heroImage2} alt=\"Two\" width={640} />\n",
  );
  // Back to Markdown: the attribute goes, and the image is `![alt](src)` again; imports are left to the person.
  const plain = rewrite(MDX_CORPUS[0], MDX, (content) => content.querySelector('img').removeAttribute('data-stacki-astro'));
  assert.equal(plain, "import { Image } from 'astro:assets';\nimport hero from '../assets/hero.png';\n\n![Hero](../assets/hero.png)\n");
});

test('an imported image address is written as a JavaScript string that reads back as the address', () => {
  // A backslash starts an escape in a JavaScript string: written as it is, `\b` is a backspace character, not the path
  // the image named. A quote in the name must not end the string.
  const cases = [
    ['./a\\b.png', "'./a\\\\b.png'"],
    ["./it's.png", "'./it\\'s.png'"],
  ];
  for (const [address, literal] of cases) {
    const body = `![One](${address})\n`;
    const optimized = rewrite(body, MDX, (content) => {
      content.querySelector('img').setAttribute('data-stacki-astro', md.astroImageData(undefined, []));
    });
    const line = optimized.split('\n').find((each) => each.startsWith('import ') && !each.includes('astro:assets'));
    assert.ok(line !== undefined, optimized);
    const written = line.slice(line.indexOf(' from ') + ' from '.length, -1);
    assert.equal(written, literal, optimized);
    // JavaScript itself reads the literal back: the import names the very file the image showed.
    assert.equal(vm.runInNewContext(written), address, optimized);
    // Read back, the import is the image's own: a later edit reuses it rather than importing the file a second time.
    const again = rewrite(optimized, MDX, (content) => content.querySelector('img').setAttribute('alt', 'Two'));
    assert.equal(again, optimized.replace('alt="One"', 'alt="Two"'), again);
  }
  // A literal whose escapes are more than plain characters is not read as a file path.
  assert.deepEqual([...md.defaultImports(["import a from './a\\n.png';", 'import b from "./it\'s.png";'])], [['b', "./it's.png"]]);
});

test('typed MDX text keeps every < and { as text, a backslash before them included', () => {
  // MDX reads any `<` as a tag and `{` as an expression. A typed backslash is escaped first, so the `<` after it needs
  // its own escape: `\\<` alone reads as an escaped backslash and then a bare `<`, which MDX refuses.
  const cases = [
    ['a \\< b', 'a \\\\\\< b'],
    ['a \\<b', 'a \\\\\\<b'],
    ['x \\{y}', 'x \\\\\\{y}'],
    ['end \\', 'end \\\\'],
    ['plain < text', 'plain \\< text'],
    ['\\\\< two', '\\\\\\\\\\< two'],
  ];
  for (const [typed, expected] of cases) {
    const written = rewrite('Text.\n', MDX, (content) => {
      content.querySelector('p').textContent = typed;
    });
    assert.equal(written, `${expected}\n`, typed);
    // Every `<` and `{` the writer leaves follows an odd run of backslashes: escaped, never bare.
    for (const match of written.matchAll(/(\\*)[<{]/g)) {
      assert.equal(match[1].length % 2, 1, `${typed} -> ${written}`);
    }
  }
});

test('an <Image /> the editor cannot model is kept as written', () => {
  const bodies = [
    '<Image {...props} alt="x" />\n\nText.\n',
    '<Image src={images[0]} alt="x" />\n\nText.\n',
    '<Image src={hero} alt={title} />\n\nText.\n',
    '<Image src={unknown} alt="x" />\n\nText.\n',
    '<Image src="/x.png" alt="x" width={size(1)} />\n\nText.\n',
  ];
  for (const body of bodies) {
    assert.equal(kinds(body, MDX)[0], 'kept', body);
    assert.equal(rewrite(body, MDX, appendTo('p')), body.replace('Text.', 'Text. more'), body);
  }
  // In a Markdown file, `<Image />` is HTML it does not render: always kept.
  assert.equal(kinds(MDX_CORPUS[2], GFM)[0], 'kept');
});

test('the image settings attribute is parsed at the boundary, refusing every other shape', () => {
  const good = md.astroImageData('hero', [{ name: 'priority', value: '' }]);
  assert.deepEqual(md.parseAstroImageData(good), { importName: 'hero', props: [{ name: 'priority', value: '' }] });
  const bad = [
    'not json',
    '[]',
    '{"name":1,"props":[]}',
    '{"name":"x","props":[["src","{a}"]]}',
    '{"name":"x","props":[["alt","\\"a\\""]]}',
    '{"name":"x","props":[["width","{a{b}}"]]}',
    '{"name":"x","props":[["on click","\\"a\\""]]}',
    '{"name":"x","props":[["width"]]}',
  ];
  for (const text of bad) {
    assert.equal(md.parseAstroImageData(text), undefined, text);
  }
  // An image with any number of settings is read (AGENTS.md rule 11): past the old 32.
  const many = md.parseAstroImageData(`{"name":"x","props":${JSON.stringify(Array.from({ length: 100 }, () => ['a', '']))}}`);
  assert.equal(many?.props.length, 100);
  assert.throws(() => md.astroImageData(undefined, [{ name: 'src', value: '{x}' }]), /Assertion failed: astroImageData: src and alt are the image itself/);
});

test('import names are JavaScript names that no import has', () => {
  assert.equal(md.importNameFor('../assets/my-hero shot.webp', new Set()), 'myHeroShotImage');
  assert.equal(md.importNameFor('./2024.png', new Set()), 'image2024Image');
  assert.equal(md.importNameFor('./a.png', new Set(['aImage', 'aImage2'])), 'aImage3');
  assert.equal(md.importedAddress('./a.png'), true);
  assert.equal(md.importedAddress('/a.png'), false);
  assert.equal(md.importedAddress('https://x.dev/a.png'), false);
});

test('a new or lined-up table is written lined up; a ragged one keeps its unchanged rows', () => {
  const made = rewrite('Text.\n', GFM, (content) => {
    content.append(
      document
        .createRange()
        .createContextualFragment(
          '<table><thead><tr><th class="align-left">Name</th><th class="align-center">Mid</th><th class="align-right">Cost</th></tr></thead>' +
            '<tbody><tr><td>Longer name</td><td><strong>b</strong></td><td>1|2</td></tr><tr><td><br></td><td></td><td>日本</td></tr></tbody></table>',
        ),
    );
  });
  assert.equal(
    made,
    'Text.\n\n| Name        |  Mid  | Cost |\n| :---------- | :---: | ---: |\n| Longer name | **b** | 1\\|2 |\n|             |       | 日本 |\n',
  );
  assert.equal(rewrite(CORPUS[4], GFM, appendTo('td')), '| Name     | Value |\n| :------- | ----: |\n| one more |     1 |\n');
  assert.equal(rewrite(CORPUS[3], GFM, appendTo('td')), '| a | b |\n|:-|-:|\n| 1 more | 2 |\n');
  // A column's alignment changed: the delimiter row follows it.
  const centred = rewrite(CORPUS[4], GFM, (content) => {
    for (const cell of content.querySelectorAll('tr > :last-child')) {
      cell.className = 'align-center';
    }
  });
  assert.equal(centred, '| Name | Value |\n| :--- | :---: |\n| one  |   1   |\n');
});

test('the aligned table printer pins its own rules', () => {
  assert.equal(md.isAlignedTable('| a |\n| - |'), true);
  assert.equal(md.isAlignedTable('| a |\n|---|\n| bb |'), false);
  assert.equal(md.isAlignedTable('a | b\n--|--'), false);
  assert.throws(() => md.alignedTable([['a', 'b']], [undefined]), /Assertion failed: alignedTable: every row has a cell per column/);
  assert.throws(() => md.alignedTable([], []), /Assertion failed: alignedTable: a table has a column/);
});

test('a task ticked in the editor flips only its box', () => {
  assert.equal(
    rewrite(CORPUS[2], GFM, (content) => content.querySelector('li').classList.add('done')),
    '- [x] open\n- [x] done\n',
  );
});

test('bare links GFM does not make are left as text', () => {
  for (const text of ['www.', 'http://', 'a@b', 'x www.example.com'.slice(0, 5), 'mid-word.www.example.com']) {
    const html = md.markdownHTML(md.parseMarkdown(`${text}\n`, GFM));
    assert.doesNotMatch(html, /<a /, text);
  }
  assert.deepEqual(md.literalLink('www.example.com.'), { text: 'www.example.com', href: 'http://www.example.com' });
  assert.deepEqual(md.literalLink('me@example.com.'), { text: 'me@example.com', href: 'mailto:me@example.com' });
  assert.equal(md.literalLink('plain'), undefined);
});

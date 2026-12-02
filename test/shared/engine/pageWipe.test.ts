// Goal: the page-wipe guard (shared/engine/pageWipe.ts) names exactly the writes that leave a
// sizeable page all but empty, and nothing else. The case that made it: preview build 26 wrote a
// 74-line home page down to its fence and one import, which is what deleting the page's one root
// node gives once the delete's cleanup drops what nothing reads.
// Method: the real home page's shape (a Layout around everything, consts the markup reads) and the
// exact bytes the wipe left; then the negative space: an empty template, a parse-breaking stub, an
// import-only frontmatter, a huge deletion that still leaves markup (shrinks, allowed), small
// pages, non-page files, a fence that never closes, a BOM and CRLF.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PAGE_WIPE_LIMITS, isGuardedPage, nonBlankLines, pageWipeOf, templateOf } from '#dist/shared/engine/pageWipe.js';

const IMPORTS = Array.from({ length: 13 }, (_, index) => `import Part${index} from "@/components/Part${index}.astro";`).join('\n');
const HOME = [
  '---',
  'import Layout from "@/layouts/BaseLayout.astro";',
  IMPORTS,
  'import { getServices } from "@/utils/content.ts";',
  '',
  'const services = await getServices();',
  '',
  'const species = ["Dogs", "Cats"];',
  '---',
  '',
  '<Layout description="Home">',
  '  <Part0 />',
  '  <Part1 names={species} />',
  '  <Part2 services={services} />',
  '</Layout>',
  '',
].join('\n');
// The bytes preview 26 left on disk, byte for byte.
const WIPED = '---\nimport { getServices } from "@/utils/content.ts";\n\n\n\n\n---\n';
const PAGE = '/site/src/pages/index.astro';

test('the preview-26 wipe is refused: the template emptied', () => {
  const verdict = pageWipeOf(PAGE, HOME, WIPED);
  assert.equal(verdict.tag, 'wiped');
  if (verdict.tag === 'wiped') {
    assert.equal(verdict.cause, 'body-emptied');
    assert.equal(verdict.linesAfter, 3);
    assert.ok(verdict.linesBefore >= PAGE_WIPE_LIMITS.linesMin);
  }
});

test('an empty template, a bare fence, an empty file and an import-only page are wipes', () => {
  for (const after of ['', '\n\n', '---\n---\n', `---\n${IMPORTS}\n---\n`, '---\nimport X from "x";\n---\n']) {
    assert.equal(pageWipeOf(PAGE, HOME, after).tag, 'wiped', JSON.stringify(after.slice(0, 40)));
  }
});

test('a stub that leaves a little markup is a wipe by lines; one that keeps a real page is not', () => {
  const stub = pageWipeOf(PAGE, HOME, '<p>x</p>\n');
  assert.equal(stub.tag, 'wiped');
  if (stub.tag === 'wiped') {
    assert.equal(stub.cause, 'lines-lost');
  }
  // A large delete that leaves the layout and its imports: allowed, but most of the page went.
  const emptiedLayout = '---\nimport Layout from "@/layouts/BaseLayout.astro";\n---\n\n<Layout description="Home">\n</Layout>\n';
  assert.equal(pageWipeOf(PAGE, HOME, emptiedLayout).tag, 'shrinks');
  // An ordinary edit keeps the page.
  assert.equal(pageWipeOf(PAGE, HOME, HOME.replace('<Part0 />', '<Part0 />\n  <Part3 />')).tag, 'kept');
  assert.equal(pageWipeOf(PAGE, HOME, HOME.replace('  <Part0 />\n', '')).tag, 'kept');
});

test('small pages, non-page files and a page that had no template are left alone', () => {
  const small = '---\nimport A from "./A.astro";\n---\n<A />\n';
  assert.deepEqual(pageWipeOf(PAGE, small, ''), { tag: 'kept' });
  assert.deepEqual(pageWipeOf('/site/src/styles/global.css', HOME, ''), { tag: 'kept' });
  assert.deepEqual(pageWipeOf('/site/src/data/faq.json', HOME, '{}'), { tag: 'kept' });
  const codeOnly = `---\n${IMPORTS}\nconst a = 1;\n---\n`;
  assert.equal(pageWipeOf(PAGE, codeOnly, '---\n---\n').tag, 'wiped', 'losing nearly every line is still a wipe');
  assert.equal(pageWipeOf(PAGE, codeOnly, `---\n${IMPORTS}\n---\n`).tag, 'kept', 'a page with no template cannot lose it');
});

test('Markdown pages are guarded too; the formats are named', () => {
  const markdown = `---\ntitle: Hello\n---\n${Array.from({ length: 14 }, (_, index) => `Paragraph ${index}.`).join('\n\n')}\n`;
  assert.equal(pageWipeOf('/site/src/pages/post.md', markdown, '---\ntitle: Hello\n---\n').tag, 'wiped');
  assert.equal(pageWipeOf('/site/src/pages/post.mdx', markdown, '---\ntitle: Hello\n---\n').tag, 'wiped');
  assert.ok(isGuardedPage('/a/B.ASTRO'));
  assert.ok(!isGuardedPage('/a/b.astro.bak'));
});

test('the template reader: BOM, CRLF, an unclosed fence, no fence', () => {
  assert.equal(templateOf('﻿---\r\nconst a = 1;\r\n---\r\n<p>x</p>\r\n'), '\r\n<p>x</p>\r\n');
  assert.equal(templateOf('---\nconst a = 1;\n'), '', 'a fence that never closes leaves no template');
  assert.equal(templateOf('<p>x</p>'), '<p>x</p>');
  assert.equal(templateOf('---\n---\n<p>x</p>'), '\n<p>x</p>');
  assert.equal(nonBlankLines('a\n\n  \n\tb\n'), 2);
  assert.equal(nonBlankLines(''), 0);
  assert.throws(() => pageWipeOf('', HOME, WIPED), /Assertion failed: pageWipeOf: a write names its file/);
});

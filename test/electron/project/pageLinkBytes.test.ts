// Goal: a page rename and a homepage swap change links and nothing else. A file with no
// matching link comes back byte for byte, and a file with one changes only that link.
// Method: realistic sources that have broken a text-level rewrite before: inline scripts
// with regexes that escape slashes, apostrophes in prose, Windows line endings, unquoted
// attributes holding expressions, and script assignments that look like attributes. Both
// rewriters run over each source, in the page that moves and in a file that does not.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePageRename } from '#dist/shared/properties/pageRename.js';
import { renamePageImports, renamePageLinks } from '#dist/electron/project/pageRenameLinks.js';
import { swapPageLinks } from '#dist/electron/project/pageSwapLinks.js';

const lines = (...parts: readonly string[]): string => parts.join('\n');

const UNLINKED: Readonly<Record<string, string>> = {
  'prose apostrophes around a regex': lines("<p>Don't stop</p>", '<script is:inline>const re = /a\\/b/;</script>', "<p>It's <b>here</b></p>", ''),
  'a string with an escaped slash': "const s = 'a\\/b/c';\n",
  'an escaped backslash before a slash': "const s = 'x\\\\/y';\n",
  'a JSON string mixing both slashes': '{"pattern":"^\\/docs/[a-z]+$"}\n',
  'a template literal with markup': 'const html = `<p>\n  a\\/b </p>`;\n',
  'expressions in unquoted attributes': '<a href={link}>x</a>\n<img src={hero.src} alt="">\n<form action={target}></form>\n',
  'script assignments that look like attributes': '<script>\n  location.href=next;\n  image.src=url;\n  form.action=target;\n</script>\n',
  'a template hole in a quoted attribute': 'const row = `<a href="${base}/x">x</a>`;\n',
  'a call on an indexed function': 'const run = () => handlers[key](about) + handlers[key](other);\n',
  'variables named like pages': '<script>\n  if (a) { link.href=about; }\n</script>\n',
  'keyed values that are not links': "const tween = { to: 'top', path: 'blog' };\n",
  'relative asset paths': '![Photo](./photo.png)\n<img src="../assets/logo.svg">\n<video src=./clip.mp4></video>\n',
};

const CONTEXTS = [
  { change: parsePageRename({ kind: 'page', from: 'about.astro', to: 'team.astro' }), file: 'src/pages/index.astro' },
  { change: parsePageRename({ kind: 'page', from: 'about/team.astro', to: 'team.astro' }), file: 'src/pages/about/team.astro' },
] as const;

const ROUTES = { other: '/about', base: '', trailing: 'as-written' as const, origins: [] };
const OWNERS = [undefined, { before: '/about', after: '/' }] as const;

for (const [name, source] of Object.entries(UNLINKED)) {
  for (const [label, text] of [
    ['LF', source],
    ['CRLF', source.replace(/\n/g, '\r\n')],
  ] as const) {
    test(`rename leaves a file with no link byte for byte: ${name} (${label})`, () => {
      for (const context of CONTEXTS) {
        assert.equal(renamePageLinks(text, { ...context, origins: [] }), text, context.file);
      }
    });

    test(`homepage swap leaves a file with no link byte for byte: ${name} (${label})`, () => {
      for (const owner of OWNERS) {
        const swapped = swapPageLinks(text, { routes: ROUTES, file: 'src/pages/about.astro', owner });
        assert.equal(swapped.text, text);
        assert.equal(swapped.links, 0);
      }
    });
  }
}

const PAGE = lines(
  '---',
  'const slashes = /\\/+$/;',
  "const plain = 'a\\/b/c';",
  '---',
  "<p>Don't stop</p>",
  "<script is:inline>const re = /a\\/b/; const to = '/about';</script>",
  '<p>It\'s <a href="/about">here</a>, isn\'t it? <a href=/about>Bare</a></p>',
  "<script>fetch('\\/about').then(() => {});</script>",
  '<p>Done</p>',
  '',
);

for (const [label, source] of [
  ['LF', PAGE],
  ['CRLF', PAGE.replace(/\n/g, '\r\n')],
] as const) {
  const expected = source
    .replace("const to = '/about'", "const to = '/company'")
    .replace('href="/about"', 'href="/company"')
    .replace('href=/about>', 'href=/company>')
    .replace("fetch('\\/about')", "fetch('\\/company')");

  test(`rename changes only the links of a realistic page (${label})`, () => {
    const change = parsePageRename({ kind: 'page', from: 'about.astro', to: 'company.astro' });
    assert.equal(renamePageLinks(source, { change, origins: [], file: 'src/pages/index.astro' }), expected);
  });

  test(`homepage swap changes only the links of a realistic page (${label})`, () => {
    const swapped = swapPageLinks(source, { routes: ROUTES, file: 'src/components/Nav.astro', owner: undefined });
    const home = source
      .replace("const to = '/about'", "const to = '/'")
      .replace('href="/about"', 'href="/"')
      .replace('href=/about>', 'href=/>')
      .replace("fetch('\\/about')", "fetch('\\/')");
    assert.equal(swapped.text, home);
    assert.equal(swapped.links, 4);
  });
}

test('relative links in unquoted attributes of a moving page are still rebased', () => {
  assert.equal(renamePageLinks('<a class="x" href=other>Other</a>', { ...CONTEXTS[1], origins: [] }), '<a class="x" href=/about/other>Other</a>');
  const swapped = swapPageLinks('<a href=team>Team</a>', {
    routes: ROUTES,
    file: 'src/pages/index.astro',
    owner: { before: '/', after: '/about' },
  });
  assert.equal(swapped.text, '<a href=/team>Team</a>');
});

test('relative Markdown destinations of a moving page are still rebased', () => {
  const context = { change: parsePageRename({ kind: 'page', from: 'about/team.md', to: 'team.md' }), file: 'src/pages/about/team.md', origins: [] };
  assert.equal(renamePageLinks('[Other](other)\r\n', context), '[Other](/about/other)\r\n');
});

test('a module that stays beside its moved importer keeps its spelling', () => {
  const source = "import a from '../components/./Card.astro';\n";
  const moved = new Map([['src/pages/about.astro', 'src/pages/team.astro']]);
  assert.equal(renamePageImports(source, 'src/pages/about.astro', moved), source);
});

// Code scanning: a rewritten link literal escaped its slashes but not its backslashes. The body is now read whole and
// written back with every backslash escaped, and a literal with escapes beyond one character is left as written.
test('a link literal keeps its backslashes and its escape style through a rewrite', () => {
  const change = parsePageRename({ kind: 'page', from: 'about.astro', to: 'company.astro' });
  const context = { change, origins: [], file: 'src/pages/index.astro' };
  assert.equal(renamePageLinks("const a = '\\/about?path=a\\\\b';\n", context), "const a = '\\/company?path=a\\\\b';\n");
  assert.equal(renamePageLinks("const a = '\\u002Fabout';\n", context), "const a = '\\u002Fabout';\n");
  const swapped = swapPageLinks("const a = '\\/about?path=a\\\\b';\n", { routes: ROUTES, file: 'src/components/Nav.astro', owner: undefined });
  assert.equal(swapped.text, "const a = '\\/?path=a\\\\b';\n");
});

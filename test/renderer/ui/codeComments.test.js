// Ctrl+/ and Ctrl+Shift+/ in the code editors (src/ui/codeComments/): the comment written is the one the place takes,
// a second press takes it away, and a person's own key replaces the default.
//
// Method: a real CodeMirror editor in jsdom with the app's own grammars, driven by key presses as Windows sends them.
// `|` in a text marks the cursor, and two of them the selection. Every Astro form asserted here was also compiled with
// @astrojs/compiler: `<!-- -->` and `/* */` between attributes would become attributes, `{/* */}` does not.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources');

const output = repoPath('node_modules/.stacki-test/code-comments.cjs');
esbuild.buildSync({
  stdin: {
    contents: [
      "export { commentKeys } from './src/ui/codeComments/commentKeys';",
      "export { commentSyntax, expressionCommentSyntax } from './src/ui/codeComments/commentSyntax';",
      "export { astroPlaces, jsxPlaces, placeAt } from './src/ui/codeComments/codePlaces';",
      "export { codeEditorLanguage } from './src/ui/CodeEditor';",
      "export { editorLanguageFor } from './src/features/files/fileLanguage';",
      "export { basicSetup, EditorView } from 'codemirror';",
      "export { EditorState } from '@codemirror/state';",
    ].join('\n'),
    resolveDir: repoPath('.'),
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  loader: { '.css': 'empty', '.svg': 'empty' },
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  logLevel: 'silent',
});
const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/', pretendToBeVisual: true });
global.window = dom.window;
for (const name of ['document', 'navigator', 'HTMLElement', 'Element', 'Node', 'localStorage', 'KeyboardEvent', 'MutationObserver', 'DOMRect']) {
  Object.defineProperty(global, name, { value: dom.window[name], configurable: true, writable: true });
}
global.requestAnimationFrame = (callback) => setTimeout(callback, 0);
global.cancelAnimationFrame = clearTimeout;
dom.window.Range.prototype.getClientRects = () => [];
const app = require(output);

const LINE = { key: '/', code: 'Slash', keyCode: 191, ctrlKey: true };
const BLOCK = { key: '?', code: 'Slash', keyCode: 191, ctrlKey: true, shiftKey: true };

function open(marked, syntax) {
  const from = marked.indexOf('|');
  const text = marked.replaceAll('|', '');
  const last = marked.lastIndexOf('|');
  const head = last === from ? from : last - 1;
  return new app.EditorView({
    parent: document.body,
    state: app.EditorState.create({ doc: text, selection: { anchor: from, head }, extensions: [app.basicSetup, ...syntax, app.commentKeys()] }),
  });
}
// Returns whether the editor answered the key.
const press = (view, init) => !view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }));
const fileSyntax = (name) => {
  const language = app.editorLanguageFor(name);
  return [app.codeEditorLanguage(language), app.commentSyntax(language, name)];
};
function after(name, marked, key) {
  const view = open(marked, fileSyntax(name));
  press(view, key);
  const text = view.state.doc.toString();
  view.destroy();
  return text;
}

beforeEach(() => localStorage.clear());

test('each kind of file gets its own line comment, and a second press takes it away', () => {
  for (const [name, before, commented] of [
    ['a.css', '  color: r|ed;', '  /* color: red; */'],
    ['a.scss', '  color: r|ed;', '  // color: red;'],
    ['a.ts', '  const a| = 1;', '  // const a = 1;'],
    ['tsconfig.json', '  "strict"|: true', '  // "strict": true'],
    ['a.html', '  <p>a|</p>', '  <!-- <p>a</p> -->'],
    ['a.md', 'So|me words', '<!-- Some words -->'],
    ['a.mdx', 'So|me words', '{/* Some words */}'],
    ['a.yml', 'on: pu|sh', '# on: push'],
    ['a.toml', 'a = |1', '# a = 1'],
    ['.env.local', 'KEY|=1', '# KEY=1'],
  ]) {
    const view = open(before, fileSyntax(name));
    assert.ok(press(view, LINE), `${name} answers Ctrl+/`);
    assert.equal(view.state.doc.toString(), commented, name);
    press(view, LINE);
    assert.equal(view.state.doc.toString(), before.replace('|', ''), `${name}: the second press undoes it`);
    view.destroy();
  }
});

test('a file whose format has no comments is left alone', () => {
  for (const name of ['package.json', 'notes.txt']) {
    for (const key of [LINE, BLOCK]) {
      assert.equal(after(name, '"name|": "a"', key), '"name": "a"', name);
    }
  }
});

test('the block comment goes around the selection, and off again', () => {
  const view = open('.a { |color: red;| width: 1px; }', fileSyntax('a.css'));
  press(view, BLOCK);
  assert.equal(view.state.doc.toString(), '.a { /* color: red; */ width: 1px; }');
  press(view, BLOCK);
  assert.equal(view.state.doc.toString(), '.a { color: red; width: 1px; }');
  view.destroy();
  assert.equal(after('a.astro', '<p>|a <b>c</b>|</p>', BLOCK), '<p><!-- a <b>c</b> --></p>');
  assert.equal(after('a.yml', 'a: |1|', BLOCK), '# a: 1', 'YAML has only a line comment');
});

test('several selected CSS lines become one comment', () => {
  assert.equal(after('a.css', '|@media (width < 30rem) {\n  .a { color: red; }\n}|\n', LINE), '/* @media (width < 30rem) {\n  .a { color: red; }\n} */\n');
});

const PAGE = [
  '---',
  "import A from './A.astro';",
  "const html = '<style>'; // <b>",
  'const small = items.filter((a) => a < 3 && /[/{]/.test(a));',
  '---',
  '<ul class="list">',
  '  {items.map((item) => {',
  '    const { a } = item;',
  '    return (',
  '      <li',
  '        class="row"',
  '        data-a={`x${a}`}>',
  '        <br>',
  '        {a < 3 ? <b>{a}</b> : "}"}',
  '        <span>end</span>',
  '      </li>',
  '    );',
  '  })}',
  '  <A />',
  '</ul>',
  '<script type="application/ld+json">',
  '  { "a": 1 }',
  '</script>',
  '<script>',
  '  if (a < b) {}',
  '</script>',
  '<style>',
  '  .a { color: red; }',
  '</style>',
  '<p>last</p>',
];

test('an Astro file: the comment follows the language at the line', () => {
  const commentedLine = (needle) => {
    const index = PAGE.findIndex((line) => line.includes(needle));
    assert.ok(index >= 0, needle);
    const lines = PAGE.map((line, at) => (at === index ? `${line}|` : line));
    return after('a.astro', lines.join('\n'), LINE).split('\n')[index].trim();
  };
  const html = (text) => `<!-- ${text} -->`;
  assert.equal(commentedLine('import A'), "// import A from './A.astro';");
  assert.match(commentedLine('const small'), /^\/\/ const small/);
  assert.equal(commentedLine('<ul'), html('<ul class="list">'));
  assert.equal(commentedLine('const { a }'), '// const { a } = item;');
  assert.equal(commentedLine('class="row"'), '{/* class="row" */}');
  assert.equal(commentedLine('<br>'), html('<br>'));
  assert.equal(commentedLine('a < 3 ? <b>'), html('{a < 3 ? <b>{a}</b> : "}"}'));
  assert.equal(commentedLine('<span>'), html('<span>end</span>'));
  assert.equal(commentedLine('    );'), '// );');
  assert.equal(commentedLine('<A />'), html('<A />'));
  assert.equal(commentedLine('"a": 1'), '{ "a": 1 }', 'JSON takes no comment');
  assert.equal(commentedLine('if (a < b)'), '// if (a < b) {}');
  assert.equal(commentedLine('.a { color'), '/* .a { color: red; } */', 'a style tag never gets //');
  assert.equal(commentedLine('last'), html('<p>last</p>'));
});

test('an element that starts inside an expression is markup in Astro and JavaScript in JSX', () => {
  const lines = (at) => ['{show && (', '  <b>one</b>', ')}'].map((line, index) => (index === at ? `${line}|` : line)).join('\n');
  assert.equal(after('a.astro', lines(1), LINE), '{show && (\n  <!-- <b>one</b> -->\n)}');
  assert.equal(after('a.tsx', 'return (\n  <p>\n    <b>one</b>|\n  </p>\n);', LINE), 'return (\n  <p>\n    {/* <b>one</b> */}\n  </p>\n);');
  assert.equal(after('a.tsx', 'const a = (\n  <p>one</p>|\n);', LINE), 'const a = (\n  // <p>one</p>\n);');
});

test('unfinished code never stops the reader, whatever it is cut at', () => {
  const text = PAGE.join('\n');
  for (let length = 0; length <= text.length; length += 1) {
    const cut = text.slice(0, length);
    for (const spans of [app.astroPlaces(cut), app.jsxPlaces(cut)]) {
      assert.equal(spans[0].from, 0);
      assert.ok(app.placeAt(spans, length) !== undefined);
    }
  }
});

test('an expression field uses only a closed comment', () => {
  const view = open('a + b|', [app.codeEditorLanguage('typescript'), app.expressionCommentSyntax()]);
  press(view, LINE);
  assert.equal(view.state.doc.toString(), '/* a + b */', '// would swallow the brace that closes the expression');
  view.destroy();
});

test('a person’s own key comments, and the default no longer does', () => {
  localStorage.setItem('stacki.shortcuts', JSON.stringify({ 'code.commentLine': 'Mod+Shift+K', 'code.commentBlock': 'Mod+Slash' }));
  assert.equal(after('a.ts', 'a|', { key: 'K', code: 'KeyK', keyCode: 75, ctrlKey: true, shiftKey: true }), '// a');
  assert.equal(after('a.ts', '|a|', LINE), '/* a */', 'Ctrl+/ is the block comment now');
  assert.equal(after('a.ts', '|a|', BLOCK), 'a', 'its old key does nothing');
  localStorage.setItem('stacki.shortcuts', JSON.stringify({ 'code.commentLine': 'Mod+Shift+K' }));
  assert.equal(after('a.ts', 'a|', LINE), 'a', 'CodeMirror’s own Ctrl+/ is off too');
});

test('a keyboard that types / with Shift+7 comments with it, and its zoom-out key does not', () => {
  assert.equal(after('a.ts', 'a|', { key: '/', code: 'Digit7', keyCode: 55, ctrlKey: true, shiftKey: true }), '// a');
  assert.equal(after('a.ts', 'a|', { key: '-', code: 'Slash', keyCode: 189, ctrlKey: true }), 'a');
});

// Goal: a variable chip and a prop chip hand back exactly the text they were
// drawn from. A chip keeps the text it stands for in an attribute, and a quote
// in that text (`var(--font, "Inter")`, `post.data["campus-name"]`) must not end
// the attribute early. A field that is focused and left without an edit must
// then offer the file nothing new.
//
// Method: draw each value the way the app draws it, in jsdom, and read it back
// through the fields' own readers. Both fields are also mounted with React: the
// style field's blur must commit the value it opened on, character for
// character, and the prop field must report no change until something is typed,
// and the whole value when it is. The values mix both quotes, `<`, `>`, `&` and
// text that already looks like an entity. Each chip is checked for the exact set
// of attributes it should carry and no others, and a second paint of the same
// text must leave the field's nodes alone.

const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { repoPath } = require('../../helpers/sources.js');

let checked = 0;
const same = (actual, expected, what) => {
  checked++;
  assert.deepEqual(actual, expected, what);
};

const VARIABLES = [
  'var(--font, "Inter")',
  "var(--font, 'Inter')",
  'var(--font, "Helvetica Neue", sans-serif)',
  `var(--quote, "it's <here> & there")`,
  'var(--mark, "&quot; &amp; &lt;")',
  'var(--space-1)',
];

const PATHS = ['post.data["campus-name"]', 'post.data["it\'s <new> & old"]', 'post.data["a \\"quoted\\" key"].title', 'post.data["&quot;"]', 'post.data.title'];

(async () => {
  const esbuild = require('esbuild');
  const buildDirectory = repoPath('node_modules/.stacki-test');
  fs.mkdirSync(buildDirectory, { recursive: true });
  const out = path.join(buildDirectory, 'chip-quoting.bundle.js');
  await esbuild.build({
    stdin: {
      contents:
        "export { TokenField, buildTokenHtml, serializeTokens, tokenChipHtml, chipsOf, fieldText, paint } from './src/features/style/TokenField';\n" +
        "export { default as BindInput } from './src/features/props/BindInput';\n" +
        "export { partsFromValue, valueFromParts } from './src/editor/bindings';\n",
      resolveDir: repoPath('.'),
      loader: 'ts',
    },
    outfile: out,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react-dom/server', 'react/jsx-runtime'],
    loader: { '.css': 'empty' },
    logLevel: 'silent',
  });

  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<!doctype html><div id="scratch"></div><div id="root"></div>', { pretendToBeVisual: true });
  global.window = dom.window;
  global.document = dom.window.document;
  global.Node = dom.window.Node;
  global.HTMLElement = dom.window.HTMLElement;
  global.InputEvent = dom.window.InputEvent;
  global.MutationObserver = dom.window.MutationObserver;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const app = require(out);
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { act } = React;

  const scratch = document.getElementById('scratch');
  const attributeNames = (element) => element.getAttributeNames().sort();

  // --- the variable chip's own markup, which the code editor draws too ----------
  for (const text of VARIABLES) {
    scratch.innerHTML = app.tokenChipHtml({ text, name: 'font', type: 'FontFamily' });
    same(scratch.children.length, 1, `one element for ${text}`);
    same(scratch.firstElementChild.dataset.binding, text, 'the chip holds its reference whole');
    same(attributeNames(scratch.firstElementChild), ['class', 'contenteditable', 'data-binding', 'data-chip'], `no other attributes for ${text}`);

    for (const value of [text, `calc(${text} + 1px)`, `${text} ${text}`]) {
      const chips = [...value.matchAll(/var\([^)]*\)/g)].map((match) => ({ text: match[0], name: 'font', type: 'Size' }));
      for (const code of [false, true]) {
        scratch.innerHTML = app.buildTokenHtml(value, chips, code);
        same(app.serializeTokens(scratch, text, text), value, `round trip (code: ${code}) of ${value}`);
      }
      // A repaint reads the chips back out of the field and draws them again.
      app.paint(scratch, app.fieldText(scratch), undefined, app.chipsOf(scratch));
      same(app.serializeTokens(scratch, text, text), value, `round trip after a repaint of ${value}`);
      // The test's DOM (jsdom) writes `<` bare inside an attribute where Chromium escapes it, so
      // only values without one can compare equal here.
      if (!value.includes('<')) {
        const painted = scratch.firstChild;
        app.paint(scratch, app.fieldText(scratch), undefined, app.chipsOf(scratch));
        same(scratch.firstChild === painted, true, `an unchanged field is not repainted: ${value}`);
      }
    }
  }

  // --- the style field: focus, then leave --------------------------------------
  const root = createRoot(document.getElementById('root'));
  for (const text of VARIABLES) {
    for (const value of [text, `1px solid ${text}`]) {
      for (const code of [false, true]) {
        const committed = [];
        const editorRef = { current: undefined };
        const chips = [{ text, name: 'font', type: 'Size' }];
        await act(async () => {
          root.render(
            React.createElement(app.TokenField, {
              key: `${value}|${code}`,
              value,
              chips,
              code,
              chipBare: text,
              chipVar: text,
              className: 'field',
              ariaLabel: 'field',
              editorRef,
              onFocusField: () => {},
              onCommit: (next) => committed.push(next),
              onChipClick: () => {},
              chipOf: (reference) => ({ text: reference, name: 'font', type: 'Size' }),
              lineBreaks: 'join',
            }),
          );
        });
        await act(async () => editorRef.current.focus());
        await act(async () => editorRef.current.blur());
        same(committed, [value], `focus and leave keeps ${value} (code: ${code})`);
      }
    }
  }

  // --- the prop field -------------------------------------------------------------
  const values = [
    ...PATHS.map((expression) => ({ type: 'expr', value: expression })),
    ...PATHS.map((expression) => ({ type: 'expr', value: `\`Posted \${${expression}} today\`` })),
    { type: 'string', value: `He said "it's <b> & &quot;"` },
  ];
  for (const value of values) {
    const parts = app.partsFromValue(value);
    assert.ok(parts, `the field can hold ${value.value}`);
    const reported = [];
    await act(async () => {
      root.render(React.createElement(app.BindInput, { key: value.value, parts, onChange: (next) => reported.push(next) }));
    });
    const field = document.querySelector('.bind-input');
    await act(async () => field.focus());
    await act(async () => field.blur());
    same(reported, [], `focus and leave reports nothing for ${value.value}`);
    for (const chip of field.querySelectorAll('.expr-chip')) {
      same(attributeNames(chip), ['class', 'contenteditable', 'data-expr'], `no other attributes for ${value.value}`);
      same(chip.getAttribute('data-expr'), chip.textContent, 'the chip writes what it shows');
    }
    // Any edit reads the whole field back, so it must give the parts it was given.
    await act(async () => {
      field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    same(reported, [parts], `an edit reads back the parts of ${value.value}`);
    same(app.valueFromParts(reported[0]), value, `and writes ${value.value} as it was`);
  }

  // A chip reached through `?` keeps the whole path it stands for.
  const chained = [{ expr: 'post["a-b"]' }, { text: '?' }, { expr: '.data["campus-name"]' }];
  await act(async () => {
    root.render(React.createElement(app.BindInput, { key: 'chained', parts: chained }));
  });
  const tail = document.querySelector('.expr-chip[data-full]');
  same(tail?.getAttribute('data-full'), 'post["a-b"].data["campus-name"]', 'the full path is kept whole');
  same(attributeNames(tail), ['class', 'contenteditable', 'data-expr', 'data-full'], 'and nothing else is added');

  await act(async () => root.unmount());
  console.log(`chip-quoting: ${checked} passed`);
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});

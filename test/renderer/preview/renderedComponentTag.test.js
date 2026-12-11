// Goal: a component a block renderer picks at run time (`<Component {...props} />` from CMS data, drawn through
// `<Block>` and `Astro.self`) is named on the canvas with its own open button, while a component written in the source
// is not offered twice. And the canvas hears a click before the page can: a site's own editing overlay that takes
// clicks for itself must not keep them from the editor.
// Method: run the real walk over sources shaped like such a renderer, with the component roots a click there reports,
// outermost first; render the real overlays to static markup with the answer; and install the real pointer listeners
// into a stand-in window that has no document yet, as the preload does before any page script runs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/rendered-component-tag.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents:
      `export { PreviewOverlays } from './src/features/preview/PreviewOverlays';` +
      `export { runtimePick } from './src/features/dynamicBlocks/dynamicCopies';` +
      `export { installCanvasPointer } from './electron/preload/frameTargets';`,
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime', 'electron'],
  logLevel: 'silent',
});
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
// The frame's modules read the address of the page they run in as they load.
globalThis.location = { hash: '' };
const { PreviewOverlays, runtimePick, installCanvasPointer } = require(output);

const PAGE = 'import Block from "@/sanity/Block.astro";\nimport Card from "@/components/Card.astro";\n';
const SOURCES = {
  'src/sanity/Block.astro': 'import { definitions } from "./blocks.ts";\n',
  'src/components/Section.astro': '',
  'src/components/Heading.astro': 'import Mark from "./Mark.astro";\n',
  'src/components/Mark.astro': '',
  'src/components/Card.astro': 'import Button from "./Button.astro";\n',
  'src/components/Button.astro': '',
};
const root = (file, occurrence = 0) => ({ path: `${file}|0`, occurrence });
const BLOCK = root('src/sanity/Block.astro');
const SECTION = root('src/components/Section.astro');
const HEADING = root('src/components/Heading.astro', 1);
const MARK = root('src/components/Mark.astro');

function pick(tag, roots, file = 'src/pages/index.astro', source = PAGE) {
  return runtimePick({ file, source, tag, roots, sourceOf: async (name) => SOURCES[name] });
}

test('a click on data-picked markup names the innermost picked component, through the renderer', async () => {
  const found = await pick('Block', [BLOCK, SECTION, { ...BLOCK, occurrence: 1 }, HEADING]);
  assert.equal(found.host.name, 'Block');
  assert.equal(found.target.name, 'Heading');
  assert.equal(found.target.file, 'src/components/Heading.astro');
  assert.equal(found.target.occurrence, 1);
});

test("a picked component's own imported parts are its markup, not another pick", async () => {
  const found = await pick('Block', [BLOCK, HEADING, MARK]);
  assert.equal(found.target.name, 'Heading');
});

test('inside the renderer, its dynamic tag and its loop offer what they draw', async () => {
  for (const tag of ['Component', undefined]) {
    const found = await pick(tag, [BLOCK, HEADING], 'src/sanity/Block.astro', SOURCES['src/sanity/Block.astro']);
    assert.equal(found.host, undefined);
    assert.equal(found.target.name, 'Heading');
  }
});

test('components written in the source are not offered', async () => {
  assert.equal(await pick('Card', [root('src/components/Card.astro'), root('src/components/Button.astro')]), undefined);
  assert.equal(await pick('Card', [root('src/components/Card.astro')]), undefined);
  // The roots do not start with the selected component: nothing is guessed.
  assert.equal(await pick('Card', [HEADING]), undefined);
  assert.equal(await pick('Block', []), undefined);
});

function draw(selected) {
  return renderToStaticMarkup(
    React.createElement(PreviewOverlays, {
      rects: {
        '0.0': [{ x: 0, y: 40, w: 600, h: 400 }],
        [HEADING.path]: [
          { x: 0, y: 40, w: 100, h: 20 },
          { x: 40, y: 120, w: 300, h: 60 },
        ],
      },
      spacing: {},
      scale: 1,
      selPath: selected,
      selOcc: 0,
      hoverPath: undefined,
      hoverOcc: 0,
      focusPath: undefined,
      focusWhole: false,
      overlayInfo: () => ({
        label: 'Block',
        kind: 'component',
        tag: undefined,
        astroAsset: false,
        dynamicTag: false,
        nodeKind: 'component',
        childCount: 0,
        isLayout: false,
        bound: false,
      }),
      onOpenComponent: () => {},
      rendered: { hostPath: '0.0', path: HEADING.path, occurrence: 1, label: 'Heading', onOpen: () => {} },
    }),
  );
}

test('the picked component is tagged with an open button beside the selection, only while that is selected', () => {
  const markup = draw('0.0');
  assert.match(markup, /node-outline sel component rendered/);
  assert.match(markup, /aria-label="[^"]*Heading[^"]*"/);
  assert.equal(markup.match(/<button/g).length, 2, 'the selection and the picked component each open');
  assert.doesNotMatch(draw('0.1'), /rendered/);
});

test('the canvas listens on the window before the document exists, and only once', () => {
  const heard = [];
  globalThis.window = { addEventListener: (type, _listener, capture) => heard.push([type, capture]) };
  try {
    installCanvasPointer();
    installCanvasPointer();
  } finally {
    delete globalThis.window;
  }
  assert.deepEqual(heard, [
    ['mousemove', true],
    ['dblclick', true],
    ['click', true],
    ['contextmenu', true],
  ]);
});

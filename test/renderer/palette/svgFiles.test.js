// Goal: the rules for offering a project's SVG files as components hold at their edges: which Astro versions turn an
// import into a component, which files a page can import, and which name an import gets. The page parser and the
// Settings fields agree with them: an imported SVG is Astro's component, with the attributes an icon is styled by.
//
// Methodology: the pure modules are called directly, and the real page parser reads small pages. Every written name is
// checked against the shape Astro reads as a component, so a new edge case fails even where its exact name is not pinned.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRendererModule = require('../../helpers/rendererModule');
const { importableSvgFiles, svgComponentName, svgFilesAreComponents } = loadRendererModule('src/features/palette/svgFiles.ts');
const { astroAsset } = loadRendererModule('src/features/palette/astroAssets.ts');
const { insertTargetFor } = loadRendererModule('src/editor/insertTarget.ts');
const { parsePage } = require('#dist/electron/parse/astroParser.js');

test('only Astro 5.7 and later makes components of SVG files; a version nobody can read says no', () => {
  for (const version of ['5.7.0', '5.18.2', '6.0.0', '7.3.8', '6.0.0-beta.1']) {
    assert.equal(svgFilesAreComponents(version), true, version);
  }
  for (const version of ['4.16.0', '5.0.0', '5.6.2', '', 'latest', undefined, 7]) {
    assert.equal(svgFilesAreComponents(version), false, String(version));
  }
});

test('only what a page can import as a component is listed, in the order given', () => {
  const paths = ['src/z.svg', 'public/a.svg', 'src/a.SVG', 'src/icons/a.svg', 'src/a.svg.ts', 'src/odd#1.svg', 'src/odd?.svg', 'other/src/a.svg'];
  assert.deepEqual(importableSvgFiles(paths), ['src/z.svg', 'src/icons/a.svg']);
});

test('every file name gives a free name Astro reads as a component', () => {
  const taken = new Set(['Logo', 'Card', 'CardSvg', 'CardSvg2']);
  const cases = [
    ['arrow-left.svg', 'ArrowLeft'],
    ['404.svg', 'Svg404'],
    ['logo.svg', 'LogoSvg'],
    ['card.svg', 'CardSvg3'],
    ['date.svg', 'DateSvg'],
    ['fragment.svg', 'FragmentSvg'],
    ['Icon Name (2).svg', 'IconName2'],
    ['café.svg', 'Cafe'],
    ['矢印.svg', 'Svg'],
    ['-.svg', 'Svg'],
    ['icon.min.svg', 'IconMin'],
  ];
  for (const [file, name] of cases) {
    assert.equal(svgComponentName(`src/icons/${file}`, taken), name, file);
    assert.match(name, /^[A-Z][A-Za-z0-9]*$/);
    assert.ok(!taken.has(name), name);
  }
  assert.ok(svgComponentName(`src/${'a'.repeat(400)}.svg`, taken).length <= 64, 'a long file name stays a readable tag');
});

test("an imported SVG is read as Astro's own component; a project component beside it is not", () => {
  const source = "---\nimport Arrow from '@/icons/arrow.svg';\nimport Card from '@/components/Card.astro';\n---\n<Arrow class=\"icon\" />\n<Card />\n";
  const parsed = parsePage(source);
  assert.equal(parsed.editable, true);
  const [arrow, card] = parsed.model.nodes.filter((node) => node.kind === 'component');
  assert.equal(arrow.name, 'Arrow');
  assert.equal(arrow.astroAsset, true);
  assert.equal(card.name, 'Card');
  assert.notEqual(card.astroAsset, true);
});

test('Settings offers what an icon is styled by, and Image keeps its own fields', () => {
  const names = astroAsset('Arrow').schema.map((field) => field.name);
  assert.deepEqual(names, ['class', 'width', 'height', 'fill', 'stroke']);
  assert.ok(astroAsset('Image').schema.some((field) => field.name === 'src'));
});

test('an SVG file is placed as the <svg> it renders: inside a paragraph', () => {
  const nodes = [{ id: 'p', kind: 'element', name: 'p', props: {}, children: [] }];
  assert.deepEqual(insertTargetFor({ nodes }, 'p', { type: 'svgFile' }, []), { parentId: 'p', index: 0 });
});

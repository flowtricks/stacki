// Goal: a component keeps its faded green context fill whenever the pointer is anywhere inside it, in every combination of
// hover and pick (docs/canvas-closed-component-text.md): the instance hovered, its words hovered, its words picked with the
// pointer on sibling words, and its words picked with the pointer on its background. The bug: picking the title and then
// hovering the intro beside it took the section's fill away, since the fill was toggled by single hover events. Each state
// also draws the section's label at most once, and no label twice.
// Method: render the real overlays (PreviewOverlays) to static markup for each combination, parse it with JSDOM, read every outline's classes and
// tag, and decide fill and label visibility from the stylesheet's own rules, which are checked to say what this test assumes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/owner-context-fill.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: { contents: `export { PreviewOverlays } from './src/features/preview/PreviewOverlays';`, resolveDir: ROOT, loader: 'ts' },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  logLevel: 'silent',
});
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { JSDOM } = require('jsdom');
const { PreviewOverlays } = require(output);
const { document } = new JSDOM('<!doctype html>').window;

const SECTION = '0.0';
const SECTION_BOX = { x: 0, y: 100, w: 800, h: 400 };
const words = (label, y) => ({ x: 30, y, w: 400, h: 40, kind: 'text', label, scope: SECTION, owner: 'component' });
const TITLE = words('.section-hero_title', 140);
const TEXT = words('.section-hero_text', 200);
const INFO = {
  label: 'SectionHero',
  kind: 'component',
  tag: undefined,
  astroAsset: false,
  dynamicTag: false,
  nodeKind: 'component',
  childCount: 0,
  isLayout: false,
  bound: false,
};

function draw({ selected, hovered, marks }) {
  const markup = renderToStaticMarkup(
    React.createElement(PreviewOverlays, {
      rects: { [SECTION]: [SECTION_BOX] },
      spacing: {},
      scale: 1,
      selPath: selected,
      selOcc: 0,
      hoverPath: hovered,
      hoverOcc: 0,
      focusPath: undefined,
      focusWhole: false,
      textMarks: marks,
      overlayInfo: () => INFO,
    }),
  );
  // The markup is read as HTML, the way a browser would: each outline's classes, and the text of the tag it opens with.
  const host = document.createElement('template');
  host.innerHTML = markup;
  return [...host.content.querySelectorAll('div.node-outline')].map((outline) => {
    const tag = outline.firstElementChild;
    return {
      classes: [...outline.classList],
      label: tag !== null && tag.matches('span[class^="node-outline-tag"]') ? (tag.textContent ?? '') : '',
    };
  });
}

// The stylesheet's fill rules for a component's outline (checked below): a hovered component, a body-hovered selected owner,
// and the context fill.
const filled = (classes) =>
  classes.includes('component') &&
  !classes.includes('text-mark') &&
  ((classes.includes('hover') && !classes.includes('text-owner')) ||
    classes.includes('tinted') ||
    classes.includes('context-fill') ||
    (classes.includes('hover') && classes.includes('text-owner')));
// A tag shows unless its outline is an owner around words without the owner tag.
const labelShown = (classes) => !(classes.includes('text-owner') && !classes.includes('owner-tag'));

const CASES = {
  'the instance hovered': { selected: undefined, hovered: SECTION, marks: { hover: undefined, picked: undefined } },
  'its words hovered': { selected: undefined, hovered: SECTION, marks: { hover: TITLE, picked: undefined } },
  'its title picked, the pointer on the text beside it': { selected: SECTION, hovered: SECTION, marks: { hover: TEXT, picked: TITLE } },
  'its title picked, the pointer on its background': { selected: SECTION, hovered: SECTION, marks: { hover: undefined, picked: TITLE } },
};

for (const [name, state] of Object.entries(CASES)) {
  test(`the section keeps its fill: ${name}`, () => {
    const outlines = draw(state);
    const section = outlines.filter((outline) => !outline.classes.includes('text-mark'));
    assert.ok(section.length > 0, 'the section is outlined');
    assert.ok(
      section.some((outline) => filled(outline.classes)),
      `filled: ${section.map((outline) => outline.classes.join('.')).join(' | ')}`,
    );
    const labels = outlines.filter((outline) => outline.label !== '' && labelShown(outline.classes)).map((outline) => outline.label);
    assert.ok(labels.filter((label) => label === 'SectionHero').length <= 1, `one section label at most: ${labels}`);
    assert.equal(new Set(labels).size, labels.length, `no label drawn twice: ${labels}`);
  });
}

test('the stylesheet fills what this test calls filled', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/app/styles.css'), 'utf8');
  const fill = /background:\s*rgba\(48, 193, 88, 0\.14\)/;
  const rule = (selector) => {
    const start = css.indexOf(`${selector} {`);
    assert.ok(start >= 0, `a rule for ${selector}`);
    return css.slice(start, css.indexOf('}', start));
  };
  assert.match(rule('.node-outline.component.context-fill'), fill);
  assert.match(rule('.node-outline.hover.component.text-owner'), fill);
  assert.match(css, /\.node-outline\.hover\.component,\s*\.node-outline\.sel\.tinted \{\s*background: rgba\(48, 193, 88, 0\.14\);/);
  assert.equal(css.includes('.node-outline.sel.tinted.text-owner {'), false, 'no rule takes the fill away from a tinted owner');
});

// Goal: the component canvas root (<html>) and its <body> carry the theme the person chose, and nothing that fights it.
// The owner's report: theme-dark on the root, Frame settings open, and the frames still drawn in the page's theme. The
// page was served as `<html lang="en" class="theme-dark" class="theme-dark theme-light stacki-designer">`: each spread
// wrote a class of its own and an HTML parser keeps the first, so the person's class never reached the root.
// Method: run the frontmatter canvasRootTheme.ts writes into the canvas page, as the dev server does, over the layout's
// literal attributes and the live page's; check the merged attributes the page spreads, and that the page writes each
// element's class once. The negative space: no class chosen keeps the page's own theme (class or attribute); a chosen
// class drops the page's theme attribute and a body class of the same family, but keeps every other attribute and class;
// names that are not plain classes, and too many, are refused.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule');
const root = loadRenderer('src/features/preview/componentCanvas/canvasRootTheme.ts');
const { CANVAS_LIMITS } = loadRenderer('shared/properties/componentCanvas.ts');

// The frontmatter's two bindings for the given sources, evaluated as the dev server would.
function rendered(chosen, sources) {
  const source = root.canvasRootFrontmatter(chosen);
  const run = new Function('htmlAttributes', 'bodyAttributes', 'pageContext', `${source}\nreturn { html: canvasRootHtml, body: canvasRootBody };`);
  return run(sources.layoutHtml ?? {}, sources.layoutBody ?? {}, { html: sources.pageHtml ?? {}, body: sources.pageBody ?? {} });
}

test('no class chosen: the page’s own theme stands, one class attribute with the canvas’s class last', () => {
  const drawn = rendered([], { layoutHtml: { lang: 'en' }, pageHtml: { lang: 'en', class: 'theme-dark' } });
  assert.deepEqual(drawn.html, { lang: 'en', class: 'theme-dark stacki-designer' });
  const literal = rendered([], { layoutHtml: { class: 'theme-light' } });
  assert.equal(literal.html.class, 'theme-light stacki-designer', 'with no page context, the layout’s literal class');
  const later = rendered([], { layoutHtml: { class: 'theme-light' }, pageHtml: { class: 'theme-dark' } });
  assert.equal(later.html.class, 'theme-dark stacki-designer', 'the live page’s class beats the layout’s literal one, not both');
  const attribute = rendered([], { pageHtml: { 'data-theme': 'dark' } });
  assert.equal(attribute.html['data-theme'], 'dark', 'a page that themes by attribute keeps it while nothing is chosen');
  const bare = rendered([], {});
  assert.deepEqual(bare.html, { class: 'stacki-designer' });
  assert.deepEqual(bare.body, {}, 'a body with no class gets no class attribute');
});

test('a chosen class replaces the page’s theme on the root, attribute and all', () => {
  const drawn = rendered(['theme-light'], {
    layoutHtml: { lang: 'en', 'data-theme': 'dark' },
    pageHtml: { lang: 'en', class: 'theme-dark lenis', 'data-theme': 'dark', 'data-color-scheme': 'dark' },
  });
  assert.equal(drawn.html.class, 'theme-light stacki-designer', 'exactly what the class field shows, then the canvas’s');
  assert.equal(drawn.html.lang, 'en', 'other attributes stay');
  assert.equal(drawn.html['data-theme'], undefined, 'the page’s theme attribute would be a second theme');
  assert.equal(drawn.html['data-color-scheme'], undefined);
  const same = rendered(['theme-dark'], { pageHtml: { class: 'theme-dark' } });
  assert.equal(same.html.class, 'theme-dark stacki-designer', 'a class the page also has is written once');
});

test('the body takes the chosen classes and drops a page class of the same family only', () => {
  const drawn = rendered(['theme-dark'], { pageBody: { class: 'theme-light antialiased', 'data-theme': 'light', id: 'top' } });
  assert.equal(drawn.body.class, 'antialiased theme-dark');
  assert.equal(drawn.body.id, 'top');
  assert.equal(drawn.body['data-theme'], undefined);
  const scheme = rendered(['light'], { pageHtml: { class: 'dark' }, pageBody: { class: 'dark font-sans' } });
  assert.equal(scheme.html.class, 'light stacki-designer', 'Tailwind’s bare scheme class is replaced too');
  assert.equal(scheme.body.class, 'font-sans light');
  const unrelated = rendered(['u-wide'], { pageBody: { class: 'theme-light' } });
  assert.equal(unrelated.body.class, 'theme-light u-wide', 'a class of another family leaves the body’s theme alone');
});

test('the page writes the root and its body with one spread each and no class beside it', () => {
  const source = root.canvasRootFrontmatter(['theme-dark']);
  assert.match(source, /const canvasRootHtml = /);
  assert.match(source, /const canvasRootBody = /);
  assert.equal(root.ROOT_BINDINGS.html, 'canvasRootHtml');
  assert.doesNotMatch(source, /---|<\//, 'never ends the frontmatter or an element');
});

test('only plain class names, and a bounded number of them, are written', () => {
  assert.throws(() => root.canvasRootFrontmatter(['a"b']), /plain class name/);
  assert.throws(() => root.canvasRootFrontmatter(['x</script>']), /plain class name/);
  const many = Array.from({ length: CANVAS_LIMITS.rootClassesMax + 1 }, (_, index) => `c${index}`);
  assert.throws(() => root.canvasRootFrontmatter(many), /bounded number of classes/);
  assert.doesNotThrow(() => root.canvasRootFrontmatter(many.slice(1)));
});

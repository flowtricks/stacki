// Goal: a section's heading is outlined on the canvas as its prop's text however the
// component shows it. The report: selecting a SectionFaq outlined its intro paragraph
// (`{intro}`) but not its big heading, which Lumos-like sections show through
// something: a condition, a child component's prop, a value worked out from the prop
// for `set:html`, or a loop over the heading's words. Each of these is the `heading`
// prop's text: a condition renders once and stays editable; a worked-out value or a
// loop is outlined on the element that shows it and is read-only there, its double
// click naming the component file and the code that works it out.
// Method: parse Lumos-like components (a SectionFaq with each heading shape, a
// Heading that takes `text` and prints it through `set:html`), build the prop edits
// the way the desktop shell does, and read each heading target's key, path, value and
// binding. Two near misses (two props, a quoted word) are checked to show nothing.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const loadRenderer = require('../../helpers/rendererModule');

const dom = new JSDOM('<body></body>');
for (const name of ['document', 'window', 'HTMLElement', 'Node', 'Element', 'Text', 'Comment', 'NodeFilter']) {
  global[name] = name === 'document' ? dom.window.document : name === 'window' ? dom.window : dom.window[name];
}
const { parsePage } = require('#dist/electron/parse/astroParser.js');
const { canvasPropEdits } = loadRenderer('src/app/model/canvasPropText.ts');
const { createTreeIndex } = loadRenderer('src/editor/editorTree.ts');

const ROOT = '/site';
const PAGE = '/site/src/pages/index.astro';
const section = (heading) =>
  [
    '---',
    'import Heading from "@/components/typography/Heading.astro";',
    'import { formatHeading } from "@/utils/text.ts";',
    'const { heading, intro } = Astro.props;',
    '---',
    '<section class="section-faq">',
    '  <div class="section-faq_header">',
    heading,
    '    <p class="section-faq_intro">{intro}</p>',
    '  </div>',
    '</section>',
  ].join('\n');

// Each way a Lumos-like section shows its heading.
const SHAPES = {
  condition: '{heading && <h2 class="section-faq_heading">{heading}</h2>}',
  childProp: '<Heading text={heading} tag="h2" />',
  childSlot: '<Heading tag="h2"><Fragment set:html={heading} /></Heading>',
  derivedHtml: '<h2 class="section-faq_heading" set:html={formatHeading(heading)} />',
  derivedChild: '<Heading text={heading.trim()} tag="h2" />',
  loop: '<h2 class="section-faq_heading">{heading.split(" ").map((word) => <span>{word} </span>)}</h2>',
};

const FILES = {
  '/site/src/components/typography/Heading.astro':
    '---\nconst { text, tag: Tag = "h2" } = Astro.props;\n---\n{text ? <Tag set:html={text} /> : <Tag><slot /></Tag>}',
  ...Object.fromEntries(Object.entries(SHAPES).map(([shape, heading]) => [`/site/src/components/sections/Faq${shape}.astro`, section(heading)])),
};
const field = (name) => ({ name, type: 'string' });
const COMPONENTS = [
  { name: 'Heading', path: `${ROOT}/src/components/typography/Heading.astro`, schema: [field('text'), field('tag')] },
  ...Object.keys(SHAPES).map((shape) => ({
    name: `Faq${shape}`,
    path: `${ROOT}/src/components/sections/Faq${shape}.astro`,
    schema: [field('heading'), field('intro')],
  })),
];

function parsed(text) {
  const result = parsePage(text, { locs: true });
  assert.equal(result.editable, true, 'the source parses');
  return result.model;
}

async function headingOf(shape) {
  const name = `Faq${shape}`;
  const source = [
    '---',
    `import ${name} from "@/components/sections/${name}.astro";`,
    '---',
    `<${name} heading="Frequently asked questions" intro="Answers" />`,
  ].join('\n');
  const page = parsed(source);
  const tree = createTreeIndex(page.nodes);
  const document = { file: 'src/pages/index.astro', source, nodes: page.nodes, pathFor: (id) => tree.path(id) };
  const found = await canvasPropEdits(document, {
    projectPath: ROOT,
    file: PAGE,
    nodes: page.nodes,
    imports: page.imports,
    components: COMPONENTS,
    label: 'Component text',
    relative: (file) => file.slice(ROOT.length + 1),
    read: async (file) => (FILES[file] === undefined ? undefined : parsed(FILES[file])),
    setProp: () => {},
  });
  const heading = found.filter((entry) => entry.target.key.includes(':heading:'));
  const intro = found.filter((entry) => entry.target.key.includes(':intro:'));
  assert.equal(intro.length, 1, `${shape}: the intro paragraph keeps its outline`);
  return heading;
}

test('a heading shown inside a condition is the prop’s own, editable text', async () => {
  const [heading] = await headingOf('condition');
  assert.ok(heading, 'the heading has a target');
  assert.equal(heading.target.value, 'Frequently asked questions');
  assert.equal(heading.bound, undefined, 'it is written as typed');
});

test('a heading handed to a child component, as a prop or through its slot, is the prop’s text', async () => {
  for (const shape of ['childProp', 'childSlot']) {
    const [heading] = await headingOf(shape);
    assert.ok(heading, `${shape}: the heading has a target`);
    assert.equal(heading.target.value, 'Frequently asked questions', shape);
    assert.equal(heading.target.from, 'prop', shape);
  }
});

test('a value worked out from the heading is outlined on its element, read-only, and names where it is worked out', async () => {
  for (const shape of ['derivedHtml', 'derivedChild', 'loop']) {
    const [heading] = await headingOf(shape);
    assert.ok(heading, `${shape}: the heading has a target`);
    assert.equal(heading.target.from, 'prop', `${shape}: it is the instance's prop text`);
    assert.equal(heading.bound?.kind, 'blocked', `${shape}: read-only`);
    assert.equal(heading.bound?.reason, 'computed', shape);
    assert.match(heading.bound?.file ?? '', /\.astro$/, `${shape}: the component that works it out`);
    assert.equal(heading.target.path, heading.target.parent, `${shape}: outlined on the element that shows it`);
    await assert.rejects(() => heading.apply('Changed'), `${shape}: never written`);
  }
  const [html] = await headingOf('derivedHtml');
  assert.equal(html.bound.expression, 'formatHeading(heading)');
  const [loop] = await headingOf('loop');
  assert.equal(loop.bound.expression, 'heading.split(" ")');
});

test('an expression reading two props, or a quoted word that looks like one, shows neither', async () => {
  const shapes = {
    two: '<h2 set:html={heading + intro} />',
    quoted: '<h2 set:html={label("heading")} />',
  };
  for (const [shape, heading] of Object.entries(shapes)) {
    FILES[`/site/src/components/sections/Faq${shape}.astro`] = section(heading);
    COMPONENTS.push({ name: `Faq${shape}`, path: `${ROOT}/src/components/sections/Faq${shape}.astro`, schema: [field('heading'), field('intro')] });
    assert.deepEqual(await headingOf(shape), [], shape);
  }
});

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

// A hero shaped as Fernlow's SectionHero: a text title printed as HTML, a text prop, and a list prop `buttons` looped over in
// a wrapper, each Button labelled from an item field. Only text worked out from a text prop is outlined: the wrapper the list
// prop drives is no text of the prop's, and an item's label (`button.label`) has no field a click could open, so neither is.
test('a loop over a list prop outlines nothing; the text props beside it still are', async () => {
  const HERO = '/site/src/components/sections/Hero.astro';
  FILES[HERO] = [
    '---',
    'import Button from "@/components/Button.astro";',
    'import ButtonWrapper from "@/components/wrapper/ButtonWrapper.astro";',
    'const { title, text, buttons = [] } = Astro.props;',
    '---',
    '<section class="section-hero">',
    '  <h1 class="section-hero_title" set:html={title} />',
    '  <p class="section-hero_text">{text}</p>',
    '  <ButtonWrapper>',
    '    {buttons.map((button) => <Button href={button.href}>{button.label}</Button>)}',
    '  </ButtonWrapper>',
    '  <ul class="section-hero_list">{buttons.filter((button) => button.href).map((button) => <li>{button.label}</li>)}</ul>',
    '</section>',
  ].join('\n');
  FILES['/site/src/components/Button.astro'] = '---\nconst { href } = Astro.props;\n---\n<a href={href}><slot /></a>';
  FILES['/site/src/components/wrapper/ButtonWrapper.astro'] = '<div class="button-wrapper"><slot /></div>';
  COMPONENTS.push(
    {
      name: 'Hero',
      path: HERO,
      schema: [field('title'), field('text'), { name: 'buttons', type: 'code', optional: true }],
    },
    { name: 'Button', path: `${ROOT}/src/components/Button.astro`, schema: [field('href')] },
    { name: 'ButtonWrapper', path: `${ROOT}/src/components/wrapper/ButtonWrapper.astro`, schema: [] },
  );
  const source = [
    '---',
    'import Hero from "@/components/sections/Hero.astro";',
    '---',
    '<Hero title="Good care,<br>close to<br><em>home.</em>" text="Three clinics." buttons={[{ label: "Book a visit", href: "/book" }]} />',
  ].join('\n');
  const page = parsed(source);
  const tree = createTreeIndex(page.nodes);
  const found = await canvasPropEdits(
    { file: 'src/pages/index.astro', source, nodes: page.nodes, pathFor: (id) => tree.path(id) },
    {
      projectPath: ROOT,
      file: PAGE,
      nodes: page.nodes,
      imports: page.imports,
      components: COMPONENTS,
      label: 'Component text',
      relative: (file) => file.slice(ROOT.length + 1),
      read: async (file) => (FILES[file] === undefined ? undefined : parsed(FILES[file])),
      setProp: () => {},
    },
  );
  const props = new Set(found.map((entry) => /(?:^|:)prop:[^:]+:([^:]+):/.exec(entry.target.key)?.[1]));
  assert.ok(props.has('title'), 'the HTML title is outlined');
  assert.ok(props.has('text'), 'the text prop is outlined');
  assert.equal(props.has('buttons'), false, `no outline on the wrapper or the list the buttons prop drives: ${[...props]}`);
  assert.equal(
    found.some((entry) => /Book a visit/.test(entry.target.value)),
    false,
    'an item label with no field a click opens is not outlined',
  );
});

// Fernlow's SectionFaq: neither prop is passed, so both fall back to their defaults, and the heading reaches the template
// through a frontmatter value worked out from it (`const title = … heading.replace(…, "$1<em>$2</em>")`, `set:html={title}`).
// The intro was outlined and the heading was not: a template name that is a frontmatter value, not a prop, showed nothing.
test('a defaulted heading worked out in the frontmatter (an italic last word) is outlined like the intro beside it', async () => {
  const FAQ = '/site/src/components/sections/FaqDefaults.astro';
  FILES[FAQ] = [
    '---',
    'const {',
    '  heading = "Frequently asked questions",',
    '  intro = "Quick answers to what pet owners ask us most.",',
    '} = Astro.props;',
    'const title = heading.includes("<em>")',
    '  ? heading',
    '  : heading.replace(/(\\s)(\\S+)$/, "$1<em>$2</em>");',
    '---',
    '<section class="section-faq">',
    '  <h2 class="section-faq_title" set:html={title} />',
    '  <p class="section-faq_intro">{intro}</p>',
    '</section>',
  ].join('\n');
  // The schema carries each default, as the project scan reads it from the destructure.
  COMPONENTS.push({
    name: 'FaqDefaults',
    path: FAQ,
    schema: [
      { ...field('heading'), default: 'Frequently asked questions' },
      { ...field('intro'), default: 'Quick answers to what pet owners ask us most.' },
    ],
  });
  const source = ['---', 'import FaqDefaults from "@/components/sections/FaqDefaults.astro";', '---', '<FaqDefaults />'].join('\n');
  const page = parsed(source);
  const tree = createTreeIndex(page.nodes);
  const found = await canvasPropEdits(
    { file: 'src/pages/index.astro', source, nodes: page.nodes, pathFor: (id) => tree.path(id) },
    {
      projectPath: ROOT,
      file: PAGE,
      nodes: page.nodes,
      imports: page.imports,
      components: COMPONENTS,
      label: 'Component text',
      relative: (file) => file.slice(ROOT.length + 1),
      read: async (file) => (FILES[file] === undefined ? undefined : parsed(FILES[file])),
      setProp: () => {},
    },
  );
  const of = (prop) => found.filter((entry) => new RegExp(`(?:^|:)prop:[^:]+:${prop}:`).test(entry.target.key));
  assert.equal(of('intro').length, 1, 'the defaulted intro is outlined');
  const [heading] = of('heading');
  assert.ok(heading, 'the defaulted heading is outlined too');
  assert.equal(heading.target.from, 'prop', "it is the instance's prop text");
  assert.equal(heading.target.path, heading.target.parent, 'outlined on the <h2> that shows it');
  assert.match(heading.target.parent, /FaqDefaults\.astro\|/, 'the element the component writes');
  assert.equal(heading.bound?.kind, 'blocked', 'worked out from the prop, so read-only on the canvas: Settings edits the prop');
});

test('a frontmatter value is a prop’s only when it reads exactly that one prop', () => {
  const { derivedLocals } = loadRenderer('src/app/model/canvasPropSites.ts');
  const props = new Set(['heading', 'intro']);
  const propOf = (name) => (props.has(name) ? name : undefined);
  const frontmatter = [
    'const { heading = "A b", intro } = Astro.props;',
    'const title = heading.includes("<em>")',
    '  ? heading',
    '  : heading.replace(/(\\s)(\\S+)$/, "$1<em>$2</em>");',
    'const shown = title.trim();',
    'const both = heading + intro',
    'const label = "heading";',
    'let count: number = 3;',
  ].join('\n');
  const derived = derivedLocals(frontmatter, propOf);
  assert.equal(derived('title'), 'heading');
  assert.equal(derived('shown'), 'heading', 'a value worked out from such a value is the same prop’s');
  assert.equal(derived('both'), undefined, 'two props: nobody’s');
  assert.equal(derived('label'), undefined, 'a quoted word reads no prop');
  assert.equal(derived('count'), undefined);
  assert.equal(derived('heading'), undefined, 'a prop itself is not a worked-out value');
});

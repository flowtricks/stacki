// Goal: a component's source says which of its props it hands straight to a
// component it renders, and which component's props its Props type takes
// whole (electron/parse/propModel/propForwards.ts), in every shape the scan
// follows, and says nothing for the shapes it must leave alone.
//
// Method: each component of the fixture project test/fixtures/forwardedProps
// and a few inline sources run through parsePropSchemaAndForwards (one read of
// the prop model, as the scan reads it); each case compares the links, the
// inherited types and the vague props it returns. Then isVague on the prop
// kinds one at a time, and the link bound on a generated component.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { repoPath } = require('../../helpers/sources.js');
const { parsePropSchemaAndForwards } = require('#dist/electron/parse/astroPropSchema.js');
const { PROP_FORWARD_LIMITS } = require('#dist/shared/properties/propForwarding.js');

const FIXTURE = repoPath('test/fixtures/forwardedProps/src/components');
const forwardsOf = (component) => parsePropSchemaAndForwards(fs.readFileSync(path.join(FIXTURE, `${component}.astro`), 'utf8')).forwards;
const inline = (frontmatter, template) => parsePropSchemaAndForwards(`---\n${frontmatter}\n---\n${template}\n`).forwards;
const links = (forwards) => forwards.links.map((link) => `${link.prop}→${link.specifier}#${link.target}`);

test('FaqSection passes its vague props by name, renamed, with a default and as a shorthand', () => {
  const forwards = forwardsOf('FaqSection');
  assert.deepEqual(links(forwards), [
    'theme→./Section.astro#theme',
    'paddingTop→./Section.astro#paddingTop',
    'paddingBottom→./Section.astro#paddingBottom',
    'gap→./Section.astro#gap',
    'align→./Section.astro#align',
  ]);
  assert.deepEqual(forwards.inherits, []);
  assert.ok(forwards.vague.includes('theme'), '`theme?: string` is vague');
  assert.ok(forwards.vague.includes('paddingTop'), '`paddingTop?: any` is vague');
  assert.ok(!forwards.vague.includes('faqs'), 'a list of objects says what it is');
});

test('a Props made of a component, whole or narrowed, is read through ComponentProps, Pick, Omit and an imported Props', () => {
  assert.deepEqual(forwardsOf('SpreadSection').inherits, [{ specifier: './Section.astro', names: { kind: 'all', except: [] } }]);
  assert.deepEqual(forwardsOf('RestSection').inherits, [{ specifier: './Section.astro', names: { kind: 'only', names: ['theme', 'paddingTop'] } }]);
  assert.deepEqual(forwardsOf('ImportedSection').inherits, [{ specifier: './Section.astro', names: { kind: 'all', except: ['fullHeight'] } }]);
});

test('a spread passes every vague prop; a rest passes those the destructure did not take', () => {
  assert.deepEqual(links(forwardsOf('SpreadSection')), ['heading→./Section.astro#heading']);
  assert.deepEqual(links(forwardsOf('RestSection')), [], 'heading is taken before the rest');
  assert.deepEqual(links(forwardsOf('ImportedSection')), ['title→./Section.astro#title'], 'a holder of Astro.props spreads like it');
});

test('a chain, a cycle and a prop passed twice are each linked once per attribute', () => {
  assert.deepEqual(links(forwardsOf('PageBand')), ['theme→./FaqSection.astro#theme']);
  assert.deepEqual(links(forwardsOf('LoopA')), ['tone→./LoopB.astro#tone']);
  assert.deepEqual(links(forwardsOf('LoopB')), ['tone→./LoopA.astro#tone']);
  assert.deepEqual(links(forwardsOf('SplitBand')), [
    'size→./Section.astro#paddingTop',
    'mood→./Section.astro#theme',
    'size→./Section.astro#gap',
    'mood→./Section.astro#fullHeight',
  ]);
});

test('nothing is linked for a precise prop, a value made from a prop, a local spread or a loop item', () => {
  const forwards = forwardsOf('OwnTypes');
  assert.deepEqual(forwards.links, []);
  assert.ok(!forwards.vague.includes('theme'), 'its own union is precise');
  assert.ok(!forwards.vague.includes('compact'), 'a switch is precise');
  assert.ok(forwards.vague.includes('align'), '`align?: string` is vague, but its use is a loop item of the same name');
});

test('the other ways a prop is passed: Astro.props.x, props.x, and not a component or a plain element', () => {
  const forwards = inline(
    "import Section from './Section.astro';\nimport Other from '../ui/Other.tsx';\nconst props = Astro.props;\nconst { gap } = props;",
    '<Section theme={Astro.props.theme} align={props.align} gap={ gap } />\n<Other theme={gap} />\n<div data-gap={gap} />',
  );
  assert.deepEqual(links(forwards), ['theme→./Section.astro#theme', 'align→./Section.astro#align', 'gap→./Section.astro#gap']);
});

test('expressions made from a prop are not the prop', () => {
  const forwards = inline(
    "import Section from './Section.astro';\nconst { theme, gap } = Astro.props;",
    "<Section theme={theme ?? 'light'} gap={dark ? gap : 'small'} align={`${gap}`} paddingTop={theme.toUpperCase()} />",
  );
  assert.deepEqual(forwards.links, []);
});

test('a component with no .astro imports, or no frontmatter, says nothing', () => {
  assert.deepEqual(inline('const { theme } = Astro.props;', '<section data-theme={theme} />'), { vague: [], links: [], inherits: [] });
  assert.deepEqual(parsePropSchemaAndForwards('<Section theme="dark" />').forwards, { vague: [], links: [], inherits: [] });
});

test('which props are vague, kind by kind', () => {
  const vague = inline(
    [
      "import Section from './Section.astro';",
      'interface Props {',
      '  a?: string;',
      '  b?: string | undefined;',
      '  c?: any;',
      '  d?: unknown;',
      '  /** @format color */',
      '  e?: string;',
      "  f?: 'x' | 'y';",
      '  g?: number;',
      '  h?: boolean;',
      '  i?: string[];',
      '  j?: () => void;',
      '  k?: Record<string, string>;',
      '  l?: SomethingElse;',
      '}',
      "const { a, b, c, d, e, f, g, h, i, j, k, l, m, n = 'dark' } = Astro.props;",
    ].join('\n'),
    '<Section />',
  ).vague;
  assert.deepEqual(vague, ['a', 'b', 'c', 'd', 'l', 'm', 'n']);
});

test('links are bounded', () => {
  const names = Array.from({ length: 40 }, (_, index) => `p${index}`);
  const attributes = names.map((name) => `${name}={${name}}`).join(' ');
  const elements = Array.from({ length: Math.ceil(PROP_FORWARD_LIMITS.linksMax / names.length) + 4 }, () => `<Section ${attributes} />`).join('\n');
  const forwards = inline(`import Section from './Section.astro';\nconst { ${names.join(', ')} } = Astro.props;`, elements);
  assert.equal(forwards.links.length, PROP_FORWARD_LIMITS.linksMax);
});

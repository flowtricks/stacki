// Goal: the Frontmatter manager reads a page's imports and variables as the Settings panel lists them, and every
// edit it offers (rename, delete, switch, reorder, add, a value's controls) changes exactly the bytes it should and
// nothing else, or is refused with a stated reason before a byte is written.
//
// Method: real pages go through main's real parser with source ranges, as the app's origin does. Each operation
// runs through planManagerEdit, the one entry the panel uses, so the write guard runs too; results are compared byte
// for byte with the page they should be and parsed again. The negative space is most of this file: collisions,
// keywords, shadowed names, uses in code, dependency order, unreadable values, broken plans the guard must stop.
// The send path runs against a stub of main, as the variable rename's suite does, to pin one write and one inverse.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const load = require('../../helpers/rendererModule');
const { parsePage } = require('#dist/electron/parse/astroParser.js');

const { planManagerEdit } = load('shared/engine/frontmatterManager/managerEdit.ts');
const { readInventory } = load('shared/engine/frontmatterManager/readInventory.ts');
const { guardedText } = load('shared/engine/frontmatterManager/writeGuard.ts');
const { importGroupOf, isLocalSpec, packageNameOf } = load('shared/engine/frontmatterManager/importGroup.ts');
const { styleOf, specFor, pageStyle, targetOf } = load('shared/engine/frontmatterManager/importSpec.ts');
const { uniqueBindingName } = load('shared/engine/frontmatterManager/bindingNames.ts');
const { propMismatch, readModuleExports, missingExports } = load('shared/engine/frontmatterManager/switchChecks.ts');
const { FRONTMATTER_MANAGER_LIMITS } = load('shared/engine/frontmatterManager/managerLimits.ts');
const { frontmatterManagerGesture } = load('src/editor/frontmatterManagerGesture.ts');
const { sendGesture } = load('src/editor/pageEdits.ts');

const fileOf = (source) => {
  const parsed = parsePage(source, { locs: true });
  assert.equal(parsed.editable, true, parsed.reason);
  return { source, model: parsed.model };
};

const LUMOS = `---
import Layout from "@/layouts/Layout.astro";
import Section from "@/components/wrapper/Section.astro";
import Heading from "@/components/Heading.astro";
import arrow from "@/assets/icons/arrow.svg";
import inline1 from "@/assets/images/home/inline-1.webp";
import { getServices } from "@/utils/content.ts";
import settings from "./sitemap.settings.json" with { type: "json" };
import "../styles/global.css";
import gsap from "gsap";
import { getCollection } from "astro:content";

// Options for the form.
const options = ["Designer", "Developer", "Manager"];
const team = [
  { name: "Ada", role: "Lead" },
  { name: "Grace", role: "Engineer" },
];
const count = 3;
const doubled = count * 2;
const services = await getServices();
const featured = true;
---
<Layout title="Home">
  <Section id="hero">
    <Heading text="Hi" />
    <img src={arrow.src} alt="" />
    <img src={inline1.src} alt="" />
    {options.map((arrow) => <p>{arrow}</p>)}
  </Section>
  <Section>
    <p>{doubled}</p>
    <ul>{team.map((member) => <li>{member.name}</li>)}</ul>
  </Section>
</Layout>
`;

function edited(source, operation) {
  const result = planManagerEdit(fileOf(source), operation);
  assert.equal(result.ok, true, JSON.stringify(result.problem));
  assert.equal(parsePage(result.text, { locs: true }).editable, true, 'The result is still a page');
  return result.text;
}

function refused(source, operation) {
  const result = planManagerEdit(fileOf(source), operation);
  assert.equal(result.ok, false, 'The edit is refused');
  return result.problem;
}

const importRef = (source, spec) => {
  const entry = readInventory(fileOf(source)).imports.find((candidate) => candidate.spec === spec);
  assert.ok(entry, `The page imports ${spec}`);
  return { order: entry.order, spec };
};

// --- Reading -------------------------------------------------------------------------------

test('every import is read into its group, with its bindings and attributes as written', () => {
  const inventory = readInventory(fileOf(LUMOS));
  assert.equal(inventory.valid, true, 'A JSON import with attributes still reads as valid code');
  assert.deepEqual(
    inventory.imports.map((entry) => [entry.spec, entry.group]),
    [
      ['@/layouts/Layout.astro', 'component'],
      ['@/components/wrapper/Section.astro', 'component'],
      ['@/components/Heading.astro', 'component'],
      ['@/assets/icons/arrow.svg', 'asset'],
      ['@/assets/images/home/inline-1.webp', 'asset'],
      ['@/utils/content.ts', 'code'],
      ['./sitemap.settings.json', 'data'],
      ['../styles/global.css', 'style'],
      ['gsap', 'package'],
      ['astro:content', 'astro'],
    ],
  );
  const settings = inventory.imports[6];
  assert.equal(settings.attributes, 'with { type: "json" }');
  assert.deepEqual(inventory.imports[5].bindings, [{ local: 'getServices', kind: 'named', imported: 'getServices', typeOnly: false }]);
  assert.deepEqual(inventory.imports[7].bindings, [], 'A side-effect import binds nothing');
});

test('usage counts: instances for a component, reads for an asset, the shadowed inner name left out', () => {
  const inventory = readInventory(fileOf(LUMOS));
  assert.equal(inventory.usageCounts.get('Section'), 2, 'Two instances, each counted once for its open and close tags');
  assert.equal(inventory.usageCounts.get('Heading'), 1);
  assert.equal(inventory.usageCounts.get('arrow'), 1, 'The loop parameter named arrow is not the import');
  assert.equal(inventory.usageCounts.get('count'), 1, 'Read by another variable');
  assert.equal(inventory.usageCounts.get('gsap'), undefined);
  const tag = inventory.usages.get('Section')[0];
  assert.equal(tag.form, 'tag');
  assert.equal(tag.line, 25);
});

test('variables read as data where they are data, and as code where they are not', () => {
  const inventory = readInventory(fileOf(LUMOS));
  const byName = new Map(inventory.variables.map((variable) => [variable.name, variable]));
  assert.equal(byName.get('options').value.kind, 'data');
  assert.deepEqual(
    byName.get('options').value.value.items.map((item) => item.value),
    ['Designer', 'Developer', 'Manager'],
  );
  assert.equal(byName.get('team').value.value.multiline, true);
  assert.equal(byName.get('team').value.value.trailingComma, true);
  assert.deepEqual(byName.get('doubled').value, { kind: 'code', reason: 'expression' });
  assert.deepEqual(byName.get('services').value, { kind: 'code', reason: 'await' });
  assert.equal(byName.get('featured').value.value.value, true);
});

test('a template literal with an expression, a spread and a call are code; `as const` data is data', () => {
  const source = '---\nconst a = `x ${1}`;\nconst b = [...c];\nconst c = f();\nconst d = ["x"] as const;\nconst e = { k: -1, "q": null };\n---\n<p/>\n';
  const byName = new Map(readInventory(fileOf(source)).variables.map((variable) => [variable.name, variable.value]));
  assert.deepEqual(byName.get('a'), { kind: 'code', reason: 'template' });
  assert.deepEqual(byName.get('b'), { kind: 'code', reason: 'spread' });
  assert.deepEqual(byName.get('c'), { kind: 'code', reason: 'call' });
  assert.equal(byName.get('d').kind, 'data');
  assert.deepEqual(
    byName.get('e').value.fields.map((field) => [field.key, field.keyQuote, field.value.kind]),
    [
      ['k', undefined, 'number'],
      ['q', '"', 'null'],
    ],
  );
});

test('a page without frontmatter, and a Markdown page, show nothing', () => {
  assert.equal(readInventory(fileOf('<p>Hi</p>\n')).frontmatter, undefined);
  const markdown = parsePage('---\ntitle: Hi\n---\n# Hi\n', { locs: true, format: 'md' });
  if (markdown.editable && markdown.model.format !== undefined) {
    assert.equal(readInventory({ source: '---\ntitle: Hi\n---\n# Hi\n', model: markdown.model }).frontmatter, undefined);
  }
});

test('bounds: imports past the bound are counted, not listed', () => {
  const lines = [];
  for (let index = 0; index < FRONTMATTER_MANAGER_LIMITS.importsMax + 3; index++) {
    lines.push(`import a${index} from "./a${index}.svg";`);
  }
  const inventory = readInventory(fileOf(`---\n${lines.join('\n')}\n---\n<p/>\n`));
  assert.equal(inventory.imports.length, FRONTMATTER_MANAGER_LIMITS.importsMax);
  assert.equal(inventory.importsOmitted, 3);
});

// --- Rename --------------------------------------------------------------------------------

test('renaming an asset renames its import and every read, and leaves an inner name of the same spelling', () => {
  const text = edited(LUMOS, { kind: 'rename', from: 'arrow', to: 'arrowIcon' });
  assert.ok(text.includes('import arrowIcon from "@/assets/icons/arrow.svg";'));
  assert.ok(text.includes('<img src={arrowIcon.src} alt="" />'));
  assert.ok(text.includes('{options.map((arrow) => <p>{arrow}</p>)}'), 'The loop parameter stays');
  assert.equal(text.replace('arrowIcon from', 'arrow from').replace('arrowIcon.src', 'arrow.src'), LUMOS, 'Nothing else changed');
});

test('renaming a component renames its open and close tags', () => {
  const text = edited(LUMOS, { kind: 'rename', from: 'Section', to: 'Block' });
  assert.equal((text.match(/<Block/g) ?? []).length, 2);
  assert.equal((text.match(/<\/Block>/g) ?? []).length, 2);
  assert.ok(text.includes('import Block from "@/components/wrapper/Section.astro";'));
  assert.ok(!text.includes('Section>'));
});

test('renaming inside attributes, shorthand attributes, slots and set:html', () => {
  const source =
    '---\nimport Card from "./Card.astro";\nconst title = "Hi";\nconst html = "<b>x</b>";\n---\n<Card slot="a" {title} label={title}><p set:html={html} /></Card>\n';
  assert.equal(
    edited(source, { kind: 'rename', from: 'title', to: 'heading' }),
    '---\nimport Card from "./Card.astro";\nconst heading = "Hi";\nconst html = "<b>x</b>";\n---\n<Card slot="a" title={heading} label={heading}><p set:html={html} /></Card>\n',
  );
  assert.equal(
    edited(source, { kind: 'rename', from: 'html', to: 'markup' }),
    '---\nimport Card from "./Card.astro";\nconst title = "Hi";\nconst markup = "<b>x</b>";\n---\n<Card slot="a" {title} label={title}><p set:html={markup} /></Card>\n',
  );
});

test('a rename to a taken name, a keyword, a non-name or a lower-case tag is refused', () => {
  assert.deepEqual(refused(LUMOS, { kind: 'rename', from: 'arrow', to: 'inline1' }), { code: 'name-taken', name: 'inline1' });
  assert.deepEqual(refused(LUMOS, { kind: 'rename', from: 'arrow', to: 'class' }), { code: 'reserved-word', name: 'class' });
  assert.deepEqual(refused(LUMOS, { kind: 'rename', from: 'arrow', to: '2x' }), { code: 'invalid-name', name: '2x' });
  assert.deepEqual(refused(LUMOS, { kind: 'rename', from: 'Section', to: 'section' }), { code: 'tag-name-case', name: 'section' });
  assert.deepEqual(refused(LUMOS, { kind: 'rename', from: 'arrow', to: 'arrow' }), { code: 'no-change' });
});

test('a rename to the name a loop parameter holds is refused: the loop would read the import instead', () => {
  const source = '---\nimport arrow from "./a.svg";\nconst items = [1];\n---\n{items.map((icon) => <img src={arrow.src} alt={icon} />)}\n';
  const problem = refused(source, { kind: 'rename', from: 'arrow', to: 'icon' });
  assert.equal(problem.code, 'rename-refused');
});

test('a rename keeps a JSON import attribute byte for byte', () => {
  const text = edited(LUMOS, { kind: 'rename', from: 'settings', to: 'sitemapSettings' });
  assert.ok(text.includes('import sitemapSettings from "./sitemap.settings.json" with { type: "json" };'));
});

// --- Delete --------------------------------------------------------------------------------

test('deleting an unused import removes its line and nothing else', () => {
  const text = edited(LUMOS, { kind: 'remove-import', entry: importRef(LUMOS, 'gsap'), withUses: false });
  assert.equal(text, LUMOS.replace('import gsap from "gsap";\n', ''));
});

test('deleting a side-effect style import is a simple removal', () => {
  const text = edited(LUMOS, { kind: 'remove-import', entry: importRef(LUMOS, '../styles/global.css'), withUses: false });
  assert.equal(text, LUMOS.replace('import "../styles/global.css";\n', ''));
});

test('deleting a used import alone is refused by the guard: no dangling reference', () => {
  const problem = refused(LUMOS, { kind: 'remove-import', entry: importRef(LUMOS, '@/assets/icons/arrow.svg'), withUses: false });
  assert.deepEqual(problem, { code: 'guard-dangling', name: 'arrow' });
});

test('deleting a used asset with its uses removes the attributes that read it', () => {
  const text = edited(LUMOS, { kind: 'remove-import', entry: importRef(LUMOS, '@/assets/icons/arrow.svg'), withUses: true });
  assert.ok(!text.includes('arrow.svg'));
  assert.ok(text.includes('    <img alt="" />\n'), 'The attribute went with the space before it');
  assert.ok(text.includes('{options.map((arrow) => <p>{arrow}</p>)}'), 'The shadowed name is not a use');
});

test('deleting a component with its instances removes each instance whole', () => {
  const text = edited(LUMOS, { kind: 'remove-import', entry: importRef(LUMOS, '@/components/Heading.astro'), withUses: true });
  assert.ok(!text.includes('Heading'));
  assert.ok(text.includes('  <Section id="hero">\n    <img src={arrow.src} alt="" />'), 'The instance line went, no blank left');
});

test('deleting a variable read by other code is refused with the lines', () => {
  const problem = refused(LUMOS, { kind: 'remove-variable', name: 'count', withUses: true });
  assert.deepEqual(problem, { code: 'uses-in-code', name: 'count', lines: [20] });
});

test('deleting a variable printed alone removes the expression', () => {
  const text = edited(LUMOS, { kind: 'remove-variable', name: 'doubled', withUses: true });
  assert.ok(!text.includes('doubled'));
  assert.ok(text.includes('  <Section>\n    <p></p>\n    <ul>'), "The expression went; the paragraph that held it is the page's");
});

// --- Switch --------------------------------------------------------------------------------

test('switching an asset rewrites only its source, in its quote', () => {
  const text = edited(LUMOS, { kind: 'switch-source', entry: importRef(LUMOS, '@/assets/icons/arrow.svg'), spec: '@/assets/icons/chevron.svg' });
  assert.equal(text, LUMOS.replace('@/assets/icons/arrow.svg', '@/assets/icons/chevron.svg'));
});

test('switching an asset to a non-asset, a component to an asset, or to the same file is refused', () => {
  assert.equal(refused(LUMOS, { kind: 'switch-source', entry: importRef(LUMOS, '@/assets/icons/arrow.svg'), spec: '@/utils/x.ts' }).code, 'not-an-asset');
  assert.equal(refused(LUMOS, { kind: 'switch-source', entry: importRef(LUMOS, '@/components/Heading.astro'), spec: '@/assets/x.svg' }).code, 'not-an-asset');
  assert.equal(
    refused(LUMOS, { kind: 'switch-source', entry: importRef(LUMOS, '@/assets/icons/arrow.svg'), spec: '@/assets/icons/arrow.svg' }).code,
    'same-source',
  );
  assert.equal(refused(LUMOS, { kind: 'switch-source', entry: { order: 3, spec: '@/assets/gone.svg' }, spec: '@/assets/x.svg' }).code, 'not-found');
});

test('the alias style of the import a switch replaces is kept', () => {
  assert.deepEqual(styleOf('@/assets/icons/arrow.svg', undefined), { kind: 'alias', prefix: '@/', folder: 'src/' });
  assert.deepEqual(styleOf('@assets/icons/arrow.svg', 'src/assets/icons/arrow.svg'), { kind: 'alias', prefix: '@assets/', folder: 'src/assets/' });
  assert.deepEqual(styleOf('../assets/a.svg', undefined), { kind: 'relative' });
  assert.equal(specFor('src/assets/b.svg', 'src/pages/index.astro', { kind: 'alias', prefix: '@/', folder: 'src/' }), '@/assets/b.svg');
  assert.equal(specFor('src/assets/b.svg', 'src/pages/index.astro', { kind: 'alias', prefix: '@assets/', folder: 'src/assets/' }), '@assets/b.svg');
  assert.equal(specFor('src/assets/b.svg', 'src/pages/blog/post.astro', { kind: 'relative' }), '../../assets/b.svg');
  assert.equal(specFor('src/pages/x.json', 'src/pages/index.astro', { kind: 'relative' }), './x.json');
  assert.equal(
    specFor('public/x.svg', 'src/pages/index.astro', { kind: 'alias', prefix: '@/', folder: 'src/' }),
    '../../public/x.svg',
    'Outside the alias, relative',
  );
  assert.deepEqual(pageStyle(['../a.svg', './b.svg', '@/c.svg']), { kind: 'relative' });
  assert.equal(targetOf('../assets/a.svg', 'src/pages/index.astro'), 'src/assets/a.svg');
  assert.equal(targetOf('gsap', 'src/pages/index.astro'), undefined);
});

test('a switched component whose props do not match is reported, and a module missing a name too', () => {
  assert.deepEqual(
    propMismatch(['id', 'title', 'client:load'], {
      fields: [
        { name: 'id', optional: true },
        { name: 'theme', optional: false },
      ],
      takesRest: false,
    }),
    { unknown: ['title'], missing: ['theme'] },
  );
  const exports = readModuleExports('export const getServices = () => [];\nexport default 1;', 'script');
  assert.deepEqual(missingExports([{ local: 'getServices', kind: 'named', imported: 'getServices', typeOnly: false }], exports), []);
  assert.deepEqual(missingExports([{ local: 'x', kind: 'named', imported: 'getTeam', typeOnly: false }], exports), ['getTeam']);
  assert.equal(readModuleExports('{ not json', 'json'), undefined);
  assert.deepEqual([...readModuleExports('{"title": 1, "bad-key": 2}', 'json').names], ['title']);
});

// --- Reorder -------------------------------------------------------------------------------

test('moving an import moves its whole line', () => {
  const text = edited(LUMOS, {
    kind: 'move-import',
    from: importRef(LUMOS, '@/assets/images/home/inline-1.webp'),
    to: importRef(LUMOS, '@/assets/icons/arrow.svg'),
  });
  assert.ok(text.includes('import inline1 from "@/assets/images/home/inline-1.webp";\nimport arrow from "@/assets/icons/arrow.svg";\n'));
  assert.equal(text.length, LUMOS.length);
});

test('moving a variable keeps the comment above it with it, and a move past a reader is refused', () => {
  const moved = edited(LUMOS, { kind: 'move-variable', from: 'options', to: 'team' });
  assert.ok(moved.includes('];\n// Options for the form.\nconst options = ["Designer", "Developer", "Manager"];\nconst count = 3;'));
  assert.deepEqual(refused(LUMOS, { kind: 'move-variable', from: 'count', to: 'doubled' }), { code: 'order-dependency', reader: 'doubled', read: 'count' });
  assert.deepEqual(refused(LUMOS, { kind: 'move-variable', from: 'doubled', to: 'team' }), { code: 'order-dependency', reader: 'doubled', read: 'count' });
});

test('a read inside a function does not hold a declaration in place', () => {
  const source = '---\nconst make = () => later;\nconst later = 1;\n---\n<p>{make()}</p>\n';
  assert.ok(edited(source, { kind: 'move-variable', from: 'later', to: 'make' }).includes('const later = 1;\nconst make = () => later;'));
});

// --- Add -----------------------------------------------------------------------------------

test('an asset is added after the last asset, in the page quote, with a unique name', () => {
  const name = uniqueBindingName('src/assets/images/home/inline-1.webp', { taken: new Set(['inline1']), pascal: false });
  assert.equal(name, 'inline12');
  const text = edited(LUMOS, { kind: 'add-import', entry: { spec: '@/assets/hero.png', binding: 'hero', group: 'asset' } });
  assert.ok(text.includes('import inline1 from "@/assets/images/home/inline-1.webp";\nimport hero from "@/assets/hero.png";\nimport { getServices }'));
});

test('a JSON file is added with the attributes the page gives JSON; a style sheet as a bare import', () => {
  const json = edited(LUMOS, { kind: 'add-import', entry: { spec: './team.json', binding: 'teamData', group: 'data' } });
  assert.ok(json.includes('import teamData from "./team.json" with { type: "json" };'));
  const css = edited(LUMOS, { kind: 'add-import', entry: { spec: '../styles/extra.css', binding: undefined, group: 'style' } });
  assert.ok(css.includes('import "../styles/extra.css";'));
});

test('a variable is added after the last declaration with a unique name', () => {
  const text = edited(LUMOS, { kind: 'add-variable', variableKind: 'list' });
  assert.ok(text.includes('const featured = true;\nconst newList = [];\n---'));
  const first = edited('---\nimport a from "./a.svg";\n---\n<img src={a.src} />\n', { kind: 'add-variable', variableKind: 'text' });
  assert.equal(first, '---\nimport a from "./a.svg";\n\nconst newText = "";\n---\n<img src={a.src} />\n');
});

// --- Values --------------------------------------------------------------------------------

test('adding, removing and moving list items keeps how the list is written', () => {
  const single = edited(LUMOS, { kind: 'value', name: 'options', text: '["Designer", "Developer", "Manager", "Writer"]' });
  assert.ok(single.includes('const options = ["Designer", "Developer", "Manager", "Writer"];'));
  const multi = edited(LUMOS, {
    kind: 'value',
    name: 'team',
    text: '[{ name: "Ada", role: "Lead" }, { name: "Grace", role: "Engineer" }, { name: "Linus", role: "" }]',
  });
  assert.ok(multi.includes('const team = [\n  { name: "Ada", role: "Lead" },\n  { name: "Grace", role: "Engineer" },\n  { name: "Linus", role: "" },\n];'));
  const removed = edited(LUMOS, { kind: 'value', name: 'team', text: '[{ name: "Grace", role: "Engineer" }]' });
  assert.ok(removed.includes('const team = [\n  { name: "Grace", role: "Engineer" },\n];'));
  const movedItems = edited(LUMOS, { kind: 'value', name: 'options', text: '["Manager", "Designer", "Developer"]' });
  assert.ok(movedItems.includes('const options = ["Manager", "Designer", "Developer"];'));
});

test('an edited string keeps its quote, and an object field changes alone', () => {
  const source = "---\nconst label = 'Hello';\nconst card = {\n  title: 'Hi',\n  size: 2,\n};\n---\n<p>{label}{card.title}</p>\n";
  assert.ok(edited(source, { kind: 'value', name: 'label', text: '"It\'s"' }).includes("const label = 'It\\'s';"));
  assert.ok(edited(source, { kind: 'value', name: 'card', text: '{ title: "Hi", size: 3 }' }).includes("const card = {\n  title: 'Hi',\n  size: 3,\n};"));
});

test('a value written as code is never rewritten, and stays byte for byte through other edits', () => {
  assert.deepEqual(refused(LUMOS, { kind: 'value', name: 'services', text: '[]' }), { code: 'not-data', name: 'services' });
  assert.deepEqual(refused(LUMOS, { kind: 'value', name: 'options', text: 'getOptions()' }), { code: 'not-data', name: 'options' });
  const text = edited(LUMOS, { kind: 'value', name: 'options', text: '["Designer"]' });
  assert.ok(text.includes('const services = await getServices();\nconst doubled'.replace('\nconst doubled', '')));
  assert.ok(text.includes('const doubled = count * 2;\nconst services = await getServices();\n'));
});

// --- Guard ---------------------------------------------------------------------------------

test('the guard refuses a result whose frontmatter does not parse, a moved fence, and a dangling name', () => {
  const file = fileOf(LUMOS);
  const at = LUMOS.indexOf('const count = 3;');
  assert.deepEqual(guardedText(file, [{ from: at, to: at + 5, text: 'const const' }]), { ok: false, problem: { code: 'guard-frontmatter' } });
  const fence = LUMOS.indexOf('\n---\n<Layout') + 1;
  assert.deepEqual(guardedText(file, [{ from: fence, to: fence + 3, text: '' }]).ok, false);
  const definition = LUMOS.indexOf('const count = 3;\n');
  assert.deepEqual(guardedText(file, [{ from: definition, to: definition + 'const count = 3;\n'.length, text: '' }]), {
    ok: false,
    problem: { code: 'guard-dangling', name: 'count' },
  });
  assert.deepEqual(guardedText(file, []), { ok: false, problem: { code: 'no-change' } });
});

// --- Groups and families -------------------------------------------------------------------

test('groups by source path, and packages told from aliases', () => {
  assert.equal(importGroupOf('./Card.tsx', { drawnAsTag: true }), 'component');
  assert.equal(importGroupOf('./util.tsx', { drawnAsTag: false }), 'code');
  assert.equal(importGroupOf('./post.mdx', { drawnAsTag: false }), 'content');
  assert.equal(importGroupOf('./data.yaml', { drawnAsTag: false }), 'data');
  assert.equal(importGroupOf('./a.scss', { drawnAsTag: false }), 'style');
  assert.equal(importGroupOf('./icon.svg?raw', { drawnAsTag: false }), 'asset');
  assert.equal(importGroupOf('astro/zod', { drawnAsTag: false }), 'package');
  assert.equal(importGroupOf('astro:assets', { drawnAsTag: true }), 'astro');
  assert.equal(importGroupOf('@components/Card.astro', { drawnAsTag: true }), 'component');
  assert.equal(importGroupOf('@fontsource/inter/400.css', { drawnAsTag: false }), 'package');
  assert.equal(isLocalSpec('~/lib/x'), true);
  assert.equal(packageNameOf('@scope/name/sub'), '@scope/name');
  assert.equal(packageNameOf('astro/zod'), 'astro');
});

// --- The write -----------------------------------------------------------------------------

test('an edit is one write with one inverse that restores the page exactly', async () => {
  const file = fileOf(LUMOS);
  const built = frontmatterManagerGesture(file, { kind: 'rename', from: 'Section', to: 'Block' });
  assert.equal(built.ok, true);
  const { applyCodePatch } = load('shared/engine/codePatch.ts');
  const requests = [];
  let bytes = LUMOS;
  const send = async (request) => {
    requests.push(request);
    const before = bytes;
    bytes = applyCodePatch(bytes, request.edit.hunks);
    return { ok: true, value: { checksum: 'c'.repeat(64), source: bytes, inverse: [{ before }] } };
  };
  const record = { outcome: { tag: 'pending', waiting: 1, applied: [] } };
  const origin = { checksum: 'a'.repeat(64), source: LUMOS, model: file.model };
  const sent = await sendGesture({ path: 'src/pages/index.astro', origin, gesture: built.gesture, record, send });
  assert.equal(sent.tag, 'applied');
  assert.equal(requests.length, 1, 'One request for every tag and the import');
  assert.equal(record.outcome.applied.length, 1, 'One write for Undo to take back');
  assert.equal(record.outcome.applied[0].inverse[0].before, LUMOS, 'Undo restores the page byte for byte');
  assert.ok(bytes.includes('</Block>'));
});

test('a refused edit builds no gesture at all', () => {
  const built = frontmatterManagerGesture(fileOf(LUMOS), { kind: 'rename', from: 'arrow', to: 'inline1' });
  assert.equal(built.ok, false);
  assert.deepEqual(built.result.problem, { code: 'name-taken', name: 'inline1' });
});

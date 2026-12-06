// Goal: a page built from CMS sections (`blocks[_type]` in a loop over a JSON
// file's list) shows each section as the component it really renders, with the
// props it passes and where each prop's value lives in the data file
// (electron/properties/dynamicComponents/). The loop may be written many ways,
// by a person or an agent, so the reader must follow every common shape, and
// fall back per item, never guess, where it cannot.
//
// Method: the fixture project test/fixtures/pageBlocks first, then a matrix of
// small projects written to a temporary folder, each one shape of the pattern:
// where the lookup is defined (same file, imported, re-exported, default,
// namespace, Map, function, switch, glob), how the key is read (field names,
// nested fields, casts, fallbacks, optional chaining), how props are passed
// (rest, whole item, a field, mixed), how the tag is written, and how the loop
// is written. Each case runs readDynamicTags and compares the component each
// copy resolves to. The negative cases (missing key, a lookup that cannot be
// read, a re-export cycle, a mutated list, a collection the reader cannot list,
// an element tag) must answer "unresolved" or nothing, never a wrong component.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { repoPath } = require('../../helpers/sources.js');
const { readDynamicTags } = require('#dist/electron/properties/dynamicComponents/pageDynamicTags.js');
const { projectModuleHost, globFiles } = require('#dist/electron/properties/dynamicComponents/moduleHost.js');
const { copyAtOccurrence, dataAtPointer, dataWithPointer, parseDynamicComponentsReply, renderedCopies } = require('#dist/shared/page/dynamicComponents.js');

const FIXTURE = repoPath('test/fixtures/pageBlocks');

const COMPONENTS = {
  'src/components/blocks/Hero.astro': '---\nconst { title } = Astro.props;\n---\n<section class="hero"><h1>{title}</h1></section>\n',
  'src/components/blocks/Section.astro': '---\nconst { heading } = Astro.props;\n---\n<section class="section"><h2>{heading}</h2></section>\n',
  'src/components/blocks/Cta.astro': '---\nconst { label } = Astro.props;\n---\n<div class="cta">{label}</div>\n',
  'src/components/blocks/Fallback.astro': '<div class="fallback"></div>\n',
  'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] } } }),
};

const SECTIONS = {
  sections: [
    { _type: 'hero', title: 'Hello' },
    { _type: 'section', heading: 'Why' },
    { _type: 'cta', label: 'Go' },
  ],
};

const DEFAULT_MAP = `import Hero from './Hero.astro';
import Section from './Section.astro';
import Cta from './Cta.astro';
export const blocks = { hero: Hero, section: Section, cta: Cta };
`;

// A project in a temporary folder: the shared components, then `files` over them.
function project(files) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-dynamic-')));
  for (const [relative, text] of Object.entries({ ...COMPONENTS, ...files })) {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return root;
}

function read(root, page = 'src/pages/index.astro', context = undefined) {
  const file = path.join(root, page);
  const reply = readDynamicTags({ source: fs.readFileSync(file, 'utf8'), file, host: projectModuleHost(root), context });
  // The reply crosses IPC: it must pass its own wire parser.
  return parseDynamicComponentsReply(JSON.parse(JSON.stringify(reply)));
}

// What each copy of the page's only dynamic tag resolves to: a component's name, `none`, or `?`.
function outcomes(root, page, context) {
  const reply = read(root, page, context);
  assert.equal(reply.tags.length, 1, 'the page has one dynamic tag that renders components');
  const [tag] = reply.tags;
  if (tag.copies === undefined) {
    return undefined;
  }
  return tag.copies.map((copy) => (copy.outcome.kind === 'component' ? copy.outcome.component.name : copy.outcome.kind === 'none' ? 'none' : '?'));
}

function page(frontmatter, template, data = SECTIONS) {
  return {
    'src/content/home.json': JSON.stringify(data, null, 2),
    'src/pages/index.astro': `---\n${frontmatter}\n---\n<main>\n${template}\n</main>\n`,
  };
}

const LOOP = `{home.sections.map(({ _type, ...props }) => {
  const Block = blocks[_type as keyof typeof blocks];
  return Block ? <Block {...(props as any)} /> : null;
})}`;

test('the fixture page: each section is its component, the unknown type renders nothing, and props say where they live', () => {
  const reply = read(FIXTURE);
  assert.equal(reply.tags.length, 1);
  const [tag] = reply.tags;
  // Layout › loop › `Block ? … : null` › its then branch › the tag: the condition the callback returns is a node.
  assert.equal(tag.path, '0.0.0.0.0', 'the tag is the then branch of the condition the loop returns, inside the layout');
  assert.equal(tag.name, 'Block');
  assert.deepEqual(
    tag.candidates.map((ref) => ref.file),
    ['src/components/blocks/Hero.astro', 'src/components/blocks/Section.astro', 'src/components/blocks/Cta.astro'],
  );
  assert.deepEqual(
    tag.copies.map((copy) => [copy.key, copy.outcome.kind, copy.outcome.component?.name]),
    [
      ['hero', 'component', 'Hero'],
      ['section', 'component', 'Section'],
      ['cta', 'component', 'Cta'],
      ['gallery', 'none', undefined],
    ],
  );
  assert.equal(tag.copies[3].outcome.reason, 'missing-key');
  const hero = tag.copies[0];
  assert.deepEqual(
    hero.props.map((prop) => prop.name),
    ['title', 'subtitle', 'image', 'button'],
    'the rest of the item, without _type',
  );
  assert.deepEqual(hero.props[0].origin, { file: 'src/content/home.json', pointer: ['sections', 0, 'title'] });
  assert.deepEqual(hero.propsOrigin, { file: 'src/content/home.json', pointer: ['sections', 0] }, 'a prop the item leaves out is written here');
  // The canvas draws three copies: the gallery renders nothing, so the third copy on the canvas is the Cta.
  assert.equal(renderedCopies(tag).length, 3);
  assert.equal(copyAtOccurrence(tag, 2).outcome.component.name, 'Cta');
  assert.equal(copyAtOccurrence(tag, 3), undefined);
  assert.equal(copyAtOccurrence(tag, -1), undefined);
});

test('the lookup map, wherever it is defined', async (context) => {
  const cases = {
    'imported through an alias, with the keyof cast': [{ 'src/components/blocks/index.ts': DEFAULT_MAP }, 'import { blocks } from "@/components/blocks";'],
    'imported by a relative path': [{ 'src/components/blocks/index.ts': DEFAULT_MAP }, 'import { blocks } from "../components/blocks/index.ts";'],
    'defined in the page': [
      {},
      'import Hero from "@/components/blocks/Hero.astro";\nimport Section from "@/components/blocks/Section.astro";\nimport Cta from "@/components/blocks/Cta.astro";\nconst blocks = { hero: Hero, section: Section, cta: Cta } as const;',
    ],
    'an export default': [
      { 'src/components/blocks/map.ts': DEFAULT_MAP.replace('export const blocks =', 'export default') },
      'import blocks from "@/components/blocks/map";',
    ],
    'as const and satisfies': [
      { 'src/components/blocks/index.ts': DEFAULT_MAP.replace('};', '} as const satisfies Record<string, unknown>;') },
      'import { blocks } from "@/components/blocks";',
    ],
    're-exported through an index': [
      { 'src/components/blocks/map.ts': DEFAULT_MAP, 'src/components/blocks/index.ts': 'export { blocks } from "./map";\n' },
      'import { blocks } from "@/components/blocks";',
    ],
    're-exported through export *': [
      { 'src/components/blocks/map.ts': DEFAULT_MAP, 'src/components/blocks/index.ts': 'export * from "./map";\n' },
      'import { blocks } from "@/components/blocks";',
    ],
    'renamed on export and import': [
      { 'src/components/blocks/index.ts': DEFAULT_MAP.replace('export const blocks', 'const map') + 'export { map as registry };\n' },
      'import { registry as blocks } from "@/components/blocks";',
    ],
    'string and computed keys': [
      {
        'src/components/blocks/index.ts':
          'import Hero from "./Hero.astro";\nimport Section from "./Section.astro";\nimport Cta from "./Cta.astro";\nconst CTA = "cta";\nexport const blocks = { "hero": Hero, [`section`]: Section, [CTA]: Cta };\n',
      },
      'import { blocks } from "@/components/blocks";',
    ],
    'spread from another map': [
      {
        'src/components/blocks/index.ts':
          'import Hero from "./Hero.astro";\nimport Section from "./Section.astro";\nimport Cta from "./Cta.astro";\nconst base = { hero: Hero, section: Section };\nexport const blocks = { ...base, cta: Cta };\n',
      },
      'import { blocks } from "@/components/blocks";',
    ],
  };
  for (const [name, [files, imports]] of Object.entries(cases)) {
    await context.test(name, () => {
      const root = project({ ...files, ...page(`${imports}\nimport home from "@/content/home.json";`, LOOP) });
      assert.deepEqual(outcomes(root), ['Hero', 'Section', 'Cta']);
    });
  }
});

test('a namespace import of an index of re-exported components, keyed by export name', () => {
  const root = project({
    'src/components/blocks/index.ts':
      'export { default as Hero } from "./Hero.astro";\nexport { default as Section } from "./Section.astro";\nexport { default as Cta } from "./Cta.astro";\n',
    ...page('import * as blocks from "@/components/blocks";\nimport home from "@/content/home.json";', LOOP, {
      sections: [{ _type: 'Hero' }, { _type: 'Section' }, { _type: 'Cta' }, { _type: 'Nope' }],
    }),
  });
  assert.deepEqual(outcomes(root), ['Hero', 'Section', 'Cta', 'none']);
});

test('a Map, a function, a switch and a glob are lookups too', async (context) => {
  const imports =
    'import Hero from "@/components/blocks/Hero.astro";\nimport Section from "@/components/blocks/Section.astro";\nimport Cta from "@/components/blocks/Cta.astro";\nimport home from "@/content/home.json";';
  const cases = {
    'a Map read with get': [
      `${imports}\nconst blocks = new Map([["hero", Hero], ["section", Section], ["cta", Cta]]);`,
      '{home.sections.map((section) => { const Block = blocks.get(section._type); return Block && <Block {...section} />; })}',
    ],
    'a function returning from a switch': [
      `${imports}\nfunction getBlock(type: string) {\n  switch (type) {\n    case "hero": return Hero;\n    case "section": return Section;\n    case "cta":\n      return Cta;\n    default: return undefined;\n  }\n}`,
      '{home.sections.map((section) => { const Block = getBlock(section._type); return Block ? <Block {...section} /> : null; })}',
    ],
    'an arrow function indexing a map': [
      `${imports}\nconst map = { hero: Hero, section: Section, cta: Cta };\nconst resolveBlock = (type) => map[type];`,
      '{home.sections.map((section) => { const Block = resolveBlock(section._type); if (!Block) return null; return <Block {...section} />; })}',
    ],
    'an imported function with an if chain': [
      `import { resolveBlock } from "@/lib/blocks";\nimport home from "@/content/home.json";`,
      '{home.sections.map((section) => { const Block = resolveBlock(section._type); return Block ? <Block {...section} /> : null; })}',
    ],
    'an eager glob keyed by path': [
      'import home from "@/content/home.json";\nconst modules = import.meta.glob("../components/blocks/*.astro", { eager: true });',
      '{home.sections.map(({ _type, ...props }) => { const Block = modules[`../components/blocks/${_type.charAt(0).toUpperCase() + _type.slice(1)}.astro`]?.default; return Block ? <Block {...props} /> : null; })}',
    ],
    'a glob turned into a map by file name': [
      'import home from "@/content/home.json";\nconst modules = import.meta.glob("/src/components/blocks/*.astro", { eager: true });\nconst blocks = Object.fromEntries(Object.entries(modules).map(([file, module]) => [file.split("/").pop().replace(/\\.astro$/, "").toLowerCase(), module.default]));',
      LOOP,
    ],
  };
  for (const [name, [frontmatter, template]] of Object.entries(cases)) {
    await context.test(name, () => {
      const root = project({
        'src/lib/blocks.ts':
          'import Hero from "@/components/blocks/Hero.astro";\nimport Section from "@/components/blocks/Section.astro";\nimport Cta from "@/components/blocks/Cta.astro";\nexport function resolveBlock(type: string) {\n  if (type === "hero") return Hero;\n  if (type === "section") { return Section; }\n  return type === "cta" ? Cta : undefined;\n}\n',
        ...page(frontmatter, template),
      });
      assert.deepEqual(outcomes(root), ['Hero', 'Section', 'Cta']);
    });
  }
});

test('fallbacks and choices pick the component the page would', async (context) => {
  const imports =
    'import Hero from "@/components/blocks/Hero.astro";\nimport Fallback from "@/components/blocks/Fallback.astro";\nimport home from "@/content/home.json";\nconst blocks = { hero: Hero };';
  const data = { sections: [{ _type: 'hero' }, { _type: 'other' }] };
  const cases = {
    '?? a fallback': '{home.sections.map((s) => { const Block = blocks[s._type] ?? Fallback; return <Block {...s} />; })}',
    '|| a fallback': '{home.sections.map((s) => { const Block = blocks[s._type] || Fallback; return <Block {...s} />; })}',
    'a ternary on the key': '{home.sections.map((s) => { const Block = s._type === "hero" ? Hero : Fallback; return <Block {...s} />; })}',
    'optional chaining on the map': '{home.sections.map((s) => { const Block = blocks?.[s?._type] ?? Fallback; return <Block {...s} />; })}',
  };
  for (const [name, template] of Object.entries(cases)) {
    await context.test(name, () => {
      assert.deepEqual(outcomes(project(page(imports, template, data))), ['Hero', 'Fallback']);
    });
  }
});

test('the type field may have any name, or sit deeper in the item', async (context) => {
  const imports = 'import { blocks } from "@/components/blocks";\nimport home from "@/content/home.json";';
  for (const field of ['type', 'component', 'blockType', '__component', '_template', 'kind']) {
    await context.test(field, () => {
      const data = { sections: SECTIONS.sections.map(({ _type, ...rest }) => ({ [field]: _type, ...rest })) };
      const template = `{home.sections.map(({ ${field}: key, ...props }) => { const Block = blocks[key]; return Block ? <Block {...props} /> : null; })}`;
      assert.deepEqual(outcomes(project({ 'src/components/blocks/index.ts': DEFAULT_MAP, ...page(imports, template, data) })), ['Hero', 'Section', 'Cta']);
    });
  }
  await context.test('section.block.type', () => {
    const data = { sections: [{ block: { type: 'cta' }, label: 'Go' }] };
    const template = '{home.sections.map((section) => { const Block = blocks[section.block.type]; return <Block {...section} />; })}';
    assert.deepEqual(outcomes(project({ 'src/components/blocks/index.ts': DEFAULT_MAP, ...page(imports, template, data) })), ['Cta']);
  });
});

test('props: the rest of the item, the item, a field of it, and explicit props mixed with a spread', async (context) => {
  const imports = 'import { blocks } from "@/components/blocks";\nimport home from "@/content/home.json";';
  const data = { sections: [{ _type: 'hero', props: { title: 'Inner' }, title: 'Outer', tone: 'dark' }] };
  const propsOf = (template) => {
    const reply = read(project({ 'src/components/blocks/index.ts': DEFAULT_MAP, ...page(imports, template, data) }));
    const [copy] = reply.tags[0].copies;
    return {
      props: Object.fromEntries(copy.props.map((prop) => [prop.name, [prop.value, prop.origin?.pointer.join('/')]])),
      home: copy.propsOrigin?.pointer.join('/'),
    };
  };
  await context.test('{...section}', () => {
    const read = propsOf('{home.sections.map((section) => { const Block = blocks[section._type]; return <Block {...section} />; })}');
    assert.deepEqual(read.props.title, ['Outer', 'sections/0/title']);
    assert.equal(read.home, 'sections/0');
  });
  await context.test('{...section.props}', () => {
    const read = propsOf('{home.sections.map((section) => { const Block = blocks[section._type]; return <Block {...section.props} />; })}');
    assert.deepEqual(read.props, { title: ['Inner', 'sections/0/props/title'] });
    assert.equal(read.home, 'sections/0/props');
  });
  await context.test('explicit after a spread wins, a literal has no origin', () => {
    const read = propsOf(
      '{home.sections.map(({ _type, ...rest }) => { const Block = blocks[_type]; return <Block {...rest} title={rest.props.title} size="lg" featured />; })}',
    );
    assert.deepEqual(read.props.title, ['Inner', 'sections/0/props/title']);
    assert.deepEqual(read.props.size, ['lg', undefined]);
    assert.deepEqual(read.props.featured, [true, undefined]);
    assert.deepEqual(read.props.tone, ['dark', 'sections/0/tone']);
  });
});

test('a tag written as the item’s own field, from a list in the frontmatter', () => {
  const root = project(
    page(
      'import Hero from "@/components/blocks/Hero.astro";\nimport Cta from "@/components/blocks/Cta.astro";\nconst sections = [{ component: Hero, props: { title: "A" } }, { component: Cta, props: { label: "B" } }];',
      '{sections.map((section) => <section.component {...section.props} />)}',
    ),
  );
  assert.deepEqual(outcomes(root), ['Hero', 'Cta']);
});

test('loop forms: filtered, entries, index arguments, conditional returns and nested loops', async (context) => {
  const imports = 'import { blocks } from "@/components/blocks";\nimport home from "@/content/home.json";';
  const withMap = (frontmatter, template, data) => project({ 'src/components/blocks/index.ts': DEFAULT_MAP, ...page(frontmatter, template, data) });
  await context.test('.filter().map()', () => {
    const data = { sections: [{ _type: 'hero', hidden: true }, { _type: 'section' }, { _type: 'cta' }] };
    const root = withMap(imports, '{home.sections.filter((s) => !s.hidden).map((s) => { const Block = blocks[s._type]; return <Block {...s} />; })}', data);
    assert.deepEqual(outcomes(root), ['Section', 'Cta']);
    const [tag] = read(root).tags;
    assert.deepEqual(
      tag.copies[0].props.find((prop) => prop.name === '_type').origin.pointer,
      ['sections', 1, '_type'],
      'a filtered item keeps its place in the file',
    );
  });
  await context.test('Object.entries of a keyed object', () => {
    const data = { sections: { intro: { _type: 'hero' }, end: { _type: 'cta' } } };
    const root = withMap(
      imports,
      '{Object.entries(home.sections).map(([id, section]) => { const Block = blocks[section._type]; return <Block id={id} {...section} />; })}',
      data,
    );
    assert.deepEqual(outcomes(root), ['Hero', 'Cta']);
  });
  await context.test('index and list arguments', () => {
    const root = withMap(imports, '{home.sections.map((s, i, all) => { const Block = blocks[all[i]._type]; return <Block {...s} />; })}');
    assert.deepEqual(outcomes(root), ['Hero', 'Section', 'Cta']);
  });
  await context.test('&& in an expression body', () => {
    const root = withMap(imports, '{home.sections.map((s) => blocks[s._type] && <Dynamic {...s} />)}');
    // `<Dynamic>` names nothing the loop declares: the reader cannot say what it is, and says nothing.
    assert.deepEqual(read(root).tags, []);
  });
  await context.test('nested loops', () => {
    const data = { pages: [{ sections: [{ _type: 'hero' }, { _type: 'cta' }] }, { sections: [{ _type: 'section' }] }] };
    const root = withMap(
      imports,
      '{home.pages.map((p) => p.sections.map(({ _type, ...props }) => { const Block = blocks[_type]; return <Block {...props} />; }))}',
      data,
    );
    assert.deepEqual(outcomes(root), ['Hero', 'Cta', 'Section']);
    assert.deepEqual(
      read(root).tags[0].copies.map((copy) => copy.iterations),
      [
        [0, 0],
        [0, 1],
        [1, 0],
      ],
    );
  });
});

test('negative space: what cannot be read is unresolved, never a guess', async (context) => {
  const imports = 'import { blocks } from "@/components/blocks";\nimport home from "@/content/home.json";';
  await context.test('a key the map does not have renders nothing', () => {
    const root = project({ 'src/components/blocks/index.ts': DEFAULT_MAP, ...page(imports, LOOP, { sections: [{ _type: 'gone' }] }) });
    const [copy] = read(root).tags[0].copies;
    assert.equal(copy.outcome.kind, 'none');
    assert.equal(copy.outcome.reason, 'missing-key');
    assert.equal(copy.key, 'gone');
  });
  await context.test('a map built by a call the reader does not follow keeps the key, as a hint', () => {
    const root = project({
      'src/components/blocks/index.ts': 'import { load } from "some-package";\nexport const blocks = load();\n',
      ...page(imports, LOOP),
    });
    const [tag] = read(root).tags;
    assert.deepEqual(tag.candidates, []);
    assert.deepEqual(
      tag.copies.map((copy) => [copy.key, copy.outcome.kind, copy.outcome.reason]),
      [
        ['hero', 'unresolved', 'unreadable-lookup'],
        ['section', 'unresolved', 'unreadable-lookup'],
        ['cta', 'unresolved', 'unreadable-lookup'],
      ],
    );
  });
  await context.test('a map that is not an object', () => {
    const root = project({ 'src/components/blocks/index.ts': 'export const blocks = "hero";\n', ...page(imports, LOOP) });
    for (const copy of read(root).tags[0].copies) {
      assert.notEqual(copy.outcome.kind, 'component');
    }
  });
  await context.test('a circular re-export ends', () => {
    const root = project({
      'src/components/blocks/index.ts': 'export * from "./other";\n',
      'src/components/blocks/other.ts': 'export * from "./index";\n',
      ...page(imports, LOOP),
    });
    for (const copy of read(root).tags[0].copies) {
      assert.equal(copy.outcome.kind, 'unresolved');
    }
  });
  await context.test('a binding that refers to itself ends', () => {
    const root = project({ ...page('import home from "@/content/home.json";\nconst a = b;\nconst b = a;\nconst blocks = a;', LOOP) });
    for (const copy of read(root).tags[0].copies) {
      assert.equal(copy.outcome.kind, 'unresolved');
    }
  });
  await context.test('a recursive function ends', () => {
    const root = project({
      'src/components/blocks/index.ts': DEFAULT_MAP,
      ...page(
        `${imports}\nfunction pick(type) { return pick(type); }`,
        '{home.sections.map((s) => { const Block = pick(s._type); return <Block {...s} />; })}',
      ),
    });
    assert.deepEqual(read(root).tags, [], 'nothing about it is a component or a lookup');
  });
  await context.test('an import that resolves nowhere', () => {
    const root = project(page('import { blocks } from "@/components/missing";\nimport home from "@/content/home.json";', LOOP));
    assert.deepEqual(
      read(root).tags[0].copies.map((copy) => copy.outcome.reason),
      ['unreadable-lookup', 'unreadable-lookup', 'unreadable-lookup'],
    );
  });
  await context.test('a list built where the reader cannot follow is not the empty literal it was declared as', () => {
    const root = project({
      'src/components/blocks/index.ts': DEFAULT_MAP,
      ...page(
        `${imports}\nconst sections = [];\nwhile (sections.length < home.sections.length) {\n  sections.push(home.sections[sections.length]);\n}`,
        '{sections.map(({ _type, ...props }) => { const Block = blocks[_type]; return <Block {...props} />; })}',
      ),
    });
    const [tag] = read(root).tags;
    assert.equal(tag.copies, undefined, 'the items cannot be listed');
    assert.deepEqual(
      tag.candidates.map((ref) => ref.name),
      ['Hero', 'Section', 'Cta'],
      'what the tag can be is still known',
    );
  });
  await context.test('a collection the reader cannot list', () => {
    const root = project({
      'src/components/blocks/index.ts': DEFAULT_MAP,
      ...page(
        `import { getCollection } from "astro:content";\n${imports}\nconst sections = await getCollection("sections");`,
        '{sections.map(({ data }) => { const Block = blocks[data._type]; return <Block {...data} />; })}',
      ),
    });
    const [tag] = read(root).tags;
    assert.equal(tag.copies, undefined);
    assert.equal(tag.candidates.length, 3);
  });
  await context.test('a component reading its sections from Astro.props', () => {
    const root = project({
      'src/components/blocks/index.ts': DEFAULT_MAP,
      'src/components/Page.astro':
        '---\nimport { blocks } from "@/components/blocks";\nconst { sections } = Astro.props;\n---\n{sections.map((s) => { const Block = blocks[s._type]; return <Block {...s} />; })}\n',
    });
    const [tag] = read(root, 'src/components/Page.astro').tags;
    assert.equal(tag.copies, undefined);
    assert.equal(tag.candidates.length, 3);
  });
  await context.test('an element tag stays an element', () => {
    const root = project({ 'src/pages/index.astro': '---\nconst { level = 2 } = Astro.props;\nconst Tag = `h${level}`;\n---\n<Tag>Title</Tag>\n' });
    assert.deepEqual(read(root).tags, []);
  });
});

test('a pointer reads and writes the value it names, and never invents containers', () => {
  const data = { sections: [{ title: 'A' }, { title: 'B' }] };
  assert.equal(dataAtPointer(data, ['sections', 1, 'title']), 'B');
  assert.equal(dataAtPointer(data, ['sections', 5, 'title']), undefined);
  const written = dataWithPointer(data, ['sections', 1, 'title'], 'C');
  assert.deepEqual(written, { sections: [{ title: 'A' }, { title: 'C' }] });
  assert.equal(written.sections[0], data.sections[0], 'what the write does not touch is shared');
  assert.deepEqual(data.sections[1], { title: 'B' }, 'the original is unchanged');
  assert.deepEqual(
    dataWithPointer(data, ['sections', 0, 'subtitle'], 'new'),
    { sections: [{ title: 'A', subtitle: 'new' }, { title: 'B' }] },
    'a missing last field is added',
  );
  assert.equal(dataWithPointer(data, ['sections', 9, 'title'], 'x'), undefined);
  assert.equal(dataWithPointer(data, ['sections', 0, 'deep', 'title'], 'x'), undefined);
  assert.equal(dataWithPointer(data, ['sections', 'zero'], 'x'), undefined);
  // Writing nothing into an object deletes the key, so the component's default applies again; never an empty value.
  const cleared = dataWithPointer({ sections: [{ title: 'A', theme: 'light', body: 'b' }] }, ['sections', 0, 'theme'], undefined);
  assert.deepEqual(cleared, { sections: [{ title: 'A', body: 'b' }] });
  assert.equal(Object.hasOwn(cleared.sections[0], 'theme'), false);
  assert.deepEqual(Object.keys(cleared.sections[0]), ['title', 'body'], 'the other keys keep their order');
  assert.deepEqual(dataWithPointer(data, ['sections', 0, 'absent'], undefined), data, 'clearing an absent key changes nothing');
});

test('the wire parser refuses a reply that breaks the contract', () => {
  const good = {
    tags: [{ path: '0.1', name: 'Block', candidates: [], copies: [{ iterations: [0], outcome: { kind: 'none', reason: 'missing-key' }, props: [] }] }],
  };
  assert.equal(parseDynamicComponentsReply(good).tags.length, 1);
  const bad = [
    { tags: [{ ...good.tags[0], path: 'n0.1' }] },
    { tags: [{ ...good.tags[0], copies: [{ ...good.tags[0].copies[0], outcome: { kind: 'maybe' } }] }] },
    { tags: [{ ...good.tags[0], copies: [{ ...good.tags[0].copies[0], outcome: { kind: 'none', reason: 'because' } }] }] },
    { tags: [{ ...good.tags[0], copies: [{ ...good.tags[0].copies[0], iterations: [-1] }] }] },
    { tags: [{ ...good.tags[0], candidates: [{ name: 'Hero' }] }] },
    { tags: 'none' },
  ];
  for (const reply of bad) {
    assert.throws(() => parseDynamicComponentsReply(reply));
  }
});

test('a glob lists the files its pattern matches, keyed as written', () => {
  const root = project({ 'src/components/blocks/deep/Inner.astro': '<div />\n' });
  const page = path.join(root, 'src/pages/index.astro');
  const keys = (pattern) => globFiles(root, page, pattern).map((match) => match.key);
  assert.deepEqual(keys('../components/blocks/*.astro'), [
    '../components/blocks/Cta.astro',
    '../components/blocks/Fallback.astro',
    '../components/blocks/Hero.astro',
    '../components/blocks/Section.astro',
  ]);
  assert.deepEqual(keys('/src/components/**/*.astro').length, 5);
  assert.deepEqual(keys('/src/components/blocks/{Hero,Cta}.astro'), ['/src/components/blocks/Cta.astro', '/src/components/blocks/Hero.astro']);
  assert.deepEqual(keys('components/*.astro'), [], 'a bare pattern is a package, not the project');
});

test('a wrapper component told which component to render', async (context) => {
  const imports = 'import Dynamic from "@/components/Dynamic.astro";\nimport { blocks } from "@/components/blocks";\nimport home from "@/content/home.json";';
  const files = {
    'src/components/blocks/index.ts': DEFAULT_MAP,
    'src/components/Dynamic.astro': '---\nconst { component: Component, ...rest } = Astro.props;\n---\n<Component {...rest} />\n',
  };
  for (const [name, template] of Object.entries({
    'component={Block}': '{home.sections.map(({ _type, ...props }) => <Dynamic component={blocks[_type]} {...props} />)}',
    'as={Block}': '{home.sections.map((section) => { const Block = blocks[section._type]; return <Dynamic as={Block} title="x" {...section} />; })}',
  })) {
    await context.test(name, () => {
      const root = project({ ...files, ...page(imports, template) });
      assert.deepEqual(outcomes(root), ['Hero', 'Section', 'Cta']);
      const props = read(root).tags[0].copies[0].props.map((prop) => prop.name);
      assert.ok(!props.includes('component') && !props.includes('as'), 'the wrapper’s own attribute is not a prop');
    });
  }
  await context.test('a wrapper given something that is no component stays as it is', () => {
    const root = project({ ...files, ...page(imports, '{home.sections.map((s) => <Dynamic component={s.title} />)}') });
    assert.deepEqual(read(root).tags, []);
  });
});

test('a list the frontmatter builds: for…of, for, forEach, push and continue', async (context) => {
  const imports = 'import { blocks } from "@/components/blocks";\nimport home from "@/content/home.json";';
  const template = '{sections.map(({ _type, ...props }) => { const Block = blocks[_type]; return Block ? <Block {...props} /> : null; })}';
  const data = {
    sections: [
      { _type: 'hero', title: 'A' },
      { _type: 'section', hidden: true },
      { _type: 'cta', label: 'C' },
    ],
  };
  const cases = {
    'for…of with continue': 'const sections = [];\nfor (const section of home.sections) {\n  if (section.hidden) continue;\n  sections.push(section);\n}',
    'for with an index':
      'const sections = [];\nfor (let i = 0; i < home.sections.length; i++) {\n  const section = home.sections[i];\n  if (!section.hidden) {\n    sections.push({ ...section });\n  }\n}',
    forEach: 'const sections = [];\nhome.sections.forEach((section) => {\n  if (!section.hidden) sections.push(section);\n});',
    'a literal then spread pushes': 'const sections = [home.sections[0]];\nsections.push(...home.sections.slice(2));',
  };
  for (const [name, code] of Object.entries(cases)) {
    await context.test(name, () => {
      const root = project({ 'src/components/blocks/index.ts': DEFAULT_MAP, ...page(`${imports}\n${code}`, template, data) });
      assert.deepEqual(outcomes(root), ['Hero', 'Cta']);
      const title = read(root).tags[0].copies[0].props.find((prop) => prop.name === 'title');
      assert.deepEqual(title.origin, { file: 'src/content/home.json', pointer: ['sections', 0, 'title'] }, 'a pushed item keeps its place in the file');
    });
  }
  await context.test('a push under a condition the reader cannot decide leaves the list unknown', () => {
    const root = project({
      'src/components/blocks/index.ts': DEFAULT_MAP,
      ...page(`${imports}\nconst sections = [];\nfor (const s of home.sections) {\n  if (Math.random() > 0.5) sections.push(s);\n}`, template, data),
    });
    assert.equal(read(root).tags[0].copies, undefined);
  });
  await context.test('a list replaced after it is declared is unknown', () => {
    const root = project({
      'src/components/blocks/index.ts': DEFAULT_MAP,
      ...page(`${imports}\nlet sections = [];\nsections = load();`, template, data),
    });
    assert.equal(read(root).tags[0].copies, undefined);
  });
});

test('a content collection and Astro.props, read as the CMS reads them', async (context) => {
  const imports = 'import { getCollection, getEntry, render } from "astro:content";\nimport { blocks } from "@/components/blocks";';
  const entries = [
    { id: 'one', file: 'src/content/sections/one.json', locator: [], data: { _type: 'hero', title: 'One' }, body: undefined },
    { id: 'two', file: 'src/content/sections/two.md', locator: [], data: { _type: 'cta', label: 'Two' }, body: 'Hi' },
    { id: 'three', file: 'src/content/sections/three.json', locator: [], data: { _type: 'section', draft: true }, body: undefined },
  ];
  const withEntries = { collections: new Map([['sections', entries]]), astroProps: undefined };
  const files = { 'src/components/blocks/index.ts': DEFAULT_MAP };
  await context.test('getCollection with a filter', () => {
    const root = project({
      ...files,
      ...page(
        `${imports}\nconst sections = await getCollection("sections", ({ data }) => !data.draft);`,
        '{sections.map(({ data }) => { const Block = blocks[data._type]; return <Block {...data} />; })}',
      ),
    });
    assert.deepEqual(outcomes(root, undefined, withEntries), ['Hero', 'Cta']);
    const [hero, cta] = read(root, undefined, withEntries).tags[0].copies;
    assert.deepEqual(hero.props.find((prop) => prop.name === 'title').origin, { file: 'src/content/sections/one.json', pointer: ['title'] });
    assert.equal(cta.props.find((prop) => prop.name === 'label').origin, undefined, 'a Markdown entry is read, not written');
  });
  await context.test('getEntry', () => {
    const root = project({
      ...files,
      ...page(`${imports}\nconst entry = await getEntry("sections", "two");\nconst Block = blocks[entry.data._type];`, '<Block {...entry.data} />'),
    });
    assert.deepEqual(outcomes(root, undefined, withEntries), ['Cta']);
  });
  await context.test('an entry’s Content from render', () => {
    const root = project({
      ...files,
      ...page(
        `${imports}\nconst entries = await getCollection("sections");`,
        '{entries.map(async (entry) => { const { Content } = await render(entry); return <Content />; })}',
      ),
    });
    const [tag] = read(root, undefined, withEntries).tags;
    assert.deepEqual(
      tag.copies.map((copy) => copy.outcome.component.file),
      entries.map((entry) => entry.file),
    );
  });
  await context.test('a collection the CMS could not list stays unknown', () => {
    const root = project({
      ...files,
      ...page(
        `${imports}\nconst sections = await getCollection("other");`,
        '{sections.map(({ data }) => { const Block = blocks[data._type]; return <Block />; })}',
      ),
    });
    assert.equal(read(root, undefined, withEntries).tags[0].copies, undefined);
  });
  await context.test('Astro.props from the instance being edited', () => {
    const root = project({
      ...files,
      'src/components/Page.astro':
        '---\nimport { blocks } from "@/components/blocks";\nconst { sections } = Astro.props;\n---\n{sections.map((s) => { const Block = blocks[s._type]; return <Block {...s} />; })}\n',
    });
    const astroProps = { sections: [{ _type: 'cta', label: 'Go' }, { _type: 'hero' }] };
    assert.deepEqual(outcomes(root, 'src/components/Page.astro', { collections: new Map(), astroProps }), ['Cta', 'Hero']);
    assert.equal(read(root, 'src/components/Page.astro').tags[0].copies, undefined, 'without an instance, the items are unknown');
  });
});

// Where a bound value is really kept (src/editor/dataHome/), so the data
// picker's Edit row can open the visual manager for it instead of the code.
//
//   node test/renderer/editor/dataHome.test.js
//
// Method: a table of pages and modules held in memory, read through a fake
// reader that records every read, so each case can say both what the resolver
// answered and what it was allowed to look at. Positive cases cover each
// destination (frontmatter literal, content collection directly and through a
// wrapper two files deep, a filter, a web source, Sanity's GROQ, Payload, a JSON
// import, a data module's export, a loop item); negative cases cover everything
// that must fall back to code: dynamic calls, unknown collections, unconnected
// CMSs, shadowed names, cycles, files too large, a walk past the hop limit, and
// imports that try to leave the project, which must be refused before any read.

const assert = require('node:assert/strict');
const load = require('../../helpers/rendererModule');
const { resolveDataHome } = load('src/editor/dataHome/resolveDataHome.ts');
const { specifierKind, isProjectFile, isDataFile } = load('src/editor/dataHome/dataHomePaths.ts');

const PAGE = 'src/pages/index.astro';

// A fake host: `files` maps project-relative paths to text; a spec resolves relative to the importer, or through `@/`.
function readerOf(files) {
  const reads = [];
  const resolve = (fromFile, spec) => {
    const base = spec.startsWith('@/') ? ['src'] : fromFile.split('/').slice(0, -1);
    const parts = [...base];
    for (const part of (spec.startsWith('@/') ? spec.slice(2) : spec).split('/')) {
      if (part === '..') {
        parts.pop();
      } else if (part !== '.' && part !== '') {
        parts.push(part);
      }
    }
    const joined = parts.join('/');
    return [joined, `${joined}.ts`, `${joined}.js`].find((candidate) => files[candidate] !== undefined);
  };
  return {
    reads,
    read: async (fromFile, spec) => {
      reads.push(spec);
      const file = resolve(fromFile, spec);
      return file === undefined ? { kind: 'missing' } : { kind: 'read', file, text: files[file] };
    },
    locate: async (fromFile, spec) => {
      reads.push(`locate:${spec}`);
      const file = resolve(fromFile, spec);
      return file === undefined ? { kind: 'missing' } : { kind: 'found', file };
    },
  };
}

const knownCollections = {
  kind: 'known',
  list: [
    { name: 'services', sourceKind: 'content-collection' },
    { name: 'team', sourceKind: 'data-file' },
    { name: 'posts', sourceKind: 'rest-api' },
  ],
};
const sanity = { id: 'sanity-1', kind: 'sanity' };
const payload = { id: 'payload-1', kind: 'payload' };

async function resolve(frontmatter, name, files = {}, extra = {}) {
  const reader = readerOf(files);
  const home = await resolveDataHome(
    {
      name,
      file: PAGE,
      frontmatter,
      loops: extra.loops ?? [],
      collections: extra.collections ?? knownCollections,
      connections: extra.connections ?? [sanity, payload],
    },
    reader,
  );
  return { home, reads: reader.reads };
}

const contentModule = `import { getCollection } from 'astro:content';
export async function getServices() {
  const all = await getCollection('services');
  return all.sort((a, b) => a.data.order - b.data.order);
}`;

const cases = [
  {
    title: 'a literal array in the frontmatter is the Frontmatter manager’s variable',
    frontmatter: `const species = ['Dogs', 'Cats', 'Birds'];`,
    name: 'species',
    expect: { kind: 'frontmatter-variable', name: 'species', file: PAGE, reason: 'literal' },
  },
  {
    title: 'a literal object with `as const` is a frontmatter variable too',
    frontmatter: `const site = { title: 'Pets', links: [{ href: '/', label: 'Home' }], year: -1 } as const;`,
    name: 'site',
    expect: { kind: 'frontmatter-variable', name: 'site', file: PAGE, reason: 'literal' },
  },
  {
    title: 'an imported function is followed to the getCollection it calls',
    frontmatter: `import { getServices } from '@/utils/content';\nconst services = await getServices();`,
    name: 'services',
    files: { 'src/utils/content.ts': contentModule },
    expect: { kind: 'content-collection', collection: 'services', file: 'src/utils/content.ts', reason: 'get-collection' },
  },
  {
    title: 'a wrapper two files deep still reaches the collection',
    frontmatter: `import { getServices } from '../utils/content';\nconst services = await getServices();`,
    name: 'services',
    files: {
      'src/utils/content.ts': `import { loadServices } from './services';\nexport async function getServices() { return (await loadServices()).slice(0, 6); }`,
      'src/utils/services.ts': `import { getCollection } from 'astro:content';\nexport const loadServices = async () => getCollection('services', ({ data }) => data.published);`,
    },
    expect: { kind: 'content-collection', collection: 'services', file: 'src/utils/services.ts', reason: 'get-collection' },
  },
  {
    title: 'getCollection with a filter in the frontmatter, through a local name',
    frontmatter: `import { getCollection } from 'astro:content';\nconst all = await getCollection('services', ({ data }) => !data.draft);\nconst services = all.filter((s) => s.data.featured);`,
    name: 'services',
    expect: { kind: 'content-collection', collection: 'services', file: PAGE, reason: 'get-collection' },
  },
  {
    title: 'a collection fed by a REST source opens as a web source',
    frontmatter: `import { getCollection } from 'astro:content';\nconst posts = await getCollection('posts');`,
    name: 'posts',
    expect: { kind: 'remote-source', collection: 'posts', sourceKind: 'rest-api', file: PAGE, reason: 'get-collection' },
  },
  {
    title: 'a Sanity client fetch of a GROQ constant names the document type',
    frontmatter: `import { sanityClient } from 'sanity:client';\nconst QUERY = '*[_type == "service"] | order(order asc)';\nconst services = await sanityClient.fetch(QUERY);`,
    name: 'services',
    expect: { kind: 'cms', system: 'sanity', connectionId: 'sanity-1', collection: 'service', file: PAGE, reason: 'groq-query' },
  },
  {
    title: 'a Sanity query in a module, through an imported function',
    frontmatter: `import { getPastors } from '@/sanity/queries';\nconst pastors = await getPastors();`,
    name: 'pastors',
    files: {
      'src/sanity/queries.ts': `import { sanityClient } from 'sanity:client';\nimport { defineQuery } from 'groq';\nconst PASTORS = defineQuery(\`*[_type == "pastor"]\`);\nexport async function getPastors() { return sanityClient.fetch(PASTORS); }`,
    },
    expect: { kind: 'cms', system: 'sanity', connectionId: 'sanity-1', collection: 'pastor', file: 'src/sanity/queries.ts', reason: 'groq-query' },
  },
  {
    title: 'Payload’s find names its collection',
    frontmatter: `import { payload } from '@/lib/payload';\nconst { docs: services } = await payload.find({ collection: 'services' });\nconst list = await payload.find({ collection: 'services', limit: 6 });`,
    name: 'list',
    expect: { kind: 'cms', system: 'payload', connectionId: 'payload-1', collection: 'services', file: PAGE, reason: 'payload-find' },
  },
  {
    title: 'a JSON import is a data file, located without being read',
    frontmatter: `import services from '../data/services.json';`,
    name: 'services',
    files: { 'src/data/services.json': '[]' },
    expect: { kind: 'data-file', file: 'src/data/services.json', exportName: undefined, reason: 'data-import' },
    reads: ['locate:../data/services.json'],
  },
  {
    title: 'a literal exported from a data module is that module’s export',
    frontmatter: `import { NAV } from '@/consts';`,
    name: 'NAV',
    files: { 'src/consts.ts': `export const NAV = [{ href: '/', label: 'Home' }];` },
    expect: { kind: 'data-file', file: 'src/consts.ts', exportName: 'NAV', reason: 'data-module-literal' },
  },
  {
    title: 'a loop item goes to the loop’s list',
    frontmatter: `import { getServices } from '@/utils/content';\nconst services = await getServices();`,
    name: 'service',
    files: { 'src/utils/content.ts': contentModule },
    loops: [{ item: 'service', list: 'services.slice(0, 3)' }],
    expect: { kind: 'content-collection', collection: 'services', file: 'src/utils/content.ts', reason: 'get-collection' },
  },
  // Negative space: each falls back to code, and says why.
  {
    title: 'a dynamic collection name is code',
    frontmatter: `import { getCollection } from 'astro:content';\nconst kind = Astro.params.kind;\nconst items = await getCollection(kind);`,
    name: 'items',
    expect: { kind: 'code-only', file: PAGE, reason: 'dynamic' },
  },
  {
    title: 'an unknown fetch is code',
    frontmatter: `const response = await fetch('https://api.example.com/services');\nconst services = await response.json();`,
    name: 'services',
    expect: { kind: 'code-only', file: PAGE, reason: 'remote-fetch' },
  },
  {
    title: 'a ternary is code',
    frontmatter: `const a = [1];\nconst b = [2];\nconst services = Astro.url.pathname === '/' ? a : b;`,
    name: 'services',
    expect: { kind: 'code-only', file: PAGE, reason: 'dynamic' },
  },
  {
    title: 'a collection the content config does not list is code',
    frontmatter: `import { getCollection } from 'astro:content';\nconst items = await getCollection('ghosts');`,
    name: 'items',
    expect: { kind: 'code-only', file: PAGE, reason: 'unknown-collection' },
  },
  {
    title: 'a GROQ query with no Sanity connection is code',
    frontmatter: `import { sanityClient } from 'sanity:client';\nconst services = await sanityClient.fetch('*[_type == "service"]');`,
    name: 'services',
    connections: [],
    expect: { kind: 'code-only', file: PAGE, reason: 'cms-not-connected' },
  },
  {
    title: 'Contentful has no Stacki connection, so it is code',
    frontmatter: `import { createClient } from 'contentful';\nconst client = createClient({ space: 'x' });\nconst services = await client.getEntries({ content_type: 'service' });`,
    name: 'services',
    expect: { kind: 'code-only', file: PAGE, reason: 'cms-not-connected' },
  },
  {
    title: 'a prop is code here: its owner is the page that passes it',
    frontmatter: `const { services } = Astro.props;`,
    name: 'services',
    expect: { kind: 'code-only', file: PAGE, reason: 'prop' },
  },
  {
    title: 'a name nothing declares is code',
    frontmatter: `const other = [1];`,
    name: 'services',
    expect: { kind: 'code-only', file: PAGE, reason: 'not-declared' },
  },
  {
    title: 'a self-referencing chain is a cycle, not a hang',
    frontmatter: `const a = b.items;\nconst b = a.items;`,
    name: 'a',
    expect: { kind: 'code-only', file: PAGE, reason: 'cycle' },
  },
  {
    title: 'modules importing each other are a cycle, read a bounded number of times',
    frontmatter: `import { one } from '@/one';\nconst services = await one();`,
    name: 'services',
    files: {
      'src/one.ts': `import { two } from './two';\nexport async function one() { return two(); }`,
      'src/two.ts': `import { one } from './one';\nexport async function two() { return one(); }`,
    },
    expect: { kind: 'code-only', file: 'src/one.ts', reason: 'cycle' },
  },
  {
    title: 'a chain of imports is followed to its end, however long',
    frontmatter: `import { a } from '@/a';\nconst services = await a();`,
    name: 'services',
    files: {
      'src/a.ts': `import { b } from './b';\nexport function a() { return b(); }`,
      'src/b.ts': `import { c } from './c';\nexport function b() { return c(); }`,
      'src/c.ts': `import { d } from './d';\nexport function c() { return d(); }`,
      'src/d.ts': `import { getCollection } from 'astro:content';\nexport function d() { return getCollection('services'); }`,
    },
    expect: { kind: 'content-collection', collection: 'services', file: 'src/d.ts', reason: 'get-collection' },
  },
  {
    title: 'a module of any size is read',
    frontmatter: `import { getServices } from '@/huge';\nconst services = await getServices();`,
    name: 'services',
    files: {
      'src/huge.ts': `import { getCollection } from 'astro:content';\n${'// filler\n'.repeat(200_000)}export function getServices() { return getCollection('services'); }`,
    },
    expect: { kind: 'content-collection', collection: 'services', file: 'src/huge.ts', reason: 'get-collection' },
  },
  {
    title: 'an import climbing out of the project is refused before any read',
    frontmatter: `import { secrets } from '../../../etc/passwd';\nconst services = secrets();`,
    name: 'services',
    expect: { kind: 'code-only', file: PAGE, reason: 'outside-project' },
    reads: [],
  },
  {
    title: 'a module whose import climbs out is refused at that hop',
    frontmatter: `import { getServices } from '@/consts';\nconst services = await getServices();`,
    name: 'services',
    files: { 'src/consts.ts': `import { load } from '../../etc/passwd';\nexport function getServices() { return load(); }` },
    expect: { kind: 'code-only', file: 'src/consts.ts', reason: 'outside-project' },
    reads: ['@/consts'],
  },
  {
    title: 'a JSON import climbing out of the project is refused without locating it',
    frontmatter: `import data from '../../../../secrets.json';`,
    name: 'data',
    expect: { kind: 'code-only', file: PAGE, reason: 'outside-project' },
    reads: [],
  },
];

async function main() {
  for (const testCase of cases) {
    const { home, reads } = await resolve(testCase.frontmatter, testCase.name, testCase.files ?? {}, testCase);
    assert.deepEqual(home, testCase.expect, testCase.title);
    if (testCase.reads !== undefined) {
      assert.deepEqual(reads, testCase.reads, `${testCase.title}: reads`);
    }
    assert.ok(reads.length <= Object.keys(testCase.files ?? {}).length + 1, `${testCase.title}: each file is read at most once, cycles aside`);
  }

  // Shadowing: a loop item named like a frontmatter constant is the loop's item, and the innermost loop wins.
  {
    const frontmatter = `import { getCollection } from 'astro:content';\nconst team = await getCollection('team');\nconst services = await getCollection('services');`;
    const shadowedByLoop = await resolve(
      frontmatter,
      'item',
      {},
      {
        loops: [
          { item: 'item', list: 'team' },
          { item: 'item', list: 'services' },
        ],
      },
    );
    assert.equal(shadowedByLoop.home.kind, 'content-collection');
    assert.equal(shadowedByLoop.home.collection, 'services', 'the innermost loop binds the name');
    // A frontmatter declaration outranks a loop variable of the same name only where it is the one in scope: the
    // loop's own list is read without itself, so `services.map((services) => …)` does not loop forever.
    const selfNamed = await resolve(frontmatter, 'services', {}, { loops: [{ item: 'services', list: 'services' }] });
    assert.equal(selfNamed.home.kind, 'content-collection');
  }

  // A reader that throws is treated as a refusal, never as a crash.
  {
    const throwing = {
      read: async () => {
        throw new Error('outside project');
      },
      locate: async () => {
        throw new Error('outside project');
      },
    };
    const home = await resolveDataHome(
      {
        name: 'services',
        file: PAGE,
        frontmatter: `import { x } from '@/x';\nconst services = x();`,
        loops: [],
        collections: knownCollections,
        connections: [],
      },
      throwing,
    );
    assert.deepEqual(home, { kind: 'code-only', file: PAGE, reason: 'outside-project' });
  }

  // A host answering with a path outside the project is not believed.
  {
    const lying = {
      read: async () => ({ kind: 'read', file: '../outside.ts', text: 'export const x = [1];' }),
      locate: async () => ({ kind: 'found', file: '/etc/x.json' }),
    };
    const home = await resolveDataHome(
      { name: 'x', file: PAGE, frontmatter: `import { x } from '@/x';`, loops: [], collections: knownCollections, connections: [] },
      lying,
    );
    assert.deepEqual(home, { kind: 'code-only', file: PAGE, reason: 'outside-project' });
    const json = await resolveDataHome(
      { name: 'x', file: PAGE, frontmatter: `import x from './x.json';`, loops: [], collections: knownCollections, connections: [] },
      lying,
    );
    assert.deepEqual(json, { kind: 'code-only', file: PAGE, reason: 'outside-project' });
  }

  // Collections the content config could not be read for still open by name.
  {
    const { home } = await resolve(
      `import { getCollection } from 'astro:content';\nconst items = await getCollection('anything');`,
      'items',
      {},
      { collections: { kind: 'unknown' } },
    );
    assert.deepEqual(home, { kind: 'content-collection', collection: 'anything', file: PAGE, reason: 'get-collection' });
  }

  // The path guard on its own.
  assert.equal(specifierKind('src/pages/index.astro', './a'), 'project');
  assert.equal(specifierKind('src/pages/index.astro', '../../a'), 'project');
  assert.equal(specifierKind('src/pages/index.astro', '../../../a'), 'outside');
  assert.equal(specifierKind('src/consts.ts', '../../etc/passwd'), 'outside');
  assert.equal(specifierKind('src/consts.ts', '/etc/passwd'), 'outside');
  assert.equal(specifierKind('src/consts.ts', 'C:/Windows/x'), 'outside');
  assert.equal(specifierKind('src/consts.ts', 'file:///etc/passwd'), 'outside');
  assert.equal(specifierKind('src/consts.ts', '@/../../x'), 'outside');
  assert.equal(specifierKind('src/consts.ts', '..\\..\\x'), 'outside');
  assert.equal(specifierKind('src/consts.ts', '@/utils/content'), 'project');
  assert.equal(specifierKind('src/consts.ts', 'astro:content'), 'package');
  assert.equal(specifierKind('src/consts.ts', '@sanity/client'), 'package');
  assert.equal(isProjectFile('src/a.ts'), true);
  assert.equal(isProjectFile('../a.ts'), false);
  assert.equal(isProjectFile('src/../a.ts'), false);
  assert.equal(isProjectFile('/abs/a.ts'), false);
  assert.equal(isProjectFile(''), false);
  assert.equal(isDataFile('../data/a.json'), true);
  assert.equal(isDataFile('./a.yaml?raw'), true);
  assert.equal(isDataFile('./a.ts'), false);
  assert.throws(() => specifierKind('../outside.astro', './a'), /the importer is a project-relative file/);

  console.log(`dataHome: ${cases.length + 5} groups passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

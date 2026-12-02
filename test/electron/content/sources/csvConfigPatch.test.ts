// Goal: the content config text a CSV source writes, and the configs it refuses. Adding a source must leave every
// byte it does not own as it was, reuse the imports the config already has, and refuse (never guess at) a config the
// engine cannot follow; removing one must take out only the collection and the loader import nothing else uses; a
// column's schema field follows its rename and removal.
// Method: pure text in, text out, through csvConfigPatch.ts. A refusal matrix of odd but real config shapes (built by
// a function, spread, a name taken, `z` from somewhere else, a syntax error, legacy config folder) pins the answer
// for each. The changed-lines helper the Review step highlights with is checked on the same texts.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addCsvCollection,
  addSchemaField,
  newConfigText,
  removeCollection,
  removeSchemaField,
  renameIdColumn,
  renameSchemaField,
  tableFileOf,
} from '#dist/electron/content/sources/csvConfigPatch.js';
import { changedLines } from '#dist/shared/properties/cmsSources/changedLines.js';

const TEAM = {
  collection: 'team',
  file: 'src/data/team.csv',
  delimiter: 'comma',
  header: 'first-row',
  idColumn: 'slug',
  fields: [
    { key: 'slug', type: 'text', optional: false },
    { key: 'order', type: 'number', optional: true },
    { key: 'featured', type: 'boolean', optional: false },
    { key: 'photo', type: 'image', optional: true },
    { key: 'firstName', type: 'text', optional: true },
  ],
} as const;

const PLAIN = `import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const blog = defineCollection({
  loader: glob({ base: './src/content/blog', pattern: '**/*.md' }),
  schema: z.object({
    title: z.string(),
  }),
});

export const collections = {
  blog,
};
`;

test('a new config holds the collection, its imports and Stacki’s loader', () => {
  assert.equal(
    newConfigText(TEAM),
    [
      "import { defineCollection } from 'astro:content';",
      "import { z } from 'astro/zod';",
      "import { tableFile, csvBoolean, csvImage, csvNumber } from './loaders/table-file';",
      '',
      'const team = defineCollection({',
      "\tloader: tableFile('src/data/team.csv', { delimiter: 'comma', idColumn: 'slug' }),",
      '\tschema: z.object({',
      '\t\tslug: z.string(),',
      '\t\torder: csvNumber.optional(),',
      '\t\tfeatured: csvBoolean,',
      '\t\tphoto: csvImage.optional(),',
      '\t\tfirstName: z.string().optional(),',
      '\t}),',
      '});',
      '',
      'export const collections = { team };',
      '',
    ].join('\n'),
  );
});

test('adding to a config keeps its bytes, reuses its z import and its indentation', () => {
  const added = addCsvCollection(PLAIN, TEAM, 'src/content.config.ts');
  assert.ok(added.ok);
  const text = added.value;
  assert.ok(text.startsWith(PLAIN.slice(0, PLAIN.indexOf('const blog'))) === false, 'the loader import is added after the others');
  assert.match(
    text,
    /^import \{ defineCollection, z \} from 'astro:content';\nimport \{ glob \} from 'astro\/loaders';\nimport \{ tableFile, csvBoolean, csvImage, csvNumber \} from '\.\/loaders\/table-file';\n/,
  );
  assert.ok(!text.includes("from 'astro/zod'"), 'z already comes from astro:content and is reused');
  assert.ok(text.includes(PLAIN.slice(PLAIN.indexOf('const blog'), PLAIN.indexOf('export const'))), 'the existing collection is byte for byte');
  assert.match(text, /\n {2}loader: tableFile\('src\/data\/team\.csv', \{ delimiter: 'comma', idColumn: 'slug' \}\),\n/);
  assert.match(text, /export const collections = \{\n {2}blog,\n {2}team,\n\};\n$/);
  // Once there, adding the same name again is refused.
  const again = addCsvCollection(text, TEAM, 'src/content.config.ts');
  assert.deepEqual(again, { ok: false, error: 'name-taken' });
  assert.equal(tableFileOf(text, 'team'), 'src/data/team.csv');
});

test('a config with a name Stacki needs already in use takes the next constant, or is refused', () => {
  const taken = PLAIN.replace("import { glob } from 'astro/loaders';", "import { glob } from 'astro/loaders';\nconst team = 'a string';");
  const added = addCsvCollection(taken, TEAM, 'src/content.config.ts');
  assert.ok(added.ok);
  assert.match(added.value, /const teamCollection = defineCollection/);
  assert.match(added.value, /team: teamCollection,/);
});

test('the refusal matrix: configs the engine will not extend', () => {
  const cases: readonly (readonly [string, string])[] = [
    ['collections built by a function', PLAIN.replace('export const collections = {\n  blog,\n};', 'export const collections = makeCollections();')],
    ['no collections export', PLAIN.replace('export const collections = {\n  blog,\n};', 'export default { blog };')],
    ['a syntax error', PLAIN.replace('title: z.string(),', 'title: z.string(,')],
    [
      'z bound to something else',
      PLAIN.replace("import { defineCollection, z } from 'astro:content';", "import { defineCollection } from 'astro:content';\nconst z = makeZod();"),
    ],
    ['tableFile imported from elsewhere', `import { tableFile } from 'my-csv';\n${PLAIN}`],
    [
      'defineCollection from another module',
      PLAIN.replace("import { defineCollection, z } from 'astro:content';", "import { defineCollection } from './helpers';\nimport { z } from 'astro/zod';"),
    ],
  ];
  for (const [name, text] of cases) {
    assert.deepEqual(addCsvCollection(text, TEAM, 'src/content.config.ts'), { ok: false, error: 'config-code' }, name);
  }
  // A spread among the collections is the person's code, kept as written; the new one goes after it.
  const spread = PLAIN.replace('  blog,\n', '  blog,\n  ...others,\n');
  const added = addCsvCollection(spread, TEAM, 'src/content.config.ts');
  assert.ok(added.ok);
  assert.match(added.value, /\.\.\.others,\n {2}team,/);
});

test('the legacy config folder imports the loader from one folder up', () => {
  const added = addCsvCollection(PLAIN, TEAM, 'src/content/config.ts');
  assert.ok(added.ok);
  assert.match(added.value, /from '\.\.\/loaders\/table-file';/);
});

test('removing a source takes out its collection and the loader import nothing else uses', () => {
  const added = addCsvCollection(PLAIN, TEAM, 'src/content.config.ts');
  assert.ok(added.ok);
  const removed = removeCollection(added.value, 'team');
  assert.ok(removed.ok);
  assert.equal(removed.value.text, PLAIN, 'the config is back as it was, byte for byte');
  assert.equal(removed.value.loaderUnused, true);
  // With a second CSV source, the loader stays, and only helpers nobody uses go.
  const second = addCsvCollection(
    added.value,
    { ...TEAM, collection: 'places', file: 'src/data/places.csv', fields: [{ key: 'slug', type: 'text', optional: false }] },
    'src/content.config.ts',
  );
  assert.ok(second.ok);
  const one = removeCollection(second.value, 'team');
  assert.ok(one.ok);
  assert.equal(one.value.loaderUnused, false);
  assert.match(one.value.text, /import \{ tableFile \} from '\.\/loaders\/table-file';/);
  assert.deepEqual(removeCollection(PLAIN, 'missing'), { ok: false, error: 'config-code' });
});

test('a column’s schema field is added, renamed and removed in place', () => {
  const added = addCsvCollection(PLAIN, TEAM, 'src/content.config.ts');
  assert.ok(added.ok);
  const withRole = addSchemaField(added.value, 'src/content.config.ts', 'team', { key: 'role', type: 'link', optional: true });
  assert.ok(withRole.ok);
  assert.match(withRole.value, /firstName: z\.string\(\)\.optional\(\),\n {4}role: z\.string\(\)\.url\(\)\.optional\(\),\n/);
  assert.deepEqual(addSchemaField(withRole.value, 'src/content.config.ts', 'team', { key: 'role', type: 'text', optional: true }), {
    ok: false,
    error: 'name-taken',
  });
  const renamed = renameSchemaField(withRole.value, 'team', 'role', 'website');
  assert.ok(renamed.ok);
  assert.match(renamed.value, /website: z\.string\(\)\.url\(\)\.optional\(\),/);
  const removed = removeSchemaField(renamed.value, 'team', 'website');
  assert.ok(removed.ok);
  assert.equal(removed.value, added.value);
  const id = renameIdColumn(added.value, 'team', 'slug', 'Page address');
  assert.ok(id.ok);
  assert.match(id.value, /idColumn: 'Page address'/);
  assert.deepEqual(renameIdColumn(added.value, 'team', 'nope', 'x'), { ok: false, error: 'config-code' });
});

test('changed lines mark exactly what a change wrote', () => {
  const added = addCsvCollection(PLAIN, TEAM, 'src/content.config.ts');
  assert.ok(added.ok);
  const ranges = changedLines(PLAIN, added.value);
  const lines = added.value.split('\n');
  const marked = ranges.flatMap((range) => lines.slice(range.from - 1, range.to));
  assert.ok(marked.some((line) => line.includes('tableFile')));
  assert.ok(marked.includes('  team,'));
  assert.ok(!marked.includes('  blog,'), 'an unchanged line is not marked');
  assert.deepEqual(changedLines(undefined, 'a\nb'), [{ from: 1, to: 2 }]);
  assert.deepEqual(changedLines('same', 'same'), []);
});

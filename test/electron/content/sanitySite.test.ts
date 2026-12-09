// Goal: a site that already uses Sanity shows its collections (the schema's document types) and their fields with
// no login, no key and no network, read from its own files without running them; what the static read cannot
// settle is reported, never dropped and never a failure; no fixed count caps the schema (AGENTS.md rule 11); and a
// site with no sign of Sanity reads as `none`.
// Method: sites are written to a temporary folder: a v3/v4 Studio in `studio/` with defineType/defineField, its
// schema split across files (an object type in one, document types in others, an icon from @sanity/icons), .env and
// config values; a bad schema (a name built by code, fields built by code, a v2 plain object, an unclosed call); a
// site whose schema sits under src/ with no Studio config; a huge schema; and a site without Sanity. Each is read
// through the real readSanitySite, and every result crosses the shared boundary parser, which is also given bad shapes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { readSanitySite } from '#dist/electron/content/sanitySite.js';
import { longTemporaryFolder } from '../../helpers/longTemporaryFolder.ts';
import { parseSanitySite, type SanitySite, type SanitySiteType } from '#dist/shared/properties/sanitySite.js';

function site(files: Readonly<Record<string, string>>): string {
  const root = longTemporaryFolder('stacki-sanity-site-');
  for (const [relative, text] of Object.entries(files)) {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return root;
}

// Every read crosses the boundary the renderer parses it with, unchanged.
function read(root: string): Extract<SanitySite, { readonly kind: 'detected' }> {
  const result = readSanitySite(root);
  assert.deepEqual(parseSanitySite(structuredClone(result)), result, 'The renderer parses what main sends, unchanged');
  assert.equal(result.kind, 'detected');
  if (result.kind !== 'detected') {
    throw new Error('unreachable');
  }
  return result;
}

function typeNamed(result: { readonly types: readonly SanitySiteType[] }, name: string): SanitySiteType {
  const found = result.types.find((type) => type.name === name);
  assert.ok(found, `type ${name} is listed`);
  return found;
}

const STUDIO = {
  'package.json': JSON.stringify({ dependencies: { astro: '^5', '@sanity/astro': '^3' } }),
  'studio/package.json': JSON.stringify({ dependencies: { sanity: '^4' } }),
  'studio/sanity.config.ts': `import { defineConfig } from 'sanity';
import { schemaTypes } from './schemaTypes';
// projectId: 'commented1' is not the project.
export default defineConfig({ name: 'default', projectId: 'cfg123', dataset: 'production', schema: { types: schemaTypes } });`,
  'studio/schemaTypes/index.ts': `import { post } from './post';
import { author } from './documents/author';
import { seo } from './objects/seo';
export const schemaTypes = [post, author, seo];`,
  'studio/schemaTypes/objects/seo.ts': `import { defineType, defineField } from 'sanity';
export const seo = defineType({
  name: 'seo', title: 'SEO', type: 'object',
  fields: [defineField({ name: 'metaTitle', type: 'string' })],
});`,
  'studio/schemaTypes/documents/author.ts': `import { defineType, defineField } from 'sanity';
import { UserIcon } from '@sanity/icons';
export const author = defineType({
  name: 'author', title: 'Authors', type: 'document', icon: UserIcon,
  fields: [defineField({ name: 'name', type: 'string', validation: (rule) => rule.required() })],
});`,
  'studio/schemaTypes/post.ts': `import { defineType, defineField, defineArrayMember } from 'sanity';
import { seoFields } from './shared';
export const post = defineType({
  name: 'post',
  title: 'Blog posts, all of them',
  type: 'document',
  fields: [
    defineField({ name: 'title', title: 'Title', type: 'string', validation: (r) => r.required() }),
    defineField({ name: 'slug', type: 'slug', options: { source: 'title' } }),
    defineField({ name: 'category', type: 'string', options: { list: ['news', 'guides'] } }),
    defineField({ name: 'author', type: 'reference', to: [{ type: 'author' }] }),
    defineField({ name: 'cover', type: 'image', fields: [{ name: 'alt', type: 'string' }] }),
    defineField({ name: 'gallery', type: 'array', of: [defineArrayMember({ type: 'image' })] }),
    defineField({ name: 'body', type: 'array', of: [{ type: 'block' }] }),
    defineField({ name: 'seo', type: 'seo' }),
    defineField({ name: 'custom', type: makeType() }),
    { name: 'internal', type: 'string', hidden: true },
    ...seoFields,
  ],
});`,
  'studio/.env': 'SANITY_STUDIO_DATASET=staging\n',
};

test('a v3/v4 Studio in studio/: its document types, their fields and kinds, icon, project and dataset', () => {
  const result = read(site(STUDIO));
  assert.equal(result.studioFolder, 'studio');
  assert.equal(result.projectId, 'cfg123', 'the project the config names, not the commented-out one');
  assert.equal(result.dataset, 'staging', 'the Studio’s .env wins over the config');
  assert.deepEqual(
    result.types.map((type) => type.name),
    ['author', 'post'],
    'by name',
  );
  assert.equal(result.types.length, 2, 'the object type `seo` is not a collection');
  const author = typeNamed(result, 'author');
  assert.equal(author.title, 'Authors');
  assert.equal(author.icon, 'user');
  assert.deepEqual(author.fields, [{ name: 'name', title: '', required: true, type: { kind: 'string', options: [] } }]);
  const post = typeNamed(result, 'post');
  assert.equal(post.title, 'Blog posts, all of them');
  const kinds = Object.fromEntries(post.fields.map((field) => [field.name, field.type?.kind ?? 'code']));
  assert.deepEqual(kinds, {
    title: 'string',
    slug: 'slug',
    category: 'string',
    author: 'reference',
    cover: 'image',
    gallery: 'array',
    body: 'richText',
    seo: 'object',
    custom: 'code',
  });
  assert.equal(
    post.fields.find((field) => field.name === 'internal'),
    undefined,
    'a hidden field stays hidden',
  );
  assert.deepEqual(post.fields.find((field) => field.name === 'category')?.type, {
    kind: 'string',
    options: [
      { title: 'news', value: 'news' },
      { title: 'guides', value: 'guides' },
    ],
  });
  assert.deepEqual(post.fields.find((field) => field.name === 'cover')?.type, { kind: 'image', fields: [] }, 'only the shape crosses');
  assert.deepEqual(post.fieldsInCode, { kind: 'some', count: 1 }, 'the `...seoFields` spread is counted, not dropped');
  assert.deepEqual(result.unread, []);
});

test('the site’s own .env names the project; the config the dataset when .env names none', () => {
  const result = read(site({ ...STUDIO, 'studio/.env': '', '.env': 'PUBLIC_SANITY_PROJECT_ID=env456\n' }));
  assert.equal(result.projectId, 'env456');
  assert.equal(result.dataset, 'production');
});

test('a bad schema is read as far as it goes and reports the rest, without failing', () => {
  const result = read(
    site({
      'package.json': JSON.stringify({ devDependencies: { sanity: '^3' } }),
      'sanity.config.js': 'export default {}',
      'schemas/broken.ts': `import { defineType } from 'sanity';
const prefix = 'landing';
export const page = defineType({ name: prefix + 'Page', type: 'document', fields: [] });
export const fine = defineType({ name: 'fine', type: 'document', fields: [{ name: 'a', type: 'string' }] });`,
      'schemas/settings.ts': `import { defineType } from 'sanity';
export const settings = defineType({ name: 'settings', type: 'document', fields: sharedFields });`,
      'schemas/unclosed.ts': `export const oops = defineType({ name: 'oops', type: 'document', fields: [`,
      'schemas/legacy.js': `export default { name: 'legacy', type: 'document', fields: [{ name: 'title', type: 'string' }] };`,
      'schemas/empty.ts': `export const nothing = defineType({ name: 'nothing', type: 'document' });`,
    }),
  );
  assert.equal(result.studioFolder, '');
  assert.equal(result.projectId, undefined);
  assert.deepEqual(typeNamed(result, 'fine').fields, [{ name: 'a', title: '', required: false, type: { kind: 'string', options: [] } }]);
  assert.deepEqual(typeNamed(result, 'settings').fieldsInCode, { kind: 'all' });
  assert.deepEqual(typeNamed(result, 'nothing'), { name: 'nothing', title: '', icon: undefined, fields: [], fieldsInCode: { kind: 'none' } });
  const unread = [...result.unread].sort((left, right) => left.file.localeCompare(right.file));
  assert.deepEqual(unread, [
    { problem: 'type-without-name', file: 'schemas/broken.ts', count: 1 },
    { problem: 'no-define-type', file: 'schemas/legacy.js' },
    { problem: 'type-without-name', file: 'schemas/unclosed.ts', count: 1 },
  ]);
});

test('a site that only depends on Sanity, with its schema under src/ and no Studio config, is detected', () => {
  const result = read(
    site({
      'package.json': JSON.stringify({ dependencies: { '@sanity/client': '^7' } }),
      'src/sanity/schemaTypes/event.ts': `export const event = defineType({ name: 'event', type: 'document', fields: [{ name: 'when', type: 'datetime' }] });`,
    }),
  );
  assert.equal(result.studioFolder, undefined);
  assert.deepEqual(
    result.types.map((type) => type.name),
    ['event'],
  );
});

test('no limit on the schema: hundreds of types in one file and a type with hundreds of fields all cross', () => {
  const typesCount = 300;
  const fieldsCount = 700;
  const types = Array.from({ length: typesCount }, (_, index) => `defineType({ name: 'type${index}', type: 'document', fields: [] })`).join(';\n');
  const fields = Array.from({ length: fieldsCount }, (_, index) => `{ name: 'field${index}', type: 'number' }`).join(',\n');
  const result = read(
    site({
      'package.json': JSON.stringify({ dependencies: { sanity: '^4' } }),
      'schemaTypes/many.ts': types,
      'schemaTypes/wide.ts': `defineType({ name: 'wide', type: 'document', fields: [${fields}] })`,
    }),
  );
  assert.equal(result.types.length, typesCount + 1);
  assert.equal(typeNamed(result, 'wide').fields.length, fieldsCount);
  assert.equal(typeNamed(result, 'wide').fields.at(-1)?.name, `field${fieldsCount - 1}`);
});

test('a site with no sign of Sanity reads as none, and so does one without a package.json', () => {
  assert.deepEqual(readSanitySite(site({ 'package.json': JSON.stringify({ dependencies: { astro: '^5' } }) })), { kind: 'none' });
  assert.deepEqual(readSanitySite(site({ 'src/pages/index.astro': '<h1>Hi</h1>' })), { kind: 'none' });
  assert.deepEqual(readSanitySite(site({ 'package.json': '{ not json' })), { kind: 'none' });
});

test('the boundary parser refuses each bad shape', () => {
  const good = {
    kind: 'detected',
    projectId: 'abc123',
    dataset: 'production',
    studioFolder: 'studio',
    types: [
      {
        name: 'post',
        title: 'Posts',
        icon: 'user',
        fields: [{ name: 'title', title: '', required: true, type: { kind: 'string', options: [] } }],
        fieldsInCode: { kind: 'none' },
      },
    ],
    unread: [{ problem: 'no-define-type', file: 'schemas/legacy.js' }],
  };
  assert.deepEqual(parseSanitySite(good), good);
  assert.deepEqual(parseSanitySite({ kind: 'none' }), { kind: 'none' });
  const bad: readonly unknown[] = [
    undefined,
    JSON.parse('null'),
    { kind: 'maybe' },
    { ...good, projectId: 'Not An Id' },
    { ...good, dataset: '' },
    { ...good, types: 'post' },
    { ...good, types: [{ ...good.types[0], name: 'has space' }] },
    { ...good, types: [{ ...good.types[0], icon: 'Not-Kebab' }] },
    { ...good, types: [{ ...good.types[0], fieldsInCode: { kind: 'some', count: 0 } }] },
    { ...good, types: [{ ...good.types[0], fields: [{ name: 'title', title: '', required: 'yes' }] }] },
    { ...good, types: [{ ...good.types[0], fields: [{ name: 'title', title: '', required: true, type: { kind: 'video' } }] }] },
    { ...good, unread: [{ problem: 'type-without-name', file: 'a.ts', count: 1.5 }] },
    { ...good, unread: [{ problem: 'mystery', file: 'a.ts' }] },
  ];
  for (const input of bad) {
    assert.throws(() => parseSanitySite(input), /Sanity site:|Expected/, `refuses ${JSON.stringify(input)}`);
  }
});

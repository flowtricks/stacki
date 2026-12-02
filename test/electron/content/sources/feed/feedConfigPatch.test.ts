// Goal: the content config text a feed source writes: a new config, a collection added beside others (imports reused,
// quote and indent style kept, a taken const name avoided), the link replaced in place, and the collection removed
// with its import only when nothing else uses it; configs Stacki will not change are refused, never guessed at.
// Method: golden texts and refusal tables through the shipped patcher from dist; every result is parsed back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addFeedCollection, feedUrlOf, newFeedConfigText, removeFeedCollection, replaceFeedUrl } from '#dist/electron/content/sources/feed/feedConfigPatch.js';

const DECLARATION = { collection: 'news', url: 'https://n.example/feed.xml', itemsMax: 50, idFrom: 'link' as const, snapshot: 'src/data/news.snapshot.json' };

const SCHEMA = [
  '\t\tguid: z.string().optional(),',
  '\t\ttitle: z.string(),',
  '\t\tlink: z.string().url().optional(),',
  '\t\tpublished: z.string().optional(),',
  '\t\tupdated: z.string().optional(),',
  '\t\tauthor: z.string().optional(),',
  '\t\tsummary: z.string().optional(),',
  '\t\tcontent: z.string().optional(),',
  '\t\tcategories: z.array(z.string()).default([]),',
  '\t\timage: z.string().url().optional(),',
  '\t\tenclosure: z.string().url().optional(),',
  '\t\tenclosureType: z.string().optional(),',
];

test('a new config holds one feed collection with the fixed schema', () => {
  assert.equal(
    newFeedConfigText(DECLARATION, 'src/content.config.ts'),
    [
      "import { defineCollection } from 'astro:content';",
      "import { z } from 'astro/zod';",
      "import { feedLoader } from './loaders/stacki-feed';",
      '',
      'const news = defineCollection({',
      "\tloader: feedLoader({ url: 'https://n.example/feed.xml', itemsMax: 50, idFrom: 'link', snapshot: 'src/data/news.snapshot.json' }),",
      '\tschema: z.object({',
      ...SCHEMA,
      '\t}),',
      '});',
      '',
      'export const collections = { news };',
      '',
    ].join('\n'),
  );
});

test('added beside others: imports reused, double quotes and two-space indent kept, a taken name avoided', () => {
  const source = [
    'import { defineCollection, z } from "astro:content";',
    'import { glob } from "astro/loaders";',
    '',
    'const news = "already a constant";',
    '',
    'const posts = defineCollection({',
    '  loader: glob({ base: "./src/content/posts", pattern: "**/*.md" }),',
    '  schema: z.object({ title: z.string() }),',
    '});',
    '',
    'export const collections = { posts };',
    '',
  ].join('\n');
  const added = addFeedCollection(source, { ...DECLARATION, snapshot: undefined }, 'src/content.config.ts');
  assert.ok(added.ok);
  if (!added.ok) {
    return;
  }
  assert.match(
    added.value,
    /^import \{ defineCollection, z \} from "astro:content";\nimport \{ glob \} from "astro\/loaders";\nimport \{ feedLoader \} from "\.\/loaders\/stacki-feed";/,
  );
  assert.match(
    added.value,
    /const newsCollection = defineCollection\(\{\n  loader: feedLoader\(\{ url: "https:\/\/n\.example\/feed\.xml", itemsMax: 50, idFrom: "link" \}\),\n  schema: z\.object\(\{\n    guid:/,
  );
  assert.match(added.value, /export const collections = \{ posts, news: newsCollection \};/);
  assert.equal(feedUrlOf(added.value, 'news'), 'https://n.example/feed.xml');
});

test('refusals: a name in use, a feedLoader from elsewhere, no plain collections object, a syntax error', () => {
  const base =
    "import { defineCollection } from 'astro:content';\nconst news = defineCollection({ loader: () => [] });\nexport const collections = { news };\n";
  assert.deepEqual(addFeedCollection(base, DECLARATION, 'src/content.config.ts'), { ok: false, error: 'name-taken' });
  const foreign = "import { feedLoader } from 'some-package';\nexport const collections = {};\n";
  assert.deepEqual(addFeedCollection(foreign, DECLARATION, 'src/content.config.ts'), { ok: false, error: 'config-code' });
  assert.deepEqual(addFeedCollection('export const collections = makeCollections();\n', DECLARATION, 'src/content.config.ts'), {
    ok: false,
    error: 'config-code',
  });
  assert.deepEqual(addFeedCollection('export const collections = {\n', DECLARATION, 'src/content.config.ts'), { ok: false, error: 'config-code' });
});

test('replace and remove: the link changes in place; the import goes only with the last feed', () => {
  const one = newFeedConfigText(DECLARATION, 'src/content.config.ts');
  const replaced = replaceFeedUrl(one, 'news', "https://n.example/other's.xml");
  assert.ok(replaced.ok);
  if (replaced.ok) {
    assert.equal(replaced.value, one.replace("'https://n.example/feed.xml'", "'https://n.example/other\\'s.xml'"));
  }
  const two = addFeedCollection(one, { ...DECLARATION, collection: 'videos', snapshot: undefined }, 'src/content.config.ts');
  assert.ok(two.ok);
  if (!two.ok) {
    return;
  }
  const first = removeFeedCollection(two.value, 'news');
  assert.ok(first.ok);
  if (first.ok) {
    assert.equal(first.value.loaderUnused, false);
    assert.match(first.value.text, /import \{ feedLoader \}/);
    const last = removeFeedCollection(first.value.text, 'videos');
    assert.ok(last.ok);
    if (last.ok) {
      assert.equal(last.value.loaderUnused, true);
      assert.doesNotMatch(last.value.text, /feedLoader/);
    }
  }
  const computed = one.replace("url: 'https://n.example/feed.xml'", 'url: FEED_URL');
  assert.deepEqual(replaceFeedUrl(computed, 'news', 'https://x.example/'), { ok: false, error: 'config-code' });
  assert.deepEqual(removeFeedCollection(one, 'posts'), { ok: false, error: 'not-a-source' });
});

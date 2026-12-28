// Goal: what the binding picker lists follows the CMS while the project is open. A field added to a collection, a new
// collection, the first entry of an empty one, a removed collection and a template page's own entry all used to show
// only after the project was opened again, because an entry was read once and kept.
// Method: the real App in jsdom (test/helpers/appGestures.js) over a stand-in main whose content the test changes. Main
// tells of a change in its two ways: `cms:changed` for the file written, and `dev:contentChange` once the dev server
// has the new content, which answers with the old entry until then. What is checked is what the picker would list: the
// field paths of dataTree over the bindContext the app hands its Settings panel, never the calls in between.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { mountApp } = require('../../helpers/appGestures.js');
const { waitFor } = require('../../helpers/waitFor.js');
const loadRenderer = require('../../helpers/rendererModule');
const { dataTree } = loadRenderer('src/editor/dataSuggest.ts');

const entry = (collection, fields) => ({ id: 'first', collection, data: fields });

// Every path the picker can reach, flattened.
function pathsOf(nodes) {
  const pending = [...nodes];
  // Grows as it is walked: every node is visited once.
  for (const node of pending) {
    pending.push(...(node.children ?? []));
  }
  return pending.map((node) => node.path);
}
const bindContext = () =>
  Object.values(globalThis.__panels)
    .map((props) => props?.bindContext)
    .find((context) => context?.collectionSamples !== undefined);
const listed = () => pathsOf(dataTree(bindContext()));

async function open(context, source, { route = '/', name = 'index.astro', content = {} } = {}) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-cms-fields-')));
  const file = path.join(root, 'src/pages', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source);
  // The dev server's content (`served`) and the project's files (`collections`), changed apart as they are in life.
  const world = { served: {}, collections: [], paths: { entries: [] }, scope: {}, configError: undefined, hold: undefined, ...content };
  const cms = new Set();
  const dev = new Set();
  const on = (listeners) => (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const scan = { pages: [{ name, path: file, route }], components: [], layouts: [], pageFolders: [] };
  const app = await mountApp(root, { scan }, 'cms-fields-refresh', {
    bridge: {
      onCmsChanged: on(cms),
      onDevContentChange: on(dev),
      contentCollections: async () => (world.configError === undefined ? { collections: world.collections } : { collections: [], error: world.configError }),
      sampleEntry: async ({ name: collection }) => {
        const answer = world.served[collection];
        return answer instanceof Error ? { entry: undefined, error: answer.message } : { entry: answer };
      },
      dynamicPaths: async () => world.paths,
      sampleValue: async ({ source: asked }) => (asked.kind === 'scope' ? { value: world.scope } : { value: undefined }),
    },
  });
  context.after(async () => {
    await app.unmount();
    fs.rmSync(root, { recursive: true, force: true });
  });
  let clock = Date.now();
  const tell = (listeners, payload) =>
    app.act(async () => {
      for (const listener of listeners) {
        listener(payload);
      }
    });
  const shows = (what, check) =>
    waitFor({
      what,
      read: async () => {
        await app.act(async () => undefined);
        return bindContext() === undefined ? [] : listed();
      },
      until: check,
    });
  return {
    app,
    world,
    fileWritten: () => tell(cms, undefined),
    contentInPlace: () => tell(dev, { atMs: ++clock }),
    openRow: (collection) => app.act(async () => bindContext().onNeedSample(collection)),
    shows,
  };
}

const PLAIN = '<h1>Hello</h1>\n';

test('a field added to a collection the picker opened shows once the content is in place', async (context) => {
  const picker = await open(context, PLAIN, { content: { collections: [{ name: 'blog', count: 1 }], served: { blog: entry('blog', { title: 'One' }) } } });
  await picker.shows('the collection', (paths) => paths.includes('blogEntries'));
  await picker.openRow('blog');
  await picker.shows('its field', (paths) => paths.includes('blogEntries[0].data.title'));
  // The schema is written first; the server still answers with the entry it had.
  await picker.fileWritten();
  await picker.shows('the old fields meanwhile', (paths) => paths.includes('blogEntries[0].data.title'));
  picker.world.served = { blog: entry('blog', { title: 'One', subtitle: 'Two' }) };
  await picker.contentInPlace();
  await picker.shows('the new field', (paths) => paths.includes('blogEntries[0].data.subtitle'));
  // Renamed: the old name goes with the new one's arrival.
  picker.world.served = { blog: entry('blog', { title: 'One', tagline: 'Two' }) };
  await picker.contentInPlace();
  const paths = await picker.shows('the renamed field', (shown) => shown.includes('blogEntries[0].data.tagline'));
  assert.ok(!paths.includes('blogEntries[0].data.subtitle'));
});

test('a page that reads the collection lists the new field, from the sample and from its own last render', async (context) => {
  const source = "---\nimport { getCollection } from 'astro:content';\nconst posts = await getCollection('blog');\n---\n<h1>Hello</h1>\n";
  const picker = await open(context, source, { content: { collections: [{ name: 'blog', count: 1 }], served: { blog: entry('blog', { title: 'One' }) } } });
  await picker.shows('the field', (paths) => paths.includes('posts[0].data.title'));
  picker.world.served = { blog: entry('blog', { title: 'One', subtitle: 'Two' }) };
  await picker.contentInPlace();
  await picker.shows('the new field', (paths) => paths.includes('posts[0].data.subtitle'));
  // The canvas's own render wins over the sample, so it has to follow as well.
  picker.world.scope = { posts: [entry('blog', { title: 'One', subtitle: 'Two', byline: 'Three' })] };
  await picker.contentInPlace();
  await picker.shows('the field its render holds', (paths) => paths.includes('posts[0].data.byline'));
  picker.world.scope = { posts: [entry('blog', { title: 'One', subtitle: 'Two', byline: 'Three', cover: 'Four' })] };
  await picker.contentInPlace();
  await picker.shows('the next one', (paths) => paths.includes('posts[0].data.cover'));
});

test('a new collection is listed, and its first entry fills the row that was open on nothing', async (context) => {
  const picker = await open(context, PLAIN);
  picker.world.collections = [{ name: 'news', count: 0 }];
  await picker.fileWritten();
  await picker.shows('the collection', (paths) => paths.includes('newsEntries'));
  await picker.openRow('news');
  picker.world.collections = [{ name: 'news', count: 1 }];
  picker.world.served = { news: entry('news', { headline: 'One' }) };
  await picker.fileWritten();
  await picker.shows('the entry’s field', (paths) => paths.includes('newsEntries[0].data.headline'));
});

test('a read that fails, or a config that does not load, leaves the picker as it was', async (context) => {
  const picker = await open(context, PLAIN, { content: { collections: [{ name: 'blog', count: 1 }], served: { blog: entry('blog', { title: 'One' }) } } });
  await picker.shows('the collection', (paths) => paths.includes('blogEntries'));
  await picker.openRow('blog');
  await picker.shows('its field', (paths) => paths.includes('blogEntries[0].data.title'));
  picker.world.served = { blog: new Error('blog → first: title is required') };
  picker.world.configError = 'Unexpected token';
  await picker.fileWritten();
  await picker.contentInPlace();
  // A later change that is answered is the proof that the failed answers came and went.
  picker.world.collections = [
    { name: 'blog', count: 1 },
    { name: 'news', count: 0 },
  ];
  assert.ok(listed().includes('blogEntries[0].data.title'));
  picker.world.configError = undefined;
  await picker.fileWritten();
  const paths = await picker.shows('the next collection', (shown) => shown.includes('newsEntries'));
  assert.ok(paths.includes('blogEntries[0].data.title'), 'the field stayed through the failures');
});

test('a removed collection leaves the picker', async (context) => {
  const picker = await open(context, PLAIN, { content: { collections: [{ name: 'blog', count: 1 }], served: { blog: entry('blog', { title: 'One' }) } } });
  await picker.shows('the collection', (paths) => paths.includes('blogEntries'));
  await picker.openRow('blog');
  await picker.shows('its field', (paths) => paths.includes('blogEntries[0].data.title'));
  picker.world.collections = [];
  picker.world.served = {};
  await picker.fileWritten();
  await picker.shows('nothing of it', (paths) => !paths.some((shown) => shown.startsWith('blog')));
  assert.equal(bindContext().collectionSamples.blog, undefined);
});

test('a template page’s entry shows its new field and stays the entry on the canvas', async (context) => {
  const source = [
    '---',
    "import { getCollection } from 'astro:content';",
    'export async function getStaticPaths() {',
    "  return (await getCollection('blog')).map((post) => ({ params: { slug: post.id }, props: { post } }));",
    '}',
    'const { post } = Astro.props;',
    '---',
    '<h1>{post.data.title}</h1>',
    '',
  ].join('\n');
  const at = (slug, fields) => ({ params: { slug }, route: `/blog/${slug}`, label: slug, props: { post: { id: slug, collection: 'blog', data: fields } } });
  const picker = await open(context, source, { name: '[slug].astro', route: '/blog/[slug]', content: { paths: { entries: [at('b', { title: 'B' })] } } });
  await picker.shows('the field', (paths) => paths.includes('post.data.title'));
  // An entry is added above the one shown, and both have a new field.
  picker.world.paths = { entries: [at('a', { title: 'A', only: 'a' }), at('b', { title: 'B', subtitle: 'New' })] };
  await picker.contentInPlace();
  const paths = await picker.shows('the new field', (shown) => shown.includes('post.data.subtitle'));
  assert.ok(!paths.includes('post.data.only'), 'the entry added above did not take its place');
  picker.world.paths = { entries: [], error: 'The config does not load' };
  await picker.contentInPlace();
  picker.world.paths = { entries: [at('b', { title: 'B', subtitle: 'New', last: 'x' })] };
  assert.ok(listed().includes('post.data.subtitle'), 'entries that could not be read replace none');
  await picker.contentInPlace();
  await picker.shows('the entry after the failure', (shown) => shown.includes('post.data.last'));
});

test('a field declared with no value anywhere is listed as soon as the config is written', async (context) => {
  const schema = (...keys) => ({ type: 'object', properties: Object.fromEntries(keys.map((key) => [key, { type: 'string' }])) });
  const blog = (...keys) => [{ name: 'blog', count: 1, loader: { kind: 'glob' }, schema: schema(...keys) }];
  const picker = await open(context, PLAIN, { content: { collections: blog('title'), served: { blog: entry('blog', { title: 'One' }) } } });
  await picker.shows('the collection', (paths) => paths.includes('blogEntries[0].data.title'));
  picker.world.collections = blog('title', 'subtitle');
  await picker.fileWritten();
  await picker.shows('the empty field', (paths) => paths.includes('blogEntries[0].data.subtitle'));
});

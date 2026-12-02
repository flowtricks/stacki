// The data picker's Edit row (src/features/props/dataHome/): what it says, what
// its tooltip names, which icon it carries, where it goes, and when it falls
// back to the code.
//
//   node test/renderer/props/dataHomeRow.test.js
//
// Method: every DataHome kind is fed to the pure pieces in turn, with the
// English catalog. dataEditOffer must give each kind its own words, a tooltip
// naming the destination and the file, and its icon. dataHomeRoute must send
// each kind to its panel, and a data file the CMS panel does not list to the
// file itself. dataEditRow must prefer the visual destination (with the code a
// `{}` away), keep the neutral label while the answer is pending, fall back to
// "Edit in code" for code-only answers and for a Frontmatter destination no
// host can open, and draw nothing for a chip nothing defines.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

// One bundle for every module, so the row model and the test share the one Frontmatter opener registry.
const directory = repoPath('node_modules/.stacki-test/data-home-row');
fs.mkdirSync(directory, { recursive: true });
const entry = path.join(directory, 'entry.js');
fs.writeFileSync(
  entry,
  [
    `export { ENGLISH_TRANSLATE } from ${JSON.stringify(repoPath('shared/properties/i18n/englishTranslator.ts'))};`,
    `export { dataEditOffer, dataHomePlace } from ${JSON.stringify(repoPath('src/features/props/dataHome/dataHomeOffer.ts'))};`,
    `export { dataHomeRoute } from ${JSON.stringify(repoPath('src/features/props/dataHome/dataHomeRoute.ts'))};`,
    `export { dataEditRow } from ${JSON.stringify(repoPath('src/features/props/dataHome/dataEditRowModel.ts'))};`,
    `export * as frontmatter from ${JSON.stringify(repoPath('src/features/props/frontmatterVariable.ts'))};`,
    '',
  ].join('\n'),
);
const output = path.join(directory, 'bundle.cjs');
buildSync({
  entryPoints: [entry],
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});
const { ENGLISH_TRANSLATE: translate, dataEditOffer, dataHomePlace, dataHomeRoute, dataEditRow, frontmatter } = require(output);

const PAGE = 'src/pages/index.astro';
const homes = {
  frontmatter: { kind: 'frontmatter-variable', name: 'species', file: PAGE, reason: 'literal' },
  collection: { kind: 'content-collection', collection: 'services', file: 'src/utils/content.ts', reason: 'get-collection' },
  remote: { kind: 'remote-source', collection: 'posts', sourceKind: 'rest-api', file: PAGE, reason: 'get-collection' },
  sanity: { kind: 'cms', system: 'sanity', connectionId: 'c1', collection: 'service', file: 'src/sanity/queries.ts', reason: 'groq-query' },
  payload: { kind: 'cms', system: 'payload', connectionId: 'c2', collection: 'services', file: PAGE, reason: 'payload-find' },
  json: { kind: 'data-file', file: 'src/data/services.json', exportName: undefined, reason: 'data-import' },
  module: { kind: 'data-file', file: 'src/consts.ts', exportName: 'NAV', reason: 'data-module-literal' },
  code: { kind: 'code-only', file: PAGE, reason: 'dynamic' },
};

// Labels, tooltips and icons, one kind at a time.
{
  const offers = Object.fromEntries(
    Object.entries(homes).map(([key, home]) => [key, dataEditOffer(home, key === 'frontmatter' ? 'species' : 'services', translate)]),
  );
  assert.deepEqual(Object.fromEntries(Object.entries(offers).map(([key, offer]) => [key, [offer.label, offer.icon]])), {
    frontmatter: ['Edit species in Frontmatter', 'frontmatter'],
    collection: ['Edit services in Content Collections', 'collection'],
    remote: ['View services in Content Collections', 'collection'],
    sanity: ['Edit in Sanity', 'sanity'],
    payload: ['Edit in Payload', 'payload'],
    json: ['Edit in data file', 'file'],
    module: ['Edit in data file', 'file'],
    code: ['Edit in code', 'code'],
  });
  // Every tooltip names the file the row is about, and the collection where there is one.
  for (const [key, offer] of Object.entries(offers)) {
    assert.ok(offer.tooltip.includes(homes[key].file), `${key}: the tooltip names ${homes[key].file}`);
  }
  assert.match(offers.collection.tooltip, /the services collection in the CMS panel/);
  assert.match(offers.remote.tooltip, /read-only there, with Refresh/);
  assert.match(offers.sanity.tooltip, /the service type in Sanity/);
  assert.match(offers.frontmatter.tooltip, /Opens species in the Frontmatter settings/);
  assert.equal(dataHomePlace(homes.collection, translate), 'Content Collections');
  assert.equal(dataHomePlace(homes.frontmatter, translate), 'Frontmatter');
  assert.equal(dataHomePlace(homes.sanity, translate), 'Sanity');
  assert.equal(dataHomePlace(homes.json, translate), 'src/data/services.json');
  assert.throws(() => dataEditOffer(homes.collection, '', translate), /a name to edit/);
}

// Routing: each kind to its panel.
{
  const catalog = { rels: new Set(['data/services.json', 'consts.ts#NAV', 'consts.ts#*general', 'site.ts#*general']) };
  assert.deepEqual(dataHomeRoute(homes.frontmatter, catalog), { kind: 'frontmatter', name: 'species' });
  assert.deepEqual(dataHomeRoute(homes.collection, catalog), { kind: 'content-collection', collection: 'services' });
  assert.deepEqual(dataHomeRoute(homes.remote, catalog), { kind: 'content-collection', collection: 'posts' });
  assert.deepEqual(dataHomeRoute(homes.sanity, catalog), { kind: 'connected-cms', connectionId: 'c1', collection: 'service' });
  assert.deepEqual(dataHomeRoute(homes.json, catalog), { kind: 'cms-data-file', rel: 'data/services.json' });
  assert.deepEqual(dataHomeRoute(homes.module, catalog), { kind: 'cms-data-file', rel: 'consts.ts#NAV' });
  // A single value in a module is one of the file's fields.
  assert.deepEqual(dataHomeRoute({ ...homes.module, file: 'src/site.ts', exportName: 'TITLE' }, catalog), {
    kind: 'cms-file-fields',
    fileRel: 'site.ts',
    label: 'site.ts',
  });
  // What the CMS panel does not list, or a file outside src/, opens as the file itself.
  assert.deepEqual(dataHomeRoute({ ...homes.json, file: 'src/data/other.json' }, catalog), { kind: 'project-file', file: 'src/data/other.json' });
  assert.deepEqual(dataHomeRoute({ ...homes.json, file: 'data/outside.json' }, catalog), { kind: 'project-file', file: 'data/outside.json' });
  assert.deepEqual(dataHomeRoute(homes.json, undefined), { kind: 'project-file', file: 'src/data/services.json' });
}

// Which row is drawn.
{
  const opened = [];
  const calls = [];
  const host = { file: PAGE, resolve: async () => homes.code, open: (home, name) => opened.push([home.kind, name]) };
  const base = { name: 'services', host, codeTarget: 'local', codeFile: PAGE, onCode: () => calls.push('code'), onClose: () => calls.push('close') };

  const visual = dataEditRow({ ...base, state: { kind: 'resolved', home: homes.collection } }, translate);
  assert.equal(visual.offer.label, 'Edit services in Content Collections');
  assert.equal(visual.showCode.label, 'Show the code for services');
  visual.onEdit();
  assert.deepEqual(calls, ['close']);
  assert.deepEqual(opened, [['content-collection', 'services']]);
  visual.showCode.onShow();
  assert.deepEqual(calls, ['close', 'code']);

  // A loop item has no code of its own here: the destination row, and no `{}`.
  const loopItem = dataEditRow({ ...base, name: 'service', codeTarget: undefined, state: { kind: 'resolved', home: homes.collection } }, translate);
  assert.equal(loopItem.showCode, undefined);

  const pending = dataEditRow({ ...base, state: { kind: 'pending' } }, translate);
  assert.deepEqual([pending.offer.label, pending.offer.tooltip, pending.offer.icon], ['Edit services', undefined, 'code']);

  const code = dataEditRow({ ...base, state: { kind: 'resolved', home: homes.code } }, translate);
  assert.equal(code.offer.label, 'Edit in code');
  assert.match(code.offer.tooltip, /opens the code in src\/pages\/index\.astro/);
  assert.equal(code.showCode, undefined);

  // The code row's tooltip names the file the code row opens, not where the walk stopped.
  const imported = dataEditRow(
    { ...base, codeTarget: 'file', codeFile: '@/consts', state: { kind: 'resolved', home: { ...homes.code, file: 'src/far.ts' } } },
    translate,
  );
  assert.match(imported.offer.tooltip, /in @\/consts\./);

  // No host: the code, as before this row learned where data lives.
  const hostless = dataEditRow({ ...base, host: undefined, state: { kind: 'none' } }, translate);
  assert.equal(hostless.offer.label, 'Edit in code');

  // Nothing defines the name, and nothing knows where it lives: no row.
  assert.equal(dataEditRow({ ...base, codeTarget: undefined, state: { kind: 'resolved', home: homes.code } }, translate), undefined);
  assert.equal(dataEditRow({ ...base, name: '', state: { kind: 'none' } }, translate), undefined);

  // The Frontmatter destination is offered only once a host registered the way there.
  const before = dataEditRow({ ...base, name: 'species', state: { kind: 'resolved', home: homes.frontmatter } }, translate);
  assert.equal(before.offer.label, 'Edit in code');
  const shown = [];
  const unregister = frontmatter.registerFrontmatterVariableOpener((name) => {
    shown.push(name);
    return true;
  });
  const after = dataEditRow({ ...base, name: 'species', state: { kind: 'resolved', home: homes.frontmatter } }, translate);
  assert.equal(after.offer.label, 'Edit species in Frontmatter');
  assert.equal(frontmatter.openFrontmatterVariable('species'), true);
  assert.deepEqual(shown, ['species']);
  assert.throws(() => frontmatter.openFrontmatterVariable('not a name'), /a variable name/);
  unregister();
  assert.equal(frontmatter.canOpenFrontmatterVariable(), false);
  assert.equal(frontmatter.openFrontmatterVariable('species'), false);
}

console.log('dataHomeRow: offers, routes and rows passed');

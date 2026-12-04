// Goal: a pinned style location keeps every style write in the pinned stylesheet or `<style>` tag
// as the selection moves, falls back to the automatic choice (and says so) where the pin cannot
// hold this selection's styles, and is let go when its file or tag is deleted or renamed away
// (src/features/style/model/pinnedLocation.ts, pinnedLocationStore.ts).
// Method: the pin's public entries with no React. The session store is driven as the panel drives
// it (pin, the same pin again, another project, unpin) and its listener counted. Write targeting
// runs over sources shaped like the panel's (a stylesheet, other components' global styles, the
// open file's tags) and then into real parsed documents through embedWriteTarget and
// createRuleForWrite, the calls a write makes, comparing the bytes each file ends up holding.
// Valid and invalid shapes both: unpinned, pinned, a scoped tag of another file, a query written
// elsewhere, a tag whose tree path moved, a file deleted, renamed, or not yet listed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test');
fs.mkdirSync(directory, { recursive: true });
const bundle = path.join(directory, 'pinned-location.bundle.js');
esbuild.buildSync({
  stdin: {
    contents: [
      "export * from './src/features/style/model/pinnedLocation';",
      "export { pinLocation, unpinLocation, pinnedLocationFor, onPinnedLocation } from './src/features/style/model/pinnedLocationStore';",
      "export { parseRegion } from './src/features/style/model/css';",
      "export { EmbedDocument } from './src/features/style/model/webflow';",
      "export { embedWriteTarget, createRuleForWrite } from './src/features/style/embed/editorModel';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'tsx',
  },
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});
const pins = require(bundle);

const PROJECT = '/site';
const GLOBAL = '/site/src/styles/global.css';
const UTILITIES = '/site/src/styles/utilities.css';
const BUTTON = '/site/src/components/Button.astro';
const PAGE = '/site/src/pages/index.astro';

const file = (filePath, order) => ({ key: `file:${filePath}`, order, origin: { kind: 'file', path: filePath }, tagScope: undefined });
const component = (filePath, order) => ({ key: `astro:${filePath}`, order, origin: { kind: 'astro', path: filePath }, tagScope: undefined });
const tag = (filePath, nodeId, order, scope) => ({ key: `node:${filePath}:${nodeId}`, order, origin: { kind: 'node', filePath }, tagScope: scope });

// The page open: two stylesheets, Button's global styles, the page's scoped then global tag.
const ON_PAGE = [file(GLOBAL, 0), file(UTILITIES, 1), component(BUTTON, 2), tag(PAGE, '2', 3, 'scoped'), tag(PAGE, '3', 4, 'global')];
// Button open: the stylesheets, Button's own scoped then global tag; the page is not listed.
const IN_BUTTON = [file(GLOBAL, 0), file(UTILITIES, 1), tag(BUTTON, '1', 2, 'scoped'), tag(BUTTON, '2', 3, 'global')];

const resolve = (pin, sources, contextSource = undefined) => pins.resolvePinnedLocation(pin, { sources, contextSource });
const target = (pin, sources, automaticKey, contextSource = undefined) => pins.pinnedWriteSource(resolve(pin, sources, contextSource), automaticKey);

test('the store holds one pin per project for the session, and tells its listeners once per change', () => {
  pins.unpinLocation();
  let calls = 0;
  const off = pins.onPinnedLocation(() => calls++);
  const pin = pins.pinnedLocationOf(`file:${UTILITIES}`, 'src/styles/utilities.css', ON_PAGE);
  assert.equal(pins.pinnedLocationFor(PROJECT), undefined, 'nothing pinned to begin with');
  pins.pinLocation(PROJECT, pin);
  assert.deepEqual(pins.pinnedLocationFor(PROJECT), { kind: 'stylesheet', path: UTILITIES, label: 'src/styles/utilities.css' });
  assert.equal(calls, 1);
  pins.pinLocation(PROJECT, { ...pin, label: 'renamed label' });
  assert.equal(calls, 1, 'the same place pinned again is no change');
  assert.equal(pins.pinnedLocationFor('/other-site'), undefined, 'another project in this window starts unpinned');
  assert.equal(pins.pinnedLocationFor(undefined), undefined);
  pins.unpinLocation();
  assert.equal(pins.pinnedLocationFor(PROJECT), undefined);
  assert.equal(calls, 2);
  pins.unpinLocation();
  assert.equal(calls, 2, 'unpinning nothing is no change');
  assert.throws(() => pins.pinLocation('', pin), /a pin belongs to a project/);
  off();
});

test('a pin names the place a row stands for; a row with nothing to pin has none', () => {
  assert.deepEqual(pins.pinnedLocationOf(`astro:${BUTTON}`, 'Button', ON_PAGE), { kind: 'component', path: BUTTON, label: 'Button' });
  assert.deepEqual(pins.pinnedLocationOf(`node:${PAGE}:3`, '<style is:global>', ON_PAGE), {
    kind: 'tag',
    filePath: PAGE,
    position: 1,
    scope: 'global',
    label: '<style is:global>',
  });
  assert.equal(pins.pinnedLocationOf('__create-style-tag__', 'Create <style>', ON_PAGE), undefined, 'the virtual entry is not a place yet');
  assert.equal(pins.pinnedLocationOf('__component__Button', 'Button', ON_PAGE), undefined, 'a heading is not a place');
});

test('unpinned, the automatic choice stands', () => {
  assert.deepEqual(resolve(undefined, ON_PAGE), { kind: 'none' });
  assert.equal(target(undefined, ON_PAGE, `file:${GLOBAL}`), `file:${GLOBAL}`);
});

test('pinned, every selection writes to the pinned place whatever the automatic choice is', () => {
  const pin = pins.pinnedLocationOf(`file:${UTILITIES}`, 'utilities.css', ON_PAGE);
  // The automatic choice moves as the selection does (the file that defines it, the page's tag).
  for (const automaticKey of [`file:${GLOBAL}`, `node:${PAGE}:3`, `astro:${BUTTON}`, '__create-style-tag__']) {
    assert.equal(target(pin, ON_PAGE, automaticKey), `file:${UTILITIES}`);
  }
  // Inside Button too: a stylesheet reaches every file.
  assert.equal(target(pin, IN_BUTTON, `node:${BUTTON}:2`), `file:${UTILITIES}`);
  // A query written in the pinned stylesheet itself is the pin's.
  assert.deepEqual(resolve(pin, ON_PAGE, `file:${UTILITIES}`), { kind: 'applies', key: `file:${UTILITIES}` });
});

test('a component pinned from a page follows it into its own file, as its global tag', () => {
  const pin = pins.pinnedLocationOf(`astro:${BUTTON}`, 'Button', ON_PAGE);
  assert.equal(target(pin, ON_PAGE, `file:${GLOBAL}`), `astro:${BUTTON}`);
  assert.equal(target(pin, IN_BUTTON, `node:${BUTTON}:1`), `node:${BUTTON}:2`, 'the global tag, not the scoped one before it');
});

test('a tag is held by its position, so a tree path that moved still finds it', () => {
  const pin = pins.pinnedLocationOf(`node:${BUTTON}:2`, '<style is:global>', IN_BUTTON);
  // An element inserted above the tags: both node ids move.
  const moved = [file(GLOBAL, 0), tag(BUTTON, '2', 1, 'scoped'), tag(BUTTON, '3', 2, 'global')];
  assert.equal(target(pin, moved, `node:${BUTTON}:2`), `node:${BUTTON}:3`);
  // A global tag still reaches a page that renders the component, as the component's global styles.
  assert.equal(target(pin, ON_PAGE, `file:${GLOBAL}`), `astro:${BUTTON}`);
});

test('pin not applicable: a scoped tag outside its file falls back to the automatic choice and says why', () => {
  const pin = pins.pinnedLocationOf(`node:${BUTTON}:1`, 'Button <style>', IN_BUTTON);
  assert.equal(pin.scope, 'scoped');
  assert.equal(target(pin, IN_BUTTON, `file:${GLOBAL}`), `node:${BUTTON}:1`, 'in its own file it applies');
  assert.deepEqual(resolve(pin, ON_PAGE), { kind: 'not-here', reason: 'unreachable' });
  assert.equal(target(pin, ON_PAGE, `node:${PAGE}:3`), `node:${PAGE}:3`, 'never silently somewhere else: the automatic choice');
  // A query listed from another stylesheet is that stylesheet's block.
  const sheet = pins.pinnedLocationOf(`file:${UTILITIES}`, 'utilities.css', ON_PAGE);
  assert.deepEqual(resolve(sheet, ON_PAGE, `file:${GLOBAL}`), { kind: 'not-here', reason: 'query-elsewhere' });
  assert.equal(target(sheet, ON_PAGE, `file:${GLOBAL}`, `file:${GLOBAL}`), `file:${GLOBAL}`);
});

test('pinned file deleted or renamed away: the pin is let go; an unread list or a closed file judges nothing', () => {
  const sheet = { kind: 'stylesheet', path: UTILITIES, label: 'utilities.css' };
  const inventory = { stylesheetPaths: [GLOBAL, UTILITIES], componentPaths: [BUTTON], openFile: { path: PAGE, tagScopes: ['scoped', 'global'] } };
  assert.equal(pins.pinnedLocationGone(sheet, inventory), false);
  assert.equal(pins.pinnedLocationGone(sheet, { ...inventory, stylesheetPaths: [GLOBAL] }), true, 'deleted');
  assert.equal(pins.pinnedLocationGone(sheet, { ...inventory, stylesheetPaths: [GLOBAL, '/site/src/styles/helpers.css'] }), true, 'renamed away');
  assert.equal(pins.pinnedLocationGone(sheet, { ...inventory, stylesheetPaths: [] }), false, 'the list has not landed');
  // While it exists but is not listed for this page, it is only not-here.
  assert.deepEqual(resolve(sheet, [file(GLOBAL, 0)]), { kind: 'not-here', reason: 'unreachable' });

  const componentPin = { kind: 'component', path: BUTTON, label: 'Button' };
  assert.equal(pins.pinnedLocationGone(componentPin, inventory), false);
  assert.equal(pins.pinnedLocationGone(componentPin, { ...inventory, componentPaths: ['/site/src/components/Card.astro'] }), true);
  const buttonOpen = { ...inventory, componentPaths: [], openFile: { path: BUTTON, tagScopes: ['scoped', 'global'] } };
  assert.equal(pins.pinnedLocationGone(componentPin, buttonOpen), false);
  assert.equal(pins.pinnedLocationGone(componentPin, { ...buttonOpen, openFile: { path: BUTTON, tagScopes: ['scoped'] } }), true, 'its global tag removed');

  const tagPin = { kind: 'tag', filePath: BUTTON, position: 1, scope: 'global', label: '<style is:global>' };
  assert.equal(pins.pinnedLocationGone(tagPin, buttonOpen), false);
  assert.equal(pins.pinnedLocationGone(tagPin, { ...buttonOpen, openFile: { path: BUTTON, tagScopes: ['global'] } }), true, 'the tag removed');
  assert.equal(pins.pinnedLocationGone(tagPin, inventory), false, 'its file is not open: nothing to judge by');
  assert.equal(pins.pinnedLocationGone(tagPin, { ...inventory, openFile: undefined }), false);
});

// Real documents: the write lands in the pinned stylesheet, and the file the selector already
// lives in is not touched.
function sheetDocument(filePath, order, css) {
  const region = pins.parseRegion({ start: 0, end: css.length, css, root: undefined });
  return new pins.EmbedDocument(
    {
      key: `file:${filePath}`,
      label: filePath,
      classNames: [],
      fromComponent: false,
      componentName: undefined,
      order,
      element: filePath,
      origin: { kind: 'file', path: filePath },
    },
    css,
    ['', ''],
    [region],
  );
}

test('a write while pinned goes into the pinned file, beside its rules, and nowhere else', () => {
  const globalCss = '.button { color: red; }';
  const utilitiesCss = '.u-hidden { display: none; }';
  const documents = [sheetDocument(GLOBAL, 0, globalCss), sheetDocument(UTILITIES, 1, utilitiesCss)];
  const documentByKey = new Map(documents.map((document) => [document.source.key, document]));
  const sources = documents.map((document) => ({
    key: document.source.key,
    order: document.source.order,
    origin: document.source.origin,
    tagScope: undefined,
  }));
  const pin = pins.pinnedLocationOf(`file:${UTILITIES}`, 'utilities.css', sources);
  // `.button` lives in global.css, so the automatic choice is global.css.
  const selectedEmbedKey = target(pin, sources, `file:${GLOBAL}`);
  const where = pins.embedWriteTarget({ model: undefined, selectedEmbedKey, documentByKey }, undefined);
  assert.ok(where);
  assert.equal(where.embedDocument.source.key, `file:${UTILITIES}`);
  const written = pins.createRuleForWrite(where.region, {
    nested: undefined,
    bpMedia: undefined,
    embedContext: undefined,
    wrapper: undefined,
    selector: '.button',
    write: { prop: 'padding', value: '1rem', important: false },
  });
  assert.equal(written, true);
  const utilities = where.region.root.toString();
  assert.ok(utilities.startsWith(utilitiesCss), 'the existing rule is untouched');
  assert.match(utilities, /\.button \{\s*padding: 1rem;?\s*\}/);
  assert.equal(documentByKey.get(`file:${GLOBAL}`).regions[0].root.toString(), globalCss, 'the selector’s own file is not written');

  // Unpinned, the same write goes to the automatic choice.
  const unpinned = pins.embedWriteTarget({ model: undefined, selectedEmbedKey: target(undefined, sources, `file:${GLOBAL}`), documentByKey }, undefined);
  assert.equal(unpinned.embedDocument.source.key, `file:${GLOBAL}`);
});

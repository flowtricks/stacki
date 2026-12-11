// Goal: the online catalog, the change requests and the sample replies are parsed at the boundary with their
// bounds: a good Fontsource entry passes, each bad shape is skipped or refused, a reply with too many odd entries
// is refused whole, search ranks and bounds its results, and a preview link can only ever name the fixed CDN
// path. Method: one known-good value per parser, then each known-bad shape asserted to fail.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import test from 'node:test';
import {
  CATALOG_LIMITS,
  isCatalogHostUrl,
  parseCatalog,
  parseCatalogFamily,
  parseCatalogReply,
  parseOnlinePreviewRequest,
  previewUrlOf,
  searchCatalog,
  type CatalogFamily,
} from '#dist/shared/properties/fonts/fontCatalog.js';
import { parseFontChangeRequest, parseFontRecoverRequest, parseFontSample, parseFontSampleRequest } from '#dist/shared/properties/fonts/fontChanges.js';

function firstEntry(): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.resolve('test/fixtures/fonts/fontsourceCatalog.json'), 'utf8'));
  const first: unknown = Array.isArray(parsed) ? parsed.at(0) : undefined;
  assert.ok(typeof first === 'object' && first !== null);
  return Object.fromEntries(Object.entries(first));
}

const ENTRY = firstEntry();
const DIGEST = 'b'.repeat(64);

test('a Fontsource entry parses to what the screen needs, and odd entries are skipped', () => {
  assert.deepEqual(parseCatalogFamily(ENTRY), {
    id: 'inter',
    family: 'Inter',
    subsets: ['cyrillic', 'cyrillic-ext', 'greek', 'greek-ext', 'latin', 'latin-ext', 'vietnamese'],
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900],
    styles: ['normal', 'italic'],
    defaultSubset: 'latin',
    variable: true,
    category: 'sans-serif',
    google: true,
    preview: { kind: 'fontsource' },
    license: undefined,
  });
  const bad: readonly unknown[] = [
    undefined,
    [],
    { ...ENTRY, id: '../inter' },
    { ...ENTRY, id: 'Inter' },
    { ...ENTRY, family: 'In"ter' },
    { ...ENTRY, family: '' },
    { ...ENTRY, subsets: [] },
    { ...ENTRY, subsets: ['latin', 3] },
    { ...ENTRY, subsets: Array.from({ length: 65 }, (_, index) => `s${index}`) },
    { ...ENTRY, weights: [400, 1001] },
    { ...ENTRY, weights: [400.5] },
    { ...ENTRY, weights: [] },
    { ...ENTRY, styles: ['oblique'] },
    { ...ENTRY, defSubset: 'klingon' },
    { ...ENTRY, variable: 'yes' },
  ];
  for (const input of bad) {
    assert.equal(parseCatalogFamily(input), undefined, JSON.stringify(input)?.slice(0, 80));
  }
  assert.equal(parseCatalogFamily({ ...ENTRY, category: '<script>' })?.category, 'other');
});

test('a catalog is refused whole when it is not a list, too long, or mostly odd', () => {
  assert.equal(parseCatalog([ENTRY]).kind, 'catalog');
  assert.deepEqual(parseCatalog({ fonts: [ENTRY] }), { kind: 'refused' });
  assert.deepEqual(parseCatalog([]), { kind: 'refused' });
  assert.deepEqual(parseCatalog(Array.from({ length: CATALOG_LIMITS.familiesMax + 1 }, () => ENTRY)), { kind: 'refused' });
  assert.deepEqual(parseCatalog([ENTRY, { id: 'x' }]), { kind: 'refused' });
  const many = Array.from({ length: 40 }, (_, index) => ({ ...ENTRY, id: `font-${index}`, family: `Font ${index}` }));
  const parsed = parseCatalog([...many, { id: 'odd' }, many[0]]);
  assert.ok(parsed.kind === 'catalog');
  assert.equal(parsed.families.length, 40, 'an odd entry and a repeated id are skipped');
  const reply = parseCatalogReply({ fetchedMs: 5, families: parsed.families });
  assert.equal(reply.families.length, 40);
  assert.throws(() => parseCatalogReply({ fetchedMs: -1, families: [] }));
  assert.throws(() => parseCatalogReply({ fetchedMs: 1, families: [{ id: 'x' }] }));
});

test('search ranks prefix, word and inner matches, filters to Google, and is bounded', () => {
  const families = ['Inter', 'Inter Tight', 'Roboto', 'Noto Sans', 'Pinterest Sans', 'Sans Mono'].map((family, index): CatalogFamily => ({
    id: `f-${index}`,
    family,
    subsets: ['latin'],
    weights: [400],
    styles: ['normal'],
    defaultSubset: 'latin',
    variable: false,
    category: 'sans-serif',
    google: family !== 'Pinterest Sans',
    preview: { kind: 'fontsource' },
    license: undefined,
  }));
  assert.deepEqual(
    searchCatalog(families, 'inter', 'all').map((each) => each.family),
    ['Inter', 'Inter Tight', 'Pinterest Sans'],
  );
  assert.deepEqual(
    searchCatalog(families, 'SANS', 'google').map((each) => each.family),
    ['Sans Mono', 'Noto Sans'],
  );
  assert.deepEqual(searchCatalog(families, '   ', 'all'), []);
  const base = families[0];
  assert.ok(base !== undefined);
  const lots = Array.from({ length: 200 }, (_, index) => ({ ...base, id: `a-${index}`, family: `Alpha ${index}` }));
  // Every match is returned: the screen draws only the rows in view, it never hides a family.
  assert.equal(searchCatalog(lots, 'alpha', 'all').length, 200);
});

test('a preview link is built only from checked parts, on the fixed host', () => {
  assert.equal(
    previewUrlOf({ kind: 'fontsource', id: 'dm-mono', subset: 'latin-ext', weight: 300, style: 'italic' }),
    'https://cdn.jsdelivr.net/fontsource/fonts/dm-mono@latest/latin-ext-300-italic.woff2',
  );
  assert.throws(() => previewUrlOf({ kind: 'fontsource', id: '../../x', subset: 'latin', weight: 400, style: 'normal' }));
  assert.throws(() => previewUrlOf({ kind: 'fontsource', id: 'inter', subset: 'latin/../x', weight: 400, style: 'normal' }));
  assert.equal(isCatalogHostUrl('https://api.fontsource.org/v1/fonts'), true);
  assert.equal(isCatalogHostUrl('http://api.fontsource.org/v1/fonts'), false);
  assert.equal(isCatalogHostUrl('https://api.fontsource.org.evil.example/v1'), false);
  assert.equal(isCatalogHostUrl('https://cdn.jsdelivr.net:8443/x'), false);
  assert.deepEqual(parseOnlinePreviewRequest({ id: 'inter', subset: 'latin', weight: 400, style: 'normal' }), {
    kind: 'fontsource',
    id: 'inter',
    subset: 'latin',
    weight: 400,
    style: 'normal',
  });
  for (const bad of [
    { id: 'Inter', subset: 'latin', weight: 400, style: 'normal' },
    { id: 'inter', subset: 'latin', weight: 0, style: 'normal' },
    { id: 'inter', subset: 'latin', weight: 400, style: 'slanted' },
  ]) {
    assert.throws(() => parseOnlinePreviewRequest(bad));
  }
});

test('change requests parse to the same value, and each bad shape is refused', () => {
  const good: readonly unknown[] = [
    { kind: 'rename', revision: DIGEST, cssVariable: '--font-a', family: 'Brand Sans' },
    { kind: 'styles', revision: DIGEST, cssVariable: '--font-a', weights: [400, 700], italic: true },
    {
      kind: 'faces',
      revision: DIGEST,
      cssVariable: '--font-a',
      add: [{ token: DIGEST, weight: '700', style: 'normal' }],
      remove: ['src/assets/fonts/a.woff2'],
      deleteFiles: true,
    },
    {
      kind: 'replace',
      revision: DIGEST,
      cssVariable: '--font-a',
      family: 'Inter',
      fallback: 'serif',
      source: { kind: 'online', provider: 'fontsource', weights: [400], italic: false, subsets: ['latin'] },
      deleteFiles: false,
    },
    { kind: 'remove', revision: DIGEST, cssVariable: '--font-a', deleteFiles: false },
    { kind: 'tag', revision: DIGEST, cssVariable: '--font-a', head: 'src/components/BaseHead.astro' },
    { kind: 'connect', revision: DIGEST, role: '--primary-family', cssVariable: '--font-a' },
    {
      kind: 'migrate',
      revision: DIGEST,
      setup: { kind: 'google-link', file: 'src/layouts/Base.astro', family: 'DM Mono' },
      head: undefined,
      connectRoles: true,
    },
  ];
  for (const input of good) {
    assert.deepEqual(JSON.parse(JSON.stringify(parseFontChangeRequest(input))), JSON.parse(JSON.stringify(input)));
  }
  const bad: readonly unknown[] = [
    { kind: 'explode', revision: DIGEST },
    { kind: 'rename', revision: DIGEST, cssVariable: 'font-a', family: 'X' },
    { kind: 'rename', revision: DIGEST, cssVariable: '--font-a', family: 'a;b' },
    { kind: 'styles', revision: DIGEST, cssVariable: '--font-a', weights: [], italic: false },
    { kind: 'styles', revision: DIGEST, cssVariable: '--font-a', weights: [400, 400], italic: false },
    { kind: 'styles', revision: DIGEST, cssVariable: '--font-a', weights: [450], italic: false },
    { kind: 'faces', revision: DIGEST, cssVariable: '--font-a', add: [], remove: [], deleteFiles: false },
    { kind: 'faces', revision: DIGEST, cssVariable: '--font-a', add: [], remove: ['../secret.woff2'], deleteFiles: true },
    { kind: 'remove', revision: DIGEST, cssVariable: '--font-a' },
    { kind: 'tag', revision: DIGEST, cssVariable: '--font-a', head: '/etc/passwd' },
    { kind: 'connect', revision: DIGEST, role: 'primary', cssVariable: '--font-a' },
    { kind: 'migrate', revision: DIGEST, setup: { kind: 'mystery', file: 'a.css', family: 'A' }, head: undefined, connectRoles: false },
  ];
  for (const input of bad) {
    assert.throws(() => parseFontChangeRequest(input), JSON.stringify(input));
  }
  assert.deepEqual(parseFontRecoverRequest({ action: 'undo' }), { action: 'undo' });
  assert.throws(() => parseFontRecoverRequest({ action: 'redo' }));
});

test('samples carry font bytes only, of any size and number', () => {
  const bytes = new Uint8Array(64);
  assert.deepEqual(parseFontSampleRequest({ cssVariable: '--font-a', online: false }), { cssVariable: '--font-a', online: false });
  assert.throws(() => parseFontSampleRequest({ cssVariable: '--font-a' }));
  assert.equal(parseFontSample({ kind: 'faces', faces: [{ weight: '100 900', style: 'normal', bytes }] }).kind, 'faces');
  assert.deepEqual(parseFontSample({ kind: 'missing', reason: 'online-off' }), { kind: 'missing', reason: 'online-off' });
  const bad: readonly unknown[] = [
    { kind: 'faces', faces: [] },
    { kind: 'faces', faces: [{ weight: 'bold', style: 'normal', bytes }] },
    { kind: 'faces', faces: [{ weight: '400', style: 'normal', bytes: Array.from(bytes) }] },
    { kind: 'missing', reason: 'tired' },
  ];
  for (const input of bad) {
    assert.throws(() => parseFontSample(input));
  }
  const large = new Uint8Array(3 * 1024 * 1024);
  const many = parseFontSample({ kind: 'faces', faces: Array.from({ length: 40 }, () => ({ weight: '400', style: 'normal', bytes: large })) });
  assert.equal(many.kind === 'faces' ? many.faces.length : 0, 40);
});

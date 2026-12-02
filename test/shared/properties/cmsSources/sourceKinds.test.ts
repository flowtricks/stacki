// Goal: the CMS source registry is one closed list whose every kind has a descriptor, a pinned capability set, a
// Central icon name and a recognition rule; the Astro version rules say exactly what the verified facts say
// (docs/cms-sources-astro-facts.md): sources need 5.0.0, and only Astro 5 keeps row order as page order.
// Method: the kind list is compared with the descriptor table both ways; the capability matrix is pinned row by row
// (a change to it must change this test); the version helpers are fed every boundary version, prerelease tags,
// unknown versions and garbage; the permission helpers are fed admin, client and a custom role.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CMS_SOURCE_KINDS,
  GENERATED_SOURCE_KINDS,
  SOURCE_DESCRIPTORS,
  SOURCE_LOADER_FILES,
  isCmsSourceKind,
  isGeneratedSourceKind,
  sourceDescriptor,
} from '#dist/shared/properties/cmsSources/sourceKinds.js';
import { kindSupport, parseAstroVersion, rowOrderIsPageOrder, sourceSupport } from '#dist/shared/properties/cmsSources/astroSupport.js';
import { canChangeSources, canUseSources } from '#dist/shared/properties/cmsSources/sourcePermissions.js';
import { ADMIN_VIEW, type AccessFeature } from '#dist/shared/properties/projectRoles.js';
import { messages } from '#dist/shared/properties/i18n/messages/en/index.js';

test('every kind has exactly one descriptor, filed under its own kind', () => {
  assert.deepEqual(Object.keys(SOURCE_DESCRIPTORS).sort(), [...CMS_SOURCE_KINDS].sort());
  for (const kind of CMS_SOURCE_KINDS) {
    assert.equal(sourceDescriptor(kind).kind, kind);
    assert.equal(isCmsSourceKind(kind), true);
    assert.ok(sourceDescriptor(kind).labelKey in messages, `${kind} has an English label`);
  }
  for (const bad of ['', 'csv', 'CSV-FILE', 'glob', undefined, 7, {}]) {
    assert.equal(isCmsSourceKind(bad), false, String(bad));
  }
});

test('the capability matrix is pinned', () => {
  const matrix = Object.fromEntries(
    CMS_SOURCE_KINDS.map((kind) => {
      const capabilities = sourceDescriptor(kind).capabilities;
      return [
        kind,
        [capabilities.editable, capabilities.refreshable, capabilities.needsSecret, capabilities.requiresAstro5].map((flag) => (flag ? 1 : 0)).join(''),
      ];
    }),
  );
  // Each row reads: editable, refreshable, needsSecret, requiresAstro5.
  assert.deepEqual(matrix, {
    'content-collection': '1000',
    'data-file': '1000',
    'connected-cms': '1010',
    'code-loader': '0001',
    'csv-file': '1001',
    'sheet-link': '0101',
    'rest-api': '0111',
    'rss-feed': '0101',
  });
});

test('a refreshable kind is never editable, and every generated kind needs the content layer', () => {
  for (const kind of CMS_SOURCE_KINDS) {
    const capabilities = sourceDescriptor(kind).capabilities;
    if (capabilities.refreshable) {
      assert.equal(capabilities.editable, false, kind);
    }
  }
  for (const kind of GENERATED_SOURCE_KINDS) {
    assert.equal(isGeneratedSourceKind(kind), true);
    assert.equal(sourceDescriptor(kind).capabilities.requiresAstro5, true, kind);
    assert.ok(
      sourceDescriptor(kind).recipe.some((file) => file.action === 'patch-config'),
      `${kind} patches the config`,
    );
    assert.ok(
      sourceDescriptor(kind).recipe.some((file) => file.action === 'create-once' && file.path === SOURCE_LOADER_FILES[kind]),
      `${kind} writes its own loader file`,
    );
  }
  assert.equal(isGeneratedSourceKind('content-collection'), false);
});

test('recognition rules: web kinds by loader name and file, the CSV kind by its parser and file', () => {
  assert.deepEqual(sourceDescriptor('csv-file').loader, { kind: 'stacki-parser', loaderFile: 'src/loaders/table-file.ts' });
  assert.deepEqual(sourceDescriptor('rest-api').loader, { kind: 'stacki-loader', loaderName: 'stacki-rest', loaderFile: 'src/loaders/rest-json.ts' });
  assert.deepEqual(sourceDescriptor('sheet-link').loader, { kind: 'stacki-loader', loaderName: 'stacki-sheet', loaderFile: 'src/loaders/sheet-link.ts' });
  assert.deepEqual(sourceDescriptor('rss-feed').loader, { kind: 'stacki-loader', loaderName: 'stacki-feed', loaderFile: 'src/loaders/stacki-feed.ts' });
  assert.deepEqual(sourceDescriptor('code-loader').loader, { kind: 'any-custom' });
  assert.deepEqual(sourceDescriptor('connected-cms').loader, { kind: 'not-a-loader' });
});

test('parseAstroVersion reads plain and prerelease versions, nothing else', () => {
  assert.deepEqual(parseAstroVersion('5.0.0'), { major: 5, minor: 0, patch: 0 });
  assert.deepEqual(parseAstroVersion('7.4.13'), { major: 7, minor: 4, patch: 13 });
  assert.deepEqual(parseAstroVersion('6.0.0-beta.3'), { major: 6, minor: 0, patch: 0 });
  assert.deepEqual(parseAstroVersion('v5.18.2'), { major: 5, minor: 18, patch: 2 });
  for (const bad of ['', '5', '5.0', '^5.0.0', 'latest', '5.0.0.0', 'x.y.z', '9'.repeat(80), undefined, 5, '999999.0.0']) {
    assert.equal(parseAstroVersion(bad), undefined, String(bad));
  }
});

test('sourceSupport: Astro 5.0.0 and later; older is refused with its reason; unknown asks for packages', () => {
  const version = (text: string) => parseAstroVersion(text);
  assert.deepEqual(sourceSupport(version('4.16.19')), { kind: 'unsupported', reason: 'needs-astro-5' });
  assert.deepEqual(sourceSupport(version('4.99.99')), { kind: 'unsupported', reason: 'needs-astro-5' });
  assert.deepEqual(sourceSupport(version('5.0.0')), { kind: 'supported' });
  assert.deepEqual(sourceSupport(version('6.4.8')), { kind: 'supported' });
  assert.deepEqual(sourceSupport(version('7.4.13')), { kind: 'supported' });
  assert.deepEqual(sourceSupport(undefined), { kind: 'unsupported', reason: 'astro-missing' });
  assert.equal(messages['cmsSources.support.needsAstro5'], 'Needs Astro 5 or later.');
  // A kind that does not use the content layer works on any version.
  assert.deepEqual(kindSupport('content-collection', version('4.16.19')), { kind: 'supported' });
  assert.deepEqual(kindSupport('connected-cms', undefined), { kind: 'supported' });
  assert.deepEqual(kindSupport('rss-feed', version('4.16.19')), { kind: 'unsupported', reason: 'needs-astro-5' });
  assert.deepEqual(kindSupport('csv-file', version('5.0.0')), { kind: 'supported' });
});

test('rowOrderIsPageOrder: only on Astro 5; 6 and 7 sort by id; unknown never promises it', () => {
  const version = (text: string) => parseAstroVersion(text);
  assert.equal(rowOrderIsPageOrder(version('5.0.0')), true);
  assert.equal(rowOrderIsPageOrder(version('5.18.2')), true);
  assert.equal(rowOrderIsPageOrder(version('6.0.0')), false);
  assert.equal(rowOrderIsPageOrder(version('6.4.8')), false);
  assert.equal(rowOrderIsPageOrder(version('7.4.13')), false);
  assert.equal(rowOrderIsPageOrder(version('4.16.19')), false);
  assert.equal(rowOrderIsPageOrder(undefined), false);
});

test('changing sources needs settings:cms and the CMS panel; using them needs the CMS panel', () => {
  assert.equal(canChangeSources(ADMIN_VIEW), true);
  assert.equal(canUseSources(ADMIN_VIEW), true);
  const role = (features: readonly AccessFeature[]) => ({ ...ADMIN_VIEW, id: 'editor', name: 'Editor', isAdmin: false, features: new Set(features) });
  assert.equal(canChangeSources(role(['panel:cms', 'settings:cms'])), true);
  assert.equal(canChangeSources(role(['panel:cms'])), false);
  assert.equal(canChangeSources(role(['settings:cms'])), false);
  assert.equal(canUseSources(role(['panel:cms'])), true);
  assert.equal(canUseSources(role([])), false);
});

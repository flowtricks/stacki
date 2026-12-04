// Goal: the family lists of Bunny Fonts, Fontshare and an Adobe Fonts web project, and the requests and replies that
// carry them, are parsed at the boundary with their bounds: each recorded reply passes and yields what the screen
// needs; each hostile or odd shape is skipped or refused; a preview link can only name the provider's fixed file
// path; and the provider values (an Adobe project ID, a package name) are checked the same way everywhere.
// Method: the recorded replies in test/fixtures/fonts/ (bunnyList.json and fontshareFonts.json were trimmed from live
// replies on 2026-12-03; adobeProject.json follows Adobe's documented example, since no live web project was
// available), then each known-bad shape asserted to fail. Nothing here reaches the network.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import test from 'node:test';
import {
  CATALOG_LIMITS,
  isCatalogHostUrl,
  parseCatalogReply,
  parseOnlinePreviewRequest,
  previewFaceOf,
  previewUrlOf,
} from '#dist/shared/properties/fonts/fontCatalog.js';
import {
  adobeProjectUrl,
  fontshareListUrl,
  googleIconsCatalog,
  parseAdobeProject,
  parseBunnyCatalog,
  parseFontsharePage,
} from '#dist/shared/properties/fonts/fontProviderCatalogs.js';
import { isAdobeProjectId, isPackageName } from '#dist/shared/properties/fonts/fontProviderRegistry.js';
import { parseCatalogRequest, parsePackageFonts } from '#dist/shared/properties/fonts/fontProviderRequests.js';

function fixture(name: string): unknown {
  return JSON.parse(fs.readFileSync(path.resolve('test/fixtures/fonts', name), 'utf8'));
}

function record(input: unknown): Readonly<Record<string, unknown>> {
  assert.ok(typeof input === 'object' && input !== null && !Array.isArray(input));
  return Object.fromEntries(Object.entries(input));
}

test('Bunny Fonts: the recorded list parses, with its subsets, weights and styles', () => {
  const parsed = parseBunnyCatalog(fixture('bunnyList.json'));
  assert.equal(parsed.kind, 'catalog');
  assert.ok(parsed.kind === 'catalog');
  const inter = parsed.families.find((family) => family.id === 'inter');
  assert.ok(inter !== undefined);
  assert.equal(inter.family, 'Inter');
  assert.deepEqual(inter.weights, [100, 200, 300, 400, 500, 600, 700, 800, 900]);
  assert.deepEqual(inter.styles, ['normal', 'italic']);
  assert.ok(inter.subsets.includes('latin'));
  assert.deepEqual(inter.preview, { kind: 'bunny' });
  const face = previewFaceOf(inter, 700, 'italic');
  assert.ok(face !== undefined);
  assert.equal(previewUrlOf(face), 'https://fonts.bunny.net/inter/files/inter-latin-700-italic.woff2');
});

test('Bunny Fonts: hostile and odd lists are refused, one odd family among many is skipped', () => {
  const good = record(fixture('bunnyList.json'));
  const inter = record(good['inter']);
  for (const bad of [undefined, JSON.parse('null'), [], 'list', {}, { '../x': inter }]) {
    assert.deepEqual(parseBunnyCatalog(bad), { kind: 'refused' }, JSON.stringify(bad));
  }
  const many = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`family-${index}`, { ...inter, familyName: `Family ${index}` }]));
  const parsed = parseBunnyCatalog({ ...many, 'odd-one': { ...inter, weights: 'bold' } });
  assert.ok(parsed.kind === 'catalog');
  assert.equal(parsed.families.length, 30);
  for (const odd of [
    { ...inter, familyName: 'In"ter' },
    { ...inter, variants: {} },
    { ...inter, weights: [1500] },
    { ...inter, styles: ['oblique'] },
  ]) {
    assert.deepEqual(parseBunnyCatalog({ only: odd }), { kind: 'refused' });
  }
  const tooMany = Object.fromEntries(Array.from({ length: CATALOG_LIMITS.familiesMax + 1 }, (_, index) => [`f-${index}`, inter]));
  assert.deepEqual(parseBunnyCatalog(tooMany), { kind: 'refused' });
});

test('Fontshare: the recorded page parses, with its file keys as samples and its licence', () => {
  const parsed = parseFontsharePage(fixture('fontshareFonts.json'));
  assert.ok(parsed.kind === 'page');
  assert.equal(parsed.more, false);
  const satoshi = parsed.families.find((family) => family.family === 'Satoshi');
  assert.ok(satoshi !== undefined);
  assert.equal(satoshi.id, 'satoshi');
  assert.equal(satoshi.category, 'sans-serif');
  assert.equal(satoshi.license, 'itf-ffl');
  assert.ok(satoshi.weights.includes(400));
  assert.deepEqual(satoshi.styles, ['normal', 'italic']);
  const face = previewFaceOf(satoshi, 400, 'normal');
  assert.ok(face !== undefined && face.kind === 'fontshare');
  assert.match(previewUrlOf(face), /^https:\/\/cdn\.fontshare\.com\/wf\/[A-Z0-9]{32}\/[A-Z0-9]{32}\/[A-Z0-9]{32}\.woff2$/);
  // A slug written with capitals still names its family in the list.
  assert.ok(parsed.families.some((family) => family.id === 'bevietnam-pro'));
  assert.equal(fontshareListUrl(2), 'https://api.fontshare.com/v2/fonts?offset=200&limit=100');
  assert.throws(() => fontshareListUrl(CATALOG_LIMITS.pagesMax), /Assertion failed/);
});

test('Fontshare: a face file elsewhere than its CDN, or an odd page, is refused', () => {
  const page = record(fixture('fontshareFonts.json'));
  assert.ok(Array.isArray(page['fonts']));
  const fonts: readonly unknown[] = page['fonts'];
  const first = record(fonts[0]);
  assert.ok(Array.isArray(first['styles']));
  const styles: readonly unknown[] = first['styles'];
  const style = record(styles[0]);
  const elsewhere = { ...first, styles: [{ ...style, file: '//evil.example.org/wf/A/B/C' }] };
  assert.deepEqual(parseFontsharePage({ has_more: false, fonts: [elsewhere] }), { kind: 'refused' });
  for (const bad of [undefined, [], { fonts: [] }, { fonts: 'x', has_more: false }, { fonts: Array.from({ length: 101 }, () => first), has_more: false }]) {
    assert.deepEqual(parseFontsharePage(bad), { kind: 'refused' }, String(JSON.stringify(bad)).slice(0, 60));
  }
  assert.deepEqual(parseFontsharePage({ fonts: [], has_more: false }), { kind: 'page', families: [], more: false });
});

test('Adobe Fonts: a published project lists its families from their variation codes; no sample is offered', () => {
  const parsed = parseAdobeProject(fixture('adobeProject.json'));
  assert.ok(parsed.kind === 'catalog');
  assert.deepEqual(
    parsed.families.map((family) => [family.family, family.weights, family.styles]),
    [
      ['Droid Sans', [400], ['normal']],
      ['Proxima Nova', [400, 700], ['normal', 'italic']],
    ],
  );
  const droid = parsed.families[0];
  assert.ok(droid !== undefined);
  assert.equal(previewFaceOf(droid, 400, 'normal'), undefined);
  for (const bad of [
    undefined,
    { errors: ['Not Found'] },
    { kit: {} },
    { kit: { families: [] } },
    { kit: { families: [{ name: 'X', slug: 'x', variations: ['q9'] }] } },
  ]) {
    assert.deepEqual(parseAdobeProject(bad), { kind: 'refused' }, JSON.stringify(bad));
  }
  assert.equal(adobeProjectUrl('nfx3ygt'), 'https://typekit.com/api/v1/json/kits/nfx3ygt/published');
  assert.throws(() => adobeProjectUrl('../x'), /Assertion failed/);
});

test('Google Icons is a fixed list with no download', () => {
  const families = googleIconsCatalog();
  assert.ok(families.length > 0);
  assert.ok(families.every((family) => family.preview.kind === 'none' && family.styles.length === 1));
  assert.ok(families.some((family) => family.family === 'Material Symbols Outlined'));
});

test('a catalog handed on by the host is parsed again, preview and licence included', () => {
  const page = parseFontsharePage(fixture('fontshareFonts.json'));
  assert.ok(page.kind === 'page');
  const reply = parseCatalogReply(JSON.parse(JSON.stringify({ fetchedMs: 5, families: page.families })));
  assert.deepEqual(reply.families, page.families);
  const first = page.families[0];
  assert.ok(first !== undefined);
  assert.throws(() =>
    parseCatalogReply({ fetchedMs: 5, families: [{ ...first, preview: { kind: 'fontshare', faces: [{ weight: 400, style: 'normal', key: '../x' }] } }] }),
  );
  assert.throws(() => parseCatalogReply({ fetchedMs: 5, families: [{ ...first, license: 'Free!' }] }));
  assert.throws(() => parseCatalogReply({ fetchedMs: 5, families: [{ ...first, preview: { kind: 'remote', url: 'https://evil.example.org' } }] }));
});

test('preview requests name only fixed paths on the allowed hosts', () => {
  assert.deepEqual(parseOnlinePreviewRequest({ id: 'inter', subset: 'latin', weight: 400, style: 'normal' }), {
    kind: 'fontsource',
    id: 'inter',
    subset: 'latin',
    weight: 400,
    style: 'normal',
  });
  assert.equal(parseOnlinePreviewRequest({ kind: 'bunny', id: 'inter', subset: 'latin', weight: 400, style: 'normal' }).kind, 'bunny');
  const key = `${'A'.repeat(32)}/${'B'.repeat(32)}/${'C'.repeat(32)}`;
  assert.equal(parseOnlinePreviewRequest({ kind: 'fontshare', key, weight: 400, style: 'italic' }).kind, 'fontshare');
  for (const bad of [
    { kind: 'fontshare', key: 'https://evil.example.org/x', weight: 400, style: 'normal' },
    { kind: 'bunny', id: '../x', subset: 'latin', weight: 400, style: 'normal' },
    { kind: 'adobe', id: 'x', subset: 'latin', weight: 400, style: 'normal' },
    { kind: 'bunny', id: 'inter', subset: 'latin', weight: 400.5, style: 'normal' },
  ]) {
    assert.throws(() => parseOnlinePreviewRequest(bad), Error, JSON.stringify(bad));
  }
  for (const host of ['fonts.bunny.net', 'api.fontshare.com', 'cdn.fontshare.com', 'typekit.com']) {
    assert.ok(isCatalogHostUrl(`https://${host}/x`));
    assert.equal(isCatalogHostUrl(`http://${host}/x`), false);
  }
  assert.equal(isCatalogHostUrl('https://use.typekit.net/x.css'), false);
});

test('catalog requests and provider values are checked', () => {
  assert.deepEqual(parseCatalogRequest(undefined), { catalog: 'fontsource' });
  assert.deepEqual(parseCatalogRequest({ catalog: 'bunny' }), { catalog: 'bunny' });
  assert.deepEqual(parseCatalogRequest({ catalog: 'adobe-kit', project: 'nfx3ygt' }), { catalog: 'adobe-kit', project: 'nfx3ygt' });
  for (const bad of [{ catalog: 'google' }, { catalog: 'adobe-kit' }, { catalog: 'adobe-kit', project: 'NFX 3' }, 'bunny']) {
    assert.throws(() => parseCatalogRequest(bad), Error, JSON.stringify(bad));
  }
  assert.ok(isAdobeProjectId('nfx3ygt'));
  for (const bad of ['', 'abc', 'ABC1234', 'abc 123', 'a'.repeat(33), '../abcd']) {
    assert.equal(isAdobeProjectId(bad), false, bad);
  }
  for (const good of ['@fontsource/inter', '@fontsource-variable/inter', 'typeface-roboto', '@fortawesome/fontawesome-free']) {
    assert.ok(isPackageName(good), good);
  }
  for (const bad of ['', '@x', 'Inter', '../x', '@scope/../x', 'a b', 'x'.repeat(215)]) {
    assert.equal(isPackageName(bad), false, bad);
  }
});

test('package fonts replies are parsed with their bounds', () => {
  const good = {
    packages: [{ name: '@fontsource/inter', version: '^5.0.0', installed: true, families: [{ family: 'Inter', weights: [400, 700], styles: ['normal'] }] }],
  };
  assert.deepEqual(parsePackageFonts(good), good);
  for (const bad of [
    { packages: [{ name: 'Bad Name', installed: true, families: [] }] },
    { packages: [{ name: 'x-font', installed: 'yes', families: [] }] },
    { packages: [{ name: 'x-font', installed: true, families: [{ family: 'X', weights: [450], styles: [] }] }] },
    { packages: [{ name: 'x-font', installed: true, families: [{ family: 'X', weights: [], styles: ['oblique'] }] }] },
  ]) {
    assert.throws(() => parsePackageFonts(bad), Error, JSON.stringify(bad).slice(0, 80));
  }
  // Every font package a project installs is listed (AGENTS.md rule 11): past the old 60.
  const many = { packages: Array.from({ length: 500 }, () => ({ name: 'x-font', installed: false, families: [] })) };
  assert.equal(parsePackageFonts(many).packages.length, 500);
});

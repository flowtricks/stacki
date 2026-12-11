// Goal: the Config screen's option catalog is exactly what the installed Astro accepts. The checked-in generated
// module matches a fresh derivation from studio/node_modules (Astro's Zod schema, turned into JSON Schema by Zod
// itself, and its documentation comments); every curated option names a path Astro's schema has, offers only
// values the schema takes, and has words in English; every schema option without curated words still appears,
// under "More options" (or "Experimental") by its key; versions gate options newer than a project's Astro; and the
// text formats refuse paths out of the project, line breaks and malformed targets. Method: load the installed
// schema the way scripts/build/astroCatalog.mts does (a development-time dependency, never a project's config),
// then hold the catalog to it. Without Studio's Astro installed the schema checks skip and say so.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { astroCatalogModule, deriveAstroOptions, schemaAccepts, schemaNodeAt } from '../../../../scripts/build/astroCatalogSource.mts';
import { ASTRO_CATALOG_VERSION, ASTRO_OPTIONS } from '#dist/shared/properties/generated/astroConfigCatalog.js';
import { CONFIG_OPTIONS, CURATED_OPTIONS, parseOptionValue, supportedOn, configOption } from '#dist/shared/properties/configOptions/configCatalog.js';
import { CONFIG_OPTIONS_LIMITS } from '#dist/shared/properties/configOptions/configOptionsLimits.js';
import { parseTextValue } from '#dist/shared/properties/configOptions/textFormats.js';
import { messages as english } from '#dist/shared/properties/i18n/messages/en/index.js';

const STUDIO = path.resolve('studio/node_modules');
const BASE = path.join(STUDIO, 'astro/dist/core/config/schemas/base.js');

function hasMember<K extends string>(value: unknown, key: K): value is Readonly<Record<K, unknown>> {
  return typeof value === 'object' && value !== null && key in value;
}

async function installedSchema(): Promise<{ readonly schema: unknown; readonly docs: string; readonly version: string } | undefined> {
  if (!fs.existsSync(BASE)) {
    return undefined;
  }
  const zod: unknown = await import(pathToFileURL(path.join(STUDIO, 'zod/v4/index.js')).href);
  const base: unknown = await import(pathToFileURL(BASE).href);
  const manifest: unknown = JSON.parse(fs.readFileSync(path.join(STUDIO, 'astro/package.json'), 'utf8'));
  assert.ok(hasMember(zod, 'toJSONSchema'));
  assert.ok(hasMember(base, 'AstroConfigSchema'));
  assert.ok(hasMember(manifest, 'version'));
  const toJSONSchema = zod.toJSONSchema;
  const version = manifest.version;
  assert.ok(typeof toJSONSchema === 'function');
  assert.ok(typeof version === 'string');
  const schema: unknown = Reflect.apply(toJSONSchema, zod, [base.AstroConfigSchema, { io: 'input', unrepresentable: 'any', cycles: 'ref', reused: 'inline' }]);
  const docs = fs.readFileSync(path.join(STUDIO, 'astro/dist/types/public/config.d.ts'), 'utf8');
  return { schema, docs, version };
}

test('the generated catalog is what the installed Astro says', async (context) => {
  const installed = await installedSchema();
  if (installed === undefined) {
    context.skip('Astro is not installed in studio/node_modules');
    return;
  }
  const derived = deriveAstroOptions(installed.schema, installed.docs);
  assert.equal(ASTRO_CATALOG_VERSION, installed.version);
  assert.deepEqual(ASTRO_OPTIONS, derived, 'run node scripts/build/astroCatalog.mts after upgrading Studio’s Astro');
  assert.equal(fs.readFileSync('shared/properties/generated/astroConfigCatalog.ts', 'utf8'), astroCatalogModule(installed.version, derived));
});

test('every curated option is a path Astro’s schema has, offering only values the schema takes', async (context) => {
  const installed = await installedSchema();
  if (installed === undefined) {
    context.skip('Astro is not installed in studio/node_modules');
    return;
  }
  for (const curated of CURATED_OPTIONS) {
    if (curated.path.startsWith('vite.')) {
      continue;
    }
    const node = schemaNodeAt(installed.schema, curated.path);
    assert.ok(node !== undefined, `${curated.path} is in Astro’s schema`);
    const option = configOption(curated.path);
    assert.ok(option !== undefined);
    assert.ok(schemaAccepts(node, option.type), `${curated.path}: ${JSON.stringify(option.type)} is a subset of the schema`);
  }
});

test('options without curated words land in More options or Experimental, by key, and nothing is lost', () => {
  const curated = new Set(CURATED_OPTIONS.map((option) => option.path));
  const listed = new Set(CONFIG_OPTIONS.map((option) => option.id));
  for (const option of ASTRO_OPTIONS) {
    const covered = listed.has(option.path) || CURATED_OPTIONS.some((each) => each.path.startsWith(`${option.path}.`));
    assert.ok(covered, `${option.path} appears`);
    if (!curated.has(option.path) && listed.has(option.path)) {
      const shown = configOption(option.path);
      assert.equal(shown?.curated, undefined);
      assert.equal(shown?.group, option.path.startsWith('experimental.') ? 'experimental' : 'more');
    }
  }
  assert.ok(CONFIG_OPTIONS.length <= CONFIG_OPTIONS_LIMITS.optionsMax);
  assert.equal(new Set(CONFIG_OPTIONS.map((option) => option.id)).size, CONFIG_OPTIONS.length, 'each option once');
  for (const option of CONFIG_OPTIONS) {
    assert.ok(option.path.length <= CONFIG_OPTIONS_LIMITS.pathSegmentsMax, option.id);
    assert.ok(option.id.length <= CONFIG_OPTIONS_LIMITS.pathCharsMax, option.id);
    assert.ok((option.curated?.synonyms ?? []).length <= CONFIG_OPTIONS_LIMITS.synonymsMax, option.id);
    for (const key of [option.curated?.label, option.curated?.help, option.curated?.fallbackWords, ...Object.values(option.curated?.choiceLabels ?? {})]) {
      if (key !== undefined) {
        assert.ok(key in english, `${option.id}: ${key} has English words`);
      }
    }
    // A default the catalog shows is one the option's own check accepts (else the screen would offer it as a value it refuses).
    if (option.fallback !== undefined && option.control !== 'code' && option.siteField === undefined) {
      assert.doesNotThrow(() => parseOptionValue(option, option.fallback), option.id);
    }
  }
});

test('the curated counts are stated, so a change to the catalog is a visible change here', () => {
  const curated = CONFIG_OPTIONS.filter((option) => option.curated !== undefined).length;
  // Uncurated options are filed under Other options by their key (the curated env options are filed there too, but
  // their home is the Secrets screen).
  const more = CONFIG_OPTIONS.filter((option) => option.group === 'more' && option.curated === undefined).length;
  const editable = CONFIG_OPTIONS.filter((option) => option.control !== 'code').length;
  assert.deepEqual({ all: CONFIG_OPTIONS.length, curated, more, editable }, { all: 104, curated: 86, more: 18, editable: 76 });
});

test('versions gate options newer than the project’s Astro', () => {
  const incremental = configOption('experimental.incrementalBuild');
  assert.ok(incremental !== undefined);
  assert.equal(incremental.since, '7.2.0');
  assert.equal(supportedOn(incremental, '7.1.9'), false);
  assert.equal(supportedOn(incremental, '7.2.0'), true);
  assert.equal(supportedOn(incremental, '8.0.0'), true);
  assert.equal(supportedOn(incremental, undefined), true, 'an unknown version decides nothing');
  const prefix = configOption('i18n.routing.prefixDefaultLocale');
  assert.equal(prefix?.since, '3.7.0', 'a curated path deeper than the schema takes its parent’s version');
  assert.equal(configOption('vite.build.cssTarget')?.since, undefined, 'Vite options are not Astro’s to gate');
});

test('text formats keep paths inside the project and values on one line', () => {
  const good: readonly (readonly [Parameters<typeof parseTextValue>[0], string])[] = [
    ['projectFolder', './dist'],
    ['projectFolder', 'node_modules/.astro'],
    ['aliasTarget', '/src/components'],
    ['aliasTarget', './src'],
    ['aliasTarget', 'preact/compat'],
    ['aliasKey', '@components'],
    ['cssTarget', 'safari15.4'],
    ['cssTarget', 'es2020'],
    ['browserTarget', 'baseline-widely-available'],
    ['host', '.example.com'],
    ['package', '@scope/name/sub'],
    ['addressPath', '/_image'],
    ['locale', 'pt-br'],
    ['hostPattern', 'images.example.com'],
    ['hostPattern', '*.example.com'],
    ['hostPattern', '**.example.com'],
    ['protocol', 'https'],
    ['port', '8080'],
    ['port', '65535'],
    ['pathPattern', '/images/**'],
    ['pathPattern', '/media/*'],
    ['pathPattern', '/'],
  ];
  for (const [format, value] of good) {
    assert.equal(parseTextValue(format, value), value, `${format}: ${value}`);
  }
  const bad: readonly (readonly [Parameters<typeof parseTextValue>[0], unknown])[] = [
    ['projectFolder', '../dist'],
    ['projectFolder', 'a/../../b'],
    ['projectFolder', '/abs'],
    ['projectFolder', 'C:/dist'],
    ['projectFolder', 'a\\b'],
    ['projectFolder', '~/dist'],
    ['projectFolder', './'],
    ['projectFolder', 'file:///etc'],
    ['aliasTarget', '/src/../../etc'],
    ['aliasTarget', '../lib'],
    ['aliasTarget', 'https://evil.example.com/x'],
    ['aliasKey', '..'],
    ['cssTarget', 'safari'],
    ['cssTarget', 'netscape4'],
    ['host', 'exa mple.com'],
    ['plain', 'two\nlines'],
    ['plain', ' padded '],
    ['plain', ''],
    ['plain', 42],
    ['cssValue', 'center; color: red'],
    ['hostPattern', '***.example.com'],
    ['hostPattern', 'example.*.com'],
    ['hostPattern', 'https://example.com'],
    ['protocol', 'ftp'],
    ['protocol', 'https:'],
    ['port', '0'],
    ['port', '65536'],
    ['port', '80a'],
    ['pathPattern', 'images/**'],
    ['pathPattern', '/images/**/x'],
    ['pathPattern', '/a b'],
  ];
  for (const [format, value] of bad) {
    assert.throws(() => parseTextValue(format, value), Error, `${format}: ${String(value)}`);
  }
  assert.equal(parseTextValue('plain', 'x'.repeat(100_000)), 'x'.repeat(100_000));
});

// Image address patterns are a list of small objects: only Astro's four fields, each checked by its own format, written
// in a web address's order whatever order they came in, each pattern once, at least one field each, the list bounded.
test('image address patterns take Astro’s fields only, in order, each checked', () => {
  const option = configOption('image.remotePatterns');
  assert.ok(option !== undefined);
  assert.equal(option.control, 'records');
  const written = parseOptionValue(option, [
    { pathname: '/images/**', hostname: '**.example.com', protocol: 'https' },
    { hostname: 'cdn.example.com', port: '8443' },
  ]);
  assert.equal(
    JSON.stringify(written),
    JSON.stringify([
      { protocol: 'https', hostname: '**.example.com', pathname: '/images/**' },
      { hostname: 'cdn.example.com', port: '8443' },
    ]),
  );
  const refused: readonly (readonly [string, unknown])[] = [
    ['not a list', { hostname: 'example.com' }],
    ['an empty pattern', [{}]],
    ['an unknown field', [{ hostname: 'example.com', search: '?x' }]],
    ['a bad host', [{ hostname: 'exa mple.com' }]],
    ['a bad protocol', [{ protocol: 'ftp' }]],
    ['a number for a port', [{ hostname: 'example.com', port: 8080 }]],
    ['a pattern twice', [{ hostname: 'example.com' }, { hostname: 'example.com' }]],
    ['not an object', ['example.com']],
  ];
  for (const [what, value] of refused) {
    assert.throws(() => parseOptionValue(option, value), Error, what);
  }
  const many = Array.from({ length: 2_000 }, (_, index) => ({ hostname: `h${index}.example.com` }));
  assert.deepEqual(parseOptionValue(option, many), many);
});

// Image widths are whole pixel widths, each once, within the stated bound; a text or a fraction is refused.
test('image widths take positive whole numbers only', () => {
  const option = configOption('image.breakpoints');
  assert.ok(option !== undefined);
  assert.equal(option.control, 'chips');
  assert.deepEqual(parseOptionValue(option, [640, 1280, 1920]), [640, 1280, 1920]);
  const many = Array.from({ length: 2_000 }, (_, index) => index + 1);
  assert.deepEqual(parseOptionValue(option, many), many);
  for (const bad of [[0], [-640], [640.5], ['640'], [640, 640], [8193], 'x']) {
    assert.throws(() => parseOptionValue(option, bad), Error, JSON.stringify(bad));
  }
});

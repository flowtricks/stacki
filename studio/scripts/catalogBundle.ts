// Each interface language ships as one catalog file instead of one per namespace.
//
// Why: Desktop and every Studio already installed refuse a release of more than 3,000 files
// (LEGACY_CLIENTS in shared/ipc/studioRelease.ts, fixed in their code), and 18 languages of 44 namespace files each were 792
// of them. The Stacki source keeps one file per namespace; only the assembled copy is merged. A
// language's `index.ts` holds every message inline. A namespace that Studio imports on its own
// (STANDALONE_NAMESPACES) stays a file of its own, and the index spreads it.
//
// Every language but English carries its messages as a list of values in English's key order, not
// as key: value pairs, so a release holds each of the ~8,700 keys once instead of eighteen times:
// the keys were about 285 KB per language, 4.8 MB of a release that installed clients cap at
// 32,000,000 bytes (LEGACY_CLIENTS). English still spells every key and defines `MessageKey`.
// The pairing is proven three times: here (each language's keys equal English's, so a missing or
// unknown key stops the assemble), in the generated module (the count and the first and last
// English keys are checked when it loads, so a stale pairing throws rather than mislabels), and in
// test/catalogBundle.test.ts (every assembled language holds exactly its source's messages).
//
// This module runs only where the Stacki source is (assemble.ts). It ships because assemble.ts
// does, so it imports nothing from outside Studio.
import { access } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { record, string } from '../src/shared/primitiveValidation';

export const CATALOG_ROOT = 'shared/properties/i18n/messages/';

/** Namespaces that code outside the language's index imports (src/shared/requestTranslate.ts). */
export const STANDALONE_NAMESPACES = ['studio'] as const satisfies readonly string[];

/**
 * Namespaces only Desktop shows, left out of Studio's catalogs: release bytes nothing in Studio reads. `formatting`:
 * Studio never runs a formatter and maps the module that words it to its own (src/features/formatting/formatMessages.ts;
 * docs/formatting.md, "Studio"). The others word Desktop screens Studio does not vendor (scripts/shared-source.json):
 * the audits and custom audits panels, crash recovery, deep links, Desktop's dialogs, dictation, the element library,
 * the hosting and integration reviews, Desktop's own Studio setup and the welcome screen. No vendored file and no Studio
 * source names a key of any of them; test/catalogBundle.test.ts holds that, and a key one of them gains in Studio fails
 * Studio's type check, since English's assembled index defines MessageKey.
 */
export const DESKTOP_ONLY_NAMESPACES = [
  'auditsUi',
  'customAudits',
  'deepLink',
  'dialog',
  'dictation',
  'elements',
  'fontProviders',
  'formatting',
  'recovery',
  'siteHosting',
  'siteIntegrations',
  'studioSetup',
  'welcome',
] as const satisfies readonly string[];

export const CATALOG_BUNDLE_LIMITS = {
  filesMax: 2_000,
  messagesMax: 20_000,
  // What an installed client accepts for one release file (shared/ipc/studioRelease.ts).
  bundleCharsMax: 2_000_000,
} as const satisfies Record<string, number>;

type Messages = ReadonlyMap<string, unknown>;

export interface CatalogPlan {
  /** The inventory files still copied one by one. */
  readonly files: readonly string[];
  /** The generated language indexes, by inventory path. */
  readonly bundles: ReadonlyMap<string, string>;
}

/** Splits the inventory into the files to copy and the merged language indexes that stand for the rest. */
export async function planCatalogs(root: string, inventory: readonly string[]): Promise<CatalogPlan> {
  assert(inventory.length > 0, 'An inventory lists files');
  const locales = new Map<string, string[]>();
  const files: string[] = [];
  for (const file of inventory) {
    const match = file.startsWith(CATALOG_ROOT) ? /^([A-Za-z]+)\/([A-Za-z]+)\.ts$/.exec(file.slice(CATALOG_ROOT.length)) : null;
    const locale = match?.[1];
    const namespace = match?.[2];
    if (locale === undefined || namespace === undefined) {
      files.push(file);
      continue;
    }
    const namespaces = locales.get(locale) ?? [];
    namespaces.push(namespace);
    locales.set(locale, namespaces);
    if (STANDALONE_NAMESPACES.some((name) => name === namespace)) {
      files.push(file);
    }
  }
  assert(inventory.length <= CATALOG_BUNDLE_LIMITS.filesMax + files.length, 'Catalog files stay bounded');
  const bundles = new Map<string, string>();
  for (const [locale, namespaces] of locales) {
    // A language without an index has nothing to merge into: that is a broken inventory.
    assert(namespaces.includes('index'), `The shared source inventory lists ${locale} catalogs without their index`);
  }
  // English first: its key order is the order every other language's values are listed in.
  const english = locales.get('en');
  const englishEntries = english === undefined ? undefined : await localeEntries(root, 'en', english);
  for (const [locale, namespaces] of locales) {
    const entries = locale === 'en' && englishEntries !== undefined ? englishEntries : await localeEntries(root, locale, namespaces);
    const standalone = STANDALONE_NAMESPACES.filter((name) => namespaces.includes(name));
    const text =
      locale === 'en' || englishEntries === undefined
        ? catalogSource(locale, standalone, entries)
        : orderedCatalogSource(locale, standalone, inEnglishOrder(locale, entries, englishEntries));
    assert(text.length <= CATALOG_BUNDLE_LIMITS.bundleCharsMax, `The ${locale} catalog is larger than one release file may be`);
    bundles.set(`${CATALOG_ROOT}${locale}/index.ts`, text);
  }
  return { files, bundles };
}

// A language's own messages, without those its standalone namespaces hold (they are spread in).
async function localeEntries(root: string, locale: string, namespaces: readonly string[]): Promise<readonly (readonly [string, unknown])[]> {
  const folder = path.join(root, CATALOG_ROOT, locale);
  const merged = await readMessages(path.join(folder, 'index.ts'));
  const standalone = STANDALONE_NAMESPACES.filter((name) => namespaces.includes(name));
  const spread = new Set<string>();
  for (const name of DESKTOP_ONLY_NAMESPACES) {
    // A source tree without the namespace (an older Stacki, a test's own catalogs) has nothing to leave out.
    const file = path.join(folder, `${name}.ts`);
    const present = await access(file).then(
      () => true,
      () => false,
    );
    for (const [key] of present ? await readMessages(file) : new Map<string, unknown>()) {
      assert(merged.has(key), `${locale}/index.ts must hold every key of ${locale}/${name}.ts: ${key}`);
      spread.add(key);
    }
  }
  for (const name of standalone) {
    for (const [key, value] of await readMessages(path.join(folder, `${name}.ts`))) {
      assert(merged.get(key) !== undefined, `${locale}/index.ts must hold every key of ${locale}/${name}.ts: ${key}`);
      assert(JSON.stringify(merged.get(key)) === JSON.stringify(value), `${locale}/index.ts changes ${locale}/${name}.ts: ${key}`);
      spread.add(key);
    }
  }
  return [...merged].filter(([key]) => !spread.has(key));
}

// The language's values, in English's key order; its keys must be English's exactly.
function inEnglishOrder(
  locale: string,
  entries: readonly (readonly [string, unknown])[],
  english: readonly (readonly [string, unknown])[],
): readonly (readonly [string, unknown])[] {
  const own = new Map(entries);
  assert(own.size === entries.length, `${locale} names a key twice`);
  assert(own.size === english.length, `${locale} has ${own.size} messages outside its standalone namespaces; English has ${english.length}`);
  return english.map(([key]) => {
    assert(own.has(key), `${locale} has no message for ${key}`);
    // Object key order is insertion order only for keys that are not array indexes.
    assert(!/^\d+$/.test(key), `A message key is not a number: ${key}`);
    return [key, own.get(key)] as const;
  });
}

function orderedCatalogSource(locale: string, standalone: readonly string[], entries: readonly (readonly [string, unknown])[]): string {
  const first = entries[0]?.[0];
  const last = entries.at(-1)?.[0];
  assert(first !== undefined, `The ${locale} catalog has messages`);
  assert(last !== undefined, `The ${locale} catalog has a last message`);
  return [
    `// Generated by Stacki's assemble step: every namespace of the ${locale} catalog, merged (scripts/catalogBundle.ts). The`,
    "// values are listed in the English catalog's key order, so the release carries each key once.",
    "import type { CatalogOf, MessageValue } from '../../../../core/i18n/catalog';",
    "import { messages as english, type MessageKey } from '../en/index';",
    ...standalone.map((name) => `import { messages as ${name} } from './${name}';`),
    '',
    'const values: readonly MessageValue[] = [',
    ...entries.map(([, value]) => `${literal(value)},`),
    '];',
    '',
    `const keys = Object.keys(english).slice(0, ${entries.length});`,
    `if (values.length !== ${entries.length} || keys[0] !== ${quoted(first)} || keys.at(-1) !== ${quoted(last)}) {`,
    `  throw new Error('The ${locale} catalog does not line up with the English one: assemble Studio again.');`,
    '}',
    '',
    'export const messages = {',
    '  ...Object.fromEntries(keys.map((key, index) => [key, values[index]])),',
    ...standalone.map((name) => `  ...${name},`),
    '} as CatalogOf<MessageKey>;',
    '',
  ].join('\n');
}

function catalogSource(locale: string, standalone: readonly string[], entries: readonly (readonly [string, unknown])[]): string {
  const english = locale === 'en';
  return [
    `// Generated by Stacki's assemble step: every namespace of the ${locale} catalog, merged (scripts/catalogBundle.ts).`,
    "import type { CatalogOf } from '../../../../core/i18n/catalog';",
    ...(english ? [] : ["import type { MessageKey } from '../en/index';"]),
    ...standalone.map((name) => `import { messages as ${name} } from './${name}';`),
    '',
    'export const messages = {',
    ...entries.map(([key, value]) => `  ${quoted(key)}: ${literal(value)},`),
    ...standalone.map((name) => `  ...${name},`),
    `} as const satisfies CatalogOf<${english ? 'string' : 'MessageKey'}>;`,
    ...(english ? ['', 'export type MessageKey = keyof typeof messages;'] : []),
    '',
  ].join('\n');
}

function literal(value: unknown): string {
  if (typeof value === 'string') {
    return quoted(value);
  }
  const forms = Object.entries(record(value)).map(([form, text]) => `${quoted(form)}: ${literal(text)}`);
  return `{ ${forms.join(', ')} }`;
}

// Single quotes, because the release file is JSON: every double quote would be stored as two bytes, and installed
// clients bound the file's size too (LEGACY_CLIENTS.releaseBytesMax). JSON's escapes are TypeScript's; only the quotes swap.
function quoted(text: string): string {
  const escaped = JSON.stringify(text)
    .slice(1, -1)
    .replace(/\\(.)/g, (pair, next: string) => (next === '"' ? '"' : pair))
    .replaceAll("'", "\\'");
  return `'${escaped}'`;
}

// The catalog module's `messages`, checked: a message is a string or plural forms, all of them strings. The Stacki root
// is CommonJS, so the loader may hand its named export over under `default`.
async function readMessages(file: string): Promise<Messages> {
  const loaded = record(await import(pathToFileURL(file).href));
  const messages = record(loaded['messages'] ?? record(loaded['default'])['messages']);
  const entries = Object.entries(messages);
  assert(entries.length > 0, `${file} holds messages`);
  assert(entries.length <= CATALOG_BUNDLE_LIMITS.messagesMax, `${file} holds too many messages`);
  return new Map(entries.map(([key, value]) => [key, message(value)]));
}

// Only what JSON carries exactly may be inlined; anything else would change in the merge.
function message(value: unknown): unknown {
  if (typeof value === 'string') {
    return value;
  }
  return Object.fromEntries(Object.entries(record(value)).map(([form, text]) => [form, string(text, CATALOG_BUNDLE_LIMITS.bundleCharsMax)]));
}

function assert(condition: boolean, text: string): asserts condition {
  if (!condition) {
    throw new Error(`Assertion failed: ${text}`);
  }
}

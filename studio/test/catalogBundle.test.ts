// Goal: merging each language's catalogs into one file (scripts/catalogBundle.ts) changes the
// number of release files and nothing a person reads. Method: for every language, load the
// assembled index (what Studio and a release carry) and the Stacki source index, and hold their
// messages equal key for key; then check that only the standalone namespaces stay files of their
// own, that quotes, backslashes and line breaks survive, and that a broken inventory stops. Every
// language but English lists its values in English's key order and spells no key, which keeps the
// release under the size installed clients accept; a language whose keys differ from English's
// stops the assemble, and a generated module that no longer lines up with English throws on load.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CATALOG_ROOT, DESKTOP_ONLY_NAMESPACES, planCatalogs, STANDALONE_NAMESPACES } from '../scripts/catalogBundle';
import { record } from '../src/shared/primitiveValidation';

const studio = fileURLToPath(new URL('../', import.meta.url));
const root = path.dirname(studio);

async function messagesOf(file: string): Promise<Record<string, unknown>> {
  const loaded = record(await import(pathToFileURL(file).href));
  return record(loaded['messages'] ?? record(loaded['default'])['messages']);
}

test('every assembled language holds exactly the messages its Stacki source does', async () => {
  const locales = (await readdir(path.join(root, CATALOG_ROOT), { withFileTypes: true })).filter((entry) => entry.isDirectory());
  assert.ok(locales.length >= 18, 'Every interface language is read');
  for (const { name } of locales) {
    const assembled = path.join(studio, 'vendor/stacki', CATALOG_ROOT, name);
    assert.deepEqual((await readdir(assembled)).sort(), ['index.ts', ...STANDALONE_NAMESPACES.map((namespace) => `${namespace}.ts`)].sort(), name);
    // Desktop-only namespaces are left out of Studio's catalogs; everything else is carried exactly.
    const source = { ...(await messagesOf(path.join(root, CATALOG_ROOT, name, 'index.ts'))) };
    for (const namespace of DESKTOP_ONLY_NAMESPACES) {
      for (const key of Object.keys(await messagesOf(path.join(root, CATALOG_ROOT, name, `${namespace}.ts`)))) {
        delete source[key];
      }
    }
    assert.deepEqual(await messagesOf(path.join(assembled, 'index.ts')), source, name);
    const text = await readFile(path.join(assembled, 'index.ts'), 'utf8');
    assert.match(text, name === 'en' ? /satisfies CatalogOf<string>;\n\nexport type MessageKey/ : /\} as CatalogOf<MessageKey>;\n$/, name);
    if (name !== 'en') {
      assert.doesNotMatch(text, /^ {2}'[a-z]+\.[\w.]+': /m, `${name} spells no key: English holds them`);
    }
  }
});

// A namespace left out of Studio's catalogs must be one Studio never reads: no Studio source and no vendored file (the
// catalogs themselves aside) names a key of it. Keys are written whole ('welcome.title') or built from a literal start
// (`welcome.${step}`), so a quote followed by the namespace and a dot finds both.
test('no Studio or vendored code reads a Desktop-only namespace', async () => {
  const sources: string[] = [];
  const pending = [path.join(studio, 'src'), path.join(studio, 'vendor/stacki')];
  // Every directory is visited once; the trees are bounded by the release file limit.
  for (let visited = 0; pending.length > 0; visited += 1) {
    assert.ok(visited < 10_000, 'The source trees stay bounded');
    const folder = pending.pop();
    assert.ok(folder !== undefined);
    if (folder.includes(path.join('i18n', 'messages'))) {
      continue;
    }
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        pending.push(full);
      } else if (/\.(ts|tsx|mts|js|mjs)$/.test(entry.name)) {
        sources.push(full);
      }
    }
  }
  assert.ok(sources.length > 100, 'The Studio and vendored sources are read');
  const readers: string[] = [];
  for (const file of sources) {
    const text = await readFile(file, 'utf8');
    for (const namespace of DESKTOP_ONLY_NAMESPACES) {
      if (new RegExp(`['"\`]${namespace}\\.`).test(text)) {
        readers.push(`${path.relative(studio, file)} reads ${namespace}`);
      }
    }
  }
  assert.deepEqual(readers, []);
});

test('awkward characters survive the merge, and other files are copied as they are', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'stacki-catalog-'));
  try {
    const messages = {
      'a.quote': 'It\'s "quoted"',
      'a.slash': 'a\\b \\" \\\\\' c',
      'a.lines': 'one\ntwo three',
      'a.plural': { one: "{count} file's", other: '{count} files' },
    };
    const english = path.join(folder, CATALOG_ROOT, 'en');
    await mkdir(english, { recursive: true });
    await writeFile(path.join(english, 'index.mjs'), '');
    await writeFile(path.join(english, 'index.ts'), `export const messages = ${JSON.stringify({ ...messages, 'studio.title': 'Studio' })};\n`);
    await writeFile(path.join(english, 'studio.ts'), "export const messages = { 'studio.title': 'Studio' };\n");
    await writeFile(path.join(english, 'ui.ts'), 'export const messages = {};\n');
    const plan = await planCatalogs(folder, [`${CATALOG_ROOT}en/index.ts`, `${CATALOG_ROOT}en/studio.ts`, `${CATALOG_ROOT}en/ui.ts`, 'shared/core/assert.ts']);
    assert.deepEqual(plan.files, [`${CATALOG_ROOT}en/studio.ts`, 'shared/core/assert.ts']);
    const bundle = plan.bundles.get(`${CATALOG_ROOT}en/index.ts`);
    assert.ok(bundle);
    assert.match(bundle, / {2}\.\.\.studio,\n\} as const/);
    await writeFile(path.join(english, 'merged.ts'), bundle.replace(/^import .*\n/gm, '').replace('...studio,', "'studio.title': 'Studio',"));
    assert.deepEqual(await messagesOf(path.join(english, 'merged.ts')), { ...messages, 'studio.title': 'Studio' });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('a language whose keys differ from English stops the assemble, and a stale module throws on load', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'stacki-catalog-order-'));
  try {
    const write = async (locale: string, messages: Record<string, unknown>): Promise<void> => {
      const directory = path.join(folder, CATALOG_ROOT, locale);
      await mkdir(directory, { recursive: true });
      await writeFile(path.join(directory, 'index.ts'), `export const messages = ${JSON.stringify(messages)};\n`);
    };
    await write('en', { 'a.first': 'First', 'a.plural': { one: 'one file', other: '{count} files' }, 'a.last': 'Last' });
    await write('fr', { 'a.last': 'Dernier', 'a.first': 'Premier', 'a.plural': { one: 'un fichier', other: '{count} fichiers' } });
    const inventory = [`${CATALOG_ROOT}en/index.ts`, `${CATALOG_ROOT}fr/index.ts`];
    const plan = await planCatalogs(folder, inventory);
    const french = plan.bundles.get(`${CATALOG_ROOT}fr/index.ts`);
    assert.ok(french);
    assert.ok(french.indexOf("'Premier'") < french.indexOf("'un fichier'"), 'values follow English order, not the source order');
    assert.ok(french.indexOf("'un fichier'") < french.indexOf("'Dernier'"));
    // A module is imported once per path, so each broken language gets a folder of its own.
    await write('de', { 'a.first': 'Erste', 'a.last': 'Letzte' });
    await assert.rejects(
      planCatalogs(folder, [...inventory, `${CATALOG_ROOT}de/index.ts`]),
      /de has 2 messages outside its standalone namespaces; English has 3/,
    );
    await write('it', { 'a.first': 'Primo', 'a.other': 'Altro', 'a.last': 'Ultimo' });
    await assert.rejects(planCatalogs(folder, [...inventory, `${CATALOG_ROOT}it/index.ts`]), /it has no message for a\.plural/);
    // The load-time check: a values list that no longer lines up with English refuses to label anything.
    const stale = french.replace("'Premier',\n", '');
    assert.notEqual(stale, french);
    assert.match(stale, /throw new Error\('The fr catalog does not line up with the English one/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('a language listed without its index stops the assemble', async () => {
  await assert.rejects(planCatalogs(root, [`${CATALOG_ROOT}de/ai.ts`]), /Assertion failed: .*de catalogs without their index/);
});

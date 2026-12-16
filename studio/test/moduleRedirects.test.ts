// Goal: an inventory entry that the `modules` map replaces ships no file of its own, and every
// vendored import of it reaches Studio's module instead, so the release stays under the file count
// installed clients up to 1.4.23 enforce (1.4.33's release stood 10 files over its target).
// Method: drive redirectModuleSpecifiers with the specifier shapes the vendored tree uses (sibling,
// parent, with and without an extension, double quotes, dynamic and type imports) and with the
// shapes it must leave alone (another module of the same name, a package, a lookalike suffix);
// then read the assembled tree and check that no replaced entry was written and no vendored file
// still imports one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleRedirectKey, moduleRedirects, redirectModuleSpecifiers } from '../scripts/moduleRedirects';
import { record } from '../src/shared/validation';

const studio = fileURLToPath(new URL('../', import.meta.url));
const vendor = path.join(studio, 'vendor/stacki');

const redirects = moduleRedirects(
  {
    'src/ipc/appsBridge.ts': 'src/features/apps/appsClient.ts',
    'electron/lib/contentPaths.ts': 'src/features/cms/cmsPaths',
  },
  studio,
);

test('imports of a replaced entry reach Studio’s module, in every shape the vendored tree writes', () => {
  const file = 'src/features/apps/AppTile.tsx';
  const source = [
    "import { a } from '../../ipc/appsBridge';",
    'import { b } from "../../ipc/appsBridge.ts";',
    "export { c } from '../../ipc/appsBridge';",
    "const d = await import('../../ipc/appsBridge');",
    "type E = typeof import('../../ipc/appsBridge').e;",
    "import { f } from '../../../electron/lib/contentPaths';",
    '',
  ].join('\n');
  const rewritten = redirectModuleSpecifiers(file, source, redirects, vendor);
  const apps = "'../../../../../src/features/apps/appsClient.ts'";
  assert.equal(
    rewritten,
    [
      `import { a } from ${apps};`,
      'import { b } from "../../../../../src/features/apps/appsClient.ts";',
      `export { c } from ${apps};`,
      `const d = await import(${apps});`,
      `type E = typeof import(${apps}).e;`,
      "import { f } from '../../../../../src/features/cms/cmsPaths';",
      '',
    ].join('\n'),
  );
});

test('a sibling import resolves against the importing file’s own folder', () => {
  const rewritten = redirectModuleSpecifiers('src/ipc/otherBridge.ts', "import { a } from './appsBridge';\n", redirects, vendor);
  assert.equal(rewritten, "import { a } from '../../../../src/features/apps/appsClient.ts';\n");
});

test('anything that is not a replaced entry is left exactly as written', () => {
  const file = 'src/features/apps/AppTile.tsx';
  const source = [
    "import { a } from './appsBridge';", // A different file: src/features/apps/appsBridge.
    "import { b } from '../../ipc/appsBridgeTypes';",
    "import { c } from 'appsBridge';",
    "import React from 'react';",
    "const text = 'from ../../ipc/appsBridge';",
    '',
  ].join('\n');
  assert.equal(redirectModuleSpecifiers(file, source, redirects, vendor), source);
  assert.equal(redirectModuleSpecifiers(file, source, new Map(), vendor), source);
});

test('a modules map that names one entry twice is refused', () => {
  assert.throws(
    () => moduleRedirects({ 'src/ipc/appsBridge.ts': 'src/a.ts', 'src/ipc/appsBridge.tsx': 'src/b.ts' }, studio),
    /shared-source\.json modules lists src\/ipc\/appsBridge twice/,
  );
});

test('the assembled tree carries no replaced entry and imports none', async () => {
  const inventory = record(JSON.parse(await readFile(path.join(studio, 'scripts/shared-source.json'), 'utf8')));
  const replaced = new Set(Object.keys(record(inventory['modules'])).map(moduleRedirectKey));
  assert.ok(replaced.size > 0, 'The inventory replaces some entries');
  const entries = await readdir(vendor, { recursive: true, withFileTypes: true });
  const sources = entries.filter((entry) => entry.isFile() && /\.(?:tsx?|mts)$/.test(entry.name));
  assert.ok(sources.length > 0, 'The tree is assembled');
  for (const entry of sources) {
    const file = path.relative(vendor, path.join(entry.parentPath, entry.name)).split(path.sep).join('/');
    assert.equal(replaced.has(moduleRedirectKey(file)), false, `${file} is replaced by a Studio module and must not be written`);
    const text = await readFile(path.join(vendor, file), 'utf8');
    for (const match of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"\n]+)['"]/g)) {
      const specifier = match[1] ?? '';
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
      assert.equal(replaced.has(moduleRedirectKey(resolved)), false, `${file} still imports ${specifier}`);
    }
  }
});

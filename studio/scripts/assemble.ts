import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planCatalogs } from './catalogBundle';
import { record, string } from '../src/shared/primitiveValidation';
import { moduleRedirects, redirectModuleSpecifiers, relativeModule, type ModuleRedirects } from './moduleRedirects';
import { syncTree, withVendorLock, writeIfChanged } from './vendorSync';

// A project release contains this generated tree. In the Stacki repository it
// is rebuilt from the canonical editor before every check, build and release.
const studio = fileURLToPath(new URL('../', import.meta.url));
const root = path.dirname(studio);
const inventory = record(JSON.parse(await readFile(path.join(studio, 'scripts/shared-source.json'), 'utf8')));

// Files the inventory may list: a guard on a malformed inventory, not a budget. It listed 2,489 on 2026-12-01 (859 a month
// earlier), of which 792 are the 18 interface languages' catalogs (44 files each). What a release may carry is a separate,
// real limit that installed clients enforce, held by test/releaseSize.test.ts.
const INVENTORY_FILES_MAX = 20_000;

function paths(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.length > INVENTORY_FILES_MAX) {
    throw new Error('Invalid shared source inventory');
  }
  return value.map((item: unknown) => {
    const name = string(item, 500);
    if (!/^[a-zA-Z0-9_./-]+$/.test(name) || name.split('/').includes('..')) {
      throw new Error('Invalid shared source path');
    }
    return name;
  });
}

const vendor = path.join(studio, 'vendor/stacki');

// Sources whose imports are rewritten. Anything else (CSS, JSON, the license) is copied byte for byte.
const SCRIPT_SOURCE = /\.(?:tsx?|mts)$/;

// The bytes one inventory entry becomes in vendor/stacki. An entry the `modules` map replaces is
// never written (moduleRedirects.ts); imports of it are rewritten here instead.
async function assembledContent(file: string, adapters: ReadonlySet<string>, redirects: ModuleRedirects): Promise<string | Buffer> {
  const destination = path.join(vendor, file);
  const source = adapters.has(file) ? path.join(studio, 'adapters', file) : path.join(root, file);
  if (!SCRIPT_SOURCE.test(file)) {
    return readFile(source);
  }
  let text = await readFile(source, 'utf8');
  const mappings = record(inventory['imports']);
  if (mappings[file]) {
    for (const [specifier, target] of Object.entries(record(mappings[file]))) {
      const replacement = relativeModule(destination, path.join(studio, string(target, 500)));
      for (const quote of ["'", '"']) {
        text = text.replaceAll(quote + specifier + quote, quote + replacement + quote);
      }
    }
  }
  return redirectModuleSpecifiers(file, text, redirects, vendor);
}

function moduleTargets(value: unknown): Readonly<Record<string, string>> {
  const targets: Record<string, string> = {};
  for (const [file, target] of Object.entries(record(value))) {
    targets[file] = string(target, 500);
  }
  return targets;
}

let parent: unknown;
try {
  parent = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
} catch {
  parent = {};
}
const development = await access(path.join(root, 'shared/ipc/preloadApi.ts')).then(
  () => true,
  () => false,
);
if (record(parent)['name'] === 'stacki' && development) {
  const adapters = new Set(paths(inventory['adapters']));
  const files = paths(inventory['files']);
  const version = string(record(parent)['version'], 50);
  const contents = new Map<string, string | Buffer>();
  // Each language's namespace catalogs become its one index (catalogBundle.ts says why).
  const modules = moduleTargets(inventory['modules']);
  const redirects = moduleRedirects(modules, studio);
  const catalogs = await planCatalogs(root, files);
  for (const file of catalogs.files) {
    if (modules[file] === undefined) {
      contents.set(file, await assembledContent(file, adapters, redirects));
    }
  }
  for (const [file, text] of catalogs.bundles) {
    contents.set(file, text);
  }
  const assembledCount = contents.size;
  contents.set(
    'PROVENANCE.md',
    `# Stacki shared source\n\nGenerated from the Stacki ${version} source tree. See docs/central-icons.md for separately licensed icon assets.\n` +
      'Edit the canonical Stacki source or studio/adapters, then run npm run assemble.\n' +
      'Each language’s message catalogs are merged into its index.ts (scripts/catalogBundle.ts).\n' +
      'scripts/shared-source.json records the included files and host adapter boundaries.\n',
  );
  // Locked and incremental (vendorSync.ts): concurrent assembles never leave the tree half written.
  await withVendorLock(path.join(studio, '.studio/assemble.lock'), async () => {
    await syncTree(path.join(studio, 'vendor/stacki'), contents);
    await writeIfChanged(path.join(studio, 'src/shared/release.json'), JSON.stringify({ version }, null, 2) + '\n');
  });
  console.log(`Assembled ${assembledCount} files from ${files.length} shared sources for Stacki Studio ${version}.`);
}

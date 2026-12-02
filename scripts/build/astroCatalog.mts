// Writes the Config screen's catalog of astro.config options (shared/properties/generated/astroConfigCatalog.ts)
// from the Astro installed in studio/node_modules: its Zod config schema, turned into JSON Schema by Zod itself,
// and its documentation comments. Run it after upgrading Studio's Astro; the catalog test fails until it is run.
// Loading Astro's schema module here is loading a dependency Stacki installs for itself, at development time; the
// app never loads a project's Astro or its config (it reads astro.config as text).
// Usage: `node scripts/build/astroCatalog.mts` writes the module, and with `--check` exits 1 when it is stale.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { astroCatalogModule, deriveAstroOptions } from './astroCatalogSource.mts';

const STUDIO = fileURLToPath(new URL('../../studio/node_modules/', import.meta.url));
const TARGET = fileURLToPath(new URL('../../shared/properties/generated/astroConfigCatalog.ts', import.meta.url));

interface ZodModule {
  readonly toJSONSchema: (schema: unknown, options: Readonly<Record<string, string>>) => unknown;
}
interface SchemaModule {
  readonly AstroConfigSchema: unknown;
}

function isZod(value: unknown): value is ZodModule {
  return typeof value === 'object' && value !== null && 'toJSONSchema' in value && typeof value.toJSONSchema === 'function';
}

function isSchemaModule(value: unknown): value is SchemaModule {
  return typeof value === 'object' && value !== null && 'AstroConfigSchema' in value;
}

const zod: unknown = await import(pathToFileURL(`${STUDIO}zod/v4/index.js`).href);
const base: unknown = await import(pathToFileURL(`${STUDIO}astro/dist/core/config/schemas/base.js`).href);
if (!isZod(zod) || !isSchemaModule(base)) {
  throw new Error('studio/node_modules has no Astro config schema or Zod 4');
}
const schema = zod.toJSONSchema(base.AstroConfigSchema, { io: 'input', unrepresentable: 'any', cycles: 'ref', reused: 'inline' });
const docs = readFileSync(`${STUDIO}astro/dist/types/public/config.d.ts`, 'utf8');
const manifest: unknown = JSON.parse(readFileSync(`${STUDIO}astro/package.json`, 'utf8'));
const version = typeof manifest === 'object' && manifest !== null && 'version' in manifest && typeof manifest.version === 'string' ? manifest.version : '';
const expected = astroCatalogModule(version, deriveAstroOptions(schema, docs));
if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(TARGET, 'utf8');
  } catch {
    current = '';
  }
  if (current !== expected) {
    console.error('shared/properties/generated/astroConfigCatalog.ts is stale: run node scripts/build/astroCatalog.mts');
    process.exit(1);
  }
} else {
  writeFileSync(TARGET, expected);
}

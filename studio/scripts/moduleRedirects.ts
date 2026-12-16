import path from 'node:path';

// Inventory entries that the `modules` map of scripts/shared-source.json replaces with one of
// Studio's own modules (a Desktop bridge becomes Studio's HTTP client, for instance).
//
// They used to be written as one-line `export * from` files. Each cost a file against the count
// installed clients up to 1.4.23 refuse past 3,000 (releaseBundle.ts), and 1.4.33's release stood
// at 2,960 of its 2,950 target with 24 of them. Now no forwarding file is written: every import
// of a replaced entry inside the vendored tree is rewritten to Studio's module itself, which is
// what the forwarding file resolved to, so the code that runs is the same and a release carries
// 24 fewer files.

/** A replaced entry's vendored path without its extension, and the module that stands in for it. */
export type ModuleRedirects = ReadonlyMap<string, string>;

// A relative specifier in an import, an export-from, a dynamic import or `typeof import()`.
// Group 1 is everything before the quote, group 2 the quote, group 3 the specifier.
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"\n]+)\2/g;
const SOURCE_EXTENSION = /\.(?:tsx?|mts|jsx?|mjs)$/;

/** The key a vendored path is stored under: posix, relative to vendor/stacki, no extension. */
export function moduleRedirectKey(file: string): string {
  return file.replace(SOURCE_EXTENSION, '');
}

/**
 * Builds the redirects from the `modules` map: each key is an inventory path (relative to
 * vendor/stacki), each value a path relative to the Studio folder.
 */
export function moduleRedirects(modules: Readonly<Record<string, string>>, studio: string): ModuleRedirects {
  const redirects = new Map<string, string>();
  for (const [file, target] of Object.entries(modules)) {
    const key = moduleRedirectKey(file);
    if (redirects.has(key)) {
      throw new Error(`shared-source.json modules lists ${key} twice`);
    }
    redirects.set(key, path.join(studio, target));
  }
  return redirects;
}

/**
 * Rewrites every relative specifier in `text` (the vendored file `file`, a path relative to
 * vendor/stacki) that names a replaced entry, to a relative specifier for Studio's module. The
 * specifier is resolved against the file's folder, so `./appsBridge`, `../ipc/appsBridge` and
 * `../ipc/appsBridge.ts` all match; anything else is left exactly as written.
 */
export function redirectModuleSpecifiers(file: string, text: string, redirects: ModuleRedirects, vendor: string): string {
  if (redirects.size === 0) {
    return text;
  }
  const destination = path.join(vendor, file);
  return text.replace(SPECIFIER, (whole: string, lead: string, quote: string, specifier: string) => {
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
    const target = redirects.get(moduleRedirectKey(resolved));
    if (target === undefined) {
      return whole;
    }
    return lead + quote + relativeModule(destination, target) + quote;
  });
}

/** A relative module specifier from the file `from` to the file `to`, both absolute. */
export function relativeModule(from: string, to: string): string {
  const relative = path.relative(path.dirname(from), to).split(path.sep).join('/');
  return relative.startsWith('.') ? relative : './' + relative;
}

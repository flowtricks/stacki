// Goal: the role code check finds the site's Astro first, so a hosted image that installs Studio without its dev
// dependencies can still read a restricted role's change.
// Method: build throwaway folders that hold a fake `astro` package (or none) and ask the resolver for each order of
// places. The fake package is enough: the resolver only locates `astro/package.json` and never loads it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveAstroManifest } from '../src/features/roles/codeRuntimeCompiler';

async function folder(context: TestContext, options: { readonly astro: 'installed' | 'absent' }): Promise<string> {
  // Real path: Node resolves through links, and the temporary folder is one on macOS (/var → /private/var).
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'studio-astro-resolution-')));
  context.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'package.json'), '{"name":"site","private":true}');
  if (options.astro === 'installed') {
    await mkdir(path.join(root, 'node_modules/astro'), { recursive: true });
    await writeFile(path.join(root, 'node_modules/astro/package.json'), '{"name":"astro","version":"0.0.0-test"}');
  }
  return root;
}

test('the site Astro wins over Studio Astro when both are installed', async (context) => {
  const site = await folder(context, { astro: 'installed' });
  const studio = await folder(context, { astro: 'installed' });
  const found = resolveAstroManifest([path.join(site, 'package.json'), path.join(studio, 'package.json')]);
  assert.equal(found, path.join(site, 'node_modules/astro/package.json'));
});

test('Studio Astro is the fallback when the site has none', async (context) => {
  const site = await folder(context, { astro: 'absent' });
  const studio = await folder(context, { astro: 'installed' });
  const found = resolveAstroManifest([path.join(site, 'package.json'), path.join(studio, 'package.json')]);
  assert.equal(found, path.join(studio, 'node_modules/astro/package.json'));
});

test('the site Astro is found when Studio has none, as in a hosted image without dev dependencies', async (context) => {
  const site = await folder(context, { astro: 'installed' });
  const studioWithoutDevDependencies = await folder(context, { astro: 'absent' });
  const found = resolveAstroManifest([path.join(site, 'package.json'), path.join(studioWithoutDevDependencies, 'package.json')]);
  assert.equal(found, path.join(site, 'node_modules/astro/package.json'));
});

test('no Astro anywhere fails loudly and names every place tried', async (context) => {
  const site = await folder(context, { astro: 'absent' });
  const studio = await folder(context, { astro: 'absent' });
  assert.throws(
    () => resolveAstroManifest([path.join(site, 'package.json'), path.join(studio, 'package.json')]),
    (error: unknown) => error instanceof Error && error.message.startsWith('Astro is not installed beside the site or Studio:') && error.message.includes(';'),
  );
});

test('the list of places is never empty and stays bounded', () => {
  assert.throws(() => resolveAstroManifest([]), /Assertion failed: Astro is looked up from at least one place/);
  assert.throws(() => resolveAstroManifest(['a', 'b', 'c', 'd', 'e']), /Assertion failed: Astro is looked up from a bounded list of places/);
});

// Goal: the Bun the tests run (test/helpers/bunSite.ts) is a real one that installs the two layouts Bun has, alone and
// in a workspace, keeps everything it writes in the test's own folder, and is never shipped in the app.
// Method: the helper installs small sites from a registry on this computer and the folders it leaves are read; the
// shipping half reads package.json and the lockfile, which is what electron-builder decides from.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { toRecord } from '#dist/shared/core/record.js';
import { BUN_LAYOUTS, bunSite } from '../../helpers/bunSite.ts';
import type { FixtureLibrary } from '../../helpers/pnpmSite.ts';

const LIBRARY: FixtureLibrary = {
  'direct-lib': { '1.0.0': { manifest: { dependencies: { 'deep-lib': '^1.0.0' } } } },
  'deep-lib': { '1.0.0': {} },
};

const isLink = (file: string): boolean => fs.lstatSync(file).isSymbolicLink();

for (const layout of BUN_LAYOUTS) {
  test(`a ${layout} Bun site`, async (context) => {
    const site = await bunSite(context, { layout, library: LIBRARY, manifest: { dependencies: { 'direct-lib': '^1.0.0' } } });
    const packages = path.join(site.root, 'node_modules');
    assert.ok(fs.existsSync(path.join(site.root, 'bun.lock')), 'Bun wrote its lockfile');
    assert.equal(isLink(path.join(packages, 'direct-lib')), layout === 'isolated');
    assert.equal(fs.existsSync(path.join(packages, 'deep-lib')), layout === 'hoisted', 'an indirect package is at the top only when hoisted');
    assert.equal(fs.existsSync(path.join(packages, '.bun')), layout === 'isolated');
    assert.ok(fs.existsSync(path.join(site.parent, 'home', 'bun-cache')), 'the cache is the test’s own');
  });

  test(`a ${layout} Bun workspace`, async (context) => {
    const site = await bunSite(context, {
      layout,
      library: LIBRARY,
      manifest: { workspaces: ['apps/*'] },
      files: { 'apps/web/package.json': JSON.stringify({ name: 'web', dependencies: { 'direct-lib': '^1.0.0' } }) },
    });
    const member = path.join(site.root, 'apps', 'web', 'node_modules', 'direct-lib');
    const root = path.join(site.root, 'node_modules', 'direct-lib');
    assert.equal(fs.existsSync(member), layout === 'isolated', 'an isolated member has its own links');
    assert.equal(fs.existsSync(root), layout === 'hoisted', 'a hoisted member’s package is at the root');
  });
}

test('Bun is a development dependency at an exact version, never packaged', () => {
  const read = (file: string): Record<string, unknown> | undefined => {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return toRecord(parsed);
  };
  const manifest = read('package.json');
  assert.match(String(toRecord(manifest?.['devDependencies'])?.['bun']), /^\d+\.\d+\.\d+$/);
  assert.equal(toRecord(manifest?.['dependencies'])?.['bun'], undefined);
  // electron-builder leaves out what the lockfile marks `dev`, so every part of Bun must carry the mark.
  const locked = Object.entries(toRecord(read('package-lock.json')?.['packages']) ?? {}).filter(([key]) => /^node_modules\/(?:bun$|@oven\/)/.test(key));
  assert.ok(locked.length > 1, 'Bun and its programs per platform are locked');
  for (const [key, entry] of locked) {
    assert.equal(toRecord(entry)?.['dev'], true, `${key} is development only`);
  }
});

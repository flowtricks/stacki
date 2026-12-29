// Goal: a setup installs the version chosen for the Astro that is really installed, and says plainly why it installed
// nothing when npm cannot be reached or no supported version fits.
// Method: temporary sites with only the installed Astro's manifest, and a stand-in for the registry.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setupInstallMessage, setupVersion } from '#dist/electron/project/packages/testedInstall.js';
import { described } from '#dist/shared/properties/i18n/messageRef.js';

const NAME = '@astrojs/cloudflare';

function site(context: TestContext, astro: string | undefined): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-tested-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'package.json'), '{"dependencies":{"astro":"*"}}');
  if (astro !== undefined) {
    fs.mkdirSync(path.join(root, 'node_modules', 'astro'), { recursive: true });
    fs.writeFileSync(path.join(root, 'node_modules', 'astro', 'package.json'), JSON.stringify({ name: 'astro', version: astro }));
  }
  return root;
}

const published = () =>
  Promise.resolve({
    ok: true as const,
    value: [
      { version: '14.4.11', astro: '^7.4.0', deprecated: false },
      { version: '15.0.1', astro: '^7.5.0', deprecated: false },
    ],
  });
const FAILED = described('pages.rendering.error.install');

test('the version follows the installed Astro, not package.json', async (context) => {
  assert.deepEqual(await setupVersion(site(context, '7.5.1'), NAME, published), { ok: true, value: '15.0.1' });
  assert.deepEqual(await setupVersion(site(context, '7.4.2'), NAME, published), { ok: true, value: '14.4.11' });
  assert.deepEqual(await setupVersion(site(context, undefined), NAME, published), { ok: true, value: '15.0.1' });
});

test('a site with a Wrangler file gets the newest adapter that reads it, while one takes its Astro', async (context) => {
  const root = site(context, '7.5.1');
  fs.writeFileSync(path.join(root, 'wrangler.jsonc'), '{"name":"site"}');
  assert.deepEqual(await setupVersion(root, NAME, published), { ok: true, value: '14.4.11' });
  fs.writeFileSync(path.join(root, 'cloudflare.config.ts'), 'export default {};');
  assert.deepEqual(await setupVersion(root, NAME, published), { ok: true, value: '15.0.1' });
  const later = site(context, '8.0.0');
  fs.writeFileSync(path.join(later, 'wrangler.jsonc'), '{"name":"site"}');
  const newer = async () => ({ ok: true as const, value: [{ version: '15.9.0', astro: '^8.0.0', deprecated: false }] });
  assert.deepEqual(await setupVersion(later, NAME, newer), { ok: true, value: '15.9.0' });
});

test('an Astro too old for every supported version is named, and nothing is chosen', async (context) => {
  const result = await setupVersion(site(context, '5.2.0'), NAME, published);
  assert.ok(!result.ok);
  assert.deepEqual(result.error, { kind: 'none-fits', name: NAME, astro: '5.2.0' });
  assert.match(setupInstallMessage(result.error, FAILED).message, /works with Astro 5\.2\.0/);
});

test('without npm nothing is chosen, and the person is told it is the connection', async (context) => {
  const result = await setupVersion(site(context, '7.5.1'), NAME, () => Promise.resolve({ ok: false as const, error: 'offline' as const }));
  assert.ok(!result.ok);
  assert.equal(result.error.kind, 'offline');
  assert.match(setupInstallMessage(result.error, FAILED).message, /couldn’t reach npm/);
});

test('a package without a tested list is not looked up', async (context) => {
  const asked = () => Promise.reject(new Error('The registry was asked'));
  assert.deepEqual(await setupVersion(site(context, '7.5.1'), '@astrojs/node', asked), { ok: true, value: undefined });
  assert.equal(setupInstallMessage({ kind: 'failed', detail: 'secret words' }, FAILED), FAILED);
});

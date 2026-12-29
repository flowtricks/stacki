// Goal: a Wrangler file becomes cloudflare.config.ts with nothing lost in silence and no password in it.
// Method: a stand-in for Cloudflare's converter that records the settings it is given and answers with what the real
// `cf migrate` 1.4.0 printed and wrote for them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { convertWranglerConfig, leftByTool, withoutSecrets, type MigrateRun } from '#dist/electron/project/cloudflare/convertConfig.js';

const LISTED = `Cloudflare migration preview

Follow-up work:
├─ [required] config.alias: Move \`alias\` to your Vite config: it is not supported.
│  └─ https://developers.cloudflare.com/workers/vite-plugin/
├─ [info] env: Wrangler environments were migrated to a \`switch (ctx.mode)\` statement.
├─ [info] upload_source_maps: Wrangler \`upload_source_maps: true\` was not migrated because the Vite bundler is selected.
└─ [required] containers: Containers require manual review and were not migrated.

{"error":{"kind":"failed","message":"Migration needs manual work"}}
`;

const WRITTEN = `import { defineConfig } from "cf/config";

/**
 * TODO(@cloudflare): cf migrate: containers: Containers require manual review and were not migrated.
 */
/**
 * This migration needs manual work. Resolve every TODO in this file, then remove the error below.
 */
throw new Error("Migration incomplete. Resolve every TODO in this file, then remove this error.");

export default defineConfig({
\tworker: {
\t\tname: "site",
\t},
});
`;

function standIn(written = WRITTEN) {
  const given: { settings: unknown; folder: string }[] = [];
  const migrate: MigrateRun = async (folder, { mode }) => {
    const settings: unknown = JSON.parse(fs.readFileSync(path.join(folder, 'wrangler.json'), 'utf8'));
    given.push({ settings, folder });
    if (mode === 'write' && written !== '') {
      fs.writeFileSync(path.join(folder, 'cloudflare.config.ts'), written);
    }
    return LISTED;
  };
  return { migrate, given };
}

test('the new file loads, and everything the tool left out is named', async () => {
  const { migrate, given } = standIn();
  const converted = await convertWranglerConfig('wrangler.toml', 'name = "site"\n[alias]\na = "b"\n', migrate);
  assert.ok(converted.ok);
  assert.doesNotMatch(converted.value.text, /throw new Error|remove the error below/);
  assert.match(converted.value.text, /export default defineConfig\(/);
  assert.match(converted.value.text, /TODO\(@cloudflare\): cf migrate: containers/);
  assert.deepEqual(converted.value.left, [
    { path: 'alias', reason: { kind: 'tool', text: 'Move `alias` to your Vite config: it is not supported.' } },
    {
      path: 'upload_source_maps',
      reason: { kind: 'tool', text: 'Wrangler `upload_source_maps: true` was not migrated because the Vite bundler is selected.' },
    },
    { path: 'containers', reason: { kind: 'tool', text: 'Containers require manual review and were not migrated.' } },
  ]);
  assert.deepEqual(given[0]?.settings, { name: 'site', alias: { a: 'b' } });
  assert.ok(
    given.every(({ folder }) => !fs.existsSync(folder)),
    'The temporary folder is gone',
  );
});

test('passwords never reach the tool or the file, in any environment, and each is named', async () => {
  const { migrate, given } = standIn();
  const source = JSON.stringify({
    name: 'site',
    vars: { TITLE: 'Hello', PUBLIC_MAP_KEY: 'shown to everyone', STRIPE_SECRET: 'sk_live_top' },
    secrets: { required: ['OTHER'] },
    hyperdrive: [{ binding: 'DB', id: 'h', localConnectionString: 'postgres://me:hunter2@db/x' }],
    r2_buckets: [{ binding: 'R2', bucket_name: 'b', local_dev: { experimental_s3_credentials: { secretAccessKey: 'hunter3' } } }],
    env: { staging: { vars: { API_TOKEN: 'tok_staging' } } },
  });
  const converted = await convertWranglerConfig('wrangler.json', source, migrate);
  assert.ok(converted.ok);
  assert.doesNotMatch(JSON.stringify(given), /sk_live_top|hunter2|hunter3|tok_staging/);
  assert.deepEqual(
    converted.value.left.filter((left) => left.reason.kind === 'secret').map((left) => left.path),
    ['vars.STRIPE_SECRET', 'hyperdrive.0.localConnectionString', 'r2_buckets.0.local_dev', 'env.staging.vars.API_TOKEN'],
  );
  assert.deepEqual(given[0]?.settings, {
    name: 'site',
    vars: { TITLE: 'Hello', PUBLIC_MAP_KEY: 'shown to everyone' },
    // Still required: the Worker keeps asking for it, and Cloudflare keeps the value it already has.
    secrets: { required: ['OTHER', 'STRIPE_SECRET'] },
    hyperdrive: [{ binding: 'DB', id: 'h' }],
    r2_buckets: [{ binding: 'R2', bucket_name: 'b' }],
    env: { staging: { vars: {}, secrets: { required: ['API_TOKEN'] } } },
  });
});

test('settings without a secret are handed over as they are', () => {
  const settings = { name: 'site', vars: { TITLE: 'x' }, env: { staging: 'not a table' } };
  assert.deepEqual(withoutSecrets(settings), { kept: settings, secrets: [] });
});

test('an unreadable Wrangler file is told apart from a tool that failed', async (context) => {
  context.mock.method(console, 'warn', () => undefined);
  const { migrate, given } = standIn('');
  for (const [name, source] of [
    ['wrangler.jsonc', '{ "name": '],
    ['wrangler.toml', 'name = '],
    ['wrangler.json', '[]'],
  ] as const) {
    assert.deepEqual(await convertWranglerConfig(name, source, migrate), { ok: false, error: 'unreadable' }, name);
  }
  assert.equal(given.length, 0, 'The tool never sees a file that cannot be read');
  assert.deepEqual(await convertWranglerConfig('wrangler.json', '{"name":"site"}', migrate), { ok: false, error: 'failed' }, 'Nothing was written');
  const broken = standIn('// half a file\nexport default defineConfig({');
  assert.deepEqual(await convertWranglerConfig('wrangler.json', '{"name":"site"}', broken.migrate), { ok: false, error: 'failed' });
  const offline: MigrateRun = async () => {
    throw new Error('offline');
  };
  assert.deepEqual(await convertWranglerConfig('wrangler.json', '{"name":"site"}', offline), { ok: false, error: 'failed' });
});

test('a file that would still stop the site is a failed conversion, not a broken assumption of Stacki’s', async (context) => {
  const warned = context.mock.method(console, 'warn', () => undefined);
  const { migrate } = standIn(WRITTEN.replace('Migration incomplete.', 'Finish the migration by hand.'));
  assert.deepEqual(await convertWranglerConfig('wrangler.json', '{"name":"site"}', migrate), { ok: false, error: 'failed' });
  assert.doesNotMatch(JSON.stringify(warned.mock.calls.map((call) => call.arguments)), /Assertion failed/);
});

test('output without a list leaves nothing out', () => {
  assert.deepEqual(leftByTool('Migration preview complete.\n'), []);
  assert.deepEqual(leftByTool(''), []);
});

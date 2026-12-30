// Goal: a site on @astrojs/cloudflare 15 publishes what its build made with Cloudflare's `cf`, to the chosen account and
// Worker, and a staging publish never reaches production.
// Method: real publishes of a temporary site whose build, `cf` and Cloudflare are stand-ins that record what they were
// given. The build writes `.cloudflare/output` in the shape @cloudflare/vite-plugin 2.2.3 did for a real site.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { record, text } from '#dist/shared/core/boundary.js';
import { aimCloudflareOutput, readCloudflareOutput } from '#dist/electron/project/cloudflare/buildOutput.js';
import { deployCloudflareOutput } from '#dist/electron/project/cloudflare/deployOutput.js';
import { checkHostingReady, deployHosting } from '#dist/electron/project/publishCommands.js';
import { readWorkerEnvironments } from '#dist/electron/project/publishDestinationWorker.js';
import { jsLiteral } from '../../../helpers/codeLiteral.js';
import { destinationsFile, entry, production, publishDestination, publisherFor, refusedAs, services } from '../../../helpers/publishDestinations.ts';
import { publishSite } from '../../../helpers/publishSite.ts';

const ACCOUNT = 'account-1';
const WORKERS = { provider: 'cloudflare-workers', accountId: ACCOUNT, project: 'my-site' } as const;
const CONFIG = `import { defineConfig } from "cf/config";
export default defineConfig(({ mode }) => {
  switch (mode) {
    case "staging": return { worker: { name: "my-site-staging", domains: ["staging.example.com"] } };
    default: return { worker: { name: "my-site", domains: ["example.com"] } };
  }
});
`;

// What the built Worker would be for each mode; the build stand-in picks one by its \`--mode\`.
const BUILT = {
  staging: { name: 'my-site-staging', domains: ['staging.example.com'], triggers: [] },
  production: { name: 'my-site', domains: ['example.com'], triggers: [{ type: 'scheduled', schedule: '0 0 * * *' }] },
};

const BUILD = `const fs = require('node:fs');
const at = process.argv.indexOf('--mode');
const mode = at === -1 ? 'production' : process.argv[at + 1];
const worker = { ...BUILT[mode], compatibilityDate: '2026-12-01', env: { ASSETS: { type: 'assets' } }, manifest: { type: 'partial', mainModule: 'entry.mjs', modules: {} } };
fs.appendFileSync(LOG, JSON.stringify({ tool: 'build', argv: process.argv.slice(2) }) + '\\n');
fs.mkdirSync('.cloudflare/output/v1/workers/default', { recursive: true });
fs.writeFileSync('.cloudflare/output/v1/config.json', JSON.stringify({ producer: { name: 'test', version: '1' }, settings: { accountId: 'from-file' }, buildContext: { isPreview: false, mode } }));
fs.writeFileSync('.cloudflare/output/v1/workers/default/worker.config.json', JSON.stringify(worker));
`;

const CF = `const fs = require('node:fs');
const names = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_ENV', 'CLOUDFLARE_CI_OVERRIDE_WORKER_NAME', 'STACKI_PUBLISH_ENV'];
const read = (file) => JSON.parse(fs.readFileSync('.cloudflare/output/v1/' + file, 'utf8'));
fs.appendFileSync(LOG, JSON.stringify({ tool: 'cf', argv: process.argv.slice(2), env: Object.fromEntries(names.map((name) => [name, process.env[name] ?? ''])),
  config: read('config.json'), worker: read('workers/default/worker.config.json') }) + '\\n');
process.stderr.write('Deployed\\n  https://my-site-staging.demo.workers.dev\\n');
if (process.env.STACKI_PUBLISH_ENV === undefined && fs.existsSync('fail')) process.exit(3);
`;

async function site(
  context: TestContext,
  options: { readonly target?: Parameters<typeof entry>[1]; readonly config?: string; readonly adapter?: string } = {},
) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-cf-publish-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const log = path.join(directory, 'log.jsonl');
  const filled = (source: string) => source.replaceAll('LOG', jsLiteral(log)).replaceAll('BUILT', jsLiteral(BUILT));
  const made = await publishSite(context, {
    publish: { ...production(WORKERS), beforePublish: [], afterPublish: [] },
    destinations: destinationsFile([entry('staging', options.target ?? { kind: 'cloudflare-environment', environment: 'staging' })]),
    files: {
      'cloudflare.config.ts': options.config ?? CONFIG,
      '.gitignore': 'node_modules/\ndist/\n.cloudflare/\n',
      'record.cjs': filled(BUILD),
      'node_modules/@astrojs/cloudflare/package.json': JSON.stringify({ name: '@astrojs/cloudflare', version: options.adapter ?? '15.0.1' }),
      'node_modules/cf/package.json': JSON.stringify({ name: 'cf', version: '1.4.0', bin: { cf: 'run.cjs' } }),
      'node_modules/cf/run.cjs': filled(CF),
    },
  });
  const calls = () =>
    fs.existsSync(log)
      ? fs
          .readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((line) => record(JSON.parse(line)))
      : [];
  return { ...made, builds: () => calls().filter((call) => call['tool'] === 'build'), deploys: () => calls().filter((call) => call['tool'] === 'cf') };
}

const signedIn = services({ cloudflareSignIn: async () => ({ CLOUDFLARE_API_TOKEN: 'test-token' }) });

test('staging is built for its mode and deployed as its own Worker, with the chosen account', async (context) => {
  const made = await site(context);
  assert.deepEqual(await readWorkerEnvironments(made.root), [{ name: 'staging', worker: 'my-site-staging', siteUrl: 'https://staging.example.com' }]);
  process.env['CLOUDFLARE_CI_OVERRIDE_WORKER_NAME'] = 'my-site';
  context.after(() => delete process.env['CLOUDFLARE_CI_OVERRIDE_WORKER_NAME']);
  const state = await publishDestination(made, publisherFor({ services: signedIn }), 'staging');
  assert.equal(state.kind, 'done', JSON.stringify(state));
  assert.deepEqual(made.builds()[0]?.['argv'], ['build:staging', '--mode', 'staging']);
  const [deploy, ...more] = made.deploys();
  assert.deepEqual(more, []);
  assert.deepEqual(deploy?.['argv'], ['deploy', '--prebuilt']);
  assert.deepEqual(deploy?.['env'], {
    CLOUDFLARE_API_TOKEN: 'test-token',
    CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
    CLOUDFLARE_ENV: '',
    CLOUDFLARE_CI_OVERRIDE_WORKER_NAME: '',
    STACKI_PUBLISH_ENV: 'staging',
  });
  assert.deepEqual(record(deploy?.['config'])['settings'], { accountId: ACCOUNT });
  assert.equal(record(deploy?.['worker'])['name'], 'my-site-staging');
  assert.ok(!fs.existsSync(path.join(made.root, '.cloudflare')), 'Nothing is built or changed in the person’s folder');
});

test('a Worker of its own takes none of production’s addresses or schedules', async (context) => {
  const made = await site(context, { target: { kind: 'cloudflare-worker', project: 'my-site-copy' } });
  const state = await publishDestination(made, publisherFor({ services: signedIn }), 'staging');
  assert.equal(state.kind, 'done', JSON.stringify(state));
  assert.deepEqual(made.builds()[0]?.['argv'], ['build:staging'], 'It is built like production');
  const worker = record(made.deploys()[0]?.['worker']);
  assert.equal(worker['name'], 'my-site-copy');
  assert.equal(worker['workersDev'], true);
  assert.ok(!('domains' in worker));
  assert.ok(!('triggers' in worker));
});

test('a build that ignored the mode is not deployed', async (context) => {
  const made = await site(context);
  // The script names a mode itself, so Stacki leaves it alone, and it is production's.
  const manifest = record(JSON.parse(fs.readFileSync(path.join(made.root, 'package.json'), 'utf8')));
  const scripts = { ...record(manifest['scripts']), 'build:staging': 'node record.cjs --mode production' };
  fs.writeFileSync(path.join(made.root, 'package.json'), JSON.stringify({ ...manifest, scripts }));
  const state = await publishDestination(made, publisherFor({ services: signedIn }), 'staging');
  assert.equal(state.kind === 'failed' ? state.messageRef?.key : state.kind, 'publish.cloudflare.wrongMode');
  assert.deepEqual(made.deploys(), []);
});

for (const [name, config, key] of [
  ['a config that can only be known by running it', CONFIG.replace('"my-site-staging"', 'process.env.NAME'), 'publish.cloudflare.configCode'],
  ['a config with nothing for the environment', 'export default defineConfig({ worker: { name: "my-site" } });', 'publish.cloudflare.noSettings'],
  ['an environment with production’s address', CONFIG.replace('staging.example.com', 'example.com'), 'publish.destination.error.productionRoute'],
  ['an environment with production’s name', CONFIG.replace('my-site-staging', 'my-site'), 'publish.destination.error.sameAsProduction'],
] as const) {
  test(`staging refuses ${name}, before anything is built`, async (context) => {
    const made = await site(context, { config });
    await refusedAs(made, publisherFor({ services: signedIn }), key);
    assert.deepEqual(made.builds(), []);
  });
}

// Production is asked for first, so a reading for production alone never comes across staging.
const LATER = (staging: string): string => `import { defineConfig, triggers } from "cf/config";
export default defineConfig(({ mode }) => {
  if (mode === "production") return { worker: { name: "my-site", domains: ["example.com"], triggers: [triggers.queue({ name: "mail" })] } };
  if (mode === "staging") return { worker: { name: "my-site-staging", ${staging} } };
  throw new Error("No settings for this mode");
});
`;

test('a mode named after production’s is offered and published', async (context) => {
  const made = await site(context, { config: LATER('domains: ["staging.example.com"]') });
  assert.deepEqual(await readWorkerEnvironments(made.root), [{ name: 'staging', worker: 'my-site-staging', siteUrl: 'https://staging.example.com' }]);
  const state = await publishDestination(made, publisherFor({ services: signedIn }), 'staging');
  assert.equal(state.kind, 'done', JSON.stringify(state));
});

for (const [what, staging, key] of [
  ['address', 'domains: ["example.com"]', 'publish.destination.error.productionRoute'],
  ['queue', 'triggers: [triggers.queue({ name: "mail" })]', 'publish.destination.error.sharedResource'],
] as const) {
  test(`a mode named after production’s may not take its ${what}`, async (context) => {
    const made = await site(context, { config: LATER(staging) });
    await refusedAs(made, publisherFor({ services: signedIn }), key);
    assert.deepEqual(made.builds(), []);
  });
}

test('production is ready with cloudflare.config.ts, and a Wrangler file alone is named', async (context) => {
  const made = await site(context);
  const config = { ...production(WORKERS), beforePublish: [], afterPublish: [] };
  assert.ok((await checkHostingReady(made.root, config)).ok);
  fs.rmSync(path.join(made.root, 'cloudflare.config.ts'));
  const missing = await checkHostingReady(made.root, config);
  assert.equal(missing.ok ? undefined : missing.error.messageRef?.key, 'publish.worker.setup.needed');
  fs.writeFileSync(path.join(made.root, 'wrangler.jsonc'), '{"name":"my-site","main":"./x.js"}');
  const unmoved = await checkHostingReady(made.root, config);
  assert.deepEqual(unmoved.ok ? undefined : unmoved.error.messageRef, { key: 'publish.cloudflare.needsConfig', params: { file: 'wrangler.jsonc' } });
});

test('production deploys as the chosen Worker, and a failure of an untested version says so', async (context) => {
  const made = await site(context, { adapter: '99.0.0' });
  process.env['CLOUDFLARE_API_TOKEN'] = 'own-token';
  context.after(() => delete process.env['CLOUDFLARE_API_TOKEN']);
  const config = { ...production({ ...WORKERS, project: 'renamed' }), beforePublish: [], afterPublish: [] };
  fs.mkdirSync(path.join(made.root, '.cloudflare/output/v1/workers/default'), { recursive: true });
  const write = (file: string, value: unknown) => fs.writeFileSync(path.join(made.root, '.cloudflare/output/v1', file), JSON.stringify(value));
  write('config.json', { buildContext: { isPreview: false, mode: 'production' } });
  write('workers/default/worker.config.json', BUILT.production);
  await deployHosting(made.root, config);
  const [deploy] = made.deploys();
  assert.equal(record(deploy?.['worker'])['name'], 'renamed');
  assert.deepEqual(record(deploy?.['worker'])['domains'], ['example.com'], 'Production keeps its addresses');
  assert.equal(text(record(deploy?.['env'])['CLOUDFLARE_API_TOKEN']), 'own-token');
  fs.writeFileSync(path.join(made.root, 'fail'), '');
  await assert.rejects(deployHosting(made.root, config), /hasn’t been tested with @astrojs\/cloudflare 99\.0\.0/);
});

test('a missing or broken build output is an answer, and nothing is deployed', async (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-cf-output-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const key = async () => {
    const read = await readCloudflareOutput(root);
    return read.ok ? undefined : read.error.messageRef?.key;
  };
  assert.equal(await key(), 'publish.cloudflare.noOutput');
  const folder = path.join(root, '.cloudflare/output/v1/workers/default');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(root, '.cloudflare/output/v1/config.json'), '{broken');
  fs.writeFileSync(path.join(folder, 'worker.config.json'), '{"name":"x"}');
  assert.equal(await key(), 'publish.cloudflare.outputUnreadable');
  fs.writeFileSync(path.join(root, '.cloudflare/output/v1/config.json'), '{}');
  assert.equal(await key(), 'publish.cloudflare.outputUnreadable', 'A build that does not say its mode');
  const aimed = await aimCloudflareOutput(root, { account: 'a', worker: 'w', takes: 'everything' });
  assert.ok(aimed.ok);
  context.mock.method(console, 'warn', () => undefined);
  const target = { account: 'a', worker: 'w', takes: 'everything' } as const;
  const signedOut = async () => {
    throw new Error('secret detail');
  };
  await assert.rejects(
    deployCloudflareOutput(root, { target, environment: {}, signIn: signedOut }, async () => assert.fail('Nothing runs without a sign-in')),
    /Sign in again/,
  );
});

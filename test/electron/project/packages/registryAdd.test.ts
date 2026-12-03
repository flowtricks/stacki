// Goal: "Add a package" asks the registry safely and reads its answers at the boundary. Search pages of the wrong
// shape, too large or with hostile names are refused or filtered; a slow registry is "offline", never a hang; a
// redirect, to another host or anywhere, is refused and its target never asked; the first publish date comes from the
// package's own document only (a young one is "very new", an old one is not, a document too large to read means a long
// history, a wrong or future date is unknown); search results are looked up as deprecated or not, a few at a time,
// only once the person allowed the registry; the names that reach a command line pass npm's rules and nothing else.
// Method: a local HTTPS stand-in for registry.npmjs.org and api.npmjs.org (test/helpers/safeFetchServer.ts), reached
// through safeFetch with its test seams, answers stored shapes and records every request. Nothing reaches the network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as http from 'node:http';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import { memoryOnly } from '#dist/electron/project/packages/packagesMemory.js';
import { PackagesService } from '#dist/electron/project/packages/packagesService.js';
import { RegistryClient } from '#dist/electron/project/packages/registryClient.js';
import { parsePackagesFlagsRequest } from '#dist/shared/properties/packages/packagesContract.js';
import { packageName } from '#dist/shared/properties/packages/packageNames.js';
import { parsePackageDetails, parsePackageFlags } from '#dist/shared/properties/packages/packagesReplies.js';
import { PUBLIC_IPV4, startTestServer, testFetch } from '../../../helpers/safeFetchServer.ts';
import { standInSite } from '../../../helpers/packagesStandIn.ts';

const NAMES = { 'registry.example.com': [PUBLIC_IPV4], 'api.example.com': [PUBLIC_IPV4], 'other.example.com': [PUBLIC_IPV4] };
const HOSTS: Readonly<Record<string, string>> = {
  'https://registry.npmjs.org/': 'https://registry.example.com/',
  'https://api.npmjs.org/': 'https://api.example.com/',
};
const DAY_MS = 24 * 60 * 60 * 1000;

/** The first publish date alone, from the package document's facts (its README summary is tested in registryFacts). */
async function firstPublished(client: RegistryClient, name: string, now: number) {
  const facts = await client.packument(name, now);
  return facts.ok ? { ok: true, value: facts.value.created } : facts;
}
const NOW = Date.now();

function json(response: http.ServerResponse, value: unknown, status = 200): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(value));
}

const hit = (name: string, extra: Record<string, unknown> = {}) => ({
  downloads: { weekly: 1200 },
  package: { name, version: '1.0.0', description: 'A **bold** claim', date: '2025-01-01T00:00:00.000Z', maintainers: [{}], ...extra },
});

async function registry(context: Parameters<typeof startTestServer>[0], seen: string[]) {
  // The slow search's answers, held until the test releases them, so the registry has not answered while the client
  // decides: an "offline" can only be the client's own deadline.
  const slowAnswers: (() => void)[] = [];
  context.after(() => {
    for (const answer of slowAnswers.splice(0)) {
      answer();
    }
  });
  const server = await startTestServer(context, (request, response) => {
    const url = request.url ?? '';
    seen.push(`${request.headers.host ?? ''}${url}`);
    if (url === '/-/v1/search?text=good&size=20') {
      json(response, { objects: [hit('good-one'), hit('@scope/two')] });
    } else if (url === '/-/v1/search?text=shape&size=20') {
      json(response, { objects: 'not a list' });
    } else if (url === '/-/v1/search?text=hostile&size=20') {
      json(response, {
        objects: [
          hit('../../etc/passwd'),
          hit('--registry=https://evil.example.com'),
          hit('UPPER'),
          hit('git+https://example.com/x.git'),
          hit('a b'),
          hit('ok-pkg'),
          hit('x', { version: 'latest' }),
          { package: 'nope' },
        ],
      });
    } else if (url === '/-/v1/search?text=huge&size=20') {
      json(response, { objects: [hit('big', { description: 'x'.repeat(3 * 1024 * 1024) })] });
    } else if (url === '/-/v1/search?text=slow&size=20') {
      slowAnswers.push(() => json(response, { objects: [] }));
    } else if (url === '/-/v1/search?text=away&size=20') {
      response.writeHead(302, { location: 'https://other.example.com/-/v1/search?text=away' });
      response.end();
    } else if (url === '/young') {
      json(response, { name: 'young', time: { created: new Date(NOW - 3 * DAY_MS).toISOString() } });
    } else if (url === '/old') {
      json(response, { name: 'old', time: { created: '2015-03-01T00:00:00.000Z' } });
    } else if (url === '/future') {
      json(response, { name: 'future', time: { created: new Date(NOW + 30 * DAY_MS).toISOString() } });
    } else if (url === '/nodate') {
      json(response, { name: 'nodate', time: { created: 'yesterday-ish' } });
    } else if (url === '/wrongname') {
      json(response, { name: 'someone-else', time: { created: '2015-03-01T00:00:00.000Z' } });
    } else if (url === '/bigdoc') {
      json(response, { name: 'bigdoc', versions: { padding: 'x'.repeat(5 * 1024 * 1024) }, time: { created: '2015-03-01T00:00:00.000Z' } });
    } else if (url === '/moved') {
      response.writeHead(301, { location: 'https://other.example.com/young' });
      response.end();
    } else if (url === '/young/latest') {
      json(response, { name: 'young', version: '0.1.0', description: 'New' });
    } else if (url === '/old-gone/latest') {
      json(response, { name: 'old-gone', version: '2.0.0', deprecated: 'Use new-thing instead' });
    } else if (url === '/fine/latest') {
      json(response, { name: 'fine', version: '1.0.0' });
    } else if (url.startsWith('/-/v1/search?text=young')) {
      json(response, { objects: [hit('young', { version: '0.1.0' })] });
    } else if (url.startsWith('/downloads/point/last-week/young')) {
      json(response, { downloads: 12, package: 'young' });
    } else {
      json(response, { error: 'Not found' }, 404);
    }
  });
  const { fetcher } = testFetch(server.port, { names: NAMES });
  const swapped: typeof fetcher = (request) => {
    const origin = Object.keys(HOSTS).find((each) => request.url.startsWith(each));
    assert.ok(origin !== undefined, `only the registry and its download counts are asked: ${request.url}`);
    // A slow answer is cut at a short bound here, so the test sees the client's own handling of a timeout.
    const timeoutMs = request.url.includes('text=slow') ? 1000 : request.timeoutMs;
    return fetcher({ ...request, timeoutMs, url: `${HOSTS[origin] ?? ''}${request.url.slice(origin.length)}` });
  };
  return { fetcher: swapped, slowAnswers };
}

test('a search page is parsed; the wrong shape, a huge page and hostile names never become data', async (context) => {
  const seen: string[] = [];
  const client = new RegistryClient((await registry(context, seen)).fetcher);
  const good = await client.search('good');
  assert.ok(good.ok);
  assert.deepEqual(
    good.value.map((each) => each.name),
    ['good-one', '@scope/two'],
  );
  assert.deepEqual(await client.search('shape'), { ok: false, error: 'registry' });
  assert.deepEqual(await client.search('huge'), { ok: false, error: 'registry' });
  const hostile = await client.search('hostile');
  assert.ok(hostile.ok);
  assert.deepEqual(
    hostile.value.map((each) => each.name),
    ['ok-pkg'],
    'only a name npm would accept, with an exact version, survives',
  );
});

test('a slow registry is offline, never a hang; a redirect is refused and its target never asked', async (context) => {
  const seen: string[] = [];
  const { fetcher, slowAnswers } = await registry(context, seen);
  const client = new RegistryClient(fetcher);
  assert.deepEqual(await client.search('slow'), { ok: false, error: 'offline' });
  assert.equal(slowAnswers.length, 1, 'the registry had not answered: the client gave up at its own deadline');
  assert.deepEqual(await client.search('away'), { ok: false, error: 'registry' });
  assert.deepEqual(await firstPublished(client, 'moved', NOW), { ok: false, error: 'registry' });
  assert.deepEqual(
    seen.filter((each) => new URL(`http://${each}`).hostname === 'other.example.com'),
    [],
    'the redirect target was never asked',
  );
});

test('the first publish date comes from the package document, with its edges', async (context) => {
  const seen: string[] = [];
  const client = new RegistryClient((await registry(context, seen)).fetcher);
  const young = await firstPublished(client, 'young', NOW);
  assert.ok(young.ok && young.value !== undefined && NOW - Date.parse(young.value) === 3 * DAY_MS);
  assert.deepEqual(await firstPublished(client, 'old', NOW), { ok: true, value: '2015-03-01T00:00:00.000Z' });
  assert.deepEqual(await firstPublished(client, 'future', NOW), { ok: true, value: undefined }, 'a date after now is unknown');
  assert.deepEqual(await firstPublished(client, 'nodate', NOW), { ok: true, value: undefined });
  assert.deepEqual(await firstPublished(client, 'wrongname', NOW), { ok: false, error: 'registry' });
  assert.deepEqual(await firstPublished(client, 'bigdoc', NOW), { ok: true, value: undefined }, 'too large: a long history, never "very new"');
  assert.deepEqual(await firstPublished(client, 'missing', NOW), { ok: false, error: 'registry' });
  assert.ok(seen.includes('registry.example.com/young'), 'one request, for the package itself');
});

function service(context: Parameters<typeof startTestServer>[0], fetch: Awaited<ReturnType<typeof registry>>['fetcher']) {
  const site = standInSite(context, {
    library: {},
    dependencies: { astro: '^7.4.13' },
    installed: { astro: '7.4.13' },
    files: { 'astro.config.mjs': 'export default {};\n' },
    astro: 'none',
  });
  const packages = new PackagesService({
    run: async () => assert.fail('nothing runs'),
    cli: (bin, args) => [bin, args],
    fetch,
    memory: memoryOnly(),
    textPort: plainTextPort,
    nodeVersion: async () => '22.23.4',
    managerVersion: async () => '10.9.9',
    history: { packageFiles: async () => 'clean', unsaved: async () => false, savePoint: async () => undefined },
    restartPreview: () => undefined,
    now: () => NOW,
    homePath: undefined,
  });
  return { root: site.root, packages };
}

const ALL = { packages: true, code: true };

test('details carry the first publish date and low downloads; flags say which results are deprecated', async (context) => {
  const seen: string[] = [];
  const { fetcher } = await registry(context, seen);
  const { root, packages } = service(context, fetcher);
  assert.deepEqual(
    await packages.flags(root, { names: ['fine'] }, ALL),
    { ok: false, error: { code: 'consent-needed' } },
    'never before the registry is allowed',
  );
  assert.ok((await packages.consent(root, { check: 'updates', allow: true }, ALL)).ok);
  const details = await packages.details(root, { name: 'young' }, ALL);
  assert.ok(details.ok);
  assert.equal(details.value.downloadsWeekly, 12);
  assert.equal(details.value.firstPublished, new Date(NOW - 3 * DAY_MS).toISOString());
  assert.deepEqual(parsePackageDetails(JSON.parse(JSON.stringify(details.value))), details.value, 'the reply crosses the bridge as it left');
  const flags = await packages.flags(root, { names: ['fine', 'old-gone', 'missing'] }, ALL);
  assert.deepEqual(flags, {
    ok: true,
    value: [
      { name: 'fine', deprecated: false },
      { name: 'old-gone', deprecated: true },
    ],
  });
  assert.deepEqual(parsePackageFlags(JSON.parse(JSON.stringify(flags.ok ? flags.value : []))), flags.ok ? flags.value : []);
  assert.deepEqual(await packages.flags(root, { names: ['fine'] }, { packages: false, code: true }), { ok: false, error: { code: 'needs-permission' } });
});

test('the flags request is bounded, unique and names only; replies are parsed at the bridge', () => {
  assert.deepEqual(parsePackagesFlagsRequest({ names: ['a', '@s/b'] }), { names: ['a', '@s/b'] });
  for (const bad of [
    { names: [] },
    { names: ['a', 'a'] },
    { names: Array.from({ length: 21 }, (_, index) => `p${index}`) },
    { names: ['--registry=x'] },
    { names: 'a' },
    {},
  ]) {
    assert.throws(() => parsePackagesFlagsRequest(bad), JSON.stringify(bad));
  }
  assert.throws(() => parsePackageFlags([{ name: '../x', deprecated: true }]));
  assert.throws(() => parsePackageFlags([{ name: 'x', deprecated: 'yes' }]));
  assert.throws(() => parsePackageFlags(Array.from({ length: 21 }, (_, index) => ({ name: `p${index}`, deprecated: false }))));
});

test('a name that could be read as an option, a path, a URL, a tag or a command never reaches a command line', () => {
  for (const bad of [
    '-g',
    '--ignore-scripts=false',
    '../x',
    './x',
    '/abs',
    'file:../x',
    'git+ssh://git@example.com/x.git',
    'https://example.com/x.tgz',
    'x.tgz ',
    'github:user/repo',
    'x@latest',
    'x@1.0.0',
    'a;rm -rf ~',
    'a&&b',
    '$(id)',
    '`id`',
    'a|b',
    'a b',
    'a\nb',
    '@/x',
    '@scope/',
    'X',
    '.hidden',
    '_private',
    'node_modules',
    'a'.repeat(215),
  ]) {
    assert.throws(() => packageName(bad), JSON.stringify(bad));
  }
  assert.equal(packageName('@scope/ok-name.js'), '@scope/ok-name.js');
});

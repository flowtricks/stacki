// Goal: the Packages screen reaches the public npm registry and its services only through safeFetch, sends the least
// that answers each question (names for updates and search, names and installed versions for security, by POST and
// never redirected), never the project's name, folder, files or a password, and refuses replies that are too large,
// not JSON, or a web page. Method: a local HTTPS stand-in for registry.npmjs.org and api.npmjs.org
// (test/helpers/safeFetchServer.ts) answers stored reply shapes; every request it receives is recorded and checked.
// The service's "Check for updates" and security check run against it on a stand-in npm site, and the recorded
// requests are searched for the project's name and path. Nothing reaches the network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as http from 'node:http';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import { memoryOnly } from '#dist/electron/project/packages/packagesMemory.js';
import { PackagesService } from '#dist/electron/project/packages/packagesService.js';
import { RegistryClient, registryPath } from '#dist/electron/project/packages/registryClient.js';
import { PUBLIC_IPV4, startTestServer, testFetch } from '../../../helpers/safeFetchServer.ts';
import { standInSite } from '../../../helpers/packagesStandIn.ts';

// The test certificate covers example.com names, so the registry's own hosts are stood in for by two of them: the
// fetch below swaps the host and nothing else, and the stand-in server sees the registry's own paths.
const NAMES = { 'registry.example.com': [PUBLIC_IPV4], 'api.example.com': [PUBLIC_IPV4] };
const HOSTS: Readonly<Record<string, string>> = {
  'https://registry.npmjs.org/': 'https://registry.example.com/',
  'https://api.npmjs.org/': 'https://api.example.com/',
};

interface Seen {
  readonly method: string;
  readonly url: string;
  readonly headers: http.IncomingHttpHeaders;
  readonly body: string;
}

function json(response: http.ServerResponse, value: unknown, status = 200): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(value));
}

async function registry(context: Parameters<typeof startTestServer>[0], seen: Seen[]) {
  const server = await startTestServer(context, (request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const url = request.url ?? '';
      seen.push({ method: request.method ?? '', url, headers: request.headers, body: Buffer.concat(chunks).toString('utf8') });
      if (url === '/astro/latest') {
        json(response, { name: 'astro', version: '7.5.0', description: 'Astro', engines: { node: '>=22.12.0' } });
      } else if (url === '/tiny-lib/latest') {
        json(response, {
          name: 'tiny-lib',
          version: '2.0.0',
          description: 'A tiny library',
          maintainers: [{ name: 'someone' }],
          dist: { unpackedSize: 1200 },
          scripts: { postinstall: 'node x' },
        });
      } else if (url === '/@astrojs%2fmdx/latest') {
        json(response, { name: '@astrojs/mdx', version: '4.3.0', keywords: ['astro-integration'] });
      } else if (url === '/huge/latest') {
        json(response, { name: 'huge', version: '1.0.0', description: 'x'.repeat(3 * 1024 * 1024) });
      } else if (url === '/webpage/latest') {
        response.writeHead(200, { 'content-type': 'text/html' });
        response.end('<!doctype html><html><body>Sign in</body></html>');
      } else if (url.startsWith('/-/v1/search')) {
        json(response, {
          objects: [
            {
              downloads: { weekly: 5000 },
              package: {
                name: 'astro-icon',
                version: '1.1.5',
                description: 'Icons',
                date: '2025-01-01T00:00:00.000Z',
                maintainers: [{}],
                keywords: ['astro-integration'],
              },
            },
          ],
        });
      } else if (url.startsWith('/downloads/point/last-week/')) {
        json(response, { downloads: 777, package: 'tiny-lib' });
      } else if (url === '/-/npm/v1/security/advisories/bulk') {
        json(response, { 'tiny-lib': [{ id: 9, title: 'Prototype pollution', severity: 'high', vulnerable_versions: '<1.1.0' }] });
      } else if (url === '/redirect/latest') {
        response.writeHead(302, { location: 'https://registry.npmjs.org/astro/latest' });
        response.end();
      } else {
        json(response, { error: 'Not found' }, 404);
      }
    });
  });
  const { fetcher } = testFetch(server.port, { names: NAMES });
  const swapped: typeof fetcher = (request) => {
    const origin = Object.keys(HOSTS).find((each) => request.url.startsWith(each));
    assert.ok(origin !== undefined, `only the registry and its download counts are asked: ${request.url}`);
    return fetcher({ ...request, url: `${HOSTS[origin] ?? ''}${request.url.slice(origin.length)}` });
  };
  return { fetcher: swapped };
}

test('latest, search and downloads are asked for by name only, and parsed', async (context) => {
  const seen: Seen[] = [];
  const { fetcher } = await registry(context, seen);
  const client = new RegistryClient(fetcher);
  const latest = await client.latest('tiny-lib');
  assert.ok(latest.ok);
  assert.equal(latest.value.version, '2.0.0');
  assert.equal(latest.value.installScripts, true);
  assert.equal(registryPath('@astrojs/mdx'), '@astrojs%2fmdx');
  const scoped = await client.latest('@astrojs/mdx');
  assert.ok(scoped.ok && scoped.value.integration);
  const hits = await client.search('astro icons');
  assert.ok(hits.ok && hits.value[0]?.name === 'astro-icon');
  assert.equal(seen.find((each) => each.url.startsWith('/-/v1/search'))?.url, '/-/v1/search?text=astro+icons&size=20');
  const downloads = await client.weeklyDownloads('tiny-lib');
  assert.deepEqual(downloads, { ok: true, value: 777 });
  for (const request of seen) {
    assert.equal(request.method, 'GET');
    assert.equal(request.headers['user-agent'], 'Stacki (+https://stacki.build)');
    assert.equal(request.headers['authorization'], undefined);
    assert.equal(request.headers['cookie'], undefined);
  }
});

test('oversized, non-JSON, missing and web-page replies are errors, never data', async (context) => {
  const { fetcher } = await registry(context, []);
  const client = new RegistryClient(fetcher);
  assert.deepEqual(await client.latest('huge'), { ok: false, error: 'registry' });
  assert.deepEqual(await client.latest('webpage'), { ok: false, error: 'registry' });
  assert.deepEqual(await client.latest('missing'), { ok: false, error: 'registry' });
  const many = await client.latestMany(['astro', 'missing', 'tiny-lib']);
  assert.deepEqual([...many.found.keys()].sort(), ['astro', 'tiny-lib']);
  assert.deepEqual([...many.failed], ['missing']);
  assert.equal(many.offline, false);
});

test('the advisory question is a POST of names and versions to the registry alone, never redirected', async (context) => {
  const seen: Seen[] = [];
  const { fetcher } = await registry(context, seen);
  const client = new RegistryClient(fetcher);
  const found = await client.advisories(new Map([['tiny-lib', ['1.0.0']]]));
  assert.ok(found.ok);
  assert.deepEqual(found.value.get('tiny-lib')?.[0], { id: 9, title: 'Prototype pollution', severity: 'high', range: '<1.1.0' });
  const post = seen.find((each) => each.method === 'POST');
  assert.ok(post);
  assert.equal(post.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(post.body), { 'tiny-lib': ['1.0.0'] });
  // safeFetch's POST: a redirect comes back unfollowed, so the body never travels on; following one is refused.
  const request = {
    url: 'https://registry.npmjs.org/redirect/latest',
    expect: 'json',
    redirects: 'report',
    statuses: 'success',
    body: { mode: 'whole', bytesMax: 1024 },
    secretHeaders: [],
    reach: 'public',
    timeoutMs: 5000,
    postJson: new TextEncoder().encode('{}'),
  } as const;
  const redirected = await fetcher(request);
  assert.ok(redirected.ok && redirected.value.status === 302);
  assert.equal(seen.filter((each) => each.method === 'POST').length, 2, 'the redirect target was never asked');
  await assert.rejects(fetcher({ ...request, redirects: 'follow' }), /a POST never follows a redirect/);
});

test('"Check for updates" and the security check send no project name, folder or file', async (context) => {
  const seen: Seen[] = [];
  const { fetcher } = await registry(context, seen);
  const site = standInSite(context, {
    library: {},
    dependencies: { astro: '^7.4.13', 'tiny-lib': '^1.0.0', 'local-ui': 'file:../secret-ui' },
    installed: { astro: '7.4.13', 'tiny-lib': '1.0.0' },
    files: { 'astro.config.mjs': 'export default {};\n' },
    astro: 'none',
  });
  const service = new PackagesService({
    run: async () => assert.fail('nothing runs'),
    cli: (bin, args) => [bin, args],
    fetch: fetcher,
    memory: memoryOnly(),
    textPort: plainTextPort,
    nodeVersion: async () => '22.23.4',
    managerVersion: async () => '10.9.9',
    history: { packageFiles: async () => 'clean', unsaved: async () => false, savePoint: async () => undefined },
    restartPreview: () => undefined,
    now: Date.now,
    homePath: undefined,
  });
  const all = { packages: true, code: true };
  assert.ok((await service.consent(site.root, { check: 'updates', allow: true }, all)).ok);
  assert.ok((await service.consent(site.root, { check: 'security', allow: true }, all)).ok);
  const checked = await service.check(site.root, all);
  assert.ok(checked.ok);
  const state = checked.value;
  assert.equal(state.astro.latest, '7.5.0');
  const tiny = state.packages.find((row) => row.name === 'tiny-lib');
  assert.deepEqual(tiny?.latest, { kind: 'checked', version: '2.0.0', update: 'major', deprecated: false });
  assert.deepEqual(state.packages.find((row) => row.name === 'local-ui')?.latest, { kind: 'private' });
  assert.deepEqual(state.online.advisories, [
    { id: 9, package: 'tiny-lib', version: '1.0.0', title: 'Prototype pollution', severity: 'high', range: '<1.1.0', direct: true, fixKnown: true },
  ]);
  assert.ok(state.online.updatesCheckedAt !== undefined);
  for (const request of seen) {
    const sent = `${request.url}\n${JSON.stringify(request.headers)}\n${request.body}`;
    assert.doesNotMatch(sent, /secret-ui|local-ui/, 'a local package is never sent');
    assert.ok(!sent.includes(site.root), 'the project folder is never sent');
    assert.doesNotMatch(sent, /"site"|astro\.config/, 'the project name and files are never sent');
  }
  // Turning a check off forgets what it found.
  const off = await service.consent(site.root, { check: 'security', allow: false }, all);
  assert.ok(off.ok && off.value.online.advisories.length === 0);
});

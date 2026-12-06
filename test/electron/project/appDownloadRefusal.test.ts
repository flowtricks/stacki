// Goal: a marketplace install does not depend on GitHub's API allowance, and a
// refused download says what refused it. The index pins each approved version's
// tag, asset and SHA-256, so its bytes come straight from github.com's download
// address (no API request) and install only when their digest is the pin. When
// that address fails, the API path runs and its error is the one shown. An API
// refusal that is GitHub's rate limit says so and when it lifts; a 403 that is
// not the limit names the host that answered, never a URL, a signature or a
// token. A private repository read with an account's token keeps the API path
// and sends the token to api.github.com only. Redirects off GitHub and bodies
// past APP_LIMITS.archiveBytesMax are refused while they stream.
// Method: temporary projects on a real disk and a fake GitHub (a fetch that
// answers the index, the release API, github.com's download address and the
// release CDN) whose refusals each case sets; every request is recorded with
// its Authorization header. Nothing here reaches the real GitHub or stacki.build.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { writeStoredZip } from '#dist/shared/properties/appBundle.js';
import { APP_LIMITS } from '#dist/shared/properties/apps.js';
import { createAppService } from '#dist/electron/project/appService.js';
import { downloadPinnedAsset, downloadReleaseAsset, listReleases } from '#dist/electron/project/appGitHub.js';
import { readAppsLock } from '#dist/electron/project/appStore.js';

const STACKI_VERSION = '1.1.0';
const INDEX_URL = 'https://index.test/apps.json';
const DIRECT_URL = 'https://github.com/octocat/heat-map/releases/download/v1.0.0/heat-map.zip';
const API_RELEASE_URL = 'https://api.github.com/repos/octocat/heat-map/releases/tags/v1.0.0';
const API_ASSET_URL = 'https://api.github.com/repos/octocat/heat-map/releases/assets/7';
// A signed CDN address, as GitHub hands out: its query must never reach a message.
const CDN_URL = 'https://release-assets.githubusercontent.com/asset?sig=SIGNATURE-SECRET&X-Amz-Credential=CREDENTIAL';
const TOKEN = 'gho_TOKEN-SECRET';
// 2026-11-10T15:00:00Z, as GitHub's `x-ratelimit-reset` (epoch seconds).
const RESET_SECONDS = Date.parse('2026-11-10T15:00:00Z') / 1000;
const SOURCE = { kind: 'github' as const, owner: 'octocat', repository: 'heat-map', asset: 'heat-map.zip' };

const encoder = new TextEncoder();
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function project(): string {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-app-download-')));
  fs.writeFileSync(path.join(root, 'package.json'), '{}');
  return root;
}

function appZip(version: string, extra = ''): Uint8Array {
  const manifest = { manifestVersion: 1, id: 'heat-map', name: 'Heat map', version, entry: 'index.html' };
  return writeStoredZip([
    { path: 'stacki-app.json', bytes: encoder.encode(JSON.stringify(manifest)) },
    { path: 'index.html', bytes: encoder.encode(`<p>v${version}${extra}</p>`) },
  ]);
}

type DirectBehaviour = 'serve' | 'not-found' | 'other-bytes' | 'forbidden' | 'redirect-off-github';
type APIBehaviour = 'serve' | 'rate-limited' | 'rate-limited-no-reset' | 'forbidden' | 'cdn-forbidden';

interface Call {
  readonly url: string;
  readonly authorization: string | undefined;
}

interface World {
  readonly bytes: Uint8Array;
  direct: DirectBehaviour;
  api: APIBehaviour;
  readonly calls: Call[];
}

function world(): World {
  return { bytes: appZip('1.0.0'), direct: 'serve', api: 'serve', calls: [] };
}

const rateLimited = (options: { readonly reset: boolean }) =>
  new Response('{"message":"API rate limit exceeded"}', {
    status: 403,
    headers: { 'x-ratelimit-remaining': '0', ...(options.reset ? { 'x-ratelimit-reset': String(RESET_SECONDS) } : {}) },
  });

function fetcher(state: World) {
  return async (url: string, init: RequestInit): Promise<Response> => {
    state.calls.push({ url, authorization: new Headers(init.headers).get('authorization') ?? undefined });
    if (url === INDEX_URL) {
      return Response.json({
        version: 1,
        apps: [
          {
            id: 'heat-map',
            name: 'Heat map',
            description: 'Clicks over the canvas.',
            author: 'octocat',
            icon: 'https://stacki.build/api/marketplace/icons/heat-map.png',
            categories: ['analytics'],
            source: { owner: 'octocat', repository: 'heat-map', asset: 'heat-map.zip' },
            versions: [{ version: '1.0.0', tag: 'v1.0.0', sha256: sha256(state.bytes) }],
          },
        ],
      });
    }
    if (url === DIRECT_URL) {
      switch (state.direct) {
        case 'serve':
          return new Response(undefined, { status: 302, headers: { location: CDN_URL } });
        case 'not-found':
          return new Response('Not Found', { status: 404 });
        case 'other-bytes':
          return new Response(new Uint8Array(appZip('1.0.0', ' swapped')));
        case 'forbidden':
          return new Response('', { status: 403 });
        case 'redirect-off-github':
          return new Response(undefined, { status: 302, headers: { location: 'https://evil.example/heat-map.zip' } });
      }
    }
    if (url.startsWith('https://api.github.com/')) {
      if (state.api === 'rate-limited') {
        return rateLimited({ reset: true });
      }
      if (state.api === 'rate-limited-no-reset') {
        return rateLimited({ reset: false });
      }
      if (state.api === 'forbidden') {
        return new Response('', { status: 403 });
      }
      if (url === API_RELEASE_URL || url === 'https://api.github.com/repos/octocat/heat-map/releases/latest') {
        return Response.json({ tag_name: 'v1.0.0', assets: [{ name: 'heat-map.zip', size: state.bytes.byteLength, url: API_ASSET_URL }] });
      }
      if (url === API_ASSET_URL) {
        return new Response(undefined, { status: 302, headers: { location: CDN_URL } });
      }
      if (url.startsWith('https://api.github.com/repos/octocat/heat-map/releases?')) {
        return Response.json([]);
      }
    }
    if (url === CDN_URL) {
      if (state.api === 'cdn-forbidden') {
        return new Response('<Error>AccessDenied</Error>', { status: 403 });
      }
      return new Response(new Uint8Array(state.bytes));
    }
    return new Response('Not Found', { status: 404 });
  };
}

function service(state: World, options: { readonly token?: string } = {}) {
  return createAppService({
    stackiVersion: STACKI_VERSION,
    fetch: fetcher(state),
    now: () => Date.parse('2026-11-10T14:00:00Z'),
    marketplaceIndexURL: INDEX_URL,
    ...(options.token === undefined ? {} : { tokenFor: async () => options.token ?? '' }),
  });
}

const apiCalls = (state: World) => state.calls.filter((call) => call.url.startsWith('https://api.github.com/'));

test('a marketplace install downloads the pinned asset from github.com and spends no API request', async () => {
  const root = project();
  const state = world();
  // The API allowance is used up: every API request would answer GitHub's rate-limit 403.
  state.api = 'rate-limited';
  const installed = await service(state).installMarketplace(root, 'heat-map', '1.0.0');
  assert.ok(installed.ok, installed.ok ? '' : installed.message);
  assert.deepEqual(apiCalls(state), [], 'no API request was made');
  assert.ok(state.calls.some((call) => call.url === DIRECT_URL));
  assert.ok(
    state.calls.every((call) => call.authorization === undefined),
    'a marketplace download carries no credentials',
  );
  const entry = readAppsLock(root).apps[0];
  assert.equal(entry?.sha256, sha256(state.bytes));
  assert.deepEqual(entry?.source, { kind: 'marketplace', id: 'heat-map', version: '1.0.0' });
});

test('a pinned download whose bytes are not the pin installs nothing and does not fall back', async () => {
  const root = project();
  const state = world();
  state.direct = 'other-bytes';
  const refused = await service(state).installMarketplace(root, 'heat-map', '1.0.0');
  assert.match(refused.ok ? '' : refused.message, /does not match the SHA-256 the marketplace approved; nothing was installed/);
  assert.deepEqual(apiCalls(state), [], 'the API path cannot fix a wrong digest, so it is not tried');
  assert.equal(fs.existsSync(path.join(root, '.stacki/apps')), false);
});

test('when github.com does not serve the pinned asset, the API path installs it', async () => {
  for (const direct of ['not-found', 'forbidden', 'redirect-off-github'] as const) {
    const root = project();
    const state = world();
    state.direct = direct;
    const installed = await service(state).installMarketplace(root, 'heat-map', '1.0.0');
    assert.ok(installed.ok, `${direct}: ${installed.ok ? '' : installed.message}`);
    assert.ok(
      state.calls.some((call) => call.url === API_RELEASE_URL),
      `${direct}: the release was looked up through the API`,
    );
    assert.ok(!state.calls.some((call) => call.url.startsWith('https://evil.example/')), `${direct}: a host off GitHub is never fetched`);
    assert.equal(readAppsLock(root).apps[0]?.sha256, sha256(state.bytes));
  }
});

test('when both paths fail, the API path’s rate limit is reported with the time it lifts', async () => {
  const root = project();
  const state = world();
  state.direct = 'not-found';
  state.api = 'rate-limited';
  const refused = await service(state).installMarketplace(root, 'heat-map', '1.0.0');
  assert.equal(
    refused.ok ? '' : refused.message,
    'GitHub is limiting requests from this network, so it did not answer for octocat/heat-map. Try again after 2026-11-10 15:00 UTC.',
  );
  assert.deepEqual(refused.ok ? undefined : refused.messageRef, {
    key: 'apps.error.gitHubRateLimitedUntil',
    params: { repository: 'octocat/heat-map', time: '2026-11-10 15:00 UTC' },
  });

  state.api = 'rate-limited-no-reset';
  const unknown = await service(state).installMarketplace(root, 'heat-map', '1.0.0');
  assert.equal(unknown.ok ? '' : unknown.message, 'GitHub is limiting requests from this network, so it did not answer for octocat/heat-map. Try again later.');
  assert.equal(fs.existsSync(path.join(root, '.stacki/apps')), false);
});

test('a 403 that is not the rate limit names the host that answered it', async () => {
  const root = project();
  const state = world();
  state.direct = 'not-found';
  state.api = 'forbidden';
  const api = await service(state).installMarketplace(root, 'heat-map', '1.0.0');
  assert.equal(
    api.ok ? '' : api.message,
    'api.github.com refused access to octocat/heat-map (403). A firewall, VPN or proxy may be blocking api.github.com, or the repository is not open to you.',
  );

  state.api = 'cdn-forbidden';
  const cdn = await service(state).installMarketplace(root, 'heat-map', '1.0.0');
  const message = cdn.ok ? '' : cdn.message;
  assert.match(message, /^release-assets\.githubusercontent\.com refused access to octocat\/heat-map \(403\)\./);
  assert.doesNotMatch(message, /SIGNATURE|CREDENTIAL|\?|sig=/, 'no signed query reaches the message');
});

test('a private repository keeps the API path, and its token goes to api.github.com only', async () => {
  const root = project();
  const state = world();
  const apps = service(state, { token: TOKEN });
  const staged = await apps.stageGitHub(root, { ...SOURCE, account: 'octocat' }, 'v1.0.0');
  assert.ok(staged.ok, staged.ok ? '' : staged.message);
  assert.ok(!state.calls.some((call) => call.url === DIRECT_URL), 'a signed-in read never uses the public download address');
  for (const call of state.calls) {
    if (call.url.startsWith('https://api.github.com/')) {
      assert.equal(call.authorization, `Bearer ${TOKEN}`, call.url);
    } else {
      assert.equal(call.authorization, undefined, `${call.url} carries no token`);
    }
  }

  // A refusal at the CDN names the host only: no token, no signed query.
  state.api = 'cdn-forbidden';
  const refused = await apps.stageGitHub(root, { ...SOURCE, account: 'octocat' }, 'v1.0.0');
  const message = refused.ok ? '' : refused.message;
  assert.match(message, /^release-assets\.githubusercontent\.com refused access/);
  assert.doesNotMatch(message, /TOKEN|SIGNATURE|CREDENTIAL|\?/);
});

test('the releases list says when GitHub’s rate limit lifts', async () => {
  const state = world();
  state.api = 'rate-limited';
  await assert.rejects(listReleases(fetcher(state), 'octocat', 'heat-map', undefined), {
    message: 'GitHub is limiting requests from this network, so it did not answer for octocat/heat-map. Try again after 2026-11-10 15:00 UTC.',
  });
});

test('a download is refused when GitHub redirects it off GitHub', async () => {
  const state = world();
  state.direct = 'redirect-off-github';
  const pinned = await downloadPinnedAsset(fetcher(state), SOURCE, { tag: 'v1.0.0', sha256: sha256(state.bytes) });
  assert.match(pinned.kind === 'unavailable' ? pinned.reason : pinned.kind, /evil\.example, which is not GitHub/);
  const asset = { tag: 'v1.0.0', name: 'heat-map.zip', sizeBytes: 10, url: DIRECT_URL, sha256: undefined, repository: 'octocat/heat-map' };
  await assert.rejects(downloadReleaseAsset(fetcher(state), asset, undefined), { message: 'The download was sent to evil.example, which is not GitHub.' });
  assert.ok(!state.calls.some((call) => call.url.startsWith('https://evil.example/')));
});

test('a pinned download past APP_LIMITS.archiveBytesMax is refused while it streams', async () => {
  const chunk = new Uint8Array(1024 * 1024);
  const chunksMax = Math.ceil(APP_LIMITS.archiveBytesMax / chunk.byteLength) + 50;
  let pulls = 0;
  const endless = async (): Promise<Response> =>
    new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls += 1;
          if (pulls > chunksMax) {
            controller.close();
            return;
          }
          controller.enqueue(chunk);
        },
      }),
    );
  const pinned = await downloadPinnedAsset(endless, SOURCE, { tag: 'v1.0.0', sha256: '0'.repeat(64) });
  assert.match(pinned.kind === 'unavailable' ? pinned.reason : pinned.kind, /larger than/);
  assert.ok(pulls < chunksMax, `reading stopped at the bound (${pulls} of ${chunksMax} chunks)`);
});

test('a tag that is not one path segment uses the API instead of the download address', async () => {
  const state = world();
  const pinned = await downloadPinnedAsset(fetcher(state), SOURCE, { tag: 'release/v1', sha256: sha256(state.bytes) });
  assert.equal(pinned.kind, 'unavailable');
  assert.deepEqual(state.calls, []);
});

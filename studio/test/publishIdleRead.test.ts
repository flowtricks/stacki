// Goal: the Durable Object's idle check (PreviewContainer.onActivityExpired, publishIdleGuard.ts) reads the publish
// state with the container token and no person. That read must be answered with the state, not refused by the role
// gate, even when the project has a roles file: a refusal reads as "unknown" and keeps the container awake for up to
// ten more idle timeouts after every last use (reported in flowtricks/stacki#145).
// Method: serve the real integration from a real Vite server over a throwaway project with a roles file and
// STUDIO_CONTAINER_TOKEN set, as in a deployed Studio, send the guard's exact request, and check the answer. Then
// check that the token-only request still cannot publish (a write stays gated).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer as createNetServer } from 'node:net';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer, type Plugin } from 'vite';
import studio, { studioRuntime } from '../src/server/integration';
import { record } from '../src/shared/validation';

const TOKEN = 'test-container-token';
const ROLES = {
  version: 1,
  defaultRole: 'client',
  roles: [
    { id: 'admin', name: 'Admin', members: ['owner'] },
    { id: 'client', name: 'Client', members: [] },
  ],
};

async function freePort(): Promise<number> {
  const probe = createNetServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return address.port;
}

test('the idle check reads the publish state with the container token alone', async (context) => {
  const root = await mkdtemp(path.join(tmpdir(), 'studio-idle-read-'));
  await mkdir(path.join(root, '.stacki'), { recursive: true });
  await writeFile(path.join(root, '.stacki/roles.json'), JSON.stringify(ROLES));
  await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
  await mkdir(path.join(root, 'node_modules'));
  await mkdir(path.join(root, 'public'));
  const port = await freePort();
  const integration = studio({ root, assets: root, port });
  const setup: unknown = Reflect.get(integration.hooks, 'astro:config:setup');
  assert.ok(typeof setup === 'function');
  const plugins: unknown[] = [];
  await Reflect.apply(setup, integration.hooks, [
    {
      command: 'dev',
      config: { trailingSlash: 'ignore' },
      addMiddleware: () => {},
      injectRoute: () => {},
      addWatchFile: () => {},
      updateConfig: (update: { readonly vite: { readonly plugins: readonly unknown[] } }) => plugins.push(...update.vite.plugins),
    },
  ]);
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    server: { host: '127.0.0.1', port, strictPort: true },
    plugins: plugins as Plugin[],
  });
  process.env['STUDIO_CONTAINER_TOKEN'] = TOKEN;
  context.after(async () => {
    delete process.env['STUDIO_CONTAINER_TOKEN'];
    await studioRuntime(root).rooms.persist();
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  await server.listen();
  // The guard's request (worker.ts): `http://localhost/studio/api/publish` with the token and nothing else.
  const read = await fetch(`http://localhost:${port}/studio/api/publish`, { headers: { 'x-studio-token': TOKEN } });
  assert.equal(read.status, 200);
  assert.match(read.headers.get('content-type') ?? '', /application\/json/);
  assert.equal(record(await read.json())['kind'], 'idle');
  // The same request as a write has no person, so it is refused before anything is published.
  const write = await fetch(`http://localhost:${port}/studio/api/publish`, { method: 'POST', headers: { 'x-studio-token': TOKEN } });
  assert.notEqual(write.status, 200);
  assert.notEqual(write.status, 202);
  await write.body?.cancel();
});

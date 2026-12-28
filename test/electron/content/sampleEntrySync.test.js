// Goal: an entry read for the binding picker has the dev server load its content again at most once per change, however
// many collections and entries are asked about, because a sync runs every loader, the remote ones too. An entry that is
// there never causes one, a server without the sync route is taken at its word, a schema's refusal is the answer, and a
// sync that never reached the server is tried again.
// Method: main's real `content:sampleEntry` handler (test/helpers/mainHarness.ts) against a small HTTP server that
// stands in for the dev server's `/__avb/data` and `/__avb/refresh` routes and counts each.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

async function devServer(context, routes = {}) {
  const { mainHarness } = await import('../../helpers/mainHarness.ts');
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-sample-sync-'));
  const harness = mainHarness(userData);
  const world = { entries: {}, syncs: 0, afterSync: {}, syncError: undefined, refreshStatus: 200, dropSync: false, ...routes };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/__avb/refresh') {
      world.syncs += 1;
      if (world.dropSync) {
        request.socket.destroy();
        return;
      }
      Object.assign(world.entries, world.afterSync);
      response.statusCode = world.refreshStatus;
      response.end(JSON.stringify({ error: world.syncError }));
      return;
    }
    response.end(JSON.stringify({ entry: world.entries[url.searchParams.get('c')] }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(async () => {
    harness.dispose();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(userData, { recursive: true, force: true });
  });
  const devUrl = `http://127.0.0.1:${server.address().port}`;
  const ask = (name, changedAtMs) => harness.invoke('content:sampleEntry', { devUrl, name, changedAtMs });
  return { world, ask };
}

test('one change syncs once for every empty collection asked about, and the next change once more', async (context) => {
  const { world, ask } = await devServer(context, { afterSync: { news: { id: 'n' } } });
  const answers = await Promise.all(['news', 'team', 'faqs'].map((name) => ask(name, 100)));
  assert.equal(world.syncs, 1);
  assert.deepEqual(answers[0], { entry: { id: 'n' } }, 'each is asked again after the sync');
  await ask('team', 100);
  assert.equal(world.syncs, 1, 'a later question about the same change');
  await ask('team', 200);
  assert.equal(world.syncs, 2);
  await ask('team', 100);
  assert.equal(world.syncs, 2, 'an older change is covered by the newer sync');
});

test('an entry that is there, or a question about no change, never syncs', async (context) => {
  const { world, ask } = await devServer(context, { entries: { blog: { id: 'b' } } });
  assert.deepEqual(await ask('blog', 100), { entry: { id: 'b' } });
  await ask('news', undefined);
  assert.equal(world.syncs, 0);
});

test('a refused sync is the answer, once; a server without the route leaves the empty read', async (context) => {
  const refused = await devServer(context, { syncError: 'blog → first: title is required' });
  assert.deepEqual(await refused.ask('blog', 100), { entry: undefined, error: 'blog → first: title is required' });
  await refused.ask('blog', 100);
  assert.equal(refused.world.syncs, 1);
  const without = await devServer(context, { refreshStatus: 404 });
  const answer = await without.ask('blog', 100);
  assert.equal(answer.error, undefined);
  assert.equal(answer.entry ?? undefined, undefined);
});

test('a sync that never reached the server is tried again for the same change', async (context) => {
  const { world, ask } = await devServer(context, { dropSync: true, afterSync: { blog: { id: 'b' } } });
  const failed = await ask('blog', 100);
  assert.equal(typeof failed.error, 'string');
  world.dropSync = false;
  assert.deepEqual(await ask('blog', 100), { entry: { id: 'b' } });
});

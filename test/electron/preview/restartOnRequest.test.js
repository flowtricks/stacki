// Goal: the restart the app asks for (DevServers.restartOnRequest, shared/ipc/devServerControl.ts) does what its reply
// says. Asked, it stops the server and starts it again on the same address, telling the app before and after. Automatic,
// for a change the server started after, it does nothing and answers `current`. A port taken while the server was down
// is answered with the next free one. A server the user runs is `external`, none is `no-server`, a second restart while
// one runs is `busy`, and one that cannot start again is `failed` with `dev:exit` and the log, which shows the stopped
// screen. Stopping the server Stacki started ends it; nothing else is touched.
// Method: the real DevServers over a temporary CLI that serves HTTP (as in previewServerDeath.test.js); its `--port` is
// read from the arguments, so the address is real. Cleanup stops the server first, then removes its folder.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { DevServers } = require('#dist/electron/handlers/devServers.js');
const { setToolPathHome } = require('#dist/electron/lib/nodeTools.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');
setToolPathHome(os.homedir());

function fixture(context) {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-restart-request-')));
  const bin = path.join(directory, 'astro.mjs');
  fs.writeFileSync(
    bin,
    [
      'import {existsSync} from "node:fs";',
      'import {createServer} from "node:http";',
      'if (process.argv.includes("logs") || process.argv.includes("stop")) process.exit(0);',
      'if (existsSync("refuse-start")) { console.error("the config does not load"); process.exit(1); }',
      'const port = Number(process.argv[process.argv.indexOf("--port") + 1]);',
      'createServer((request, response) => response.end("ready")).listen(port, "127.0.0.1");',
    ].join('\n'),
  );
  const events = [];
  const servers = new DevServers({ send: (channel, payload) => events.push({ channel, payload }) });
  servers.installedBin = async () => bin;
  servers.writeMarkerConfig = () => undefined;
  const blockers = [];
  context.after(async () => {
    const child = servers.current()?.proc;
    try {
      await servers.pause();
    } catch (error) {
      child?.kill('SIGKILL');
      throw error;
    }
    for (const blocker of blockers) {
      blocker.close();
    }
    removeFolder(directory);
  });
  return { directory, events, servers, blockers };
}

const restarts = (events) => events.filter((event) => event.channel === 'dev:restart').map((event) => event.payload);

test('asked: stopped and started again at the same address, the app told before and after', async (context) => {
  const { directory, events, servers } = fixture(context);
  const { url } = await servers.start(directory, () => {});
  const before = servers.current().proc;
  const reply = await servers.restartOnRequest({ projectPath: directory, reason: 'asked' });
  assert.deepEqual(reply, { ok: true, value: { kind: 'restarted', url } });
  assert.notEqual(servers.current().proc, before, 'a new server');
  assert.ok(before.exitCode !== null || before.signalCode !== null, 'the old one ended');
  assert.deepEqual(restarts(events), [{ kind: 'begun' }, { kind: 'done', url }]);
  assert.equal(await (await fetch(url)).text(), 'ready');
});

test('automatic, for a change the server already started after: current, nothing restarted', async (context) => {
  const { directory, events, servers } = fixture(context);
  const changedAtMs = Date.now() - 60_000;
  await servers.start(directory, () => {});
  assert.deepEqual(await servers.restartOnRequest({ projectPath: directory, reason: 'auto', changedAtMs }), { ok: true, value: { kind: 'current' } });
  assert.deepEqual(restarts(events), []);
  const later = await servers.restartOnRequest({ projectPath: directory, reason: 'auto', changedAtMs: Date.now() + 1 });
  assert.equal(later.ok && later.value.kind, 'restarted', 'a change after the start restarts');
});

test('a port taken while the server was down: the restart answers on the next free one', async (context) => {
  const { directory, servers, blockers } = fixture(context);
  const { url } = await servers.start(directory, () => {});
  const port = Number(new URL(url).port);
  const pause = servers.pause.bind(servers);
  servers.pause = async () => {
    await pause();
    servers.pause = pause; // Once: the cleanup's own stop is an ordinary one.
    // Someone else's program takes the port in the moment between the stop and the start.
    const blocker = net.createServer();
    blockers.push(blocker);
    await new Promise((resolve, reject) => {
      blocker.once('error', reject);
      blocker.listen(port, '127.0.0.1', resolve);
    });
  };
  const reply = await servers.restartOnRequest({ projectPath: directory, reason: 'asked' });
  assert.equal(reply.ok, true);
  assert.equal(reply.value.kind, 'restarted');
  assert.notEqual(reply.value.url, url, 'another address');
  assert.ok(Number(new URL(reply.value.url).port) > port, 'the search went on from the old port');
  assert.equal(await (await fetch(reply.value.url)).text(), 'ready');
});

test('refusals: no server, someone else’s server, and a restart already running', async (context) => {
  const { directory, servers } = fixture(context);
  assert.deepEqual(await servers.restartOnRequest({ projectPath: directory, reason: 'asked' }), { ok: false, error: { kind: 'no-server' } });
  servers.server = { proc: undefined, external: true, url: 'http://127.0.0.1:9', projectPath: directory };
  assert.deepEqual(await servers.restartOnRequest({ projectPath: directory, reason: 'asked' }), { ok: false, error: { kind: 'external' } });
  servers.server = undefined;
  await servers.start(directory, () => {});
  const first = servers.restartOnRequest({ projectPath: directory, reason: 'asked' });
  assert.deepEqual(await servers.restartOnRequest({ projectPath: directory, reason: 'asked' }), { ok: false, error: { kind: 'busy' } });
  assert.equal((await first).ok, true);
  assert.deepEqual(await servers.restartOnRequest({ projectPath: path.join(directory, 'other'), reason: 'asked' }), {
    ok: false,
    error: { kind: 'no-server' },
  });
});

test('a server that cannot start again: failed, and the app hears dev:exit with the log', async (context) => {
  const { directory, events, servers } = fixture(context);
  await servers.start(directory, () => {});
  fs.writeFileSync(path.join(directory, 'refuse-start'), '');
  const reply = await servers.restartOnRequest({ projectPath: directory, reason: 'asked' });
  assert.deepEqual(reply, { ok: false, error: { kind: 'failed' } });
  const exit = events.find((event) => event.channel === 'dev:exit');
  assert.ok(exit, 'the stopped screen is told');
  assert.match(exit.payload.log, /did not restart/);
  assert.equal(servers.current(), undefined);
  fs.rmSync(path.join(directory, 'refuse-start'));
});

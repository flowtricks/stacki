// Goal: stopping the preview ends only what Stacki started (electron/preview/ownedProcesses.ts). A process Stacki did
// not spawn, here a decoy, is never signalled: asking to stop it is a programmer error that throws, and the decoy lives
// on. One Stacki did spawn stops gracefully when asked; one that ignores the request is ended after the grace, and so
// is the child it started (the whole group, nothing outside it). DevServers holding a server whose process is not in
// the registry leaves it running when the project closes.
// Method: real child processes. Each records its own pid, and liveness is read with signal 0 (which signals nothing).
// Every process the test starts is killed in cleanup whatever happened.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { claimOwnedProcess, ownsProcess, signalOwnedProcess, stopOwnedProcess, OWNED_PROCESS_LIMITS } = require('#dist/electron/preview/ownedProcesses.js');
const { DevServers } = require('#dist/electron/handlers/devServers.js');
const { waitFor } = require('../../helpers/waitFor.js');
const { jsLiteral } = require('../../helpers/codeLiteral.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const posix = process.platform !== 'win32';

function alive(processId) {
  try {
    process.kill(processId, 0);
    return true;
  } catch {
    return false;
  }
}

// A node process that sleeps; `ignoreTerm` makes it ignore SIGTERM; `child` makes it start one more that does too.
function start(context, { ignoreTerm = false, child = false } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-owned-'));
  const script = [
    ignoreTerm ? "process.on('SIGTERM', () => {});" : '',
    child
      ? `const c = require('node:child_process').spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { stdio: 'ignore' }); require('node:fs').writeFileSync(${jsLiteral(path.join(directory, 'child'))}, String(c.pid));`
      : '',
    'setInterval(() => {}, 1000);',
  ].join('\n');
  const proc = spawn(process.execPath, ['-e', script], { detached: posix, stdio: 'ignore' });
  context.after(() => {
    for (const processId of [proc.pid, childPid(directory)]) {
      if (processId !== undefined && alive(processId)) {
        process.kill(processId, 'SIGKILL');
      }
    }
    removeFolder(directory);
  });
  return { proc, directory };
}

function childPid(directory) {
  try {
    return Number(fs.readFileSync(path.join(directory, 'child'), 'utf8'));
  } catch {
    return undefined;
  }
}

test('a decoy Stacki did not start is never signalled: asking throws, and it lives on', async (context) => {
  const { proc: decoy } = start(context);
  await waitFor({ what: 'the decoy runs', read: () => alive(decoy.pid), until: Boolean });
  assert.equal(ownsProcess(decoy), false);
  assert.throws(() => signalOwnedProcess(decoy), /Assertion failed: Only a process Stacki started is stopped/);
  await assert.rejects(stopOwnedProcess(decoy), /Assertion failed: Only a process Stacki started is stopped/);
  // A process object that merely claims the decoy's id is not the one in the registry either.
  assert.throws(() => signalOwnedProcess({ ...decoy, pid: decoy.pid, once: () => undefined }), /Assertion failed/);
  assert.equal(alive(decoy.pid), true, 'the decoy is untouched');
});

test('DevServers closing a project leaves a server it does not own running', async (context) => {
  const { proc: decoy } = start(context);
  await waitFor({ what: 'the decoy runs', read: () => alive(decoy.pid), until: Boolean });
  const servers = new DevServers({ send: () => undefined });
  servers.server = { proc: decoy, url: 'http://127.0.0.1:1', projectPath: os.tmpdir(), bin: 'astro' };
  servers.stop();
  servers.server = { proc: decoy, url: 'http://127.0.0.1:1', projectPath: os.tmpdir(), bin: 'astro' };
  await servers.pause();
  assert.equal(alive(decoy.pid), true, 'nothing was sent to a process outside the registry');
});

test('a server of ours that ends when asked stops gracefully', async (context) => {
  const { proc } = start(context);
  claimOwnedProcess(proc);
  assert.equal(ownsProcess(proc), true);
  assert.equal(await stopOwnedProcess(proc), 'exited');
  assert.equal(ownsProcess(proc), false, 'an ended process leaves the registry');
});

test('one that ignores the request is ended after the grace, with the child it started', { skip: !posix && 'process groups are POSIX' }, async (context) => {
  const { proc, directory } = start(context, { ignoreTerm: true, child: true });
  claimOwnedProcess(proc);
  const child = await waitFor({ what: 'the child started', read: () => childPid(directory), until: (value) => value !== undefined });
  const startedMs = Date.now();
  assert.equal(await stopOwnedProcess(proc), 'killed');
  assert.ok(Date.now() - startedMs >= OWNED_PROCESS_LIMITS.graceMs - 100, 'it was given its grace first');
  await waitFor({ what: 'the group is gone', read: () => alive(child), until: (value) => value === false });
});

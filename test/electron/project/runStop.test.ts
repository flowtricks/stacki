// Goal: a cancelled or timed-out command settles only once the processes it started have ended. The caller puts the
// folder back next (a package change restores node_modules); on Windows a process `taskkill` is still ending keeps
// its working folder locked, which failed the 1.4.25 Windows risk job with EBUSY (Check run 47370249586), and a
// process still running could write over the restore on any platform.
// Method: the real command runner (starter.ts) runs Node with a script that starts a grandchild sharing its output,
// as a shell does with npm, writes both process ids to a file and hangs. The test cancels (or lets the time run
// out) and, the moment the run rejects, asks the system whether either process still runs (a zombie has ended).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { RUN_CANCELLED, runCreateCommand } from '#dist/electron/project/starter.js';
import { longTemporaryFolder } from '../../helpers/longTemporaryFolder.ts';
import { waitFor } from '../../helpers/waitFor.js';

// The parent starts a grandchild with the same output pipes, records both ids, and both wait forever.
const HANGING_TREE = `
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
fs.writeFileSync(process.argv[1], JSON.stringify([process.pid, grandchild.pid]));
setInterval(() => {}, 1000);
`;

// Whether the process still runs. On macOS and Linux an ended process stays a zombie until its parent collects its
// exit status, and signal 0 still reaches a zombie. The grandchild's parent is ended with it, so the system's init
// process collects it, later under load: the full gate saw it as alive although it had ended and closed every file.
// A zombie holds no folder and writes nothing, so it counts as ended. Windows has no zombies.
function alive(processId: number): boolean {
  try {
    process.kill(processId, 0);
  } catch (error: unknown) {
    assert.ok(error instanceof Error);
    assert.equal(Reflect.get(error, 'code'), 'ESRCH', String(error));
    return false;
  }
  if (process.platform === 'win32') {
    return true;
  }
  const state = spawnSync('ps', ['-o', 'stat=', '-p', String(processId)], { encoding: 'utf8' });
  assert.equal(state.error, undefined, String(state.error));
  const status = state.stdout.trim();
  if (status.length === 0) {
    return false; // Collected between the signal and `ps`.
  }
  return !status.startsWith('Z');
}

async function startedTree(idsFile: string): Promise<readonly number[]> {
  const text = await waitFor({
    what: 'the command and its grandchild to start',
    read: () => (fs.existsSync(idsFile) ? fs.readFileSync(idsFile, 'utf8') : ''),
    until: (value) => value.length > 0,
  });
  const ids: unknown = JSON.parse(text);
  assert.ok(Array.isArray(ids));
  const processIds = ids.filter((id): id is number => Number.isSafeInteger(id));
  assert.equal(processIds.length, 2, text);
  return processIds;
}

test('a cancel settles once the command and what it started have ended', async (context) => {
  const folder = longTemporaryFolder('stacki-run-stop-');
  context.after(() => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const idsFile = path.join(folder, 'ids.json');
  const controller = new AbortController();
  const running = runCreateCommand(process.execPath, ['-e', HANGING_TREE, idsFile], folder, undefined, { signal: controller.signal });
  const processIds = await startedTree(idsFile);
  assert.deepEqual(processIds.map(alive), [true, true], 'both run until the cancel');
  controller.abort();
  await assert.rejects(running, new Error(RUN_CANCELLED));
  assert.deepEqual(processIds.map(alive), [false, false], 'nothing of the run is left when the cancel settles');
});

test('a run past its time settles once the command and what it started have ended', async (context) => {
  const folder = longTemporaryFolder('stacki-run-stop-');
  context.after(() => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const idsFile = path.join(folder, 'ids.json');
  const running = runCreateCommand(process.execPath, ['-e', HANGING_TREE, idsFile], folder, undefined, { timeoutMs: 1500 });
  const processIds = await startedTree(idsFile);
  await assert.rejects(running, /was stopped/);
  assert.deepEqual(processIds.map(alive), [false, false], 'nothing of the run is left when the timeout settles');
});

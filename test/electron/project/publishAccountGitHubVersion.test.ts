// Goal: GitHub sign-in never starts `gh auth login` on a gh too old to add a second account, never trusts an unreadable
// version to mean "old", and never waits forever for a one-time code gh does not print.
// Method: a stand-in `gh` script is put first on PATH in a temporary folder, so the real gh and the real GitHub account
// are never touched. The real launcher runs it; every started process is recorded so a test can see which steps ran and
// that a stopped login is really gone. Waits use the mocked clock and the shared limits (ACCOUNT_CODE_WAIT_MS), never a pause.
import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import path from 'node:path';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { launchAccountSignIn, PublishingAccount, type LaunchStep } from '#dist/electron/project/publishAccount.js';
import { setToolPathHome } from '#dist/electron/lib/nodeTools.js';
import { ACCOUNT_CODE_WAIT_MS, ACCOUNT_VERSION_WAIT_MS } from '#dist/shared/ipc/publishAccount.js';

const root = process.cwd();
const first = '00000000-0000-4000-8000-000000000000';
const second = '11111111-1111-4111-8111-111111111111';
const skipped = process.platform === 'win32' ? 'the stand-in gh is a shell script' : false;

// What each mode of the stand-in does is chosen by files beside it, so one script serves every case.
const STAND_IN = `#!/bin/sh
dir="$(dirname "$0")"
if [ "$1" = "--version" ]; then
  if [ -f "$dir/version-hangs" ]; then exec sleep 600; fi
  cat "$dir/version.txt"
  exit "$(cat "$dir/version-exit" 2>/dev/null || echo 0)"
fi
if [ "$1" = "auth" ]; then
  if [ -f "$dir/login-code" ]; then echo "! First copy your one-time code: $(cat "$dir/login-code")" >&2; fi
  exec sleep 600
fi
exit 3
`;

interface Harness {
  readonly directory: string;
  readonly account: PublishingAccount;
  readonly children: ChildProcessWithoutNullStreams[];
  readonly steps: string[];
}

function harness(context: test.TestContext, options: { readonly version: string; readonly code?: string }): Harness {
  const directory = mkdtempSync(path.join(tmpdir(), 'stacki-gh-'));
  writeFileSync(path.join(directory, 'gh'), STAND_IN);
  chmodSync(path.join(directory, 'gh'), 0o755);
  writeFileSync(path.join(directory, 'version.txt'), options.version);
  if (options.code !== undefined) {
    writeFileSync(path.join(directory, 'login-code'), options.code);
  }
  const original = process.env['PATH'];
  // The stand-in comes first, so it wins over any gh on the machine; the tool path later only appends.
  process.env['PATH'] = `${directory}${path.delimiter}${original ?? ''}`;
  setToolPathHome(homedir());
  const children: ChildProcessWithoutNullStreams[] = [];
  const steps: string[] = [];
  const account = new PublishingAccount(
    (launchRoot, provider, step: LaunchStep) => {
      steps.push(step.kind);
      const child = launchAccountSignIn(launchRoot, provider, step);
      children.push(child);
      return child;
    },
    () => true,
  );
  context.after(() => {
    account.request(root, { action: 'cancel', id: first, provider: 'github' });
    account.request(root, { action: 'cancel', id: second, provider: 'github' });
    for (const child of children) {
      child.kill('SIGKILL');
    }
    if (original === undefined) {
      delete process.env['PATH'];
    } else {
      process.env['PATH'] = original;
    }
    rmSync(directory, { recursive: true, force: true });
  });
  return { directory, account, children, steps };
}

function processGone(pid: number | undefined): boolean {
  assert.equal(typeof pid, 'number');
  try {
    process.kill(pid ?? 0, 0);
    return false;
  } catch (error: unknown) {
    return error instanceof Error && 'code' in error && error.code === 'ESRCH';
  }
}

// Starts a sign-in and waits for the version process to end; the login, when there is one, has started by then.
async function startAndReadVersion(subject: Harness, id: string): Promise<void> {
  assert.equal(subject.account.request(root, { action: 'start', id, provider: 'github' }).kind, 'starting');
  const versionProcess = subject.children[subject.children.length - 1];
  assert.ok(versionProcess, 'the version process started');
  await once(versionProcess, 'close');
}

test('an old gh shows the update message and never starts the login', { skip: skipped }, async (context) => {
  const subject = harness(context, { version: 'gh version 2.39.1 (2023-12-13)\n', code: 'ABCD-1234' });
  await startAndReadVersion(subject, first);
  const state = subject.account.request(root, { action: 'status', id: first, provider: 'github' });
  assert.equal(state.kind, 'failed');
  assert.equal(state.kind === 'failed' ? state.messageRef?.key : undefined, 'publish.account.error.githubOutdated');
  assert.deepEqual(subject.steps, ['version']);
  assert.equal(subject.children.length, 1);
});

// Each unreadable answer is its own test, so each has its own PATH to restore.
for (const version of ['not a version at all\n', '']) {
  test(`a gh whose version cannot be read is let through (${JSON.stringify(version)})`, { skip: skipped }, async (context) => {
    const subject = harness(context, { version, code: 'ABCD-1234' });
    await startAndReadVersion(subject, first);
    assert.deepEqual(subject.steps, ['version', 'starting']);
    const login = subject.children[1];
    assert.ok(login, 'the login started');
    await once(login.stderr, 'data');
    assert.deepEqual(subject.account.request(root, { action: 'status', id: first, provider: 'github' }), { kind: 'waiting', code: 'ABCD-1234' });
  });
}

test('a gh whose version command fails is let through', { skip: skipped }, async (context) => {
  const subject = harness(context, { version: 'gh version 2.10.0\n', code: 'ABCD-1234' });
  writeFileSync(path.join(subject.directory, 'version-exit'), '1');
  await startAndReadVersion(subject, first);
  assert.deepEqual(subject.steps, ['version', 'starting']);
});

test('a hung version command is stopped and counts as unknown', { skip: skipped }, async (context) => {
  const subject = harness(context, { version: '', code: 'ABCD-1234' });
  writeFileSync(path.join(subject.directory, 'version-hangs'), '');
  context.mock.timers.enable({ apis: ['setTimeout'] });
  assert.equal(subject.account.request(root, { action: 'start', id: first, provider: 'github' }).kind, 'starting');
  const versionProcess = subject.children[0];
  assert.ok(versionProcess, 'the version process started');
  context.mock.timers.tick(ACCOUNT_VERSION_WAIT_MS);
  await once(versionProcess, 'close');
  assert.equal(processGone(versionProcess.pid), true);
  assert.deepEqual(subject.steps, ['version', 'starting']);
});

test('a current gh signs in as before', { skip: skipped }, async (context) => {
  const subject = harness(context, { version: 'gh version 2.97.0 (2026-07-31)\nhttps://github.com/cli/cli/releases/tag/v2.97.0\n', code: 'WXYZ-9876' });
  await startAndReadVersion(subject, first);
  assert.deepEqual(subject.steps, ['version', 'starting']);
  const login = subject.children[1];
  assert.ok(login, 'the login started');
  await once(login.stderr, 'data');
  assert.deepEqual(subject.account.request(root, { action: 'status', id: first, provider: 'github' }), { kind: 'waiting', code: 'WXYZ-9876' });
});

test('a login that prints no code is stopped, released and reported', { skip: skipped }, async (context) => {
  const subject = harness(context, { version: 'gh version 2.97.0\n' });
  context.mock.timers.enable({ apis: ['setTimeout'] });
  await startAndReadVersion(subject, first);
  const login = subject.children[1];
  assert.ok(login, 'the login started');
  assert.equal(subject.account.request(root, { action: 'status', id: first, provider: 'github' }).kind, 'starting');
  context.mock.timers.tick(ACCOUNT_CODE_WAIT_MS);
  await once(login, 'close');
  const state = subject.account.request(root, { action: 'status', id: first, provider: 'github' });
  assert.equal(state.kind, 'failed');
  assert.equal(state.kind === 'failed' ? state.messageRef?.key : undefined, 'publish.account.error.githubNoAnswer');
  assert.equal(processGone(login.pid), true, 'the stuck gh process is gone');
  // Released: a retry is not refused as "already in progress".
  assert.equal(subject.account.request(root, { action: 'start', id: second, provider: 'github' }).kind, 'starting');
});

test('a code that arrives in time keeps the login running past the wait', { skip: skipped }, async (context) => {
  const subject = harness(context, { version: 'gh version 2.97.0\n', code: 'ABCD-1234' });
  context.mock.timers.enable({ apis: ['setTimeout'] });
  await startAndReadVersion(subject, first);
  const login = subject.children[1];
  assert.ok(login, 'the login started');
  await once(login.stderr, 'data');
  assert.equal(subject.account.request(root, { action: 'status', id: first, provider: 'github' }).kind, 'waiting');
  context.mock.timers.tick(ACCOUNT_CODE_WAIT_MS);
  assert.equal(subject.account.request(root, { action: 'status', id: first, provider: 'github' }).kind, 'waiting');
  assert.equal(processGone(login.pid), false);
});

test('after the gh is updated, trying again re-checks the version and signs in', { skip: skipped }, async (context) => {
  const subject = harness(context, { version: 'gh version 2.30.0\n', code: 'ABCD-1234' });
  await startAndReadVersion(subject, first);
  assert.equal(subject.account.request(root, { action: 'status', id: first, provider: 'github' }).kind, 'failed');
  // The person updates gh outside Stacki, as the message says; the stand-in now reports a current version.
  writeFileSync(path.join(subject.directory, 'version.txt'), 'gh version 2.97.0\n');
  await startAndReadVersion(subject, second);
  assert.deepEqual(subject.steps, ['version', 'version', 'starting']);
  const login = subject.children[2];
  assert.ok(login, 'the login started');
  await once(login.stderr, 'data');
  assert.deepEqual(subject.account.request(root, { action: 'status', id: second, provider: 'github' }), { kind: 'waiting', code: 'ABCD-1234' });
});

test('cancelling during the version check never starts the login', { skip: skipped }, async (context) => {
  const subject = harness(context, { version: 'gh version 2.97.0\n', code: 'ABCD-1234' });
  subject.account.request(root, { action: 'start', id: first, provider: 'github' });
  const versionProcess = subject.children[0];
  assert.ok(versionProcess, 'the version process started');
  assert.equal(subject.account.request(root, { action: 'cancel', id: first, provider: 'github' }).kind, 'cancelled');
  await once(versionProcess, 'close');
  assert.deepEqual(subject.steps, ['version']);
});

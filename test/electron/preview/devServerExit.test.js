// Goal: the words a failed dev server start ends with (electron/preview/devServerExit.ts) say how the process ended,
// with which command, and whether the install on open failed, and never spell out a path inside the project.
// Method: the pure helpers over each kind of ending and install state, including the invalid ending Node never
// reports (neither a code nor a signal), whose assertion is pinned. The real start is in startupFailureReason.test.js.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const {
  describeDevServerEnding,
  describeInstallOnOpen,
  describeStartCommand,
  describeStartFailure,
  devServerEnding,
} = require('#dist/electron/preview/devServerExit.js');

test('an exit code or a signal is the ending; neither is a programmer error', () => {
  assert.deepEqual(devServerEnding(0, undefined), { kind: 'exited', code: 0 });
  assert.deepEqual(devServerEnding(1, 'SIGTERM'), { kind: 'exited', code: 1 }, 'the code wins, as Node reports one or the other');
  assert.deepEqual(devServerEnding(undefined, 'SIGKILL'), { kind: 'signalled', signal: 'SIGKILL' });
  assert.throws(() => devServerEnding(undefined, undefined), /Assertion failed: devServerEnding: a process with no exit code was ended by a signal/);
  assert.throws(() => devServerEnding(1.5, undefined), /Assertion failed: devServerEnding: an exit code is an integer/);
});

test('each ending is one sentence; SIGKILL names the usual cause', () => {
  assert.equal(describeDevServerEnding({ kind: 'exited', code: 1 }), 'The dev server process ended with exit code 1.');
  assert.match(
    describeDevServerEnding({ kind: 'signalled', signal: 'SIGKILL' }),
    /SIGKILL, from outside it\. On Linux this is most often the system running out of memory\./,
  );
  assert.equal(describeDevServerEnding({ kind: 'signalled', signal: 'SIGTERM' }), 'The dev server process was ended by SIGTERM.');
  assert.equal(
    describeDevServerEnding({ kind: 'spawn-failed', message: 'spawn node ENOENT' }),
    'The dev server process could not be started: spawn node ENOENT',
  );
});

test('paths inside the project are shown relative to either of its spellings; the command itself stays whole', () => {
  const project = path.resolve('/work/site');
  const linked = path.resolve('/private/work/site');
  const node = path.resolve('/usr/bin/node');
  const command = describeStartCommand([node, path.join(linked, 'node_modules', 'astro', 'astro.js'), 'dev', '--port', '4400'], [project, linked]);
  assert.equal(command, `${node} ${path.join('node_modules', 'astro', 'astro.js')} dev --port 4400`);
  const outside = path.resolve('/work/node_modules/astro/astro.js');
  assert.equal(describeStartCommand([node, outside], [project]), `${node} ${outside}`, 'a hoisted CLI outside the project stays whole');
  assert.equal(describeStartCommand([path.join(project, 'node_modules', '.bin', 'astro')], [project]), path.join(project, 'node_modules', '.bin', 'astro'));
  assert.throws(() => describeStartCommand([], [project]), /Assertion failed: describeStartCommand: a spawn has a command/);
  assert.throws(() => describeStartCommand([node], []), /Assertion failed: describeStartCommand: the project has a folder/);
});

test('only a failed install on open is named', () => {
  assert.equal(describeInstallOnOpen(undefined), undefined);
  assert.equal(describeInstallOnOpen({ kind: 'ready' }), undefined);
  assert.equal(describeInstallOnOpen({ kind: 'installing', manager: 'pnpm', need: 'missing' }), undefined);
  assert.equal(describeInstallOnOpen({ kind: 'installed', manager: 'pnpm' }), undefined);
  assert.equal(
    describeInstallOnOpen({ kind: 'failed', manager: 'pnpm', failure: 'offline', detail: 'ENOTFOUND registry.npmjs.org' }),
    'The dependency install that ran when the project opened failed (pnpm): ENOTFOUND registry.npmjs.org The preview started with the packages as they are.',
  );
  assert.match(describeInstallOnOpen({ kind: 'failed', manager: 'npm', failure: 'failed', detail: '' }), /failed \(npm\)\. The preview started/);
});

test('the closing section says what is known and always the command', () => {
  assert.equal(
    describeStartFailure({ ending: undefined, command: 'node astro.mjs dev', printedNothing: false, installOnOpen: undefined }),
    'Command: node astro.mjs dev',
  );
  assert.equal(
    describeStartFailure({
      ending: { kind: 'signalled', signal: 'SIGTERM' },
      command: 'node astro.mjs dev',
      printedNothing: true,
      installOnOpen: 'The install failed.',
    }),
    ['The dev server process was ended by SIGTERM.', 'It printed nothing before it ended.', 'The install failed.', 'Command: node astro.mjs dev'].join('\n'),
  );
});

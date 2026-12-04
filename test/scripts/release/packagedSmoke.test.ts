// Goal: the Candidate's macOS and Windows smoke tests (packagedSmoke.ts) obey the same IPC contract
// as the renderer, type the command each platform's own shell runs (zsh's printf, PowerShell's
// Write-Output with a carriage return), and only pass on the joined marker a working PTY prints,
// never on the echo of the typed command. The Linux names linuxSmoke.ts keeps stay the same. The probe is sent
// only to the app's own page, never to the about:blank a new window is listed as before it loads.
// Method: execute the real generated expression in a VM with a stand-in bridge that parses every
// payload with the app's own IPC parser; the terminal answers first with the echo only (which must
// not pass), then with the output.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { appPageSocket, packagedProbe, packagedRendererProbe, smokePlatform, smokeTerminalCommand, SMOKE_OK } from '#dist/scripts/release/packagedSmoke.js';
import { linuxSmokeRendererProbe } from '#dist/scripts/release/linuxSmoke.js';
import { parseIpcPayload } from '#dist/shared/ipc/ipcPayloads.js';

type TerminalListener = (event: { readonly id: string; readonly data: string }) => void;

async function runProbe(platform: 'darwin' | 'win32', bridgePlatform: string, answer: (command: string) => readonly string[]): Promise<{ readonly result: unknown; readonly closed: boolean }> {
  let receive: TerminalListener | undefined;
  let closed = false;
  const bridge = {
    platform: bridgePlatform,
    watchProject: (project: unknown) => {
      assert.equal(parseIpcPayload('watch:start', project), '/site');
      return { ok: true };
    },
    onTerminalData: (listener: TerminalListener) => {
      receive = listener;
      return () => undefined;
    },
    startTerminal: (input: unknown) => {
      const payload = parseIpcPayload('terminal:start', input);
      assert.equal(payload.cwd, '/site');
      return { ok: true };
    },
    terminalInput: (id: string, command: string) => {
      assert.equal(command, smokeTerminalCommand(platform));
      assert.ok(receive, 'The probe must subscribe before writing input');
      for (const data of answer(command)) {
        receive({ id, data });
      }
    },
    closeTerminal: (input: unknown) => {
      assert.equal(parseIpcPayload('terminal:close', input).id, 'package-smoke');
      closed = true;
    },
  };
  const probe = new Script(packagedRendererProbe('/site', packagedProbe(platform)));
  const result: unknown = await probe.runInNewContext(
    { window: { avb: bridge }, document: { querySelector: () => ({ children: ['ready'] }) }, setTimeout: (run: () => void) => run() },
    { timeout: 5000 },
  );
  return { result, closed };
}

test('each platform types a command its own shell runs, and the echo alone is not the marker', () => {
  assert.equal(smokeTerminalCommand('win32'), "Write-Output ('stacki-' + 'pty-ok')\r");
  assert.equal(smokeTerminalCommand('darwin'), "printf 'stacki-%s' 'pty-ok'\n");
  for (const platform of ['darwin', 'win32'] as const) {
    assert.doesNotMatch(smokeTerminalCommand(platform), /stacki-pty-ok/, `${platform}: the typed command never contains the joined marker`);
  }
  assert.equal(smokePlatform('win32'), 'win32');
  assert.throws(() => smokePlatform('freebsd'), /No package smoke test for freebsd/);
});

test('the macOS and Windows probes pass on the PTY output and close the terminal', async () => {
  for (const platform of ['darwin', 'win32'] as const) {
    const passed = await runProbe(platform, platform, (command) => [command, 'stacki-pty-ok']);
    assert.equal(passed.result, SMOKE_OK);
    assert.ok(passed.closed, `${platform}: the probe closes its terminal`);
  }
});

test('the probes fail on the wrong platform, and on the echo without output', async () => {
  await assert.rejects(runProbe('win32', 'darwin', () => ['stacki-pty-ok']), /win32 preload missing/);
  await assert.rejects(runProbe('darwin', 'darwin', (command) => [command]), /Native terminal produced no output/);
});

test('the Linux probe keeps its names', () => {
  const probe = linuxSmokeRendererProbe('/site');
  assert.match(probe, /"linux-smoke"/);
  assert.match(probe, /"stacki-linux-pty-ok"/);
  assert.match(probe, /"linux-package-ok"/);
});

test('the smoke waits for the app page, never the about:blank a new window is first listed as', () => {
  const blank = { type: 'page', url: 'about:blank', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/BLANK' };
  const app = { type: 'page', url: 'file:///C:/Stacki/resources/app.asar/dist/renderer/index.html', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/APP' };
  const worker = { type: 'service_worker', url: 'file:///worker.js', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/WORKER' };
  assert.equal(appPageSocket([blank]), undefined, 'still loading: the smoke asks again');
  assert.equal(appPageSocket([]), undefined);
  assert.equal(appPageSocket([worker, blank, app]), 'ws://127.0.0.1:9222/devtools/page/APP');
  assert.throws(() => appPageSocket({}), /targets as an array/);
  assert.throws(() => appPageSocket([{ type: 'page' }]), /names its URL/);
  assert.throws(() => appPageSocket([{ ...app, webSocketDebuggerUrl: 'ws://example.com/x' }]));
  assert.throws(() => appPageSocket(Array.from({ length: 21 }, () => blank)), /number of debug targets/);
});

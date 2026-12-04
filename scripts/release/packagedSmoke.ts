// Launch the shipped executable, not the development Electron, and prove it starts: its real
// renderer draws, the isolated preload answers with the right platform, project IPC works and the
// native terminal (node-pty) runs a command. candidate.yml runs it on the signed and notarized
// macOS app and on the installed Windows app; linuxSmoke.ts runs the same probe on the Linux
// packages. The tag needs the Candidate green, so a release can no longer ship an app that does not
// start on one of its platforms (owner decision for 1.4.25: the Candidate proves the build starts,
// the full suite runs locally).
//
//   node dist/scripts/release/packagedSmoke.js <executable>
//
// Why the marker is split in two: the terminal echoes the typed command, and only a working native
// PTY prints the two halves joined.
import assert = require('node:assert/strict');
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export const SMOKE_LIMITS = {
  socketAttemptsMax: 120,
  socketDelayMs: 250,
  evaluateTimeoutMs: 30_000,
  messageCharsMax: 100_000,
  targetsMax: 20,
  projectPathCharsMax: 4096,
  exitWaitMs: 5_000,
} as const satisfies Record<string, number>;

export type SmokePlatform = 'darwin' | 'linux' | 'win32';

export const SMOKE_TERMINAL_ID = 'package-smoke';
export const SMOKE_OK = 'package-ok';

function parseRecord(value: unknown): Record<string, unknown> {
  assert.equal(typeof value, 'object', 'Expected a protocol object');
  assert.ok(value, 'Expected a nonempty protocol object');
  return Object.fromEntries(Object.entries(value));
}

export function smokePlatform(platform: string): SmokePlatform {
  assert.ok(platform === 'darwin' || platform === 'linux' || platform === 'win32', `No package smoke test for ${platform}`);
  return platform;
}

/**
 * The line typed into the app's own shell: printf for zsh and bash, Write-Output for PowerShell
 * (electron/terminal/terminal.ts starts powershell.exe on Windows), which takes a carriage return.
 */
export function smokeTerminalCommand(platform: SmokePlatform): string {
  switch (platform) {
    case 'win32':
      return "Write-Output ('stacki-' + 'pty-ok')\r";
    case 'darwin':
    case 'linux':
      return "printf 'stacki-%s' 'pty-ok'\n";
    default: {
      const exhaustive: never = platform;
      return exhaustive;
    }
  }
}

export function smokeTerminalStart(project: string, id: string) {
  assert.ok(project.length > 0, 'Smoke project path is required');
  assert.ok(project.length <= SMOKE_LIMITS.projectPathCharsMax, 'Smoke project path exceeds limit');
  // The probe has no xterm layout. Supply a fixed, valid grid so the native
  // shell starts through the same measured-dimensions contract as the app.
  return { id, cwd: project, cols: 80, rows: 24 } as const;
}

export interface SmokeProbe {
  readonly platform: SmokePlatform;
  readonly terminalId: string;
  readonly command: string;
  // What the joined output must contain, and what the probe returns when everything passed.
  readonly marker: string;
  readonly result: string;
}

/** The renderer-side probe, as an expression the debugger evaluates in the packaged page. */
export function packagedRendererProbe(project: string, probe: SmokeProbe): string {
  const terminal = smokeTerminalStart(project, probe.terminalId);
  return `(async () => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (window.avb && document.querySelector('#root')?.children.length) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (window.avb?.platform !== ${JSON.stringify(probe.platform)}) throw new Error(${JSON.stringify(`${probe.platform} preload missing`)});
    if (!document.querySelector('#root')?.children.length) throw new Error('UI missing');
    if (typeof window.require !== 'undefined') throw new Error('Node exposed to renderer');
    const watched = await window.avb.watchProject(${JSON.stringify(project)});
    if (!watched.ok) throw new Error('Project IPC failed');
    let output = '';
    const unsubscribe = window.avb.onTerminalData(event => {
      if (event.id === ${JSON.stringify(probe.terminalId)}) output = (output + event.data).slice(-65536);
    });
    try {
      const started = await window.avb.startTerminal(${JSON.stringify(terminal)});
      if (!started.ok) throw new Error(JSON.stringify(started));
      window.avb.terminalInput(${JSON.stringify(probe.terminalId)}, ${JSON.stringify(probe.command)});
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (output.includes(${JSON.stringify(probe.marker)})) return ${JSON.stringify(probe.result)};
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw new Error('Native terminal produced no output: ' + output);
    } finally {
      unsubscribe();
      await window.avb.closeTerminal({ id: ${JSON.stringify(probe.terminalId)} });
    }
  })()`;
}

/**
 * The debugger address of the app's own page among DevTools' targets, or undefined while it has not loaded. Only a page
 * on file:// is the app (a packaged build loads dist/renderer/index.html with loadFile). Why: a new window is listed
 * first as about:blank, and an evaluation sent to it fails with "Inspected target navigated or closed" the moment the
 * app's page replaces it (the first Windows smoke, Candidate run 47370258233, lost that race in 0.7 s).
 */
export function appPageSocket(input: unknown): string | undefined {
  assert.ok(Array.isArray(input), 'DevTools lists its targets as an array');
  assert.ok(input.length <= SMOKE_LIMITS.targetsMax, 'Unexpected number of debug targets');
  for (const target of input) {
    const page = parseRecord(target);
    if (page['type'] === 'page') {
      const pageURL = page['url'];
      assert.ok(typeof pageURL === 'string', 'A page target names its URL');
      if (pageURL.startsWith('file:')) {
        const url = page['webSocketDebuggerUrl'];
        assert.ok(typeof url === 'string');
        assert.ok(url.startsWith('ws://127.0.0.1:9222/'));
        return url;
      }
    }
  }
  return undefined;
}

export async function rendererSocket(): Promise<string> {
  for (let attempt = 0; attempt < SMOKE_LIMITS.socketAttemptsMax; attempt += 1) {
    const response = await fetch('http://127.0.0.1:9222/json/list', {
      signal: AbortSignal.timeout(1000),
    }).catch(() => undefined);
    if (response?.ok) {
      const url = appPageSocket(await response.json());
      if (url !== undefined) {
        return url;
      }
    }
    await delay(SMOKE_LIMITS.socketDelayMs);
  }
  throw new Error('Packaged Stacki never opened its renderer');
}

export async function evaluateProbe(url: string, expression: string, expected: string): Promise<void> {
  const socket = new WebSocket(url);
  try {
    await new Promise<void>((resolveResult, reject) => {
      const timer = setTimeout(() => reject(new Error('Packaged renderer timed out')), SMOKE_LIMITS.evaluateTimeoutMs);
      socket.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('Cannot connect to packaged renderer'));
      });
      socket.addEventListener('open', () => {
        socket.send(
          JSON.stringify({
            id: 1,
            method: 'Runtime.evaluate',
            params: { expression, awaitPromise: true, returnByValue: true },
          }),
        );
      });
      socket.addEventListener('message', (event) => {
        try {
          const data: unknown = event.data;
          assert.ok(typeof data === 'string');
          assert.ok(data.length < SMOKE_LIMITS.messageCharsMax, 'Protocol response exceeds limit');
          const input: unknown = JSON.parse(data);
          const message = parseRecord(input);
          if (message['id'] !== 1) {
            return;
          }
          clearTimeout(timer);
          assert.equal(message['error'], undefined, JSON.stringify(message));
          const result = parseRecord(message['result']);
          assert.equal(result['exceptionDetails'], undefined, JSON.stringify(result));
          assert.equal(parseRecord(result['result'])['value'], expected);
          resolveResult();
        } catch (error: unknown) {
          clearTimeout(timer);
          reject(error);
        }
      });
    });
  } finally {
    socket.close();
  }
}

export interface LaunchOptions {
  readonly executable: string;
  readonly extraArguments: readonly string[];
  readonly environment: NodeJS.ProcessEnv;
  readonly probe: SmokeProbe;
}

/** Starts the packaged app with a fresh profile and a project folder, runs the probe, stops the app. */
export async function launchAndProbe(options: LaunchOptions): Promise<void> {
  // The native long path: Desktop opens projects by realpathSync.native, and Windows' temp folder is
  // an 8.3 short name on GitHub's runners (the 1.4.24 short-temp-path class).
  const directory = realpathSync.native(mkdtempSync(join(tmpdir(), 'stacki-package-smoke-')));
  const project = join(directory, 'project');
  mkdirSync(join(project, 'src'), { recursive: true });
  const environment: NodeJS.ProcessEnv = { ...options.environment };
  delete environment['ELECTRON_RUN_AS_NODE'];
  delete environment['VITE_DEV_SERVER_URL'];
  const child = spawn(
    resolve(options.executable),
    ['--remote-debugging-address=127.0.0.1', '--remote-debugging-port=9222', `--user-data-dir=${join(directory, 'profile')}`, ...options.extraArguments],
    { env: environment, stdio: 'inherit' },
  );
  // Observe exit before probing so an early crash cannot leave a dangling wait.
  const exited = new Promise<void>((resolveExit, reject) => {
    child.once('error', reject);
    child.once('exit', () => resolveExit());
  });
  try {
    await Promise.race([
      rendererSocket().then((url) => evaluateProbe(url, packagedRendererProbe(project, options.probe), options.probe.result)),
      exited.then(() => {
        throw new Error('Packaged Stacki exited before the smoke test');
      }),
    ]);
  } finally {
    child.kill();
    await Promise.race([
      exited,
      delay(SMOKE_LIMITS.exitWaitMs).then(() => {
        child.kill('SIGKILL');
      }),
    ]);
    // Windows may hold the profile for a moment after the app exits; a leftover temp folder is harmless.
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
}

export function packagedProbe(platform: SmokePlatform): SmokeProbe {
  return { platform, terminalId: SMOKE_TERMINAL_ID, command: smokeTerminalCommand(platform), marker: 'stacki-pty-ok', result: SMOKE_OK };
}

async function main(): Promise<void> {
  const platform = smokePlatform(process.platform);
  assert.notEqual(platform, 'linux', 'On Linux run linuxSmoke.js, which also checks the sandbox');
  const executable = process.argv[2];
  assert.ok(executable, 'Pass the packaged Stacki executable');
  await launchAndProbe({ executable, extraArguments: [], environment: process.env, probe: packagedProbe(platform) });
  console.log(`${platform} package: renderer, isolated preload, project IPC, and native PTY passed.`);
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}

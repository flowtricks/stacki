// Goal: a Claude Code installed with npm works in the AI panel on Windows (flowtricks/stacki#189: "Internal error",
// `spawn EINVAL`). The adapter is handed the program behind `claude.cmd`, never the shim; an older script install gets the
// Node it needs on the adapter's PATH; an install with nothing to start is said so in plain words, by the setup card
// and by the session, and never stands in the way of another copy that works.
// Methodology: findCli, AgentSetup and AgentHost from dist/ with the platform named `win32` and one in-memory Windows
// disk, so the cases run the same on every host. The stand-in adapter runs for real; what it is started with is recorded.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { test, type TestContext } from 'node:test';
import { longTemporaryFolder } from '../../../helpers/longTemporaryFolder.ts';
import { AgentHost } from '#dist/electron/handlers/ai/agentHost.js';
import { findCli } from '#dist/electron/handlers/ai/agentRegistry.js';
import { AgentSetup } from '#dist/electron/handlers/ai/agentSetup.js';
import { ChatStore } from '#dist/electron/handlers/ai/chatStore.js';
import type { CommandFileSystem } from '#dist/electron/handlers/ai/windowsCommand.js';
import { parseSetupState } from '#dist/shared/ipc/aiChat.js';

const FAKE_ADAPTER = path.resolve('test/fixtures/ai/fakeAdapter.mjs');
const NPM = 'C:\\Users\\Zoë Müller\\AppData\\Roaming\\npm';
const NODE = 'D:\\Node Tools';
const SHIM = `${NPM}\\claude.cmd`;
const PACKAGE = `${NPM}\\node_modules\\@anthropic-ai\\claude-code`;
const PROGRAM = `${PACKAGE}\\bin\\claude.exe`;
const SCRIPT = `${PACKAGE}\\cli.js`;
const NATIVE = 'C:\\Users\\Zoë Müller\\.local\\bin\\claude.exe';
const INCOMPLETE = 'Claude is installed, but part of it is missing. Install Claude again, then try again.';

/** A Windows disk holding exactly `files`. */
function disk(files: readonly string[]) {
  const holds = (file: string): boolean => files.includes(file);
  const commandFileSystem: CommandFileSystem = {
    fileExists: holds,
    readText: () => undefined,
    listDirectory: () => [],
    isProgram: (file) => holds(file) && file.endsWith('.exe'),
    realPath: (file) => file,
  };
  return { cliFileSystem: { resolveFile: (file: string) => (holds(file) ? file : undefined) }, commandFileSystem };
}

function windowsHost(context: TestContext, files: readonly string[], permit: 'allowed' | 'sign-in' = 'allowed') {
  const folder = longTemporaryFolder('stacki-claude-windows-');
  const root = path.join(folder, 'project');
  fs.mkdirSync(root);
  const store = new ChatStore(path.join(folder, 'ai'));
  store.trust(root);
  const started: Readonly<Record<string, string | undefined>>[] = [];
  const exits: Promise<unknown>[] = [];
  const host = new AgentHost({
    userData: folder,
    store,
    send: () => undefined,
    files: { read: () => undefined, write: () => undefined, create: () => undefined, trash: async () => undefined },
    snapshots: { snapshot: async () => undefined, changes: async () => [], blob: async () => undefined },
    environment: () => ({ Path: NPM, ProgramFiles: 'D:\\Programs' }),
    agentEnvironment: async () => ({ Path: NPM }),
    permit: async () => permit,
    now: () => 1_000,
    home: () => folder,
    version: 'test',
    platform: 'win32',
    ...disk(files),
    entryOf: () => FAKE_ADAPTER,
    spawnAdapter: (entry, cwd, environment) => {
      started.push(environment);
      const child = spawn(process.execPath, [entry], { cwd, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'pipe', 'pipe'] });
      exits.push(once(child, 'exit'));
      return child;
    },
  });
  context.after(async () => {
    host.stopAll();
    // Windows keeps a folder while a process works in it, so the stand-in ends before its project is removed.
    await Promise.all(exits);
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const send = () => {
    const record = store.create(root, 'claude', 'New chat', 1);
    assert.ok(record !== undefined);
    return host.prompt(root, record.id, 'hello', []);
  };
  return { host, root, started, send };
}

test('the adapter is handed the program behind claude.cmd, and its PATH is left alone', async (context) => {
  const { host, root, started, send } = windowsHost(context, [SHIM, PROGRAM]);
  assert.equal(host.availability('claude', root).state, 'ready');
  const reply = await send();
  assert.ok(reply.ok, reply.ok ? '' : reply.error.message);
  assert.equal(started[0]?.['CLAUDE_CODE_EXECUTABLE'], PROGRAM);
  assert.equal(started[0]?.['Path'], NPM);
});

test('an older script install: the adapter gets the script, and its Node on the one PATH there is', async (context) => {
  const nodeDirectory = 'D:\\Programs\\nodejs';
  const { started, send } = windowsHost(context, [SHIM, SCRIPT, `${nodeDirectory}\\node.exe`]);
  const reply = await send();
  assert.ok(reply.ok, reply.ok ? '' : reply.error.message);
  assert.equal(started[0]?.['CLAUDE_CODE_EXECUTABLE'], SCRIPT);
  assert.equal(started[0]?.['Path'], `${NPM};${nodeDirectory}`);
  assert.equal('PATH' in (started[0] ?? {}), false, 'a second spelling could win over the first');
});

test('with nothing to start, the message says what to do, nothing runs, and it is not taken for a sign-in', async (context) => {
  for (const files of [[SHIM], [SHIM, SCRIPT]]) {
    const { host, root, started, send } = windowsHost(context, files, 'sign-in');
    assert.equal(host.availability('claude', root).state, 'missing-cli');
    const reply = await send();
    assert.ok(!reply.ok);
    assert.equal(reply.error.code, 'missing-cli');
    assert.equal(reply.error.message, INCOMPLETE);
    assert.equal(reply.error.messageRef?.key, 'ai.error.cliIncomplete');
    assert.equal(started.length, 0);
  }
});

test('the setup card names the broken install without asking it anything; a working one is asked through its program', async () => {
  const commands: string[] = [];
  const setupOf = (files: readonly string[]) => {
    const { cliFileSystem, commandFileSystem } = disk(files);
    return new AgentSetup({
      environment: () => ({ Path: NODE }),
      openExternal: () => undefined,
      publish: () => undefined,
      log: () => undefined,
      platform: 'win32',
      home: 'C:\\Users\\Zoë Müller',
      cliFileSystem,
      fileSystem: commandFileSystem,
      statusRetryDelaysMs: [],
      spawnPipe: (command) => {
        commands.push(command.command);
        return {
          onData: () => undefined,
          onExit: (listener: (code: number) => void) => setImmediate(() => listener(0)),
          write: () => undefined,
          kill: () => undefined,
        };
      },
    });
  };
  const onPath = (files: readonly string[]) => files.map((file) => file.replace(NPM, NODE));
  const broken = await setupOf(onPath([SHIM])).act('claude', { kind: 'detect' });
  assert.ok(broken.step === 'failed');
  assert.equal(broken.during, 'start');
  assert.equal(broken.message, INCOMPLETE);
  assert.deepEqual(parseSetupState(broken), broken, 'the renderer accepts the new step');
  assert.deepEqual(commands, []);
  await setupOf(onPath([SHIM, PROGRAM])).act('claude', { kind: 'detect' });
  assert.deepEqual(commands, onPath([PROGRAM]));
});

test('a broken claude.cmd first on the PATH gives way to a working copy, and is the answer only when alone', () => {
  const find = (files: readonly string[]) => {
    const { cliFileSystem: fileSystem, commandFileSystem } = disk(files);
    return findCli('claude', { environment: { Path: `${NPM};${path.win32.dirname(NATIVE)}` }, platform: 'win32', fileSystem, commandFileSystem });
  };
  assert.equal(find([SHIM, NATIVE]), NATIVE);
  assert.equal(find([SHIM, PROGRAM, NATIVE]), SHIM, 'a working one keeps its place');
  assert.equal(find([SHIM]), SHIM);
  assert.equal(find([]), undefined);
});

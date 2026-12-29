// Goal: OpenCode (`opencode acp`, agentRegistry.ts `native`) runs in the panel the way Gemini and Antigravity do, and
// its setup ends in the same states as theirs without Stacki ever taking a provider's key.
// - Registry: the CLI is `opencode`, started with `acp`, given the project's MCP servers, and signed in in the
//   terminal (`signInPlace`), with no Stacki sign-out.
// - Host: the CLI found on PATH is the agent (ready with no install, no npm), started directly with `acp` and no
//   Electron variable; each session gets the project's `.mcp.json` servers that OpenCode takes (stdio and HTTP, with
//   `${NAME}` expanded) and not the SSE one or one whose secret has no value; its config options reach the composer
//   and a pick is sent with `session/set_config_option`; "authentication required" turns the agent to sign-in.
// - Setup: installed or not (no CLI on PATH is `missing`); the status is `opencode auth list --format json --standalone`: providers
//   read as ready (their names, never a credential), none as signed out, anything else as unchecked; the install runs
//   npm's `@opencode/cli` into ~/.local; "Sign in" starts no process (the person signs in in the terminal) and reads
//   the status again; sign-out runs nothing.
// - The status's private server (issue 177: the shared one stayed after Stacki closed): asked for at every check; one
//   check at a time, shared by chats opened in a row; its whole tree ends when the check times out or the app quits;
//   an OpenCode that refuses the flag, or fails otherwise, is "couldn't check", never signed out, and never asked again
//   without the flag, which would start the shared service.
// The private server's tests run a real process (fakeOpenCodeStatus.mjs) with a child of its own, on Windows too.
// The status reader is driven on its own with valid input, damaged input and input past its bounds.
// Methodology: AgentHost and AgentSetup from dist/, never the real OpenCode: the stand-in agent
// (test/fixtures/ai/fakeOpenCodeAgent.mjs) behind the `spawnNative` seam, an in-process fake CLI behind the setup's
// pipe and terminal seams, a temporary PATH holding a stand-in `opencode` file, and temporary project and data folders.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { waitFor } from '../../../helpers/waitFor.js';
import { AgentHost } from '#dist/electron/handlers/ai/agentHost.js';
import { agentLaunch, askModeOf, NATIVE_AGENTS } from '#dist/electron/handlers/ai/agentRegistry.js';
import { AGENT_SETUP, AgentSetup, readOpenCodeStatus, spawnPipeProcess, type SetupDeps, type StopReach } from '#dist/electron/handlers/ai/agentSetup.js';
import { ChatStore } from '#dist/electron/handlers/ai/chatStore.js';
import { SIGN_IN_SETTINGS } from '#dist/electron/lib/loginShellSettings.js';
import { parseAiEventsPush, type SetupState } from '#dist/shared/ipc/aiChat.js';
import { AGENT_IDS, AGENTS, agentLabel } from '#dist/shared/properties/ai/agentIds.js';
import type { ChatEvent, ChatId } from '#dist/shared/properties/ai/chatModel.js';
import type { McpServerConfig } from '#dist/shared/properties/mcpConfig.js';

const FAKE_OPENCODE = path.resolve('test/fixtures/ai/fakeOpenCodeAgent.mjs');
const FAKE_STATUS = path.resolve('test/fixtures/ai/fakeOpenCodeStatus.mjs');

function temporary(name: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `stacki-ai-opencode-${name}-`));
}

function standInCli(bin: string): void {
  fs.writeFileSync(path.join(bin, process.platform === 'win32' ? 'opencode.cmd' : 'opencode'), '#!/bin/sh\n', { mode: 0o755 });
}

/** Waits on the state the test reads (waitFor.js polls it, bounded), never a fixed pause. */
async function until(label: string, condition: () => boolean): Promise<void> {
  await waitFor({ what: label, read: condition, until: (held: boolean) => held });
}

// ---- Registry ----

test('OpenCode is a native agent: `opencode acp`, the project’s MCP servers, a sign-in in the terminal', () => {
  assert.ok(AGENT_IDS.includes('opencode'));
  assert.equal(agentLabel('opencode'), 'OpenCode');
  assert.equal(AGENTS.opencode.cli, 'opencode');
  assert.equal(AGENTS.opencode.signInCommand, 'opencode auth login');
  assert.equal(AGENTS.opencode.signInPlace, 'terminal', 'its own prompt asks for the provider and any key');
  assert.equal(AGENTS.opencode.signOut, 'none');
  assert.match(AGENTS.opencode.installURL, /^https:\/\/opencode\.ai\//);
  const launch = agentLaunch('opencode');
  assert.equal(launch.kind, 'native');
  assert.deepEqual(NATIVE_AGENTS.opencode.args, ['acp']);
  assert.equal(NATIVE_AGENTS.opencode.sessionMcpServers, true);
  assert.equal(askModeOf('opencode'), 'build', 'OpenCode’s own default agent');
  // Every other agent's card runs its sign-in in the panel; only a terminal sign-in has no route here.
  for (const agent of AGENT_IDS) {
    const terminal = AGENT_SETUP[agent].signIn.kind === 'own-terminal';
    assert.equal(terminal, AGENTS[agent].signInPlace === 'terminal', `${agent}: the card and the setup agree on where it signs in`);
  }
  assert.ok(SIGN_IN_SETTINGS.opencode.includes('ANTHROPIC_API_KEY'), 'a key set in the shell reaches OpenCode');
  assert.ok(!SIGN_IN_SETTINGS.claude.includes('ANTHROPIC_API_KEY'), 'and never Claude, which runs on a subscription');
});

// ---- Host ----

const SERVERS: readonly { readonly name: string; readonly config: McpServerConfig }[] = [
  { name: 'stacki', config: { transport: 'stdio', command: 'node', args: ['mcp.js'], env: [{ name: 'TOKEN', value: '${TOOL_TOKEN}' }] } },
  {
    name: 'remote',
    config: { transport: 'http', url: 'https://mcp.example.com/mcp', headers: [{ name: 'Authorization', value: 'Bearer ${REMOTE_KEY:-none}' }] },
  },
  { name: 'events', config: { transport: 'sse', url: 'https://mcp.example.com/sse', headers: [] } },
  { name: 'needs-secret', config: { transport: 'stdio', command: 'node', args: ['${MISSING_SECRET}'], env: [] } },
];

interface Started {
  readonly command: string;
  readonly args: readonly string[];
  readonly environment: Readonly<Record<string, string | undefined>>;
}

function openCodeHost(options: { readonly installed?: boolean } = {}) {
  const root = fs.realpathSync(temporary('project'));
  const userData = temporary('user');
  const bin = temporary('bin');
  const trace = path.join(userData, 'trace.jsonl');
  if (options.installed !== false) {
    standInCli(bin);
  }
  const store = new ChatStore(path.join(userData, 'ai'));
  store.trust(root);
  const pushes: ChatEvent[] = [];
  const started: Started[] = [];
  const npmCalls: string[] = [];
  const host = new AgentHost({
    userData,
    store,
    send: (channel: string, payload: unknown) => {
      if (channel === 'ai:events') {
        const push = parseAiEventsPush(payload);
        pushes.push(...push.events);
        host.acknowledge(push.chars);
      }
    },
    files: {
      read: (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined),
      write: (file: string, text: string) => fs.writeFileSync(file, text),
      create: (file: string, text: string) => fs.writeFileSync(file, text, { flag: 'wx' }),
      trash: async (file: string) => fs.rmSync(file),
    },
    snapshots: { snapshot: async () => undefined, changes: async () => [], blob: async () => undefined },
    environment: () => ({
      PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`,
      HOME: os.homedir(),
      ELECTRON_RUN_AS_NODE: '1',
      TOOL_TOKEN: 'secret-value',
      FAKE_OPENCODE_TRACE: trace,
    }),
    now: () => 1_000,
    home: () => userData,
    version: 'test',
    askBeforeTrust: () => true,
    npm: async (_directory: string, args: readonly string[]) => {
      npmCalls.push(args.join(' '));
    },
    projectMcpServers: () => SERVERS,
    spawnNative: (
      command: { readonly command: string; readonly args: readonly string[] },
      cwd: string,
      environment: Readonly<Record<string, string | undefined>>,
    ) => {
      started.push({ command: command.command, args: command.args, environment });
      return spawn(process.execPath, [FAKE_OPENCODE, ...command.args], { cwd, env: { ...environment }, stdio: ['pipe', 'pipe', 'pipe'] });
    },
  });
  const chat = (): ChatId => {
    const record = store.create(root, 'opencode', 'New chat', 1);
    assert.ok(record !== undefined);
    return record.id;
  };
  const traced = (): readonly { readonly method: string; readonly params: unknown }[] =>
    fs.existsSync(trace)
      ? fs
          .readFileSync(trace, 'utf8')
          .split('\n')
          .filter((line) => line !== '')
          .map((line): { readonly method: string; readonly params: unknown } => {
            const parsed: unknown = JSON.parse(line);
            assert.ok(typeof parsed === 'object' && parsed !== null);
            return { method: String(Reflect.get(parsed, 'method')), params: Reflect.get(parsed, 'params') };
          })
      : [];
  return { root, userData, host, chat, started, npmCalls, traced, events: (): readonly ChatEvent[] => pushes };
}

function ofKind<K extends ChatEvent['kind']>(events: readonly ChatEvent[], kind: K): Extract<ChatEvent, { readonly kind: K }>[] {
  return events.filter((event): event is Extract<ChatEvent, { readonly kind: K }> => event.kind === kind);
}

async function runTurn(setup: ReturnType<typeof openCodeHost>, chat: ChatId, text: string): Promise<string> {
  const ended = ofKind(setup.events(), 'turn-end').length;
  const turnStarted = await setup.host.prompt(setup.root, chat, text, []);
  assert.ok(turnStarted.ok, turnStarted.ok ? '' : turnStarted.error.message);
  await until('the end of the turn', () => ofKind(setup.events(), 'turn-end').length === ended + 1);
  const texts = ofKind(setup.events(), 'text');
  return texts
    .slice(texts.length - 2)
    .map((event) => event.text)
    .join('');
}

test('OpenCode is ready with its CLI alone, and missing without it; its install button installs no adapter', async (context) => {
  const setup = openCodeHost();
  context.after(() => setup.host.stopAll());
  const availability = setup.host.availability('opencode', setup.root);
  assert.equal(availability.state, 'ready');
  assert.ok(availability.state === 'ready');
  assert.equal(availability.adapterVersion, undefined, 'there is no adapter version to show');
  assert.ok((await setup.host.install('opencode', setup.root)).ok);
  assert.deepEqual(setup.npmCalls, [], 'no adapter is installed for a native agent');
  const missing = openCodeHost({ installed: false });
  context.after(() => missing.host.stopAll());
  assert.equal(missing.host.availability('opencode', missing.root).state, 'missing-cli');
});

test('OpenCode is started with `acp` and given the servers it takes, expanded, never the SSE one or a missing secret', async (context) => {
  const setup = openCodeHost();
  context.after(() => setup.host.stopAll());
  const reply = await runTurn(setup, setup.chat(), 'hello');
  const start = setup.started[0];
  assert.ok(start !== undefined);
  assert.equal(path.basename(start.command).replace(/\.cmd$/, ''), 'opencode', 'the CLI found on PATH is started');
  assert.deepEqual(start.args, ['acp']);
  assert.equal(start.environment['ELECTRON_RUN_AS_NODE'], undefined, 'the CLI is not told to run as Electron’s Node');
  assert.equal(start.environment['GEMINI_CLI_SYSTEM_DEFAULTS_PATH'], undefined, 'OpenCode reads AGENTS.md itself');
  // The stdio token is expanded (12 characters), the header takes its default; SSE and the missing secret are left out.
  assert.match(reply, /MCP servers: stacki\[stdio\]\(TOKEN=12\), remote\[http\]\(Authorization=11\)\./);
  const session = setup.traced().find((entry) => entry.method === 'session/new');
  assert.ok(session !== undefined);
  const sent = JSON.stringify(session.params);
  assert.doesNotMatch(sent, /\$\{/, 'no reference text reaches the agent');
  assert.doesNotMatch(sent, /needs-secret|"events"/);
  assert.equal(Reflect.get(Object(session.params), 'cwd'), setup.root, 'the session runs in the project');
  assert.equal(fs.readdirSync(setup.root).length, 0, 'nothing is written into the project: no instructions file, no copy of the servers');
});

test('OpenCode’s config options reach the composer, and a pick is sent with session/set_config_option', async (context) => {
  const setup = openCodeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  assert.match(await runTurn(setup, chat, 'hello'), /on anthropic\/claude-sonnet, default effort, build mode/);
  const options = ofKind(setup.events(), 'options').at(-1)?.options ?? [];
  assert.deepEqual(
    options.map((option) => option.id),
    ['model', 'effort', 'mode'],
  );
  assert.deepEqual(
    options.find((option) => option.id === 'mode')?.choices.map((choice) => choice.value),
    ['build', 'plan'],
  );
  for (const [option, value] of [
    ['model', 'openai/gpt-5'],
    ['effort', 'high'],
    ['mode', 'plan'],
  ] as const) {
    const set = await setup.host.setOption(setup.root, chat, option, value);
    assert.ok(set.ok, set.ok ? '' : set.error.message);
  }
  assert.equal(setup.traced().filter((entry) => entry.method === 'session/set_config_option').length, 3);
  assert.ok(!setup.traced().some((entry) => entry.method === 'session/set_model'), 'no session model call for an agent with config options');
  assert.match(await runTurn(setup, chat, 'again'), /on openai\/gpt-5, high effort, plan mode/);
  const refused = await setup.host.setOption(setup.root, chat, 'model', 'not-a-model');
  assert.ok(!refused.ok, 'a model the agent does not offer is refused');
});

test('“authentication required” from OpenCode turns it to sign-in until it signs in again', async (context) => {
  const setup = openCodeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  assert.ok((await setup.host.prompt(setup.root, chat, 'please sign in', [])).ok);
  await until('the sign-in end', () => ofKind(setup.events(), 'turn-end').length > 0);
  assert.equal(ofKind(setup.events(), 'turn-end')[0]?.stop, 'sign-in');
  assert.equal(setup.host.availability('opencode', setup.root).state, 'sign-in');
  setup.host.noteSignedIn('opencode');
  assert.equal(setup.host.availability('opencode', setup.root).state, 'ready');
});

// ---- Setup ----

interface FakeProcess {
  readonly command: string;
  readonly args: readonly string[];
  readonly kind: 'pipe' | 'terminal';
}

function openCodeSetup(options: { readonly installed?: boolean; readonly status?: { readonly stdout: string; readonly exitCode: number } } = {}) {
  const bin = temporary('setup-bin');
  if (options.installed !== false) {
    standInCli(bin);
  }
  const started: FakeProcess[] = [];
  const states: SetupState[] = [];
  let status = options.status ?? { stdout: '[]\n', exitCode: 0 };
  const make = (kind: 'pipe' | 'terminal') => (command: { command: string; args: readonly string[] }) => {
    let data: (text: string, stream?: 'stdout' | 'stderr') => void = () => undefined;
    let done: (code: number) => void = () => undefined;
    started.push({ command: command.command, args: command.args, kind });
    // Only `auth list` answers: an install or any other command the test did not expect ends unsuccessfully.
    const listing = command.args.includes('auth') && command.args.includes('list');
    setImmediate(() => {
      if (listing) {
        data(status.stdout, 'stdout');
      }
      done(listing ? status.exitCode : 0);
    });
    return {
      onData: (listener: (text: string, stream?: 'stdout' | 'stderr') => void) => {
        data = listener;
      },
      onExit: (listener: (code: number) => void) => {
        done = listener;
      },
      write: () => undefined,
      kill: () => undefined,
    };
  };
  const setup = new AgentSetup({
    environment: () => ({ PATH: bin }),
    openExternal: () => assert.fail('an OpenCode sign-in opens no page'),
    publish: (state: SetupState) => states.push(state),
    log: () => undefined,
    spawnPipe: make('pipe'),
    spawnTerminal: async (command: { command: string; args: readonly string[] }) => make('terminal')(command),
    clientVersion: 'test',
    home: temporary('setup-home'),
    platform: 'darwin',
    cliPlatform: process.platform,
    statusRetryDelaysMs: [],
  });
  return {
    setup,
    started,
    states,
    answer: (next: { readonly stdout: string; readonly exitCode: number }) => {
      status = next;
    },
  };
}

const LISTED = JSON.stringify([
  { id: 'anthropic', name: 'Anthropic', connections: [{ type: 'credential', id: 'c1', label: 'Work' }] },
  { id: 'openrouter', name: 'OpenRouter', connections: [{ type: 'environment', name: 'OPENROUTER_API_KEY' }] },
]);

test('OpenCode reads missing with no CLI, and ready with no provider (its free models) or with the providers it holds', async () => {
  const missing = openCodeSetup({ installed: false });
  assert.deepEqual(await missing.setup.act('opencode', { kind: 'detect' }), { agent: 'opencode', step: 'missing' });
  assert.equal(missing.started.length, 0, 'nothing runs without the CLI');
  const fake = openCodeSetup();
  assert.deepEqual(
    await fake.setup.act('opencode', { kind: 'detect' }),
    { agent: 'opencode', step: 'ready', account: { name: undefined, plan: undefined, email: undefined, source: 'account' } },
    'no provider is ready: OpenCode’s free models need none',
  );
  assert.deepEqual(fake.started[0]?.args, ['auth', 'list', '--format', 'json', '--standalone'], 'a private server, never the shared service');
  assert.equal(fake.started[0]?.kind, 'pipe', 'the status is read from a pipe, not a terminal');
  fake.answer({ stdout: `${LISTED}\n`, exitCode: 0 });
  assert.deepEqual(await fake.setup.act('opencode', { kind: 'detect' }), {
    agent: 'opencode',
    step: 'ready',
    account: { name: 'Anthropic, OpenRouter', plan: undefined, email: undefined, source: 'account' },
  });
  fake.answer({ stdout: 'Anthropic   Work   stored\n', exitCode: 0 });
  assert.equal((await fake.setup.act('opencode', { kind: 'detect' })).step, 'unchecked', 'an older OpenCode’s table says nothing');
});

test('OpenCode’s Sign in starts no process and reads the status again; sign-out runs nothing; install is npm’s @opencode/cli', async () => {
  const fake = openCodeSetup();
  assert.equal((await fake.setup.act('opencode', { kind: 'detect' })).step, 'ready');
  // The person signs in in the terminal, outside the panel's sight; then "Check again".
  fake.answer({ stdout: `${LISTED}\n`, exitCode: 0 });
  const checked = await fake.setup.act('opencode', { kind: 'signIn' });
  assert.equal(checked.step, 'ready');
  assert.ok(!fake.started.some((process) => process.kind === 'terminal'), 'no hidden terminal runs `opencode auth login`');
  assert.ok(
    fake.started.every((process) => process.args.join(' ') === 'auth list --format json --standalone'),
    'only the status is ever run',
  );
  const before = fake.started.length;
  assert.equal((await fake.setup.act('opencode', { kind: 'signOut' })).step, 'ready', 'sign-out is answered with what stands');
  assert.equal(fake.started.length, before, 'sign-out runs nothing');
  assert.deepEqual(AGENT_SETUP.opencode.install('/home/designer', 'darwin'), {
    command: 'npm',
    args: ['install', '--global', '--prefix', path.join('/home/designer', '.local'), '@opencode/cli'],
  });
  assert.deepEqual(AGENT_SETUP.opencode.install('C:\\Users\\designer', 'win32'), { command: 'npm.cmd', args: ['install', '--global', '@opencode/cli'] });
});

// ---- The status's private server ----

/** The setup with real processes: each `opencode` it starts is fakeOpenCodeStatus.mjs in `mode`, whose child stands for the server. */
function serverSetup(context: { after: (run: () => void) => void }, mode: 'hang' | 'old' | 'fail', extra: Pick<SetupDeps, 'statusTimeoutMs'> = {}) {
  const bin = temporary('server-bin');
  const trace = path.join(bin, 'trace.jsonl');
  standInCli(bin);
  const runs = (): readonly { readonly args: unknown; readonly server: number | undefined }[] =>
    fs.existsSync(trace)
      ? fs
          .readFileSync(trace, 'utf8')
          .split('\n')
          .filter((line) => line !== '')
          .map((line) => {
            const run: unknown = JSON.parse(line);
            const server: unknown = Reflect.get(Object(run), 'server');
            const args: unknown = Reflect.get(Object(run), 'args');
            return { args, server: typeof server === 'number' ? server : undefined };
          })
      : [];
  const setup = new AgentSetup({
    environment: () => ({ ...process.env, PATH: bin, FAKE_OPENCODE_TRACE: trace, FAKE_OPENCODE_MODE: mode }),
    openExternal: () => assert.fail('a status check opens no page'),
    publish: () => undefined,
    log: () => undefined,
    spawnPipe: (command: { readonly args: readonly string[] }, environment: Readonly<Record<string, string | undefined>>, reach: StopReach) =>
      spawnPipeProcess({ command: process.execPath, args: [FAKE_STATUS, ...command.args] }, environment, undefined, reach),
    platform: 'darwin',
    cliPlatform: process.platform,
    statusRetryDelaysMs: [],
    ...extra,
  });
  context.after(() => {
    setup.stopAll();
    for (const { server } of runs()) {
      if (server !== undefined && isRunning(server)) {
        process.kill(server); // Only a failed test leaves one.
      }
    }
    fs.rmSync(bin, { recursive: true, force: true, maxRetries: 10 });
  });
  return { setup, runs };
}

function isRunning(processId: number): boolean {
  try {
    process.kill(processId, 0);
    return true;
  } catch {
    return false;
  }
}

test('A status check that times out ends its private server too, and is not a sign-out', async (context) => {
  // Long enough for the stand-in to start its child on a busy machine; the check is over when it answers.
  const { setup, runs } = serverSetup(context, 'hang', { statusTimeoutMs: 5_000 });
  assert.equal((await setup.act('opencode', { kind: 'detect' })).step, 'unchecked');
  const server = runs()[0]?.server;
  assert.ok(server !== undefined, 'the server ran');
  await until('the end of the server', () => !isRunning(server));
});

test('Quitting during a status check ends its private server, and starts nothing more', async (context) => {
  const { setup, runs } = serverSetup(context, 'hang');
  const checking = setup.act('opencode', { kind: 'detect' });
  await until('the start of the server', () => runs().length === 1);
  const server = runs()[0]?.server;
  assert.ok(server !== undefined);
  assert.ok(isRunning(server), 'the server runs while the check does');
  const waiting = setup.act('opencode', { kind: 'signIn' });
  setup.stopAll();
  await until('the end of the server', () => !isRunning(server));
  await Promise.all([checking, waiting]);
  assert.equal(runs().length, 1, 'the check that waited for its turn never starts');
});

test('An OpenCode that refuses the flag, and one that fails otherwise, are “couldn’t check”: asked once, never without the flag', async (context) => {
  for (const mode of ['old', 'fail'] as const) {
    const { setup, runs } = serverSetup(context, mode);
    assert.equal((await setup.act('opencode', { kind: 'detect' })).step, 'unchecked', mode);
    assert.deepEqual(
      runs().map((run) => run.args),
      [['auth', 'list', '--format', 'json', '--standalone']],
      mode,
    );
  }
});

test('Chats opened in a row share one status server; “Check again” asks anew, after it has ended', async () => {
  const bin = temporary('shared-bin');
  standInCli(bin);
  const ends: ((exitCode: number) => void)[] = [];
  const setup = new AgentSetup({
    environment: () => ({ PATH: bin }),
    openExternal: () => assert.fail('a status check opens no page'),
    publish: () => undefined,
    log: () => undefined,
    spawnPipe: () => {
      let data: (text: string) => void = () => undefined;
      return {
        onData: (listener: (text: string) => void) => {
          data = listener;
        },
        onExit: (listener: (exitCode: number) => void) => {
          ends.push((exitCode) => {
            data(LISTED);
            listener(exitCode);
          });
        },
        write: () => undefined,
        kill: () => undefined,
      };
    },
    platform: 'darwin',
    cliPlatform: process.platform,
    statusRetryDelaysMs: [],
  });
  const first = setup.act('opencode', { kind: 'detect' });
  await until('the first check', () => ends.length === 1);
  const second = setup.act('opencode', { kind: 'detect' });
  const pressed = [setup.act('opencode', { kind: 'signIn' }), setup.act('opencode', { kind: 'signIn' })];
  // The first check's end is what lets the pressed one start: before it, no second server.
  assert.equal(ends.length, 1);
  ends[0]?.(0);
  await until('the check the press asked for', () => ends.length === 2);
  ends[1]?.(0);
  const states = await Promise.all([first, second, ...pressed]);
  assert.deepEqual(
    states.map((state) => state.step),
    ['ready', 'ready', 'ready', 'ready'],
  );
  assert.equal(ends.length, 2, 'two presses and two chats took two servers, one after the other');
  setup.stopAll();
});

test('readOpenCodeStatus: names and kinds only, bounded; damaged output says nothing', () => {
  const read = (stdout: string, exitCode = 0) => readOpenCodeStatus({ stdout, stderr: '', exitCode });
  assert.deepEqual(
    read('[]'),
    { kind: 'signed-in', account: { name: undefined, plan: undefined, email: undefined, source: 'account' } },
    'free models need no provider',
  );
  assert.deepEqual(read(JSON.stringify([{ id: 'openai', name: 'OpenAI', connections: [{ type: 'environment', name: 'OPENAI_API_KEY' }] }])), {
    kind: 'signed-in',
    account: { name: 'OpenAI', plan: undefined, email: undefined, source: 'api-key' },
  });
  // Past the bound: four providers show three names; a name past its length is left out, never cut.
  const many = ['A', 'B', 'C', 'D'].map((name) => ({ id: name, name, connections: [{ type: 'credential' }] }));
  const shown = read(JSON.stringify(many));
  assert.ok(shown.kind === 'signed-in');
  assert.equal(shown.account.name, 'A, B, C');
  const long = read(JSON.stringify([{ id: 'x', name: 'x'.repeat(65), connections: [{ type: 'credential' }] }]));
  assert.ok(long.kind === 'signed-in');
  assert.equal(long.account.name, undefined);
  // Damaged: not JSON, not a list, entries without a name or connections, a failed run.
  assert.deepEqual(read('No authenticated integrations\n'), { kind: 'unreadable' });
  assert.deepEqual(read('{"providers":[]}'), { kind: 'unreadable' });
  assert.deepEqual(
    read(
      JSON.stringify([
        { id: 'a', connections: [{ type: 'credential' }] },
        { id: 'b', name: 'B', connections: [] },
      ]),
    ),
    { kind: 'unreadable' },
  );
  assert.deepEqual(read('[]', 1), { kind: 'unreadable' }, 'a failed run is not a sign-out');
  // Nothing a credential could hold crosses: the account has no field for it.
  const account = read(LISTED);
  assert.ok(account.kind === 'signed-in');
  assert.doesNotMatch(JSON.stringify(account), /Work|c1|OPENROUTER_API_KEY/);
});

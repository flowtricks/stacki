// Goal: an agent whose own CLI speaks ACP (Gemini, Antigravity; agentRegistry.ts `native`) runs in the panel the way
// Claude and Codex do, without an adapter. The CLI found on PATH is the agent: it is ready without an install, the
// install button does nothing (no npm), it is started directly with its ACP argument and no Electron variable, each
// session is given the project's `.mcp.json` servers with their `${NAME}` references expanded (a server whose secret
// has no value is left out, never sent with the reference's text), Gemini is pointed at AGENTS.md by a defaults
// file Stacki keeps in its own folder, its session models become the composer's model option and a pick is sent
// with `session/set_model`, and "authentication required" turns the agent's availability to sign-in.
// Negative space: no CLI on PATH is `missing-cli`, an unknown model is refused, Antigravity is given no servers.
// Methodology: AgentHost from dist/ with the stand-in Gemini agent (test/fixtures/ai/fakeGeminiAgent.mjs) behind the
// `spawnNative` seam, a temporary PATH holding stand-in `gemini` and `agy` files, and temporary project and data folders.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { waitFor } from '../../../helpers/waitFor.js';
import { AgentHost } from '#dist/electron/handlers/ai/agentHost.js';
import { geminiDefaultsPath, geminiDefaultsText } from '#dist/electron/handlers/ai/agentInstructions.js';
import { ChatStore } from '#dist/electron/handlers/ai/chatStore.js';
import { parseAiEventsPush } from '#dist/shared/ipc/aiChat.js';
import type { AgentId } from '#dist/shared/properties/ai/agentIds.js';
import type { ChatEvent, ChatId } from '#dist/shared/properties/ai/chatModel.js';
import type { McpServerConfig } from '#dist/shared/properties/mcpConfig.js';

const FAKE_GEMINI = path.resolve('test/fixtures/ai/fakeGeminiAgent.mjs');

function temporary(name: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `stacki-ai-native-${name}-`));
}

const plainFiles = {
  read: (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined),
  write: (file: string, text: string) => fs.writeFileSync(file, text),
  create: (file: string, text: string) => fs.writeFileSync(file, text, { flag: 'wx' }),
  trash: async (file: string) => fs.rmSync(file),
};

const noSnapshots = { snapshot: async () => undefined, changes: async () => [], blob: async () => undefined };

const SERVERS: readonly { readonly name: string; readonly config: McpServerConfig }[] = [
  { name: 'local-tool', config: { transport: 'stdio', command: 'node', args: ['tool.js'], env: [{ name: 'TOKEN', value: '${TOOL_TOKEN}' }] } },
  {
    name: 'remote',
    config: { transport: 'http', url: 'https://mcp.example.com/mcp', headers: [{ name: 'Authorization', value: 'Bearer ${REMOTE_KEY:-none}' }] },
  },
  { name: 'needs-secret', config: { transport: 'stdio', command: 'node', args: ['${MISSING_SECRET}'], env: [] } },
];

interface Started {
  readonly command: string;
  readonly args: readonly string[];
  readonly environment: Readonly<Record<string, string | undefined>>;
}

function nativeHost(options: { readonly clis?: readonly string[]; readonly agentEnvironment?: Record<string, string> } = {}) {
  const root = fs.realpathSync(temporary('project'));
  const userData = temporary('user');
  const bin = temporary('bin');
  const trace = path.join(userData, 'trace.jsonl');
  for (const cli of options.clis ?? ['gemini', 'agy']) {
    fs.writeFileSync(path.join(bin, process.platform === 'win32' ? `${cli}.cmd` : cli), '#!/bin/sh\n', { mode: 0o755 });
  }
  const store = new ChatStore(path.join(userData, 'ai'));
  store.trust(root);
  const pushes: ChatEvent[] = [];
  const started: Started[] = [];
  const statuses: unknown[] = [];
  const npmCalls: string[] = [];
  const host = new AgentHost({
    userData,
    store,
    send: (channel: string, payload: unknown) => {
      if (channel === 'ai:events') {
        const push = parseAiEventsPush(payload);
        pushes.push(...push.events);
        host.acknowledge(push.chars);
      } else if (channel === 'ai:agentStatus') {
        statuses.push(payload);
      }
    },
    files: plainFiles,
    snapshots: noSnapshots,
    environment: () => ({
      PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`,
      HOME: os.homedir(),
      ELECTRON_RUN_AS_NODE: '1',
      TOOL_TOKEN: 'secret-value',
      FAKE_GEMINI_TRACE: trace,
      ...options.agentEnvironment,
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
      // The stand-in runs under this Node; the environment is the one Stacki built for the CLI.
      return spawn(process.execPath, [FAKE_GEMINI, ...command.args], { cwd, env: { ...environment }, stdio: ['pipe', 'pipe', 'pipe'] });
    },
  });
  const chat = (agent: AgentId): ChatId => {
    const record = store.create(root, agent, 'New chat', 1);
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
            const method: unknown = Reflect.get(parsed, 'method');
            assert.equal(typeof method, 'string');
            return { method: String(method), params: Reflect.get(parsed, 'params') };
          })
      : [];
  return { root, userData, bin, host, chat, started, statuses, npmCalls, traced, events: (): readonly ChatEvent[] => pushes };
}

function ofKind<K extends ChatEvent['kind']>(events: readonly ChatEvent[], kind: K): Extract<ChatEvent, { readonly kind: K }>[] {
  return events.filter((event): event is Extract<ChatEvent, { readonly kind: K }> => event.kind === kind);
}

/** Waits on the state the test reads (waitFor.js polls it, bounded), never a fixed pause. */
async function until(label: string, condition: () => boolean): Promise<void> {
  await waitFor({ what: label, read: condition, until: (held: boolean) => held });
}

async function runTurn(setup: ReturnType<typeof nativeHost>, chat: ChatId, text: string): Promise<string> {
  const ended = ofKind(setup.events(), 'turn-end').length;
  const started = await setup.host.prompt(setup.root, chat, text, []);
  assert.ok(started.ok, started.ok ? '' : started.error.message);
  await until('the end of the turn', () => ofKind(setup.events(), 'turn-end').length === ended + 1);
  return ofKind(setup.events(), 'text')
    .map((event) => event.text)
    .join('');
}

test('a native agent is ready without an adapter, and its install button installs nothing', async (context) => {
  const setup = nativeHost();
  context.after(() => setup.host.stopAll());
  for (const agent of ['gemini', 'antigravity'] as const) {
    const availability = setup.host.availability(agent, setup.root);
    assert.equal(availability.state, 'ready', `${agent} needs only its CLI`);
    assert.ok(availability.state === 'ready');
    assert.equal(availability.adapterVersion, undefined, 'there is no adapter version to show');
    const installed = await setup.host.install(agent, setup.root);
    assert.ok(installed.ok);
  }
  assert.deepEqual(setup.npmCalls, [], 'no npm install runs for a native agent');
  const missing = nativeHost({ clis: [] });
  context.after(() => missing.host.stopAll());
  assert.equal(missing.host.availability('gemini', missing.root).state, 'missing-cli');
  assert.equal(missing.host.availability('antigravity', missing.root).state, 'missing-cli');
});

test('Gemini is started directly, given the project’s servers expanded, and pointed at AGENTS.md', async (context) => {
  const setup = nativeHost();
  context.after(() => setup.host.stopAll());
  const reply = await runTurn(setup, setup.chat('gemini'), 'hello');
  const start = setup.started[0];
  assert.ok(start !== undefined);
  assert.equal(path.basename(start.command).replace(/\.cmd$/, ''), 'gemini', 'the CLI found on PATH is started');
  assert.deepEqual(start.args, ['--acp']);
  assert.equal(start.environment['ELECTRON_RUN_AS_NODE'], undefined, 'the CLI is not told to run as Electron’s Node');
  assert.equal(start.environment['GEMINI_CLI_SYSTEM_DEFAULTS_PATH'], geminiDefaultsPath(setup.userData));
  assert.equal(fs.readFileSync(geminiDefaultsPath(setup.userData), 'utf8'), geminiDefaultsText(), 'the defaults file names AGENTS.md');
  assert.match(reply, /Instructions: AGENTS\.md is read/);
  // The stdio server's token is expanded (12 characters), the header takes its default, and the one with no secret is left out.
  assert.match(reply, /MCP servers: local-tool\(TOKEN=12\), remote\(Authorization=11\)\./);
  const session = setup.traced().find((entry) => entry.method === 'session/new');
  assert.ok(session !== undefined);
  assert.doesNotMatch(JSON.stringify(session.params), /\$\{/, 'no reference text reaches the agent');
  assert.doesNotMatch(JSON.stringify(session.params), /needs-secret/);
});

test('Gemini’s session models become the model option, and a pick is sent with session/set_model', async (context) => {
  const setup = nativeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat('gemini');
  await runTurn(setup, chat, 'hello');
  const options = ofKind(setup.events(), 'options').at(-1)?.options ?? [];
  const model = options.find((option) => option.id === 'model');
  assert.ok(model !== undefined, 'a model option is made of the session models');
  assert.equal(model.category, 'model');
  assert.equal(model.currentValue, 'gemini-2.5-pro');
  assert.deepEqual(
    model.choices.map((choice) => choice.value),
    ['gemini-2.5-pro', 'gemini-2.5-flash'],
  );
  assert.deepEqual(
    options.find((option) => option.id === 'mode')?.choices.map((choice) => choice.value),
    ['default', 'autoEdit', 'yolo'],
  );
  const set = await setup.host.setOption(setup.root, chat, 'model', 'gemini-2.5-flash');
  assert.ok(set.ok, set.ok ? '' : set.error.message);
  assert.ok(setup.traced().some((entry) => entry.method === 'session/set_model'));
  assert.ok(!setup.traced().some((entry) => entry.method === 'session/set_config_option'), 'no config option is asked of an agent that has none');
  const reply = await runTurn(setup, chat, 'again');
  assert.match(reply, /on gemini-2\.5-flash/);
  const refused = await setup.host.setOption(setup.root, chat, 'model', 'not-a-model');
  assert.ok(!refused.ok, 'a model the agent does not offer is refused');
});

test('“authentication required” from a native agent turns its availability to sign-in', async (context) => {
  const setup = nativeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat('gemini');
  assert.ok((await setup.host.prompt(setup.root, chat, 'please sign in', [])).ok);
  await until('the sign-in end', () => ofKind(setup.events(), 'turn-end').length > 0);
  assert.equal(ofKind(setup.events(), 'turn-end')[0]?.stop, 'sign-in');
  assert.equal(setup.host.availability('gemini', setup.root).state, 'sign-in');
  assert.equal(setup.host.needsSignIn('gemini'), true);
  setup.host.noteSignedIn('gemini');
  assert.equal(setup.host.needsSignIn('gemini'), false);
  assert.equal(setup.host.availability('gemini', setup.root).state, 'ready');
});

test('Antigravity is started with `acp`, given no servers, and not pointed at a defaults file', async (context) => {
  const setup = nativeHost();
  context.after(() => setup.host.stopAll());
  const reply = await runTurn(setup, setup.chat('antigravity'), 'hello');
  const start = setup.started[0];
  assert.ok(start !== undefined);
  assert.equal(path.basename(start.command).replace(/\.cmd$/, ''), 'agy');
  assert.deepEqual(start.args, ['acp']);
  assert.equal(start.environment['GEMINI_CLI_SYSTEM_DEFAULTS_PATH'], undefined, 'Antigravity reads AGENTS.md itself');
  assert.match(reply, /MCP servers: none\./, 'Antigravity keeps its own MCP configuration');
});

test('a defaults path the person set is theirs and is kept', async (context) => {
  const own = path.join(os.tmpdir(), 'their-defaults.json');
  const setup = nativeHost({ agentEnvironment: { GEMINI_CLI_SYSTEM_DEFAULTS_PATH: own } });
  context.after(() => setup.host.stopAll());
  await runTurn(setup, setup.chat('gemini'), 'hello');
  assert.equal(setup.started[0]?.environment['GEMINI_CLI_SYSTEM_DEFAULTS_PATH'], own);
  assert.equal(fs.existsSync(geminiDefaultsPath(setup.userData)), false, 'nothing is written when the person chose their own');
});

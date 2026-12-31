// Goal: the host speaks the protocol features the AI panel overhaul relies on, and
// fails as values where an agent cannot. Steering a running turn, compacting, forking
// a session, session modes, usage and the unread mark on the chat record, background
// commands that outlive their turn, terminal output that is not doubled, duplicate
// compaction and notice updates, a 401 that becomes the sign-in card, the exact
// capabilities Stacki declares, and the remembered composer settings: whatever mode, model and other
// options the person used last start the next new chat, per agent, and anything invalid, damaged or
// refused leaves the chat on the agent's own settings instead of stopping it. Earlier sessions: the agent's
// session list without the sessions chats hold, and a session opened with its replayed history as turns. A session
// continued outside Stacki: the new turns join the chat once (held turns recognised by message id, or by answer when
// the replay has no ids), before the next message, and nothing reloads while the session is unchanged; a session
// compacted outside after the chat's last turn adds its compaction and the turns after it.
// Methodology: real modules from dist/ and the stand-in adapter process
// (test/fixtures/ai/fakeAdapter.mjs), whose scenarios are chosen by what a prompt says
// and by environment switches; temporary folders for the project and the store. Each
// test also drives the negative space: steering while idle or unsupported, compacting
// for an agent that cannot, a fork the agent does not offer, a mention outside the
// project, a cancelled turn that must not read as unread.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { AgentHost, CLIENT_CAPABILITIES } from '#dist/electron/handlers/ai/agentHost.js';
import { forkRecord } from '#dist/electron/handlers/ai/chatStore.js';
import { ChatStore } from '#dist/electron/handlers/ai/chatStore.js';
import { parseAiEventsPush } from '#dist/shared/ipc/aiChat.js';
import { applyRemember, NO_REMEMBERED_SETTINGS, serializeRememberedSettings } from '#dist/shared/properties/ai/rememberedSettings.js';
import { toChatId, type ChatEvent, type ChatId } from '#dist/shared/properties/ai/chatModel.js';
import type { AgentId } from '#dist/shared/properties/ai/agentIds.js';

const FAKE_ADAPTER = path.resolve('test/fixtures/ai/fakeAdapter.mjs');

function temporary(name: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `stacki-ai-${name}-`));
}

const plainFiles = {
  read: (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined),
  write: (file: string, text: string, expected: string) => {
    assert.equal(fs.readFileSync(file, 'utf8'), expected, 'a witnessed write');
    fs.writeFileSync(file, text);
  },
  create: (file: string, text: string) => fs.writeFileSync(file, text, { flag: 'wx' }),
  trash: async (file: string) => fs.rmSync(file),
};

const noSnapshots = { snapshot: async () => undefined, changes: async () => [], blob: async () => undefined };

function fakeHost(adapterEnvironment: Record<string, string> = {}) {
  const root = fs.realpathSync(temporary('project'));
  const userData = temporary('user');
  const bin = temporary('bin');
  for (const cli of ['claude', 'codex', 'opencode']) {
    // An .exe on Windows: a claude.cmd with no program behind it is refused (claudeWindowsProgram.ts).
    fs.writeFileSync(path.join(bin, process.platform === 'win32' ? `${cli}.exe` : cli), '#!/bin/sh\n', { mode: 0o755 });
  }
  fs.writeFileSync(path.join(root, 'notes.txt'), 'line one\nline two\n');
  const store = new ChatStore(path.join(userData, 'ai'));
  store.trust(root);
  const pushes: ChatEvent[] = [];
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
    files: plainFiles,
    snapshots: noSnapshots,
    environment: () => ({ PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`, HOME: os.homedir(), ...adapterEnvironment }),
    now: () => 1_000,
    home: () => userData,
    version: 'test',
    askBeforeTrust: () => true,
    entryOf: () => FAKE_ADAPTER,
    spawnAdapter: (entry: string, cwd: string, environment: Record<string, string | undefined>) =>
      spawn(process.execPath, [entry], { cwd, env: { ...environment }, stdio: ['pipe', 'pipe', 'pipe'] }),
    // A native agent (OpenCode) is the stand-in adapter too: the CLI found on PATH is never run.
    spawnNative: (_command, cwd, environment) => spawn(process.execPath, [FAKE_ADAPTER], { cwd, env: { ...environment }, stdio: ['pipe', 'pipe', 'pipe'] }),
  });
  const chat = (agent: AgentId = 'claude'): ChatId => {
    const record = store.create(root, agent, 'New chat', 1);
    assert.ok(record !== undefined);
    return record.id;
  };
  return { root, store, host, chat, events: (): readonly ChatEvent[] => pushes };
}

function ofKind<K extends ChatEvent['kind']>(events: readonly ChatEvent[], kind: K): Extract<ChatEvent, { readonly kind: K }>[] {
  return events.filter((event): event is Extract<ChatEvent, { readonly kind: K }> => event.kind === kind);
}

function created<T>(value: T | undefined): T {
  assert.ok(value !== undefined, 'created');
  return value;
}

async function until(label: string, condition: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (condition()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`timed out waiting for ${label}`);
}

async function runTurn(setup: ReturnType<typeof fakeHost>, chat: ChatId, text: string): Promise<void> {
  const ended = ofKind(setup.events(), 'turn-end').length;
  const started = await setup.host.prompt(setup.root, chat, text, []);
  assert.ok(started.ok, started.ok ? '' : started.error.message);
  await until('the end of the turn', () => ofKind(setup.events(), 'turn-end').length === ended + 1);
}

test('other agents receive the original capabilities, without Codex form elicitation', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  await runTurn(setup, setup.chat(), 'tell me the capabilities');
  // The echoed object is followed by the stand-in's usual answer, joined into the same streamed text.
  // The reply streams in chunks and a loaded machine splits it anywhere (the JSON was cut at the first chunk on a gate run), so every chunk is joined.
  const reply = ofKind(setup.events(), 'text')
    .map((event) => event.text)
    .join('');
  const echoed: unknown = JSON.parse(reply.slice(0, reply.indexOf('Done')));
  assert.deepEqual(echoed, JSON.parse(JSON.stringify(CLIENT_CAPABILITIES)), 'the adapter received exactly the constant');
  assert.deepEqual(echoed, {
    fs: { readTextFile: true, writeTextFile: true },
    terminal: false,
    session: { compaction: {}, notices: {} },
    _meta: { terminal_output_delta: true },
  });
  const source = JSON.stringify(echoed);
  for (const forbidden of ['jetbrains', 'air', 'configOptions', 'elicitation']) {
    assert.ok(!source.toLowerCase().includes(forbidden.toLowerCase()), `no ${forbidden} capability`);
  }
});

test('Codex receives form capability and a submitted answer resumes the same turn', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat('codex');
  await runTurn(setup, chat, 'tell me the capabilities');
  const capabilities = ofKind(setup.events(), 'text')
    .map((event) => event.text)
    .join('');
  assert.deepEqual(JSON.parse(capabilities.slice(0, capabilities.indexOf('Done'))), {
    ...CLIENT_CAPABILITIES,
    elicitation: { form: {} },
  });

  const other = setup.chat('codex');
  const started = await setup.host.prompt(setup.root, chat, 'ask for a layout', []);
  assert.ok(started.ok);
  await until('the form', () => ofKind(setup.events(), 'elicitation').length === 1);
  const event = created(ofKind(setup.events(), 'elicitation')[0]);
  assert.equal(event.turn, started.value.turn);
  assert.equal(ofKind(setup.events(), 'turn-end').length, 1, 'this turn is waiting for input');
  const answer = { kind: 'submit' as const, values: { layout: 'Grid', layout_note: 'Three columns' } };
  assert.equal(setup.host.answerElicitation(setup.root, other, event.request, answer).ok, false);
  assert.equal(setup.host.answerElicitation(setup.root, chat, event.request, { kind: 'submit', values: {} }).ok, false);
  assert.equal(setup.host.answerElicitation(setup.root, chat, event.request, { kind: 'submit', values: { layout: 'Other' } }).ok, false);
  assert.ok(setup.host.answerElicitation(setup.root, chat, event.request, answer).ok);
  assert.equal(setup.host.answerElicitation(setup.root, chat, event.request, answer).ok, false, 'a late answer cannot be sent again');
  await until('the answer followed by the end of the turn', () => ofKind(setup.events(), 'turn-end').length === 2);
  assert.deepEqual(ofKind(setup.events(), 'elicitation-closed'), [{ kind: 'elicitation-closed', request: event.request, outcome: 'submitted' }]);
  const continuation = ofKind(setup.events(), 'text')
    .filter((piece) => piece.turn === started.value.turn)
    .map((piece) => piece.text)
    .join('');
  assert.deepEqual(JSON.parse(continuation), { action: 'accept', content: answer.values });
});

test('OpenCode child sessions get stable identity and a reported terminal status independent of parent turn-end', async (context) => {
  const setup = fakeHost({ FAKE_CLOSE: '1' });
  context.after(() => setup.host.stopAll());
  const chat = setup.chat('opencode');
  await runTurn(setup, chat, 'child work completes');
  const statuses = ofKind(setup.events(), 'child-status');
  assert.deepEqual(
    statuses.map((event) => event.status),
    ['created', 'running', 'completed'],
  );
  const childWords = ofKind(setup.events(), 'text').find((event) => event.childSession?.id === 'ses_child');
  assert.equal(childWords?.childSession?.title, 'Review the form');
  assert.equal(ofKind(setup.events(), 'turn-end').length, 1, 'the parent turn ends on its own prompt response');
});

test('chat-wide Stop closes a reported active OpenCode child after parent prompt completion', async (context) => {
  const trace = path.join(temporary('trace'), 'methods.txt');
  const setup = fakeHost({ FAKE_CLOSE: '1', FAKE_TRACE_FILE: trace });
  context.after(() => setup.host.stopAll());
  const chat = setup.chat('opencode');
  await runTurn(setup, chat, 'child work stays active');
  assert.equal(ofKind(setup.events(), 'child-status').at(-1)?.status, 'running');
  setup.host.cancel(setup.root, chat);
  await until('the child stop status', () => ofKind(setup.events(), 'child-status').at(-1)?.status === 'interrupted');
  assert.ok(fs.readFileSync(trace, 'utf8').includes('session/close'), 'the child session is closed through ACP');
  assert.equal(ofKind(setup.events(), 'turn-end').length, 1, 'stopping the child does not reopen or rewrite the parent turn');
});

test('an OpenCode child permission is routed to the child card and can be answered', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat('opencode');
  const started = await setup.host.prompt(setup.root, chat, 'child permission please', []);
  assert.ok(started.ok);
  await until('the child permission', () => ofKind(setup.events(), 'permission').length === 1);
  const permission = created(ofKind(setup.events(), 'permission')[0]);
  assert.equal(permission.childSession?.id, 'ses_permission');
  assert.ok(setup.host.answerPermission(setup.root, chat, permission.request, { kind: 'option', optionId: 'yes' }).ok);
  await until('the child and parent finish', () => ofKind(setup.events(), 'turn-end').length === 1);
  assert.equal(ofKind(setup.events(), 'child-status').at(-1)?.status, 'completed');
});

test('an orchestrator wake outside any prompt is kept as its own turn and Stop ends it as cancelled', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  await runTurn(setup, chat, 'wake later please');
  await until('the synthetic wake words', () => ofKind(setup.events(), 'text').some((event) => event.text.includes('Synthetic result.')));
  const starts = ofKind(setup.events(), 'turn-start');
  assert.equal(starts.length, 2, 'the wake started a turn of its own');
  const wakeTurn = created(starts.at(-1)).turn;
  const synthetic = ofKind(setup.events(), 'text').filter((event) => event.text.includes('Synthetic'));
  assert.ok(synthetic.length > 0 && synthetic.every((event) => event.turn === wakeTurn), 'the wake words belong to the wake turn');
  setup.host.cancel(setup.root, chat);
  await until('the wake turn end', () => ofKind(setup.events(), 'turn-end').some((event) => event.turn === wakeTurn));
  const end = created(ofKind(setup.events(), 'turn-end').find((event) => event.turn === wakeTurn));
  assert.equal(end.stop, 'cancelled');
  await runTurn(setup, chat, 'the chat still answers');
  assert.equal(ofKind(setup.events(), 'turn-start').length, 3, 'a later prompt starts cleanly after the stopped wake');
});

test('a new background notice ends the previous wake episode instead of merging the two', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  await runTurn(setup, chat, 'wake twice please');
  await until('the second wake words', () => ofKind(setup.events(), 'text').some((event) => event.text.includes('Second wake.')));
  const starts = ofKind(setup.events(), 'turn-start');
  assert.equal(starts.length, 3, 'the prompt turn and two wake turns');
  const firstWake = created(starts.at(-2)).turn;
  const secondWake = created(starts.at(-1)).turn;
  const events = setup.events();
  const firstEnd = events.findIndex((event) => event.kind === 'turn-end' && event.turn === firstWake);
  const secondStart = events.findIndex((event) => event.kind === 'turn-start' && event.turn === secondWake);
  assert.ok(firstEnd !== -1 && secondStart !== -1 && firstEnd < secondStart, 'the first wake ended before the second began');
  const end = created(ofKind(setup.events(), 'turn-end').find((event) => event.turn === firstWake));
  assert.equal(end.stop, 'end_turn');
  const firstWords = ofKind(setup.events(), 'text').filter((event) => event.text.includes('First wake.'));
  assert.ok(firstWords.every((event) => event.turn === firstWake));
  setup.host.cancel(setup.root, chat);
});

test('a per-child Stop closes that OpenCode child without cancelling the parent prompt', async (context) => {
  const trace = path.join(temporary('trace'), 'methods.txt');
  const setup = fakeHost({ FAKE_CLOSE: '1', FAKE_TRACE_FILE: trace });
  context.after(() => setup.host.stopAll());
  const chat = setup.chat('opencode');
  await runTurn(setup, chat, 'child work stays active');
  setup.host.cancel(setup.root, chat, 'ses_child');
  await until('the child stop status', () => ofKind(setup.events(), 'child-status').at(-1)?.status === 'interrupted');
  const methods = fs.readFileSync(trace, 'utf8').trim().split('\n');
  assert.equal(methods.filter((method) => method === 'session/close').length, 1);
  assert.equal(methods.includes('session/cancel'), false);
});

for (const exit of ['cancel the form', 'stop the turn', 'withdraw the request'] as const) {
  test(`a Codex form closes when asked to ${exit}`, async (context) => {
    const setup = fakeHost();
    context.after(() => setup.host.stopAll());
    const chat = setup.chat('codex');
    assert.ok((await setup.host.prompt(setup.root, chat, exit === 'withdraw the request' ? 'ask for a layout then withdraw' : 'ask for a layout', [])).ok);
    await until('the form', () => ofKind(setup.events(), 'elicitation').length === 1);
    const request = created(ofKind(setup.events(), 'elicitation')[0]).request;
    if (exit === 'cancel the form') {
      assert.ok(setup.host.answerElicitation(setup.root, chat, request, { kind: 'cancel' }).ok);
    }
    if (exit === 'stop the turn') {
      setup.host.cancel(setup.root, chat);
    }
    await until('the cancelled form and the end of the turn', () => ofKind(setup.events(), 'turn-end').length === 1);
    assert.deepEqual(ofKind(setup.events(), 'elicitation-closed'), [{ kind: 'elicitation-closed', request, outcome: 'cancelled' }]);
    assert.equal(setup.host.answerElicitation(setup.root, chat, request, { kind: 'submit', values: { layout: 'Grid' } }).ok, false);
    const continuation = ofKind(setup.events(), 'text')
      .map((piece) => piece.text)
      .join('');
    assert.deepEqual(JSON.parse(continuation), { action: 'cancel' });
  });
}

test('steering injects into the running turn, a second send stays busy, and an idle steer starts a turn', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  const started = await setup.host.prompt(setup.root, chat, 'please hold on', []);
  assert.ok(started.ok);
  await until('the held turn', () => ofKind(setup.events(), 'text').length > 0);
  const busy = await setup.host.prompt(setup.root, chat, 'a second send', []);
  assert.ok(!busy.ok);
  assert.equal(busy.error.code, 'busy', 'a send is never interleaved; queueing is the renderer');
  const refused = await setup.host.steer(setup.root, chat, 'refuse this one', [], undefined);
  assert.ok(!refused.ok);
  assert.equal(refused.error.code, 'agent-failed', 'an adapter that refuses is a failure value, nothing was sent');
  const steered = await setup.host.steer(setup.root, chat, 'go left instead', [], undefined);
  assert.ok(steered.ok, steered.ok ? '' : steered.error.message);
  assert.equal(steered.value.outcome, 'steered');
  assert.equal(steered.value.turn, started.value.turn, 'the steer belongs to the running turn');
  await until('the end of the turn', () => ofKind(setup.events(), 'turn-end').length === 1);
  const users = ofKind(setup.events(), 'user');
  assert.deepEqual(
    users.map((event) => [event.text, event.mode]),
    [
      ['please hold on', undefined],
      ['go left instead', 'steer'],
    ],
  );
  assert.ok(ofKind(setup.events(), 'text').some((event) => event.text.includes('Steered: go left instead')));
  const idle = await setup.host.steer(setup.root, chat, 'now it is idle', [], undefined);
  assert.ok(idle.ok, idle.ok ? '' : idle.error.message);
  assert.equal(idle.value.outcome, 'startedNewTurn', 'with no turn running there is nothing to steer: the message starts one');
  await until('the second turn', () => ofKind(setup.events(), 'turn-end').length === 2);
});

test('a steer the agent took but answered unreadably is delivered once: shown in the transcript, failure says delivered', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  assert.ok((await setup.host.prompt(setup.root, chat, 'please hold on', [])).ok);
  await until('the held turn', () => ofKind(setup.events(), 'text').length > 0);
  const garbled = await setup.host.steer(setup.root, chat, 'garbled words', [], undefined);
  assert.ok(!garbled.ok);
  assert.equal(garbled.error.code, 'delivered', 'the renderer must not queue it: the agent has it');
  await until('the delivered message in the transcript', () => ofKind(setup.events(), 'user').length === 2);
  assert.deepEqual(
    ofKind(setup.events(), 'user').map((event) => [event.text, event.mode]),
    [
      ['please hold on', undefined],
      ['garbled words', 'steer'],
    ],
    'exactly one user row for the delivered message',
  );
  const refused = await setup.host.steer(setup.root, chat, 'refuse this one', [], undefined);
  assert.ok(!refused.ok);
  assert.equal(refused.error.code, 'agent-failed', 'a refusal is nothing delivered, so it may be queued');
  setup.host.cancel(setup.root, chat);
  await until('the cancelled end', () => ofKind(setup.events(), 'turn-end').length === 1);
  // Events arrive in order, so a stray row for the refused message would precede the turn end.
  assert.equal(ofKind(setup.events(), 'user').length, 2, 'a refused message has no user row');
});

test('steering an agent that does not offer it is unsupported, and nothing is sent', async (context) => {
  const setup = fakeHost({ FAKE_PLAIN: '1' });
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  assert.ok((await setup.host.prompt(setup.root, chat, 'please hold on', [])).ok);
  await until('the held turn', () => ofKind(setup.events(), 'text').length > 0);
  const steered = await setup.host.steer(setup.root, chat, 'anything', [], undefined);
  assert.ok(!steered.ok);
  assert.equal(steered.error.code, 'unsupported');
  assert.equal(ofKind(setup.events(), 'user').length, 1, 'no user event for a message that was not sent');
  setup.host.cancel(setup.root, chat);
  await until('the cancelled end', () => ofKind(setup.events(), 'turn-end').length === 1);
  assert.equal(created(ofKind(setup.events(), 'turn-end')[0]).stop, 'cancelled');
  assert.equal(setup.store.find(setup.root, chat)?.unread, false, 'a turn the person stopped is not news');
});

test('compaction: one row per status however often it repeats, the turn ends, the context is kept', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  const before = await setup.host.compact(setup.root, chat);
  assert.ok(!before.ok);
  assert.equal(before.error.code, 'invalid', 'nothing to compact before the first message');
  await runTurn(setup, chat, 'hello');
  const compacted = await setup.host.compact(setup.root, chat);
  assert.ok(compacted.ok, compacted.ok ? '' : compacted.error.message);
  await until('the compaction turn', () => ofKind(setup.events(), 'turn-end').length === 2);
  assert.deepEqual(
    ofKind(setup.events(), 'compaction').map((event) => [event.id, event.status, event.at]),
    [
      ['c1', 'in_progress', 1_000],
      ['c1', 'completed', 1_000],
    ],
    'duplicates of a status are dropped, and a compaction ends once',
  );
  assert.equal(ofKind(setup.events(), 'user').length, 1, 'compacting is not a message: no user row');
  assert.deepEqual(setup.store.find(setup.root, chat)?.context, { used: 5_000, size: 1_000_000 });
  // Cannot compact while a turn runs.
  assert.ok((await setup.host.prompt(setup.root, chat, 'hold on', [])).ok);
  await until('the held turn', () => ofKind(setup.events(), 'text').some((event) => event.text === 'Working'));
  const busy = await setup.host.compact(setup.root, chat);
  assert.ok(!busy.ok);
  assert.equal(busy.error.code, 'busy');
  setup.host.cancel(setup.root, chat);
  await until('the cancelled end', () => ofKind(setup.events(), 'turn-end').length === 3);
});

test('a failed compaction ends failed; the tool-call shape and a silent adapter still give one row', async (context) => {
  for (const [switches, prompt, expected] of [
    [
      {},
      '/compact fail',
      [
        ['c1', 'in_progress'],
        ['c1', 'failed'],
      ],
    ],
    [
      { FAKE_COMPACTION: 'tool' },
      '/compact',
      [
        ['compact1', 'in_progress'],
        ['compact1', 'completed'],
      ],
    ],
    [
      { FAKE_COMPACTION: 'tool' },
      '/compact fail',
      [
        ['compact1', 'in_progress'],
        ['compact1', 'failed'],
      ],
    ],
  ] as const) {
    const setup = fakeHost({ ...switches });
    context.after(() => setup.host.stopAll());
    const chat = setup.chat();
    await runTurn(setup, chat, 'hello');
    // The stand-in reads the command from the prompt, which Stacki fixes to /compact: drive the variants through the text switch.
    const raw = await setup.host.prompt(setup.root, chat, prompt, []);
    assert.ok(raw.ok);
    await until('the compaction turn', () => ofKind(setup.events(), 'turn-end').length === 2);
    assert.deepEqual(
      ofKind(setup.events(), 'compaction').map((event) => [event.id, event.status]),
      expected,
    );
    assert.equal(ofKind(setup.events(), 'tool').length, 0, 'a compaction call is never shown as a tool');
  }
});

test('a compaction the adapter never reports still answers the click with one finished row', async (context) => {
  const setup = fakeHost({ FAKE_COMPACTION: 'silent' });
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  await runTurn(setup, chat, 'hello');
  assert.ok((await setup.host.compact(setup.root, chat)).ok);
  await until('the compaction turn', () => ofKind(setup.events(), 'turn-end').length === 2);
  const rows = ofKind(setup.events(), 'compaction');
  assert.deepEqual(
    rows.map((row) => row.status),
    ['completed'],
  );
  assert.match(created(rows[0]).id, /^compact-t/);
});

test('Codex cannot compact: unsupported, before anything is started', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat('codex');
  const compacted = await setup.host.compact(setup.root, chat);
  assert.ok(!compacted.ok);
  assert.equal(compacted.error.code, 'unsupported');
  assert.equal(ofKind(setup.events(), 'turn-start').length, 0);
});

test('usage and the unread mark are kept on the chat record; a late background update reaches the transcript', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  assert.equal(setup.store.find(setup.root, chat)?.unread, false);
  await runTurn(setup, chat, 'show usage and run in the background');
  const record = created(setup.store.find(setup.root, chat));
  assert.deepEqual(record.context, { used: 41_250, size: 1_000_000 });
  assert.equal(record.unread, true, 'a turn ended while the person may be elsewhere');
  const started = created(ofKind(setup.events(), 'tool').find((event) => event.call === 'bg1'));
  assert.equal(started.background, true);
  assert.equal(started.command, 'npm run dev');
  assert.equal(started.toolName, 'Bash');
  assert.equal(started.at, 1_000);
  const turn = created(ofKind(setup.events(), 'turn-end')[0]).turn;
  await until('the late update', () => ofKind(setup.events(), 'tool').some((event) => event.call === 'bg1' && event.status === 'completed'));
  const finished = created(ofKind(setup.events(), 'tool').find((event) => event.call === 'bg1' && event.status === 'completed'));
  assert.equal(finished.turn, turn, 'a background task finishes under the turn that started it');
  setup.host.cancel(setup.root, chat); // Stop agent after the turn: reaches the adapter, never throws.
});

test('terminal deltas are not doubled by the result text, and a repeated notice shows once', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  await runTurn(setup, setup.chat(), 'stream the output and a notice');
  const outputs = ofKind(setup.events(), 'tool')
    .filter((event) => event.call === 'run1')
    .map((event) => event.output);
  assert.equal(outputs.filter((output) => output !== undefined).join(''), 'ab', 'a and b once each, not again in the completed result');
  assert.equal(created(ofKind(setup.events(), 'tool').find((event) => event.call === 'run1')).command, 'echo ab');
  assert.equal(ofKind(setup.events(), 'notice').length, 1, 'the same notice twice in a row is one');
});

test('text carries its time, and a 401 is the sign-in card, not a red error', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  await runTurn(setup, chat, 'hello');
  assert.deepEqual(
    ofKind(setup.events(), 'text').map((event) => [event.at, event.until]),
    [[1_000, 1_000]],
  );
  await runTurn(setup, chat, 'this is unauthorized');
  const end = created(ofKind(setup.events(), 'turn-end').at(-1));
  assert.equal(end.stop, 'sign-in');
  assert.equal(setup.host.availability('claude', setup.root).state, 'sign-in');
  assert.equal(ofKind(setup.events(), 'notice').length, 0);
});

test('a fork continues the original session, starts asking again when the original was unrestricted, and falls back with a notice', async (context) => {
  const setup = fakeHost({ FAKE_BYPASS: '1' });
  context.after(() => setup.host.stopAll());
  const source = setup.chat();
  await runTurn(setup, source, 'hello');
  const sourceSession = created(setup.store.find(setup.root, source)?.sessionId);
  const forkId = toChatId(`c${'f'.repeat(24)}`);
  const forked = setup.store.mutate(setup.root, (index) => {
    const result = forkRecord(index, source, forkId, 5);
    return result.ok ? { ok: true as const, value: result.value.index } : result;
  });
  assert.ok(forked.ok);
  await runTurn(setup, forkId, 'continue');
  assert.equal(setup.store.find(setup.root, forkId)?.sessionId, `fork-of-${sourceSession}`, 'the fork is a session/fork of the original');
  const options = created(ofKind(setup.events(), 'options').at(-1));
  assert.equal(options.options.find((option) => option.id === 'mode')?.currentValue, 'default', 'the fork asks again');
  assert.equal(ofKind(setup.events(), 'notice').length, 0);

  const plain = fakeHost({ FAKE_PLAIN: '1' });
  context.after(() => plain.host.stopAll());
  const origin = plain.chat();
  await runTurn(plain, origin, 'hello');
  const plainFork = toChatId(`c${'e'.repeat(24)}`);
  assert.ok(
    plain.store.mutate(plain.root, (index) => {
      const result = forkRecord(index, origin, plainFork, 5);
      return result.ok ? { ok: true as const, value: result.value.index } : result;
    }).ok,
  );
  await runTurn(plain, plainFork, 'continue');
  assert.match(created(ofKind(plain.events(), 'notice')[0]).text, /cannot carry the earlier conversation into a fork/);
  assert.notEqual(plain.store.find(plain.root, plainFork)?.sessionId, `fork-of-${plain.store.find(plain.root, origin)?.sessionId}`);
  assert.ok(plain.store.find(plain.root, plainFork)?.sessionId !== undefined, 'a fresh session instead');
});

test('modes offered only as session modes get a mode option, set through session/set_mode', async (context) => {
  const setup = fakeHost({ FAKE_LEGACY_MODES: '1' });
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  await runTurn(setup, chat, 'hello');
  let mode = created(
    ofKind(setup.events(), 'options')
      .at(-1)
      ?.options.find((option) => option.id === 'mode'),
  );
  assert.equal(mode.currentValue, 'auto', 'a new chat with nothing remembered keeps the agent’s own mode; nothing forces Manual');
  assert.deepEqual(
    mode.choices.map((choice) => choice.value),
    ['default', 'auto', 'bypassPermissions'],
  );
  const set = await setup.host.setOption(setup.root, chat, 'mode', 'auto');
  assert.ok(set.ok, set.ok ? '' : set.error.message);
  await until(
    'the mode update',
    () =>
      ofKind(setup.events(), 'options')
        .at(-1)
        ?.options.find((option) => option.id === 'mode')?.currentValue === 'auto',
  );
  mode = created(
    ofKind(setup.events(), 'options')
      .at(-1)
      ?.options.find((option) => option.id === 'mode'),
  );
  assert.equal(mode.currentValue, 'auto');
  const unknown = await setup.host.setOption(setup.root, chat, 'mode', 'nope');
  assert.ok(!unknown.ok, 'a mode the agent does not offer is refused');
});

test('mentions: the parts reach the transcript, a path outside the project is refused and releases the turn', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  const started = await setup.host.prompt(setup.root, chat, 'look at @notes.txt', [], {
    parts: [
      { kind: 'text', text: 'look at ' },
      { kind: 'file', path: 'notes.txt' },
    ],
  });
  assert.ok(started.ok, started.ok ? '' : started.error.message);
  await until('the end', () => ofKind(setup.events(), 'turn-end').length === 1);
  assert.deepEqual(created(ofKind(setup.events(), 'user')[0]).parts, [
    { kind: 'text', text: 'look at ' },
    { kind: 'file', path: 'notes.txt', truncated: false, excerpt: 'line one\nline two\n' },
  ]);
  const escaped = await setup.host.prompt(setup.root, chat, 'look', [], { parts: [{ kind: 'file', path: '../outside.txt' }] });
  assert.ok(!escaped.ok);
  assert.equal(escaped.error.code, 'invalid');
  await runTurn(setup, chat, 'the chat is still usable');
});

test('the diff reads the live ledger, and is gone once the change is kept', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  const file = path.join(setup.root, 'notes.txt');
  assert.ok((await setup.host.prompt(setup.root, chat, `please edit ${file}`, [])).ok);
  await until('the permission request', () => ofKind(setup.events(), 'permission').length > 0);
  const permission = created(ofKind(setup.events(), 'permission')[0]);
  assert.ok(setup.host.answerPermission(setup.root, chat, permission.request, { kind: 'option', optionId: 'yes' }).ok);
  await until('the end', () => ofKind(setup.events(), 'turn-end').length === 1);
  const turn = created(ofKind(setup.events(), 'changes')[0]).turn;
  assert.deepEqual(setup.host.diff(setup.root, chat, turn, 'notes.txt'), { oldText: 'line one\nline two\n', newText: 'line one\nline 2\n' });
  assert.equal(setup.host.diff(setup.root, chat, turn, 'other.txt'), undefined);
  assert.deepEqual(await setup.host.review(setup.root, chat, turn, 'notes.txt', { kind: 'keep' }), { tag: 'done', review: 'kept' });
  assert.equal(setup.host.diff(setup.root, chat, turn, 'notes.txt'), undefined, 'a settled change keeps no content');
});

// ---------------------------------------------------------------------------
// Remembered composer settings
// ---------------------------------------------------------------------------

type Setup = ReturnType<typeof fakeHost>;

/** The mode and model the chat's session ended up with, read from the last options event after its first turn. */
function startedWith(setup: Setup): { readonly mode: string | undefined; readonly model: string | undefined } {
  const options = ofKind(setup.events(), 'options').at(-1)?.options ?? [];
  return { mode: options.find((option) => option.id === 'mode')?.currentValue, model: options.find((option) => option.id === 'model')?.currentValue };
}

/** A first chat whose session teaches the host what the agent offers, as the real panel's first use does. */
async function primed(setup: Setup, agent: AgentId = 'claude'): Promise<ChatId> {
  const first = setup.chat(agent);
  await runTurn(setup, first, 'hello');
  return first;
}

test('first run: nothing remembered, so a new chat keeps the agent’s own mode instead of being forced to Manual', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  assert.deepEqual(setup.host.rememberedSettings(), NO_REMEMBERED_SETTINGS);
  await primed(setup);
  assert.deepEqual(startedWith(setup), { mode: 'auto', model: 'small' }, 'the fake agent starts in auto: that is what the chat gets');
  assert.deepEqual(setup.host.rememberedSettings(), NO_REMEMBERED_SETTINGS, 'a session that merely started remembers nothing');
});

test('what the person last chose in one chat starts the next new chat: mode, model, everything the menus set', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  const first = await primed(setup);
  assert.ok((await setup.host.setOption(setup.root, first, 'model', 'large')).ok);
  assert.ok((await setup.host.setOption(setup.root, first, 'mode', 'default')).ok);
  assert.deepEqual(
    setup.host.rememberedSettings().claude,
    [
      { option: 'model', value: 'large' },
      { option: 'mode', value: 'default' },
    ],
    'both were remembered, in the order chosen',
  );
  const second = setup.chat();
  await runTurn(setup, second, 'again');
  assert.deepEqual(startedWith(setup), { mode: 'default', model: 'large' }, 'chat B started with chat A’s last choices');
  // Last writer wins, from any chat.
  assert.ok((await setup.host.setOption(setup.root, second, 'model', 'small')).ok);
  const third = setup.chat();
  await runTurn(setup, third, 'and again');
  assert.deepEqual(startedWith(setup), { mode: 'default', model: 'small' });
  assert.ok(setup.store.readRememberedSettings() !== undefined, 'the set is on disk for the next launch');
});

test('each agent keeps its own set: Claude’s choices never reach Codex', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  const claude = await primed(setup);
  await primed(setup, 'codex');
  assert.ok((await setup.host.setOption(setup.root, claude, 'model', 'large')).ok);
  assert.deepEqual(setup.host.rememberedSettings().codex, [], 'nothing remembered for Codex');
  const codex = setup.chat('codex');
  await runTurn(setup, codex, 'hello codex');
  assert.equal(startedWith(setup).model, 'small', 'Codex starts on its own model');
  const claudeAgain = setup.chat('claude');
  await runTurn(setup, claudeAgain, 'hello claude');
  assert.equal(startedWith(setup).model, 'large');
});

test('Bypass permissions is restored only when the person chose it; an agent that starts there by itself remembers nothing', async (context) => {
  const byItself = fakeHost({ FAKE_BYPASS: '1' });
  context.after(() => byItself.host.stopAll());
  await primed(byItself);
  assert.equal(startedWith(byItself).mode, 'bypassPermissions', 'the person’s own agent default is respected');
  assert.deepEqual(byItself.host.rememberedSettings(), NO_REMEMBERED_SETTINGS, 'a default is not a choice, so nothing is remembered');

  const chosen = fakeHost();
  context.after(() => chosen.host.stopAll());
  const first = await primed(chosen);
  assert.equal(startedWith(chosen).mode, 'auto');
  assert.ok((await chosen.host.setOption(chosen.root, first, 'mode', 'bypassPermissions')).ok);
  const second = chosen.chat();
  await runTurn(chosen, second, 'hello');
  assert.equal(startedWith(chosen).mode, 'bypassPermissions', 'chosen on purpose: restored');
  const reset = chosen.host.remember('claude', { kind: 'reset' });
  assert.ok(reset.ok && reset.value.claude.length === 0);
  const third = chosen.chat();
  await runTurn(chosen, third, 'hello');
  assert.equal(startedWith(chosen).mode, 'auto', 'after Reset to defaults it does not come back');
});

test('a choice the agent does not offer is refused when remembered, and dropped when it was stored earlier', async (context) => {
  const setup = fakeHost();
  context.after(() => setup.host.stopAll());
  await primed(setup);
  const refused = setup.host.remember('claude', { kind: 'set', option: 'model', value: 'retired' });
  assert.ok(!refused.ok && refused.error.code === 'invalid');
  const unknown = setup.host.remember('claude', { kind: 'set', option: 'nothing', value: 'x' });
  assert.ok(!unknown.ok);
  assert.deepEqual(setup.host.rememberedSettings(), NO_REMEMBERED_SETTINGS, 'nothing was stored');

  // A file written by an older build or edited by hand: values the agent no longer offers are silently dropped.
  const stale = fakeHost();
  context.after(() => stale.host.stopAll());
  stale.store.writeRememberedSettings(
    serializeRememberedSettings(
      applyRemember(
        applyRemember(applyRemember(NO_REMEMBERED_SETTINGS, 'claude', { kind: 'set', option: 'model', value: 'retired' }), 'claude', {
          kind: 'set',
          option: 'mode',
          value: 'removed',
        }),
        'claude',
        { kind: 'set', option: 'gone', value: 'x' },
      ),
    ),
  );
  await primed(stale);
  assert.deepEqual(startedWith(stale), { mode: 'auto', model: 'small' }, 'the chat uses the agent’s own settings');
  assert.equal(ofKind(stale.events(), 'notice').length, 0, 'dropped without a word');
});

test('a corrupt store starts every chat from the defaults and never stops it', async (context) => {
  for (const source of ['{not json', '[]', '{"agents": 12}', '\u0000\u0000']) {
    const setup = fakeHost();
    context.after(() => setup.host.stopAll());
    setup.store.writeRememberedSettings(source);
    assert.deepEqual(setup.host.rememberedSettings(), NO_REMEMBERED_SETTINGS, source);
    await primed(setup);
    assert.deepEqual(startedWith(setup), { mode: 'auto', model: 'small' }, source);
  }
});

test('an option the adapter refuses does not block the chat: the rest applies and one quiet notice says so', async (context) => {
  const setup = fakeHost({ FAKE_REFUSE_MODEL: '1' });
  context.after(() => setup.host.stopAll());
  setup.store.writeRememberedSettings(
    serializeRememberedSettings(
      applyRemember(applyRemember(NO_REMEMBERED_SETTINGS, 'claude', { kind: 'set', option: 'model', value: 'large' }), 'claude', {
        kind: 'set',
        option: 'mode',
        value: 'default',
      }),
    ),
  );
  await primed(setup);
  assert.deepEqual(startedWith(setup), { mode: 'default', model: 'small' }, 'the mode applied, the refused model stayed');
  const notices = ofKind(setup.events(), 'notice');
  assert.equal(notices.length, 1);
  assert.equal(created(notices[0]).severity, 'info', 'quiet');
  assert.match(created(notices[0]).text, /did not accept your last Model/);
  assert.equal(ofKind(setup.events(), 'turn-end').length, 1, 'the first prompt still ran');
});

test('earlier sessions: listed in pages without the ones chats hold, opened with their history as turns, continued in place', async (context) => {
  const trace = path.join(temporary('trace'), 'methods.txt');
  const setup = fakeHost({ FAKE_LOAD: '1', FAKE_TRACE_FILE: trace });
  context.after(() => setup.host.stopAll());
  await primed(setup);
  const first = await setup.host.externalSessions(setup.root, 'claude', undefined);
  assert.ok(first.ok, first.ok ? '' : first.error.message);
  assert.deepEqual(
    first.value.sessions.map((session) => session.sessionId),
    ['ext-1'],
    'the session the first chat holds is left out',
  );
  assert.equal(first.value.sessions[0]?.title, 'Fix the hero');
  assert.equal(first.value.sessions[0]?.updatedAt, Date.parse('2026-12-01T10:00:00.000Z'));
  assert.equal(first.value.nextCursor, 'page-2');
  const second = await setup.host.externalSessions(setup.root, 'claude', 'page-2');
  assert.ok(second.ok);
  assert.deepEqual(
    second.value.sessions.map((session) => session.sessionId),
    ['ext-2', 'ext-fail'],
  );
  assert.equal(second.value.nextCursor, undefined, 'a null cursor is the last page');

  const chat = setup.chat();
  const imported = await setup.host.importSession(setup.root, chat, 'ext-1');
  assert.ok(imported.ok, imported.ok ? '' : imported.error.message);
  assert.equal(created(setup.store.find(setup.root, chat)).sessionId, 'ext-1', 'the chat holds the session it opened');
  const events = setup.store.read(setup.root, chat).events;
  const users = ofKind(events, 'user');
  assert.deepEqual(
    users.map((event) => event.text),
    ['Fix the\nhero', 'Thanks'],
    'one message per message id, chunks joined',
  );
  assert.equal(ofKind(events, 'turn-start').length, 2);
  assert.equal(ofKind(events, 'turn-end').length, 2, 'every replayed turn is closed');
  // A tool call is stored as its first report and then each update, all in the turn of the message it answered.
  const tool = ofKind(events, 'tool').filter((event) => event.call === 'toolu_r1');
  assert.deepEqual(
    tool.map((event) => event.status),
    ['pending', 'completed'],
  );
  assert.ok(tool.every((event) => event.turn === created(users[0]).turn));
  const words = ofKind(events, 'text').map((event) => `${event.turn === created(users[1]).turn ? 2 : 1}:${event.text}`);
  assert.deepEqual(words, ['1:Looking at ext-1.', '2:You are welcome.']);

  await runTurn(setup, chat, 'one more thing');
  const methods = fs.readFileSync(trace, 'utf8').split('\n');
  assert.equal(methods.filter((method) => method === 'session/new').length, 1, 'only the first chat made a session; the import continues ext-1');
  assert.equal(methods.filter((method) => method === 'session/load').length, 1);
});

test('earlier sessions: an agent without list or load is unsupported, and a failed load leaves the chat without a session', async (context) => {
  const plainSetup = fakeHost();
  context.after(() => plainSetup.host.stopAll());
  const listed = await plainSetup.host.externalSessions(plainSetup.root, 'claude', undefined);
  assert.ok(!listed.ok);
  assert.equal(listed.error.code, 'unsupported');
  assert.match(listed.error.message, /Claude/);
  const refused = await plainSetup.host.importSession(plainSetup.root, plainSetup.chat(), 'ext-1');
  assert.ok(!refused.ok);
  assert.equal(refused.error.code, 'unsupported');

  const setup = fakeHost({ FAKE_LOAD: '1' });
  context.after(() => setup.host.stopAll());
  const chat = setup.chat();
  const failed = await setup.host.importSession(setup.root, chat, 'ext-fail');
  assert.ok(!failed.ok);
  assert.equal(setup.store.find(setup.root, chat)?.sessionId, undefined, 'nothing is bound to a session that did not open');
  assert.deepEqual(setup.store.read(setup.root, chat).events, [], 'nothing was replayed');
});

test('an earlier session left unrestricted asks again once opened in Stacki', async (context) => {
  const setup = fakeHost({ FAKE_LOAD: '1', FAKE_BYPASS: '1' });
  context.after(() => setup.host.stopAll());
  const imported = await setup.host.importSession(setup.root, setup.chat(), 'ext-2');
  assert.ok(imported.ok, imported.ok ? '' : imported.error.message);
  assert.equal(
    ofKind(setup.events(), 'options')[0]?.options.find((option) => option.id === 'mode')?.currentValue,
    'bypassPermissions',
    'the session opened unrestricted',
  );
  // The switch to asking is sent after the replay is written, so its options event leaves the pump on the next flush.
  await until('the asking mode', () => startedWith(setup).mode === 'default');
});

/** A host whose `ext-1` can be continued outside Stacki by writing `how` (fakeAdapter.mjs FAKE_OUTSIDE_FILE), and the methods it was called with. */
function outsideHost(context: { after: (cleanup: () => void) => void }, environment: Record<string, string> = { FAKE_CLOSE: '1' }) {
  const folder = temporary('outside');
  const trace = path.join(folder, 'methods.txt');
  const outsideFile = path.join(folder, 'outside.txt');
  const setup = fakeHost({ FAKE_LOAD: '1', FAKE_TRACE_FILE: trace, FAKE_OUTSIDE_FILE: outsideFile, ...environment });
  context.after(() => setup.host.stopAll());
  const methods = (): readonly string[] => (fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').split('\n') : []);
  const count = (method: string): number => methods().filter((called) => called === method).length;
  return {
    ...setup,
    methods,
    count,
    continueOutside: (how: 'more' | 'compacted' | 'compacted-earlier' | 'compacted-fails' | 'plain') => fs.writeFileSync(outsideFile, how),
  };
}

async function imported(setup: ReturnType<typeof outsideHost>): Promise<ChatId> {
  const chat = setup.chat();
  const opened = await setup.host.importSession(setup.root, chat, 'ext-1');
  assert.ok(opened.ok, opened.ok ? '' : opened.error.message);
  return chat;
}

const asked = (setup: ReturnType<typeof outsideHost>, chat: ChatId): readonly string[] =>
  ofKind(setup.store.read(setup.root, chat).events, 'user').map((event) => event.text);
const answered = (setup: ReturnType<typeof outsideHost>, chat: ChatId): readonly string[] =>
  ofKind(setup.store.read(setup.root, chat).events, 'text').map((event) => event.text);

test('a session continued outside Stacki: the new turn joins the chat once, the session is reloaded, and nothing reloads while unchanged', async (context) => {
  const setup = outsideHost(context);
  const chat = await imported(setup);
  assert.equal(setup.count('session/load'), 1);
  assert.deepEqual(created(setup.store.find(setup.root, chat)).sessionSeen, { sessionId: 'ext-1', updatedAt: Date.parse('2026-12-01T10:00:00.000Z') });

  await setup.host.catchUp(setup.root, chat);
  assert.equal(setup.count('session/load'), 1, 'an unchanged session is not loaded again');

  setup.continueOutside('more');
  await setup.host.catchUp(setup.root, chat);
  assert.equal(setup.count('session/close'), 1, 'the copy the process held is closed first');
  assert.equal(setup.count('session/load'), 2);
  assert.deepEqual(asked(setup, chat), ['Fix the\nhero', 'Thanks', 'Done in the app?'], 'only the turn added outside joins');
  assert.deepEqual(answered(setup, chat), ['Looking at ext-1.', 'You are welcome.', 'Yes, from the app.']);
  const record = created(setup.store.find(setup.root, chat));
  assert.equal(record.sessionId, 'ext-1', 'the chat holds the same session');
  assert.deepEqual(record.sessionSeen, { sessionId: 'ext-1', updatedAt: Date.parse('2026-12-02T12:00:00.000Z') });

  await setup.host.catchUp(setup.root, chat);
  assert.equal(setup.count('session/load'), 2, 'caught up: the next look loads nothing');
  assert.deepEqual(asked(setup, chat), ['Fix the\nhero', 'Thanks', 'Done in the app?'], 'and adds nothing twice');
});

test('a message catches up first: the turn said outside comes before it, and the reply goes to the reloaded session', async (context) => {
  const setup = outsideHost(context);
  const chat = await imported(setup);
  setup.continueOutside('more');
  // Two turns end: the one caught up, then the message's own, so the shared helper's wait for one would stop early.
  const ended = ofKind(setup.events(), 'turn-end').length;
  const started = await setup.host.prompt(setup.root, chat, 'one more thing', []);
  assert.ok(started.ok, started.ok ? '' : started.error.message);
  await until('the end of both turns', () => ofKind(setup.events(), 'turn-end').length === ended + 2);
  assert.deepEqual(asked(setup, chat), ['Fix the\nhero', 'Thanks', 'Done in the app?', 'one more thing']);
  const methods = setup.methods();
  assert.ok(methods.lastIndexOf('session/load') < methods.lastIndexOf('session/prompt'), 'the session was loaded again before the message went out');
  assert.equal(setup.count('session/load'), 2);
});

test('two looks at once are one catch-up', async (context) => {
  const setup = outsideHost(context);
  const chat = await imported(setup);
  setup.continueOutside('more');
  await Promise.all([setup.host.catchUp(setup.root, chat), setup.host.catchUp(setup.root, chat)]);
  assert.equal(setup.count('session/load'), 2, 'one load for two looks');
  assert.deepEqual(asked(setup, chat), ['Fix the\nhero', 'Thanks', 'Done in the app?']);
});

test('a replay without message ids is matched by its answers', async (context) => {
  const plain = outsideHost(context);
  const plainChat = await imported(plain);
  plain.continueOutside('plain');
  await plain.host.catchUp(plain.root, plainChat);
  assert.equal(plain.count('session/load'), 2, 'the session was loaded again');
  assert.deepEqual(asked(plain, plainChat), ['Fix the\nhero', 'Thanks', 'Done in the app?'], 'the older turns are recognised by their answers');
});

test("a session compacted outside: after the chat's last turn, the compaction and the turns after it join; before a held turn, only what follows that turn", async (context) => {
  const after = outsideHost(context);
  const chat = await imported(after);
  after.continueOutside('compacted');
  await after.host.catchUp(after.root, chat);
  assert.deepEqual(
    asked(after, chat),
    ['Fix the\nhero', 'Thanks', 'Done in the app?'],
    'the replay holds nothing the chat holds, and the compaction places the new turn',
  );
  const compactions = ofKind(after.store.read(after.root, chat).events, 'compaction');
  assert.deepEqual(
    compactions.map((event) => event.status),
    ['completed'],
    'the chat shows that the session was compacted',
  );
  await after.host.catchUp(after.root, chat);
  assert.deepEqual(asked(after, chat), ['Fix the\nhero', 'Thanks', 'Done in the app?'], 'caught up: nothing joins twice');

  const before = outsideHost(context);
  const earlierChat = await imported(before);
  before.continueOutside('compacted-earlier');
  await before.host.catchUp(before.root, earlierChat);
  assert.deepEqual(asked(before, earlierChat), ['Fix the\nhero', 'Thanks', 'Done in the app?'], 'the held turn after the compaction places the new one');
  assert.deepEqual(ofKind(before.store.read(before.root, earlierChat).events, 'compaction'), [], 'a compaction older than a held turn is not added');
});

test('a compaction an earlier catch-up of the same process already saw still places the turns after it', async (context) => {
  const setup = outsideHost(context);
  const chat = await imported(setup);
  // The first catch-up sees the compaction, then its load fails: the turns that waited behind it are not added.
  setup.continueOutside('compacted-fails');
  await setup.host.catchUp(setup.root, chat);
  assert.deepEqual(asked(setup, chat), ['Fix the\nhero', 'Thanks'], 'an unfinished replay adds nothing it waited on');
  setup.continueOutside('compacted');
  await setup.host.catchUp(setup.root, chat);
  assert.equal(setup.count('session/load'), 3, 'the failed catch-up left the session unseen, so the next look loads it');
  assert.deepEqual(asked(setup, chat), ['Fix the\nhero', 'Thanks', 'Done in the app?']);
  assert.equal(ofKind(setup.store.read(setup.root, chat).events, 'compaction').length, 1);
});

test('no catch-up without a session, nor while the process cannot let go of the copy it holds', async (context) => {
  const setup = outsideHost(context);
  const fresh = setup.chat();
  await setup.host.catchUp(setup.root, fresh);
  assert.deepEqual(
    setup.methods().filter((method) => method !== ''),
    [],
    'a chat with no session starts no agent',
  );

  const unclosable = outsideHost(context, {});
  const chat = await imported(unclosable);
  unclosable.continueOutside('more');
  await unclosable.host.catchUp(unclosable.root, chat);
  assert.equal(unclosable.count('session/load'), 1, 'without session/close the held copy stays, and nothing is loaded over it');
  assert.deepEqual(asked(unclosable, chat), ['Fix the\nhero', 'Thanks']);
});

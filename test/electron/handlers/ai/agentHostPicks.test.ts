// Goal: a setting the person picks in a chat holds until they pick another. The regression: a chat begun on one model
// and switched to a second went back to the first when the next message was sent, because sending can close and load
// the session again (a catch-up), and a reopened session reports the model of its last turn.
// Methodology: the real host and store from dist/ over the stand-in adapter (test/fixtures/ai/fakeAdapter.mjs), which
// forgets an unsent model on `session/load` and `session/resume` as codex-acp 2.6.0 does, and answers "which model" with
// the model and mode a prompt really ran on, so each test reads what the agent used and not what Stacki believes. The
// negative space: an unrestricted mode is never put back, a mode the agent left stays left, turns made elsewhere win
// over a pick already used, and records from older builds get nothing reapplied. The pure rules are checked by value.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { test, type TestContext } from 'node:test';
import { AgentHost } from '#dist/electron/handlers/ai/agentHost.js';
import { parseChatPicks, picksAfterPick, picksAfterTurn, picksInStep } from '#dist/electron/handlers/ai/chatPicks.js';
import { ChatStore, forkRecord } from '#dist/electron/handlers/ai/chatStore.js';
import { parseAiEventsPush } from '#dist/shared/ipc/aiChat.js';
import { toChatId, type ChatEvent, type ChatId, type ChatOption } from '#dist/shared/properties/ai/chatModel.js';
import { longTemporaryFolder } from '../../../helpers/longTemporaryFolder.ts';
import { waitFor } from '../../../helpers/waitFor.js';

const FAKE_ADAPTER = path.resolve('test/fixtures/ai/fakeAdapter.mjs');

function setupHost(context: TestContext, environment: Record<string, string> = {}) {
  const folder = longTemporaryFolder('stacki-ai-picks-');
  const [root, bin, userData] = ['project', 'bin', 'user'].map((name) => {
    const directory = path.join(folder, name);
    fs.mkdirSync(directory);
    return directory;
  });
  assert.ok(root !== undefined);
  assert.ok(bin !== undefined);
  assert.ok(userData !== undefined);
  fs.writeFileSync(path.join(bin, process.platform === 'win32' ? 'claude.cmd' : 'claude'), '#!/bin/sh\n', { mode: 0o755 });
  const outsideFile = path.join(folder, 'outside.txt');
  const trace = path.join(folder, 'methods.txt');
  const store = new ChatStore(path.join(userData, 'ai'));
  store.trust(root);
  const events: ChatEvent[] = [];
  const openHost = (): AgentHost => {
    const host: AgentHost = new AgentHost({
      userData,
      store,
      send: (channel: string, payload: unknown) => {
        if (channel === 'ai:events') {
          const push = parseAiEventsPush(payload);
          events.push(...push.events);
          host.acknowledge(push.chars);
        }
      },
      files: { read: () => undefined, write: () => undefined, create: () => undefined, trash: async () => undefined },
      snapshots: { snapshot: async () => undefined, changes: async () => [], blob: async () => undefined },
      environment: () => ({
        PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`,
        HOME: os.homedir(),
        FAKE_LOAD: '1',
        FAKE_CLOSE: '1',
        FAKE_OUTSIDE_FILE: outsideFile,
        FAKE_TRACE_FILE: trace,
        ...environment,
      }),
      now: () => 1_000,
      home: () => userData,
      version: 'test',
      askBeforeTrust: () => true,
      entryOf: () => FAKE_ADAPTER,
      spawnAdapter: (entry: string, cwd: string, env: Record<string, string | undefined>) =>
        spawn(process.execPath, [entry], { cwd, env: { ...env }, stdio: ['pipe', 'pipe', 'pipe'] }),
    });
    context.after(() => host.stopAll());
    return host;
  };
  const host = openHost();
  const chat = (): ChatId => {
    const record = store.create(root, 'claude', 'New chat', 1);
    assert.ok(record !== undefined);
    return record.id;
  };
  const count = (method: string): number =>
    fs.existsSync(trace)
      ? fs
          .readFileSync(trace, 'utf8')
          .split('\n')
          .filter((called) => called === method).length
      : 0;
  return { root, store, host, openHost, chat, count, events, continueOutside: (): void => fs.writeFileSync(outsideFile, 'more') };
}

type Setup = ReturnType<typeof setupHost>;

/** Sends `text` and gives the texts the chat holds once its own turn ended. */
async function send(setup: Setup, host: AgentHost, chat: ChatId, text: string): Promise<readonly string[]> {
  const started = await host.prompt(setup.root, chat, text, []);
  assert.ok(started.ok, started.ok ? '' : started.error.message);
  const { turn } = started.value;
  await waitFor({
    what: `the end of the turn of "${text}"`,
    read: () => setup.events.some((event) => event.kind === 'turn-end' && event.turn === turn),
    until: (ended: boolean) => ended,
  });
  return setup.store.read(setup.root, chat).events.flatMap((event) => (event.kind === 'text' ? [event.text] : []));
}

async function pick(setup: Setup, host: AgentHost, chat: ChatId, option: string, value: string): Promise<void> {
  const reply = await host.setOption(setup.root, chat, option, value);
  assert.ok(reply.ok, reply.ok ? '' : reply.error.message);
}

async function importedChat(setup: Setup): Promise<ChatId> {
  const chat = setup.chat();
  const opened = await setup.host.importSession(setup.root, chat, 'ext-1');
  assert.ok(opened.ok, opened.ok ? '' : opened.error.message);
  return chat;
}

const shown = (setup: Setup, option: string): string | undefined =>
  setup.events
    .flatMap((event) => (event.kind === 'options' ? [event.options] : []))
    .at(-1)
    ?.find((candidate) => candidate.id === option)?.currentValue;

test('a model switched mid-chat is the one the next message runs on, though sending loads the session again', async (context) => {
  const setup = setupHost(context);
  const chat = await importedChat(setup);
  assert.equal((await send(setup, setup.host, chat, 'which model')).at(-1), 'Ran on small in auto.');
  await pick(setup, setup.host, chat, 'model', 'large');
  setup.continueOutside();
  const loads = setup.count('session/load');
  assert.equal((await send(setup, setup.host, chat, 'which model')).at(-1), 'Ran on large in auto.');
  assert.equal(setup.count('session/load'), loads + 1, 'the send did reload the session');
  assert.equal(shown(setup, 'model'), 'large', 'and the menu shows it');
});

test('a switched model survives the agent stopping and the app restarting before the next message', async (context) => {
  const setup = setupHost(context);
  const chat = setup.chat();
  await send(setup, setup.host, chat, 'which model');
  await pick(setup, setup.host, chat, 'model', 'large');
  setup.host.stopAll();
  const reopened = setup.openHost();
  assert.equal((await send(setup, reopened, chat, 'which model')).at(-1), 'Ran on large in auto.');
  assert.equal(setup.count('session/resume'), 1);
  reopened.stopAll();
  assert.equal((await send(setup, setup.openHost(), chat, 'which model')).at(-1), 'Ran on large in auto.', 'a used pick is kept too');
});

test('turns made elsewhere are newer than a pick already used', async (context) => {
  const setup = setupHost(context);
  const chat = await importedChat(setup);
  await pick(setup, setup.host, chat, 'model', 'large');
  await send(setup, setup.host, chat, 'which model');
  // A process of its own has no memory of the earlier prompt: its session was last used on the small model, elsewhere.
  setup.host.stopAll();
  setup.continueOutside();
  assert.equal((await send(setup, setup.openHost(), chat, 'which model')).at(-1), 'Ran on small in auto.');
  assert.deepEqual(setup.store.find(setup.root, chat)?.picks, [{ option: 'model', value: 'small', used: true }]);
});

test('a mode the agent left by itself is not put back, and an unrestricted one is never kept', async (context) => {
  const setup = setupHost(context);
  const chat = setup.chat();
  await send(setup, setup.host, chat, 'which model');
  await pick(setup, setup.host, chat, 'mode', 'default');
  await send(setup, setup.host, chat, 'change your mode');
  assert.deepEqual(setup.store.find(setup.root, chat)?.picks, [{ option: 'mode', value: 'auto', used: true }]);
  await pick(setup, setup.host, chat, 'mode', 'bypassPermissions');
  assert.deepEqual(setup.store.find(setup.root, chat)?.picks ?? [], [], 'full access is not stored');
  setup.host.stopAll();
  assert.equal((await send(setup, setup.openHost(), chat, 'which model')).at(-1), 'Ran on small in auto.');
});

test('a fork continues with the picks of its original', async (context) => {
  const setup = setupHost(context);
  const chat = setup.chat();
  await send(setup, setup.host, chat, 'which model');
  await pick(setup, setup.host, chat, 'model', 'large');
  const fork = toChatId(`c${'f'.repeat(24)}`);
  const forked = setup.store.mutate(setup.root, (index) => {
    const result = forkRecord(index, chat, fork, 2);
    return result.ok ? { ok: true, value: result.value.index } : result;
  });
  assert.ok(forked.ok);
  setup.host.stopAll();
  assert.match((await send(setup, setup.openHost(), fork, 'which model')).at(-1) ?? '', /^Ran on large in /);
});

test('settings of a record from an older build are not put back on its session', async (context) => {
  const setup = setupHost(context);
  const record = setup.store.create(setup.root, 'claude', 'Old', 1, [{ option: 'model', value: 'large' }]);
  assert.ok(record !== undefined);
  setup.store.update(setup.root, record.id, (current) => ({ ...current, sessionId: 's1' }));
  assert.equal((await send(setup, setup.host, record.id, 'which model')).at(-1), 'Ran on small in auto.');
});

const option = (id: string, currentValue: string, values: readonly string[]): ChatOption => ({
  id,
  name: id,
  category: undefined,
  currentValue,
  choices: values.map((value) => ({ value, name: value, description: undefined })),
});

test('picks follow what the menus show: a new model moves the effort with it', () => {
  const before = [option('model', 'gpt-6', ['gpt-6', 'sol']), option('reasoning_effort', 'high', ['medium', 'high'])];
  const picks = picksAfterTurn('codex', picksAfterPick('codex', [], 'reasoning_effort', before), before);
  assert.deepEqual(picks, [{ option: 'reasoning_effort', value: 'high', used: true }]);
  const after = [option('model', 'sol', ['gpt-6', 'sol']), option('reasoning_effort', 'medium', ['medium'])];
  assert.deepEqual(picksAfterPick('codex', picks, 'model', after), [
    { option: 'reasoning_effort', value: 'medium', used: true },
    { option: 'model', value: 'sol', used: false },
  ]);
  assert.deepEqual(picksInStep('codex', picks, []), picks, 'an option not reported keeps its pick');
});

test('stored picks: good ones are read, damaged ones are dropped', () => {
  assert.deepEqual(
    parseChatPicks([
      { option: 'model', value: 'sol', used: true },
      { option: 'mode', value: 'plan' },
    ]),
    [
      { option: 'model', value: 'sol', used: true },
      { option: 'mode', value: 'plan', used: false },
    ],
  );
  for (const damaged of [
    undefined,
    'model',
    { option: 'model' },
    JSON.parse('[null]'),
    [{ option: 'model' }],
    [{ option: '', value: 'x' }],
    [{ option: 'model', value: 3 }],
  ]) {
    assert.deepEqual(parseChatPicks(damaged), []);
  }
});

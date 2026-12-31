// Goal: Stacki reads exactly the ACP messages the real adapters send, refuses
// each malformed shape as a value (never a crash), holds every bound, and keeps
// an update kind it does not know as `unknown-update`.
// Methodology: replay lines recorded from @agentclientprotocol/claude-agent-acp
// 0.105.0 and @agentclientprotocol/codex-acp 2.6.0 in the spike
// (test/fixtures/ai/acpTrace.jsonl, paths and accounts redacted), then add
// handwritten OpenCode extension shapes and feed each parser malformed inputs.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import {
  parseAcpLine,
  parseChildSessionUpdate,
  parseInitializeResult,
  parsePermissionRequest,
  parsePromptResult,
  parseReadFileRequest,
  parseSessionListResult,
  parseSessionNotification,
  parseSessionResult,
  parseWriteFileRequest,
} from '#dist/shared/properties/ai/acpWire.js';
import { AI_LIMITS } from '#dist/shared/properties/ai/aiLimits.js';

const fixtures = new Map<string, string>(
  fs
    .readFileSync(path.resolve('test/fixtures/ai/acpTrace.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const entry: unknown = JSON.parse(line);
      assert.ok(typeof entry === 'object' && entry !== null && 'name' in entry && 'line' in entry);
      return [String(entry.name), String(entry.line)];
    }),
);

function message(name: string) {
  const line = fixtures.get(name);
  assert.ok(line !== undefined, `fixture ${name}`);
  const parsed = parseAcpLine(line);
  assert.ok(parsed.ok, `fixture ${name} parses`);
  return parsed.value;
}

/** A message body as an adapter writes it: JSON, where absence can be `null`. */
function fromWire(json: string): unknown {
  return JSON.parse(json);
}

function update(name: string) {
  const parsed = message(name);
  assert.equal(parsed.kind, 'notification');
  assert.ok(parsed.kind === 'notification');
  const notification = parseSessionNotification(parsed.params);
  assert.ok(notification.ok, `${name}: ${notification.ok ? '' : notification.error.message}`);
  return notification.value.update;
}

test('every recorded line is JSON-RPC Stacki understands', () => {
  assert.ok(fixtures.size >= 15);
  for (const [name, line] of fixtures) {
    const parsed = parseAcpLine(line);
    assert.ok(parsed.ok, name);
    if (parsed.value.kind === 'notification' && parsed.value.method === 'session/update') {
      const notification = parseSessionNotification(parsed.value.params);
      assert.ok(notification.ok, name);
      assert.notEqual(notification.value.update.kind, 'unknown-update', `${name} is a known update`);
    }
  }
});

test('initialize answers carry what the host decides by', () => {
  const claude = message('claude-initialize');
  assert.ok(claude.kind === 'result');
  const claudeInit = parseInitializeResult(claude.result);
  assert.ok(claudeInit.ok);
  assert.equal(claudeInit.value.protocolVersion, 1);
  assert.equal(claudeInit.value.loadSession, true);
  assert.equal(claudeInit.value.resumeSession, true);
  // Listing and loading together are what opening a session started outside Stacki needs.
  assert.equal(claudeInit.value.list, true);
  assert.equal(claudeInit.value.images, true);
  const codex = message('codex-initialize');
  assert.ok(codex.kind === 'result');
  const codexInit = parseInitializeResult(codex.result);
  assert.ok(codexInit.ok);
  assert.equal(codexInit.value.agentName, '@agentclientprotocol/codex-acp');
});

test('session/list: the rows Stacki can open, newest first, with the cursor of the next page', () => {
  // The shape claude-agent-acp 0.105.0 answers (acp-agent.js `listSessions`), read from JSON as it arrives, nulls included.
  const page = parseSessionListResult(
    fromWire(
      '{"sessions":[' +
        '{"sessionId":"a1","cwd":"/site","title":"  Fix the hero  ","updatedAt":"2026-12-01T10:00:00.000Z"},' +
        '{"sessionId":"b2","cwd":"/site","title":null,"updatedAt":"not a date"},' +
        '{"sessionId":"c3","cwd":"/site"}' +
        '],"nextCursor":"offset:50"}',
    ),
  );
  assert.ok(page.ok);
  assert.deepEqual(page.value.sessions, [
    { sessionId: 'a1', cwd: '/site', title: 'Fix the hero', updatedAtMs: Date.parse('2026-12-01T10:00:00.000Z') },
    // A title or a time the agent did not give, or gave unreadably, is absent rather than a reason to drop the row.
    { sessionId: 'b2', cwd: '/site', title: undefined, updatedAtMs: undefined },
    { sessionId: 'c3', cwd: '/site', title: undefined, updatedAtMs: undefined },
  ]);
  assert.equal(page.value.nextCursor, 'offset:50');
  const last = parseSessionListResult(fromWire('{"sessions":[],"nextCursor":null}'));
  assert.ok(last.ok);
  assert.equal(last.value.nextCursor, undefined);
});

test('session/list: a bad row is dropped, a bad page is refused, and the bounds hold at the edge', () => {
  const rows = parseSessionListResult({
    sessions: [{ sessionId: '', cwd: '/site' }, { sessionId: 'no-cwd' }, { sessionId: 7, cwd: '/site' }, 'row', { sessionId: 'kept', cwd: '/site' }],
  });
  assert.ok(rows.ok);
  assert.deepEqual(
    rows.value.sessions.map((session) => session.sessionId),
    ['kept'],
  );
  const bad = [
    parseSessionListResult(undefined),
    parseSessionListResult({}),
    parseSessionListResult({ sessions: 'all' }),
    parseSessionListResult({ sessions: [], nextCursor: 5 }),
    parseSessionListResult({ sessions: [], nextCursor: 'x'.repeat(AI_LIMITS.idCharsMax + 1) }),
  ];
  for (const [index, result] of bad.entries()) {
    assert.equal(result.ok, false, `bad page ${index}`);
  }
  const full = Array.from({ length: AI_LIMITS.sessionListPageMax }, (_, index) => ({ sessionId: `s${index}`, cwd: '/site' }));
  assert.ok(parseSessionListResult({ sessions: full }).ok);
  assert.ok(!parseSessionListResult({ sessions: [...full, { sessionId: 'one-more', cwd: '/site' }] }).ok);
  const longId = parseSessionListResult({ sessions: [{ sessionId: 'x'.repeat(AI_LIMITS.idCharsMax + 1), cwd: '/site' }] });
  assert.ok(longId.ok);
  assert.equal(longId.value.sessions.length, 0, 'an id past the bound is a bad row');
});

test('a replayed message of the person keeps its message id, so its turn stays apart from the next', () => {
  const parsed = parseSessionNotification({
    sessionId: 's',
    update: { sessionUpdate: 'user_message_chunk', messageId: 'u1', content: { type: 'text', text: 'Fix the hero' } },
  });
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value.update, {
    kind: 'message',
    role: 'user',
    content: { kind: 'text', text: 'Fix the hero' },
    parent: undefined,
    childSession: undefined,
    message: 'u1',
  });
});

// OpenCode child-session metadata/notification shapes are handwritten from the extension contract, not recorded fixtures.
test('OpenCode child-session metadata and child_update payloads are parsed independently', () => {
  const metadata = { id: 'child', parentID: 'parent', depth: 1, title: 'Explore' };
  const tool = parseSessionNotification({
    sessionId: 's',
    update: { sessionUpdate: 'tool_call_update', toolCallId: 'call', _meta: { 'opencode/child-session': metadata } },
  });
  assert.ok(tool.ok);
  assert.ok(tool.value.update.kind === 'tool-call-update');
  assert.deepEqual(tool.value.update.call.childSession, metadata);
  const messageUpdate = parseSessionNotification({
    sessionId: 's',
    update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hello' }, _meta: { 'opencode/child-session': metadata } },
  });
  assert.ok(messageUpdate.ok);
  assert.ok(messageUpdate.value.update.kind === 'message');
  assert.deepEqual(messageUpdate.value.update.childSession, metadata);
  const malformed = parseSessionNotification({
    sessionId: 's',
    update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hello' }, _meta: { 'opencode/child-session': { ...metadata, depth: -1 } } },
  });
  assert.ok(malformed.ok);
  assert.ok(malformed.value.update.kind === 'message');
  assert.equal(malformed.value.update.childSession, undefined);
  const absent = parseSessionNotification({
    sessionId: 's',
    update: { sessionUpdate: 'tool_call', toolCallId: 'call' },
  });
  assert.ok(absent.ok);
  assert.ok(absent.value.update.kind === 'tool-call');
  assert.equal(absent.value.update.call.childSession, undefined);

  assert.deepEqual(
    parseChildSessionUpdate({
      type: 'status',
      rootSessionId: 'root',
      childSessionId: 'child',
      parentSessionId: 'parent',
      depth: 1,
      title: 'Explore',
      status: 'failed',
      error: 'could not read',
    }),
    {
      ok: true,
      value: {
        type: 'status',
        rootSessionId: 'root',
        childSessionId: 'child',
        parentSessionId: 'parent',
        depth: 1,
        title: 'Explore',
        status: 'failed',
        error: 'could not read',
      },
    },
  );
  const updatePayload = { sessionId: 'child', cwd: '/workspace', custom: { ready: true } };
  const parsedUpdate = parseChildSessionUpdate({
    type: 'update',
    rootSessionId: 'root',
    childSessionId: 'child',
    parentSessionId: 'parent',
    depth: 0,
    update: updatePayload,
  });
  assert.ok(parsedUpdate.ok);
  assert.deepEqual(parsedUpdate.value.type === 'update' ? parsedUpdate.value.update : undefined, updatePayload, 'the update payload is preserved');
  for (const payload of [
    { type: 'status', rootSessionId: 'r', childSessionId: 'c', parentSessionId: 'p', depth: -1, status: 'running' },
    { type: 'status', rootSessionId: 'r', childSessionId: 'c', parentSessionId: 'p', depth: 1, status: 'unknown' },
    { type: 'update', rootSessionId: 'r', childSessionId: '', parentSessionId: 'p', depth: 1 },
    { type: 'update', rootSessionId: 'r', childSessionId: 'c', parentSessionId: 'p', depth: 1, update: 'not an object' },
  ]) {
    assert.equal(parseChildSessionUpdate(payload).ok, false);
  }
});

test('a new session lists its modes and its select options, model and mode among them', () => {
  for (const agent of ['claude', 'codex']) {
    const answer = message(`${agent}-session-new`);
    assert.ok(answer.kind === 'result');
    const session = parseSessionResult(answer.result, undefined);
    assert.ok(session.ok, agent);
    assert.ok(session.value.sessionId.length > 0);
    assert.ok(session.value.modes.length >= 3);
    const categories = session.value.options.map((option) => option.category);
    assert.ok(categories.includes('mode'), agent);
    assert.ok(categories.includes('model'), agent);
    for (const option of session.value.options) {
      assert.ok(option.choices.some((choice) => choice.value === option.currentValue) || option.choices.length > 0, `${agent} ${option.id}`);
    }
  }
});

test('tool calls: diffs, streamed output, exit codes and subagents', () => {
  const diff = update('codex-tool_call-diff');
  assert.ok(diff.kind === 'tool-call');
  assert.equal(diff.call.toolKind, 'edit');
  const content = diff.call.content?.[0];
  assert.ok(content?.kind === 'diff');
  assert.equal(content.oldText, 'line one\nline two\n');
  assert.equal(content.newText, 'line one\nline 2\n');
  const output = update('codex-tool_call_update-output');
  assert.ok(output.kind === 'tool-call-update');
  assert.ok((output.call.outputDelta ?? '').length > 0);
  const subagent = update('codex-tool_call-subagent');
  assert.ok(subagent.kind === 'tool-call');
  assert.match(subagent.call.title ?? '', /subagent/i);
  const executed = update('codex-tool_call-execute');
  assert.ok(executed.kind === 'tool-call');
  assert.equal(executed.call.toolKind, 'execute');
  // Claude marks a subagent's calls with the call they run under.
  const nested = parseSessionNotification({
    sessionId: 's',
    update: {
      sessionUpdate: 'tool_call',
      toolCallId: 'child',
      title: 'Read',
      kind: 'read',
      status: 'pending',
      _meta: { claudeCode: { parentToolUseId: 'parent' } },
    },
  });
  assert.ok(nested.ok);
  assert.ok(nested.value.update.kind === 'tool-call');
  assert.equal(nested.value.update.call.parent, 'parent');
});

test('permission requests and the end of a prompt', () => {
  const request = message('codex-request-permission');
  assert.ok(request.kind === 'request');
  assert.equal(request.id, 0, 'a request id may be zero');
  const permission = parsePermissionRequest(request.params);
  assert.ok(permission.ok);
  assert.deepEqual(
    permission.value.options.map((option) => option.kind),
    ['allow_once', 'allow_always', 'reject_once'],
  );
  const end = message('codex-prompt-end');
  assert.ok(end.kind === 'result');
  const stop = parsePromptResult(end.result);
  assert.ok(stop.ok);
  assert.equal(stop.value.stopReason, 'end_turn');
  const auth = message('claude-prompt-auth-required');
  assert.ok(auth.kind === 'error');
  assert.equal(auth.code, -32000);
});

test('usage, commands and config updates', () => {
  const usage = update('codex-usage_update');
  assert.ok(usage.kind === 'usage');
  assert.ok(usage.size > usage.used);
  const commands = update('claude-available_commands_update');
  assert.ok(commands.kind === 'commands');
  assert.ok(commands.commands.length > 0);
  const config = update('codex-config_option_update');
  assert.ok(config.kind === 'config');
  assert.ok(config.options.some((option) => option.id === 'mode' && option.currentValue === 'read-only'));
});

test('an update kind Stacki does not know is kept, named, as unknown-update', () => {
  const parsed = parseSessionNotification({ sessionId: 's', update: { sessionUpdate: 'hologram_update', depth: 3 } });
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value.update, { kind: 'unknown-update', sessionUpdate: 'hologram_update' });
  const content = parseSessionNotification({ sessionId: 's', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'audio', data: 'x' } } });
  assert.ok(content.ok);
  assert.ok(content.value.update.kind === 'message');
  assert.deepEqual(content.value.update.content, { kind: 'other', type: 'audio' });
});

test('malformed envelopes are refused as values', () => {
  assert.deepEqual(parseAcpLine('{not json').ok, false);
  const notRpc = parseAcpLine('{"id":1,"result":{}}');
  assert.ok(!notRpc.ok);
  assert.equal(notRpc.error.code, 'not-json-rpc');
  const noId = parseAcpLine('{"jsonrpc":"2.0","result":{}}');
  assert.ok(!noId.ok);
  assert.equal(noId.error.code, 'bad-shape');
  const badError = parseAcpLine('{"jsonrpc":"2.0","id":1,"error":{"code":"x"}}');
  assert.ok(!badError.ok);
  const longMethod = parseAcpLine(JSON.stringify({ jsonrpc: '2.0', method: 'm'.repeat(AI_LIMITS.idCharsMax + 1) }));
  assert.ok(!longMethod.ok);
  assert.throws(() => parseAcpLine('x'.repeat(AI_LIMITS.lineBytesMax + 1)), /bounds a line/);
});

test('each malformed payload shape is refused, and bounds hold at the edge', () => {
  const bad = [
    parseSessionNotification(undefined),
    parseSessionNotification({ update: { sessionUpdate: 'plan', entries: [] } }),
    parseSessionNotification({ sessionId: 's', update: { sessionUpdate: 'plan', entries: 'none' } }),
    parseSessionNotification({ sessionId: 's', update: { sessionUpdate: 'plan', entries: [{ content: 'x', status: 'done', priority: 'high' }] } }),
    parseSessionNotification({ sessionId: 's', update: { sessionUpdate: 'tool_call', title: 'no id' } }),
    parseSessionNotification({ sessionId: 's', update: { sessionUpdate: 'usage_update', used: -1, size: 10 } }),
    parseSessionNotification({
      sessionId: 's',
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'x'.repeat(AI_LIMITS.textCharsMax + 1) } },
    }),
    parsePermissionRequest({ sessionId: 's', toolCall: { toolCallId: 'c' }, options: [] }),
    parsePermissionRequest({ sessionId: 's', toolCall: { toolCallId: 'c' }, options: [{ optionId: 'a', name: 'A', kind: 'maybe' }] }),
    parsePromptResult({ stopReason: 'tired' }),
    parseInitializeResult({ protocolVersion: '1' }),
    parseReadFileRequest({ sessionId: 's' }),
    parseWriteFileRequest({ sessionId: 's', path: 'a', content: 'x'.repeat(AI_LIMITS.fileCharsMax + 1) }),
  ];
  for (const [index, result] of bad.entries()) {
    assert.equal(result.ok, false, `bad shape ${index}`);
  }
  const plan = Array.from({ length: AI_LIMITS.planEntriesMax }, () => ({ content: 'step', status: 'pending', priority: 'low' }));
  assert.ok(parseSessionNotification({ sessionId: 's', update: { sessionUpdate: 'plan', entries: plan } }).ok);
  assert.ok(!parseSessionNotification({ sessionId: 's', update: { sessionUpdate: 'plan', entries: [...plan, plan[0]] } }).ok);
  // One unreadable content item is skipped, as the spec allows, not the whole call.
  const skipped = parseSessionNotification({
    sessionId: 's',
    update: { sessionUpdate: 'tool_call', toolCallId: 'c', title: 't', content: [{ type: 'hologram' }, { type: 'terminal', terminalId: 't1' }] },
  });
  assert.ok(skipped.ok);
  assert.ok(skipped.value.update.kind === 'tool-call');
  assert.equal(skipped.value.update.call.content?.length, 1);
});

// Gemini CLI's own ACP server (0.72.0) reports session models in the protocol's unstable `models` field, beside session
// modes, and its MCP kinds in `mcpCapabilities`. Shapes written from packages/cli/src/acp/acpUtils.ts, not recorded.
test('session models and MCP capabilities: read when present, empty when absent, refused when malformed', () => {
  const session = parseSessionResult(
    {
      sessionId: 'g1',
      modes: { currentModeId: 'default', availableModes: [{ id: 'default', name: 'Default' }] },
      models: {
        currentModelId: 'gemini-2.5-pro',
        availableModels: [
          { modelId: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', description: 'Capable' },
          { modelId: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
        ],
      },
    },
    undefined,
  );
  assert.ok(session.ok);
  assert.equal(session.value.currentModelId, 'gemini-2.5-pro');
  assert.deepEqual(
    session.value.models.map((model) => [model.id, model.description]),
    [
      ['gemini-2.5-pro', 'Capable'],
      ['gemini-2.5-flash', undefined],
    ],
  );
  const none = parseSessionResult({ sessionId: 'c1' }, undefined);
  assert.ok(none.ok);
  assert.deepEqual(none.value.models, []);
  assert.equal(none.value.currentModelId, undefined);
  assert.ok(!parseSessionResult({ sessionId: 'g1', models: { availableModels: [{ name: 'no id' }] } }, undefined).ok, 'a model without an id');
  // The models are the person's own catalog: a long one is read whole, never refused (AGENTS.md rule 11).
  const many = Array.from({ length: 1_000 }, (_, index) => ({ modelId: `m${index}`, name: `M${index}` }));
  const manyModels = parseSessionResult({ sessionId: 'g1', models: { availableModels: many } }, undefined);
  assert.ok(manyModels.ok, 'a thousand models');
  assert.equal(manyModels.value.models.length, 1_000);
  const initialize = parseInitializeResult({ protocolVersion: 1, agentCapabilities: { mcpCapabilities: { http: true, sse: false } } });
  assert.ok(initialize.ok);
  assert.deepEqual(initialize.value.mcp, { http: true, sse: false });
  const bare = parseInitializeResult({ protocolVersion: 1 });
  assert.ok(bare.ok);
  assert.deepEqual(bare.value.mcp, { http: false, sse: false }, 'an agent that names no MCP kinds is given stdio servers only');
});

// OpenCode reports every model of every connected provider as one `select` option (flowtricks/stacki#169: 852 of them).
// A cap below the catalog refused the option, and the skip-invalid list dropped it, so the model picker came up empty.
// Shape written from the issue's report of `opencode acp`, not recorded: values are `provider/model`, names
// `Provider / Model`.
function openCodeModels(count: number) {
  const providers = [
    ['kilo', 'Kilo'],
    ['openrouter', 'OpenRouter'],
    ['google-vertex', 'Google Vertex'],
    ['nvidia', 'NVIDIA'],
  ] as const;
  return Array.from({ length: count }, (_, index) => {
    const [id, name] = providers[index % providers.length] ?? providers[0];
    return { value: `${id}/model-${index}`, name: `${name} / Model ${index}` };
  });
}

test('a model option with far more choices than any old cap is read whole, flat or grouped', () => {
  const choices = openCodeModels(900);
  const select = { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: choices[899]?.value };
  const flat = parseSessionResult({ sessionId: 'o1', configOptions: [{ ...select, options: choices }] }, undefined);
  assert.ok(flat.ok, flat.ok ? '' : flat.error.message);
  const model = flat.value.options.find((option) => option.id === 'model');
  assert.ok(model !== undefined, 'the model option is kept');
  assert.equal(model.choices.length, 900);
  assert.deepEqual(
    model.choices.map((choice) => choice.value),
    choices.map((choice) => choice.value),
    'in the order sent',
  );
  // The spec's grouped form: choices nested under `{ group, name, options }`. Flattened in order, still whole.
  const grouped = [0, 1].map((half) => ({ group: `g${half}`, name: `Group ${half}`, options: choices.slice(half * 450, half * 450 + 450) }));
  const nested = parseSessionNotification({
    sessionId: 'o1',
    update: { sessionUpdate: 'config_option_update', configOptions: [{ ...select, options: grouped }] },
  });
  assert.ok(nested.ok, nested.ok ? '' : nested.error.message);
  assert.ok(nested.value.update.kind === 'config');
  assert.equal(nested.value.update.options[0]?.choices.length, 900);
  assert.equal(nested.value.update.options[0]?.choices[899]?.value, choices[899]?.value);
});

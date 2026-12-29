// Goal: a release says when the AI panel's pinned adapters or minimum CLI versions trail the latest
// models, and never stops for it: no network, a missing page or a changed answer is one line each.
// Methodology: the pure readers get real shapes of agentRegistry.ts, Claude Code's changelog and
// Codex's models.json, and agentPinWarnings gets a fetcher that answers from memory. Nothing here
// uses the network, so what the check would say today is never part of a suite.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ADAPTERS } from '#dist/electron/handlers/ai/agentRegistry.js';
import { agentPinWarnings, claudeModelsAfter, codexModels, isOlder, readAgentPins, type AgentPin } from '../../../scripts/release/agentPins.mts';
import type { HttpFetcher } from '../../../scripts/release/releaseCommands.mts';

const CHANGELOG = [
  '# Changelog',
  '## 2.2.1\n- Fixed Opus 6 in the menu',
  '## 2.2.0\n- Added Claude Opus 6 (`claude-opus-6`); Sonnet 5.6 stays',
  '## 2.1.355\n- Fixed a crash',
  '## 2.1.354\n- Added Claude Opus 5.6 and Claude Sonnet 5.6',
].join('\n\n');

const PINS: readonly AgentPin[] = [
  { agent: 'claude', packageName: 'claude-adapter', version: '0.120.1', cliVersionMin: '2.1.355' },
  { agent: 'codex', packageName: 'codex-adapter', version: '2.18.0', cliVersionMin: '0.177.3' },
];

const models = (...names: readonly string[]): string =>
  JSON.stringify({ models: [...names.map((name) => ({ display_name: name, visibility: 'list' })), { display_name: 'Internal', visibility: 'hide' }] });

/** Answers each address whose text contains a key; anything else is a page that is not there. */
function answering(pages: Readonly<Record<string, string>>): HttpFetcher {
  return (request) => {
    const page = Object.entries(pages).find(([part]) => request.url.includes(part))?.[1];
    return Promise.resolve({ ok: true, value: { status: page === undefined ? 404 : 200, body: page ?? '', location: undefined } });
  };
}

const CURRENT = {
  'claude-adapter/latest': '{"version":"0.120.1"}',
  'codex-adapter/latest': '{"version":"2.18.0"}',
  '@openai/codex/latest': '{"version":"0.190.0"}',
  'CHANGELOG.md': CHANGELOG.slice(CHANGELOG.indexOf('## 2.1.355')),
  'rust-v0.190.0': models('GPT-6.3-Astra', 'GPT-6.2-Sol'),
  'rust-v0.177.3': models('GPT-6.3-Astra', 'GPT-6.2-Sol', 'GPT-5'),
} as const;

test('the pins are read as the app has them', () => {
  const pins = readAgentPins(readFileSync('electron/handlers/ai/agentRegistry.ts', 'utf8'));
  for (const pin of pins) {
    const { packageName, version, cliVersionMin } = ADAPTERS[pin.agent];
    assert.deepEqual(pin, { agent: pin.agent, packageName, version, cliVersionMin });
  }
  assert.deepEqual(pins.map((pin) => pin.agent).sort(), Object.keys(ADAPTERS).sort());
  assert.throws(() => readAgentPins('export const ADAPTERS = {};'), /pins claude/);
});

test('only models a newer version brought count', () => {
  assert.deepEqual(claudeModelsAfter(CHANGELOG, '2.1.355'), ['Opus 6']);
  assert.deepEqual(claudeModelsAfter(CHANGELOG, '2.2.1'), []);
  assert.deepEqual(codexModels(models('A', 'B')), { ok: true, value: ['A', 'B'] });
  assert.ok(!codexModels('{"models":{}}').ok);
  assert.ok(!codexModels('{"models":[7]}').ok);
  assert.ok(!codexModels('not json').ok);
  assert.ok(isOlder('2.9.0', '2.10.0'));
  assert.ok(!isOlder('2.10.0', '2.10.0'));
});

test('nothing is said while every pin is current, and each one that trails gets its line', async () => {
  assert.deepEqual(await agentPinWarnings(PINS, answering(CURRENT)), []);
  const behind = {
    ...CURRENT,
    'claude-adapter/latest': '{"version":"0.121.0"}',
    'CHANGELOG.md': CHANGELOG,
    'rust-v0.190.0': models('GPT-7', 'GPT-6.3-Astra'),
  };
  const lines = await agentPinWarnings(PINS, answering(behind));
  assert.equal(lines.length, 3);
  assert.match(lines[0] ?? '', /claude-adapter is pinned at 0\.120\.1; npm has 0\.121\.0/);
  assert.match(lines[1] ?? '', /cliVersionMin 2\.1\.355 is older than Opus 6,/);
  assert.match(lines[2] ?? '', /cliVersionMin 0\.177\.3 is older than GPT-7,/);
});

test('without a network, or with a page that is gone, it says so and nothing throws', async () => {
  const offline: HttpFetcher = () => Promise.resolve({ ok: false, error: { code: 'http-failed', message: 'fetch failed' } });
  assert.deepEqual(await agentPinWarnings(PINS, offline), ['claude: not checked (fetch failed)', 'codex: not checked (fetch failed)']);
  const lines = await agentPinWarnings(PINS, answering({ ...CURRENT, 'rust-v0.177.3': 'moved' }));
  assert.equal(lines.length, 1);
  assert.match(lines[0] ?? '', /^codex: not checked/);
});

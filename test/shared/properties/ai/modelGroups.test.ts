// Goal: "More models" groups OpenCode's catalog by provider the way flowtricks/stacki#169 asks, and leaves every
// other agent's list exactly as it was. Grouping keys on the value's provider part, headings come from the name's
// provider half (else the key), rows lose the provider prefix, the agent's order is kept (first-seen groups, models
// in the order sent), and no model is dropped or changed however long the catalog is.
// Methodology: an OpenCode-shaped fixture (values `provider/model`, names `Provider / Model`, providers interleaved,
// one provider whose names carry no provider half) and Claude Code's real choices from the recorded trace go through
// the pure grouping; then the edges: no-slash values among grouped ones, an empty model half, a leading slash.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterModelChoices, groupModelsByProvider } from '#dist/shared/properties/ai/modelGroups.js';

const choice = (value: string, name: string) => ({ value, name, description: undefined });

test('an OpenCode catalog is grouped by provider, in first-seen order, each group in the order sent', () => {
  const choices = [
    choice('opencode/big-pickle', 'OpenCode Zen / Big Pickle'),
    choice('openrouter/anthropic/claude-sonnet-5.5', 'OpenRouter / Claude Sonnet 5.5'),
    choice('kilo/z-ai/glm-5', 'Kilo / GLM 5'),
    choice('openrouter/openai/gpt-5.5', 'OpenRouter / GPT 5.5'),
    choice('opencode/grok-code', 'OpenCode Zen / Grok Code Fast'),
    choice('starta/house-model', 'House model'),
    choice('kilo/qwen/qwen3-coder', 'Kilo / Qwen3 Coder'),
  ];
  const groups = groupModelsByProvider(choices);
  assert.deepEqual(
    groups.map((group) => [group.key, group.heading, group.models.map((model) => model.label)]),
    [
      ['opencode', 'OpenCode Zen', ['Big Pickle', 'Grok Code Fast']],
      ['openrouter', 'OpenRouter', ['Claude Sonnet 5.5', 'GPT 5.5']],
      ['kilo', 'Kilo', ['GLM 5', 'Qwen3 Coder']],
      // A provider whose names carry no `Provider / ` half: headed by its key, the row keeps its whole name.
      ['starta', 'starta', ['House model']],
    ],
  );
  // The value is never touched: choosing a row sends the full `provider/model`, nested slashes and all.
  assert.deepEqual(groups.flatMap((group) => group.models.map((model) => model.value)).sort(), choices.map((entry) => entry.value).sort());
  assert.equal(groups[1]?.models[0]?.value, 'openrouter/anthropic/claude-sonnet-5.5');
});

test('a catalog far larger than any old cap is grouped whole', () => {
  const providers = ['kilo', 'openrouter', 'google-vertex', 'nvidia', 'opencode', 'starta'];
  const choices = Array.from({ length: 852 }, (_, index) => {
    const provider = providers[index % providers.length] ?? 'kilo';
    return choice(`${provider}/model-${index}`, `${provider.toUpperCase()} / Model ${index}`);
  });
  const groups = groupModelsByProvider(choices);
  assert.equal(groups.length, providers.length);
  assert.equal(
    groups.reduce((total, group) => total + group.models.length, 0),
    852,
  );
  assert.deepEqual(
    groups.map((group) => group.key),
    providers,
  );
  for (const group of groups) {
    const numbers = group.models.map((model) => Number(model.label.replace('Model ', '')));
    assert.deepEqual(
      numbers,
      [...numbers].sort((left, right) => left - right),
      `${group.key ?? ''}: in the order sent`,
    );
  }
});

test('an agent whose values name no provider keeps one headingless list, unchanged', () => {
  // Claude Code, Codex and Gemini name models with bare ids.
  const choices = [
    choice('default', 'Default (recommended)'),
    choice('opus', 'Opus'),
    choice('sonnet[1m]', 'Sonnet (1M context)'),
    choice('haiku', 'Haiku / fast'),
  ];
  const groups = groupModelsByProvider(choices);
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.key, undefined);
  assert.equal(groups[0]?.heading, undefined);
  assert.deepEqual(
    groups[0]?.models.map((model) => [model.value, model.label]),
    choices.map((entry) => [entry.value, entry.name]),
    'a ` / ` in a bare id’s name is left alone',
  );
  assert.deepEqual(groupModelsByProvider([]), []);
});

test('the picker filter keeps one provider, searches every word across name and value, and never reorders', () => {
  const choices = [
    choice('opencode/big-pickle', 'OpenCode Zen / Big Pickle'),
    choice('kilo/z-ai/glm-5-flash', 'Kilo / GLM 5 Flash'),
    choice('nvidia/glm-5', 'NVIDIA / GLM 5'),
    choice('kilo/qwen3-coder', 'Kilo / Qwen3 Coder'),
    choice('plain', 'Plain'),
  ];
  const values = (kept: readonly { readonly value: string }[]) => kept.map((entry) => entry.value);
  // No provider and a blank search keep the whole catalog, in the order sent.
  assert.deepEqual(
    values(filterModelChoices(choices, { provider: undefined, query: '  ' })),
    choices.map((entry) => entry.value),
  );
  // One provider keeps only its models; the headingless choice is another provider's, so it goes too.
  assert.deepEqual(values(filterModelChoices(choices, { provider: 'kilo', query: '' })), ['kilo/z-ai/glm-5-flash', 'kilo/qwen3-coder']);
  // Every word must appear somewhere in the name or the value, in any case, in any order.
  assert.deepEqual(values(filterModelChoices(choices, { provider: undefined, query: 'flash GLM' })), ['kilo/z-ai/glm-5-flash']);
  assert.deepEqual(values(filterModelChoices(choices, { provider: undefined, query: 'nvidia glm' })), ['nvidia/glm-5']);
  // The search runs inside the chosen provider only: the same words find nothing in another provider.
  assert.deepEqual(values(filterModelChoices(choices, { provider: 'opencode', query: 'glm' })), []);
  // A headingless list (an agent naming no providers) is searched the same way.
  const bare = [choice('opus', 'Opus'), choice('sonnet[1m]', 'Sonnet (1M context)')];
  assert.deepEqual(values(filterModelChoices(bare, { provider: undefined, query: '1m context' })), ['sonnet[1m]']);
});

test('edges: bare ids among grouped ones, an empty model half, a value starting with a slash', () => {
  const groups = groupModelsByProvider([choice('kilo/a', 'Kilo / '), choice('plain', 'Plain'), choice('/odd', 'Odd'), choice('kilo/b', 'Kilo / B')]);
  assert.deepEqual(
    groups.map((group) => [group.key, group.heading, group.models.map((model) => model.label)]),
    [
      ['kilo', 'Kilo', ['Kilo / ', 'B']],
      [undefined, undefined, ['Plain', 'Odd']],
    ],
  );
});

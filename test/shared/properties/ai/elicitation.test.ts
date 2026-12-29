// Goal: an OpenCode question form (single-choice, multi-choice and their free-text companions) is
// parsed into Stacki's form model and its answers are validated against that model; forms of a
// shape the model cannot represent are refused as a value, so the agent cancels the question.
// Methodology: feed parseElicitationRequest the requestedSchema shapes OpenCode 2.x sends for its
// question tool, then parse and match answers through the public parsers, valid and invalid alike.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchesElicitationForm, parseElicitationAnswer, parseElicitationForm, parseElicitationRequest } from '#dist/shared/properties/ai/elicitation.js';

/** The schema OpenCode sends for two questions: one multi-choice with a custom companion, one single-choice. */
const openCodeRequest = {
  mode: 'form',
  sessionId: 'ses_123',
  toolCallId: 'call_1',
  message: 'Which fruits, and which season?',
  requestedSchema: {
    type: 'object',
    properties: {
      q0: {
        type: 'array',
        title: 'Fruits',
        description: 'Which fruits do you like?',
        items: {
          anyOf: [
            { const: 'apple', title: 'Apple', description: 'Crisp' },
            { const: 'banana', title: 'Banana' },
          ],
        },
      },
      q0_custom: { type: 'string', title: 'Fruits (other)', description: 'Add your own answer' },
      q1: {
        type: 'string',
        title: 'Season',
        description: 'Which season do you like best?',
        oneOf: [
          { const: 'summer', title: 'Summer' },
          { const: 'winter', title: 'Winter' },
        ],
      },
      q1_custom: { type: 'string', title: 'Season (other)', description: 'Type your own answer' },
    },
    required: [],
  },
};

function parsedOpenCodeForm() {
  const parsed = parseElicitationRequest(openCodeRequest);
  assert.ok(parsed.ok, parsed.ok ? '' : parsed.error);
  return parsed.value.form;
}

test('an OpenCode question form parses: multi-choice flagged, companions stay plain text fields', () => {
  const form = parsedOpenCodeForm();
  assert.equal(form.message, 'Which fruits, and which season?');
  assert.deepEqual(
    form.fields.map((field) => field.id),
    ['q0', 'q0_custom', 'q1', 'q1_custom'],
  );
  const fruits = form.fields[0];
  assert.equal(fruits?.multiple, true);
  assert.deepEqual(
    fruits?.choices?.map((choice) => choice.value),
    ['apple', 'banana'],
  );
  assert.equal(fruits?.choices?.[0]?.description, 'Crisp');
  assert.equal(form.fields[1]?.multiple, undefined);
  assert.equal(form.fields[2]?.multiple, undefined);
});

test('a multi-choice field over plain enum items parses too', () => {
  const parsed = parseElicitationRequest({
    mode: 'form',
    sessionId: 'ses_1',
    message: 'Pick toppings',
    requestedSchema: {
      type: 'object',
      properties: { q0: { type: 'array', title: 'Toppings', items: { enum: ['cheese', 'ham'] } } },
      required: ['q0'],
    },
  });
  assert.ok(parsed.ok, parsed.ok ? '' : parsed.error);
  assert.equal(parsed.value.form.fields[0]?.multiple, true);
  assert.equal(parsed.value.form.fields[0]?.required, true);
});

test('answers match the form: arrays for multi-choice, strings elsewhere, companions included', () => {
  const form = parsedOpenCodeForm();
  assert.equal(matchesElicitationForm(form, { q0: ['apple', 'banana'], q1: 'summer' }), true);
  assert.equal(matchesElicitationForm(form, { q0_custom: 'pear', q1_custom: 'spring' }), true);
  assert.equal(matchesElicitationForm(form, {}), true, 'every field is optional here');
  assert.equal(matchesElicitationForm(form, { q0: 'apple' }), false, 'a string is not a multi-choice answer');
  assert.equal(matchesElicitationForm(form, { q1: ['summer'] }), false, 'an array is not a single-choice answer');
  assert.equal(matchesElicitationForm(form, { q0: ['apple', 'apple'] }), false, 'a duplicate selection is refused');
  assert.equal(matchesElicitationForm(form, { q0: ['pear'] }), false, 'an unoffered choice is refused');
  assert.equal(matchesElicitationForm(form, { q9: 'apple' }), false, 'an unknown field is refused');
});

test('a required multi-choice field needs at least one offered value', () => {
  const form = parseElicitationForm({
    message: 'Pick at least one',
    fields: [
      {
        id: 'q0',
        label: 'Fruits',
        required: true,
        multiple: true,
        choices: [{ value: 'apple', label: 'Apple' }],
      },
    ],
  });
  assert.equal(matchesElicitationForm(form, { q0: ['apple'] }), true);
  assert.equal(matchesElicitationForm(form, { q0: [] }), false);
  assert.equal(matchesElicitationForm(form, {}), false);
});

test('a form stored before multi-choice existed still parses, as single-valued', () => {
  const form = parseElicitationForm({
    message: 'Grid or list?',
    fields: [{ id: 'layout', label: 'Layout', required: true, choices: [{ value: 'grid', label: 'Grid' }] }],
  });
  assert.equal(form.fields[0]?.multiple, undefined);
  assert.equal(matchesElicitationForm(form, { layout: 'grid' }), true);
});

test('a parsed answer keeps multi-choice arrays and refuses malformed values', () => {
  const answer = parseElicitationAnswer({ kind: 'submit', values: { q0: ['apple', 'banana'], q1: 'summer' } });
  assert.deepEqual(answer, { kind: 'submit', values: { q0: ['apple', 'banana'], q1: 'summer' } });
  assert.throws(() => parseElicitationAnswer({ kind: 'submit', values: { q0: [1] } }));
  assert.throws(() => parseElicitationAnswer({ kind: 'submit', values: { q0: 1 } }));
});

test('shapes the model cannot represent are refused as values, not asked halfway', () => {
  const refusal = (properties: Record<string, unknown>) => {
    const parsed = parseElicitationRequest({
      mode: 'form',
      sessionId: 'ses_1',
      message: 'Question',
      requestedSchema: { type: 'object', properties, required: [] },
    });
    assert.equal(parsed.ok, false, JSON.stringify(properties));
  };
  refusal({ q0: { type: 'boolean', title: 'Rotate secrets?' } });
  refusal({ q0: { type: 'integer', title: 'How many?' } });
  refusal({ q0: { type: 'array', title: 'Fruits' } });
  refusal({ q0: { type: 'array', title: 'Fruits', items: { type: 'string' } } });
  refusal({ q0: { type: 'string', title: 'Token', _meta: { codex: { isSecret: true } } } });
});

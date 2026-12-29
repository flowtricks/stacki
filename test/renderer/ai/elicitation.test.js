// Goal: a live Codex or OpenCode question sends its selected options and optional text through the
// card: one value for a single-choice field, an array for a multi-choice field (OpenCode).
// Method: mount the real card in jsdom, submit real form controls, and check its closed state.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTranscript } = require('../../helpers/aiTranscriptDom.js');

const {
  modules: { ElicitationCard },
  React,
  act,
  createRoot,
  window: dom,
} = loadTranscript('aiElicitation', ["export { ElicitationCard } from './src/features/ai/transcript/ElicitationCard';"]);
global.FormData = dom.FormData;

const item = {
  kind: 'elicitation',
  id: 1,
  turn: `t${'1'.repeat(16)}`,
  request: `e${'1'.repeat(24)}`,
  form: {
    message: 'Codex needs your input to continue.',
    fields: [
      {
        id: 'layout',
        label: 'Grid or list?',
        required: true,
        choices: [
          { value: 'grid', label: 'Grid' },
          { value: 'list', label: 'List' },
        ],
      },
      { id: 'note', label: 'Additional answer or note', required: false },
    ],
  },
  outcome: undefined,
};

test('a live form sends field IDs and values, and an answered form is no longer interactive', async () => {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const answers = [];
  const onAnswer = async (value) => answers.push(value);
  try {
    await act(async () => root.render(React.createElement(ElicitationCard, { item, live: true, onAnswer })));
    const form = container.querySelector('form');
    assert.ok(form);
    assert.equal(form.checkValidity(), false, 'a required choice has no automatic answer');
    form.querySelector('input[value="list"]').checked = true;
    form.querySelector('input[name="note"]').value = 'Show one item per row';
    await act(async () => form.requestSubmit());
    assert.deepEqual(answers, [{ kind: 'submit', values: { layout: 'list', note: 'Show one item per row' } }]);
    await act(async () => root.render(React.createElement(ElicitationCard, { item: { ...item, outcome: 'submitted' }, live: true, onAnswer })));
    assert.ok(!container.querySelector('form'));
    assert.match(container.textContent, /Answered/);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

test('a multi-choice field sends every checked value as an array beside the single-choice value', async () => {
  const openCodeItem = {
    ...item,
    form: {
      message: 'Which fruits, and which season?',
      fields: [
        {
          id: 'q0',
          label: 'Fruits',
          required: false,
          multiple: true,
          choices: [
            { value: 'apple', label: 'Apple' },
            { value: 'banana', label: 'Banana' },
          ],
        },
        { id: 'q0_custom', label: 'Fruits (other)', required: false },
        {
          id: 'q1',
          label: 'Season',
          required: false,
          choices: [
            { value: 'summer', label: 'Summer' },
            { value: 'winter', label: 'Winter' },
          ],
        },
      ],
    },
  };
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const answers = [];
  const onAnswer = async (value) => answers.push(value);
  try {
    await act(async () => root.render(React.createElement(ElicitationCard, { item: openCodeItem, live: true, onAnswer })));
    const form = container.querySelector('form');
    assert.ok(form);
    const boxes = form.querySelectorAll('input[type="checkbox"][name="q0"]');
    assert.equal(boxes.length, 2, 'a multi-choice field offers checkboxes, not radios');
    assert.equal(form.querySelectorAll('input[type="radio"][name="q0"]').length, 0);
    boxes[0].checked = true;
    boxes[1].checked = true;
    form.querySelector('input[name="q0_custom"]').value = 'pear';
    form.querySelector('input[value="summer"]').checked = true;
    await act(async () => form.requestSubmit());
    assert.deepEqual(answers, [{ kind: 'submit', values: { q0: ['apple', 'banana'], q0_custom: 'pear', q1: 'summer' } }]);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

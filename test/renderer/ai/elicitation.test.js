// Goal: a live Codex question sends the selected option and optional text through the card.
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

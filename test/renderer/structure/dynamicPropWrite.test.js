// Goal: a value given in a loop item's Settings is written to the item's data file as one step of the editor's
// history, and a value that would add a key the item does not hold (a prop the section leaves out, a field of an object
// prop it leaves out) is written only after Stacki's own confirm dialog says yes. The owner set paddingBottom on a Hero
// section, the key was added to the CMS item without a word, and Undo did not take it back.
// Method: the writer (src/app/shell/dynamicPropWrite.ts) is bundled from source and driven through its public entry
// with a port that holds the data file in memory, answers the confirm dialog as the test says, and records history
// through the editor's own rule (recordCommand, src/app/model/editSteps.ts). Undo and redo run the recorded command the
// way the history does. Each case checks what reached the file, how often the dialog asked, and what the history holds.
const assert = require('node:assert/strict');
const path = require('node:path');
const esbuild = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const FILE = 'src/content/home.json';
const REL = 'content/home.json';
const ORIGIN = { file: FILE, pointer: ['sections', 0] };

const bundle = async (contents, name) => {
  const outfile = path.join(repoPath('node_modules/.stacki-test'), name);
  await esbuild.build({
    stdin: { contents, resolveDir: repoPath('.'), loader: 'ts' },
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    logLevel: 'silent',
  });
  return require(outfile);
};

const startData = () => ({
  sections: [
    { _type: 'hero', heading: 'Hello', paddingTop: 'large', button: { label: 'Go' } },
    { _type: 'cta', label: 'Start' },
  ],
});

const copyOf = (values) => ({
  iterations: [0],
  key: 'hero',
  outcome: { kind: 'component', component: { name: 'Hero', file: 'src/components/Hero.astro' } },
  props: Object.entries(values).map(([name, value]) => ({ name, value, origin: { file: FILE, pointer: [...ORIGIN.pointer, name] } })),
  propsOrigin: ORIGIN,
});

// A window in memory: the file, the dialog's answers in order, the history, the toasts.
function harness(helpers, answers) {
  const state = { data: startData(), writes: 0, asked: [], toasts: [], refreshes: 0 };
  const history = { current: { past: [], future: [], lastPush: 0, lastKey: undefined } };
  let clockMs = 1_000_000;
  const port = {
    read: async (rel) => {
      assert.equal(rel, REL, 'the item’s own data file is read');
      return { ok: true, value: structuredClone(state.data) };
    },
    write: async (rel, data) => {
      assert.equal(rel, REL, 'the item’s own data file is written');
      state.writes += 1;
      state.data = structuredClone(data);
      return { ok: true, value: undefined };
    },
    confirm: async (question) => {
      state.asked.push(question);
      const answer = answers.shift();
      assert.notEqual(answer, undefined, `the test answers every question it is asked: ${question.title}`);
      return answer;
    },
    record: (command) => {
      // Ten seconds apart: no burst folds two cases together unless a case says so.
      clockMs += 10_000;
      helpers.recordCommand(history, command, clockMs);
    },
    toast: (message) => state.toasts.push(message),
    refresh: () => {
      state.refreshes += 1;
    },
  };
  const undo = async () => {
    const entry = history.current.past.pop();
    assert.ok(entry, 'there is a step to undo');
    history.current.future.push(entry);
    await entry.undo();
  };
  const redo = async () => {
    const entry = history.current.future.pop();
    assert.ok(entry, 'there is a step to redo');
    history.current.past.push(entry);
    await entry.redo();
  };
  const writer = helpers.createDynamicPropWriter(port, helpers.ENGLISH_TRANSLATE);
  return { state, history, undo, redo, writer };
}

const choice = (value) => ({ type: 'string', value });
const heroCopy = () => copyOf({ heading: 'Hello', paddingTop: 'large', button: { label: 'Go' } });

async function checkCancel(helpers) {
  const run = harness(helpers, [false]);
  await run.writer.write('hero|paddingBottom', { copy: heroCopy(), name: 'paddingBottom', bound: undefined, value: choice('small') });
  assert.equal(run.state.asked.length, 1, 'the first value for a prop the item leaves out asks');
  assert.equal(run.state.asked[0].title, 'Add paddingBottom to this item?');
  assert.ok(run.state.asked[0].body.includes(FILE), 'the question names the file the field goes into');
  assert.equal(run.state.asked[0].confirmLabel, 'Add field');
  assert.equal(run.state.writes, 0, 'Cancel writes nothing');
  assert.deepEqual(run.state.data, startData());
  assert.equal(run.history.current.past.length, 0, 'Cancel records nothing');
}

async function checkConfirmUndoRedo(helpers) {
  const run = harness(helpers, [true]);
  await run.writer.write('hero|paddingBottom', { copy: heroCopy(), name: 'paddingBottom', bound: undefined, value: choice('small') });
  assert.equal(run.state.asked.length, 1);
  assert.equal(run.state.writes, 1, 'Add field writes once');
  assert.equal(run.state.data.sections[0].paddingBottom, 'small', 'the key is added at the item’s place');
  assert.deepEqual(run.state.data.sections[1], startData().sections[1], 'no other item changes');
  assert.equal(run.history.current.past.length, 1, 'the new field is one step');
  assert.deepEqual(run.history.current.past[0].labelRef, { key: 'props.dynamic.undoAdd', params: { name: 'paddingBottom' } });
  await run.undo();
  assert.deepEqual(run.state.data, startData(), 'Undo removes the key: the item is as it was');
  assert.equal(Object.hasOwn(run.state.data.sections[0], 'paddingBottom'), false);
  await run.redo();
  assert.equal(run.state.data.sections[0].paddingBottom, 'small', 'Redo adds it again');
  assert.equal(run.state.asked.length, 1, 'Undo and Redo never ask');
  // Editing the field the step added: no question, its own step, and two undos go back to before the field.
  const added = copyOf({ heading: 'Hello', paddingTop: 'large', button: { label: 'Go' }, paddingBottom: 'small' });
  await run.writer.write('hero|paddingBottom', {
    copy: added,
    name: 'paddingBottom',
    bound: { type: 'expr', value: 'props.paddingBottom' },
    value: choice('large'),
  });
  assert.equal(run.state.asked.length, 1, 'a key the item holds never asks');
  assert.equal(run.state.data.sections[0].paddingBottom, 'large');
  await run.undo();
  assert.equal(run.state.data.sections[0].paddingBottom, 'small', 'the edit is undone first');
  await run.undo();
  assert.deepEqual(run.state.data, startData(), 'then the field goes');
}

async function checkExistingKeys(helpers) {
  const run = harness(helpers, []);
  const bound = { type: 'expr', value: 'props.paddingTop' };
  await run.writer.write('hero|paddingTop', { copy: heroCopy(), name: 'paddingTop', bound, value: choice('small') });
  assert.equal(run.state.asked.length, 0, 'editing a key the item holds never asks');
  assert.equal(run.state.data.sections[0].paddingTop, 'small');
  assert.equal(run.history.current.past.length, 1, 'an edit is a step too');
  assert.deepEqual(run.history.current.past[0].labelRef, { key: 'cms.undo.edit' });
  await run.undo();
  assert.equal(run.state.data.sections[0].paddingTop, 'large', 'Undo puts the old value back');
  await run.redo();
  // Clearing deletes the key, as before, and never asks; Undo brings it back.
  await run.writer.write('hero|paddingTop', { copy: heroCopy(), name: 'paddingTop', bound, value: undefined });
  assert.equal(run.state.asked.length, 0, 'clearing never asks');
  assert.equal(Object.hasOwn(run.state.data.sections[0], 'paddingTop'), false, 'clearing deletes the key');
  await run.undo();
  assert.equal(run.state.data.sections[0].paddingTop, 'small', 'Undo of a clear brings the key back with its value');
  // Clearing a key the item does not hold changes nothing: no write, no step.
  const before = run.state.writes;
  const steps = run.history.current.past.length;
  await run.writer.write('hero|paddingBottom', { copy: heroCopy(), name: 'paddingBottom', bound: undefined, value: undefined });
  assert.equal(run.state.writes, before, 'nothing to clear: nothing written');
  assert.equal(run.history.current.past.length, steps, 'nothing to clear: no step');
  assert.equal(run.state.asked.length, 0);
}

async function checkOneQuestion(helpers) {
  // The text box hands over its text as the dialog takes focus: the second value waits behind the open question.
  let answer;
  const run = harness(helpers, []);
  const asked = [];
  const ready = new Promise((resolve) => {
    run.writer = helpers.createDynamicPropWriter(
      {
        read: async () => ({ ok: true, value: structuredClone(run.state.data) }),
        write: async (_rel, data) => {
          run.state.writes += 1;
          run.state.data = structuredClone(data);
          return { ok: true, value: undefined };
        },
        confirm: (question) => {
          asked.push(question);
          resolve();
          return new Promise((settle) => {
            answer = settle;
          });
        },
        record: (command) => helpers.recordCommand(run.history, command, 5_000_000),
        toast: (message) => run.state.toasts.push(message),
        refresh: () => {},
      },
      helpers.ENGLISH_TRANSLATE,
    );
  });
  const first = run.writer.write('hero|eyebrow', { copy: heroCopy(), name: 'eyebrow', bound: undefined, value: choice('New') });
  await ready;
  await run.writer.write('hero|eyebrow', { copy: heroCopy(), name: 'eyebrow', bound: undefined, value: choice('New arrivals') });
  assert.equal(asked.length, 1, 'one question for one field');
  assert.equal(run.state.writes, 0, 'nothing is written while the question is open');
  answer(true);
  await first;
  assert.equal(run.state.writes, 1, 'one write once the answer is yes');
  assert.equal(run.state.data.sections[0].eyebrow, 'New arrivals', 'the newest value is the one written');
  assert.equal(run.history.current.past.length, 1);
}

async function checkObjectField(helpers) {
  const run = harness(helpers, [true]);
  const bound = { type: 'expr', value: '{ label: props.button.label }' };
  const value = { type: 'expr', value: '{ label: props.button.label, to: "/about" }' };
  await run.writer.write('hero|button', { copy: heroCopy(), name: 'button', bound, value });
  assert.equal(run.state.asked.length, 1, 'a field of an object prop the item leaves out asks too');
  assert.equal(run.state.asked[0].title, 'Add button.to to this item?');
  assert.deepEqual(run.state.data.sections[0].button, { label: 'Go', to: '/about' });
  // Another item changes in the file before Undo: Undo takes back only its own key.
  run.state.data.sections[1].label = 'Begin';
  await run.undo();
  assert.deepEqual(run.state.data.sections[0].button, { label: 'Go' }, 'Undo removes the field it added');
  assert.equal(run.state.data.sections[1].label, 'Begin', 'an edit made elsewhere in the file since is kept');
}

function checkCreatedKeys(helpers) {
  const data = startData();
  const base = ['sections', 0];
  assert.deepEqual(helpers.createdKeysOf(data, base, [{ pointer: [], value: 1 }]), [], 'the item itself is there');
  assert.deepEqual(helpers.createdKeysOf(data, [...base, 'heading'], [{ pointer: [], value: 'Hi' }]), [], 'a key the item holds');
  assert.deepEqual(helpers.createdKeysOf(data, [...base, 'paddingBottom'], [{ pointer: [], value: 'small' }]), [[]], 'a key it does not hold');
  assert.deepEqual(helpers.createdKeysOf(data, [...base, 'paddingBottom'], [{ pointer: [], value: undefined }]), [], 'a removal adds nothing');
  assert.deepEqual(
    helpers.createdKeysOf(
      data,
      [...base, 'button'],
      [
        { pointer: ['label'], value: 'Go on' },
        { pointer: ['to'], value: '/x' },
      ],
    ),
    [['to']],
    'only the new field of an object',
  );
  assert.deepEqual(
    helpers.createdKeysOf(
      data,
      [...base, 'button'],
      [
        { pointer: ['to'], value: '/x' },
        { pointer: ['to'], value: '/y' },
      ],
    ),
    [['to']],
    'a key an earlier edit added is there for the next',
  );
  assert.deepEqual(helpers.createdKeysOf({ list: ['a'] }, ['list', 0], [{ pointer: [], value: 'b' }]), [], 'a place in a list is not a new key');
}

(async () => {
  const helpers = await bundle(
    [
      "export { createDynamicPropWriter, createdKeysOf } from './src/app/shell/dynamicPropWrite';",
      "export { recordCommand } from './src/app/model/editSteps';",
      "export { ENGLISH_TRANSLATE } from './shared/properties/i18n/englishTranslator';",
    ].join('\n'),
    'dynamic-prop-write.cjs',
  );
  checkCreatedKeys(helpers);
  await checkCancel(helpers);
  await checkConfirmUndoRedo(helpers);
  await checkExistingKeys(helpers);
  await checkOneQuestion(helpers);
  await checkObjectField(helpers);
  console.log('dynamicPropWrite: ok');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

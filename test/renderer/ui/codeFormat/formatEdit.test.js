// Goal: a format reaches an editor as the smallest edit: one change per run of differing lines, lines the formatter
// left alone untouched, so the caret on an untouched line stays on it; all changes in ONE transaction, so one Undo
// takes the whole format back; Undo and Redo of a remembered format give back the exact source bytes (the tab view
// would otherwise re-indent them), bounded to the newest formats. Every registry entry draws a vendored brand mark,
// and the blocker and failure words cover every state and code.
// Method: the real formatEdit.ts, editorFormat.ts, formatCode.ts and formatMessages.ts bundled with CodeMirror as the
// app bundles them (esbuild); edits run on a real EditorState with the history extension. Texts include a file with
// no final line break, a format that only changes the last line's break, an empty file and a large file.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { ROOT } = require('../../../helpers/sources.js');

const bundle = (() => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-format-edit-'));
  const output = path.join(directory, 'module.cjs');
  try {
    buildSync({
      stdin: {
        contents: `
          export * from './src/ui/codeFormat/formatEdit';
          export * from './src/ui/codeFormat/editorFormat';
          export { formatBlockerOf, snippetTarget } from './src/ui/codeFormat/formatCode';
          export { formatBlockerText, formatErrorText } from './src/ui/codeFormat/formatMessages';
          export { FORMATTERS, FORMATTER_IDS } from './shared/properties/formatting/formatterRegistry';
          export { FORMAT_ERROR_CODES } from './shared/ipc/formatting';
          export { isBrandSlug } from './src/ui/brandLogos/brandLogoTable';
          export { EditorState, Transaction } from '@codemirror/state';
          export { history, undo, redo } from '@codemirror/commands';
        `,
        resolveDir: ROOT,
        loader: 'ts',
      },
      outfile: output,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      logLevel: 'silent',
      // The bridge reaches window.avb only when called; the words module reads the platform only when called.
      define: { 'window.avb': 'undefined' },
    });
    return require(output);
  } finally {
    delete require.cache[output];
    fs.rmSync(directory, { recursive: true, force: true });
  }
})();

const { formatEditChanges, applied } = bundle;

test('only the runs of differing lines change, in order', () => {
  const before = 'const a = {b:1}\nconst keep = 1\nfunction f( ){return 2}\n';
  const after = 'const a = { b: 1 };\nconst keep = 1\nfunction f() {\n  return 2;\n}\n';
  const changes = formatEditChanges(before, after);
  assert.equal(changes.length, 2);
  assert.equal(applied(before, changes), after);
  assert.ok(!changes.some((change) => before.slice(change.from, change.to).includes('const keep')), 'the untouched line is not replaced');
});

test('edge cases: equal, empty, final break only, everything different', () => {
  assert.deepEqual(formatEditChanges('a\n', 'a\n'), []);
  for (const [before, after] of [
    ['', 'a\n'],
    ['a\n', ''],
    ['a', 'a\n'],
    ['x\ny', 'y\nx\n'],
    ['one\ntwo\nthree', 'ONE\nTWO\nTHREE'],
  ]) {
    assert.equal(applied(before, formatEditChanges(before, after)), after, JSON.stringify([before, after]));
  }
});

test('a large file with one changed line is one small change', () => {
  const lines = Array.from({ length: 20000 }, (_, index) => `const line${index} = ${index};`);
  const before = `${lines.join('\n')}\n`;
  const after = before.replace('const line9000 = 9000;', 'const line9000 = 9000; // formatted');
  const changes = formatEditChanges(before, after);
  assert.equal(changes.length, 1);
  assert.ok(changes[0].to - changes[0].from < 40);
  assert.equal(applied(before, changes), after);
});

test('one transaction is one Undo, and the caret on an untouched line stays there', () => {
  const { EditorState, Transaction, history, undo, redo } = bundle;
  const before = 'a=1\nkeep\nb=2\n';
  const after = 'a = 1;\nkeep\nb = 2;\n';
  let state = EditorState.create({ doc: before, selection: { anchor: before.indexOf('keep') + 2 }, extensions: [history()] });
  const transaction = state.update({ changes: [...formatEditChanges(before, after)], annotations: Transaction.userEvent.of('input.format') });
  state = transaction.state;
  assert.equal(state.doc.toString(), after);
  assert.equal(state.selection.main.head, after.indexOf('keep') + 2);
  const dispatch = (next) => {
    state = next.state;
  };
  assert.equal(undo({ state, dispatch }), true);
  assert.equal(state.doc.toString(), before);
  assert.equal(redo({ state, dispatch }), true);
  assert.equal(state.doc.toString(), after);
});

test('Undo and Redo of a remembered format give back its exact source, newest first, bounded', () => {
  const { withFormatRecord, sourceAfterHistory, FORMAT_RECORDS_MAX } = bundle;
  let records = [];
  for (let index = 0; index < FORMAT_RECORDS_MAX + 3; index += 1) {
    records = withFormatRecord(records, { beforeText: `b${index}`, beforeSource: `B${index}`, afterText: `a${index}`, afterSource: `A${index}` });
  }
  assert.equal(records.length, FORMAT_RECORDS_MAX);
  const last = FORMAT_RECORDS_MAX + 2;
  assert.equal(sourceAfterHistory(records, `a${last}`, `b${last}`), `B${last}`);
  assert.equal(sourceAfterHistory(records, `b${last}`, `a${last}`), `A${last}`);
  assert.equal(sourceAfterHistory(records, 'a0', 'b0'), undefined, 'the oldest fell out');
  assert.equal(sourceAfterHistory(records, `a${last}`, 'typed'), undefined);
});

test('the chord is Shift+Alt+F on the physical key, whatever letter Option types', () => {
  const press = (overrides) => ({ code: 'KeyF', shiftKey: true, altKey: true, ctrlKey: false, metaKey: false, ...overrides });
  assert.equal(bundle.isFormatChord(press({})), true);
  // A Mac types "Ï" for Shift+Option+F; the physical key is still F.
  assert.equal(bundle.isFormatChord({ ...press({}), key: 'Ï' }), true);
  assert.equal(bundle.isFormatChord(press({ shiftKey: false })), false, 'Alt+F is the Files panel');
  assert.equal(bundle.isFormatChord(press({ altKey: false })), false);
  assert.equal(bundle.isFormatChord(press({ metaKey: true })), false);
  assert.equal(bundle.isFormatChord(press({ ctrlKey: true })), false);
  assert.equal(bundle.isFormatChord(press({ code: 'KeyG' })), false);
});

test('the controller runs the mounted editor, and nothing once it is gone', async () => {
  const controller = bundle.createCodeFormatController();
  assert.equal(await controller.run(), 'idle');
  controller.register(() => Promise.resolve('formatted'));
  assert.equal(await controller.run(), 'formatted');
  controller.register(undefined);
  assert.equal(await controller.run(), 'idle');
});

test('every formatter draws a vendored brand mark', () => {
  for (const id of bundle.FORMATTER_IDS) {
    assert.ok(bundle.isBrandSlug(bundle.FORMATTERS[id].logo), `${id} has a mark`);
  }
});

test('every blocker and every failure code has words', () => {
  const translate = (key, params) => `${key}${params === undefined ? '' : JSON.stringify(params)}`;
  const info = {
    setting: { formatter: 'project', formatOnSave: false },
    settingReadable: true,
    detection: { kind: 'none' },
    resolved: { kind: 'formatter', id: 'prettier', packageName: 'prettier', version: '3' },
    style: {},
    extensions: ['.css'],
    installed: ['prettier'],
  };
  const ready = { kind: 'ready', info };
  assert.equal(bundle.formatBlockerOf(ready, { path: 'a.css', fragment: 'file' }), undefined);
  assert.deepEqual(bundle.formatBlockerOf(ready, { path: 'a.astro', fragment: 'file' }), { kind: 'unsupported', info, extension: '.astro' });
  assert.equal(bundle.formatBlockerOf(ready, { path: 'a.astro', fragment: 'css' }), undefined, 'a style block formats as CSS');
  for (const kind of ['unhosted', 'no-project', 'reading', 'failed']) {
    assert.match(bundle.formatBlockerText(translate, bundle.formatBlockerOf({ kind }, bundle.snippetTarget('css'))), /^formatting\.reason\./);
  }
  for (const reason of ['setting', 'nothing', 'not-installed', 'other']) {
    const none = { ...info, resolved: { kind: 'none', reason, id: 'biome', other: 'dprint' }, extensions: [] };
    assert.match(bundle.formatBlockerText(translate, { kind: 'not-running', info: none }), /^formatting\.reason\./, reason);
  }
  for (const code of bundle.FORMAT_ERROR_CODES) {
    assert.match(bundle.formatErrorText(translate, { code }, 'Prettier'), /^formatting\./, code);
  }
});

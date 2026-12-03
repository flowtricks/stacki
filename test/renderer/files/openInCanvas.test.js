// Goal: Open in canvas from the Files panel never loses typed text (src/features/files/fileEditorControl.ts
// `openInCanvas`). When the editor shows the file being opened, its unsaved text is saved first and the canvas opens
// only once the save holds; a save that fails or is turned down leaves the canvas alone and the text in the editor.
// Another file's unsaved text is not touched: its editor stays mounted while the canvas shows.
//
// Method: bundle the real control with the real Files state, stand in for the mounted editor with a recorded saver
// (registerEditorSaver), point the Files view's editor at a path, and count the saves and opens for each case: the
// same file saved, the same file whose save fails, a different file in the editor, no editor mounted. The root path
// is a programmer error, and the test pins its assertion message.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/files-open-in-canvas.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export { openInCanvas, registerEditorSaver } from './src/features/files/fileEditorControl';",
      "export { updateFilesView } from './src/features/files/filesState';",
    ].join('\n'),
    resolveDir: path.dirname(repoPath('package.json')),
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const control = require(output);

const PROJECT = '/fixture/site';
const FILE = 'src/components/wrapper/ButtonWrapper.astro';

function showInEditor(file) {
  control.updateFilesView(PROJECT, (view) => ({ ...view, editor: file === undefined ? undefined : { path: file, dirty: true, opening: 1 } }));
}

// A stand-in for the mounted editor: answers `saved` and counts its saves. Returns the unregister and the count.
function mountSaver(saved) {
  const calls = { saves: 0 };
  const unregister = control.registerEditorSaver(async () => {
    calls.saves += 1;
    return saved;
  });
  return { calls, unregister };
}

test('the open file is saved first, then the canvas opens', async () => {
  showInEditor(FILE);
  const { calls, unregister } = mountSaver(true);
  let opens = 0;
  try {
    assert.equal(await control.openInCanvas(PROJECT, FILE, () => (opens += 1)), true);
    assert.equal(calls.saves, 1);
    assert.equal(opens, 1);
  } finally {
    unregister();
  }
});

test('a save that fails or is turned down keeps the canvas where it is', async () => {
  showInEditor(FILE);
  const { calls, unregister } = mountSaver(false);
  let opens = 0;
  try {
    assert.equal(await control.openInCanvas(PROJECT, FILE, () => (opens += 1)), false);
    assert.equal(calls.saves, 1);
    assert.equal(opens, 0);
  } finally {
    unregister();
  }
});

test('another file in the editor keeps its unsaved text: no save, the canvas opens', async () => {
  showInEditor('src/styles/global.css');
  const { calls, unregister } = mountSaver(false);
  let opens = 0;
  try {
    assert.equal(await control.openInCanvas(PROJECT, FILE, () => (opens += 1)), true);
    assert.equal(calls.saves, 0);
    assert.equal(opens, 1);
  } finally {
    unregister();
  }
});

test('with no editor mounted (the menu with the editor closed) the canvas opens at once', async () => {
  showInEditor(undefined);
  let opens = 0;
  assert.equal(await control.openInCanvas(PROJECT, FILE, () => (opens += 1)), true);
  assert.equal(opens, 1);
});

test('an unregistered saver is not asked again', async () => {
  showInEditor(FILE);
  const { calls, unregister } = mountSaver(false);
  unregister();
  let opens = 0;
  assert.equal(await control.openInCanvas(PROJECT, FILE, () => (opens += 1)), true);
  assert.equal(calls.saves, 0);
  assert.equal(opens, 1);
});

test('the project root is not a file: opening it is a programmer error', async () => {
  await assert.rejects(() => control.openInCanvas(PROJECT, '', () => undefined), /Assertion failed: openInCanvas: the root is not a file/);
});

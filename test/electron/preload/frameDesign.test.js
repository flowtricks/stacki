// Exercise the real design-frame listener with DOM keyboard events. Escape must
// reach the parent editor from the canvas, while typing and modified keys stay local.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources');
test('design canvas forwards Escape to the editor', () => {
  const dom = new JSDOM('<!doctype html><input />', {
    url: 'http://localhost/#avb-design',
  });
  const messages = [];
  dom.window.postMessage = (message) => messages.push(message);
  const context = {
    window: dom.window,
    document: dom.window.document,
    location: dom.window.location,
    Element: dom.window.Element,
  };
  const bundle = buildSync({
    entryPoints: [repoPath('electron/preload/frameDesign.ts')],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'DesignFrame',
    write: false,
    logLevel: 'silent',
  });
  vm.runInNewContext(bundle.outputFiles[0].text, context);
  context.DesignFrame.listenForDesign();
  const press = (target, options = {}) => {
    const event = new dom.window.KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
      ...options,
    });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  try {
    assert.equal(press(dom.window.document.body), true);
    const shortcuts = () => messages.filter((message) => message.type === 'avb:shortcut');
    assert.equal(shortcuts().length, 1);
    assert.equal(shortcuts()[0].key, 'Escape');
    assert.equal(shortcuts()[0].name, 'key');
    assert.equal(press(dom.window.document.body, { metaKey: true }), false);
    assert.equal(press(dom.window.document.querySelector('input')), false);
    assert.equal(shortcuts().length, 1);
  } finally {
    dom.window.close();
  }
});

test('design canvas forwards the pull chord from the page, never from a field or on key repeat', () => {
  const dom = new JSDOM('<!doctype html><input />', { url: 'http://localhost/#avb-design' });
  const messages = [];
  dom.window.postMessage = (message) => messages.push(message);
  const context = { window: dom.window, document: dom.window.document, location: dom.window.location, Element: dom.window.Element };
  const bundle = buildSync({
    entryPoints: [repoPath('electron/preload/frameDesign.ts')],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'DesignFrame',
    write: false,
    logLevel: 'silent',
  });
  vm.runInNewContext(bundle.outputFiles[0].text, context);
  context.DesignFrame.listenForDesign();
  const press = (target, options = {}) => {
    const chord = { key: '˝', code: 'KeyG', altKey: true, shiftKey: true, bubbles: true, cancelable: true };
    const event = new dom.window.KeyboardEvent('keydown', { ...chord, ...options });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const pulls = () => messages.filter((message) => message.type === 'avb:shortcut' && message.name === 'pull').length;
  try {
    assert.equal(press(dom.window.document.body), true);
    assert.equal(pulls(), 1);
    assert.equal(press(dom.window.document.body, { repeat: true }), true);
    assert.equal(press(dom.window.document.querySelector('input')), false);
    press(dom.window.document.body, { ctrlKey: true });
    press(dom.window.document.body, { shiftKey: false });
    assert.equal(pulls(), 1);
  } finally {
    dom.window.close();
  }
});

// The wrap chords (src/editor/wrapShortcuts.ts): ⌘⌥G and ⌘⌥A from a selection made on the canvas reach the
// editor as `wrap`, named by the physical key because macOS Option types "©" and "å". A field in the page keeps
// them, and ⌥ alone stays the rail's panel chord.
function designFrame() {
  const dom = new JSDOM('<!doctype html><input />', { url: 'http://localhost/#avb-design' });
  const messages = [];
  dom.window.postMessage = (message) => messages.push(message);
  const context = { window: dom.window, document: dom.window.document, location: dom.window.location, Element: dom.window.Element };
  const bundle = buildSync({
    entryPoints: [repoPath('electron/preload/frameDesign.ts')],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'DesignFrame',
    write: false,
    logLevel: 'silent',
  });
  vm.runInNewContext(bundle.outputFiles[0].text, context);
  context.DesignFrame.listenForDesign();
  const press = (target, chord) => {
    const event = new dom.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...chord });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const shortcuts = () => messages.filter((message) => message.type === 'avb:shortcut');
  return { dom, press, shortcuts };
}

test('design canvas forwards the wrap chords from the page, never from a field', () => {
  const { dom, press, shortcuts } = designFrame();
  const body = dom.window.document.body;
  try {
    assert.equal(press(body, { key: '©', code: 'KeyG', metaKey: true, altKey: true }), true);
    assert.equal(press(body, { key: 'a', code: 'KeyA', ctrlKey: true, altKey: true }), true);
    assert.deepEqual(
      shortcuts().map(({ name, shortcut }) => ({ name, shortcut })),
      [
        { name: 'wrap', shortcut: 'Mod+Alt+G' },
        { name: 'wrap', shortcut: 'Mod+Alt+A' },
      ],
    );
    assert.equal(press(dom.window.document.querySelector('input'), { key: '©', code: 'KeyG', metaKey: true, altKey: true }), false);
    press(body, { key: 'G', code: 'KeyG', metaKey: true, altKey: true, shiftKey: true });
    assert.equal(shortcuts().filter((message) => message.name === 'wrap').length, 2, 'a field and ⌘⌥⇧G forward no wrap');
    press(body, { key: '©', code: 'KeyG', altKey: true });
    // Spread into this realm: the message was made in the frame's context, with its own Object prototype.
    assert.deepEqual({ ...shortcuts().at(-1) }, { type: 'avb:shortcut', name: 'panel', code: 'KeyG' }, '⌥G alone is still the rail chord');
  } finally {
    dom.window.close();
  }
});

test('the wrap keys the frame writes out are the wrap table', () => {
  const fs = require('node:fs');
  const { WRAP_SHORTCUTS } = require('../../helpers/rendererModule')('src/editor/wrapShortcuts.ts');
  const source = fs.readFileSync(repoPath('electron/preload/frameDesign.ts'), 'utf8');
  const written = /const wrapCodes = '([^']+)';/.exec(source)?.[1]?.split(' ') ?? [];
  const table = Object.keys(WRAP_SHORTCUTS).map((shortcut) => `Key${shortcut.slice('Mod+Alt+'.length)}`);
  assert.deepEqual([...written].sort(), [...table].sort());
});

// The sibling keys (src/editor/siblingShortcuts.ts): the frame writes the two codes out, so each key of the table is
// pressed here and has to arrive as its own step.
test('design canvas forwards the sibling keys from the page, never from a field', () => {
  const { SIBLING_STEP_KEYS } = require('../../helpers/rendererModule')('src/editor/siblingShortcuts.ts');
  const { dom, press, shortcuts } = designFrame();
  const body = dom.window.document.body;
  try {
    for (const [step, keys] of Object.entries(SIBLING_STEP_KEYS)) {
      assert.equal(press(body, { ...keys, ctrlKey: true }), true);
      assert.deepEqual({ ...shortcuts().at(-1) }, { type: 'avb:shortcut', name: 'sibling', step });
      const sent = shortcuts().length;
      assert.equal(press(dom.window.document.querySelector('input'), { ...keys, ctrlKey: true }), false);
      press(body, keys);
      press(body, { ...keys, ctrlKey: true, shiftKey: true });
      press(body, { ...keys, ctrlKey: true, altKey: true });
      assert.equal(shortcuts().length, sent, 'a field, the plain key and other chords forward nothing');
    }
  } finally {
    dom.window.close();
  }
});

// Goal: on the canvas, Enter types a line break only in text that allows it, with ⌘/Ctrl or without; everywhere
// else Enter finishes editing, as it always did. Escape finishes every edit and saves it, an IME composition's Enter and
// Escape are left to the IME, and no break left at the end of the words is saved. Words are dropped in one case only:
// Escape over refused words nobody has changed since.
// Method: open a real canvas text session in JSDOM over rendered markup with a catalog target that carries `breaks`
// (or not), press keys on the editing element, and read the words and the messages the frame posts. JSDOM lays
// nothing out; the editor's own text model is what is checked.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const loadRenderer = require('../../helpers/rendererModule');

const LINE_END = '​';

function session(breaks, run) {
  const dom = new JSDOM('<!doctype html><body><p data-avb-p="0">Hello world</p></body>', { pretendToBeVisual: true });
  const { window } = dom;
  for (const name of ['HTMLElement', 'Node', 'Element', 'Text', 'Comment', 'NodeFilter', 'AbortController', 'InputEvent', 'getComputedStyle']) {
    global[name] = window[name];
  }
  global.window = window;
  global.document = window.document;
  global.location = window.location;
  global.CSSStyleSheet = class {
    replaceSync() {}
  };
  window.Range.prototype.getBoundingClientRect = () => new window.DOMRect(0, 0, 0, 0);
  window.document.caretRangeFromPoint = () => undefined;
  window.document.adoptedStyleSheets = [];
  // JSDOM has no editing commands: the ones the editor asks for are recorded (recordCommands).
  const commands = [];
  Reflect.set(window, 'stackiCommands', commands);
  window.document.execCommand = (name) => {
    commands.push(name);
    return true;
  };
  const posted = [];
  const { createCanvasTextSession } = loadRenderer('electron/preload/frameTextSession.ts');
  const { matchCanvasText } = loadRenderer('electron/preload/frameTextMatch.ts');
  const target = {
    kind: 'element',
    key: 'k0',
    path: '0.0',
    parent: '0',
    value: 'Hello world',
    label: 'p',
    nested: false,
    tag: 'p',
    siblings: [],
    literal: true,
    ...(breaks === undefined ? {} : { breaks }),
  };
  const canvas = createCanvasTextSession((message) => posted.push(message));
  canvas.receive({ type: 'avb:text-catalog', session: 'one', file: 'src/pages/index.astro', checksum: 'a'.repeat(64), targets: [target] });
  const paragraph = window.document.querySelector('p');
  try {
    canvas.open(target, matchCanvasText(target, paragraph), { clientX: 0, clientY: 0 });
    const text = paragraph.firstChild;
    const caret = (offset) => window.getSelection().collapse(text, offset);
    const press = (key, init = {}) => paragraph.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
    // JSDOM renders no source stamps, so a finished edit is refused as a changed page: the words the editor would save
    // are read from its drafts, which carry the same value the save does (canvasTextWithoutLineEnds on both).
    const drafts = () => posted.filter((message) => message.type === 'avb:text-draft').map((message) => message.value);
    run({ canvas, window, paragraph, text, caret, press, posted, drafts, saves: () => posted.filter((message) => message.type === 'avb:text-save') });
  } finally {
    canvas.dismiss();
    window.close();
  }
}

test('without the setting, Enter finishes editing and types nothing', () => {
  session(undefined, ({ caret, press, paragraph, posted }) => {
    caret(5);
    press('Enter');
    assert.equal(paragraph.textContent, 'Hello world');
    assert.equal(paragraph.hasAttribute('contenteditable'), false, 'the editor closed');
    assert.ok(posted.some((message) => message.type === 'avb:text-inactive'));
  });
});

// With line breaks the words are edited as the browser edits a block (frameRichText.ts): JSDOM has no editing
// commands, so the commands the keys ask for are recorded, and the save is read from a DOM written as the browser
// would leave it.
function recordCommands(window) {
  return Reflect.get(window, 'stackiCommands');
}

test('with line breaks, Enter and ⌘ Enter both break the line; a press elsewhere saves the whole content', () => {
  session('line', ({ caret, press, paragraph, posted }) => {
    const commands = recordCommands(paragraph.ownerDocument.defaultView);
    caret(5);
    assert.equal(paragraph.getAttribute('contenteditable'), 'true', 'the block is editable');
    press('Enter');
    press('Enter', { metaKey: true });
    press('Enter', { ctrlKey: true });
    press('Enter', { shiftKey: true });
    assert.equal(commands.filter((name) => name === 'insertLineBreak').length, 4, 'Enter, ⌘ Enter, Ctrl Enter and Shift Enter each break the line');
    assert.equal(paragraph.getAttribute('contenteditable'), 'true', 'still editing: no key finishes');
    // As the browser leaves it after two breaks at the end, then words.
    paragraph.innerHTML = 'Hello world<br>Some text<br>';
    paragraph.dispatchEvent(new paragraph.ownerDocument.defaultView.MouseEvent('mousedown', { bubbles: true }));
    assert.equal(paragraph.hasAttribute('contenteditable'), true, 'a press inside keeps editing');
  });
});

test('an Escape finishes editing and saves what was typed', () => {
  session('line', ({ press, paragraph, posted }) => {
    recordCommands(paragraph.ownerDocument.defaultView);
    paragraph.innerHTML = 'Changed<br>';
    press('Escape');
    assert.equal(paragraph.textContent, 'Changed', 'the typed words stay on screen');
    assert.equal(paragraph.hasAttribute('contenteditable'), false);
    const saves = posted.filter((message) => message.type === 'avb:rich-save');
    assert.equal(saves.length, 1);
    assert.equal(saves[0].html, 'Changed');
    assert.equal(saves[0].base, 'Hello world');
  });
});

test('an Escape with nothing typed, or one that ends an IME composition, saves nothing', () => {
  session('line', ({ press, paragraph, posted }) => {
    press('Escape', { isComposing: true });
    assert.equal(paragraph.getAttribute('contenteditable'), 'true', 'the IME’s Escape leaves the editor open');
    press('Escape');
    assert.equal(paragraph.hasAttribute('contenteditable'), false);
    assert.equal(paragraph.textContent, 'Hello world');
    assert.deepEqual(
      posted.filter((message) => message.type === 'avb:rich-save'),
      [],
    );
  });
});

test('words typed into blank rich text are kept on Escape', () => {
  session('line', ({ canvas, window, posted }) => {
    canvas.dismiss();
    window.document.body.innerHTML = '<div><p data-avb-p="0.0"></p></div>';
    const block = window.document.querySelector('p');
    const target = {
      kind: 'component',
      key: 'box:0',
      path: '0',
      parent: '0',
      value: '',
      label: '',
      nested: false,
      tag: '',
      siblings: [],
      breaks: 'rich',
      richRoot: '0',
    };
    canvas.open(target, { nodes: [], element: block }, { clientX: 0, clientY: 0, target: block });
    const box = window.document.querySelector('[data-avb-text-editor]');
    assert.equal(box, block.parentElement, 'the blank block opens for typing');
    block.textContent = 'First words';
    block.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(box.textContent, 'First words');
    assert.equal(box.hasAttribute('contenteditable'), false);
    assert.deepEqual(
      posted.filter((message) => message.type === 'avb:rich-save').map((message) => message.html),
      ['<p>First words</p>'],
    );
  });
});

test('after a refused save, Escape drops the same words but saves changed ones', () => {
  for (const changed of [false, true]) {
    session('line', ({ window, press, paragraph, posted }) => {
      const saves = () => posted.filter((message) => message.type === 'avb:rich-save');
      paragraph.firstChild.data = 'Refused words';
      press('Escape');
      window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'avb:rich-refused', edit: saves()[0].edit.id } }));
      assert.equal(paragraph.getAttribute('contenteditable'), 'true', 'the editor opens again on the unsaved words');
      if (changed) {
        paragraph.firstChild.data = 'Other words';
      }
      press('Escape');
      assert.equal(paragraph.hasAttribute('contenteditable'), false, 'Escape always leaves');
      assert.equal(paragraph.textContent, changed ? 'Other words' : 'Hello world');
      assert.equal(saves().length, changed ? 2 : 1);
    });
  }
});

test('after a save nobody answered, Escape saves the same words again', (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  session('line', ({ press, paragraph, posted }) => {
    const saves = () => posted.filter((message) => message.type === 'avb:rich-save').map((message) => message.html);
    paragraph.firstChild.data = 'Unanswered words';
    press('Escape');
    assert.deepEqual(saves(), ['Unanswered words']);
    context.mock.timers.tick(20_000);
    assert.equal(paragraph.getAttribute('contenteditable'), 'true', 'the editor opens again on the words');
    press('Escape');
    assert.equal(paragraph.hasAttribute('contenteditable'), false);
    assert.equal(paragraph.textContent, 'Unanswered words', 'nothing said these words cannot be saved');
    assert.deepEqual(saves(), ['Unanswered words', 'Unanswered words']);
  });
});

test('no break at the end is saved; breaks between words, a blank line included, are', () => {
  const { withoutTrailingCaretBreak } = loadRenderer('electron/preload/frameRichText.ts');
  assert.equal(withoutTrailingCaretBreak('Hello<br>'), 'Hello');
  assert.equal(withoutTrailingCaretBreak('Hello<br><br>'), 'Hello');
  assert.equal(withoutTrailingCaretBreak('Hello<br><br>World'), 'Hello<br><br>World');
  assert.equal(withoutTrailingCaretBreak('Hello<br>World'), 'Hello<br>World');
  assert.equal(withoutTrailingCaretBreak(''), '');
});

test('an Enter that ends an IME composition is the IME’s', () => {
  session('line', ({ caret, press, paragraph }) => {
    const commands = recordCommands(paragraph.ownerDocument.defaultView);
    caret(5);
    press('Enter', { isComposing: true });
    assert.deepEqual(
      commands.filter((name) => name === 'insertLineBreak'),
      [],
    );
    assert.equal(paragraph.getAttribute('contenteditable'), 'true');
  });
});

for (const answer of ['avb:rich-refused', 'avb:insert-revert']) {
  test(`a save the page did not take (${answer}) keeps the typed words in an open editor, and can be saved again`, () => {
    session('line', ({ canvas, window, paragraph, posted }) => {
      paragraph.firstChild.data = 'Hello typed words';
      canvas.dismiss();
      const [first] = posted.filter((message) => message.type === 'avb:rich-save');
      assert.equal(first.base, 'Hello world');
      assert.equal(paragraph.hasAttribute('contenteditable'), false, 'saved: shown as typed while the page answers');
      window.dispatchEvent(new window.MessageEvent('message', { data: { type: answer, edit: first.edit.id } }));
      assert.equal(paragraph.textContent, 'Hello typed words', 'the words are still on screen');
      assert.equal(paragraph.getAttribute('contenteditable'), 'true', 'and the editor is open on them');
      canvas.dismiss();
      const saves = posted.filter((message) => message.type === 'avb:rich-save');
      assert.equal(saves.length, 2, 'leaving it tries the save again');
      assert.equal(saves[1].html, 'Hello typed words');
      assert.equal(saves[1].base, 'Hello world');
      window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'avb:rich-settled', edit: saves[1].edit.id } }));
      assert.equal(paragraph.textContent, 'Hello world', 'told there is nothing to write, the page shows its own words');
    });
  });
}

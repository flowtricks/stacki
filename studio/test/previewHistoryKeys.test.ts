// Goal: Studio's page frame sends undo and redo to the editor by the rule Desktop and app frames
// share (shared/properties/keyPress.ts): the key that types z undoes on a German, French or US
// keyboard, Russian Ctrl+Я undoes by position, Dvorak's Ctrl+; does not, and a field in the site
// keeps its own undo (flowtricks/stacki-releases#6). The editor replays a forwarded press only
// after parsing it, so a malformed message from the frame is dropped.
// Method: forwardPreviewKeys and receivePreviewKey (src/features/preview/previewKeys.ts) over plain
// EventTargets standing in for the frame's window and document, as previewDeviceKeys.test.ts does.
// Each press carries the key and code a layout sends; the posted letters are run back through
// historyStepOfPress, the editor listener's own reading, and compared with the step expected.
import assert from 'node:assert/strict';
import { test } from 'node:test';

class FakeElement extends EventTarget {
  constructor(private readonly field: boolean) {
    super();
  }
  closest(selector: string): FakeElement | null {
    // Only the field selector matters here: the live-cursor layer never exists in this test.
    return this.field && selector.includes('input') ? this : null;
  }
}

interface Press {
  readonly key: string;
  readonly code: string;
  readonly ctrlKey?: boolean;
  readonly shiftKey?: boolean;
  readonly target?: FakeElement;
}

const frameWindow = new EventTarget();
const frameDocument = new EventTarget();
class FakeKeyboardEvent extends Event {
  readonly key: string;
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey = false;
  constructor(
    type: string,
    init: { readonly key?: string; readonly code?: string; readonly ctrlKey?: boolean; readonly metaKey?: boolean; readonly shiftKey?: boolean },
  ) {
    super(type, { cancelable: true });
    this.key = init.key ?? '';
    this.code = init.code ?? '';
    this.ctrlKey = init.ctrlKey === true;
    this.metaKey = init.metaKey === true;
    this.shiftKey = init.shiftKey === true;
  }
}
Object.assign(globalThis, { window: frameWindow, document: frameDocument, Element: FakeElement, KeyboardEvent: FakeKeyboardEvent });

interface Posted {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
}

function isPosted(message: unknown): message is Posted {
  return typeof message === 'object' && message !== null && 'key' in message && 'ctrlKey' in message && 'shiftKey' in message;
}

function press(press: Press): void {
  const event = new Event('keydown', { cancelable: true, bubbles: true });
  Object.defineProperties(event, {
    key: { value: press.key },
    code: { value: press.code },
    metaKey: { value: false },
    ctrlKey: { value: press.ctrlKey === true },
    altKey: { value: false },
    shiftKey: { value: press.shiftKey === true },
    isComposing: { value: false },
    target: { value: press.target ?? new FakeElement(false) },
  });
  frameWindow.dispatchEvent(event);
  frameDocument.dispatchEvent(event);
}

const ROWS: ReadonlyArray<readonly [string, Press, 'undo' | 'redo' | undefined]> = [
  ['US Ctrl+Z', { key: 'z', code: 'KeyZ', ctrlKey: true }, 'undo'],
  ['German Ctrl+Z', { key: 'z', code: 'KeyY', ctrlKey: true }, 'undo'],
  ['German Ctrl+Y', { key: 'y', code: 'KeyZ', ctrlKey: true }, 'redo'],
  ['German Ctrl+Shift+Z', { key: 'Z', code: 'KeyY', ctrlKey: true, shiftKey: true }, 'redo'],
  ['French Ctrl+Z', { key: 'z', code: 'KeyW', ctrlKey: true }, 'undo'],
  ['French Ctrl+W', { key: 'w', code: 'KeyZ', ctrlKey: true }, undefined],
  ['Russian Ctrl+Я', { key: 'я', code: 'KeyZ', ctrlKey: true }, 'undo'],
  ['Dvorak Ctrl+;', { key: ';', code: 'KeyZ', ctrlKey: true }, undefined],
  ['German Ctrl+Z in a field of the site', { key: 'z', code: 'KeyY', ctrlKey: true, target: new FakeElement(true) }, undefined],
];

test('the frame forwards undo and redo by the printed letter, and the editor reads the same step', async () => {
  const { forwardPreviewKeys } = await import('../src/features/preview/previewKeys');
  const { historyStepOfPress } = await import('../vendor/stacki/shared/properties/keyPress');
  const posted: unknown[] = [];
  forwardPreviewKeys(
    (message) => posted.push(message),
    () => false,
  );
  for (const [label, entry, expected] of ROWS) {
    posted.length = 0;
    press(entry);
    const sent = posted.filter(isPosted);
    if (expected === undefined) {
      assert.deepEqual(sent, [], label);
    } else {
      assert.equal(sent.length, 1, label);
      const [message] = sent;
      assert.ok(message !== undefined);
      const step = historyStepOfPress({ key: message.key, code: '', metaKey: false, ctrlKey: message.ctrlKey, altKey: false, shiftKey: message.shiftKey });
      assert.equal(step, expected, `${label}: the editor reads the replayed letter as ${expected}`);
    }
  }
});

test('the editor replays a parsed press and drops a malformed one', async () => {
  const { receivePreviewKey } = await import('../src/features/preview/previewKeys');
  const replayed: string[] = [];
  frameWindow.addEventListener('keydown', (event) => {
    if (event instanceof FakeKeyboardEvent) {
      replayed.push(`${event.ctrlKey ? 'Ctrl+' : ''}${event.key}`);
    }
  });
  receivePreviewKey({ type: 'studio:key', key: 'z', ctrlKey: true, metaKey: false, shiftKey: false });
  receivePreviewKey({ type: 'studio:key', key: 'z', ctrlKey: 'yes' });
  receivePreviewKey({ type: 'studio:key', key: 7 });
  receivePreviewKey({ type: 'studio:key', key: 'q', ctrlKey: true });
  assert.deepEqual(replayed, ['Ctrl+z']);
});

// Goal: the title bar's Undo and Redo buttons know what they can do before they are pressed (issue 111: a client on a tablet
// has no keyboard): nothing to undo or redo reads as disabled, a step taken or recorded moves the answer, a listener is told
// exactly when the answer changes, and a client is not offered an admin's step, which `step` would refuse.
// Method: the real EditorHistory over a Yjs undo manager, with the role store driven directly ("View as" client).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import { EditorHistory } from '../src/features/collaboration/editorHistory';
import { setEditorRole, setStudioRoles } from '../src/features/roles/roleStore';
import { ADMIN_VIEW, DEFAULT_PROJECT_ROLES } from '../vendor/stacki/shared/properties/projectRoles';

function fixture() {
  setStudioRoles(DEFAULT_PROJECT_ROLES, ADMIN_VIEW);
  const doc = new Y.Doc();
  const undo = new Y.UndoManager(doc.getText('source'));
  const history = new EditorHistory(undo);
  const told: string[] = [];
  history.subscribe(() => told.push(JSON.stringify(history.availability())));
  return {
    history,
    told,
    done: () => {
      undo.destroy();
      doc.destroy();
    },
  };
}

test('an empty history offers nothing, a recorded step offers Undo, and an undone one offers Redo', async () => {
  const { history, told, done } = fixture();
  try {
    assert.deepEqual(history.availability(), { undo: false, redo: false });
    history.record({ undo: () => {}, redo: () => {} });
    assert.deepEqual(history.availability(), { undo: true, redo: false });
    await history.step('undo');
    assert.deepEqual(history.availability(), { undo: false, redo: true });
    await history.step('redo');
    assert.deepEqual(history.availability(), { undo: true, redo: false });
    assert.equal(history.availability(), history.availability(), 'the same object between changes, so a render reads it for free');
    assert.ok(told.length > 0, 'listeners hear the changes');
  } finally {
    done();
  }
});

test('a listener is told only when the answer changes, and not after it unsubscribes', () => {
  const { history, told, done } = fixture();
  try {
    history.record({ undo: () => {}, redo: () => {} });
    const afterFirst = told.length;
    history.record({ undo: () => {}, redo: () => {} });
    assert.equal(told.length, afterFirst, 'a second step changes nothing the buttons show');
    const quiet: string[] = [];
    const stop = history.subscribe(() => quiet.push('told'));
    stop();
    history.announce();
    history.record({ undo: () => {}, redo: () => {} });
    assert.deepEqual(quiet, []);
  } finally {
    done();
  }
});

test('while a step runs nothing is offered, and a step that fails is offered again', async () => {
  const { history, done } = fixture();
  try {
    let inside: unknown;
    history.record({
      undo: () => {
        inside = history.availability();
        throw new Error('The step failed');
      },
      redo: () => {},
    });
    await assert.rejects(history.step('undo'), /The step failed/);
    assert.deepEqual(inside, { undo: false, redo: false }, 'a second press has nothing to take while the first runs');
    assert.deepEqual(history.availability(), { undo: true, redo: false }, 'the failed step is still there to try again');
  } finally {
    done();
  }
});

test('a client is not offered an admin’s step, and is again once admin is viewed', () => {
  const { history, told, done } = fixture();
  try {
    history.record({ undo: () => {}, redo: () => {} });
    assert.equal(history.availability().undo, true, 'recorded as admin');
    setEditorRole('client');
    history.announce();
    assert.equal(history.availability().undo, false, 'a client may not take an admin’s step back');
    history.record({ undo: () => {}, redo: () => {} });
    assert.equal(history.availability().undo, true, 'its own step is its own to take back');
    assert.ok(told.length >= 2);
    setEditorRole('admin');
    history.announce();
    assert.equal(history.availability().undo, true);
  } finally {
    setEditorRole('admin');
    done();
  }
});

// Goal: Studio's history tells the shared toasts what happened (toastRelevance.ts), so a toast that offers Undo for a
// step leaves once that step is undone by any route (⌘Z, the Undo button and a toast's Undo all call `step`), stays
// gone after a redo, and leaves when a newer edit is recorded; its own edit keeps it.
// Method: the real EditorHistory over a Yjs undo manager; a toast binding ticketed before its edit, checked against the
// shared counts after each step.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import { EditorHistory } from '../src/features/collaboration/editorHistory';
import { toastBindingStale, toastTicket, type ToastBinding } from '../vendor/stacki/src/ui/toastRelevance';

test('a step taken back, or a newer edit, ends the toast about it', async () => {
  const doc = new Y.Doc();
  const undo = new Y.UndoManager(doc.getText('source'));
  const history = new EditorHistory(undo);
  const command = { undo: () => {}, redo: () => {} };
  try {
    let binding: ToastBinding = { ticket: toastTicket(), editsOwn: 1, selection: 'keep' };
    history.record(command);
    assert.equal(toastBindingStale(binding, toastTicket()), false, 'its own edit keeps it');
    await history.step('undo');
    assert.equal(toastBindingStale(binding, toastTicket()), true, 'undone: the toast is untrue');
    await history.step('redo');
    assert.equal(toastBindingStale(binding, toastTicket()), true, 'a redo does not bring it back');

    binding = { ticket: toastTicket(), editsOwn: 1, selection: 'keep' };
    history.record(command);
    history.record({ ...command, coalesceKey: 'typing' });
    assert.equal(toastBindingStale(binding, toastTicket()), true, 'a newer edit: its Undo would take back that one');
  } finally {
    undo.destroy();
    doc.destroy();
  }
});

// How a value given in a loop item's Settings reaches the item's data file (dynamicSettings.ts holds the panel): the
// edits are written at the item's place, and each write is one step of the editor's history, so Undo and Redo take it
// back and put it back. A value given to a prop the item leaves out adds a key the item never had, which the CMS then
// shows as a new field of that item: that write asks first (Stacki's own confirm dialog), and Cancel writes nothing.
// Editing or clearing a key the item already holds never asks.
//
// Undo writes the values the step replaced back at the same places in the file as it is now, never the whole file as
// it was, so an edit made elsewhere in the file since (the CMS panel, another field) is kept.

import type { Data } from '../../../shared/core/boundary';
import type { Result } from '../../../shared/core/result';
import type { DataOrigin, DynamicCopy } from '../../../shared/page/dynamicComponents';
import { dataAtPointer, dataWithPointer } from '../../../shared/page/dynamicComponents';
import type { Attr } from '../../../shared/page/pageNode';
import { messageRef, type Translator } from '../../../shared/properties/i18n/messageRef';
import { assert } from '../../../shared/core/assert';
import type { UndoCommand } from '../appTypes';
import { dataEditsOf, type DataEdit } from './dynamicBindings';

/** What the writer needs from the window: the data files, the confirm dialog, the history and the canvas. */
export interface DynamicWritePort {
  readonly read: (rel: string) => Promise<Result<Data, string>>;
  readonly write: (rel: string, data: Data) => Promise<Result<void, string>>;
  /** Stacki's own confirm dialog: true when the person chose the confirm button. */
  readonly confirm: (question: { readonly title: string; readonly body: string; readonly confirmLabel: string }) => Promise<boolean>;
  readonly record: (command: Omit<UndoCommand, 'kind'>) => void;
  readonly toast: (message: string) => void;
  /** Reads the page's loop items again, so the canvas and the panel show what the file now holds. */
  readonly refresh: () => void;
}

/** One field's write: the copy it belongs to, the binding the field showed, and the value given (undefined clears it). */
export interface DynamicWrite {
  readonly copy: DynamicCopy;
  readonly name: string;
  readonly bound: Attr | undefined;
  readonly value: Attr | undefined;
}

export interface DynamicPropWriter {
  /** Writes one field's value. `key` names the field; a second value for a field that is asking replaces the first. */
  readonly write: (key: string, request: DynamicWrite) => Promise<void>;
}

/**
 * The writer for one panel. While a field's question is open, later values for the same field (the text box handing
 * over its text as it loses focus to the dialog) wait behind it: the newest is the one written once the answer is
 * yes, and none is written when it is no, so one question is asked once.
 */
export function createDynamicPropWriter(port: DynamicWritePort, translate: Translator): DynamicPropWriter {
  const asking = new Map<string, DynamicWrite>();
  const write = async (key: string, request: DynamicWrite): Promise<void> => {
    if (asking.has(key)) {
      asking.set(key, request);
      return;
    }
    const planned = await planWrite(port, request, translate);
    if (planned === undefined) {
      return;
    }
    if (planned.created.length === 0) {
      await commitWrite(port, request, planned, translate);
      return;
    }
    asking.set(key, request);
    let confirmed = false;
    let newest = request;
    try {
      confirmed = await port.confirm(creationQuestion(planned, translate));
    } finally {
      // The field stops waiting whatever the answer; the newest value given while the question was open is the one to write.
      newest = asking.get(key) ?? request;
      asking.delete(key);
    }
    if (!confirmed) {
      return;
    }
    // The file is read again: it may have changed while the question was open, and the newest value is the one written.
    const replanned = await planWrite(port, newest, translate);
    if (replanned !== undefined) {
      await commitWrite(port, newest, replanned, translate);
    }
  };
  return { write };
}

/** A write worked out against the file as it is: what it does, and the keys it adds that the item did not have. */
interface PlannedWrite {
  readonly origin: DataOrigin;
  readonly rel: string;
  readonly before: Data;
  readonly after: Data;
  readonly edits: readonly DataEdit[];
  /** The values the edits replace, at the same places: what Undo writes back (undefined removes a key the step added). */
  readonly previous: readonly DataEdit[];
  /** Each key the write adds to the data, as the item's path to it (`paddingBottom`, `button.label`). */
  readonly created: readonly string[];
}

// Reads the file and works the write out, or says why it cannot be written and gives up. Undefined: nothing to write.
async function planWrite(port: DynamicWritePort, request: DynamicWrite, translate: Translator): Promise<PlannedWrite | undefined> {
  const { copy, name, bound, value } = request;
  const edits = dataEditsOf(bound, value);
  if (!edits.ok) {
    port.toast(translate('props.dynamic.notData', { name }));
    return undefined;
  }
  if (edits.value.length === 0) {
    return undefined;
  }
  const origin = originOfProp(copy, name);
  // Only a data file under src/ is a CMS file the editor writes (cms:write); a value written in the page's markup is not data.
  if (origin === undefined || !origin.file.startsWith('src/')) {
    port.toast(translate('props.dynamic.notData', { name }));
    return undefined;
  }
  const rel = origin.file.slice('src/'.length);
  const read = await port.read(rel);
  if (!read.ok) {
    port.toast(translate('props.dynamic.writeFailed', { name, file: origin.file, reason: read.error }));
    return undefined;
  }
  const next = withEdits(read.value, origin.pointer, edits.value);
  if (!next.ok) {
    port.toast(translate('props.dynamic.writeFailed', { name, file: origin.file, reason: next.error }));
    return undefined;
  }
  if (sameData(read.value, next.value)) {
    return undefined; // Clearing a key the item does not hold, or a value it already has: nothing changes on disk.
  }
  const previous = edits.value.map((edit) => ({ pointer: edit.pointer, value: dataAtPointer(read.value, [...origin.pointer, ...edit.pointer]) }));
  return {
    origin,
    rel,
    before: read.value,
    after: next.value,
    edits: edits.value,
    previous,
    created: createdKeysOf(read.value, origin.pointer, edits.value).map((pointer) => [name, ...pointer].join('.')),
  };
}

// Writes a planned step and records it in the history: one step whether it adds a key or edits one.
async function commitWrite(port: DynamicWritePort, request: DynamicWrite, planned: PlannedWrite, translate: Translator): Promise<void> {
  const { name } = request;
  const written = await port.write(planned.rel, planned.after);
  if (!written.ok) {
    port.toast(translate('props.dynamic.writeFailed', { name, file: planned.origin.file, reason: written.error }));
    return;
  }
  port.refresh();
  const replay = (edits: readonly DataEdit[]) => async (): Promise<void> => {
    const result = await rewrite(port, planned, edits);
    if (!result.ok) {
      throw new Error(translate('props.dynamic.writeFailed', { name, file: planned.origin.file, reason: result.error }));
    }
    port.refresh();
  };
  const creates = planned.created.length > 0;
  port.record({
    labelRef: creates ? messageRef('props.dynamic.undoAdd', { name: planned.created[0] ?? name }) : messageRef('cms.undo.edit'),
    // A key added is a step of its own, so the edits typed into it next are undone before the key goes. Edits of one
    // field in one burst are one step, as typing is everywhere else.
    coalesceKey: creates ? undefined : `dynamic:${planned.origin.file}#${planned.origin.pointer.join('.')}`,
    // Undo puts back what each edit replaced, last edit first; redo writes the edits again in order.
    undo: replay([...planned.previous].reverse()),
    redo: replay(planned.edits),
  });
}

// One direction of a step, written at the step's places in the file as it is now.
async function rewrite(port: DynamicWritePort, planned: PlannedWrite, edits: readonly DataEdit[]): Promise<Result<void, string>> {
  assert(edits.length > 0, 'rewrite: a step changes something');
  const read = await port.read(planned.rel);
  if (!read.ok) {
    return read;
  }
  const next = withEdits(read.value, planned.origin.pointer, edits);
  if (!next.ok) {
    return next;
  }
  if (sameData(read.value, next.value)) {
    return { ok: true, value: undefined }; // The file already holds this side of the step.
  }
  return port.write(planned.rel, next.value);
}

// The question asked before a write adds a key the item did not have.
function creationQuestion(planned: PlannedWrite, translate: Translator): { readonly title: string; readonly body: string; readonly confirmLabel: string } {
  const first = planned.created[0];
  assert(first !== undefined, 'creationQuestion: the write adds a key');
  return {
    title: translate('props.dynamic.addTitle', { name: first }),
    body: translate('props.dynamic.addBody', { name: first, file: planned.origin.file }),
    confirmLabel: translate('props.dynamic.addConfirm'),
  };
}

/** Where a copy's prop lives in its data file: where it was read, or where the item's other props are. */
export function originOfProp(copy: DynamicCopy, name: string): DataOrigin | undefined {
  const read = copy.props.find((prop) => prop.name === name)?.origin;
  if (read !== undefined) {
    return read;
  }
  const home = copy.propsOrigin;
  return home === undefined ? undefined : { file: home.file, pointer: [...home.pointer, name] };
}

/** The data file's data with each edit written below `base`, in order; the failing edit's path when one cannot be. */
export function withEdits(data: Data, base: readonly (string | number)[], edits: readonly DataEdit[]): Result<Data, string> {
  assert(edits.length > 0, 'withEdits: there is something to write');
  let next: Data = data;
  for (const edit of edits) {
    const pointer = [...base, ...edit.pointer];
    const written = dataWithPointer(next, pointer, edit.value);
    if (written === undefined) {
      return { ok: false, error: pointer.join('.') };
    }
    next = written;
  }
  return { ok: true, value: next };
}

/**
 * The edits below `base` that give a value to a key the data does not hold: each one's path below `base`. A value
 * written over a key that is there, or a key removed, adds nothing. Edits apply in order, so a key an earlier edit
 * added is there for the next.
 */
export function createdKeysOf(data: Data, base: readonly (string | number)[], edits: readonly DataEdit[]): readonly (readonly (string | number)[])[] {
  const created: (readonly (string | number)[])[] = [];
  let at: Data = data;
  for (const edit of edits) {
    const pointer = [...base, ...edit.pointer];
    if (edit.value !== undefined) {
      if (!holdsKey(at, pointer)) {
        created.push(edit.pointer);
      }
    }
    at = dataWithPointer(at, pointer, edit.value) ?? at;
  }
  return created;
}

// Whether the last step of `pointer` names a key its container holds. An index is a place in a list, never a new key.
function holdsKey(data: Data, pointer: readonly (string | number)[]): boolean {
  const last = pointer[pointer.length - 1];
  if (typeof last !== 'string') {
    return true;
  }
  const container = dataAtPointer(data, pointer.slice(0, -1));
  if (typeof container === 'object' && container !== null && !Array.isArray(container)) {
    return Object.hasOwn(container, last);
  }
  return false;
}

// Two data values are the same when they serialize the same: data holds no functions, dates or cycles.
function sameData(left: Data, right: Data): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

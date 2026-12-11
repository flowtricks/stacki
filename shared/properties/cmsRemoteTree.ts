// Rebuilding a stored CMS value, however deeply it nests. A document's value is
// user content, so nothing here caps its depth or size (AGENTS.md rule 11): the
// walk keeps its own stack instead of the call stack, visits each node of the
// input once, and refuses only a value that contains itself.

import { assert } from '../core/assert';
import type { RemoteValue } from './cmsRemoteSchema';

/** What one input node becomes: a finished value (or nothing), or a container whose children are read next. */
export type RemoteNode =
  | { readonly kind: 'leaf'; readonly value: RemoteValue | undefined }
  | { readonly kind: 'list'; readonly items: readonly unknown[] }
  | { readonly kind: 'record'; readonly entries: readonly (readonly [string, unknown])[] };

type Step =
  { readonly kind: 'read'; readonly input: unknown; readonly attach: (value: RemoteValue) => void } | { readonly kind: 'leave'; readonly input: unknown };

/** The value `read` makes of `input`, node by node, in the input's own order. A node that reads as nothing is left out. */
export function rebuildRemoteValue(input: unknown, read: (node: unknown) => RemoteNode): RemoteValue | undefined {
  let result: RemoteValue | undefined;
  // The containers between the root and the node being read: meeting one again is a cycle.
  const open = new Set<unknown>();
  const pending: Step[] = [{ kind: 'read', input, attach: (value) => (result = value) }];
  // Each node of a finite tree is pushed once, so the stack empties.
  while (pending.length > 0) {
    const step = pending.pop();
    assert(step !== undefined, 'A pending step is there to take');
    if (step.kind === 'leave') {
      open.delete(step.input);
      continue;
    }
    const node = read(step.input);
    if (node.kind === 'leaf') {
      if (node.value !== undefined) {
        step.attach(node.value);
      }
      continue;
    }
    if (open.has(step.input)) {
      throw new Error('The value contains itself.');
    }
    open.add(step.input);
    pending.push({ kind: 'leave', input: step.input });
    // Pushed last child first, so they are read, and attached, first child first.
    if (node.kind === 'list') {
      const items: RemoteValue[] = [];
      step.attach(items);
      for (let index = node.items.length - 1; index >= 0; index--) {
        pending.push({ kind: 'read', input: node.items[index], attach: (value) => items.push(value) });
      }
    } else {
      const record: Record<string, RemoteValue> = {};
      step.attach(record);
      for (let index = node.entries.length - 1; index >= 0; index--) {
        const entry = node.entries[index];
        assert(entry !== undefined, 'An entry is in bounds');
        const [key, child] = entry;
        pending.push({ kind: 'read', input: child, attach: (value) => (record[key] = value) });
      }
    }
  }
  return result;
}

// The project scan's last step over component schemas: a prop a component
// hands straight to another takes that one's type (shared/properties/propForwarding.ts).
// Every component and layout of the scan is one graph, so a layout passing a
// prop to a component, and a component passing one to a layout, both resolve.
// The links themselves stay in main: the renderer receives only the typed
// fields, each naming the component its type is from.

import * as path from 'path';
import { assert } from '../../shared/core/assert';
import { resolveForwardedSchemas, type PropForwards } from '../../shared/properties/propForwarding';
import type { SchemaField } from '../parse/astroParserTypes';
import { propFieldOf, schemaFieldOf } from '../parse/schemaFieldForm';

/** One scan entry as forwarding reads it: its file, name and schema. */
export interface ForwardingEntry {
  readonly path: string;
  readonly name: string;
  readonly schema: readonly SchemaField[];
}

/**
 * The schemas forwarding changed, by entry path; an entry it did not touch is
 * absent and goes on exactly as its reader made it. `links` holds what each
 * entry's source says about where its props go (propDefaults.ts safeSchema).
 */
export function forwardedSchemas(
  projectPath: string,
  entries: readonly ForwardingEntry[],
  links: ReadonlyMap<string, PropForwards | undefined>,
): ReadonlyMap<string, readonly SchemaField[]> {
  const keyOf = (entry: ForwardingEntry) => path.relative(projectPath, entry.path).split(path.sep).join('/');
  const inputs = entries.map((entry) => ({ file: keyOf(entry), name: entry.name, schema: entry.schema.map(propFieldOf), forwards: links.get(entry.path) }));
  const resolved = resolveForwardedSchemas(inputs);
  const out = new Map<string, readonly SchemaField[]>();
  for (const [index, input] of inputs.entries()) {
    const entry = entries[index];
    const typed = resolved.get(input.file);
    assert(entry !== undefined, 'forwardedSchemas: every input is an entry');
    if (input.forwards !== undefined && typed !== undefined && typed !== input.schema) {
      const schema = typed.flatMap((field) => {
        const read = schemaFieldOf(field);
        return read === undefined ? [] : [read];
      });
      // Forwarding types props and adds the ones a Props takes whole; it never takes one away.
      assert(schema.length >= entry.schema.length, 'forwardedSchemas: no field is dropped');
      out.set(entry.path, schema);
    }
  }
  return out;
}

// A document's field types as they cross to the panel. A schema type may contain
// itself (a menu item holds menu items), and may nest as deeply as the person
// wrote it, while JSON cannot say the first and Electron's bridge refuses the
// second past its own depth. So a type met twice, and every few levels of a deep
// one, is sent once in the document's `typeTable` and named there by
// `{ kind: "ref", ref }`; parseRemoteDocument joins them back (cmsRemoteSchema.ts).
// A document whose types are a shallow tree is sent as it is.

import { assert } from '../core/assert';
import type { RemoteDocument } from './cmsRemote';
import type { RemoteSchemaField, RemoteType } from './cmsRemoteSchema';

/** How many levels of a type are written inside one another before the next goes to the table. */
const INLINE_LEVELS = 16;

/** A document as it is sent: its fields' types may point into `typeTable`. */
export type RemoteWireDocument = Omit<RemoteDocument, 'fields'> & {
  readonly fields: readonly unknown[];
  readonly typeTable?: readonly unknown[];
};

type Composite = Extract<RemoteType, { readonly kind: 'object' | 'image' | 'array' }>;

export function wireRemoteDocument(document: RemoteDocument): RemoteWireDocument {
  const tabled = tabledTypes(document.fields.map((field) => field.type));
  if (tabled.size === 0) {
    return document;
  }
  const indexes = new Map([...tabled].map((type, index) => [type, index]));
  const field = (each: RemoteSchemaField) => ({ ...each, type: child(each.type) });
  const child = (type: RemoteType): unknown => {
    const index = isComposite(type) ? indexes.get(type) : undefined;
    return index === undefined ? written(type) : { kind: 'ref', ref: index };
  };
  // Recursion stops at a tabled type, so it goes at most INLINE_LEVELS deep.
  const written = (type: RemoteType): unknown => {
    if (!isComposite(type)) {
      return type;
    }
    return type.kind === 'array' ? { ...type, of: type.of.map(child) } : { ...type, fields: type.fields.map(field) };
  };
  return { ...document, fields: document.fields.map(field), typeTable: [...tabled].map(written) };
}

// The types that go to the table: those reached twice, and those INLINE_LEVELS below the last cut.
function tabledTypes(roots: readonly RemoteType[]): ReadonlySet<Composite> {
  const tabled = new Set<Composite>();
  const seen = new Set<Composite>();
  const pending = roots.map((type) => ({ type, level: 0 }));
  // Each type's children are queued once, so the schema's own size bounds the walk.
  for (let at = 0; at < pending.length; at++) {
    const next = pending[at];
    assert(next !== undefined, 'A pending type is in bounds');
    const { type, level } = next;
    if (!isComposite(type)) {
      continue;
    }
    if (seen.has(type)) {
      tabled.add(type);
      continue;
    }
    seen.add(type);
    if (level > 0 && level % INLINE_LEVELS === 0) {
      tabled.add(type);
    }
    for (const inner of childTypes(type)) {
      pending.push({ type: inner, level: level + 1 });
    }
  }
  return tabled;
}

function childTypes(type: Composite): readonly RemoteType[] {
  return type.kind === 'array' ? type.of : type.fields.map((field) => field.type);
}

function isComposite(type: RemoteType): type is Composite {
  return type.kind === 'object' || type.kind === 'image' || type.kind === 'array';
}

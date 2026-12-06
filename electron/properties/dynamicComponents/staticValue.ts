// The values the dynamic-component reader works with (dynamicComponents.ts).
//
// The reader evaluates a page's code without running it: an expression is
// read into one of these, and anything it cannot follow is `unknown`, never a
// guess. Data read from a project file keeps where it came from (`origin`), so
// a prop a section passes can be written back to the place it was read from.
// A lookup with a key the reader cannot tell is `oneOf` its possible results:
// enough to list the components a tag can be, though not which one it is.

import type ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import type { Data } from '../../../shared/core/boundary';
import type { DataOrigin, DynamicComponentRef } from '../../../shared/page/dynamicComponents';

/** Why a value could not be read; carried for tests and the reader's own decisions, never shown as is. */
export type UnknownReason = 'call' | 'cycle' | 'depth' | 'external' | 'mutated' | 'syntax' | 'unbound' | 'unsupported';

export type StaticValue =
  | { readonly kind: 'data'; readonly value: Data; readonly origin: DataOrigin | undefined }
  /** An object literal in code: its fields read on demand. `open` when a spread the reader could not read may add more. */
  | { readonly kind: 'record'; readonly fields: ReadonlyMap<string, Thunk>; readonly open: boolean }
  | { readonly kind: 'list'; readonly items: readonly Thunk[] }
  | { readonly kind: 'map'; readonly entries: ReadonlyMap<string, Thunk> }
  | { readonly kind: 'component'; readonly ref: DynamicComponentRef }
  | { readonly kind: 'function'; readonly node: ts.SignatureDeclaration; readonly body: ts.ConciseBody; readonly scope: Scope }
  /** A module's namespace: its exports are its members. */
  | { readonly kind: 'module'; readonly file: string }
  /** One of Astro's content functions (`getCollection`, `getEntry`, `render` from `astro:content`): read, never run. */
  | { readonly kind: 'builtin'; readonly name: ContentFunction }
  | { readonly kind: 'oneOf'; readonly options: readonly StaticValue[] }
  | { readonly kind: 'unknown'; readonly reason: UnknownReason };

export type ContentFunction = 'getCollection' | 'getEntry' | 'render';

/** One entry of a content collection as the editor's CMS reads it (electron/content/contentEntries.ts). */
export interface CollectionEntryRead {
  readonly id: string;
  /** Project-relative path of the file the entry lives in. */
  readonly file: string;
  /** Where the entry's record sits inside its file; empty for one file per entry. */
  readonly locator: readonly (string | number)[];
  readonly data: Data;
  readonly body: string | undefined;
}

/** What the reader knows beyond the code: the collections the page reads, and the props an instance passes. */
export interface ReaderContext {
  readonly collections: ReadonlyMap<string, readonly CollectionEntryRead[]>;
  /** `Astro.props`: the values the instance being edited is given; undefined where none is known. */
  readonly astroProps: Data | undefined;
}

export const NO_READER_CONTEXT: ReaderContext = { collections: new Map(), astroProps: undefined };

/** A value read once, when first needed: a module's bindings are many, and a lookup reads a few. */
export type Thunk = () => StaticValue;

/** Names in scope, innermost first through `parent`, and the file whose imports they resolve against. */
export interface Scope {
  readonly names: Map<string, Thunk>;
  readonly parent: Scope | undefined;
  /** Absolute path of the file the code is in. */
  readonly file: string;
}

export const UNDEFINED: StaticValue = { kind: 'data', value: undefined, origin: undefined };

export function unknown(reason: UnknownReason): StaticValue {
  return { kind: 'unknown', reason };
}

export function dataValue(value: Data, origin: DataOrigin | undefined): StaticValue {
  return { kind: 'data', value, origin };
}

export function valueThunk(value: StaticValue): Thunk {
  return () => value;
}

/**
 * `read` evaluated once, then remembered. Asked again while it is still being
 * read, it is a cycle (`const a = b; const b = a`), and answers unknown rather
 * than recursing forever.
 */
export function lazy(read: () => StaticValue): Thunk {
  let state: { readonly kind: 'idle' } | { readonly kind: 'reading' } | { readonly kind: 'done'; readonly value: StaticValue } = { kind: 'idle' };
  return () => {
    switch (state.kind) {
      case 'done':
        return state.value;
      case 'reading':
        return unknown('cycle');
      case 'idle': {
        state = { kind: 'reading' };
        const value = read();
        state = { kind: 'done', value };
        return value;
      }
      default: {
        const exhaustive: never = state;
        return exhaustive;
      }
    }
  };
}

export function childScope(parent: Scope): Scope {
  return { names: new Map(), parent, file: parent.file };
}

/** The binding `name` has in `scope` or a scope around it. */
export function lookupName(scope: Scope, name: string): Thunk | undefined {
  // The chain is as long as the scopes the reader opened, each by one function or block of the code it read.
  for (let at: Scope | undefined = scope; at !== undefined; at = at.parent) {
    const found = at.names.get(name);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

/** A value's JavaScript truthiness, or undefined when the reader cannot tell. */
export function truthiness(value: StaticValue): boolean | undefined {
  switch (value.kind) {
    case 'data':
      return Boolean(value.value);
    case 'record':
    case 'list':
    case 'map':
    case 'component':
    case 'function':
    case 'module':
    case 'builtin':
      return true;
    case 'oneOf': {
      const answers = new Set(value.options.map(truthiness));
      if (answers.size === 1) {
        const [answer] = [...answers];
        return answer;
      }
      return undefined;
    }
    case 'unknown':
      return undefined;
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}

/** True when the value is `undefined` or `null` for certain. */
export function isNullish(value: StaticValue): boolean {
  if (value.kind === 'data') {
    return value.value === undefined || value.value === null;
  }
  return false;
}

/** True when the reader cannot tell whether the value is nullish. */
export function mayBeNullish(value: StaticValue): boolean {
  if (value.kind === 'unknown') {
    return true;
  }
  if (value.kind === 'oneOf') {
    // Options are flat (oneOf), so none is itself a set of possibilities.
    return value.options.some((option) => isNullish(option) || option.kind === 'unknown');
  }
  return false;
}

/** Several possible values as one: flattened, and a single possibility is itself. */
export function oneOf(options: readonly StaticValue[]): StaticValue {
  const flat: StaticValue[] = [];
  for (const option of options) {
    if (option.kind === 'oneOf') {
      flat.push(...option.options);
    } else {
      flat.push(option);
    }
  }
  const first = flat[0];
  if (first === undefined) {
    return unknown('unsupported');
  }
  if (flat.length === 1) {
    return first;
  }
  assert(
    flat.every((option) => option.kind !== 'oneOf'),
    'oneOf: options are flat',
  );
  return { kind: 'oneOf', options: flat };
}

/** The data a primitive value holds, when it is one: a key for a lookup. */
export function primitiveKey(value: StaticValue): string | undefined {
  if (value.kind !== 'data') {
    return undefined;
  }
  const raw = value.value;
  if (typeof raw === 'string') {
    return raw;
  }
  if (typeof raw === 'number') {
    return String(raw);
  }
  if (typeof raw === 'boolean') {
    return String(raw);
  }
  return undefined;
}

/** Every component a value can be: itself, or each of its possibilities. */
export function componentsOf(value: StaticValue): readonly DynamicComponentRef[] {
  if (value.kind === 'component') {
    return [value.ref];
  }
  if (value.kind === 'oneOf') {
    const seen = new Map<string, DynamicComponentRef>();
    for (const option of value.options) {
      if (option.kind === 'component' && !seen.has(option.ref.file)) {
        seen.set(option.ref.file, option.ref);
      }
    }
    return [...seen.values()];
  }
  return [];
}

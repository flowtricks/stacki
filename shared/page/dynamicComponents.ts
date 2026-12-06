// Components a page picks per loop item: the page-builder pattern.
//
//   {home.sections.map(({ _type, ...props }) => {
//     const Block = blocks[_type];
//     return Block ? <Block {...props} /> : null;
//   })}
//
// The parser reads `<Block>` as a dynamic tag: its name is a variable, not an
// import. Main reads the page statically (electron/parse/dynamicComponents/)
// and answers, for each such tag inside a loop, which component each rendered
// copy is and the props that copy receives, with the place in the data file
// each prop value was read from. Nothing is run: what cannot be read stays an
// unresolved copy, drawn as the dynamic tag it was before.
//
// The renderer maps a canvas copy (its occurrence among the tag's rendered
// copies) onto these copies with `renderedCopies`, so a click on the third
// section on the canvas is the third rendered copy here.

import { assert } from '../core/assert';
import { count, data, list, object, optional, pathText, record, text, type Data } from '../core/boundary';

/** A component file a dynamic tag renders: its display name (the file's basename) and project-relative path. */
export interface DynamicComponentRef {
  readonly name: string;
  readonly file: string;
}

/** Where a value was read from: a project file (project-relative) and the path to the value inside its data. */
export interface DataOrigin {
  readonly file: string;
  readonly pointer: readonly (string | number)[];
}

/** One prop a copy receives: its value as read, and where it lives when it came from a data file. */
export interface DynamicProp {
  readonly name: string;
  readonly value: Data;
  readonly origin: DataOrigin | undefined;
}

/** Why a copy has no component: its key is not in the lookup, or the lookup itself could not be read. */
export type DynamicUnresolvedReason = 'missing-key' | 'unreadable-lookup' | 'unknown-item';

export type DynamicOutcome =
  | { readonly kind: 'component'; readonly component: DynamicComponentRef }
  /** The tag's value is empty (no entry for the key): the page renders nothing for this item. */
  | { readonly kind: 'none'; readonly reason: DynamicUnresolvedReason }
  /** Something renders, but which component it is could not be read. */
  | { readonly kind: 'unresolved'; readonly reason: DynamicUnresolvedReason };

/** One pass of the loops around a dynamic tag, in render order. */
export interface DynamicCopy {
  /** The item's place in each enclosing loop's rendered list, outermost first. */
  readonly iterations: readonly number[];
  /** The value the lookup was keyed by (`"hero"`), when it was read. */
  readonly key: string | undefined;
  readonly outcome: DynamicOutcome;
  readonly props: readonly DynamicProp[];
  /** The data object the props are spread from, when it was read from a file: where a prop the item leaves out is written. */
  readonly propsOrigin: DataOrigin | undefined;
}

export interface DynamicTag {
  /** The tag's index path in the page tree (`0.0.0`), as the editor's tree index numbers it. */
  readonly path: string;
  /** The tag's name as written (`Block`). */
  readonly name: string;
  /** Every component the lookup can give, in its own order: shown when the items cannot be read. */
  readonly candidates: readonly DynamicComponentRef[];
  /** Each pass of the loops, in render order; undefined when the loops' items cannot be read. */
  readonly copies: readonly DynamicCopy[] | undefined;
}

export interface DynamicComponentsReply {
  readonly tags: readonly DynamicTag[];
}

/**
 * The copies that put markup on the canvas, in order: a copy whose tag is
 * empty renders nothing, so the canvas's n-th copy is the n-th of these.
 * Undefined when the copies are unknown.
 */
export function renderedCopies(tag: DynamicTag): readonly DynamicCopy[] | undefined {
  if (tag.copies === undefined) {
    return undefined;
  }
  const rendered = tag.copies.filter((copy) => copy.outcome.kind !== 'none');
  assert(rendered.length <= tag.copies.length, 'renderedCopies: a filter never adds copies');
  return rendered;
}

/** The rendered copy a canvas occurrence names, or undefined when it names none. */
export function copyAtOccurrence(tag: DynamicTag, occurrence: number): DynamicCopy | undefined {
  if (!Number.isSafeInteger(occurrence)) {
    return undefined;
  }
  if (occurrence < 0) {
    return undefined;
  }
  return renderedCopies(tag)?.[occurrence];
}

/** The value at `pointer` inside `root`, or undefined when the path leaves the data. */
export function dataAtPointer(root: Data, pointer: readonly (string | number)[]): Data {
  let value: Data = root;
  for (const step of pointer) {
    if (Array.isArray(value) && typeof step === 'number') {
      value = value[step];
    } else if (isDataRecord(value) && typeof step === 'string') {
      value = Object.hasOwn(value, step) ? value[step] : undefined;
    } else {
      return undefined;
    }
  }
  return value;
}

/**
 * `root` with `value` written at `pointer`, as a new value: the steps that lead
 * there are copied, everything else is shared. Undefined when a step does not
 * exist as the pointer says (an index past a list's end, a field of a text):
 * a write never invents the containers on its way. An undefined `value` written
 * into an object deletes its key, so a field cleared in Settings is gone from the
 * item and the component's own default applies again.
 */
export function dataWithPointer(root: Data, pointer: readonly (string | number)[], value: Data): Data | undefined {
  // Down: the container at each step, so the way back up can copy each one.
  const containers: Data[] = [];
  let at: Data = root;
  for (const [place, step] of pointer.entries()) {
    containers.push(at);
    const last = place === pointer.length - 1;
    if (Array.isArray(at) && typeof step === 'number') {
      if (step < at.length) {
        at = at[step];
      } else {
        return undefined;
      }
    } else if (isDataRecord(at) && typeof step === 'string') {
      // The last step may name a field the item leaves out: a prop the section does not set yet.
      at = Object.hasOwn(at, step) ? at[step] : undefined;
    } else {
      return undefined;
    }
    if (!last && at === undefined) {
      return undefined;
    }
  }
  assert(containers.length === pointer.length, 'dataWithPointer: one container per step');
  // Up: each container copied with the value below it put in.
  let written: Data = value;
  for (let place = pointer.length - 1; place >= 0; place -= 1) {
    const container = containers[place];
    const step = pointer[place];
    if (Array.isArray(container) && typeof step === 'number') {
      const copy = [...container];
      copy[step] = written;
      written = copy;
    } else if (isDataRecord(container) && typeof step === 'string') {
      written = withField(container, step, written);
    } else {
      assert(false, 'dataWithPointer: the way up retraces the way down');
    }
  }
  return written;
}

// `record` with `key` set to `value`, or without `key` when `value` is undefined; the other keys keep their order.
function withField(record: { readonly [key: string]: Data }, key: string, value: Data): Data {
  if (value !== undefined) {
    return { ...record, [key]: value };
  }
  const kept: { [key: string]: Data } = {};
  for (const [name, field] of Object.entries(record)) {
    if (name !== key) {
      kept[name] = field;
    }
  }
  assert(!Object.hasOwn(kept, key), 'withField: the cleared key is gone');
  return kept;
}

function isDataRecord(value: Data): value is { readonly [key: string]: Data } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ---------------------------------------------------------------------------
// Wire parsers
// ---------------------------------------------------------------------------

const REASONS: readonly DynamicUnresolvedReason[] = ['missing-key', 'unreadable-lookup', 'unknown-item'];

function reason(input: unknown): DynamicUnresolvedReason {
  const found = REASONS.find((candidate) => candidate === input);
  if (found === undefined) {
    throw new Error('DynamicOutcome.reason: unknown value');
  }
  return found;
}

const componentRef = object({ name: text, file: pathText });

function pointerStep(input: unknown): string | number {
  if (typeof input === 'number') {
    return count(input);
  }
  return text(input);
}

const origin = object({ file: pathText, pointer: list(pointerStep) });

function prop(input: unknown): DynamicProp {
  const source = record(input);
  return { name: text(source['name']), value: data(source['value']), origin: optional(origin)(source['origin']) };
}

function outcome(input: unknown): DynamicOutcome {
  const source = record(input);
  switch (source['kind']) {
    case 'component':
      return { kind: 'component', component: componentRef(source['component']) };
    case 'none':
      return { kind: 'none', reason: reason(source['reason']) };
    case 'unresolved':
      return { kind: 'unresolved', reason: reason(source['reason']) };
    default:
      throw new Error('DynamicOutcome.kind: unknown value');
  }
}

function copy(input: unknown): DynamicCopy {
  const source = record(input);
  return {
    iterations: list(count)(source['iterations']),
    key: optional(text)(source['key']),
    outcome: outcome(source['outcome']),
    props: list(prop)(source['props']),
    propsOrigin: optional(origin)(source['propsOrigin']),
  };
}

const PATH = /^\d+(?:\.\d+)*$/;

function tag(input: unknown): DynamicTag {
  const source = record(input);
  const path = text(source['path']);
  if (!PATH.test(path)) {
    throw new Error('DynamicTag.path: expected an index path');
  }
  return {
    path,
    name: text(source['name']),
    candidates: list(componentRef)(source['candidates']),
    copies: optional(list(copy))(source['copies']),
  };
}

/** The reply of `page:dynamicComponents`, checked before the renderer reads it. */
export function parseDynamicComponentsReply(input: unknown): DynamicComponentsReply {
  const source = record(input);
  return { tags: list(tag)(source['tags']) };
}

// A panel that renders when the data it is given changes, not whenever the editor around it renders.
//
// Why: the editor's state is one view object (src/app/App.tsx `AppView`), rebuilt on every update, and each panel's
// adapter builds the panel's props from it, with fresh arrow functions and fresh context objects over it, on every
// render. React then rendered every panel on every page edit, several times per edit (the gesture, the save starting,
// the reply): 300 to 600 ms at 6x CPU throttling on a large page (docs/perf/edit-latency.md, "Panel redraws").
//
// How: `memoPanel(Panel)` compares the props it is given with the previous ones by value: identical values are equal,
// plain objects and arrays are equal when their entries are (a few levels down, PANEL_EQUAL_DEPTH_MAX), and any two
// functions are alike. The panel never holds an old function, though: every function it is given, at the top level or
// inside a plain object or array, is replaced by a trampoline with one identity for that place, which calls the
// function the latest render put there. So a handler that closes over the selection or the page always acts on the
// current ones, exactly as an unmemoised panel's would, and a context object rebuilt with the same contents is no news.
// A function going from given to absent (or back) is a change, since a panel reads absence as "not offered here".
// Values that are not plain data (a Map, a Set, a class instance, a React element, a ref) are compared by identity
// and passed through untouched.
//
// What it cannot see: a value that a function computes for the panel's render (rather than an action it performs),
// whose answer changes while all of the data stays the same. Such a value is passed as data, not as a function.

import { memo, useRef, type ComponentType, type ReactNode } from 'react';
import { assert } from '../../shared/core/assert';

export const MEMO_PANEL_LIMITS = {
  /** Levels of plain objects and arrays compared by their entries below a prop; deeper ones by identity. */
  equalDepthMax: 3,
  /** Levels of plain objects and arrays searched for functions to trampoline below a prop. */
  trampolineDepthMax: 4,
  /** Entries compared or searched in one object or array; a bigger one is compared by identity, searched not at all. */
  entriesMax: 4096,
} as const satisfies Record<string, number>;

/** `Panel`, memoised on its data, with every function it is given calling the latest render's version. */
export function memoPanel<Props extends object>(Panel: ComponentType<Props>, name: string): ComponentType<Props> {
  const Inner = memo(function MemoPanelInner({ props }: { readonly props: Props; readonly given: Props }): ReactNode {
    return <Panel {...props} />;
  }, sameGiven);
  function MemoPanelOuter(given: Props): ReactNode {
    const trampolines = useRef<Trampolines>({ byPlace: new Map(), copies: new WeakMap() });
    // Each trampoline learns this render's function during render: a child's effect in this commit may call a handler,
    // and must reach this render's.
    return <Inner props={withTrampolines(given, trampolines.current)} given={given} />;
  }
  MemoPanelOuter.displayName = `memoPanel(${name})`;
  return MemoPanelOuter;
}

/**
 * `value` with every function it holds (at the top level or inside its plain objects) replaced by a trampoline with one
 * identity for the component's life, calling the latest render's function. For a context handed down a tree whose
 * nodes are memoised on their data (the Navigator's rows): a row that does not render keeps handlers that still act on
 * the current page.
 */
export function useTrampolined<Value extends object>(value: Value): Value {
  const trampolines = useRef<Trampolines>({ byPlace: new Map(), copies: new WeakMap() });
  return withTrampolines(value, trampolines.current);
}

function sameGiven<Props extends object>(previous: { readonly given: Props }, next: { readonly given: Props }): boolean {
  return samePanelData(previous.given, next.given, 0);
}

/** Whether two values show the same thing (see the file comment): the comparison memoPanel renders by. */
export function samePanelData(before: unknown, after: unknown, depth: number): boolean {
  assert(depth <= MEMO_PANEL_LIMITS.equalDepthMax, 'samePanelData: the depth is bounded');
  if (before === after) {
    return true;
  }
  if (typeof before === 'function') {
    return typeof after === 'function';
  }
  if (depth < MEMO_PANEL_LIMITS.equalDepthMax) {
    if (Array.isArray(before)) {
      return Array.isArray(after) && sameArrays(before, after, depth + 1);
    }
    if (isPlainData(before)) {
      return isPlainData(after) && sameObjects(before, after, depth + 1);
    }
  }
  return false;
}

function sameArrays(before: readonly unknown[], after: readonly unknown[], depth: number): boolean {
  if (before.length !== after.length) {
    return false;
  }
  if (after.length > MEMO_PANEL_LIMITS.entriesMax) {
    return false;
  }
  return after.every((value, index) => samePanelData(before[index], value, depth));
}

function sameObjects(before: object, after: object, depth: number): boolean {
  const keys = Object.keys(after);
  if (keys.length > MEMO_PANEL_LIMITS.entriesMax) {
    return false;
  }
  if (Object.keys(before).length !== keys.length) {
    return false;
  }
  for (const key of keys) {
    if (!Object.hasOwn(before, key)) {
      return false;
    }
    if (!samePanelData(Reflect.get(before, key), Reflect.get(after, key), depth)) {
      return false;
    }
  }
  return true;
}

// An object made of data: an object literal's prototype (or none), and not a React element, whose identity React reads.
function isPlainData(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    return false;
  }
  return !Object.hasOwn(value, '$$typeof');
}

// ─────────────────────────── Trampolines ───────────────────────────

interface Trampolines {
  /** One trampoline per place a function was given at, by its path ("bindContext.ensureQuery"). */
  readonly byPlace: Map<string, Trampoline>;
  /** The copy made of each object or array given, so an object given again is passed on as the same copy: a panel
   * that subscribes to a live value in an effect keyed by it would otherwise subscribe again on every render. */
  readonly copies: WeakMap<object, unknown>;
}

interface Trampoline {
  readonly call: (...args: readonly unknown[]) => unknown;
  /** The function the latest render gave at this place (kept if a later render gives none there). */
  latest: unknown;
}

// Whether a value holds a function anywhere a trampoline would reach. Values are immutable here (AGENTS.md §7), so
// the answer for an object is kept: a page model's thousands of nodes are searched once, not on every render.
const holdsFunctionByObject = new WeakMap<object, boolean>();

function holdsFunction(value: unknown, depth: number): boolean {
  if (typeof value === 'function') {
    return true;
  }
  if (depth >= MEMO_PANEL_LIMITS.trampolineDepthMax) {
    return false;
  }
  if (!Array.isArray(value) && !isPlainData(value)) {
    return false;
  }
  const known = holdsFunctionByObject.get(value);
  if (known !== undefined) {
    return known;
  }
  const entries = Object.values(value);
  const holds = entries.length <= MEMO_PANEL_LIMITS.entriesMax && entries.some((entry: unknown) => holdsFunction(entry, depth + 1));
  holdsFunctionByObject.set(value, holds);
  return holds;
}

// The props with every function they hold replaced by its place's trampoline. Only the objects and arrays on the way
// to a function are copied; everything else keeps its identity, which the panel's own memos and effects rely on.
function withTrampolines<Props extends object>(props: Props, trampolines: Trampolines): Props {
  const result: Props = { ...props };
  for (const key of Object.keys(props)) {
    Reflect.set(result, key, trampolined(Reflect.get(props, key), key, 1, trampolines));
  }
  assert(Object.keys(result).length === Object.keys(props).length, 'memoPanel: the trampolined props have the same keys');
  return result;
}

function trampolined(value: unknown, place: string, depth: number, trampolines: Trampolines): unknown {
  assert(depth <= MEMO_PANEL_LIMITS.trampolineDepthMax, 'memoPanel: trampolines reach a bounded depth');
  if (typeof value === 'function') {
    return trampolineAt(place, value, trampolines);
  }
  if (!holdsFunction(value, depth)) {
    return value;
  }
  const container = containerOf(value);
  assert(container !== undefined, 'memoPanel: only objects and arrays hold functions to trampoline');
  // The same object holds the same functions, whose trampolines already call them: its copy stands.
  const known = trampolines.copies.get(container);
  if (known !== undefined) {
    return known;
  }
  const copy = copyWithTrampolines(container, place, depth, trampolines);
  trampolines.copies.set(container, copy);
  return copy;
}

function containerOf(value: unknown): object | undefined {
  if (Array.isArray(value)) {
    const list: readonly unknown[] = value;
    return list;
  }
  return isPlainData(value) ? value : undefined;
}

function copyWithTrampolines(value: object, place: string, depth: number, trampolines: Trampolines): unknown {
  if (Array.isArray(value)) {
    return value.map((entry: unknown, index) => trampolined(entry, `${place}.${index}`, depth + 1, trampolines));
  }
  assert(isPlainData(value), 'memoPanel: only plain data holds functions to trampoline');
  const copy: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    copy[key] = trampolined(entry, `${place}.${key}`, depth + 1, trampolines);
  }
  return copy;
}

function trampolineAt(place: string, given: unknown, trampolines: Trampolines): Trampoline['call'] {
  assert(typeof given === 'function', 'memoPanel: a trampoline stands for a function');
  const known = trampolines.byPlace.get(place);
  if (known !== undefined) {
    known.latest = given;
    return known.call;
  }
  const trampoline: Trampoline = {
    latest: given,
    call: (...args: readonly unknown[]): unknown => {
      const target = trampoline.latest;
      assert(typeof target === 'function', `memoPanel: ${place} was given as a function`);
      const answer: unknown = Reflect.apply(target, undefined, args);
      return answer;
    },
  };
  assert(trampolines.byPlace.size < MEMO_PANEL_LIMITS.entriesMax, 'memoPanel: a panel is given a bounded number of functions');
  trampolines.byPlace.set(place, trampoline);
  return trampoline.call;
}

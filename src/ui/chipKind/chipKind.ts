// What a purple chip's value is: an image, a component, text, a list... One pure
// resolver for every chip in the app, so a chip names the same kind wherever it
// is drawn (prop fields, the Content field, code fields, the Navigator).
//
// The kind comes from the best information there is, in this order:
//   1. scan: what the file says without running it: an import's file type, a
//      literal the value is declared as, a prop's declared type, Astro's own
//      globals, or the chip's own text when it is a written-out expression;
//   2. sample: the data tree's node at the chip's path, which carries the value
//      the dev server sampled (a loop's item, a query's result);
//   3. expected: the kind the field the chip sits in expects;
//   4. none: the neutral kind. A chip never wears a kind nobody established.
//
// Nothing here runs user code, and every input is bounded (CHIP_KIND_LIMITS).

import { assert } from '../../../shared/core/assert';
import { kindOfExpression } from './chipExpression';
import { CHIP_KINDS, CHIP_KIND_LIMITS, type ChipKind, type ChipValue } from './chipKindTypes';

export { CHIP_KINDS, CHIP_KIND_LIMITS, type ChipKind, type ChipValue } from './chipKindTypes';

/** `host`: the field around the chip says what it holds (chipHostFacts.ts); the rest are the resolver's own. */
export type ChipSource = 'host' | 'scan' | 'sample' | 'expected' | 'none';

export interface ChipFacts {
  readonly value: ChipValue;
  readonly source: ChipSource;
  /** What the value is now, when the host knows it: the tooltip adds it after the kind. */
  readonly tip?: string | undefined;
}

/** What the file around a chip establishes, indexed for lookups (chipScope.ts builds it). */
export interface ChipScope {
  /** Scan facts by the first name of a path: imports, declarations, props. */
  readonly roots: ReadonlyMap<string, ChipValue>;
  /** Sample facts by whole path, from the data tree. */
  readonly nodes: ReadonlyMap<string, ChipValue>;
}

export const EMPTY_CHIP_SCOPE: ChipScope = { roots: new Map(), nodes: new Map() };

const UNKNOWN: ChipValue = { kind: 'unknown' };

/** A kind that says something: neither unknown nor a bare expression. */
export function isDecisive(kind: ChipKind): boolean {
  return kind !== 'unknown' && kind !== 'expression';
}

/**
 * The kind a chip shows for `text` (its path or expression) in `scope`, with
 * `expected` as the field's own kind when the chip's value is not known.
 */
export function resolveChipKind(text: string, scope: ChipScope, expected: ChipKind | undefined): ChipFacts {
  const source = text.trim();
  if (source.length === 0) {
    return { value: UNKNOWN, source: 'none' };
  }
  if (source.length > CHIP_KIND_LIMITS.expressionCharsMax) {
    return { value: { kind: 'expression' }, source: 'scan' };
  }
  const path = parseChipPath(source);
  if (path === undefined) {
    // A written-out expression: its own text is all there is to read.
    const value = kindOfExpression(source);
    assert(value.kind !== 'unknown', 'resolveChipKind: an expression that is not a path reads as some kind');
    return { value, source: 'scan' };
  }
  const facts = pathFacts(path, scope, expected);
  assert(CHIP_KINDS.includes(facts.value.kind), 'resolveChipKind: a known kind');
  return facts;
}

// Centralized priority: scan, then sample, then the field's expectation, then nothing.
function pathFacts(path: ChipPath, scope: ChipScope, expected: ChipKind | undefined): ChipFacts {
  const scanned = scanFact(path, scope);
  if (scanned !== undefined) {
    return { value: scanned, source: 'scan' };
  }
  const sampled = scope.nodes.get(path.key);
  if (sampled !== undefined) {
    if (isDecisive(sampled.kind)) {
      return { value: sampled, source: 'sample' };
    }
  }
  if (expected !== undefined) {
    if (isDecisive(expected)) {
      return { value: { kind: expected }, source: 'expected' };
    }
  }
  return { value: UNKNOWN, source: 'none' };
}

function scanFact(path: ChipPath, scope: ChipScope): ChipValue | undefined {
  if (path.root === 'Astro') {
    return astroFact(path.steps);
  }
  // Text and lists alike count with a number.
  if (path.steps[path.steps.length - 1] === 'length') {
    return { kind: 'number' };
  }
  const root = scope.roots.get(path.root);
  if (root === undefined) {
    return undefined;
  }
  if (path.steps.length === 0) {
    return isDecisive(root.kind) ? root : undefined;
  }
  // An imported image is an object Astro describes: its address, size and format.
  if (root.kind === 'image') {
    if (path.steps.length === 1) {
      return IMAGE_MEMBERS.get(path.steps[0] ?? '');
    }
  }
  return undefined;
}

const IMAGE_MEMBERS: ReadonlyMap<string, ChipValue> = new Map<string, ChipValue>([
  ['src', { kind: 'image' }], // The image's own address.
  ['width', { kind: 'number' }],
  ['height', { kind: 'number' }],
  ['format', { kind: 'text' }],
]);

// Astro's own globals have fixed kinds; anything deeper than these is read from the tree.
const ASTRO_MEMBERS: ReadonlyMap<string, ChipValue> = new Map<string, ChipValue>([
  ['url', { kind: 'link' }],
  ['site', { kind: 'link' }],
  ['props', { kind: 'object' }],
  ['params', { kind: 'object' }],
  ['slots', { kind: 'object' }],
  ['request', { kind: 'object' }],
  ['cookies', { kind: 'object' }],
  ['locals', { kind: 'object' }],
  ['redirect', { kind: 'function' }],
  ['rewrite', { kind: 'function' }],
  ['generator', { kind: 'text' }],
  ['currentLocale', { kind: 'text' }],
  ['preferredLocale', { kind: 'text' }],
  ['clientAddress', { kind: 'text' }],
  ['isPrerendered', { kind: 'boolean' }],
]);

const ASTRO_URL_MEMBERS: ReadonlyMap<string, ChipValue> = new Map<string, ChipValue>([
  ['href', { kind: 'link' }],
  ['origin', { kind: 'link' }],
  ['pathname', { kind: 'text' }],
  ['search', { kind: 'text' }],
  ['hash', { kind: 'text' }],
  ['host', { kind: 'text' }],
  ['hostname', { kind: 'text' }],
  ['protocol', { kind: 'text' }],
  ['port', { kind: 'text' }],
]);

function astroFact(steps: readonly string[]): ChipValue | undefined {
  const [first, second] = steps;
  if (first === undefined) {
    return { kind: 'object' };
  }
  if (steps.length === 1) {
    return ASTRO_MEMBERS.get(first);
  }
  if (steps.length === 2) {
    if (first === 'url') {
      return ASTRO_URL_MEMBERS.get(second ?? '');
    }
    // A route's parameters are always text: they are pieces of the address.
    if (first === 'params') {
      return { kind: 'text' };
    }
  }
  return undefined;
}

export interface ChipPath {
  readonly root: string;
  /** The steps after the root, as written: `data`, `0`, `campus-name`. */
  readonly steps: readonly string[];
  /** The path as the data tree keys it: `?.` read as `.`. */
  readonly key: string;
}

const NAME = /^[A-Za-z_$][\w$]*/;
const STEP = /^(?:\??\.([A-Za-z_$][\w$]*)|(?:\?\.)?\[(\d+)\]|(?:\?\.)?\[("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\])/;

/** `text` as a path (`post.data.title`, `items[0]`, `a?.b`), or undefined when it is any other expression. */
export function parseChipPath(text: string): ChipPath | undefined {
  const name = NAME.exec(text);
  if (name === null) {
    return undefined;
  }
  const root = name[0];
  const steps: string[] = [];
  let rest = text.slice(root.length);
  let key = root;
  for (let index = 0; rest.length > 0; index++) {
    if (index < CHIP_KIND_LIMITS.pathStepsMax) {
      const step = STEP.exec(rest);
      if (step === null) {
        return undefined;
      }
      const [whole, property, position, quoted] = step;
      if (property !== undefined) {
        steps.push(property);
        key += `.${property}`;
      } else if (position !== undefined) {
        steps.push(position);
        key += `[${position}]`;
      } else {
        assert(quoted !== undefined, 'parseChipPath: a bracket step is a number or a string');
        steps.push(quoted.slice(1, -1));
        key += `[${quoted.startsWith("'") ? JSON.stringify(quoted.slice(1, -1)) : quoted}]`;
      }
      rest = rest.slice(whole.length);
    } else {
      return undefined;
    }
  }
  assert(steps.length <= CHIP_KIND_LIMITS.pathStepsMax, 'parseChipPath: step limit');
  return { root, steps, key };
}

// What each prop of one tag receives once its spreads are counted. This is the
// module's interface: the panel, the canvas and the edit writers ask it, and
// nothing else reads spreads.
//
// Precedence is Astro's, checked against a real build
// (studio/test/spreadPrecedence.test.ts):
//   - a component or a dynamic tag receives one object, so the later write wins,
//     an `undefined` included;
//   - a plain element prints every write as its own attribute and the browser
//     keeps the first, while `undefined`, `null` and `false` print nothing;
//   - `slot` and directives (`set:html`) passed by a spread do nothing;
//   - a component's `class` and `class:list` are merged into its `class`.

import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import type { Attr } from '../../../shared/page/pageNode';
import type { AttributePlacement } from '../../../shared/engine/intent';
import { evaluateCode } from './spreadEvaluate';
import { spreadNames, type SpreadScopeInput } from './spreadScope';
import { UNKNOWN, varying, type Presence, type Value } from './spreadValue';

export type { SpreadScopeInput } from './spreadScope';
export type { Value as SpreadValue } from './spreadValue';

export type SpreadField =
  /** No spread touches this prop. */
  | { readonly kind: 'none' }
  /** A spread passes it. `replacesWritten`: a value written on the tag loses to the spread. */
  | { readonly kind: 'filled'; readonly source: string; readonly value: Value; readonly replacesWritten: boolean }
  /** A spread may pass it. `showsWritten`: the tag writes a value, which the spread may replace. */
  | { readonly kind: 'maybe'; readonly source: string; readonly showsWritten: boolean }
  /** The value written on the tag beats what a spread passes, or may pass. */
  | { readonly kind: 'overrides'; readonly source: string }
  /** A spread's `class:list` is merged into the component's `class`. */
  | { readonly kind: 'adds'; readonly source: string };

export interface SpreadFieldReading {
  readonly field: SpreadField;
  /** Removing the written attribute leaves the spread supplying the prop. */
  readonly underneath: boolean;
  /** Where a value written now must stand to take effect; undefined where it stays as it is. */
  readonly placement: AttributePlacement | undefined;
}

export interface SpreadReading {
  readonly spreads: boolean;
  readonly field: (name: string) => SpreadFieldReading;
}

export interface SpreadNode {
  readonly kind: string;
  readonly dynamicTag?: boolean | undefined;
  readonly props?: Readonly<Record<string, Attr | undefined>> | undefined;
}

const NONE: SpreadFieldReading = { field: { kind: 'none' }, underneath: false, placement: undefined };
export const NO_SPREADS: SpreadReading = { spreads: false, field: () => NONE };

// One write of the tag, in file order.
type Write =
  { readonly kind: 'written'; readonly name: string; readonly attr: Attr } | { readonly kind: 'spread'; readonly key: string; readonly value: Value };

type Winner =
  | { readonly from: 'none' }
  | { readonly from: 'written' }
  | { readonly from: 'spread'; readonly source: string; readonly value: Value }
  | { readonly from: 'maybe'; readonly sources: readonly string[]; readonly under: Exclude<Winner, { readonly from: 'maybe' }> };

/** What decides precedence: a plain element's browser, or the object a component receives. */
type Host = 'element' | 'component';

interface Lookup {
  readonly presence: Presence;
  readonly value: Value;
}

export function readSpreads(node: SpreadNode, scope: () => SpreadScopeInput): SpreadReading {
  const entries = Object.entries(node.props ?? {});
  assert(entries.length <= LIMITS.attrsPerNodeMax, 'readSpreads: attribute limit exceeded');
  if (!entries.some(([, attr]) => attr?.type === 'spread')) {
    return NO_SPREADS;
  }
  const read = spreadNames(scope());
  const writes = entries.flatMap(([key, attr]): Write[] => {
    if (attr === undefined) {
      return [];
    }
    return attr.type === 'spread' ? [{ kind: 'spread', key, value: evaluateCode(attr.value, read) }] : [{ kind: 'written', name: key, attr }];
  });
  const host: Host = node.kind === 'element' && node.dynamicTag !== true ? 'element' : 'component';
  const known = new Map<string, SpreadFieldReading>();
  return {
    spreads: true,
    field: (name) => {
      const kept = known.get(name) ?? readField(writes, name, host);
      known.set(name, kept);
      return kept;
    },
  };
}

// A spread routes no slot and runs no directive.
function reaches(name: string): boolean {
  return name !== 'slot' && !name.startsWith('...') && !name.includes(':');
}

function readField(writes: readonly Write[], name: string, host: Host): SpreadFieldReading {
  if (!reaches(name)) {
    return NONE;
  }
  const without = writes.filter((write) => write.kind === 'spread' || write.name !== name);
  const under = winnerOf(without, name, host);
  if (under.from === 'none') {
    return host === 'component' && name === 'class' ? classListReading(writes) : NONE;
  }
  const now = winnerOf(writes, name, host);
  const written = writes.some((write) => write.kind === 'written' && write.name === name);
  const field = fieldOf({ now, under, written });
  return { field, underneath: true, placement: placementOf({ writes, name, host }, field) };
}

// An element's browser keeps the first write, so its writes are weighed last to first.
function winnerOf(writes: readonly Write[], name: string, host: Host): Winner {
  const element = host === 'element';
  const ordered = element ? [...writes].reverse() : writes;
  let winner: Winner = { from: 'none' };
  for (const write of ordered) {
    if (write.kind === 'written') {
      if (write.name === name && !(element && printsNothing(write.attr))) {
        winner = { from: 'written' };
      }
      continue;
    }
    const found = lookup(write.value, name, host);
    if (found === undefined) {
      continue;
    }
    if (found.presence === 'always') {
      winner = { from: 'spread', source: write.key, value: found.value };
    } else {
      const sources: readonly string[] = winner.from === 'maybe' ? [...winner.sources, write.key] : [write.key];
      const below: Exclude<Winner, { readonly from: 'maybe' }> = winner.from === 'maybe' ? winner.under : winner;
      winner = { from: 'maybe', sources, under: below };
    }
  }
  return winner;
}

// What one spread passes for `name`, or undefined when it surely passes nothing.
function lookup(value: Value, name: string, host: Host): Lookup | undefined {
  const element = host === 'element';
  const found = member(value, name);
  if (found !== undefined || !(element && name === 'class')) {
    return element ? elementLookup(found) : found;
  }
  // On an element `class:list` prints the `class` attribute.
  return elementLookup(member(value, 'class:list'));
}

function member(value: Value, name: string): Lookup | undefined {
  switch (value.kind) {
    case 'object': {
      const found = value.members.get(name);
      if (found !== undefined) {
        // What one example's object holds is itself one example.
        return value.varies ? { presence: found.presence, value: varying(found.value) } : found;
      }
      return value.open ? { presence: 'maybe', value: UNKNOWN } : undefined;
    }
    case 'primitive':
    case 'array':
      return undefined;
    case 'asset':
    case 'unknown':
      return { presence: 'maybe', value: UNKNOWN };
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}

function elementLookup(found: Lookup | undefined): Lookup | undefined {
  if (found === undefined) {
    return undefined;
  }
  const value = found.value;
  if (value.kind === 'unknown') {
    return { presence: 'maybe', value };
  }
  const nothing = value.kind === 'primitive' && (value.value === undefined || value.value === false);
  if (!nothing) {
    return found;
  }
  return value.varies ? { presence: 'maybe', value: UNKNOWN } : undefined;
}

function printsNothing(attr: Attr): boolean {
  return attr.type === 'expr' && /^(undefined|null|false)$/.test(attr.value.trim());
}

function fieldOf(read: { readonly now: Winner; readonly under: Exclude<Winner, { readonly from: 'none' }>; readonly written: boolean }): SpreadField {
  const { now, under, written } = read;
  switch (now.from) {
    case 'written':
      return { kind: 'overrides', source: sourceOf(under) };
    case 'spread':
      return { kind: 'filled', source: now.source, value: now.value, replacesWritten: written };
    case 'maybe': {
      if (now.under.from === 'spread') {
        // A spread surely passes it; a later one may change which value.
        const source = [now.under.source, ...now.sources].join(', ');
        return { kind: 'filled', source, value: UNKNOWN, replacesWritten: written };
      }
      return { kind: 'maybe', source: now.sources.join(', '), showsWritten: now.under.from === 'written' };
    }
    case 'none':
      // An element's `{undefined}` beside a spread that prints nothing: nothing is passed.
      return { kind: 'none' };
    default: {
      const exhaustive: never = now;
      return exhaustive;
    }
  }
}

function sourceOf(winner: Exclude<Winner, { readonly from: 'none' }>): string {
  switch (winner.from) {
    case 'spread':
      return winner.source;
    case 'maybe':
      return winner.sources.join(', ');
    case 'written':
      assert(false, 'sourceOf: a reading without the written value has none');
      return '';
    default: {
      const exhaustive: never = winner;
      return exhaustive;
    }
  }
}

// The side of the spreads a value must stand on: after the last that can pass
// the prop for a component, before the first for an element. It does not depend
// on where an earlier keystroke put the value, so edits that replace one
// another while unsent all state the same place. A written value that a spread
// only may replace is the tag's own fallback and stays where it is.
function placementOf(
  tag: { readonly writes: readonly Write[]; readonly name: string; readonly host: Host },
  field: SpreadField,
): AttributePlacement | undefined {
  const { writes, name, host } = tag;
  const element = host === 'element';
  const at = writes.findIndex((write) => write.kind === 'written' && write.name === name);
  const relevant = writes.flatMap((write, index) =>
    write.kind === 'spread' && lookup(write.value, name, host) !== undefined ? [{ index, key: write.key }] : [],
  );
  const bound = element ? relevant[0] : relevant[relevant.length - 1];
  if (bound === undefined) {
    return undefined;
  }
  const winning = at === -1 || (element ? at < bound.index : at > bound.index);
  if (!winning && field.kind === 'maybe') {
    return undefined;
  }
  return { side: element ? 'before' : 'after', attribute: bound.key };
}

function classListReading(writes: readonly Write[]): SpreadFieldReading {
  for (const write of writes) {
    if (write.kind === 'spread' && write.value.kind === 'object' && write.value.members.has('class:list')) {
      return { field: { kind: 'adds', source: write.key }, underneath: false, placement: undefined };
    }
  }
  return NONE;
}

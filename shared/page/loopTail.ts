// What a loop does with its rendered items after `.map` returns them, when that changes nothing each item draws:
// `.flatMap((node) => [node, " "])` puts a space after every item, and `.filter(Boolean)` drops the items that
// rendered nothing. The parser keeps such a chain on the loop (MapNode.tail), byte for byte, and the loop's own
// markup stays visual; the settings show the chain as a note. Anything else after `.map(…)` is code the editor
// does not understand, and the whole expression stays code (never rewritten).
//
// One reader serves both sides: the parser asks it whether each step it finds is one of these, and the renderer
// asks it what to say about a tail the parser accepted, so the two can never disagree.

import { assert } from '../core/assert';
import { PLATFORM_LIMITS } from '../core/limits';

export const LOOP_TAIL_LIMITS = {
  /** Steps in one tail: each takes some of its characters, so there are never more than it holds. */
  stepsMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Characters in one tail, its whitespace included: any the platform holds (AGENTS.md rule 11). */
  charsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Characters in a join's separator string, its quotes included: any the platform holds (AGENTS.md rule 11). */
  separatorCharsMax: PLATFORM_LIMITS.stringUnitsMax,
} as const satisfies Record<string, number>;

/** One step of a tail: what it does to the list of rendered items. */
export type LoopTailStep =
  | {
      readonly kind: 'join';
      /** The separator as written, quotes included: `" "`. */
      readonly separator: string;
      /** The separator's value: ` `. */
      readonly text: string;
      /** The step exactly as written, leading whitespace and dot included. */
      readonly code: string;
    }
  | { readonly kind: 'filter-boolean'; readonly code: string };

const NAME = '[A-Za-z_$][\\w$]*';
const QUOTED = `"(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'`;
// `.flatMap((node) => [node, " "])` and `.flatMap(node => [node, " "])`: the item first, then what follows it.
const JOIN_AFTER = new RegExp(
  `^\\s*\\.\\s*flatMap\\(\\s*(?:\\(\\s*(${NAME})\\s*\\)|(${NAME}))\\s*=>\\s*\\[\\s*(${NAME})\\s*,\\s*(${QUOTED})\\s*,?\\s*\\]\\s*,?\\s*\\)`,
);
const FILTER_BOOLEAN = /^\s*\.\s*filter\(\s*Boolean\s*,?\s*\)/;

/** The steps a tail is made of, or undefined when any part of it is not one this file knows. */
export function readLoopTail(tail: string): readonly LoopTailStep[] | undefined {
  if (LOOP_TAIL_LIMITS.charsMax < tail.length) {
    return undefined;
  }
  const steps: LoopTailStep[] = [];
  let rest = tail;
  for (let index = 0; index < LOOP_TAIL_LIMITS.stepsMax; index++) {
    const step = readLoopTailStep(rest);
    if (step === undefined) {
      break;
    }
    steps.push(step);
    rest = rest.slice(step.code.length);
  }
  if (rest.trim() !== '') {
    return undefined;
  }
  if (steps.length === 0) {
    return undefined;
  }
  assert(steps.map((step) => step.code).join('') + rest === tail, 'A tail is exactly its steps and trailing whitespace');
  return steps;
}

/** The one step `text` starts with, or undefined when it starts with anything else. */
export function readLoopTailStep(text: string): LoopTailStep | undefined {
  const filter = FILTER_BOOLEAN.exec(text);
  if (filter !== null) {
    return { kind: 'filter-boolean', code: filter[0] };
  }
  const join = JOIN_AFTER.exec(text);
  if (join === null) {
    return undefined;
  }
  const parameter = join[1] ?? join[2];
  const separator = join[4];
  if (parameter === undefined || separator === undefined) {
    return undefined;
  }
  // `(node) => [other, " "]` drops every item: not a join.
  if (join[3] !== parameter) {
    return undefined;
  }
  if (LOOP_TAIL_LIMITS.separatorCharsMax < separator.length) {
    return undefined;
  }
  const value = separatorText(separator);
  if (value === undefined) {
    return undefined;
  }
  assert(join[0].length <= text.length, 'A step is part of its text');
  return { kind: 'join', separator, text: value, code: join[0] };
}

// A quoted separator's value. Only escapes that mean themselves or whitespace are read; anything else
// (`\u…`, `\x…`) is left to the code, so the note never claims a value it did not work out.
function separatorText(quoted: string): string | undefined {
  assert(quoted.length >= 2, 'A quoted separator has its quotes');
  const inner = quoted.slice(1, -1);
  let out = '';
  for (let i = 0; i < inner.length; i++) {
    const character = inner.charAt(i);
    if (character !== '\\') {
      out += character;
      continue;
    }
    const next = inner.charAt(i + 1);
    i += 1;
    if (next === 'n') {
      out += '\n';
    } else if (next === 't') {
      out += '\t';
    } else if (next === '\\' || next === '"' || next === "'") {
      out += next;
    } else {
      return undefined;
    }
  }
  return out;
}
